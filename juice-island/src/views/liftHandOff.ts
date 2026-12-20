import type { Crate } from "../scenes/Islanders";

//  What an islander's hands and the floor beside it hold through a lift,
//  frame by frame. At a lift's lowest point the hands leave their crate on
//  the floor and take the one standing there, as Overcooked's cooks take
//  and leave a plate on a counter: a crate to take grows in on the floor
//  as the lift starts, and one left behind shrinks away a moment after,
//  as Hay Day's goods pop.

/** Seconds into a pick-up, a set-down or a swap where the workers are
 *  lowest, between its keys at 0.67 s and 1.25 s. */
export const liftContactSeconds = 0.95;
/** Seconds a floor crate grows in or shrinks away. */
export const popSeconds = 0.25;
/** Seconds a crate left on the floor stays before it shrinks away. */
export const leftSeconds = 1.5;

/** The crate the hands hold before a routine's lift and after it: the
 *  same all through a carry, and none either side of no crate. */
export type Lift = readonly [before: Crate, after: Crate];

/** Where a crate set on the floor this frame stands. */
export enum FloorSpot {
    /** In front of the feet: a crate to take, or one a lift left while no
     *  frame drew it. */
    Front = "front",
    /** Under the hands, where the lift's lowest point left it. */
    Hands = "hands",
}

/** One islander's lift as the page last drew it. */
export interface LiftState {
    /** The routine's step it last saw, so a step entered again is new. */
    key: string;
    lift: Lift;
    /** Seconds since the step began. */
    seconds: number;
    /** The crate on the floor, and the seconds it has stood: below 0 while
     *  it grows in, and past `leftSeconds` while it shrinks away. */
    floor: Crate;
    floorSeconds: number;
}

export function createLiftState(): LiftState {
    return {
        key: "",
        lift: [null, null],
        seconds: 0,
        floor: null,
        floorSeconds: 0,
    };
}

export interface AdvanceLiftOptions {
    key: string;
    lift: Lift;
    deltaSeconds: number;
}

export interface LiftFrame {
    held: Crate;
    /** Where a crate was set on the floor this frame, or null. */
    placed: FloorSpot | null;
}

function isLift([before, after]: Lift) {
    return before !== after;
}

/** Moves `state` on by a frame and says what the hands hold and where a
 *  crate was set on the floor. A step the page left before its lowest
 *  point, as a stalled frame or a step of many ticks does, still leaves
 *  its crate, in front of the feet.
 *  ponytail: one floor crate an islander; a lift that follows a lift
 *  straight on gives the first's crate up to the second's, which no
 *  routine on the island does. */
export function advanceLift(
    state: LiftState,
    { key, lift, deltaSeconds }: AdvanceLiftOptions,
): LiftFrame {
    let placed: FloorSpot | null = null;
    if (state.key !== key) {
        if (isLift(state.lift) && state.seconds < liftContactSeconds) {
            state.floor = state.lift[0];
            state.floorSeconds = 0;
            if (state.floor !== null) placed = FloorSpot.Front;
        }
        state.key = key;
        state.lift = lift;
        state.seconds = 0;
        if (isLift(lift) && lift[1] !== null) {
            state.floor = lift[1];
            state.floorSeconds = -popSeconds;
            placed = FloorSpot.Front;
        }
    } else {
        const was = state.seconds;
        state.seconds += deltaSeconds;
        state.floorSeconds += deltaSeconds;
        if (
            isLift(lift) &&
            was < liftContactSeconds &&
            state.seconds >= liftContactSeconds
        ) {
            state.floor = lift[0];
            state.floorSeconds = 0;
            placed = state.floor === null ? null : FloorSpot.Hands;
        }
    }
    if (state.floorSeconds > leftSeconds + popSeconds) state.floor = null;
    return {
        held: state.seconds < liftContactSeconds ? lift[0] : lift[1],
        placed,
    };
}

/** The scale of a crate on the floor `seconds` into its stand: growing in
 *  below 0, whole, then shrinking away past `leftSeconds`. */
export function readCratePopScale(seconds: number) {
    if (seconds < 0) return Math.max(0, 1 + seconds / popSeconds);
    if (seconds > leftSeconds)
        return Math.max(0, 1 - (seconds - leftSeconds) / popSeconds);
    return 1;
}
