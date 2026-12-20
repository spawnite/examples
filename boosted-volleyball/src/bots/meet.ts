import { MathUtils, Vector3 } from "three";
import { isInsideCourt, type ArenaNumbers } from "../arena/dimensions";
import { readCurveRadius } from "../arena/surface";
import { readCarBox } from "../ball/contact";
import { computeHit } from "../ball/hitRule";
import type { Tuning } from "../tuning/defaults";
import {
    createMoveFrame,
    moveStride,
    readMoveFlip,
    readMoveFrame,
    type Move,
    type MoveStand,
} from "./moves";
import { isPastPath, readPathPoint, type BallPath } from "./path";
import { spendSteps } from "./share";

//  Where a kept move meets the ball's path, and what it launches: the room's
//  own hit, the car's move in a tick against the ball's flight from that
//  tick to the next, as the room's contact test pairs them.

/** What a move's contact does: the tick of the path it comes in, and where
 *  the ball launches from and at what. */
export interface Meeting {
    index: number;
    position: Vector3;
    velocity: Vector3;
}

/** A meeting to write into. */
export function createMeeting(): Meeting {
    return { index: -1, position: new Vector3(), velocity: new Vector3() };
}

/** How far the car's centre reaches past the ball's radius at a contact,
 *  metres: the strike box's farthest corner and a tick's closing. */
export const meetReach = 1.1;
/** How far a car's centre keeps from a wall or the net wall at a contact,
 *  metres. */
const wallClear = 0.9;
/** The ticks near the ball one call tests a move on, before it stops for
 *  more of the tick's share. */
const nearMost = 12;
/** The most one call of a sweep counts. */
export const sweepSteps = 1 + nearMost;

/** How a sweep ends. */
export enum Sweep {
    Met = "met",
    /** It touches no ball, or touches it against a wall or past the net. */
    Missed = "missed",
    /** Its call's ticks ran out: the next call goes on from the meeting's
     *  `index`. */
    Paused = "paused",
}
const box = readCarBox({ isSprung: true });

//  Scratch, written before every read.
const from = createMoveFrame();
const to = createMoveFrame();
const ballFrom = new Vector3();
const ballTo = new Vector3();

/** The share of the tick from sample `index` at which the ball meets the
 *  floor: the room's own share, from its flight's step of gravity then
 *  drag at the precision its record streams. */
function readFloorShare(path: BallPath, index: number) {
    const at = index * 3;
    const dt = path.tickSeconds;
    const vx = path.velocities[at] ?? 0;
    const vy = (path.velocities[at + 1] ?? 0) + path.gravityY * dt;
    const vz = path.velocities[at + 2] ?? 0;
    const drag = Math.round(path.drag * 1e4) / 1e4;
    const fall =
        (vy * dt) / (1 + drag * Math.sqrt(vx * vx + vy * vy + vz * vz) * dt);
    if (fall >= 0) return 1;
    const share =
        ((path.positions[at + 4] ?? 0) - (path.positions[at + 1] ?? 0)) / fall;
    return MathUtils.clamp(share, 0, 1);
}

/** What a search meets the ball on. */
export interface MeetingCourt {
    path: BallPath;
    /** The rally's crossings by each sample of the path, which heat a
     *  hit. */
    crossings: Int32Array;
    /** The bot's half: -1 for -x, 1 for +x. */
    sign: -1 | 1;
    tuning: Readonly<Tuning>;
    arena: Readonly<ArenaNumbers>;
}

/** Finds the first tick at which `move`, from `stand` with its first tick
 *  on the path's sample `startIndex`, touches the ball, from sample
 *  `firstIndex` on, and writes the launch into `into`. A move with no
 *  ticks stands there until the ball lands. */
export function findMeeting(
    move: Move,
    stand: MoveStand,
    startIndex: number,
    firstIndex: number,
    { path, crossings, sign, tuning, arena }: MeetingCourt,
    into: Meeting,
): Sweep {
    const { frames } = move;
    const isStanding = move.ticks === 0;
    const reach = tuning.ballRadius + meetReach;
    const pathEnd = path.isHeld ? Infinity : path.count - 2;
    const last = isStanding
        ? path.isHeld
            ? Math.max(startIndex, firstIndex)
            : pathEnd
        : Math.min(startIndex + move.ticks - 1, pathEnd);
    const first = Math.max(startIndex, firstIndex);
    spendSteps(1);
    let near = 0;
    for (let index = first; index <= last; index++) {
        if (isPastPath(path, index + 1)) return Sweep.Missed;
        const tick = isStanding ? 0 : index - startIndex;
        const at = tick * moveStride;
        const point = (path.isHeld ? 0 : index) * 3;
        //  Far apart, as most ticks are: no frame is turned for them.
        const dy = (path.positions[point + 1] ?? 0) - (frames[at + 1] ?? 0);
        if (dy > reach || dy < -reach) continue;
        const x = frames[at] ?? 0;
        const z = frames[at + 2] ?? 0;
        const dx =
            (path.positions[point] ?? 0) -
            (stand.x - x * stand.faceZ - z * stand.faceX);
        const dz =
            (path.positions[point + 2] ?? 0) -
            (stand.z + x * stand.faceX - z * stand.faceZ);
        if (dx * dx + dy * dy + dz * dz > reach * reach) continue;
        if (++near > nearMost) {
            into.index = index;
            return Sweep.Paused;
        }
        readMoveFrame(move, tick, stand, from);
        readMoveFrame(move, isStanding ? 0 : tick + 1, stand, to);
        readPathPoint(path, index, ballFrom);
        readPathPoint(path, index + 1, ballTo);
        //  The landing's tick ends at the floor, as the room's test ends it.
        const floorFraction =
            !path.isHeld && index + 1 === path.landIndex
                ? readFloorShare(path, index)
                : Infinity;
        if (floorFraction > 0 && floorFraction < 1)
            ballTo.sub(ballFrom).divideScalar(floorFraction).add(ballFrom);
        spendSteps(1);
        const hit = computeHit(
            {
                carFrom: from.centre,
                carTo: to.centre,
                carRotationFrom: from.rotation,
                carRotationTo: to.rotation,
                ballFrom,
                ballTo,
                tickSeconds: path.tickSeconds,
                roll: readMoveFlip(move, tick, stand),
                floorFraction,
                crossings: crossings[path.isHeld ? 0 : index] ?? 0,
                carMotion: { velocity: to.velocity, spin: to.spin },
                carBox: box,
            },
            tuning,
        );
        if (!hit) continue;
        const clear = wallClear + readCurveRadius(arena) / 2;
        if (
            to.centre.x * sign < arena.netThickness / 2 + wallClear ||
            hit.position.x * sign < tuning.ballRadius ||
            !isInsideCourt(arena, to.centre.x, to.centre.z, clear)
        )
            return Sweep.Missed;
        into.index = index;
        //  Out of the car's box, as the room starts it.
        into.position.copy(hit.start);
        into.velocity.copy(hit.velocity);
        return Sweep.Met;
    }
    return Sweep.Missed;
}
