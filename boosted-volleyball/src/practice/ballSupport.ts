import { HitGrade } from "../ball/hitRule";

//  What holds the lesson's ball up, read one sample a tick: the one answer
//  the held-ball verdict and the placement after a result both read, so
//  neither judges or resets a ball that is still in the air.

/** What holds the ball up. */
export enum BallSupport {
    /** Held where the step placed it. */
    Held = "held",
    /** Come down on the floor, or bouncing off it. */
    Floor = "floor",
    /** Resting or rolling on the net's top. */
    Net = "net",
    /** Come down on a car that stands still, as on a parked car's roof. */
    Roof = "roof",
    /** In flight: a shot, a hit or a placed launch not yet come down. */
    Air = "air",
}

/** A car's hit on the ball this tick, as the support reads it. */
export interface BallSampleHit {
    grade: HitGrade;
    /** The ball's launch count at the launch the hit made. */
    launch: number;
    isCarGrounded: boolean;
    /** The car's speed, metres a second. */
    carSpeed: number;
}

/** The ball on one tick. */
export interface BallSample {
    /** Game seconds. */
    now: number;
    isHeld: boolean;
    /** The flight's launch count, which a bounce raises too. */
    launches: number;
    /** The height the flight launched from. */
    launchY: number;
    /** When the flight met the floor, or null. */
    landedAtSeconds: number | null;
    x: number;
    y: number;
    speed: number;
    hits: readonly BallSampleHit[];
}

/** The net and the ball, in metres. */
export interface BallCourt {
    netHeight: number;
    netThickness: number;
    ballRadius: number;
}

/** What the support keeps from tick to tick. */
export interface BallWatch {
    /** The launch count of the flight `support` was read for. */
    launches: number;
    /** What held the ball up at its flight's launch, or since. */
    support: BallSupport;
    /** Since when the ball has stood on the net's top on end, or null. */
    onNetSinceSeconds: number | null;
}

/** Metres a second under which a ball rolls or rests rather than flies:
 *  on the net's top, or on a car that stands still. */
const restingSpeed = 3;

/** Metres a resting ball's centre strays from a radius off what holds it,
 *  in the small bounces a flight makes there. */
const restingBounce = 0.3;

/** Seconds a ball stands on the net's top before it counts as resting
 *  there, so a ball that only grazes the top as it passes does not. */
const settleSeconds = 0.5;

/** Whether the ball touches the net wall's top from above, slowly: its
 *  centre over the top, within a radius and a small bounce of the top's
 *  nearest point. A ball beside the net or passing high is clear of it. */
function isOnNetTop(
    { x, y, speed }: Pick<BallSample, "x" | "y" | "speed">,
    court: BallCourt,
) {
    if (y <= court.netHeight || speed >= restingSpeed) return false;
    const across = Math.max(0, Math.abs(x) - court.netThickness / 2);
    const above = y - court.netHeight;
    return Math.hypot(across, above) <= court.ballRadius + restingBounce;
}

/** What made a new flight: a car's hit, a stopped car's touch that the
 *  ball fell onto, a bounce off the floor, or a launch the room placed. */
function readLaunchSupport(sample: BallSample, court: BallCourt) {
    let hit: BallSampleHit | undefined;
    for (const each of sample.hits)
        if (each.launch === sample.launches) hit = each;
    if (hit)
        return hit.grade === HitGrade.Touch &&
            hit.isCarGrounded &&
            hit.carSpeed < restingSpeed
            ? BallSupport.Roof
            : BallSupport.Air;
    return sample.launchY <= court.ballRadius + restingBounce
        ? BallSupport.Floor
        : BallSupport.Air;
}

/** The watch after `sample`, from the one before it, or null at the
 *  first sample. */
export function watchBall(
    watch: BallWatch | null,
    sample: BallSample,
    court: BallCourt,
): BallWatch {
    const onNetSinceSeconds =
        !sample.isHeld && isOnNetTop(sample, court)
            ? (watch?.onNetSinceSeconds ?? sample.now)
            : null;
    const hasLanded =
        sample.landedAtSeconds !== null && sample.landedAtSeconds <= sample.now;
    //  A stopped car's roof holds the ball only on the tick it meets it:
    //  the ball rebounds nearly as high as it fell, and is in the air again.
    const support = sample.isHeld
        ? BallSupport.Held
        : hasLanded
          ? BallSupport.Floor
          : watch === null || watch.launches !== sample.launches
            ? readLaunchSupport(sample, court)
            : watch.support === BallSupport.Roof
              ? BallSupport.Air
              : watch.support;
    return { launches: sample.launches, support, onNetSinceSeconds };
}

/** What holds the ball up at `now`, by the watch of this tick. */
export function readBallSupport(watch: BallWatch, now: number): BallSupport {
    if (
        watch.onNetSinceSeconds !== null &&
        now - watch.onNetSinceSeconds >= settleSeconds
    )
        return BallSupport.Net;
    return watch.support;
}

/** Seconds past the result's beat a placement waits at most for the ball
 *  to come down, as for a ball a player or a bot keeps in the air. */
export const placementWaitSeconds = 10;

/** Whether a lesson's next attempt is placed now: only while a result
 *  shows, once its beat is over and the ball is down, or the wait is up. */
export function isPlacementDue({
    isResult,
    shownSeconds,
    beatSeconds,
    tickSeconds,
    support,
}: {
    isResult: boolean;
    /** Seconds the result has shown. */
    shownSeconds: number;
    beatSeconds: number;
    tickSeconds: number;
    support: BallSupport;
}) {
    //  To the nearest tick, so the beat lasts as long on every rep whatever
    //  the clock's rounding at the moment it began.
    if (!isResult || shownSeconds < beatSeconds - tickSeconds / 2) return false;
    return (
        support !== BallSupport.Air ||
        shownSeconds >= beatSeconds + placementWaitSeconds
    );
}
