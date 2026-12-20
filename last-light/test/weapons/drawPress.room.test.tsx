// @vitest-environment node
import { act, create } from "@react-three/test-renderer";
import {
    pressAction,
    readyRendererForTest,
    trackMovementKeys,
    useLoading,
    useRoom,
    Views,
    WorldProvider,
} from "@spawnite/engine";
import {
    ItemInHandTrait,
    readControlled,
    TransformTrait,
    readGameSeconds,
    readLocalCharacter,
    sendCommand,
    type Entity,
    type TickRate,
} from "@spawnite/engine/core";
import { inventory } from "@spawnite/engine/inventory";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test runs a room, as the room's testing entry serves it
import {
    StallDirection,
    startTestRoom,
    type TestPage,
    type TestRoom,
} from "@spawnite/room/testing";
import { afterEach, expect, it, vi } from "vitest";
import { game } from "../../src/game";
import { GatherTrait } from "../../src/gathering/gather";
import type { PlacedSite } from "../../src/gathering/forestSites";
import { NodeKind } from "../../src/gathering/resources";
import { SwingClick } from "../../src/gathering/SwingClick";
import { Tool } from "../../src/gathering/tool";
import { WeaponId } from "../../src/weapons/arms";
import { arms } from "../../src/weapons/arms.plugin";
import { useGunPage } from "../../src/weapons/gunStore";
import { drawSeconds } from "../../src/weapons/gunClips";
import { GunPoseTrait } from "../../src/weapons/gunPoses";
import { isDrawnOnPage } from "../../src/weapons/pageGuns";
import { MagazineTrait } from "../../src/weapons/rules";
import { WoodsmanGuns } from "../../src/weapons/WoodsmanGuns";

//  The player's own trigger over a real room: a tap made in the
//  revolver's draw's last quarter second waits for the draw and fires on
//  its end, and the room takes the shot, at 20 and 60 ticks a second and
//  with the player's upload stalled 300 ms as it leaves. An earlier tap
//  fires nothing, and a press held from the pick fires on the draw's end.
//  Every shot the page sends through a swap away and back inside an
//  upload stall is taken: picks that land in time run on their own ticks,
//  picks stalled together land and run together, and a lone late pick
//  shows in the room's record before the trigger reads it drawn. From the
//  hatchet a held press fires once the hatchet's return and the draw end,
//  on links up to 700 ms, and a tap made as it goes back fires nothing. A
//  press held from the same frame as the key, before her page steps the
//  pick, is kept for the revolver, unless the hatchet's swing
//  took it.
//  The real trigger under `WoodsmanGuns` on Ada's page, with the click's
//  swing beside it, as
//  test/weapons/drawPress.test.tsx mounts it on a world played alone.
//  Mocked: `HeldGun`, `GunsHud` and `ModelView`, which draw models and the
//  HUD, and `isCursorCaptured`, since a test has no pointer lock. Her
//  page's window, its document and the room store's shot send stand in
//  for the page's own, as the test's comments in `openRoom` say.

vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    ModelView: () => null,
    isCursorCaptured: () => true,
}));
vi.mock("../../src/weapons/HeldGun", () => ({ HeldGun: () => null }));
vi.mock("../../src/weapons/GunsHud", () => ({ GunsHud: () => null }));

let room: TestRoom | undefined;
const undo: (() => unknown)[] = [];
afterEach(async () => {
    for (const each of undo.splice(0).reverse()) await each();
    await room?.close();
    room = undefined;
});

/** Each test opens a room on the default ground and a page: about 10 s on
 *  a quiet machine, so a busy one needs room past vitest's default. */
const roomTestMilliseconds = 180_000;

interface Sent {
    count: number;
    atSeconds: number[];
    onSend?: () => void;
    /** From a tap, her page's game seconds on the first frame her page
     *  reads the revolver drawn, the first a shot may leave on. */
    readyAt?: number | null;
}

interface Opened {
    opened: TestRoom;
    ada: TestPage;
    own: Entity;
    keeper: Entity;
    tickRate: TickRate;
    /** The shots Ada's page sent, each with her page's game seconds as
     *  it left, and a hook run as one leaves. */
    sent: Sent;
    /** Steps the room and Ada's page one tick, then draws one of her
     *  page's frames, as her page's loop runs them. */
    tick: () => Promise<void>;
    /** Her page's window and the canvas her trigger reads the mouse on. */
    page: EventTarget;
    canvas: { ownerDocument: { pointerLockElement: unknown } };
    /** The node her crosshair aims at, which her click's swing reads. */
    aimed: { site: PlacedSite | null };
}

