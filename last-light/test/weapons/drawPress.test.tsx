// @vitest-environment jsdom
import { useThree } from "@react-three/fiber";
import { act, create } from "@react-three/test-renderer";
import {
    pressAction,
    readyRendererForTest,
    trackMovementKeys,
    useLoading,
    Views,
    WorldProvider,
} from "@spawnite/engine";
import {
    addTrait,
    AuthorityTrait,
    box,
    definePrefab,
    ItemInHandTrait,
    readGameSeconds,
    readTickRate,
    requireAuthority,
    sendPlayerInput,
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
import { characters } from "@spawnite/engine/characters";
import { isSprinting, sprinting } from "@spawnite/engine/sprinting";
import { weapons } from "@spawnite/engine/weapons";
import { afterEach, expect, vi } from "vitest";
import { game } from "../../src/game";
import { Tool } from "../../src/gathering/tool";
import { WeaponId } from "../../src/weapons/arms";
import { arms } from "../../src/weapons/arms.plugin";
import { useGunPage } from "../../src/weapons/gunStore";
import { drawSeconds } from "../../src/weapons/gunClips";
import { GunPoseTrait } from "../../src/weapons/gunPoses";
import { MagazineTrait } from "../../src/weapons/rules";
import { WoodsmanGuns } from "../../src/weapons/WoodsmanGuns";
import { setMountedTool } from "../../src/woodsman/toolInHand";
import { readGunShot, readHands } from "../../src/weapons/pageGuns";
import { selectGun } from "./inHand";

//  The player's own page holds a trigger pressed during the gun's draw
//  and fires it on the first tick the room's pose of the gun reads it
//  drawn, the tick the room's rule takes it on: a hold, or a tap made in
//  the draw's last quarter second, from an empty hand and from the
//  hatchet, and nothing for an earlier tap or where the gun changes
//  first. The real trigger under
//  `WoodsmanGuns`, over a world played alone, as
//  test/weapons/triggerSwap.test.tsx mounts it. Mocked: `HeldGun`,
//  `GunsHud` and `ModelView`, which draw models and the HUD,
//  `isCursorCaptured`, since jsdom has no pointer lock, and
//  `findCameraFreeLook`, since the test mounts no camera to look round. `sendCommand` is
//  wrapped, calling through, to note each command the page sends and the
//  tick it sends it before.

const page = vi.hoisted(() => ({
    sent: [] as { handle: unknown; atSeconds: number }[],
    readSeconds: (): number => 0,
    canvas: null as HTMLCanvasElement | null,
    /** Whether the camera's free look is held, which the test sets. */
    isFreeLook: false,
    /** Whether the trigger reads its gun drawn whatever the record says,
     *  as a page whose read of the record the room then refuses. */
    isDrawnEarly: false,
}));

vi.mock("@spawnite/engine", async (importOriginal) => {
    const engine = await importOriginal<typeof import("@spawnite/engine")>();
    return {
        ...engine,
        ModelView: () => null,
        isCursorCaptured: () => true,
        findCameraFreeLook: () =>
            page.isFreeLook
                ? { azimuthRadians: 0, polarRadians: 0, isReturning: false }
                : null,
        sendCommand: ((...args: Parameters<typeof engine.sendCommand>) => {
            page.sent.push({ handle: args[1], atSeconds: page.readSeconds() });
            return engine.sendCommand(...args);
        }) as typeof engine.sendCommand,
    };
});
vi.mock("../../src/weapons/pageGuns", async (importOriginal) => {
    const guns =
        await importOriginal<typeof import("../../src/weapons/pageGuns")>();
    return {
        ...guns,
        isDrawnOnPage: (...args: Parameters<typeof guns.isDrawnOnPage>) =>
            page.isDrawnEarly || guns.isDrawnOnPage(...args),
    };
});
vi.mock("../../src/weapons/HeldGun", () => ({ HeldGun: () => null }));
vi.mock("../../src/weapons/GunsHud", () => ({ GunsHud: () => null }));

const undo: (() => unknown)[] = [];
afterEach(async () => {
    for (const each of undo.splice(0).reverse()) await each();
});

const floor = definePrefab("drawPressTestFloor", {
    collider: { shape: box({ size: [20, 1, 20] }) },
});

interface Ready {
    world: WritableWorld;
    step: (steps?: number) => void;
    character: Entity;
    player: PlayerEntity;
    view: Awaited<ReturnType<typeof create>>;
}

/** Notes the page's canvas, which the mouse's trigger is pressed on. */
function NoteCanvas() {
    page.canvas = useThree((state) => state.gl.domElement);
    return null;
}

/** A keeper on a floor with a loaded revolver, a loaded rifle and the
 *  hatchet in the bag, the hand empty, and the keeper's weapons mounted on
 *  the player's own page. */
async function standReady(createTestWorld: CreateTestWorld): Promise<Ready> {
    const made = createTestWorld({ plugins: game.plugins });
    const authority = requireAuthority(made.world);
    spawn(authority, floor, { position: [0, -0.5, 0] });
    const character = spawnBareCharacter(made.world, {
        position: { x: 0, y: 0, z: 0 },
        facing: 0,
        health: { current: 100, maximum: 100 },
    });
    character.add(AuthorityTrait({ context: RunContext.Client }));
    const player = addPlayer(made.world, {
        name: "Ada",
        controlled: character,
    });
    addTrait(authority, character, MagazineTrait, {
        loaded: { [WeaponId.Revolver]: 6, [WeaponId.Rifle]: 5 },
    });
    for (const item of [WeaponId.Revolver, WeaponId.Rifle, Tool.Axe])
        addItem(authority, character, { item, count: 1 });
    made.step();
    undo.push(trackMovementKeys(window, made.world));
    useGunPage.setState({ drawn: null });
    page.isFreeLook = false;
    page.readSeconds = () => readGameSeconds(made.world);
    await readyRendererForTest();
    const view = await create(
        <WorldProvider world={made.world}>
            <NoteCanvas />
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
    for (let hotbarSlot = 0; hotbarSlot < 8; hotbarSlot++) {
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

/** Taps Fire, pressed and let go at once, as the touch Fire button does. */
function tapFire() {
    act(() => pressAction(arms.actions.fire));
}

/** Presses the mouse's left button on the captured canvas and holds it,
 *  or lets it go with `held` false. */
function holdMouse(held: boolean) {
    const canvas = page.canvas;
    if (!canvas) throw new Error("The page drew no canvas.");
    Object.defineProperty(document, "pointerLockElement", {
        configurable: true,
        get: () => canvas,
    });
    const event = Object.assign(new Event(held ? "pointerdown" : "pointerup"), {
        pointerType: "mouse",
        pointerId: 1,
        buttons: held ? 1 : 0,
        button: 0,
    });
    act(() => {
        window.dispatchEvent(event);
    });
}

/** The commands of `handle` the page sent, with the game seconds of the
 *  tick each named. */
const listSent = (handle: unknown) =>
    page.sent.filter((each) => each.handle === handle);

/** Ticks until `count` shots were sent or `seconds` pass. */
async function tickUntilShots(made: Ready, count: number, seconds: number) {
    const ticks = Math.round(seconds * readTickRate(made.world));
    for (let index = 0; index < ticks; index++) {
        if (listSent(weapons.commands.fire).length >= count) return;
        await tick(made);
    }
}

const loaded = (made: Ready) =>
    made.character.get(MagazineTrait)?.loaded[WeaponId.Revolver];

/** Ticks until the drawn gun's draw ends within `seconds`, by the room's
 *  pose of it, and taps Fire there. A hatchet going back to the belt
 *  first holds the old pose until the draw starts. */
async function tapBeforeDrawEnd(made: Ready, seconds: number) {
    const calledAt = readGameSeconds(made.world);
    const readDrawnAt = () =>
        made.character.get(GunPoseTrait)?.drawnAtSeconds ?? 0;
    for (let ticks = 0; ticks < 60 && readDrawnAt() <= calledAt; ticks++)
        await tick(made);
    const drawnAt = readDrawnAt();
    expect(drawnAt - readGameSeconds(made.world)).toBeGreaterThan(seconds);
    while (drawnAt - readGameSeconds(made.world) > seconds + 1e-6)
        await tick(made);
    tapFire();
}

/** A tap's time before the revolver's draw's end in seconds, and whether
 *  it fires: inside the tap's window, `drawPressSeconds` in
 *  src/weapons/Trigger.tsx, at 0.25 s, and nothing before it. */
const tapsBeforeDrawEnd = [
    [0.35, false],
    [0.3, false],
    [0.2, true],
    [0.1, true],
    [0.05, true],
] as const;

it.for(tapsBeforeDrawEnd)(
    "fires a tap made %f s before the revolver's draw's end from an empty hand: %s",
    async ([seconds, isFired], { createTestWorld }) => {
        const made = await standReady(createTestWorld);
        await select(made, WeaponId.Revolver);
        const drawnAt = made.character.get(GunPoseTrait)?.drawnAtSeconds;
        await tapBeforeDrawEnd(made, seconds);
        await tickSeconds(made, 1);
        if (isFired) {
            const [shot] = listSent(weapons.commands.fire);
            expect(listSent(weapons.commands.fire)).toHaveLength(1);
            expect(shot?.atSeconds).toBe(drawnAt);
            expect(loaded(made)).toBe(5);
        } else {
            expect(listSent(weapons.commands.fire)).toHaveLength(0);
            expect(loaded(made)).toBe(6);
        }
    },
);

it("fires nothing for a tap made at once as the revolver comes to hand, and keeps no press: the next tap fires on its own", async ({
    createTestWorld,
}) => {
    const made = await standReady(createTestWorld);
    await select(made, WeaponId.Revolver);
    tapFire();
    await tickSeconds(made, 1);
    expect(listSent(weapons.commands.fire)).toHaveLength(0);
    expect(loaded(made)).toBe(6);
    const tappedAt = readGameSeconds(made.world);
    tapFire();
    const [shot] = listSent(weapons.commands.fire);
    expect(shot?.atSeconds).toBe(tappedAt);
    await tickSeconds(made, 0.5);
    expect(listSent(weapons.commands.fire)).toHaveLength(1);
    expect(loaded(made)).toBe(5);
});

/** Ticks until the room's pose of `gun` reads its draw's end, at most
 *  `seconds`. */
async function tickUntilDrawn(made: Ready, gun: WeaponId, seconds: number) {
    const ticks = Math.round(seconds * readTickRate(made.world));
    for (let index = 0; index < ticks; index++) {
        const pose = made.character.get(GunPoseTrait);
        if (
            pose?.gun === gun &&
            readGameSeconds(made.world) >= pose.drawnAtSeconds
        )
            return;
        await tick(made);
    }
    throw new Error("The room never read the gun drawn.");
}

//  A page that draws the hatchet's return behind the room keeps it
//  mounted past the room's record (`src/woodsman/toolInHand.ts`), so the
//  hand is still the hatchet's for those frames: a press waits for it.
it.for([
    ["a press held from the pick as the hatchet goes back", "hold"],
    ["a tap made once the draw has ended", "fresh"],
] as const)(
    "fires %s only once the page lets the hatchet go, once, and the room takes it",
    async ([, press], { createTestWorld }) => {
        const made = await standReady(createTestWorld);
        await select(made, Tool.Axe);
        await tickSeconds(made, 1.5);
        await select(made, WeaponId.Revolver);
        act(() => setMountedTool(made.character, Tool.Axe));
        undo.push(() => setMountedTool(made.character, null));
        if (press === "hold") holdMouse(true);
        await tickUntilDrawn(made, WeaponId.Revolver, 1.5);
        if (press === "fresh") tapFire();
        await tickSeconds(made, 2 / readTickRate(made.world));
        await tick(made);
        expect(listSent(weapons.commands.fire)).toHaveLength(0);
        act(() => setMountedTool(made.character, null));
        await tickUntilShots(made, 1, 0.2);
        if (press === "hold") holdMouse(false);
        await tickSeconds(made, 0.3);
        expect(listSent(weapons.commands.fire)).toHaveLength(1);
        expect(loaded(made)).toBe(5);
    },
);

it("fires a press held from the moment the revolver comes to hand on its draw's end, once, and the room takes it", async ({
    createTestWorld,
}) => {
    const made = await standReady(createTestWorld);
    await select(made, WeaponId.Revolver);
    const drawnAt = made.character.get(GunPoseTrait)?.drawnAtSeconds;
    holdMouse(true);
    expect(listSent(weapons.commands.fire)).toHaveLength(0);
    await tickUntilShots(made, 1, 1);
    const [shot] = listSent(weapons.commands.fire);
    expect(shot?.atSeconds).toBe(drawnAt);
    await tickSeconds(made, 0.5);
    expect(listSent(weapons.commands.fire)).toHaveLength(1);
    expect(loaded(made)).toBe(5);
    holdMouse(false);
});

it.for([
    ["a tap made in the draw's last 0.2 s on its end", "late"],
    ["a press held from the pick on the draw's end", "hold"],
    ["nothing for a tap made as the hatchet goes back", "early"],
] as const)(
    "fires %s, taking the revolver from the hatchet",
    async ([, press], { createTestWorld }) => {
        const made = await standReady(createTestWorld);
        await select(made, Tool.Axe);
        await tickSeconds(made, 1.5);
        await select(made, WeaponId.Revolver);
        const pickedAt = readGameSeconds(made.world);
        if (press === "late") await tapBeforeDrawEnd(made, 0.2);
        else if (press === "hold") holdMouse(true);
        else tapFire();
        await tickUntilShots(made, 1, 1.5);
        if (press === "hold") holdMouse(false);
        await tick(made);
        if (press === "early") {
            expect(listSent(weapons.commands.fire)).toHaveLength(0);
            expect(loaded(made)).toBe(6);
            return;
        }
        const [shot] = listSent(weapons.commands.fire);
        const pose = made.character.get(GunPoseTrait);
        expect(shot?.atSeconds).toBe(pose?.drawnAtSeconds);
        expect((shot?.atSeconds ?? 0) - pickedAt).toBeGreaterThan(drawSeconds);
        expect(loaded(made)).toBe(5);
    },
);

it("drops a tap made in the draw's last 0.2 s once the hatchet is chosen before the draw's end", async ({
    createTestWorld,
}) => {
    const made = await standReady(createTestWorld);
    await select(made, WeaponId.Revolver);
    await tapBeforeDrawEnd(made, 0.2);
    await tick(made);
    await select(made, Tool.Axe);
    await tickSeconds(made, 1.5);
    expect(listSent(weapons.commands.fire)).toHaveLength(0);
    expect(loaded(made)).toBe(6);
});

it("drops a press held through the revolver's draw once the rifle is chosen before its end: no shot from either", async ({
    createTestWorld,
}) => {
    const made = await standReady(createTestWorld);
    await select(made, WeaponId.Revolver);
    holdMouse(true);
    await tick(made);
    await select(made, WeaponId.Rifle);
    await tickSeconds(made, 1.5);
    holdMouse(false);
    expect(listSent(weapons.commands.fire)).toHaveLength(0);
    expect(loaded(made)).toBe(6);
    expect(made.character.get(MagazineTrait)?.loaded[WeaponId.Rifle]).toBe(5);
});

/** Takes the revolver back after `stowSeconds` of its stow, with a mouse
 *  click in the same frame as the key, before the page steps the pick. */
async function clickOnRedraw(made: Ready, stowSeconds: number) {
    await select(made, WeaponId.Revolver);
    await tickSeconds(made, 1);
    selectGun(made.world, made, null);
    await tickSeconds(made, stowSeconds);
    selectGun(made.world, made, WeaponId.Revolver);
    const clickedAt = readGameSeconds(made.world);
    act(() => {
        holdMouse(true);
        holdMouse(false);
    });
    await tick(made);
    const drawnAtSeconds =
        made.character.get(GunPoseTrait)?.drawnAtSeconds ?? 0;
    return { remainingDrawSeconds: drawnAtSeconds - clickedAt, drawnAtSeconds };
}

it("fires a click made as the revolver is taken back during its stow, where the draw left ends within 0.25 s", async ({
    createTestWorld,
}) => {
    const made = await standReady(createTestWorld);
    const { remainingDrawSeconds, drawnAtSeconds } = await clickOnRedraw(
        made,
        0.15,
    );
    //  The draw goes on from where the stow stands, well short of 0.4 s.
    expect(remainingDrawSeconds).toBeGreaterThan(0.05);
    expect(remainingDrawSeconds).toBeLessThan(0.25);
    await tickUntilShots(made, 1, 1);
    const [shot] = listSent(weapons.commands.fire);
    expect(shot?.atSeconds).toBe(drawnAtSeconds);
    await tick(made);
    expect(loaded(made)).toBe(5);
});

it("fires nothing for a click made as the revolver is taken again once its stow is whole, the draw's full 0.4 s ahead", async ({
    createTestWorld,
}) => {
    const made = await standReady(createTestWorld);
    const { remainingDrawSeconds } = await clickOnRedraw(made, 1);
    expect(remainingDrawSeconds).toBeGreaterThan(0.3);
    await tickSeconds(made, 1);
    expect(listSent(weapons.commands.fire)).toHaveLength(0);
    expect(loaded(made)).toBe(6);
});

/** Frames a second, and whether a tap made one frame earlier than the
 *  whole window before the gun opens: the window's edge. */
const windowEdges = [
    [20, false],
    [20, true],
    [60, false],
    [60, true],
] as const;

it.for(windowEdges)(
    "fires a tap made exactly 0.25 s of frames before the revolver opens and nothing for one a frame earlier, at %i frames a second, a frame earlier: %s",
    async ([framesPerSecond, isFrameEarlier], { createTestWorld }) => {
        const made = await standReady(createTestWorld);
        const stepsPerFrame = readTickRate(made.world) / framesPerSecond;
        expect(Number.isInteger(stepsPerFrame)).toBe(true);
        const frame = async () => {
            act(() => made.step(stepsPerFrame));
            await act(() => made.view.advanceFrames(1, 1 / framesPerSecond));
        };
        //  Drawn and put away, so the next take is a whole new draw, then
        //  enough frames for the page's summed clock to drift.
        await select(made, WeaponId.Revolver);
        selectGun(made.world, made, null);
        for (let index = 0; index < 200; index++) await frame();
        await select(made, WeaponId.Revolver);
        const readDrawnAt = () =>
            made.character.get(GunPoseTrait)?.drawnAtSeconds ?? 0;
        for (
            let index = 0;
            index < 20 && readDrawnAt() <= readGameSeconds(made.world);
            index++
        )
            await frame();
        const drawnAt = readDrawnAt();
        //  The first frame that reads the gun drawn, counted from now, from
        //  the world's steps, since game seconds hold four decimals.
        const stepsLeft = Math.round(
            (drawnAt - readGameSeconds(made.world)) * readTickRate(made.world),
        );
        const openFrame = Math.ceil(stepsLeft / stepsPerFrame);
        const openAt =
            readGameSeconds(made.world) +
            (openFrame * stepsPerFrame) / readTickRate(made.world);
        const windowFrames = Math.round(0.25 * framesPerSecond);
        const tapFrame = openFrame - windowFrames - (isFrameEarlier ? 1 : 0);
        expect(tapFrame).toBeGreaterThanOrEqual(0);
        for (let index = 0; index < tapFrame; index++) await frame();
        tapFire();
        for (let index = 0; index < framesPerSecond; index++) await frame();
        const shots = listSent(weapons.commands.fire);
        if (isFrameEarlier) expect(shots).toHaveLength(0);
        else {
            //  On the first frame that reads the gun drawn.
            expect(shots).toHaveLength(1);
            expect(shots[0]?.atSeconds).toBeCloseTo(openAt, 3);
        }
    },
);

it.for([
    ["a free look held and let go", "look"],
    ["a sprint", "sprint"],
    ["the loading screen over the game", "loading"],
] as const)(
    "drops a tap made in the draw's last 0.2 s from the hatchet where %s comes before the revolver's draw's end",
    async ([, interruption], { createTestWorld }) => {
        const made = await standReady(createTestWorld);
        await select(made, Tool.Axe);
        await tickSeconds(made, 1.5);
        await select(made, WeaponId.Revolver);
        await tapBeforeDrawEnd(made, 0.2);
        await tick(made);
        //  The look and the screen end inside the tap's window, so only
        //  the drop keeps the tap from firing on the draw's end.
        if (interruption === "look") {
            page.isFreeLook = true;
            await tickSeconds(made, 0.05);
            page.isFreeLook = false;
        } else if (interruption === "loading") {
            useLoading.setState({ covered: true });
            undo.push(() => useLoading.setState({ covered: false }));
            await tickSeconds(made, 0.05);
            useLoading.setState({ covered: false });
        } else {
            sendPlayerInput(made.character, characters.inputs.move, {
                x: 0,
                y: 1,
            });
            sendPlayerInput(made.character, sprinting.inputs.sprint, true);
            await tickSeconds(made, 0.05);
            expect(isSprinting(made.character)).toBe(true);
            sendPlayerInput(made.character, sprinting.inputs.sprint, false);
            sendPlayerInput(made.character, characters.inputs.move, {
                x: 0,
                y: 0,
            });
        }
        await tickSeconds(made, 1.5);
        expect(listSent(weapons.commands.fire)).toHaveLength(0);
        expect(loaded(made)).toBe(6);
    },
);

it("shows a shot the room refuses inside the draw, its flash and its round, then takes the round back", async ({
    createTestWorld,
}) => {
    const made = await standReady(createTestWorld);
    //  Drawn and counted, then put away and taken again: the press comes
    //  inside the second draw.
    await select(made, WeaponId.Revolver);
    await tickSeconds(made, 1);
    writeCommand(requireAuthority(made.world), made.player, {
        command: inventory.commands.select,
        payload: { hotbarSlot: -1 },
        entity: made.character,
    });
    await tickSeconds(made, 1);
    await select(made, WeaponId.Revolver);
    expect(readHands(made.world)[WeaponId.Revolver].loaded).toBe(6);
    //  A shot fired on a record the room no longer holds, as the
    //  adjacent-tick case in test/weapons/drawnShot.test.ts refuses one.
    page.isDrawnEarly = true;
    undo.push(() => {
        page.isDrawnEarly = false;
    });
    tapFire();
    page.isDrawnEarly = false;
    //  The page fired it: the shot left, the gun flashed and spent a round
    //  on the page's own count, with its report and its recoil.
    expect(listSent(weapons.commands.fire)).toHaveLength(1);
    expect(readGunShot(made.character)?.gun).toBe(WeaponId.Revolver);
    expect(readHands(made.world)[WeaponId.Revolver].loaded).toBe(5);
    await tickSeconds(made, 1);
    //  The room refused it and spent nothing, and the page's count takes
    //  the room's back.
    expect(loaded(made)).toBe(6);
    expect(readHands(made.world)[WeaponId.Revolver].loaded).toBe(6);
});
