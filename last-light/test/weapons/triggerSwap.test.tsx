// @vitest-environment jsdom
import { act, create } from "@react-three/test-renderer";
import {
    pressAction,
    readyRendererForTest,
    trackMovementKeys,
    Views,
    WorldProvider,
} from "@spawnite/engine";
import {
    addOrSetTrait,
    addTrait,
    AuthorityTrait,
    box,
    definePrefab,
    InteractChoiceTrait,
    ItemInHandTrait,
    readTickRate,
    requireAuthority,
    RunContext,
    setTrait,
    spawn,
    TransformTrait,
    UpperBodyClipTrait,
    writeCommand,
    type Entity,
    type PlayerEntity,
} from "@spawnite/engine/core";
import { addItem, inventory } from "@spawnite/engine/inventory";
import {
    addPlayer,
    editTraitForTest,
    it,
    spawnBareCharacter,
    type CreateTestWorld,
    type WritableWorld,
} from "@spawnite/engine/testing";
import { weapons } from "@spawnite/engine/weapons";
import { afterEach, expect, vi } from "vitest";
import { game } from "../../src/game";
import { readSiteId } from "../../src/gathering/bands";
import { readChosenSite } from "../../src/gathering/GatheringNodes";
import { gathering } from "../../src/gathering/gathering.plugin";
import { findNodeEntity, GatherNodeTrait } from "../../src/gathering/nodes";
import { placeSite, readBarkRadius } from "../../src/gathering/forestSites";
import { NodeKind } from "../../src/gathering/resources";
import {
    createNodeScatter,
    GatherSitesTrait,
} from "../../src/gathering/scatter";
import { SwingClick } from "../../src/gathering/SwingClick";
import { swingReachPastBark } from "../../src/gathering/bite";
import { Tool } from "../../src/gathering/tool";
import { WeaponId } from "../../src/weapons/arms";
import { arms } from "../../src/weapons/arms.plugin";
import { useGunPage } from "../../src/weapons/gunStore";
import { GunAction, gunClip, stowSeconds } from "../../src/weapons/gunClips";
import { MagazineTrait } from "../../src/weapons/rules";
import { WoodsmanGuns } from "../../src/weapons/WoodsmanGuns";
import { ToolCarryAction, ToolCarryTrait } from "../../src/woodsman/toolCarry";
import { toolEquipSeconds } from "../../src/woodsman/toolPose";

//  The player's own page sends no shot while a tool holds the character's
//  right hand through a hotbar swap, either way, and sends one once the
//  revolver is drawn: the real trigger under `WoodsmanGuns`, its busy hand
//  read from the room's tool record by `useIsToolInRightHand`, over a world
//  played alone. It needs the DOM, since the trigger listens on the window
//  and the canvas. Mocked: `HeldGun`, `GunsHud` and `ModelView`, which
//  draw models and the HUD, and `isCursorCaptured`, since jsdom has no
//  pointer lock. `sendCommand` is wrapped, calling through, to count the
//  shots and swings the page sends and read their payloads.

const page = vi.hoisted(() => ({
    sent: [] as unknown[],
    payloads: [] as unknown[],
}));

vi.mock("@spawnite/engine", async (importOriginal) => {
    const engine = await importOriginal<typeof import("@spawnite/engine")>();
    return {
        ...engine,
        ModelView: () => null,
        isCursorCaptured: () => true,
        sendCommand: ((...args: Parameters<typeof engine.sendCommand>) => {
            page.sent.push(args[1]);
            page.payloads.push(args[2]);
            return engine.sendCommand(...args);
        }) as typeof engine.sendCommand,
    };
});
vi.mock("../../src/weapons/HeldGun", () => ({ HeldGun: () => null }));
vi.mock("../../src/weapons/GunsHud", () => ({ GunsHud: () => null }));

//  What a case mounted and installed, undone before the fixture destroys
//  its world, so no view hears the world's teardown.
const undo: (() => unknown)[] = [];
afterEach(async () => {
    for (const each of undo.splice(0).reverse()) await each();
});

const floor = definePrefab("triggerSwapTestFloor", {
    collider: { shape: box({ size: [20, 1, 20] }) },
});

interface Ready {
    world: WritableWorld;
    step: (steps?: number) => void;
    character: Entity;
    player: PlayerEntity;
    view: Awaited<ReturnType<typeof create>>;
}

/** A keeper on a floor with a loaded revolver, the axe and the pick in
 *  the bag, the hand empty, and the keeper's weapons mounted on the
 *  player's own page. */
