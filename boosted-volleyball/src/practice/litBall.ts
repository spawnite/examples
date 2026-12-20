import {
    emitEvent,
    FlightTrait,
    readTrait,
    TransformTrait,
    type AuthoritativeStep,
    type Entity,
} from "@spawnite/engine/core";
import { Vector3, type QuaternionLike, type Vector3Like } from "three";
import {
    isBallClear,
    readArenaNumbers,
    type ArenaNumbers,
} from "../arena/dimensions";
import { BallTrait, findBall, launchBall } from "../ball/ball";
import { HitGrade } from "../ball/hitRule";
import { BallHitEvent } from "../ball/hits";
import { carForward } from "../car/car";
import type { Tuning } from "../tuning/defaults";
import {
    readAppliedTuning,
    readTuning,
    readTuningRevision,
} from "../tuning/tuning";

//  A lit ball on demand: the ball launched from in front of a car's nose
//  along its heading, recorded as that car's hit at a strength the look
//  reads as medium or heavy, so the hit's burst, rim and tail can be looked
//  at from any camera without staging a hard hit.

/** How hard a lit ball is struck. */
export enum LitBallStrength {
    /** Halfway between the medium and the heavy cut. */
    Medium = "medium",
    /** Where the flight's glow is whole, and heavy at least. */
    Heavy = "heavy",
}

/** Why a lit ball was not launched. */
export enum LitBallMiss {
    /** No court ball stands. */
    NoBall = "no-ball",
    /** It would start in the net, a wall or past the court. */
    NoClearStart = "no-clear-start",
    /** A medium hit cannot fly fast enough to light under the tuning. */
    TooSlowToLight = "too-slow-to-light",
}

/** How far ahead of the car's centre the ball starts, beyond its own
 *  radius, how high its centre stands above its radius, and how steeply it
 *  leaves, radians. */
const ahead = 2.5;
const lift = 0.8;
const pitch = 0.3;
/** How far past the trail's speed a lit ball leaves where its tier
 *  leaves room, metres a second, so its next tick still lights after
 *  gravity and drag take their share. */
const trailMargin = 1;

/** The tuning a lit ball's speed reads. */
export type LitBallTuning = Pick<
    Tuning,
    | "hitMediumStrength"
    | "hitHeavyStrength"
    | "hitFlameStrength"
    | "ballTrailSpeed"
>;

/** How fast a lit ball of `strength` leaves, which is also its strength,
 *  since it closes and leaves at one speed: inside its tier and above the
 *  trail's speed, so its launch tick lights the flight, or why no such
 *  speed stands. A medium one halfway between the cuts, raised past the
 *  trail's speed by the margin where the tier leaves room, and to halfway
 *  between the higher of the medium cut and the trail's speed and the
 *  heavy cut where it does not. */
export function readLitBallSpeed(
    strength: LitBallStrength,
    tuning: LitBallTuning,
): number | LitBallMiss {
    const { ballTrailSpeed: trail, hitHeavyStrength: heavy } = tuning;
    if (strength === LitBallStrength.Heavy)
        return Math.max(heavy, tuning.hitFlameStrength, trail + trailMargin);
    if (trail >= heavy) return LitBallMiss.TooSlowToLight;
    const least = Math.max(tuning.hitMediumStrength, trail);
    const speed = Math.max(
        (tuning.hitMediumStrength + heavy) / 2,
        trail + trailMargin,
    );
    return speed < heavy ? speed : (least + heavy) / 2;
}

/** A car's pose, as a lit ball starts from it. */
export interface LitBallPose {
    position: Vector3Like;
    rotation: QuaternionLike;
}

/** What a lit ball's start reads: the car's pose, the strength, the
 *  tuning, the court and the ball's radius. */
export interface LitBallPlanOptions {
    pose: LitBallPose;
    strength: LitBallStrength;
    tuning: LitBallTuning;
    arena: ArenaNumbers;
    radius: number;
}

/** Where a lit ball of `strength` past a car standing at `pose` starts and
 *  how it leaves, on a court of `arena` with a ball of `radius`, or why it
 *  cannot: a start in the net, a wall or past the court is refused. */
export function planLitBall({
    pose,
    strength,
    tuning,
    arena,
    radius,
}: LitBallPlanOptions) {
    const speed = readLitBallSpeed(strength, tuning);
    if (typeof speed !== "number") return speed;
    const forward = new Vector3()
        .copy(carForward)
        .applyQuaternion(pose.rotation)
        .setY(0);
    if (forward.lengthSq() < 1e-9) forward.copy(carForward);
    forward.normalize();
    const position = new Vector3()
        .copy(pose.position)
        .addScaledVector(forward, ahead + radius)
        .setY(radius + lift);
    if (!isBallClear(arena, position, radius)) return LitBallMiss.NoClearStart;
    const velocity = forward
        .multiplyScalar(speed * Math.cos(pitch))
        .setY(speed * Math.sin(pitch));
    return { position, velocity, speed };
}

/** Launches the court's ball past `car` as a hit of `strength` by it, on
 *  the room, and tells every page. `endAttempt` runs once the launch is
 *  sure and before the ball moves, so the attempt it ends is judged on the
 *  flight it had. Answers why it did not launch, or null. */
export function launchLitBall(
    step: AuthoritativeStep,
    car: Entity,
    {
        strength,
        endAttempt,
    }: { strength: LitBallStrength; endAttempt: () => void },
): LitBallMiss | null {
    const ball = findBall(step.world);
    const pose = car.get(TransformTrait);
    const before = ball ? readTrait(ball, FlightTrait) : undefined;
    if (!ball || !pose || !before) return LitBallMiss.NoBall;
    const applied = readAppliedTuning(step.world);
    const plan = planLitBall({
        pose,
        strength,
        tuning: readTuning(step.world),
        arena: readArenaNumbers(applied),
        radius: ball.get(BallTrait)?.radius ?? applied.ballRadius,
    });
    if (typeof plan === "string") return plan;
    const { speed } = plan;
    endAttempt();
    if (!launchBall(step, plan)) return LitBallMiss.NoBall;
    const after = readTrait(ball, FlightTrait);
    //  A synthetic launch keeps no touch place, so no reader takes it for
    //  a human touch.
    const launch = after?.launches ?? before.launches + 1;
    emitEvent(
        step,
        BallHitEvent,
        {
            car,
            grade: HitGrade.Good,
            speed,
            timing: 0,
            offsetSeconds: 0,
            centrality: 1,
            closingSpeed: speed,
            spinClosingSpeed: 0,
            isPlain: false,
            gap: 0,
            tuningRevision: readTuningRevision(step.world).revision,
            fromLaunch: before.launches,
            launch,
            fromLaunchSeconds: before.atSeconds,
            launchSeconds: after?.atSeconds ?? before.atSeconds,
            setTier: "",
        },
        { entity: ball },
    );
    return null;
}