/** A room at `tickRate` with Ada's page over a link of `latency`
 *  milliseconds there and back, her trigger mounted on it, her revolver
 *  put away. */
async function openRoom(
    tickRate: TickRate,
    latencyMilliseconds: number,
    { isSwingFirst = false }: { isSwingFirst?: boolean } = {},
): Promise<Opened> {
    room = await startTestRoom({ game, scene: () => null, tickRate });
    const opened = room;
    const [ada] = await opened.joinPages([
        { name: "Ada", link: { latencyMilliseconds } },
    ]);
    await opened.playUntil(() => readLocalCharacter(ada.world) !== null, {
        maxSeconds: 5,
    });
    const own = readLocalCharacter(ada.world);
    if (!own) throw new Error("Ada's page has no own keeper.");
    const [keeper] = readControlled(opened.world, ada.player);
    if (!keeper) throw new Error("Ada has no keeper on the room.");
    useGunPage.setState({ drawn: null });
    //  The trigger listens for the mouse on the page's window, which a
    //  room's node run lacks, and the room starts only with none: a bare
    //  target stands in once it has, and no pointer event comes. The tap
    //  comes as the touch Fire button sends it.
    const page = Object.assign(new EventTarget(), {
        navigator: { platform: "Linux" },
        document: new EventTarget(),
    });
    vi.stubGlobal("window", page);
    //  The Fire button's finger check reads what the press met as an
    //  element, which a bare target is not.
    vi.stubGlobal("Element", class {});
    undo.push(() => vi.unstubAllGlobals());
    //  Her page's key table, which a press reads.
    undo.push(trackMovementKeys(page as Window, ada.world));
    //  Her shots leave by her page's link, naming the tick it steps next,
    //  as the page's own loop sends them.
    const sent: Sent = { count: 0, atSeconds: [] };
    const { sendShot } = useRoom.getState();
    useRoom.setState({
        sendShot: ({ weapon, origin, direction }) => {
            sent.count++;
            sent.atSeconds.push(readGameSeconds(ada.world));
            sent.onSend?.();
            return ada.sendShot({ weapon, origin, direction });
        },
    });
    undo.push(() => useRoom.setState({ sendShot }));
    await readyRendererForTest();
    const aimed: Opened["aimed"] = { site: null };
    let canvas: Opened["canvas"] | undefined;
    const swing = (
        <SwingClick findAimed={() => aimed.site} findChosenSite={() => null} />
    );
    const view = await create(
        <WorldProvider world={ada.world}>
            {/* The click's swing, at the node `aimed` holds, before or
                after the trigger, which hears a click in that order. */}
            {isSwingFirst && swing}
            <Views>
                <WoodsmanGuns entity={own} />
            </Views>
            {!isSwingFirst && swing}
        </WorldProvider>,
        {
            //  Its canvas's document, which the trigger watches for the
            //  pointer lock: a bare target, holding none.
            beforeReturn: (made) => {
                canvas = Object.assign(made, {
                    ownerDocument: Object.assign(new EventTarget(), {
                        pointerLockElement: null,
                    }),
                });
                return canvas;
            },
        },
    );
    undo.push(() => act(() => view.unmount()));
    const seconds = 1 / tickRate;
    const tick = async () => {
        await opened.play(seconds);
        await act(() => view.advanceFrames(1, seconds));
        if (
            sent.readyAt === null &&
            isDrawnOnPage(ada.world, own, WeaponId.Revolver)
        )
            sent.readyAt = readGameSeconds(ada.world);
    };
    if (!canvas) throw new Error("Ada's page drew no canvas.");
    const made = {
        opened,
        ada,
        own,
        keeper,
        tickRate,
        sent,
        tick,
        page,
        canvas,
        aimed,
    };
    await tickSeconds(made, 1);
    pick(made, -1);
    await tickSeconds(made, 1);
    return made;
}

async function tickSeconds(made: Opened, seconds: number) {
    const ticks = Math.max(1, Math.round(seconds * made.tickRate));
    for (let index = 0; index < ticks; index++) await made.tick();
}

