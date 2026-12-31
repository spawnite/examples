// @vitest-environment node
import { act, create } from "@react-three/test-renderer";
import { useEvent, WorldProvider } from "@spawnite/engine";
import {
    emitEvent,
    readControlled,
    readGameSeconds,
    setTrait,
    type Entity,
} from "@spawnite/engine/core";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test runs a room, as the room's testing entry serves it
import {
    StallDirection,
    type TestPage,
    type TestRoom,
} from "@spawnite/room/testing";
import { drainEvents, type WritableWorld } from "@spawnite/engine/testing";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CarTrait } from "../../../src/car/car";
import { game } from "../../../src/game";
import { readLocalMatch } from "../../../src/hud/match/localMatch";
import {
    readRefereeSeconds,
    useFinalTouchFlashes,
    useLockoutTouches,
    type LockoutTouches,
} from "../../../src/hud/match/touchCues";
import { playTouchThird } from "../../../src/hud/match/touchSounds";
import {
    findMatchEntity,
    MatchPhase,
    readMatch,
    TouchCountedEvent,
} from "../../../src/rules/match";
import { startMatch } from "../../../src/rules/rally";
import { Side } from "../../../src/rules/sides";
import { Court } from "../../../src/scenes/Court";
import { findTuningEntity, TuningTrait } from "../../../src/tuning/tuning";
import { timeout } from "../../ball/hitRoom";
import { startPracticeRoom } from "../../practice/practiceRoom";

//  The touch cues from a real room to the HUD's hooks on a page: the
//  referee's counted touches reach the page in order, so a page that
//  receives several room updates in one frame still flashes each side's
//  final touch and sounds the local side's once.

vi.mock("../../../src/hud/match/touchSounds", () => ({
    playTouchThird: vi.fn(),
    playTouchLocked: vi.fn(),
}));

let room: TestRoom | undefined;
let renderer: Awaited<ReturnType<typeof create>> | undefined;
/** The worlds of the pages whose hooks are mounted, each drained a frame
 *  as its frame loop drains it. */
const pageWorlds: WritableWorld[] = [];
afterEach(async () => {
    await renderer?.unmount();
    renderer = undefined;
    pageWorlds.length = 0;
    await room?.close();
    room = undefined;
    vi.mocked(playTouchThird).mockClear();
    vi.unstubAllGlobals();
});

/** What the hooks on one page showed: each flash as it started, named by
 *  its side and the touch's time, and the lockout's touches. */
interface Seen {
    starts: string[];
    /** The local sounds played by each flash's start. */
    soundsAtStart: number[];
    touches: LockoutTouches | null;
    /** Every counted touch the page heard, as recorded. */
    heard: { count: number; isFinal: boolean; side: Side }[];
}

/** The HUD's cue hooks mounted on `world`, logging into `seen`. */
async function mountCues(world: WritableWorld, seen: Seen) {
    pageWorlds.push(world);
    function Probe() {
        const flashes = useFinalTouchFlashes();
        seen.touches = useLockoutTouches();
        useEvent(TouchCountedEvent, ({ record }) => seen.heard.push(record));
        for (const side of [Side.Orange, Side.Blue]) {
            const flashAt = flashes[side]?.flashAt;
            const start = `${side}@${flashAt?.toFixed(3)}`;
            if (flashAt === undefined || seen.starts.includes(start)) continue;
            seen.starts.push(start);
            seen.soundsAtStart.push(
                vi.mocked(playTouchThird).mock.calls.length,
            );
        }
        return null;
    }
    renderer = await create(
        <WorldProvider world={world}>
            <Probe />
        </WorldProvider>,
    );
}

/** A 1v1 match on the court, Ada and Bo, the serve held for good, with
 *  Ada's page's cue hooks mounted. */