async function standReady(
    createTestWorld: CreateTestWorld,
    {
        chooses = null,
    }: {
        /** The sites the click's fallback finds the chosen node among,
         *  through the same checks as an aimed node; none by default. */
        chooses?: ReturnType<typeof createNodeScatter> | null;
    } = {},
): Promise<Ready> {
    const made = createTestWorld({ plugins: game.plugins });
    const authority = requireAuthority(made.world);
    spawn(authority, floor, { position: [0, -0.5, 0] });
    const character = spawnBareCharacter(made.world, {
        position: { x: 0, y: 0, z: 0 },
        facing: 0,
        health: { current: 100, maximum: 100 },
    });
    //  The page's own character, as the engine's harness marks the one
    //  the world's input steers.
    character.add(AuthorityTrait({ context: RunContext.Client }));
    const player = addPlayer(made.world, {
        name: "Ada",
        controlled: character,
    });
    addTrait(authority, character, MagazineTrait, {
        loaded: { [WeaponId.Revolver]: 6 },
    });
    for (const item of [WeaponId.Revolver, Tool.Axe, Tool.Pick])
        addItem(authority, character, { item, count: 1 });
    made.step();
    //  The page's key table, which the touch Fire button presses through.
    undo.push(trackMovementKeys(window, made.world));
    //  The page's gun store outlives a case.
    useGunPage.setState({ drawn: null });
    await readyRendererForTest();
    const view = await create(
        <WorldProvider world={made.world}>
            <Views>
                <WoodsmanGuns entity={character} />
            </Views>
            {/* The click and the touch Fire button's swing, with the
                crosshair at no node. */}
            <SwingClick
                findAimed={noSite}
                findChosenSite={(node, from) =>
                    chooses
                        ? readChosenSite(made.world, chooses, node, from)
                        : null
                }
            />
        </WorldProvider>,
    );
    undo.push(() => act(() => view.unmount()));
    page.sent.length = 0;
    return { ...made, character, player, view };
}

/** One step of the world, then one frame of the page, as the page's loop
 *  runs them. */
async function tick(made: Ready) {
    act(() => made.step());
    await act(() => made.view.advanceFrames(1, 1 / readTickRate(made.world)));
}

async function tickSeconds(made: Ready, seconds: number) {
    const ticks = Math.max(Math.round(seconds * readTickRate(made.world)), 1);
    for (let index = 0; index < ticks; index++) await tick(made);
}

/** Selects the hotbar position that holds `item`, as the player's key
 *  does, a page frame after each press. */
async function select(made: Ready, item: string) {
    for (let hotbarSlot = 0; hotbarSlot < 6; hotbarSlot++) {
        writeCommand(requireAuthority(made.world), made.player, {
            command: inventory.commands.select,
            payload: { hotbarSlot },
            entity: made.character,
        });
        await tick(made);
        if (made.character.get(ItemInHandTrait)?.right === item) return;
    }
    throw new Error(`No hotbar slot holds ${item}.`);
}

const noSite = () => null;

/** Presses and lets go of Fire, as the touch Fire button does. */
function pressFire() {
    act(() => pressAction(arms.actions.fire));
}

const shots = () =>
    page.sent.filter((handle) => handle === weapons.commands.fire).length;
const swings = () =>
    page.sent.filter((handle) => handle === gathering.commands.swingFree)
        .length;
const upper = (made: Ready) => made.character.get(UpperBodyClipTrait)?.name;
const carry = (made: Ready) => made.character.get(ToolCarryTrait);

//  The room names the hatchet in the hand from the tick it is chosen, so
//  the page puts the revolver away at once and the trigger has no gun.
it("sends no shot on Fire through the revolver's stow and the hatchet's equip", async ({
    createTestWorld,
}) => {
    const made = await standReady(createTestWorld);
    await select(made, WeaponId.Revolver);
    await tickSeconds(made, 1);
    expect(useGunPage.getState().drawn).toBe(WeaponId.Revolver);
    await select(made, Tool.Axe);
    const limit = stowSeconds + toolEquipSeconds[Tool.Axe] + 0.5;
    let seconds = 0;
    while (carry(made)?.action !== ToolCarryAction.Carry) {
        pressFire();
        expect(shots()).toBe(0);
        await tick(made);
        seconds += 1 / readTickRate(made.world);
        expect(seconds).toBeLessThan(limit);
    }
});