/** Presses the hotbar's `hotbarSlot` on Ada's page, -1 to put the hand's
 *  item away, as her key sends it. */
function pick({ ada, own }: Opened, hotbarSlot: number) {
    void sendCommand(
        ada.world,
        inventory.commands.select,
        { hotbarSlot },
        { entity: own },
    );
}

/** Presses the revolver's slot and ticks until Ada's trigger has it as
 *  her drawn gun, the first frame a press is read for it. */
async function takeRevolver(made: Opened) {
    pick(made, 0);
    for (let ticks = 0; ticks < made.tickRate; ticks++) {
        await made.tick();
        if (useGunPage.getState().drawn === WeaponId.Revolver) return;
    }
    throw new Error("Ada's trigger never took the revolver.");
}

/** Taps Fire, pressed and let go at once, as the touch Fire button does,
 *  and notes the first frame after it that her page reads the revolver
 *  drawn. */
function tapFire({ sent }: Opened) {
    sent.readyAt = null;
    act(() => pressAction(arms.actions.fire));
}

/** Takes the revolver from Ada's empty hand, clicking in the pick's
 *  frame where `isClickedOnPick`, and taps Fire once its draw ends within
 *  `seconds`. The draw ends `drawSeconds` past the tick her page reads as
 *  the pick leaves, which the room's record of it is checked against.
 *  Her page's own record of the pose comes a round trip late. */
async function tapBeforeDrawEnd(
    made: Opened,
    seconds: number,
    { isClickedOnPick = false }: { isClickedOnPick?: boolean } = {},
) {
    const step = 1 / made.tickRate;
    const drawnAtSeconds = readGameSeconds(made.ada.world) + drawSeconds;
    const readLeft = () => drawnAtSeconds - readGameSeconds(made.ada.world);
    pick(made, 0);
    if (isClickedOnPick) clickMouse(made);
    for (
        let ticks = 0;
        useGunPage.getState().drawn !== WeaponId.Revolver ||
        readLeft() > seconds + 1e-6;
        ticks++
    ) {
        if (ticks > made.tickRate)
            throw new Error("Ada's trigger never took the revolver in time.");
        await made.tick();
    }
    //  Her page's clock can step two ticks in one of the room's.
    expect(readLeft()).toBeGreaterThanOrEqual(seconds - step - 1e-6);
    tapFire(made);
    return drawnAtSeconds;
}

/** Expects the room's draw to end at `drawnAt`, the end a tap was timed
 *  against. */
function expectDrawnAt({ keeper }: Opened, drawnAt: number) {
    expect(keeper.get(GunPoseTrait)?.drawnAtSeconds).toBeCloseTo(drawnAt, 6);
}

/** Presses the mouse's left button on her page, `isDown`, or lets it
 *  go, with her pointer locked to the canvas, as she plays. A press notes
 *  the first frame after it that her page reads the revolver drawn. */
function holdMouse(made: Opened, isDown: boolean) {
    if (isDown) made.sent.readyAt = null;
    made.canvas.ownerDocument.pointerLockElement = made.canvas;
    made.page.dispatchEvent(
        Object.assign(new Event(isDown ? "pointerdown" : "pointerup"), {
            pointerType: "mouse",
            pointerId: 1,
            button: 0,
            buttons: isDown ? 1 : 0,
        }),
    );
}

/** Clicks the mouse's left button on her page, pressed and let go at
 *  once: what a click with no gun drawn reaches. */
function clickMouse(made: Opened) {
    act(() => {
        holdMouse(made, true);
        holdMouse(made, false);
    });
}

const loaded = (keeper: Entity) =>
    keeper.get(MagazineTrait)?.loaded[WeaponId.Revolver];

/** Expects one shot sent, on the first frame her page reads the revolver
 *  drawn, never before the room's draw's end, and taken: one round spent. */
function expectOneShotOnReady({ keeper, sent }: Opened) {
    expect(sent.count).toBe(1);
    expect(sent.atSeconds[0]).toBe(sent.readyAt);
    expect(sent.atSeconds[0]).toBeGreaterThanOrEqual(
        keeper.get(GunPoseTrait)?.drawnAtSeconds ?? Infinity,
    );
    expect(loaded(keeper)).toBe(5);
}

/** Expects that one shot to leave on the room's draw's end itself, where
 *  no swap left her page waiting for the room's record. */
