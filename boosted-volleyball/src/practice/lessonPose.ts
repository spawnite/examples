import { arcCosine, measureLength, type World } from "@spawnite/engine/core";
import { readSetDome } from "../ball/setDome";
import { facingBlueYaw, readCarStance } from "../car/car";
import { MathUtils } from "three";
import type { Tuning } from "../tuning/defaults";
import { readAppliedTuning } from "../tuning/tuning";
import { LessonId } from "./activity";

/** Where an exercise puts the car and the ball. */
export interface LessonPose {
    car: { x: number; z: number; yaw: number };
    /** Where the ball waits for its feed, or null where a match places it. */
    ball: { x: number; y: number; z: number } | null;
}

/** The yaw that faces the net from the orange half. */
const facingNet = facingBlueYaw;

/** The ball's place for the flip and the lift, and the car's behind it. */
function readHeldPose(
    tuning: Readonly<Tuning>,
    {
        height,
        fromNet,
        runUp,
    }: { height: number; fromNet: number; runUp: number },
): LessonPose {
    return {
        car: { x: -(fromNet + runUp), z: 0, yaw: facingNet },
        ball: { x: -fromNet, y: Math.max(height, tuning.ballRadius), z: 0 },
    };
}

/** The drive's three rings on the sand, in the order they are taken: a
 *  place on the court's ground, metres along the court and across it. The
 *  first straight ahead of the start, the next two a gentle turn each,
 *  all framed by the chase camera ahead of the car. */
export const driveRings: readonly { x: number; z: number }[] = [
    { x: -24, z: 0 },
    { x: -17, z: 4 },
    { x: -10, z: 0 },
];

/** How near a ring's centre the car's centre passes to take it, metres:
 *  half the ring's 6 m width. */
export const driveRingRadius = 3;

/** The boost's gate: its middle on the court's ground, and the width
 *  between its posts, metres. It stands square across the car's path, 22 m
 *  ahead of the start, so the step is one verb, the boost. */
export const boostGate = { x: -12, z: 0, width: 8 } as const;

/** Where the car starts the drive and the boost, metres from the net. */
const driveStart = 32;
export const boostStart = 34;

/** Metres from the net the set's ball waits, near enough that Kai's
 *  spike from its place clears the net's top: by about 0.5 m, and 1.3 m
 *  on a set pressed past the ball (test/practice/kaiSmash.test.ts). */
const setBallFromNet = 5;

/** Kai's place in the set: metres from the ball, and the angle off the
 *  court's length it waits at, from the player's right. Beside the ball,
 *  Kai climbs almost straight up with a short boost and flips across into
 *  it, so the ball camera keeps Kai right of the ball through the drive and
 *  on every tick of the last 1.5 s before its hit
 *  (test/practice/lessonFraming.test.ts). */
export const kaiStand = {
    distance: 6,
    angleRadians: MathUtils.degToRad(50),
} as const;
/** Metres a new bot may stand off Kai's place before it is put there. */
export const kaiPlacedNear = 0.5;

/** A place on the court's ground, metres along it and across it. */
export interface Spot {
    x: number;
    z: number;
}

/** The yaw that faces `to`, nearer the far end than `from`. */
export function faceSpot(from: Spot, to: Spot) {
    const across = to.z - from.z;
    return -arcCosine(-across / measureLength(to.x - from.x, across));
}

/** Where the car starts for the drive's ring `beat`, the rings before it
 *  taken: the drive's start, then the ring before, facing the next. */
export function readDriveStart(beat: number) {
    const from = driveRings[beat - 1] ?? { x: -driveStart, z: 0 };
    const ring = driveRings[beat] ?? boostGate;
    return { ...from, yaw: faceSpot(from, ring) };
}

/** Where the ball rests while a step needs none: on the sand across the
 *  net, ahead of the player, out of every path the step drives. */
function readRestingBall(tuning: Readonly<Tuning>) {
    return { x: 24, y: tuning.ballRadius, z: 0 };
}

/** Where `lessonId` starts the car and holds the ball on the applied
 *  court and tuning, with `beat` of its parts done. */
export function readLessonPose(
    world: World,
    lessonId: LessonId,
    beat = 0,
): LessonPose {
    const tuning = readAppliedTuning(world);
    switch (lessonId) {
        case LessonId.Drive:
            return { car: readDriveStart(beat), ball: readRestingBall(tuning) };
        case LessonId.Boost:
            return {
                car: { x: -boostStart, z: boostGate.z, yaw: facingNet },
                ball: readRestingBall(tuning),
            };
        case LessonId.Set: {
            const car = { x: -tuning.lessonSetFromNet, z: 0, yaw: facingNet };
            const stance = readCarStance(tuning);
            const roof = stance.boxHeight + stance.boxHalfHeight;
            const clean = readSetDome(tuning.setCleanReach, tuning);
            // Halfway up the clean window, clear of the roof as the car drives under.
            return {
                car,
                ball: {
                    x: -setBallFromNet,
                    y: roof + (tuning.ballRadius + clean.height) / 2,
                    z: 0,
                },
            };
        }
        //  The flip on open sand, then the same flip into the ball.
        case LessonId.Flip: {
            const pose = readHeldPose(tuning, {
                height: tuning.lessonFlipHeight,
                fromNet: tuning.lessonFlipFromNet,
                runUp: tuning.lessonFlipRunUp,
            });
            return beat > 0 ? pose : { ...pose, ball: readRestingBall(tuning) };
        }
        case LessonId.Lift:
            return readHeldPose(tuning, {
                height: tuning.lessonLiftHeight,
                fromNet: tuning.lessonLiftFromNet,
                runUp: tuning.lessonRunUp,
            });
        case LessonId.Smash:
            return readHeldPose(tuning, {
                height: tuning.lessonSmashHeight,
                fromNet: tuning.lessonSmashFromNet,
                runUp: tuning.lessonSmashRunUp,
            });
        //  The earlier tutorial's steps, which the room refuses to start.
        case LessonId.Serve:
        case LessonId.Receive:
        case LessonId.Rally:
            return {
                car: { x: tuning.practiceSpawnX, z: 0, yaw: facingNet },
                ball: null,
            };
    }
}
