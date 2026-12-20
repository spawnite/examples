// The page's ball camera stood on a room's world tick by tick, as the car's
// camera stands it at the default settings, for the lesson's framing tests.
import { MathUtils, PerspectiveCamera, Vector3, type Quaternion } from "three";
import type { World } from "@spawnite/engine/core";
import {
    ballCamBallPlace,
    createCarEyeHold,
    readHeadingRate,
    settleCarEye,
    swingHeading,
    type CarEyeHold,
} from "../../src/views/camera/carEye";
import {
    carLens,
    defaultCameraNumbers,
} from "../../src/settings/cameraSettings";
import { readTuning } from "../../src/tuning/tuning";

const aspect = 16 / 9;
/** Half the lens's height, degrees, for the factory 90 across 16:9. */
const halfHeightDegrees = MathUtils.radToDeg(
    Math.atan(Math.tan(MathUtils.degToRad(carLens.degrees / 2)) / aspect),
);

/** A ball camera's state between ticks. */
export interface LessonEye {
    hold: CarEyeHold;
    aim: Vector3 | null;
    camera: PerspectiveCamera;
}

export function createLessonEye(): LessonEye {
    return {
        hold: createCarEyeHold(),
        aim: null,
        camera: new PerspectiveCamera(halfHeightDegrees * 2, aspect, 0.1, 400),
    };
}

const forward = new Vector3();
const line = new Vector3();
const place = { eye: new Vector3(), target: new Vector3() };

/** Stands the eye for one tick of `deltaSeconds` on the car at `at` with
 *  `attitude`, the ball at `ball`. `isPlaced` starts it afresh, as a
 *  lesson's placement does. */
export function stepLessonEye(
    eye: LessonEye,
    world: World,
    {
        at,
        attitude,
        ball,
        deltaSeconds,
        isPlaced,
    }: {
        at: Vector3;
        attitude: Quaternion;
        ball: Vector3;
        deltaSeconds: number;
        isPlaced: boolean;
    },
) {
    const tuning = readTuning(world);
    if (isPlaced) eye.hold = createCarEyeHold();
    forward.set(0, 0, -1).applyQuaternion(attitude);
    forward.y = 0;
    forward.normalize();
    const rate = readHeadingRate(
        defaultCameraNumbers.stiffness,
        line.subVectors(ball, at),
        forward,
    );
    const aim = (eye.aim ??= forward.clone());
    swingHeading(aim, forward, {
        rate,
        isBallCam: true,
        blend: 1,
        ballCamFastestTurn: tuning.ballCamFastestTurn,
        isPlaced,
        deltaSeconds,
    });
    settleCarEye(world, {
        input: {
            at,
            attitude,
            aim,
            ballAim: aim,
            ballCamFastestTurn: tuning.ballCamFastestTurn,
            ball,
            blend: 1,
            distance: defaultCameraNumbers.distance,
            height: defaultCameraNumbers.height,
            angleDegrees: defaultCameraNumbers.angleDegrees,
            highestDegrees: tuning.ballCamHighest,
            ballPlace: ballCamBallPlace,
            ballRadius: tuning.ballRadius,
            tiltPastCarDegrees: tuning.ballCamTiltPastCar,
            halfHeightDegrees,
            aspect,
        },
        place,
        hold: eye.hold,
        meetsWalls: false,
        deltaSeconds,
    });
    eye.camera.position.copy(place.eye);
    eye.camera.lookAt(place.target);
    eye.camera.updateMatrixWorld();
    return eye.camera;
}

/** Where `point` stands in `camera`'s frame, -1 to 1 across and up, and
 *  whether it is ahead of the eye and inside the frame by `margin`. */
export function readOnScreen(
    camera: PerspectiveCamera,
    point: Vector3,
    margin = 0.05,
) {
    const ahead = -point.clone().applyMatrix4(camera.matrixWorldInverse).z;
    const { x, y } = point.clone().project(camera);
    return {
        x,
        y,
        isSeen:
            ahead > 0 && Math.abs(x) <= 1 - margin && Math.abs(y) <= 1 - margin,
    };
}