function expectOneShotOnDrawEnd(made: Opened) {
    expectOneShotOnReady(made);
    expect(made.sent.atSeconds[0]).toBe(
        made.keeper.get(GunPoseTrait)?.drawnAtSeconds,
    );
}

/** Ada's tap through the revolver's draw from her empty hand: the tick
 *  rate, the link there and back in milliseconds, the tap's time before
 *  the draw's end in seconds, and whether it fires. A tap fires where her
 *  page reads the gun drawn within 0.25 s of it, `drawPressSeconds` in
 *  src/weapons/Trigger.tsx. At 20 ticks a second her page reads it 0.1 s
 *  past the draw's end on a 300 ms link and 0.25 s past it on a 500 ms
 *  one, as the room's record of the pick reaches her, so a tap 0.2 s
 *  before the end is lost there. */
const tapsBeforeDrawEnd = [
    [20, 100, 0.35, false],
    [20, 100, 0.2, true],
    [20, 100, 0.1, true],
    [60, 100, 0.35, false],
    [60, 100, 0.3, false],
    [60, 100, 0.2, true],
    [60, 100, 0.1, true],
    [20, 250, 0.2, true],
    [20, 300, 0.2, false],
    [20, 300, 0.1, true],
    [60, 300, 0.2, true],
    [20, 500, 0.2, false],
] as const;

it.for(tapsBeforeDrawEnd)(
    "fires Ada's tap made before the revolver's draw's end only inside its window, %i ticks a second, a %i ms link, %f s before: %s",
    { timeout: roomTestMilliseconds },
    async ([tickRate, latency, seconds, isFired]) => {
        const made = await openRoom(tickRate, latency);
        const drawnAt = await tapBeforeDrawEnd(made, seconds);
        await tickSeconds(made, 1.5);
        expectDrawnAt(made, drawnAt);
        if (isFired) expectOneShotOnReady(made);
        else {
            expect(made.sent.count).toBe(0);
            expect(loaded(made.keeper)).toBe(6);
        }
    },
);

it.for([20, 60] as const)(
    "takes the one shot Ada's press held as she takes the revolver in hand fires on its draw's end, %i ticks a second",
    { timeout: roomTestMilliseconds },
    async (tickRate) => {
        const made = await openRoom(tickRate, 100);
        await takeRevolver(made);
        act(() => holdMouse(made, true));
        await tickSeconds(made, 1.5);
        act(() => holdMouse(made, false));
        expectOneShotOnDrawEnd(made);
    },
);

it(
    "fires nothing for Ada's tap made as she takes the revolver in hand, and keeps no press: her next tap fires on its own",
    { timeout: roomTestMilliseconds },
    async () => {
        const made = await openRoom(20, 100);
        await takeRevolver(made);
        tapFire(made);
        await tickSeconds(made, 1.5);
        expect(made.sent.count).toBe(0);
        expect(loaded(made.keeper)).toBe(6);
        const tappedAt = readGameSeconds(made.ada.world);
        tapFire(made);
        await tickSeconds(made, 0.5);
        expect(made.sent.count).toBe(1);
        expect(made.sent.atSeconds[0]).toBe(tappedAt);
        expect(loaded(made.keeper)).toBe(5);
    },
);

it(
    "takes the shot Ada's tap fires on the revolver's draw's end where her upload stalls 300 ms as it leaves",
    { timeout: roomTestMilliseconds },
    async () => {
        const made = await openRoom(20, 100);
        //  Stalled as the shot leaves.
        made.sent.onSend = () =>
            made.ada.stallLink(0.3, { direction: StallDirection.ToRoom });
        expectDrawnAt(made, await tapBeforeDrawEnd(made, 0.1));
        let takenAt: number | null = null;
        for (let ticks = 0; ticks < 40 && takenAt === null; ticks++) {
            await made.tick();
            if (loaded(made.keeper) === 5)
                takenAt = readGameSeconds(made.opened.world);
        }
        await tickSeconds(made, 0.5);
        expectOneShotOnDrawEnd(made);
        //  The room took it well past the tick it names, judged as it
        //  landed.
        expect((takenAt ?? 0) - (made.sent.atSeconds[0] ?? 0)).toBeGreaterThan(
            0.1,
        );
    },
);