//  The room names the revolver in the hand at once, so the page draws it,
//  and the trigger's busy hand holds every press until the tool record
//  lets the hatchet go.
it("sends no shot on Fire while the hatchet goes back to the belt, and one once the revolver is drawn", async ({
    createTestWorld,
}) => {
    const made = await standReady(createTestWorld);
    await select(made, Tool.Axe);
    await tickSeconds(made, 1.5);
    expect(carry(made)?.action).toBe(ToolCarryAction.Carry);
    await select(made, WeaponId.Revolver);
    const draw = gunClip(WeaponId.Revolver, GunAction.Draw);
    let presses = 0;
    while (upper(made) !== draw) {
        expect(carry(made)?.tool).toBe(Tool.Axe);
        expect(useGunPage.getState().drawn).toBe(WeaponId.Revolver);
        pressFire();
        presses++;
        expect(shots()).toBe(0);
        await tick(made);
        expect(presses).toBeLessThan(readTickRate(made.world));
    }
    expect(presses).toBeGreaterThan(0);
    await tickSeconds(made, 1);
    pressFire();
    expect(shots()).toBe(1);
});

it.for([Tool.Axe, Tool.Pick])(
    "swings the %s once on a press of the touch Fire button, and fires no shot",
    async (tool, { createTestWorld }) => {
        const made = await standReady(createTestWorld);
        await select(made, tool);
        await tickSeconds(made, toolEquipSeconds[tool] + 0.2);
        expect(carry(made)?.action).toBe(ToolCarryAction.Carry);
        page.sent.length = 0;
        pressFire();
        await tick(made);
        expect(swings()).toBe(1);
        expect(shots()).toBe(0);
    },
);

//  With the crosshair at no node, the click swings at the node the
//  interaction chose, where an aimed node would take the swing, and at
//  nothing where it is spent or past the blade's reach.
it("swings at the tree the interaction chose with the crosshair clear, and at nothing once it is spent or past reach", async ({
    createTestWorld,
}) => {
    const site = placeSite(
        {
            id: readSiteId(NodeKind.MarkedTree, 1, 0),
            kind: NodeKind.MarkedTree,
            x: 1,
            z: 0,
        },
        () => 0,
    );
    const made = await standReady(createTestWorld, {
        chooses: createNodeScatter([site]),
    });
    const authority = requireAuthority(made.world);
    addOrSetTrait(authority, made.world, GatherSitesTrait, {
        sites: [{ id: site.id, kind: site.kind, x: site.x, z: site.z }],
    });
    await select(made, Tool.Axe);
    await tickSeconds(made, toolEquipSeconds[Tool.Axe] + 0.2);
    expect(carry(made)?.action).toBe(ToolCarryAction.Carry);
    const tree = findNodeEntity(made.world, site.id);
    if (!tree) throw new Error("No tree stands at the site.");
    /** Presses Fire with the interaction choosing the tree, and reads
     *  what the page sent. */
    const clickChosen = () => {
        setTrait(authority, made.player, InteractChoiceTrait, {
            interactable: tree,
            presser: made.character,
        });
        page.sent.length = 0;
        page.payloads.length = 0;
        pressFire();
        return page.sent.map((handle, index) => ({
            swing: handle === gathering.commands.swing,
            free: handle === gathering.commands.swingFree,
            payload: page.payloads[index],
        }));
    };
    const moveTo = (x: number) => {
        const transform = editTraitForTest(made.character, TransformTrait);
        if (!transform) throw new Error("The character stands nowhere.");
        transform.position.set(x, 0, 0);
        setTrait(authority, made.character, TransformTrait, transform);
    };
    addOrSetTrait(authority, made.player, InteractChoiceTrait, {
        interactable: null,
        presser: null,
    });
    expect(clickChosen()).toEqual([
        {
            swing: true,
            free: false,
            payload: { kind: NodeKind.MarkedTree, x: 10, z: 0 },
        },
    ]);
    //  Past the blade's reach from the bark.
    moveTo(1 - readBarkRadius(site) - swingReachPastBark - 0.1);
    expect(clickChosen()).toEqual([{ swing: false, free: true, payload: {} }]);
    moveTo(0);
    //  Spent by another player's hit, while the page still chooses it.
    const record = tree.get(GatherNodeTrait);
    if (!record) throw new Error("The tree has no node record.");
    setTrait(authority, tree, GatherNodeTrait, { ...record, health: 0 });
    expect(clickChosen()).toEqual([{ swing: false, free: true, payload: {} }]);
});
