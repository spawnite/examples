// @vitest-environment jsdom
import { CameraControlsImpl } from "@react-three/drei";
import * as THREE from "three";
import { MathUtils, PerspectiveCamera, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { carRideHeight } from "../../../src/car/rideHeight";
import { tuningDefaults } from "../../../src/tuning/defaults";
import { defaultCameraNumbers } from "../../../src/settings/cameraSettings";
import {
    ballCamBallPlace,
    keepCarInFrame,
    placeCarEye,
    sightMost,
    turnSight,
    type CarEyeInput,
} from "../../../src/views/camera/carEye";

//  The real camera controls draw the eye and the line of sight the chase
//  asks for, at every pitch it reaches up a wall, so the drawn camera
//  never rolls or turns over.

CameraControlsImpl.install({ THREE });

/** The line of sight `elevation` degrees up, turned `yaw` degrees about
 *  the world's up from -z. */
function readSight(elevation: number, yaw: number) {
    const e = MathUtils.degToRad(elevation);
    const y = MathUtils.degToRad(yaw);
    return new Vector3(
        -Math.sin(y) * Math.cos(e),
        Math.sin(e),
        -Math.cos(y) * Math.cos(e),
    );
}

/** Stands the controls' camera at `eye` looking along `sight`, as the car's
 *  camera does each frame, and returns the drawn camera. */
function draw(controls: CameraControlsImpl, eye: Vector3, sight: Vector3) {
    const target = eye.clone().addScaledVector(sight, 20);
    void controls.setLookAt(
        eye.x,
        eye.y,
        eye.z,
        target.x,
        target.y,
        target.z,
        false,
    );
    controls.update(0);
    const camera = controls.camera as PerspectiveCamera;
    camera.updateMatrixWorld();
    return camera;
}

/** The rig's input for a car 6 m up the wall at x 20, its pitch 60
 *  degrees, the ball far off on the floor, as the chase stands it. */
function readRigInput(over: Partial<CarEyeInput>): CarEyeInput {
    return {
        at: new Vector3(20, 6, 0),
        aim: new Vector3(1, 0, 0),
        ball: new Vector3(0, carRideHeight, -10),
        blend: 0,
        distance: defaultCameraNumbers.distance,
        height: defaultCameraNumbers.height,
        angleDegrees: defaultCameraNumbers.angleDegrees,
        highestDegrees: tuningDefaults.ballCamHighest,
        ballPlace: ballCamBallPlace,
        ballRadius: tuningDefaults.ballRadius,
        tiltPastCarDegrees: 0,
        halfHeightDegrees: 29.35,
        aspect: 16 / 9,
        chasePitch: MathUtils.degToRad(60),
        ...over,
    };
}

describe("the drawn camera at the chase's pitches", () => {
    it("draws every pitch up to the sight's clamp as asked, with no roll", () => {
        const camera = new PerspectiveCamera(58.7, 16 / 9);
        const controls = new CameraControlsImpl(camera);
        const eye = new Vector3(12, 1.5, -4);
        const most = MathUtils.radToDeg(sightMost);
        for (let elevation = -most; elevation <= most; elevation += 5)
            for (let yaw = 0; yaw < 360; yaw += 30) {
                const sight = readSight(elevation, yaw);
                const drawn = draw(controls, eye, sight);
                const forward = new Vector3(0, 0, -1).applyQuaternion(
                    drawn.quaternion,
                );
                const right = new Vector3(1, 0, 0).applyQuaternion(
                    drawn.quaternion,
                );
                expect(drawn.position.distanceTo(eye)).toBeLessThan(1e-6);
                expect(forward.distanceTo(sight)).toBeLessThan(1e-6);
                expect(Math.abs(right.y)).toBeLessThan(1e-6);
            }
        controls.dispose();
    });

    //  The rig's own framed poses, climbing a wall, along it off the wall
    //  and on the floor, turned by the look's full pitch either way and a
    //  hit's kick, draw within the sight's clamp, with no roll, as the rig
    //  asks.
    it("draws the rig's frames turned by the look and a kick within the clamp", () => {
        const camera = new PerspectiveCamera(58.7, 16 / 9);
        const controls = new CameraControlsImpl(camera);
        const frames: Partial<CarEyeInput>[] = [
            { aim: new Vector3(1, 0, 0) },
            {
                aim: new Vector3(0, 0, 1),
                chaseStandOff: new Vector3(-1, 0, 0),
                chaseWall: { x: -1, z: 0 },
            },
            {
                at: new Vector3(0, carRideHeight, 0),
                aim: new Vector3(0, 0, -1),
                chasePitch: 0,
            },
            //  The ball camera under a high ball, at its highest look.
            {
                at: new Vector3(0, carRideHeight, 0),
                aim: new Vector3(0, 0, -1),
                chasePitch: 0,
                blend: 1,
                ball: new Vector3(0, 14, -2),
            },
        ];
        let reached = 0;
        for (const frame of frames)
            for (let push = -50; push <= 30; push += 5)
                for (const kick of [0, 0.4]) {
                    const eye = new Vector3();
                    const target = new Vector3();
                    const input = readRigInput({
                        ...frame,
                        lookPitch: MathUtils.degToRad(push),
                    });
                    const pastEdge = placeCarEye(input, { eye, target });
                    keepCarInFrame(input, { eye, target }, { pastEdge });
                    turnSight(eye, target, MathUtils.degToRad(kick));
                    const sight = target.clone().sub(eye).normalize();
                    const drawn = draw(controls, eye, sight);
                    const forward = new Vector3(0, 0, -1).applyQuaternion(
                        drawn.quaternion,
                    );
                    const right = new Vector3(1, 0, 0).applyQuaternion(
                        drawn.quaternion,
                    );
                    const elevation = Math.asin(forward.y);
                    reached = Math.max(reached, Math.abs(elevation));
                    expect(Math.abs(elevation)).toBeLessThanOrEqual(
                        sightMost + 1e-9,
                    );
                    expect(forward.distanceTo(sight)).toBeLessThan(1e-6);
                    expect(Math.abs(right.y)).toBeLessThan(1e-6);
                }
        //  A full look up on the wall reaches about 79 degrees.
        expect(MathUtils.radToDeg(reached)).toBeGreaterThan(78);
        controls.dispose();
    });
});