/** Corners of a swap inside an upload stall that the room runs on the
 *  picks' own ticks: the tick rate, the link there and back in
 *  milliseconds, and the longest stall that still lands the picks in time,
 *  from a sweep of 56 cases. A longer stall lands both picks together, and
 *  the room's draw stands, as the case after these holds. */
const stalledSwaps = [
    [20, 100, 0.22],
    [20, 300, 0.32],
    [60, 100, 0.12],
    [60, 300, 0.27],
] as const;

it.for(stalledSwaps)(
    "takes the shot Ada's held press fires after she puts the revolver away and takes it out again inside an upload stall, %i ticks a second, a %i ms link, a %f s stall",
    { timeout: roomTestMilliseconds },
    async ([tickRate, latency, stallSeconds]) => {
        const made = await openRoom(tickRate, latency);
        await takeRevolver(made);
        await tickSeconds(made, 1.5);
        expect(loaded(made.keeper)).toBe(6);
        const drawnFrom = made.keeper.get(GunPoseTrait)?.drawnFromSeconds ?? 0;
        //  Both picks and the tap leave inside the stall, and the stream
        //  runs on past the picks while they wait in it.
        made.ada.stallLink(stallSeconds, { direction: StallDirection.ToRoom });
        pick(made, -1);
        await made.tick();
        await made.tick();
        await takeRevolver(made);
        const pickedAt = readGameSeconds(made.ada.world);
        act(() => holdMouse(made, true));
        await tickSeconds(made, 2);
        act(() => holdMouse(made, false));
        //  The room ran the swap, on the pick's own tick, the one before
        //  the page's read of it: its record holds the new draw.
        const pose = made.keeper.get(GunPoseTrait);
        expect(pose?.drawnFromSeconds).toBeGreaterThan(drawnFrom);
        expect(pose?.drawnFromSeconds).toBeLessThan(pickedAt);
        expectOneShotOnReady(made);
    },
);

it(
    "takes the shot Ada's held press fires on the old draw where her upload stalls past the room's window for her picks, which it refuses",
    { timeout: roomTestMilliseconds },
    async () => {
        const made = await openRoom(20, 100);
        await takeRevolver(made);
        await tickSeconds(made, 1.5);
        const drawnFrom = made.keeper.get(GunPoseTrait)?.drawnFromSeconds;
        made.ada.stallLink(0.4, { direction: StallDirection.ToRoom });
        pick(made, -1);
        await made.tick();
        await made.tick();
        await takeRevolver(made);
        act(() => holdMouse(made, true));
        await tickSeconds(made, 2);
        act(() => holdMouse(made, false));
        expect(made.keeper.get(GunPoseTrait)?.drawnFromSeconds).toBe(drawnFrom);
        expectOneShotOnReady(made);
    },
);

/** A return stalled past its tick, which the room runs as it lands, and
 *  one stalled past the room's window for it, which it refuses. */
const lateReturns = [
    ["runs it late", 0.4, true],
    ["refuses it", 0.8, false],
] as const;

it.for(lateReturns)(
    "takes every shot Ada's page sends where the room puts the revolver away on time and %s, her return stalled",
    { timeout: roomTestMilliseconds },
    async ([, stallSeconds, isRun]) => {
        const made = await openRoom(20, 100);
        await takeRevolver(made);
        await tickSeconds(made, 1.5);
        pick(made, -1);
        await tickSeconds(made, 0.3);
        made.ada.stallLink(stallSeconds, { direction: StallDirection.ToRoom });
        await takeRevolver(made);
        const pickedAt = readGameSeconds(made.ada.world);
        act(() => holdMouse(made, true));
        await tickSeconds(made, 2);
        act(() => holdMouse(made, false));
        if (isRun) {
            //  The room's draw starts as the return lands, past its tick:
            //  the page's trigger waited for it, since the record showed
            //  the revolver put away meanwhile.
            expect(
                made.keeper.get(GunPoseTrait)?.drawnFromSeconds,
            ).toBeGreaterThan(pickedAt);
            expectOneShotOnReady(made);
        } else {
            //  The room's hand stays empty, and the page's guess of the
            //  revolver is taken back with the press it kept.
            expect(made.keeper.get(ItemInHandTrait)?.right ?? null).toBeNull();
            expect(made.sent.count).toBe(0);
            expect(loaded(made.keeper)).toBe(6);
        }
    },
);

