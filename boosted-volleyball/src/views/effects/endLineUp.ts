import {
    createQuery,
    readDrawnPose,
    readEach,
    readGameSeconds,
    type DrawnPose,
    type World,
} from "@spawnite/engine";
import { MathUtils, Quaternion, Vector3 } from "three";
import { readArenaNumbers } from "../../arena/dimensions";
import { CarTrait, readCarStance } from "../../car/car";
import {
    EndBeat,
    readCloseUpSeconds,
    readEndBeat,
    readHeldBeat,
    type BoardHeld,
} from "../../rules/celebration";
import { MatchPhase, readCelebrationSpot, readMatch } from "../../rules/match";
import { SideTrait } from "../../rules/sides";
import { readBestSeat } from "../../rules/stats";
import { readAppliedTuning, readTuning } from "../../tuning/tuning";

//  When this page shows the winners' line-up: once the room has set the
//  winners on their marks and the page draws them there. The room's
//  record arrives before a remote car's drawn pose leaves where play left
//  it. The effects and verdict wait for those poses or for half a
//  second on the page, whichever comes first.

/** Metres from its mark a winning car may be drawn and count as on it. */
const markRoom = 1;
/** Seconds after this page first sees the room's record that the
 *  line-up shows, drawn or not. Counted from the page's first sight, not
 *  from the record's own time, which a page whose clock runs ahead of
 *  the room's has already passed when the record arrives. */
const drawWait = 0.5;

/** The page's sight of one placement, `at` the room's record of it: the
 *  game seconds the page first saw it at, and whether it has shown the
 *  line-up for it, so the line-up stays shown as a winning bot jumps. */
export interface LineUpSight {
    at: number;
    seenAt: number;
    isShown: boolean;
}

/** The sight after one frame at game second `now`, `at` the record's
 *  placement or null where the match is not over or holds none, which
 *  lets the sight go, so a replay sought back before the placement waits
 *  for the poses again. `isDrawn` reads whether the page draws the
 *  winners on their marks, asked only while the line-up waits. */
export function readLineUpSight(
    sight: LineUpSight | null,
    at: number | null,
    now: number,
    isDrawn: () => boolean,
): LineUpSight | null {
    if (at === null) return null;
    const from = sight?.at === at ? sight : { at, seenAt: now, isShown: false };
    if (from.isShown) return from;
    const isShown = now - from.seenAt >= drawWait || isDrawn();
    return isShown === from.isShown ? from : { ...from, isShown };
}

/** For each world, this page's sight of the line-up, and the match end
 *  whose board it opened. */
const seen = new WeakMap<World, LineUpSight>();
const boards = new WeakMap<World, BoardHeld>();

interface Landing {
    at: number;
    landedAtSeconds: number;
}

const landings = new WeakMap<World, Landing>();
const pushSeconds = 0.8;

/** The camera and the names share the same landing. While the camera
 *  moves, the projected name cards can still cover the other car. */
export function readLineUpPush(world: World, isStill: boolean): number {
    const at = readLineUpAt(world);
    const now = readGameSeconds(world);
    let landing = landings.get(world);
    if (!landing || landing.at !== at || now < landing.landedAtSeconds) {
        if (at === null || !isLineUpSettled(world)) {
            landings.delete(world);
            return 0;
        }
        landing = { at, landedAtSeconds: now };
        landings.set(world, landing);
    }
    return isStill
        ? 1
        : MathUtils.smoothstep(now - landing.landedAtSeconds, 0, pushSeconds);
}

// Only this page skips. A replay seek or the next match releases it. A
// press before the line-up waits for it, so the board never opens over a
// court the winners have not reached.
const skips = new WeakMap<World, number>();

export function skipEnd(world: World) {
    if (readMatch(world)?.winner) skips.set(world, readGameSeconds(world));
}

export function isEndSkipped(world: World) {
    const at = skips.get(world);
    if (at === undefined) return false;
    if (readMatch(world)?.winner && readGameSeconds(world) >= at) return true;
    skips.delete(world);
    return false;
}

/** The cars' query, made at the first read: the car's module imports this
 *  one through the car's view, so its trait is not yet made when this
 *  module first runs. */
