import { MathUtils, Vector3, type Vector3Like } from "three";
import { HitTier } from "../../ball/hitTier";
import type { Side } from "../../rules/sides";
import {
    copyFlight,
    isSameFlight,
    type BurningFlame,
    type FlameRecord,
    type FlightIdentity,
} from "./hitWatch";

//  The flight's tail after a hit: the drawn ball's last moments, kept a
//  frame each, and sampled into the ribbon's few points, never longer than
//  a few of the ball's widths. Pure, so a test needs no page.

/** The drawn frames a track keeps: a tail's 0.6 s at 360 frames a second,
 *  and more. */
const trackCapacity = 256;

/** The drawn ball's newest positions, each with its moment. */
export interface FlameTrack {
    seconds: Float64Array;
    points: Float32Array;
    /** How many it holds, and where the next goes. */
    count: number;
    next: number;
}

/** An empty track. */
export function createFlameTrack(): FlameTrack {
    return {
        seconds: new Float64Array(trackCapacity),
        points: new Float32Array(trackCapacity * 3),
        count: 0,
        next: 0,
    };
}

/** Forgets every point, so the flame starts again from the next. */
export function clearFlameTrack(track: FlameTrack) {
    track.count = 0;
}

/** Notes the drawn ball at `point` at the moment `seconds`. */
export function noteFlamePoint(
    track: FlameTrack,
    seconds: number,
    point: Vector3Like,
) {
    const slot = track.next;
    track.seconds[slot] = seconds;
    track.points[slot * 3] = point.x;
    track.points[slot * 3 + 1] = point.y;
    track.points[slot * 3 + 2] = point.z;
    track.next = (slot + 1) % trackCapacity;
    track.count = Math.min(track.count + 1, trackCapacity);
}

/** The slot of the point `back` frames before the newest. */
function readSlot(track: FlameTrack, back: number) {
    return (track.next - 1 - back + trackCapacity * 2) % trackCapacity;
}

/** Writes into `out` where the drawn ball was at `seconds`, between the
 *  track's points, held at its ends. */
function readAt(track: FlameTrack, seconds: number, out: Vector3) {
    const { points, count } = track;
    for (let back = 0; back < count; back++) {
        const slot = readSlot(track, back);
        const at = track.seconds[slot] ?? 0;
        if (at > seconds && back < count - 1) continue;
        const later = readSlot(track, Math.max(back - 1, 0));
        const laterAt = track.seconds[later] ?? 0;
        const share =
            laterAt > at
                ? MathUtils.clamp((seconds - at) / (laterAt - at), 0, 1)
                : 0;
        return out.set(
            MathUtils.lerp(
                points[slot * 3] ?? 0,
                points[later * 3] ?? 0,
                share,
            ),
            MathUtils.lerp(
                points[slot * 3 + 1] ?? 0,
                points[later * 3 + 1] ?? 0,
                share,
            ),
            MathUtils.lerp(
                points[slot * 3 + 2] ?? 0,
                points[later * 3 + 2] ?? 0,
                share,
            ),
        );
    }
    return out;
}

/** Writes `count` points evenly in time over `span` seconds back from the
 *  newest moment `newest`. */
function layPoints(
    track: FlameTrack,
    newest: number,
    span: number,
    count: number,
    out: Vector3[],
) {
    for (let index = 0; index < count; index++) {
        const point = out[index];
        if (point) readAt(track, newest - (span * index) / (count - 1), point);
    }
}

/** Writes the flame's points into `out`, the newest first, `count` of them
 *  evenly in time over the last `seconds` the track holds up to `until`
 *  and from `since` on, shortened in time to `maxLength` metres along
 *  them, and answers how many it wrote: 0 under two points. */
export function sampleFlame(
    track: FlameTrack,
    {
        seconds,
        maxLength,
        count,
        since = -Infinity,
        until = Infinity,
    }: {
        seconds: number;
        maxLength: number;
        count: number;
        since?: number;
        until?: number;
    },
    out: Vector3[],
): number {
    const points = Math.min(count, out.length);
    if (track.count < 2 || points < 2) return 0;
    const newest = Math.min(track.seconds[readSlot(track, 0)] ?? 0, until);
    const oldest = Math.max(
        track.seconds[readSlot(track, track.count - 1)] ?? 0,
        since,
    );
    let span = Math.min(seconds, newest - oldest);
    if (span <= 0) return 0;
    layPoints(track, newest, span, points, out);
    //  Where the flame passes its longest, the time there ends it.
    let length = 0;
    for (let index = 1; index < points; index++) {
        const [from, to] = [out[index - 1], out[index]];
        if (!from || !to) break;
        const step = from.distanceTo(to);
        if (length + step > maxLength) {
            const share = step > 0 ? (maxLength - length) / step : 0;
            span = (span * (index - 1 + share)) / (points - 1);
            layPoints(track, newest, span, points, out);
            break;
        }
        length += step;
    }
    return points;
}

