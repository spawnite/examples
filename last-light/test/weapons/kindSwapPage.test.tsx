// @vitest-environment jsdom
import { act, create } from "@react-three/test-renderer";
import {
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
import { afterEach, expect, vi } from "vitest";
import { game } from "../../src/game";
import { Tool } from "../../src/gathering/tool";
import { readRoundItem, RoundKind, WeaponId } from "../../src/weapons/arms";
import { arms } from "../../src/weapons/arms.plugin";
import { useGunPage } from "../../src/weapons/gunStore";
import { MagazineTrait, readSelectedKind } from "../../src/weapons/rules";
import { WoodsmanGuns } from "../../src/weapons/WoodsmanGuns";

//  The ammo slot's kind on the player's own page: the real trigger under
//  `WoodsmanGuns` over a world played alone reloads the drawn gun to the
//  kind its slot asked for, and a gun in the other slot as it is drawn.
//  Mocked as `emptyReloadPage.test.tsx` mocks them.

const page = vi.hoisted(() => ({
    sent: [] as unknown[],
    payloads: [] as unknown[],
    /** A command the room refuses unseen, as a rate limit would. */
    refused: null as unknown,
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
            if (args[1] === page.refused)
                return Promise.resolve({
                    status: engine.CommandStatus.Refused,
                    reason: "busy",
                }) as ReturnType<typeof engine.sendCommand>;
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

const floor = definePrefab("kindSwapPageTestFloor", {
    collider: { shape: box({ size: [20, 1, 20] }) },
});

const charcoal = readRoundItem(WeaponId.Revolver, RoundKind.Charcoal) ?? "";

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
    addItem(authority, character, { item: charcoal, count: 12 });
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
    page.payloads.length = 0;
    page.refused = null;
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

/** The ammo slot's pick of `kind` for the revolver, as the room takes
 *  it. */
async function chooseKind(made: Ready, kind: RoundKind) {
    writeCommand(requireAuthority(made.world), made.player, {
        command: arms.commands.chooseRounds,
        payload: { gun: WeaponId.Revolver, kind },
        entity: made.character,
    });
    await tick(made);
}

/** Holds the reload key down for `seconds`, as the player's keyboard
 *  holds it, then lets it go. */
async function holdReload(made: Ready, seconds: number) {
    act(() => {
        window.dispatchEvent(
            new KeyboardEvent("keydown", { code: "KeyR", key: "r" }),
        );
    });
    await tickSeconds(made, seconds);
    act(() => {
        window.dispatchEvent(
            new KeyboardEvent("keyup", { code: "KeyR", key: "r" }),
        );
    });
}

const sent = (handle: unknown) =>
    page.sent.filter((each) => each === handle).length;

const readMagazine = (made: Ready) => ({
    loaded: made.character.get(MagazineTrait)?.loaded[WeaponId.Revolver] ?? 0,
    kind:
        made.character.get(MagazineTrait)?.kind[WeaponId.Revolver] ??
        RoundKind.Plain,
});

/** Steps until the room's revolver holds `kind`, for at most `limit`
 *  seconds, and answers whether it did. */
async function stepUntilKind(made: Ready, kind: RoundKind, limit = 6) {
    for (let seconds = 0; seconds < limit; seconds += 1 / 60) {
        if (readMagazine(made).kind === kind && readMagazine(made).loaded > 0)
            return true;
        await tick(made);
    }
    return false;
}

it("reloads the drawn revolver to the kind its slot asked for, its plain rounds out", async ({
    createTestWorld,
}) => {
    const made = await standReady(createTestWorld, 6);
    await select(made, WeaponId.Revolver);
    await tickSeconds(made, 1);
    await chooseKind(made, RoundKind.Charcoal);
    expect(await stepUntilKind(made, RoundKind.Charcoal)).toBe(true);
    expect(sent(arms.commands.load)).toBeGreaterThan(0);
});

it("reloads a revolver in the other slot to its asked kind only once it is drawn", async ({
    createTestWorld,
}) => {
    const made = await standReady(createTestWorld, 6);
    await select(made, Tool.Axe);
    await tickSeconds(made, 1);
    await chooseKind(made, RoundKind.Charcoal);
    await tickSeconds(made, 2);
    expect(readMagazine(made)).toEqual({ loaded: 6, kind: RoundKind.Plain });
    await select(made, WeaponId.Revolver);
    expect(await stepUntilKind(made, RoundKind.Charcoal)).toBe(true);
});

it("chooses the kind a held reload key steps to, as the ammo slot's pick does", async ({
    createTestWorld,
}) => {
    const made = await standReady(createTestWorld, 6);
    await select(made, WeaponId.Revolver);
    await tickSeconds(made, 1);
    await holdReload(made, 0.6);
    expect(
        page.payloads[page.sent.indexOf(arms.commands.chooseRounds)],
    ).toEqual({ gun: WeaponId.Revolver, kind: RoundKind.Charcoal });
    expect(await stepUntilKind(made, RoundKind.Charcoal)).toBe(true);
    expect(readSelectedKind(made.character, WeaponId.Revolver)).toBe(
        RoundKind.Charcoal,
    );
});

it("reloads nothing for a held reload key's step the room refuses", async ({
    createTestWorld,
}) => {
    const made = await standReady(createTestWorld, 6);
    await select(made, WeaponId.Revolver);
    await tickSeconds(made, 1);
    page.refused = arms.commands.chooseRounds;
    await holdReload(made, 0.6);
    expect(sent(arms.commands.chooseRounds)).toBe(1);
    await tickSeconds(made, 3);
    expect(readMagazine(made)).toEqual({ loaded: 6, kind: RoundKind.Plain });
    expect(readSelectedKind(made.character, WeaponId.Revolver)).toBe(
        RoundKind.Plain,
    );
});
