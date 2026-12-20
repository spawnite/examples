import { MathUtils, type Vector3Like } from "three";
import type { Side } from "../../rules/sides";
import { createFlameRibbon, type FlameRibbon } from "./flameRibbon";
import {
    clearFlameTrack,
    createFlameTrack,
    noteFlamePoint,
    readTrackNewest,
    type FlameTrack,
} from "./flightFlame";
import {
    copyFlight,
    isSameFlight,
    type FlameRecord,
    type FlightIdentity,
} from "./hitWatch";

//  The ball's own trail, apart from a hit's glow: a thin tapered line
//  behind the ball in the colour of the side whose touch it flies on, as
//  Rocket League's ball draws one in the last touching team's colour. It
//  shows from the speed a solid hit gives the ball, not at a soft touch's,
//  and lasts while the ball is fast, so it also says whose touches count.
//  Its steps are pure, so a test needs no page.

/** The speeds the trail shows from and is whole at, metres a second. */
export interface BallTrailSpeeds {
    from: number;
    whole: number;
}

/** How much of the trail shows at `speed`, 0 to 1. */
export function readBallTrailShare(
    speed: number,
    { from, whole }: BallTrailSpeeds,
) {
    return MathUtils.smoothstep(speed, from, Math.max(whole, from + 1e-6));
}

/** The trail's fade once the ball slows, seconds from whole to none. */
const fadeSeconds = 0.15;

/** A ball's trail: the drawn ball's moments on the flight it lays, how
 *  whole it shows, that flight and the side whose touch made it. */
export interface BallTrail {
    track: FlameTrack;
    opacity: number;
    path: FlightIdentity | null;
    side: Side | null;
}

/** A trail with nothing laid. */
export function createBallTrail(): BallTrail {
    return { track: createFlameTrack(), opacity: 0, path: null, side: null };
}

/** One drawn frame of the ball, as its trail reads it. */
export interface BallTrailFrame {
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
    /** The ball's flight record, if it has one. */
    flight: FlameRecord | undefined;
    /** The ball's speed at the drawn moment, metres a second. */
    speed: number;
    /** The side whose touch made the flight, null for none. */
    side: Side | null;
}

/** Moves `trail` on by one frame: it starts again, laid and shown from
 *  nothing, on another flight, such as a new touch or the room's word on
 *  a guessed one, where the ball was put somewhere or the drawn clock
 *  stepped back. It notes the drawn ball and shows as its speed says, at
 *  once as it speeds up and fading as it slows. A ball no side touched
 *  draws none. */
export function stepBallTrail(
    trail: BallTrail,
    frame: BallTrailFrame,
    speeds: BallTrailSpeeds,
) {
    const { track } = trail;
    const newest = readTrackNewest(track);
    const isNewStart =
        frame.isPlaced ||
        frame.drawnSeconds < newest ||
        !frame.flight ||
        !trail.path ||
        !isSameFlight(trail.path, frame.flight);
    if (isNewStart) {
        clearFlameTrack(track);
        trail.opacity = 0;
        trail.path = frame.flight ? copyFlight(frame.flight) : null;
    }
    trail.side = frame.side;
    if (
        frame.drawn &&
        !frame.isBetween &&
        (isNewStart || frame.drawnSeconds > newest)
    )
        noteFlamePoint(track, frame.drawnSeconds, frame.drawn);
    const share =
        frame.side === null ? 0 : readBallTrailShare(frame.speed, speeds);
    trail.opacity =
        share >= trail.opacity
            ? share
            : Math.max(trail.opacity - frame.delta / fadeSeconds, share);
}

/** The trail's look at Low and above: the flight it reads back, seconds,
 *  its longest at its fullest, in the ball's widths, and its half width
 *  against the ball's radius. The flight read back reaches the longest at
 *  the whole speed, since the ball itself covers the first width of it. */
export const ballTrailLook = {
    seconds: 0.4,
    widths: { from: 1.5, to: 3 },
    halfWidth: 0.2,
    /** Seen within these cosines of end on, it fades out: later than the
     *  hit's tail, since a thin line does not smear, so a ball hit away from
     *  the chase camera still draws it. */
    endOn: { from: 0.97, to: 0.998 },
    /** How white its middle runs, under a lit flight's tail's. */
    core: 0.35,
} as const;

/** The trail's ribbon: the hit's tail's material, thin, none of it over
 *  the ball, and fading end on later. */
export function createBallTrailRibbon(): FlameRibbon {
    const made = createFlameRibbon();
    made.look.overBall.value = 0;
    made.look.core.value = ballTrailLook.core;
    made.look.endOnFrom.value = ballTrailLook.endOn.from;
    made.look.endOnTo.value = ballTrailLook.endOn.to;
    return made;
}

/** The trail's longest, metres, for a ball of `radius` at `share`. */
export function readBallTrailLength(radius: number, share: number) {
    const { from, to } = ballTrailLook.widths;
    return radius * 2 * MathUtils.lerp(from, to, share);
}