/** The most flight a tail reads back, seconds: its length in the ball's
 *  widths ends it sooner on any hit fast enough to light it. And its
 *  points above Low and at it. */
const flameSeconds = 0.6;
const flamePoints = { full: 12, low: 8 };

/** How much flight a tail draws, and over how many points. */
export function readFlameLook(isLow: boolean) {
    return {
        seconds: flameSeconds,
        count: isLow ? flamePoints.low : flamePoints.full,
    };
}

/** The flame's fade once it stops burning, seconds. */
const fadeSeconds = 0.1;

/** A ball's ribbon as its marks keep it: the drawn ball's moments, on the
 *  drawn clock, how whole it is, and what it last burned for, kept while it
 *  fades: the flight, from when, until when, its heat, its tier and its
 *  side. It decides nothing: whether the flame burns is `readFlame`'s. */
export interface HeldFlame {
    track: FlameTrack;
    opacity: number;
    /** The flight it last burned on, copied, or null. */
    path: FlightIdentity | null;
    /** Whether it burned on the last frame. */
    isBurning: boolean;
    since: number;
    until: number;
    heat: number;
    tier: HitTier;
    side: Side | null;
}

/** A held flame with nothing laid. */
export function createHeldFlame(): HeldFlame {
    return {
        track: createFlameTrack(),
        opacity: 0,
        path: null,
        isBurning: false,
        since: -Infinity,
        until: -Infinity,
        heat: 0,
        tier: HitTier.Medium,
        side: null,
    };
}

/** One drawn frame of the ball, as its ribbon reads it. */
export interface FlameFrame {
    /** Where the frame draws the ball, if it does. */
    drawn: Vector3Like | undefined;
    /** The game seconds the frame draws the ball at. */
    drawnSeconds: number;
    /** The frame's step, seconds. */
    delta: number;
    /** The ball was put somewhere new since the last frame. */
    isPlaced: boolean;
    /** The frame draws the ball between where it left and where it was
     *  put, where it never was. */
    isBetween: boolean;
}

/** Moves `held` on by one frame with `flame`, `readFlame`'s answer: it
 *  notes the drawn ball while the flame burns, and starts its track again
 *  where the flame starts after a frame that did not burn, burns on
 *  another flight than it last did, a correction or a refused guess's
 *  earlier launch, or where the ball was put somewhere or the drawn clock
 *  stepped back. While nothing burns it fades on what it held. */
export function stepHeldFlame(
    held: HeldFlame,
    flame: BurningFlame | null,
    frame: FlameFrame,
) {
    const { track } = held;
    const newest =
        track.count > 0 ? (track.seconds[readSlot(track, 0)] ?? 0) : -Infinity;
    const wasBurning = held.isBurning;
    held.isBurning = !!flame;
    if (frame.isPlaced) {
        held.opacity = 0;
        clearFlameTrack(track);
    }
    if (!flame) {
        held.opacity = Math.max(held.opacity - frame.delta / fadeSeconds, 0);
        return;
    }
    //  A new start: what the track held is another flight's, or frames
    //  drawn while nothing burned, which may be a refused guess's path.
    const isNewStart =
        !wasBurning ||
        frame.isPlaced ||
        frame.drawnSeconds < newest ||
        !held.path ||
        !isSameFlight(held.path, flame.record);
    if (isNewStart) {
        clearFlameTrack(track);
        held.path = copyFlight(flame.record);
    }
    if (
        frame.drawn &&
        !frame.isBetween &&
        (isNewStart || frame.drawnSeconds > newest)
    )
        noteFlamePoint(track, frame.drawnSeconds, frame.drawn);
    held.opacity = flame.glow;
    held.since = flame.from;
    held.until = frame.drawnSeconds;
    held.heat = flame.heat;
    held.tier = flame.tier;
    held.side = flame.side;
}

/** Whether the rim `held` keeps belongs on the ball flying `record`: while
 *  it burns, and while it fades on the flight it burned on, never on
 *  another, such as a light touch's or a refused guess's launch flown
 *  again. */
export function isRimOnFlight(
    held: Readonly<HeldFlame>,
    record: FlameRecord | null | undefined,
) {
    if (held.opacity <= 0 || !record || !held.path) return false;
    return held.isBurning || isSameFlight(held.path, record);
}

/** The moment of the track's newest point, -Infinity where it holds
 *  none. */
export function readTrackNewest(track: FlameTrack) {
    return track.count > 0
        ? (track.seconds[readSlot(track, 0)] ?? -Infinity)
        : -Infinity;
}
