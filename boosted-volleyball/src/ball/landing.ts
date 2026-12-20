import { Vector3, type Vector3Like } from "three";

//  The path the ball's flight takes from now, read from the flight's own
//  samples, so the walls' bounces are the flight's: where it meets the
//  floor, the first wall it bounces off, and, where asked, the arc of its
//  next seconds. Pure, for the views and a bot's read alike.

/** The flight at one moment, as `readFlight` answers it. */
export interface PathSample {
    position: Vector3Like;
    velocity: Vector3Like;
    /** The moment it landed, or null in the air. */
    landedAtSeconds: number | null;
    /** Whether it is held still.
     *  @defaultValue false */
    isHeld?: boolean;
}

/** How far ahead, and how finely, the path is read. */
export interface PathAheadOptions {
    /** Seconds between samples. */
    stepSeconds: number;
    /** Seconds ahead the landing and the wall are looked for. */
    horizonSeconds: number;
    /** Seconds ahead the arc is read, none where left out.
     *  @defaultValue 0 */
    arcSeconds?: number;
}

/** The path ahead. */
export interface PathAhead {
    /** The ball's centre at each sample to the arc's end or the landing,
     *  empty where no arc was asked for. */
    arc: Vector3[];
    /** Where its centre meets the floor, or null past the horizon. */
    landing: Vector3 | null;
    landingSeconds: number | null;
    /** Where it first turns off a wall, or null before the landing. */
    wall: Vector3 | null;
    wallSeconds: number | null;
}

/** Metres a second across a wall below which a ball has stopped against
 *  it, and above which it was still moving toward it. */
const stoppedSpeed = 0.05;
const movingSpeed = 0.5;

/** Whether the speed along one axis turned off a wall from `before` to
 *  `after`: changed sign, or stopped dead against a wall with no bounce. */
function isAxisTurn(before: number, after: number) {
    return (
        before * after < 0 ||
        (Math.abs(before) > movingSpeed && Math.abs(after) < stoppedSpeed)
    );
}

/** Whether a flight going at `before` turned off a wall to `after`.
 *  ponytail: read from samples, so the mark lands on the sample after the
 *  turn, misses a ball stopping against a wall from under the moving
 *  speed, and misses a wall the ball meets in the same step it lands. The
 *  flight's own surface contacts, which `readFlight` does not give, would
 *  place it exactly. */
function isWallTurn(before: Vector3Like, after: Vector3Like) {
    return isAxisTurn(before.x, after.x) || isAxisTurn(before.z, after.z);
}

/** Reads the path of the flight `sample` answers from `fromSeconds`: the
 *  landing and the first wall within the horizon, and the arc for its
 *  seconds. Nothing for a ball held or already landed. */
export function readPathAhead(
    sample: (seconds: number) => PathSample | null,
    fromSeconds: number,
    { stepSeconds, horizonSeconds, arcSeconds = 0 }: PathAheadOptions,
): PathAhead {
    const path: PathAhead = {
        arc: [],
        landing: null,
        landingSeconds: null,
        wall: null,
        wallSeconds: null,
    };
    const first = sample(fromSeconds);
    if (!first || first.isHeld || first.landedAtSeconds !== null) return path;
    const before = new Vector3().copy(first.velocity);
    if (arcSeconds > 0) path.arc.push(new Vector3().copy(first.position));
    const steps = Math.ceil(horizonSeconds / stepSeconds);
    for (let step = 1; step <= steps; step++) {
        const seconds = fromSeconds + step * stepSeconds;
        const state = sample(seconds);
        if (!state) break;
        if (seconds - fromSeconds <= arcSeconds)
            path.arc.push(new Vector3().copy(state.position));
        if (state.landedAtSeconds !== null) {
            path.landing = new Vector3().copy(state.position);
            path.landingSeconds = state.landedAtSeconds;
            break;
        }
        if (path.wall === null && isWallTurn(before, state.velocity)) {
            path.wall = new Vector3().copy(state.position);
            path.wallSeconds = seconds;
        }
        before.copy(state.velocity);
    }
    return path;
}