async function openMatch() {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    room = await startPracticeRoom({ game, scene: Court, seed: 1 });
    const started = room;
    const ada = await started.joinPage({ name: "Ada", seed: 1 });
    await started.play(0.5);
    const bo = await started.joinPage({ name: "Bo", seed: 2 });
    await started.play(0.5);
    await started.runAuthoritativeSystem((step) => {
        const record = findTuningEntity(step.world);
        if (!record) throw new Error("No tuning record.");
        setTrait(step, record, TuningTrait, { serveClockSeconds: 600 });
        expect(startMatch(step, { first: Side.Orange })).toBe(true);
    });
    await started.playUntil(
        () =>
            readMatch(ada.world)?.phase === MatchPhase.Playing &&
            readLocalMatch(ada.world) !== null,
    );
    const carOf = (page: TestPage) =>
        readControlled(started.world, page.player, CarTrait)[0] ?? null;
    const adaSide = readLocalMatch(ada.world)?.side;
    if (adaSide === undefined) throw new Error("Ada has no side.");
    const seen: Seen = {
        starts: [],
        soundsAtStart: [],
        touches: null,
        heard: [],
    };
    await mountCues(ada.world, seen);
    return { started, ada, bo, adaSide, seen, carOf };
}

/** Emits a counted touch on the room, now, and answers its time. */
async function emitTouch(
    started: TestRoom,
    touch: { car: Entity | null; side: Side; isFinal: boolean; count?: number },
) {
    let atSeconds = 0;
    await started.runAuthoritativeSystem((step) => {
        const match = findMatchEntity(step.world);
        if (!match) throw new Error("No match.");
        atSeconds = readGameSeconds(step);
        emitEvent(
            step,
            TouchCountedEvent,
            { count: touch.isFinal ? 3 : 1, ...touch, atSeconds },
            { entity: match },
        );
    });
    return atSeconds;
}

/** Plays `seconds` on the room and its pages, then one frame of the
 *  page's hooks. */
async function play(started: TestRoom, seconds: number) {
    for (let played = 0; played < seconds - 1e-9; played += 1 / 60) {
        await act(() => started.play(1 / 60));
        await act(() => {
            for (const world of pageWorlds) drainEvents(world);
            return renderer?.advanceFrames(1, 1 / 60);
        });
    }
}

const other = (side: Side) => (side === Side.Orange ? Side.Blue : Side.Orange);

