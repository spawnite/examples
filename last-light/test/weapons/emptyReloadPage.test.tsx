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
    addTrait,
    AuthorityTrait,
    box,
    definePrefab,
    ItemInHandTrait,
    readTickRate,
    requireAuthority,
    RunContext,
    spawn,
    UpperBodyClipTrait,
    writeCommand,
    type Entity,
    type PlayerEntity,
} from "@spawnite/engine/core";
import { addItem, inventory } from "@spawnite/engine/inventory";
import {
    addPlayer,
    it,
    spawnBareCharacter,
    type CreateTestWorld,
    type WritableWorld,
} from "@spawnite/engine/testing";
import { weapons } from "@spawnite/engine/weapons";
import { afterEach, expect, vi } from "vitest";
import { game } from "../../src/game";
import { Tool } from "../../src/gathering/tool";
import { weaponData, WeaponId, weaponIds } from "../../src/weapons/arms";
import { arms } from "../../src/weapons/arms.plugin";
import { useGunPage } from "../../src/weapons/gunStore";
import { GunAction, gunClip } from "../../src/weapons/gunClips";
import { MagazineTrait } from "../../src/weapons/rules";
import { WoodsmanGuns } from "../../src/weapons/WoodsmanGuns";

//  An empty magazine starts its reload by itself on the player's own
//  page: the real trigger under `WoodsmanGuns` over a world played alone,
//  with no reload key pressed. The room takes the reload as it takes the
//  key's, so it fills the magazine and plays the reload's clip, which is
//  what another player's page draws. It needs the DOM, since the trigger
//  listens on the window and the canvas. Mocked as `triggerSwap.test.tsx`
//  mocks them: `HeldGun`, `GunsHud` and `ModelView`, `isCursorCaptured`,
//  and `sendCommand` wrapped, calling through, to read what the page
//  sends.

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

const floor = definePrefab("emptyReloadPageTestFloor", {
    collider: { shape: box({ size: [20, 1, 20] }) },
});

interface Ready {
    world: WritableWorld;
    step: (steps?: number) => void;
    character: Entity;
    player: PlayerEntity;
    view: Awaited<ReturnType<typeof create>>;
}

/** A keeper on a floor with `gun`, the revolver by default, holding
 *  `loaded` rounds, the axe and the pick in
 *  the bag, the hand empty, and the keeper's weapons mounted on the
 *  player's own page. */
async function standReady(
    createTestWorld: CreateTestWorld,
    loaded: number,
    gun: WeaponId = WeaponId.Revolver,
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
        loaded: { [gun]: loaded },
    });
    for (const item of [gun, Tool.Axe, Tool.Pick])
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

/** Presses and lets go of Fire, as the touch Fire button does. */
function pressFire() {
    act(() => pressAction(arms.actions.fire));
}

const sent = (handle: unknown) =>
    page.sent.filter((each) => each === handle).length;
const roomLoaded = (made: Ready, gun: WeaponId = WeaponId.Revolver) =>
    made.character.get(MagazineTrait)?.loaded[gun] ?? 0;
const upper = (made: Ready) => made.character.get(UpperBodyClipTrait)?.name;
const { cycleSeconds } = weaponData[WeaponId.Revolver];
const { magazine, roundSeconds } = weaponData[WeaponId.Revolver].rounds;

/** Steps until the room holds `gun` full, noting each upper-body clip the
 *  room played on the way, which every other page draws; fails past
 *  `limit` seconds. */
async function stepUntilFull(made: Ready, gun: WeaponId, limit = 8) {
    const clips = new Set<string | undefined>();
    const full = weaponData[gun].rounds.magazine;
    let seconds = 0;
    //  The room spends the shot first: a magazine of one is full until it
    //  does.
    while (roomLoaded(made, gun) >= full && seconds < 1) {
        await tick(made);
        seconds += 1 / readTickRate(made.world);
    }
    while (roomLoaded(made, gun) < full) {
        await tick(made);
        clips.add(upper(made));
        seconds += 1 / readTickRate(made.world);
        if (seconds > limit)
            throw new Error(
                `${gun} held ${roomLoaded(made, gun)} of ${full} after ${limit} s.`,
            );
    }
    return clips;
}

it.for(weaponIds)(
    "reloads %s by itself once its last round is fired, and the room plays its reload and fills it",
    async (gun, { createTestWorld }) => {
        const made = await standReady(createTestWorld, 1, gun);
        await select(made, gun);
        await tickSeconds(made, 1);
        pressFire();
        expect(sent(weapons.commands.fire)).toBe(1);
        const clips = await stepUntilFull(made, gun);
        expect(sent(arms.commands.reload)).toBeGreaterThan(0);
        expect(
            [GunAction.Reload, GunAction.TopUp].some((action) =>
                clips.has(gunClip(gun, action)),
            ),
        ).toBe(true);
    },
);

it("starts no reload while rounds are left", async ({ createTestWorld }) => {
    const made = await standReady(createTestWorld, 2);
    await select(made, WeaponId.Revolver);
    await tickSeconds(made, 1);
    pressFire();
    await tickSeconds(made, cycleSeconds + 0.5);
    expect(sent(arms.commands.reload)).toBe(0);
    expect(roomLoaded(made)).toBe(1);
});

it("starts no reload for an empty revolver put away inside its cycle, and reloads it once drawn again", async ({
    createTestWorld,
}) => {
    const made = await standReady(createTestWorld, 1);
    await select(made, WeaponId.Revolver);
    await tickSeconds(made, 1);
    pressFire();
    //  Away inside the shot's cycle, before the reload would start.
    await select(made, Tool.Axe);
    await tickSeconds(made, cycleSeconds + 1.5);
    expect(sent(arms.commands.reload)).toBe(0);
    expect(roomLoaded(made)).toBe(0);
    await select(made, WeaponId.Revolver);
    await stepUntilFull(made, WeaponId.Revolver);
    expect(sent(arms.commands.reload)).toBeGreaterThan(0);
});

it("keeps the reload key after a reload the gun started by itself", async ({
    createTestWorld,
}) => {
    const made = await standReady(createTestWorld, 1);
    await select(made, WeaponId.Revolver);
    await tickSeconds(made, 1);
    pressFire();
    await stepUntilFull(made, WeaponId.Revolver);
    await tickSeconds(made, cycleSeconds);
    pressFire();
    await tickSeconds(made, cycleSeconds + 0.1);
    const before = sent(arms.commands.reload);
    act(() => pressAction(arms.actions.reload));
    await tickSeconds(made, roundSeconds + 0.2);
    expect(sent(arms.commands.reload)).toBeGreaterThan(before);
    expect(roomLoaded(made)).toBe(magazine);
});