const queryCars = () => createQuery(SideTrait, CarTrait);
let cars: ReturnType<typeof queryCars> | null = null;
const pose: DrawnPose = {
    position: new Vector3(),
    rotation: new Quaternion(),
};

/** Whether the winners have made their last move and this page draws them
 *  landed. A skip opens the board on this page alone, while the room can
 *  still start a jump, and a remote car can draw behind its last step. */
export function isLineUpSettled(world: World): boolean {
    const record = readMatch(world);
    if (
        record?.phase !== MatchPhase.Over ||
        !record.winner ||
        record.lineUpAtSeconds === null
    )
        return false;
    if (
        readGameSeconds(world) - record.phaseAtSeconds <
        readCloseUpSeconds(readTuning(world))
    )
        return false;
    const { rideHeight } = readCarStance(readAppliedTuning(world));
    let isSettled = true;
    cars ??= queryCars();
    readEach(world, cars, ([place, state], car) => {
        if (place.side !== record.winner) return;
        if (
            !state.isGrounded ||
            !readDrawnPose(world, car, pose) ||
            pose.position.y > rideHeight + 0.1
        )
            isSettled = false;
    });
    return isSettled;
}

/** The room's record of the winners' placement, or null before it. */
function readLineUpAt(world: World): number | null {
    const record = readMatch(world);
    return record?.phase === MatchPhase.Over && record.winner
        ? (record.lineUpAtSeconds ?? null)
        : null;
}

/** Whether the room has set the cars down for the line-up and this page
 *  still waits to draw the winners there. The player's own car stands on
 *  its new spot at once, some frames before the others. */
export function isLineUpAwaited(world: World): boolean {
    return readLineUpAt(world) !== null && !isLineUpShown(world);
}

/** Whether this page shows the winners' line-up. */
export function isLineUpShown(world: World): boolean {
    const at = readLineUpAt(world);
    const sight = readLineUpSight(
        seen.get(world) ?? null,
        at,
        readGameSeconds(world),
        () => isDrawnOnMarks(world),
    );
    if (sight) seen.set(world, sight);
    else seen.delete(world);
    return sight?.isShown ?? false;
}

/** The match's end as this page shows it, read at once from the world's
 *  record, clock and tuning: the line-up once the page draws it, and the
 *  board held once it opened. The HUD, the cards, the effects and the
 *  music each read it, so none shows a beat another has left. */
export function readShownEndBeat(world: World): {
    beat: EndBeat;
    secondsLeft: number;
} {
    const record = readMatch(world);
    if (!record) return { beat: EndBeat.None, secondsLeft: 0 };
    const now = readGameSeconds(world);
    const isShown = isLineUpShown(world);
    const read = readEndBeat(
        record,
        now - record.phaseAtSeconds,
        readTuning(world),
        isShown,
    );
    return {
        beat:
            isShown && isEndSkipped(world)
                ? EndBeat.Board
                : holdBoard(world, record.phaseAtSeconds, now, read.beat),
        secondsLeft: read.secondsLeft,
    };
}

/** `beat` as this page shows it at game second `now`, the board held
 *  once it opened, as `readHeldBeat` reads it. */
export function holdBoard(
    world: World,
    at: number,
    now: number,
    beat: EndBeat,
): EndBeat {
    const next = readHeldBeat(boards.get(world) ?? null, at, now, beat);
    if (next.held) boards.set(world, next.held);
    else boards.delete(world);
    return next.beat;
}

/** Whether the page draws every winning car within `markRoom` of its
 *  mark. */
function isDrawnOnMarks(world: World): boolean {
    const record = readMatch(world);
    if (!record?.winner) return false;
    const winner = record.winner;
    const tuning = readAppliedTuning(world);
    const court = readArenaNumbers(tuning);
    const nearSeat = readBestSeat(world, winner);
    let isDrawn = true;
    cars ??= queryCars();
    readEach(world, cars, ([place], car) => {
        if (place.side !== winner) return;
        if (!readDrawnPose(world, car, pose)) {
            isDrawn = false;
            return;
        }
        const spot = readCelebrationSpot(
            tuning,
            place.side,
            place.seat,
            court,
            nearSeat,
        );
        const x = pose.position.x - spot.x;
        const z = pose.position.z - spot.z;
        if (x * x + z * z > markRoom * markRoom) isDrawn = false;
    });
    return isDrawn;
}