it(
    "takes the shot Ada's held press fires where her put-away lands late and her return on time",
    { timeout: roomTestMilliseconds },
    async () => {
        const made = await openRoom(20, 100);
        await takeRevolver(made);
        await tickSeconds(made, 1.5);
        const drawnFrom = made.keeper.get(GunPoseTrait)?.drawnFromSeconds;
        made.ada.stallLink(0.4, { direction: StallDirection.ToRoom });
        pick(made, -1);
        await tickSeconds(made, 0.35);
        await takeRevolver(made);
        act(() => holdMouse(made, true));
        await tickSeconds(made, 2);
        act(() => holdMouse(made, false));
        //  The room put the revolver away as the stall let go and drew it
        //  again on the return: the shot leaves on that draw.
        expect(made.keeper.get(ItemInHandTrait)?.right).toBe(WeaponId.Revolver);
        expect(made.keeper.get(GunPoseTrait)?.drawnFromSeconds).toBeGreaterThan(
            drawnFrom ?? Infinity,
        );
        expectOneShotOnReady(made);
    },
);

/** A press made one tick after Ada takes the revolver with the hatchet
 *  in hand, which goes back to her belt first: the tick rate, the link
 *  there and back in milliseconds, and an upload stall from the pick in
 *  seconds. A held press waits for the draw's end on every link. A tap
 *  waits 0.25 s from its click, less than the hatchet's return and the
 *  draw, so it fires on none. */
const hatchetReturns = [
    [20, 100, 0],
    [20, 300, 0],
    [60, 300, 0],
    [20, 300, 0.2],
    [60, 400, 0.3],
    [20, 400, 0],
    [20, 500, 0],
    [20, 300, 0.4],
    [20, 700, 0],
] as const;

/** Puts the hatchet in Ada's hand and waits for its equip. */
async function takeHatchet(made: Opened) {
    pick(made, 2);
    await tickSeconds(made, 2);
    expect(made.keeper.get(ItemInHandTrait)?.right).toBe(Tool.Axe);
}

it.for(hatchetReturns)(
    "fires nothing for Ada's tap made as the hatchet goes back to her belt, %i ticks a second, a %i ms link, a %f s upload stall",
    { timeout: roomTestMilliseconds },
    async ([tickRate, latency, stallSeconds]) => {
        const made = await openRoom(tickRate, latency);
        await takeHatchet(made);
        if (stallSeconds > 0)
            made.ada.stallLink(stallSeconds, {
                direction: StallDirection.ToRoom,
            });
        pick(made, 0);
        await made.tick();
        tapFire(made);
        await tickSeconds(made, 2.5);
        expect(made.sent.count).toBe(0);
        expect(loaded(made.keeper)).toBe(6);
    },
);

it.for(hatchetReturns)(
    "takes the one shot Ada's press held as the hatchet goes back to her belt fires on the draw's end, %i ticks a second, a %i ms link, a %f s upload stall",
    { timeout: roomTestMilliseconds },
    async ([tickRate, latency, stallSeconds]) => {
        const made = await openRoom(tickRate, latency);
        await takeHatchet(made);
        if (stallSeconds > 0)
            made.ada.stallLink(stallSeconds, {
                direction: StallDirection.ToRoom,
            });
        pick(made, 0);
        await made.tick();
        act(() => holdMouse(made, true));
        await tickSeconds(made, 2.5);
        act(() => holdMouse(made, false));
        await tickSeconds(made, 0.5);
        expectOneShotOnReady(made);
    },
);

it.for([20, 60] as const)(
    "takes the one shot Ada's press fires where she holds it from the same frame as she takes the revolver, before her page steps the pick, %i ticks a second",
    { timeout: roomTestMilliseconds },
    async (tickRate) => {
        const made = await openRoom(tickRate, 100);
        pick(made, 0);
        act(() => holdMouse(made, true));
        await tickSeconds(made, 1.5);
        act(() => holdMouse(made, false));
        expectOneShotOnDrawEnd(made);
    },
);

it.for([20, 60] as const)(
    "fires nothing where Ada taps in the same frame as she takes the revolver, before her page steps the pick, %i ticks a second",
    { timeout: roomTestMilliseconds },
    async (tickRate) => {
        const made = await openRoom(tickRate, 100);
        pick(made, 0);
        clickMouse(made);
        await tickSeconds(made, 1.5);
        expect(made.keeper.get(ItemInHandTrait)?.right).toBe(WeaponId.Revolver);
        expect(made.sent.count).toBe(0);
        expect(loaded(made.keeper)).toBe(6);
    },
);