describe("the touch cues on a page", () => {
    it(
        "flashes both final touches one stalled update brings, in order, and sounds the local side's once",
        async () => {
            const { started, ada, bo, adaSide, seen, carOf } =
                await openMatch();
            ada.stallLink(0.4, { direction: StallDirection.ToPage });
            const first = await emitTouch(started, {
                car: carOf(ada),
                side: adaSide,
                isFinal: true,
            });
            await play(started, 15 / 60);
            const second = await emitTouch(started, {
                car: carOf(bo),
                side: other(adaSide),
                isFinal: true,
            });
            //  Still held: nothing cued while the link holds both.
            await play(started, 0.05);
            expect(seen.starts).toEqual([]);
            await play(started, 0.3);
            expect(seen.starts).toEqual([
                `${adaSide}@${first.toFixed(3)}`,
                `${other(adaSide)}@${second.toFixed(3)}`,
            ]);
            expect(playTouchThird).toHaveBeenCalledTimes(1);
            //  A second frame cues nothing again.
            await play(started, 0.1);
            expect(seen.starts).toHaveLength(2);
            expect(playTouchThird).toHaveBeenCalledTimes(1);
        },
        timeout,
    );

    it(
        "flashes each of one side's final touches that one stalled update brings, in turn",
        async () => {
            const { started, ada, bo, adaSide, seen, carOf } =
                await openMatch();
            ada.stallLink(0.4, { direction: StallDirection.ToPage });
            const touch = async (
                car: Entity | null,
                side: Side,
                count: number,
                isFinal: boolean,
            ) => {
                const at = await emitTouch(started, {
                    car,
                    side,
                    count,
                    isFinal,
                });
                await play(started, 4 / 60);
                return at;
            };
            const first = await touch(carOf(ada), adaSide, 3, true);
            await touch(carOf(bo), other(adaSide), 1, false);
            await touch(null, adaSide, 1, false);
            await touch(carOf(ada), adaSide, 2, false);
            const second = await touch(null, adaSide, 3, true);
            await play(started, 0.6);
            expect(seen.starts).toEqual([
                `${adaSide}@${first.toFixed(3)}`,
                `${adaSide}@${second.toFixed(3)}`,
            ]);
            //  Each sound with its own flash, the second a turn later.
            expect(seen.soundsAtStart).toEqual([1, 2]);
        },
        timeout,
    );

    it(
        "keeps one lockout where a teammate's final touch follows the player's own, through a stall",
        async () => {
            const { started, ada, adaSide, seen, carOf } = await openMatch();
            ada.stallLink(0.3, { direction: StallDirection.ToPage });
            await emitTouch(started, {
                car: null,
                side: adaSide,
                count: 1,
                isFinal: false,
            });
            await play(started, 0.05);
            const own = await emitTouch(started, {
                car: carOf(ada),
                side: adaSide,
                count: 2,
                isFinal: false,
            });
            await play(started, 0.05);
            await emitTouch(started, {
                car: null,
                side: adaSide,
                count: 3,
                isFinal: true,
            });
            await play(started, 0.4);
            expect(seen.touches).toEqual({
                ownTouchAt: own,
                sideFinalAt: -Infinity,
            });
        },
        timeout,
    );

    it(
        "drops a final touch that arrives past the age limit, flash and sound",
        async () => {
            const { started, ada, adaSide, seen, carOf } = await openMatch();
            ada.stallLink(0.7, { direction: StallDirection.ToPage });
            await emitTouch(started, {
                car: carOf(ada),
                side: adaSide,
                isFinal: true,
            });
            await play(started, 0.9);
            expect(seen.starts).toEqual([]);
            expect(playTouchThird).not.toHaveBeenCalled();
        },
        timeout,
    );

    it(
        "cues nothing from before a page's join, then the next fresh touch once",
        async () => {
            const { started, ada, adaSide, carOf } = await openMatch();
            await emitTouch(started, {
                car: carOf(ada),
                side: adaSide,
                isFinal: true,
            });
            await play(started, 0.2);
            await renderer?.unmount();
            const cy = await started.joinPage({ name: "Cy", seed: 3 });
            const late: Seen = {
                starts: [],
                soundsAtStart: [],
                touches: null,
                heard: [],
            };
            await mountCues(cy.world, late);
            await play(started, 0.5);
            expect(late.starts).toEqual([]);
            const fresh = await emitTouch(started, {
                car: null,
                side: other(adaSide),
                isFinal: true,
            });
            await play(started, 0.2);
            expect(late.starts).toEqual([
                `${other(adaSide)}@${fresh.toFixed(3)}`,
            ]);
        },
        timeout,
    );

    it(
        "keeps the player's own touch and the side's final touch through a stall, and no other",
        async () => {
            const { started, ada, bo, adaSide, seen, carOf } =
                await openMatch();
            ada.stallLink(0.3, { direction: StallDirection.ToPage });
            const own = await emitTouch(started, {
                car: carOf(ada),
                side: adaSide,
                isFinal: false,
            });
            await play(started, 0.1);
            const final = await emitTouch(started, {
                car: null,
                side: adaSide,
                isFinal: true,
            });
            await play(started, 0.05);
            //  The other side's touches start no lockout of Ada's.
            await emitTouch(started, {
                car: carOf(bo),
                side: other(adaSide),
                isFinal: true,
            });
            await play(started, 0.4);
            expect(seen.touches).toEqual({
                ownTouchAt: own,
                sideFinalAt: final,
            });
            //  The quiet after the player's own touch runs on the room's
            //  clock, behind the page's own, which leads it.
            const roomSeconds = readRefereeSeconds(ada.world);
            expect(roomSeconds).not.toBeNull();
            expect(roomSeconds!).toBeLessThanOrEqual(
                readGameSeconds(ada.world),
            );
        },
        timeout,
    );

    it(
        "hears the room's own serve as the serving side's first counted touch",
        async () => {
            const { started, seen } = await openMatch();
            await started.runAuthoritativeSystem((step) => {
                const record = findTuningEntity(step.world);
                if (!record) throw new Error("No tuning record.");
                // A one-touch serve is already final and flashes the cue.
                setTrait(step, record, TuningTrait, {
                    serveClockSeconds: 0.2,
                    touchesPerSide: 3,
                });
            });
            await play(started, 1);
            expect(seen.heard[0]).toMatchObject({ count: 1, isFinal: false });
            expect(seen.starts).toEqual([]);
        },
        timeout,
    );
});