it.for([20, 60] as const)(
    "fires nothing where Ada holds a press from the same frame as she takes the revolver from the hatchet, a click the hatchet's swing takes, %i ticks a second",
    { timeout: roomTestMilliseconds },
    async (tickRate) => {
        const made = await openRoom(tickRate, 100);
        await takeHatchet(made);
        const before = made.keeper.get(GatherTrait)?.swingStartAtSeconds;
        pick(made, 0);
        act(() => holdMouse(made, true));
        await tickSeconds(made, 2.5);
        act(() => holdMouse(made, false));
        //  The click went to the hatchet's swing, which the room refused,
        //  since the pick ran first: no swing, and no shot kept for the
        //  revolver.
        expect(made.keeper.get(GatherTrait)?.swingStartAtSeconds).toBe(before);
        expect(made.keeper.get(ItemInHandTrait)?.right).toBe(WeaponId.Revolver);
        expect(made.sent.count).toBe(0);
        expect(loaded(made.keeper)).toBe(6);
    },
);

it(
    "fires once where Ada taps in the frame she takes the revolver and again in the draw's last 0.1 s",
    { timeout: roomTestMilliseconds },
    async () => {
        const made = await openRoom(20, 100);
        await tapBeforeDrawEnd(made, 0.1, { isClickedOnPick: true });
        await tickSeconds(made, 1.5);
        expect(made.sent.count).toBe(1);
        expect(loaded(made.keeper)).toBe(5);
    },
);

it.for([
    ["after", false],
    ["before", true],
] as const)(
    "fires nothing where Ada's press held from the frame she takes the revolver goes to the tree her crosshair aims at, the swing's listener %s the trigger's",
    { timeout: roomTestMilliseconds },
    async ([, isSwingFirst]) => {
        const made = await openRoom(20, 100, { isSwingFirst });
        await takeHatchet(made);
        const feet = made.own.get(TransformTrait)?.position;
        made.aimed.site = {
            id: "aimed-tree",
            kind: NodeKind.MarkedTree,
            x: (feet?.x ?? 0) + 1,
            z: feet?.z ?? 0,
            y: 0,
            reach: 2,
        };
        pick(made, 0);
        act(() => holdMouse(made, true));
        await tickSeconds(made, 2.5);
        act(() => holdMouse(made, false));
        expect(made.keeper.get(ItemInHandTrait)?.right).toBe(WeaponId.Revolver);
        expect(made.sent.count).toBe(0);
        expect(loaded(made.keeper)).toBe(6);
    },
);

it(
    "fires nothing where Ada presses with an empty hand and holds, the loading screen covers the game for a frame, and she takes the revolver within the click's wait",
    { timeout: roomTestMilliseconds },
    async () => {
        const made = await openRoom(60, 100);
        act(() => holdMouse(made, true));
        useLoading.setState({ covered: true });
        undo.push(() => useLoading.setState({ covered: false }));
        await made.tick();
        useLoading.setState({ covered: false });
        pick(made, 0);
        await tickSeconds(made, 1.5);
        act(() => holdMouse(made, false));
        expect(made.keeper.get(ItemInHandTrait)?.right).toBe(WeaponId.Revolver);
        expect(made.sent.count).toBe(0);
        expect(loaded(made.keeper)).toBe(6);
    },
);

it.for([
    ["held", true],
    ["tapped", false],
] as const)(
    "waits out a 1.5 s stall of what the room sends Ada's page for a press %s as she takes the revolver from her empty hand",
    { timeout: roomTestMilliseconds },
    async ([, isHeld]) => {
        const made = await openRoom(20, 100);
        //  The room's record of the draw reaches her page 1.5 s late.
        made.ada.stallLink(1.5, { direction: StallDirection.ToPage });
        await takeRevolver(made);
        if (isHeld) act(() => holdMouse(made, true));
        else tapFire(made);
        await tickSeconds(made, 3);
        if (isHeld) {
            act(() => holdMouse(made, false));
            expectOneShotOnReady(made);
        } else {
            expect(made.sent.count).toBe(0);
            expect(loaded(made.keeper)).toBe(6);
        }
    },
);
