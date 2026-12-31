// @vitest-environment node
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
    Euler,
    MathUtils,
    Matrix4,
    PerspectiveCamera,
    Quaternion,
    Vector3,
} from "three";
import { describe, expect, it } from "vitest";
import { JumpPhase } from "../../../src/car/car";
import {
    carRideHeight,
    sprungBodyLift,
    sprungSpawnHeight,
} from "../../../src/car/rideHeight";
import models from "../../../src/models.json";
import { tuningDefaults } from "../../../src/tuning/defaults";
import {
    ballCamBallPlace,
    chaseLookShare,
    clampSightTurn,
    createCarEyeHold,
    holdBallTurn,
    keepCarInFrame,
    placeCarEye,
    readHeadingRate,
    readLeastBoom,
    sightMost,
    swingHeading,
    turnSight,
    type CarEyeHold,
    type CarEyeInput,
} from "../../../src/views/camera/carEye";
import {
    CarBody,
    carBody,
    readCarBodyShape,
    readCarSeat,
} from "../../../src/views/car/carBodies";
import {
    readCarOutline,
    readOutlineAt,
    wheelSteerRadians,
} from "../../../src/views/car/drawnCar";
import { readBallCue } from "../../../src/views/ball/ballCue";
import { readStickLook } from "../../../src/views/camera/stickLook";
import {
    createChasePitch,
    stepChasePitch,
} from "../../../src/views/camera/chasePitch";
import { hudTopBandUnits } from "../../../src/hud/kit/topBand";
import {
    carLens,
    cameraRanges,
    defaultCameraNumbers,
} from "../../../src/settings/cameraSettings";
import {
    arePointsInFrame,
    isBallSeen,
    readBallTop,
    type CarPoints,
} from "../carFrame";

const aspect = 16 / 9;
/** A phone held upright. */
const narrow = 9 / 16;
/** Half the lens's height, degrees, for `across` degrees across a 16:9
 *  screen. An upright window keeps that height's angle across its width, as
 *  the engine's lens does. */
function readHalfHeight(across: number, screen = aspect) {
    return MathUtils.radToDeg(
        Math.atan(
            Math.tan(MathUtils.degToRad(across / 2)) /
                aspect /
                Math.min(1, screen),
        ),
    );
}
//  The car's lens.
const halfHeightDegrees = readHalfHeight(carLens.degrees);

function makeInput(changes: Partial<CarEyeInput>): CarEyeInput {
    return {
        at: new Vector3(0, carRideHeight, 0),
        aim: new Vector3(0, 0, 1),
        ball: new Vector3(0, 3, 10),
        blend: 1,
        distance: defaultCameraNumbers.distance,
        height: defaultCameraNumbers.height,
        angleDegrees: defaultCameraNumbers.angleDegrees,
        highestDegrees: tuningDefaults.ballCamHighest,
        ballPlace: ballCamBallPlace,
        ballRadius: tuningDefaults.ballRadius,
        tiltPastCarDegrees: 0,
        halfHeightDegrees,
        aspect,
        ...changes,
    };
}

/** Places the eye, keeps the car in the frame as the page does with
 *  walls passed, and stands a camera with the input's lens there. */
function place(input: CarEyeInput) {
    const eye = new Vector3();
    const target = new Vector3();
    const pastEdge = placeCarEye(input, { eye, target });
    keepCarInFrame(input, { eye, target }, { pastEdge });
    const camera = new PerspectiveCamera(
        input.halfHeightDegrees * 2,
        input.aspect,
    );
    camera.position.copy(eye);
    camera.lookAt(target);
    camera.updateMatrixWorld();
    const sight = target.clone().sub(eye);
    const pitchDegrees = MathUtils.radToDeg(
        Math.atan2(sight.y, Math.hypot(sight.x, sight.z)),
    );
    return { eye, target, camera, pitchDegrees };
}

/** As `place`, with the boom's turn for the ball held from frame to frame
 *  as the page holds it, at `ballCamFastestTurn`'s default. */
function placeHeld(
    changes: Partial<CarEyeInput>,
    ease: { hold: CarEyeHold; deltaSeconds: number },
) {
    const input = makeInput({
        ballCamFastestTurn: tuningDefaults.ballCamFastestTurn,
        ...changes,
    });
    const ballTurn = holdBallTurn(input, ease.hold, ease.deltaSeconds);
    return place({ ...input, ballTurn });
}

/** Whether the whole drawn car lies in the frame, inside `margin` of its
 *  edges. */
function isCarInFrame(
    camera: PerspectiveCamera,
    at: Vector3,
    margin = 0.019,
    attitude = new Quaternion(),
) {
    return arePointsInFrame(
        camera,
        { at, attitude, points: readCarOutline() },
        margin,
    );
}

/** The court ball's radius, metres. */
const ballRadius = tuningDefaults.ballRadius;

/** Whether the whole ball of `radius` at `ball` lies in the frame: its
 *  centre ahead of the eye and its edge, round the line from the eye,
 *  inside the frame's edges. */
function isBallInFrame(
    camera: PerspectiveCamera,
    ball: Vector3,
    radius = ballRadius,
) {
    const view = ball.clone().applyMatrix4(camera.matrixWorldInverse);
    if (view.z >= 0) return false;
    const up = new Vector3(0, 1, 0).applyQuaternion(camera.quaternion);
    const right = new Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
    return [up, right].every((way) =>
        [1, -1].every((sign) => {
            const { x, y } = ball
                .clone()
                .addScaledVector(way, sign * radius)
                .project(camera);
            return Math.abs(x) <= 1 && Math.abs(y) <= 1;
        }),
    );
}

/** The level drawn car at `at`. */
function levelCar(at: Vector3): CarPoints {
    return { at, attitude: new Quaternion(), points: readCarOutline() };
}

/** Where each point of the level car's outline stands on the frame, its y
 *  from -1 at the bottom to 1 at the top. */
function readCarHeights(
    camera: PerspectiveCamera,
    at: Vector3,
    body?: CarBody,
) {
    return readCarOutline(body).map(
        (point) => point.clone().add(at).project(camera).y,
    );
}

/** An ultrawide 3440 by 1440 viewport for checking ball framing. */
const ultrawide = 3440 / 1440;

describe("a serve that rises over the car", () => {
    it("keeps the car whole and the falling ball in the frame as the boom returns", () => {
        const at = new Vector3(0, 0.17, 0);
        const ball = new Vector3(0, 14, 15.28);
        const input = makeInput({ at, ball, body: carBody });
        const eye = new Vector3(0, 0.35, -3.05);
        const target = new Vector3(0, 15, 20);
        keepCarInFrame(input, { eye, target });
        const camera = new PerspectiveCamera(halfHeightDegrees * 2, aspect);
        camera.position.copy(eye);
        camera.lookAt(target);
        camera.updateMatrixWorld();
        expect(isBallInFrame(camera, ball)).toBe(true);
        expect(
            Math.min(...readCarHeights(camera, at, carBody)),
        ).toBeGreaterThan(-0.981);
    });

    describe.each([
        {
            distance: defaultCameraNumbers.distance,
            height: defaultCameraNumbers.height,
        },
        ...cameraRanges.distance.flatMap((distance) =>
            cameraRanges.height.map((height) => ({ distance, height })),
        ),
    ])("with the boom $distance m back and $height m high", (boom) => {
        it.each([
            [5, 0.5],
            [8, 0],
            [9.7, 0],
            [10, 2],
            [15, 9],
            [20, 1],
        ])(
            "keeps the car's size and the whole car with the ball %s m up and %s m ahead",
            (height, ahead) => {
                const at = new Vector3(0, carRideHeight, 0);
                const outlineAt = readOutlineAt(
                    carBody,
                    new Vector3(0, sprungSpawnHeight, 0),
                    new Quaternion(),
                    new Vector3(),
                );
                const input = makeInput({
                    at,
                    ball: new Vector3(0, height, -ahead),
                    ...boom,
                    body: carBody,
                    outlineAt,
                    aim: new Vector3(0, 0, -1),
                });
                const { camera, eye } = place(input);
                expect(eye.distanceTo(at)).toBeCloseTo(
                    Math.max(
                        Math.hypot(boom.distance, boom.height),
                        readLeastBoom(input),
                    ),
                    6,
                );
                expect(
                    Math.min(...readCarHeights(camera, outlineAt, carBody)),
                ).toBeGreaterThan(-0.981);
                expect(camera.matrixWorld.elements[1]).toBeCloseTo(0);
            },
        );
    });

    it("keeps the body of a car climbing the end wall in view under a high ball", () => {
        const at = new Vector3(
            tuningDefaults.arenaLength / 2 - carRideHeight,
            8,
            0,
        );
        const attitude = new Quaternion().setFromEuler(
            new Euler(Math.PI / 2, 0, Math.PI / 2),
        );
        const { camera } = place(
            makeInput({
                at,
                ball: new Vector3(at.x - 6, 10, 0),
                attitude,
                aim: new Vector3(-1, 0, 0),
                chaseWall: { x: -1, z: 0 },
            }),
        );
        const heights = readCarOutline().map(
            (point) =>
                point.clone().applyQuaternion(attitude).add(at).project(camera)
                    .y,
        );
        const roof = Math.max(...heights);
        expect(roof).toBeLessThan(1);
        expect((roof + 1) / (roof - Math.min(...heights))).toBeGreaterThan(
            0.55,
        );
    });

    it.each([30, 60, 120])(
        "eases the reversal as the ball passes overhead at %i fps",
        (fps) => {
            const aim = new Vector3(0, 0, -1);
            const wanted = aim.clone();
            const turns = [0];
            let peak = 0;
            for (let frame = 1; frame <= fps; frame++) {
                const line = new Vector3(0, 8, (16 * frame) / fps);
                const rate = readHeadingRate(
                    defaultCameraNumbers.stiffness,
                    line,
                    wanted,
                );
                swingHeading(aim, wanted, {
                    rate,
                    isBallCam: true,
                    blend: 1,
                    ballCamFastestTurn: 0,
                    isPlaced: false,
                    deltaSeconds: 1 / fps,
                });
                const turned = MathUtils.radToDeg(Math.acos(-aim.z));
                turns.push(turned);
                if (frame >= fps / 10)
                    peak = Math.max(peak, turned - turns[frame - fps / 10]);
            }
            expect(peak).toBeGreaterThan(40);
            expect(peak).toBeLessThan(60);
            expect(aim.z).toBeCloseTo(1, 3);
        },
    );
});

/** The ball's flight from a hit: level and upright speed under the court's
 *  gravity and drag, until it lands. */
function flyBall(from: Vector3, speed: Vector3) {
    const path = [from.clone()];
    const ball = from.clone();
    const velocity = speed.clone();
    while (ball.y > ballRadius && path.length < 600) {
        velocity.addScaledVector(
            velocity,
            (-tuningDefaults.ballDrag * velocity.length()) / 60,
        );
        velocity.y -= tuningDefaults.ballGravity / 60;
        if (ball.y > tuningDefaults.roofHeight - ballRadius && velocity.y > 0)
            velocity.y *= -tuningDefaults.ballBounce;
        ball.addScaledVector(velocity, 1 / 60);
        path.push(ball.clone());
    }
    return path;
}

interface BallClearOptions {
    rows: number;
    radius?: number;
}

/** The share of the ball's disc in the frame and clear of the score. */
function readBallClear(
    camera: PerspectiveCamera,
    ball: Vector3,
    { rows, radius = ballRadius }: BallClearOptions,
) {
    const view = ball.clone().applyMatrix4(camera.matrixWorldInverse);
    if (view.z >= -radius) return 0;
    const unit = Math.max(rows / 1080, 0.75);
    let clear = 0;
    let all = 0;
    for (let across = -0.9; across <= 0.9; across += 0.2)
        for (let up = -0.9; up <= 0.9; up += 0.2) {
            if (across * across + up * up > 1) continue;
            all += 1;
            const { x, y } = view
                .clone()
                .add(new Vector3(across * radius, up * radius, 0))
                .applyMatrix4(camera.projectionMatrix);
            if (Math.abs(x) > 1 || Math.abs(y) > 1) continue;
            const down = ((1 - y) * rows) / 2;
            const aside = (Math.abs(x) * rows * camera.aspect) / 2;
            if (down > hudTopBandUnits * unit || aside > 149 * unit) clear += 1;
        }
    return clear / all;
}

describe("the ball camera after the player's own hit", () => {
    //  The car drives on toward +Z under the ball it struck.
    const hits = [
        { name: "a hard flat hit", up: 12, speed: 36 },
        { name: "a hard receding hit", up: 35, speed: 26 },
        { name: "a steep hit", up: 70, speed: 26 },
        { name: "a pop straight up", up: 88, speed: 18 },
        { name: "a soft low pop", up: 60, speed: 8 },
        { name: "a hit back over the car", up: 105, speed: 20 },
    ];
    const screens = [
        { screen: aspect, rows: 1080, across: 90 },
        { screen: aspect, rows: 648, across: 90 },
        { screen: ultrawide, rows: 1440, across: 90 },
        { screen: aspect, rows: 1080, across: 110 },
        { screen: aspect, rows: 1080, across: 60 },
    ];
    it.for(
        hits.flatMap((hit) =>
            [0, 50].flatMap((side) =>
                screens.map((shape) => ({ ...hit, side, ...shape })),
            ),
        ),
    )(
        "keeps the car's distance, the whole car and a way to the ball through $name at $side° aside, $across° across, $rows rows",
        ({ up, speed, side, screen, rows, across }) => {
            const at = new Vector3(0, carRideHeight, 0);
            const rise = MathUtils.degToRad(up);
            const turn = MathUtils.degToRad(side);
            const flight = flyBall(
                new Vector3(0, 1.5, 1.5),
                new Vector3(
                    Math.sin(turn) * Math.cos(rise),
                    Math.sin(rise),
                    Math.cos(turn) * Math.cos(rise),
                ).multiplyScalar(speed),
            );
            const aim = new Vector3(0, 0, 1);
            const wanted = aim.clone();
            const boom = Math.hypot(
                defaultCameraNumbers.distance,
                defaultCameraNumbers.height,
            );
            let blind = 0;
            for (const [frame, ball] of flight.entries()) {
                at.z = Math.min(20, frame * 0.15);
                const rate = readHeadingRate(
                    defaultCameraNumbers.stiffness,
                    ball.clone().sub(at),
                    wanted,
                );
                swingHeading(aim, wanted, {
                    rate,
                    isBallCam: true,
                    blend: 1,
                    ballCamFastestTurn: tuningDefaults.ballCamFastestTurn,
                    isPlaced: false,
                    deltaSeconds: 1 / 60,
                });
                const { camera, eye } = place(
                    makeInput({
                        at,
                        aim: aim.clone(),
                        ball,
                        aspect: screen,
                        halfHeightDegrees: readHalfHeight(across),
                    }),
                );
                expect(eye.distanceTo(at), `frame ${frame}`).toBeCloseTo(
                    boom,
                    6,
                );
                expect(isCarInFrame(camera, at), `frame ${frame}`).toBe(true);
                const cue = readBallCue(
                    ball.clone().applyMatrix4(camera.matrixWorldInverse),
                    ballRadius,
                    {
                        tanHalfHeight: Math.tan(
                            MathUtils.degToRad(camera.fov / 2),
                        ),
                        aspect: screen,
                        rows,
                    },
                );
                //  A ball at the eye fills the frame or fades out.
                const isBlind =
                    ball.distanceTo(eye) > 4.5 &&
                    readBallClear(camera, ball, { rows }) < 0.15 &&
                    (cue?.opacity ?? 0) < 0.5;
                blind = isBlind ? blind + 1 : 0;
                expect(blind, `frame ${frame}`).toBeLessThan(8);
            }
        },
    );
});

it("keeps the car in view as a struck ball comes down on it through a narrow lens", () => {
    //  A soft hit at 30 degrees, the car driving on after it and braking:
    //  the ball lands on the car.
    const rise = MathUtils.degToRad(30);
    const flight = flyBall(
        new Vector3(0, 1.5, 1.5),
        new Vector3(0, Math.sin(rise), Math.cos(rise)).multiplyScalar(10),
    );
    const at = new Vector3(0, carRideHeight, 0);
    const aim = new Vector3(0, 0, 1);
    const wanted = aim.clone();
    let speed = 16;
    for (const [frame, ball] of flight.entries()) {
        const rate = readHeadingRate(
            defaultCameraNumbers.stiffness,
            ball.clone().sub(at),
            wanted,
        );
        swingHeading(aim, wanted, {
            rate,
            isBallCam: true,
            blend: 1,
            ballCamFastestTurn: tuningDefaults.ballCamFastestTurn,
            isPlaced: false,
            deltaSeconds: 1 / 60,
        });
        const { camera } = place(
            makeInput({
                at,
                aim: aim.clone(),
                ball,
                halfHeightDegrees: readHalfHeight(60),
            }),
        );
        expect(isCarInFrame(camera, at), `frame ${frame}`).toBe(true);
        speed = Math.max(0, speed - 6 / 60);
        at.z += speed / 60;
    }
});

/** A recorded Set: the car drives under a falling ball at 15 m/s and sets it
 *  once past, 1.6 m over its centre and 1.4 m behind, so the line to the ball
 *  turns half round in three frames. */
function readCloseSet(seconds: number) {
    const contact = 0.25;
    const before = Math.min(seconds, contact) - contact;
    const after = Math.max(seconds - contact, 0);
    return {
        at: new Vector3(
            17.55 - 4.3 * (seconds - contact),
            carRideHeight,
            -1.06 - 14.7 * before - 13.5 * after,
        ),
        ball: new Vector3(
            18.4 + 8.6 * before,
            1.74 - 7.8 * before + 8.4 * after,
            0,
        ),
    };
}

describe("the ball camera's pitch as the ball passes close", () => {
    /** The pitch each frame, degrees, as the heading swings after the ball. */
    function readPitches(
        read: (seconds: number) => { at: Vector3; ball: Vector3 },
        { from, to, fps }: { from: number; to: number; fps: number },
    ) {
        const start = read(from);
        const aim = start.ball.clone().sub(start.at).setY(0).normalize();
        const wanted = aim.clone();
        const ease = { hold: createCarEyeHold(), deltaSeconds: 1 / fps };
        const pitches: number[] = [];
        for (let frame = 0; frame <= (to - from) * fps; frame++) {
            const { at, ball } = read(from + frame / fps);
            const rate = readHeadingRate(
                defaultCameraNumbers.stiffness,
                ball.clone().sub(at),
                wanted,
            );
            swingHeading(aim, wanted, {
                rate,
                isBallCam: true,
                blend: 1,
                ballCamFastestTurn: tuningDefaults.ballCamFastestTurn,
                isPlaced: false,
                deltaSeconds: 1 / fps,
            });
            pitches.push(
                placeHeld({ at, aim: aim.clone(), ball }, ease).pitchDegrees,
            );
        }
        return pitches;
    }

    /** The fastest the pitch turns, degrees a second. */
    function readFastest(pitches: number[], fps: number) {
        return Math.max(
            ...pitches
                .slice(1)
                .map((pitch, index) => Math.abs(pitch - pitches[index]) * fps),
        );
    }

    it.each([30, 60, 120])(
        "settles through a close Set without a dip at %i fps",
        (fps) => {
            //  At 30 fps only a frame near the contact shows the dip, so
            //  each rate runs from two phases.
            for (const from of [0, 0.5 / fps]) {
                const pitches = readPitches(readCloseSet, {
                    from,
                    to: 0.8,
                    fps,
                });
                //  How far the view comes back up within 0.05 s of its
                //  lowest.
                const lowest = pitches.indexOf(Math.min(...pitches));
                const after = pitches.slice(lowest, lowest + 1 + fps / 20);
                expect(Math.max(...after) - pitches[lowest]).toBeLessThan(3);
                expect(readFastest(pitches, fps)).toBeLessThan(361);
            }
        },
    );

    it.each([30, 60, 120])(
        "holds the pitch as a steep return lands behind the car at %i fps",
        (fps) => {
            const pitches = readPitches(
                (seconds) => ({
                    at: new Vector3(0, carRideHeight, 0),
                    ball: new Vector3(
                        0,
                        Math.max(
                            ballRadius,
                            carRideHeight +
                                2.2 -
                                14 * seconds -
                                (tuningDefaults.ballGravity / 2) * seconds ** 2,
                        ),
                        -6 * seconds,
                    ),
                }),
                { from: -0.4, to: 1, fps },
            );
            //  The look that keeps the car in the frame moves beside the hold.
            expect(readFastest(pitches, fps)).toBeLessThan(600);
        },
    );

    //  The ball starts 56 degrees off the heading, a little past where the
    //  hold starts.
    it.each([
        { name: "the heading faces the ball", blend: 1 },
        { name: "the ball camera is switched off", blend: 0.85 },
    ])("keeps catching up at the held speed once $name", ({ blend }) => {
        const hold = createCarEyeHold();
        const read = (height: number, aim: Vector3, share = 1) =>
            makeInput({
                aim,
                ball: new Vector3(3, height, 2),
                blend: share,
                ballCamFastestTurn: 720,
            });
        const away = new Vector3(0, 0, 1);
        const facing = new Vector3(3, 0, 2).normalize();
        const turns = [
            read(3, away),
            read(1, away),
            read(1, facing, blend),
        ].map((input) => MathUtils.radToDeg(holdBallTurn(input, hold, 1 / 60)));
        expect(turns[0] - turns[1]).toBeCloseTo(6);
        expect(turns[1] - turns[2]).toBeCloseTo(6);
    });

    it("follows a ball up to 38 degrees off the heading without a limit", () => {
        const hold = createCarEyeHold();
        const read = (height: number) =>
            makeInput({
                ball: new Vector3(4.7, height, 6),
                ballCamFastestTurn: tuningDefaults.ballCamFastestTurn,
            });
        holdBallTurn(read(1), hold, 1 / 60);
        const held = holdBallTurn(read(5), hold, 1 / 60);
        expect(held).toBe(holdBallTurn(read(5), createCarEyeHold(), 1 / 60));
    });

    it("pitches freely with no limit on the turn, and while the switch to the ball camera eases in", () => {
        for (const free of [{ ballCamFastestTurn: 0 }, { blend: 0.5 }]) {
            const hold = createCarEyeHold();
            const read = (height: number) =>
                makeInput({
                    ball: new Vector3(0, height, -2),
                    ballCamFastestTurn: tuningDefaults.ballCamFastestTurn,
                    ...free,
                });
            holdBallTurn(read(4), hold, 1 / 60);
            const held = holdBallTurn(read(1), hold, 1 / 60);
            expect(held).toBe(
                holdBallTurn(read(1), createCarEyeHold(), 1 / 60),
            );
        }
    });
});

describe("the ball camera through a close Set", () => {
    it.each([30, 60, 120])(
        "turns under 85 degrees in 0.1 s and keeps the ball and the car in view at %i fps",
        (fps) => {
            const start = readCloseSet(0);
            const aim = start.ball.clone().sub(start.at).setY(0).normalize();
            const wanted = aim.clone();
            const ease = { hold: createCarEyeHold(), deltaSeconds: 1 / fps };
            const turns: number[] = [];
            const sight = new Vector3();
            let last: Vector3 | null = null;
            let lost = 0;
            let behind = 0;
            for (let frame = 0; frame <= fps * 0.8; frame++) {
                const { at, ball } = readCloseSet(frame / fps);
                const rate = readHeadingRate(
                    defaultCameraNumbers.stiffness,
                    ball.clone().sub(at),
                    wanted,
                );
                swingHeading(aim, wanted, {
                    rate,
                    isBallCam: true,
                    blend: 1,
                    ballCamFastestTurn: tuningDefaults.ballCamFastestTurn,
                    isPlaced: false,
                    deltaSeconds: 1 / fps,
                });
                const { camera } = placeHeld(
                    { at, aim: aim.clone(), ball },
                    ease,
                );
                const heights = readCarHeights(camera, at);
                const roof = Math.max(...heights);
                expect(
                    (roof + 1) / (roof - Math.min(...heights)),
                    `frame ${frame}`,
                ).toBeGreaterThan(0.9);
                if (readBallClear(camera, ball, { rows: 1080 }) < 0.5)
                    lost += 1 / fps;
                if (aim.angleTo(wanted) > MathUtils.degToRad(15))
                    behind += 1 / fps;
                camera.getWorldDirection(sight);
                if (last) turns.push(MathUtils.radToDeg(sight.angleTo(last)));
                last = sight.clone();
            }
            //  The most the view turns in a tenth of a second.
            let tenth = 0;
            for (let end = fps / 10; end <= turns.length; end++)
                tenth = Math.max(
                    tenth,
                    turns.slice(end - fps / 10, end).reduce((a, b) => a + b, 0),
                );
            expect(tenth).toBeLessThan(85);
            expect(lost).toBe(0);
            expect(behind).toBeLessThan(0.3);
        },
    );
});

it.each([30, 60, 120])(
    "shows a fast return again within 0.15 s as it flies on past the car at %i fps",
    (fps) => {
        //  The ball passes 2.2 m over the car's centre, the two closing at
        //  39 m/s, and goes on behind. With a 1.5 m radius it stays
        //  hidden for the full 0.15 s at 60 fps.
        const radius = 1.15;
        const aim = new Vector3(0, 0, 1);
        const wanted = aim.clone();
        const ease = { hold: createCarEyeHold(), deltaSeconds: 1 / fps };
        let hidden = 0;
        let longest = 0;
        for (let frame = 0; frame <= fps * 1.2; frame++) {
            const seconds = frame / fps - 0.4;
            const at = new Vector3(0, carRideHeight, 15 * seconds);
            const fall =
                4 * seconds + (tuningDefaults.ballGravity / 2) * seconds ** 2;
            const ball = new Vector3(
                0,
                Math.max(radius, carRideHeight + 2.2 - fall),
                -24 * seconds,
            );
            const rate = readHeadingRate(
                defaultCameraNumbers.stiffness,
                ball.clone().sub(at),
                wanted,
            );
            swingHeading(aim, wanted, {
                rate,
                isBallCam: true,
                blend: 1,
                ballCamFastestTurn: tuningDefaults.ballCamFastestTurn,
                isPlaced: false,
                deltaSeconds: 1 / fps,
            });
            const { camera } = placeHeld(
                { at, aim: aim.clone(), ball, ballRadius: radius },
                ease,
            );
            const isHidden =
                readBallClear(camera, ball, { rows: 1080, radius }) < 0.5;
            hidden = isHidden ? hidden + 1 / fps : 0;
            longest = Math.max(longest, hidden);
        }
        expect(longest).toBeLessThan(0.15);
    },
);

/** Where the HUD's top band ends on a 1080-row screen, in the screen's -1 to
 *  1 units up from the middle. */
const bandFoot = 1 - (2 * hudTopBandUnits) / 1080;

describe("the ball camera with the ball overhead", () => {
    it.each([aspect, ultrawide, 1492 / 1355])(
        "tracks a high ball without zooming on aspect %s",
        (screen) => {
            const at = new Vector3(0, carRideHeight, 0);
            for (const [height, ahead] of [
                [7, 1.2],
                [11, 0],
                [16, -0.2],
            ]) {
                const ball = new Vector3(0, height, ahead);
                const { camera, eye } = place(
                    makeInput({
                        at,
                        ball,
                        aspect: screen,
                        tiltPastCarDegrees: tuningDefaults.ballCamTiltPastCar,
                    }),
                );
                expect(eye.distanceTo(at)).toBeCloseTo(
                    Math.hypot(2.85, 1.1),
                    5,
                );
                expect(isBallInFrame(camera, ball)).toBe(true);
                const projected = ball.clone().project(camera);
                expect(Math.abs(projected.y - ballCamBallPlace)).toBeLessThan(
                    height < 15 ? 0.05 : 0.2,
                );
            }
        },
    );
    it.for(
        [
            [3, 1],
            [4, 2],
            [5, 4],
            [6, 8],
        ].flatMap(([height, ahead]) =>
            [
                { screen: aspect, name: "16:9" },
                { screen: ultrawide, name: "21:9" },
            ].map((shape) => ({ height, ahead, ...shape })),
        ),
    )(
        "keeps the whole ball in the frame $height m up and $ahead m ahead of a grounded car on a $name screen",
        ({ height, ahead, screen }) => {
            const at = new Vector3(0, carRideHeight, 0);
            const ball = new Vector3(0, height, ahead);
            const { camera } = place(makeInput({ at, ball, aspect: screen }));
            expect(isBallInFrame(camera, ball)).toBe(true);
        },
    );

    it.for(
        [3, 4.8, 6.2, 10, 15, 20].flatMap((height) =>
            [
                { screen: aspect, name: "16:9" },
                { screen: ultrawide, name: "21:9" },
            ].flatMap((shape) =>
                [0, 20, 45].map((tilt) => ({ height, tilt, ...shape })),
            ),
        ),
    )(
        "limits the extra pitch under a ball $height m straight over it on a $name screen, tilting $tilt° past the car",
        ({ height, tilt, screen }) => {
            const at = new Vector3(0, carRideHeight, 0);
            const { camera, pitchDegrees } = place(
                makeInput({
                    at,
                    ball: new Vector3(0, height, 0),
                    aspect: screen,
                    tiltPastCarDegrees: tilt,
                }),
            );
            const whole = place(
                makeInput({
                    at,
                    ball: new Vector3(0, height, 0),
                    aspect: screen,
                }),
            );
            expect(pitchDegrees).toBeLessThanOrEqual(
                whole.pitchDegrees + tilt + 1e-6,
            );
            if (tilt === 0) expect(isCarInFrame(camera, at)).toBe(true);
            if (tilt === 45)
                expect(isBallInFrame(camera, new Vector3(0, height, 0))).toBe(
                    true,
                );
        },
    );

    it("holds the look still as a ball rises out of the frame", () => {
        const at = new Vector3(0, carRideHeight, 0);
        const pitches = [8, 10, 12, 15].map(
            (height) =>
                place(makeInput({ at, ball: new Vector3(0, height, 0) }))
                    .pitchDegrees,
        );
        for (const pitch of pitches) expect(pitch).toBeCloseTo(pitches[0], 6);
    });

    it("keeps the car whole where the ball fits beside it", () => {
        const at = new Vector3(0, carRideHeight, 0);
        const ball = new Vector3(0, 2.5, 0.5);
        const { camera } = place(makeInput({ at, ball }));
        expect(isBallInFrame(camera, ball)).toBe(true);
        expect(isCarInFrame(camera, at)).toBe(true);
    });

    it("keeps the car whole where the whole ball would need it cropped", () => {
        const at = new Vector3(0, carRideHeight, 0);
        const ball = new Vector3(0, 3.7, 2);
        // A 1 m ball fits here without cropping either object.
        const radius = 1.15;
        const { camera } = place(makeInput({ at, ball, ballRadius: radius }));
        //  The ball's top passes the foot of the HUD's top band rather than
        //  the car's tires the frame's lower edge.
        expect(readBallTop(camera, ball, radius)).toBeGreaterThan(bandFoot);
        expect(isCarInFrame(camera, at)).toBe(true);
    });

    it("leaves the chase camera's frame to the car", () => {
        const at = new Vector3(0, carRideHeight, 0);
        const ball = new Vector3(0, 10, 0);
        const { camera } = place(makeInput({ at, ball, blend: 0 }));
        expect(isCarInFrame(camera, at)).toBe(true);
    });
});

describe("the ball camera under a high set", () => {
    it("leaves the score clear when the HUD stops shrinking on a short screen", () => {
        const rows = 640;
        const ball = new Vector3(0, 7, 6);
        const { camera } = place(
            makeInput({
                ball,
                rows,
                tiltPastCarDegrees: tuningDefaults.ballCamTiltPastCar,
            }),
        );
        const top = readBallTop(camera, ball, ballRadius);
        expect(((1 - top) * rows) / 2).toBeGreaterThan(hudTopBandUnits * 0.75);
    });

    it.each([aspect, ultrawide, 1492 / 1355])(
        "keeps the car and a rising set together on approach at aspect %s",
        (screen) => {
            const at = new Vector3(0, carRideHeight, 0);
            for (const [height, ahead] of [
                [7, 7],
                [8.8, 9],
                [12, 12],
            ]) {
                const ball = new Vector3(0, height, ahead);
                const { camera, eye } = place(
                    makeInput({
                        at,
                        ball,
                        aspect: screen,
                        tiltPastCarDegrees: tuningDefaults.ballCamTiltPastCar,
                    }),
                );
                expect(isCarInFrame(camera, at), `${height} m up`).toBe(true);
                expect(readBallTop(camera, ball, ballRadius)).toBeLessThan(
                    bandFoot,
                );
                expect(eye.distanceTo(at)).toBeCloseTo(
                    Math.hypot(2.85, 1.1),
                    5,
                );
            }
        },
    );

    //  A set well ahead of the car still fits over it, under the HUD's top
    //  band, where the score and the practice bar end.
    it.for(
        [
            [6, 8],
            [9, 11],
            [12, 15],
            [16, 20],
        ].flatMap(([height, ahead]) =>
            [defaultCameraNumbers.distance, 5].flatMap((distance) =>
                [
                    { screen: aspect, name: "16:9" },
                    { screen: ultrawide, name: "21:9" },
                ].map((shape) => ({ height, ahead, distance, ...shape })),
            ),
        ),
    )(
        "keeps the whole ball under the HUD's top band $height m up and $ahead m ahead of a grounded car, $distance m back, on a $name screen",
        ({ height, ahead, distance, screen }) => {
            const at = new Vector3(0, carRideHeight, 0);
            const ball = new Vector3(0, height, ahead);
            const { camera } = place(
                makeInput({ at, ball, distance, aspect: screen }),
            );
            expect(isBallInFrame(camera, ball)).toBe(true);
            expect(readBallTop(camera, ball, ballRadius)).toBeLessThanOrEqual(
                bandFoot,
            );
        },
    );
});

describe("the ball camera under a ball high over the car", () => {
    //  Straight over the car, just ahead of it, and just behind it where
    //  the heading still looks ahead. No look from the car's own distance
    //  shows both, so the car stays and the arrow points to the ball.
    it.for(
        [60, 90].flatMap((across) =>
            [9, 11, 13, 16].flatMap((height) =>
                [-0.29, 0, 0.5].flatMap((ahead) =>
                    [defaultCameraNumbers.distance, 1.5].flatMap((distance) =>
                        [
                            { screen: aspect, name: "16:9" },
                            { screen: ultrawide, name: "21:9" },
                        ].map((shape) => ({
                            across,
                            height,
                            ahead,
                            distance,
                            ...shape,
                        })),
                    ),
                ),
            ),
        ),
    )(
        "keeps the car and points to the ball $height m up and $ahead m ahead at $across° across, $distance m back, on a $name screen",
        ({ across, height, ahead, distance, screen }) => {
            const at = new Vector3(0, carRideHeight, 0);
            const ball = new Vector3(0, height, ahead);
            const { camera } = place(
                makeInput({
                    at,
                    ball,
                    distance,
                    halfHeightDegrees: readHalfHeight(across),
                    aspect: screen,
                }),
            );
            expect(isBallSeen(camera, ball, ballRadius)).toBe(false);
            expect(isCarInFrame(camera, at)).toBe(true);
            const cue = readBallCue(
                ball.clone().applyMatrix4(camera.matrixWorldInverse),
                ballRadius,
                {
                    tanHalfHeight: Math.tan(MathUtils.degToRad(camera.fov / 2)),
                    aspect: screen,
                    rows: 1080,
                },
            );
            expect(cue?.opacity).toBe(1);
            expect(cue?.angle).toBeCloseTo(Math.PI / 2, 3);
        },
    );

    it("frames the ball and the car again as the car flies up to it", () => {
        const ball = new Vector3(0, 8.8, 3.8);
        const at = new Vector3(0, 3, 0);
        const { camera } = place(makeInput({ at, ball }));
        expect(isBallInFrame(camera, ball)).toBe(true);
        expect(isCarInFrame(camera, at)).toBe(true);
    });
});

describe("the ball camera's toggle under a high ball", () => {
    //  The page eases the blend at the factory transition, 3 a second; and
    //  every frame partway shows the whole car.
    it.for(
        [60, 90, 110].flatMap((across) =>
            [
                new Vector3(0, 11, 2),
                new Vector3(0, 11, 0.5),
                new Vector3(0, 7, 1),
                new Vector3(0, 15, 1),
            ].flatMap((ball) => [1, 0].map((to) => ({ across, ball, to }))),
        ),
    )(
        "keeps the whole car each frame at $across° across toward blend $to",
        ({ across, ball, to }) => {
            const at = new Vector3(0, carRideHeight, 0);
            let blend = 1 - to;
            for (let frame = 0; frame < 120; frame++) {
                blend = MathUtils.damp(blend, to, 3, 1 / 60);
                const input = makeInput({
                    at,
                    ball,
                    blend,
                    halfHeightDegrees: readHalfHeight(across),
                });
                expect(
                    arePointsInFrame(place(input).camera, levelCar(at)),
                    `frame ${frame} blend ${blend}`,
                ).toBe(true);
            }
        },
    );
});

describe("the ball camera with the heading still turning", () => {
    //  The heading eases round toward the ball, so for a moment a high ball
    //  stands behind or beside the look, and the car stays whole.
    it.for(
        [6, 10, 15].flatMap((height) =>
            [180, 135, 90, 60, 30, 0].flatMap((behind) =>
                [
                    { screen: aspect, name: "16:9" },
                    { screen: ultrawide, name: "21:9" },
                ].map((shape) => ({ height, behind, ...shape })),
            ),
        ),
    )(
        "keeps the car whole, $height m up with the heading $behind° off the ball on a $name screen",
        ({ height, behind, screen }) => {
            const at = new Vector3(0, carRideHeight, 0);
            const turn = MathUtils.degToRad(behind);
            //  The ball 7 m from the car along -Z; the heading `behind`
            //  degrees round from facing it.
            const ball = new Vector3(0, height, -7);
            const aim = new Vector3(Math.sin(turn), 0, -Math.cos(turn));
            const input = makeInput({
                at,
                aim,
                ball,
                aspect: screen,
            });
            expect(arePointsInFrame(place(input).camera, levelCar(at))).toBe(
                true,
            );
        },
    );
});

describe("the ball camera with a high ball off to the side of the turning heading", () => {
    //  The heading still faces +Z while a ball stands high off to its
    //  side, and the car stays whole.
    it("keeps the car whole for a ball the rig's look leaves wholly over the frame", () => {
        const at = new Vector3(0, carRideHeight, 0);
        const ball = new Vector3(7, 12, -2.9);
        const input = makeInput({
            at,
            aim: new Vector3(0, 0, 1),
            ball,
        });
        const placed = place(input);
        expect(isCarInFrame(placed.camera, at)).toBe(true);
    });

    it.for(
        [5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16].flatMap((height) =>
            [3, 5, 7, 9].flatMap((side) =>
                [
                    { screen: aspect, name: "16:9" },
                    { screen: ultrawide, name: "21:9" },
                ].map((shape) => ({ height, side, ...shape })),
            ),
        ),
    )(
        "keeps the car whole under a ball $height m up and $side m to the side on a $name screen",
        ({ height, side, screen }) => {
            const at = new Vector3(0, carRideHeight, 0);
            const ball = new Vector3(side, height, -2.9);
            const input = makeInput({
                at,
                aim: new Vector3(0, 0, 1),
                ball,
                aspect: screen,
            });
            expect(arePointsInFrame(place(input).camera, levelCar(at))).toBe(
                true,
            );
        },
    );
});

describe("the ball camera under a high ball", () => {
    it("looks up toward a ball 15 m over a grounded car as far as the car allows", () => {
        const at = new Vector3(0, carRideHeight, 0);
        const ball = new Vector3(0, 15, 1);
        const input = makeInput({ at, ball });
        const placed = place(input);
        expect(arePointsInFrame(placed.camera, levelCar(at))).toBe(true);
        expect(at.clone().project(placed.camera).y).toBeGreaterThan(-1);
        expect(placed.eye.y).toBeGreaterThanOrEqual(0.3);
        expect(placed.pitchDegrees).toBeGreaterThan(20);
    });

    it("keeps a flying car in the frame with the ball high over it", () => {
        const at = new Vector3(0, 6, 0);
        const { camera, pitchDegrees } = place(
            makeInput({ at, ball: new Vector3(0, 20, 2) }),
        );
        expect(isCarInFrame(camera, at)).toBe(true);
        expect(pitchDegrees).toBeGreaterThan(40);
    });

    it("keeps the car in the frame with the ball low under a flying car", () => {
        const at = new Vector3(0, 8, 0);
        const { camera } = place(
            makeInput({ at, ball: new Vector3(0, 0.5, 4) }),
        );
        expect(isCarInFrame(camera, at)).toBe(true);
    });

    it("looks no higher than the highest pitch", () => {
        const at = new Vector3(0, 6, 0);
        const { pitchDegrees } = place(
            makeInput({ at, ball: new Vector3(0, 30, 1), highestDegrees: 25 }),
        );
        expect(pitchDegrees).toBeLessThanOrEqual(25 + 1e-6);
    });

    it("holds a ball at the car's height straight ahead at its place over the frame's middle", () => {
        const ball = new Vector3(0, carRideHeight + 1, 15);
        const { camera } = place(makeInput({ ball }));
        const { x, y } = ball.clone().project(camera);
        expect(Math.abs(x)).toBeLessThan(0.01);
        //  Within the turn the frame keeper takes from it, seen from the
        //  raised boom.
        expect(Math.abs(y - ballCamBallPlace)).toBeLessThan(0.03);
    });

    it("keeps the look down with a ball on the floor far ahead, as Rocket League's frame does", () => {
        const { pitchDegrees } = place(
            makeInput({ ball: new Vector3(0, 0.9, 30) }),
        );
        expect(pitchDegrees).toBeLessThan(defaultCameraNumbers.angleDegrees);
    });

    it("stands the chase camera behind and above the car, whatever the ball", () => {
        const at = new Vector3(0, carRideHeight, 0);
        const { eye } = place(
            makeInput({ at, ball: new Vector3(0, 15, 1), blend: 0 }),
        );
        expect(eye.x).toBeCloseTo(0);
        expect(eye.y).toBeCloseTo(carRideHeight + defaultCameraNumbers.height);
        expect(eye.z).toBeCloseTo(-defaultCameraNumbers.distance);
    });

    it("keeps the car in the middle of the frame while the ball crosses behind it", () => {
        const at = new Vector3(0, carRideHeight, 0);
        //  The heading still points ahead, as it does for the frames the
        //  swing takes to turn onto the ball's line.
        const input = makeInput({ at, ball: new Vector3(0, 15, -3) });
        const placed = place(input);
        const { x } = at.clone().project(placed.camera);
        expect(Math.abs(x)).toBeLessThan(0.01);
        expect(arePointsInFrame(placed.camera, levelCar(at))).toBe(true);
    });

    it("tilts only as far as needed to follow a ball above the car", () => {
        const at = new Vector3(0, carRideHeight, 0);
        const ball = new Vector3(0, 5, 3);
        // A 0.4 m ball fits without using the extra tilt past the car.
        const radius = 1.15;
        const whole = place(makeInput({ at, ball, ballRadius: radius }));
        const past = place(
            makeInput({ at, ball, ballRadius: radius, tiltPastCarDegrees: 20 }),
        );
        expect(past.pitchDegrees).toBeGreaterThan(whole.pitchDegrees);
        expect(readBallTop(past.camera, ball, radius)).toBeLessThan(bandFoot);
        expect(ball.clone().project(past.camera).y).toBeGreaterThan(
            ballCamBallPlace,
        );
        expect(past.pitchDegrees).toBeLessThanOrEqual(
            whole.pitchDegrees + 20 + 1e-6,
        );
        expect(readBallTop(past.camera, ball, radius)).toBeLessThan(
            readBallTop(whole.camera, ball, radius),
        );
        expect(at.clone().project(past.camera).y).toBeGreaterThanOrEqual(-1);
    });
});

describe.each(Object.values(CarBody))("the drawn %s's outline", (body) => {
    const { seat, frontHubs } = readCarBodyShape(body);

    it("reaches past each face of the model's bounds where it sits on the car", () => {
        const { min, max } = models[body].bounds;
        for (const axis of [0, 1, 2] as const) {
            const along = readCarOutline(body).map((point) =>
                point.getComponent(axis),
            );
            expect(Math.min(...along)).toBeLessThanOrEqual(
                (min[axis] ?? 0) + seat[axis] + 1e-6,
            );
            expect(Math.max(...along)).toBeGreaterThanOrEqual(
                (max[axis] ?? 0) + seat[axis] - 1e-6,
            );
        }
    });

    it("draws its front tyres at the model's front wheel hubs", () => {
        const file = readFileSync(
            join(import.meta.dirname, `../../../public/assets/${body}.glb`),
        );
        const length = file.readUInt32LE(12);
        const gltf = JSON.parse(
            file.subarray(20, 20 + length).toString("utf8"),
        ) as { nodes: { name?: string; translation?: number[] }[] };
        const hubs = gltf.nodes
            .filter(({ name }) => name?.startsWith("wheelFront"))
            .map(({ translation }) => translation ?? []);
        expect(hubs).toHaveLength(frontHubs.length);
        for (const hub of hubs)
            expect(
                frontHubs.some((known) =>
                    known.every(
                        (value, axis) =>
                            Math.abs(value - (hub[axis] ?? 0)) < 1e-3,
                    ),
                ),
                hub.join(),
            ).toBe(true);
    });
});

//  The eye's heading toward the one wanted, over frames of a given length.
describe("the heading's swing", () => {
    /** Degrees turned left from -Z after `seconds`, toward `wantedDegrees`
     *  left of it, and the fastest frame's degrees a second. */
    const swing = (
        wantedDegrees: number,
        {
            most,
            rate,
            seconds,
            isBallCam = true,
        }: {
            most: number;
            rate: number;
            seconds: number;
            isBallCam?: boolean;
        },
    ) => {
        const aim = new Vector3(0, 0, -1);
        const left = MathUtils.degToRad(wantedDegrees);
        const wanted = new Vector3(-Math.sin(left), 0, -Math.cos(left));
        if (Math.abs(wantedDegrees) === 180) wanted.set(0, 0, 1);
        const before = aim.clone();
        let turned = 0;
        let fastest = 0;
        for (let frame = 0; frame < Math.round(seconds * rate); frame++) {
            before.copy(aim);
            swingHeading(aim, wanted, {
                rate: 11.5,
                isBallCam,
                blend: 1,
                ballCamFastestTurn: most,
                isPlaced: false,
                deltaSeconds: 1 / rate,
            });
            const step = MathUtils.radToDeg(
                Math.atan2(
                    before.z * aim.x - before.x * aim.z,
                    before.dot(aim),
                ),
            );
            turned += step;
            fastest = Math.max(fastest, Math.abs(step) * rate);
        }
        return { turned, fastest };
    };

    it.each([30, 60, 120])(
        "eases with no limit at %i frames a second",
        (rate) => {
            const { turned } = swing(180, { most: 0, rate, seconds: 0.2 });
            expect(turned).toBeCloseTo(180 * (1 - Math.exp(-11.5 * 0.2)), 6);
        },
    );

    it.each([
        { rate: 30, wanted: 180 },
        { rate: 60, wanted: 180 },
        { rate: 120, wanted: 180 },
        { rate: 60, wanted: -170 },
    ])(
        "turns $wanted degrees at 720 a second at $rate frames a second",
        ({ rate, wanted }) => {
            const early = swing(wanted, { most: 720, rate, seconds: 0.1 });
            expect(early.turned).toBeCloseTo(72 * Math.sign(wanted), 6);
            expect(early.fastest).toBeCloseTo(720, 6);
            //  The ease takes over near the end, and arrives.
            const late = swing(wanted, { most: 720, rate, seconds: 1 });
            expect(late.fastest).toBeLessThan(720 + 1e-6);
            expect(late.turned).toBeCloseTo(wanted, 0);
        },
    );

    it("faces a placement at once, whatever the limit", () => {
        const aim = new Vector3(0, 0, -1);
        swingHeading(aim, new Vector3(0, 0, 1), {
            rate: 11.5,
            isBallCam: true,
            blend: 1,
            ballCamFastestTurn: 720,
            isPlaced: true,
            deltaSeconds: 1 / 60,
        });
        expect(aim.z).toBe(1);
        expect(aim.x).toBe(0);
    });

    it.each([0.5, 1, 3])(
        "never limits the switch to the ball camera at a transition of %f",
        (transition) => {
            const turnAfterSwitch = (most: number) => {
                const aim = new Vector3(0, 0, -1);
                const wanted = new Vector3(0, 0, 1);
                let blend = 0;
                const turned: number[] = [];
                for (let frame = 0; frame < 60; frame++) {
                    swingHeading(aim, wanted, {
                        rate: 11.5,
                        isBallCam: true,
                        blend,
                        ballCamFastestTurn: most,
                        isPlaced: false,
                        deltaSeconds: 1 / 60,
                    });
                    blend = MathUtils.damp(blend, 1, transition * 3, 1 / 60);
                    turned.push(aim.angleTo(wanted));
                }
                return turned;
            };
            expect(turnAfterSwitch(720)).toEqual(turnAfterSwitch(0));
        },
    );

    it("never limits the chase", () => {
        const chase = { rate: 60, seconds: 0.2, isBallCam: false };
        expect(swing(180, { ...chase, most: 720 })).toEqual(
            swing(180, { ...chase, most: 0 }),
        );
    });

    it("leaves a turn slower than the limit as it is", () => {
        const take = (most: number) =>
            swing(20, { most, rate: 60, seconds: 0.1 }).turned;
        expect(take(720)).toBe(take(0));
    });
});

describe("the chase and the ball camera at the factory settings", () => {
    it("looks down at the chase's own angle where the whole car fits", () => {
        const { pitchDegrees } = place(makeInput({ blend: 0 }));
        expect(pitchDegrees).toBeCloseTo(defaultCameraNumbers.angleDegrees, 6);
    });

    it("keeps the ball camera's lowest look within a few degrees with the ball low under a flying car", () => {
        const at = new Vector3(0, 8, 0);
        const { camera, pitchDegrees } = place(
            makeInput({ at, ball: new Vector3(0, 0.5, 4) }),
        );
        //  Past −30° only by the least turn the whole car needs.
        expect(pitchDegrees).toBeGreaterThanOrEqual(-34);
        expect(isCarInFrame(camera, at)).toBe(true);
    });

    it("keeps a car pitched nose down in the frame under a high ball", () => {
        const at = new Vector3(0, 6, 0);
        const attitude = new Quaternion().setFromEuler(
            new Euler(MathUtils.degToRad(90), 0, 0),
        );
        const { camera } = place(
            makeInput({ at, attitude, ball: new Vector3(0, 15, 2) }),
        );
        expect(isCarInFrame(camera, at, 0.019, attitude)).toBe(true);
    });
});

/** The car's attitudes a flight reaches: pitched either way, rolled,
 *  and turned across the camera. */
const attitudes = [-90, -45, 0, 45, 90, 180].flatMap((pitch) =>
    [0, 90].flatMap((yaw) =>
        [0, 90].map((roll) =>
            new Quaternion().setFromEuler(
                new Euler(
                    MathUtils.degToRad(pitch),
                    MathUtils.degToRad(yaw),
                    MathUtils.degToRad(roll),
                    "YXZ",
                ),
            ),
        ),
    ),
);

describe.each([60, carLens.degrees, 110])(
    "the drawn car in the frame at %d degrees across",
    (across) => {
        const lens = readHalfHeight(across);
        it.each([
            ["the ball low under a flying car", 8, new Vector3(0, 0.5, 4)],
            ["the ball high over a flying car", 6, new Vector3(0, 20, 2)],
            [
                "the ball 15 m over a grounded car",
                carRideHeight,
                new Vector3(0, 15, 1),
            ],
            [
                "the ball 5 m up ahead of a grounded car",
                carRideHeight,
                new Vector3(0, 5, 4),
            ],
            [
                "the ball ahead at the car's height",
                carRideHeight,
                new Vector3(0, 1.35, 15),
            ],
        ])(
            "frames it at every attitude, wide and narrow, with %s",
            (_name, height, ball) => {
                const at = new Vector3(0, height, 0);
                for (const attitude of attitudes)
                    for (const blend of [0, 0.5, 1])
                        for (const screen of [aspect, narrow]) {
                            const input = makeInput({
                                at,
                                attitude,
                                ball,
                                blend,
                                halfHeightDegrees: lens,
                                aspect: screen,
                            });
                            expect(
                                arePointsInFrame(place(input).camera, {
                                    at,
                                    attitude,
                                    points: readCarOutline(),
                                }),
                                `${attitude.toArray().join()} blend ${blend} aspect ${screen}`,
                            ).toBe(true);
                        }
            },
        );

        it("never turns the look down as a ball rises 3 to 16 m over a grounded car", () => {
            const at = new Vector3(0, carRideHeight, 0);
            let last = -Infinity;
            for (let height = 3; height <= 16; height += 0.5) {
                const { pitchDegrees } = place(
                    makeInput({
                        at,
                        ball: new Vector3(0, height, 0.5),
                        halfHeightDegrees: lens,
                    }),
                );
                expect(pitchDegrees, `${height} m`).toBeGreaterThanOrEqual(
                    last - 1e-6,
                );
                last = pitchDegrees;
            }
        });

        it("frames it at the ball camera's highest look, a ball straight over a grounded car", () => {
            const at = new Vector3(0, carRideHeight, 0);
            const input = makeInput({
                at,
                ball: new Vector3(0, 30, 0.5),
                halfHeightDegrees: lens,
            });
            const placed = place(input);
            expect(placed.pitchDegrees).toBeLessThanOrEqual(
                tuningDefaults.ballCamHighest + 1e-6,
            );
            expect(arePointsInFrame(placed.camera, levelCar(at))).toBe(true);
        });

        it("frames it from a boom a wall shortened, leaving the eye where it stands", () => {
            const at = new Vector3(0, carRideHeight, 0);
            const attitude = new Quaternion().setFromEuler(
                new Euler(MathUtils.degToRad(45), 0, 0),
            );
            const input = makeInput({
                at,
                attitude,
                ball: new Vector3(0, 0.9, 20),
                halfHeightDegrees: lens,
            });
            const eye = new Vector3();
            const target = new Vector3();
            placeCarEye(input, { eye, target });
            //  The boom pulled in to the share the wall's lift keeps.
            const sight = target.clone().sub(eye);
            eye.lerp(at, 0.3);
            target.copy(eye).add(sight);
            const stood = eye.clone();
            keepCarInFrame(input, { eye, target });
            expect(eye.distanceTo(stood)).toBe(0);
            const camera = new PerspectiveCamera(lens * 2, aspect);
            camera.position.copy(eye);
            camera.lookAt(target);
            camera.updateMatrixWorld();
            expect(
                arePointsInFrame(camera, {
                    at,
                    attitude,
                    points: readCarOutline(),
                }),
            ).toBe(true);
        });
    },
);

/** The car's attitude from degrees about x, y and z, in YXZ order. */
function turnCar(pitch: number, yaw = 0, roll = 0) {
    return new Quaternion().setFromEuler(
        new Euler(
            MathUtils.degToRad(pitch),
            MathUtils.degToRad(yaw),
            MathUtils.degToRad(roll),
            "YXZ",
        ),
    );
}

/** Points on the model's front tyre's own circle, every 5° round both
 *  faces, at `steer`: the tyre the outline's polygon is drawn round. */
function readTyreCircle(body: CarBody, hub: readonly number[], steer: number) {
    const { seat, frontTyre } = readCarBodyShape(body);
    const { radius, halfWidth } = frontTyre;
    const points: Vector3[] = [];
    for (const face of [-halfWidth, halfWidth])
        for (let degrees = 0; degrees < 360; degrees += 5) {
            const angle = MathUtils.degToRad(degrees);
            const point = new Vector3(
                face,
                radius * Math.cos(angle),
                radius * Math.sin(angle),
            ).applyAxisAngle(new Vector3(0, 1, 0), steer);
            points.push(
                point
                    .add(new Vector3(hub[0] ?? 0, hub[1] ?? 0, hub[2] ?? 0))
                    .add(new Vector3(...seat)),
            );
        }
    return points;
}

const towardMinusZ = new Vector3(0, 0, -1);

describe("the sprung car's frame", () => {
    //  The sprung car's eye pivots on its body's eased place, while its
    //  body is drawn at its centre of mass: the frame reads the outline
    //  where it is drawn.
    for (const body of Object.values(CarBody))
        it(`keeps the ${body} in the frame, drawn at the centre of mass, while the pivot eases above it after a landing`, () => {
            const centre = new Vector3(0, 3, 0);
            const [x, y, z] = readCarSeat(body);
            const [todayX, todayY, todayZ] = readCarBodyShape(body).seat;
            const outlineAt = centre
                .clone()
                .add(new Vector3(x - todayX, y - todayY, z - todayZ));
            //  The follow point, the body over the centre, still easing
            //  down 0.3 m after the springs took the landing.
            const at = centre
                .clone()
                .add(new Vector3(0, sprungBodyLift + 0.3, 0));
            const { camera } = place(
                makeInput({
                    at,
                    outlineAt,
                    body,
                    ball: new Vector3(0, 0.5, 3),
                    halfHeightDegrees: readHalfHeight(60),
                }),
            );
            expect(
                arePointsInFrame(camera, {
                    at: outlineAt,
                    attitude: new Quaternion(),
                    points: readCarOutline(body),
                }),
            ).toBe(true);
        });
});

describe("the sprung car's short boom", () => {
    //  A short boom frames the drawn car from a pivot still easing down
    //  on it: the shortest boom grows by the gap.
    for (const body of Object.values(CarBody))
        it(`frames the ${body} nose down and rolled on a 1.5 m boom, the pivot 0.9 m over it`, () => {
            const centre = new Vector3(0, 3, 0);
            const attitude = new Quaternion().setFromEuler(
                new Euler(-Math.PI / 2, 0, Math.PI / 2, "YXZ"),
            );
            const [x, y, z] = readCarSeat(body);
            const [todayX, todayY, todayZ] = readCarBodyShape(body).seat;
            const outlineAt = new Vector3(x - todayX, y - todayY, z - todayZ)
                .applyQuaternion(attitude)
                .add(centre);
            const at = new Vector3(0, sprungBodyLift, 0)
                .applyQuaternion(attitude)
                .add(centre)
                .add(new Vector3(0, 0.9, 0));
            const input = makeInput({
                at,
                outlineAt,
                attitude,
                body,
                distance: 1.5,
                height: 0.4,
                ball: new Vector3(0, 12, 3),
                halfHeightDegrees: readHalfHeight(60),
            });
            expect(
                arePointsInFrame(place(input).camera, {
                    at: outlineAt,
                    attitude,
                    points: readCarOutline(body),
                }),
            ).toBe(true);
        });
});

describe("the frame keeper's search", () => {
    it("frames the hatch at its drawn pitch, not the physics box's heading, under a high ball", () => {
        const at = new Vector3(0, 6, 0);
        const attitude = turnCar(90);
        const { camera } = place(
            makeInput({
                at,
                attitude,
                aim: towardMinusZ,
                ball: new Vector3(0, 15, -2),
            }),
        );
        expect(isCarInFrame(camera, at, 0.019, attitude)).toBe(true);
    });

    it("backs the eye where a high boom stands it over a flying car, a ball just below", () => {
        const at = new Vector3(0, 6, 0);
        const { camera } = place(
            makeInput({
                at,
                aim: towardMinusZ,
                ball: new Vector3(0, 0.9, -1),
                distance: 1.5,
                height: 2.5,
            }),
        );
        expect(isCarInFrame(camera, at)).toBe(true);
    });

    it("backs the eye where no look frames the car at the highest look on the narrowest lens", () => {
        const at = new Vector3(0, 6, 0);
        const input = makeInput({
            at,
            aim: towardMinusZ,
            ball: new Vector3(0, 18, -1),
            distance: 1.5,
            height: 0.4,
            halfHeightDegrees: readHalfHeight(60),
        });
        expect(arePointsInFrame(place(input).camera, levelCar(at))).toBe(true);
    });

    it("moves the eye smoothly as a turning car starts to need it backed", () => {
        const at = new Vector3(0, 8, 0);
        let last: Vector3 | undefined;
        for (let yaw = 70; yaw <= 100; yaw += 0.25) {
            const attitude = turnCar(0, yaw);
            const { camera, eye } = place(
                makeInput({
                    at,
                    attitude,
                    aim: towardMinusZ,
                    ball: new Vector3(0, 0.9, -2),
                }),
            );
            expect(isCarInFrame(camera, at, 0.019, attitude)).toBe(true);
            if (last) expect(eye.distanceTo(last), `${yaw}`).toBeLessThan(0.05);
            last = eye.clone();
        }
    });

    it.each([
        ["shortest and lowest", 1.5, 0.4],
        ["shortest and highest", 1.5, 2.5],
        ["longest and lowest", 5, 0.4],
    ])("frames the car from the %s boom", (_name, distance, height) => {
        for (const [carHeight, ball] of [
            [8, new Vector3(0, 0.5, 4)],
            [6, new Vector3(0, 20, 2)],
            [carRideHeight, new Vector3(0, 15, 1)],
        ] as const) {
            const at = new Vector3(0, carHeight, 0);
            for (const attitude of attitudes)
                for (const blend of [0, 1]) {
                    const input = makeInput({
                        at,
                        attitude,
                        ball,
                        blend,
                        distance,
                        height,
                    });
                    expect(
                        arePointsInFrame(place(input).camera, {
                            at,
                            attitude,
                            points: readCarOutline(),
                        }),
                        `${attitude.toArray().join()} blend ${blend}`,
                    ).toBe(true);
                }
        }
    });
});

describe("the drawn car's points apart from its outline", () => {
    it("keeps a pitched and turned car's rear tyre in the frame from a short, low boom", () => {
        const at = new Vector3(0, 0.75, 0);
        const attitude = turnCar(20, 45);
        const input = makeInput({
            at,
            attitude,
            aim: towardMinusZ,
            ball: new Vector3(0, 18, -0.31),
            distance: 1.5,
            height: 0.4,
        });
        expect(
            arePointsInFrame(place(input).camera, {
                at,
                attitude,
                points: [new Vector3(-0.397, -0.312, 0.545)],
            }),
        ).toBe(true);
    });

    it.each(Object.values(CarBody))(
        "keeps the %s's front tyres in the frame at every steer",
        (body) => {
            const at = new Vector3(0, 6, 0);
            const points = [-1, -0.4, 0.7, 1].flatMap((share) =>
                readCarBodyShape(body).frontHubs.flatMap((hub) =>
                    readTyreCircle(body, hub, share * wheelSteerRadians),
                ),
            );
            for (const attitude of attitudes)
                for (const ball of [
                    new Vector3(0, 20, 2),
                    new Vector3(0, 0.5, 4),
                ]) {
                    const input = makeInput({
                        at,
                        attitude,
                        ball,
                        distance: 1.5,
                        height: 0.4,
                        body,
                    });
                    expect(
                        arePointsInFrame(
                            place(input).camera,
                            { at, attitude, points },
                            0.015,
                        ),
                        attitude.toArray().join(),
                    ).toBe(true);
                }
        },
    );
});

describe("the ball camera's tilt past the car", () => {
    it("leaves the chase's frame whole on the narrowest lens", () => {
        const at = new Vector3(0, carRideHeight, 0);
        for (const ball of [new Vector3(0, 15, 1), new Vector3(0, 3, 10)]) {
            const { camera, pitchDegrees } = place(
                makeInput({
                    at,
                    ball,
                    blend: 0,
                    tiltPastCarDegrees: 20,
                    halfHeightDegrees: readHalfHeight(60),
                }),
            );
            expect(isCarInFrame(camera, at)).toBe(true);
            expect(pitchDegrees).toBeLessThanOrEqual(
                defaultCameraNumbers.angleDegrees + 1e-6,
            );
        }
    });

    it("grows with the ball camera's share, without a jump either way", () => {
        const at = new Vector3(0, carRideHeight, 0);
        const ball = new Vector3(0, 15, 1);
        let last = -Infinity;
        for (let blend = 0; blend <= 1 + 1e-9; blend += 0.05) {
            const { pitchDegrees } = place(
                makeInput({ at, ball, blend, tiltPastCarDegrees: 20 }),
            );
            expect(pitchDegrees).toBeGreaterThanOrEqual(last - 1e-6);
            if (last > -Infinity) expect(pitchDegrees - last).toBeLessThan(5);
            last = pitchDegrees;
        }
    });
});

describe("the frame keeper from frame to frame", () => {
    it.each([
        ["rising", 7.95, 0.025],
        ["falling", 8.65, -0.025],
    ])(
        "leaves the eye where the rig stands it and turns the look a little each frame, a ball %s at 1.5 m a second over a pitched car near the lowest look",
        (_name, start, step) => {
            const at = new Vector3(0, 6, 0);
            const attitude = turnCar(20, 45);
            const ball = new Vector3(0, start, -0.31);
            const input = makeInput({
                at,
                attitude,
                aim: towardMinusZ,
                ball,
                distance: 1.5,
                height: 2.5,
                angleDegrees: -15,
                highestDegrees: 85,
                halfHeightDegrees: readHalfHeight(60),
            });
            const rig = new Vector3();
            let lastLook: number | undefined;
            for (let frame = 0; frame < 28; frame++) {
                ball.y = start + frame * step;
                placeCarEye(input, { eye: rig, target: new Vector3() });
                const placed = place(input);
                const { eye, pitchDegrees } = placed;
                expect(eye.distanceTo(rig)).toBe(0);
                expect(
                    arePointsInFrame(placed.camera, {
                        at,
                        attitude,
                        points: readCarOutline(),
                    }),
                ).toBe(true);
                if (lastLook !== undefined)
                    expect(Math.abs(pitchDegrees - lastLook)).toBeLessThan(5);
                lastLook = pitchDegrees;
            }
        },
    );
});

describe("the frame keeper's edges", () => {
    it("lets the tilt past the car move the bottom edge alone, on a narrow screen with the car turned across", () => {
        const at = new Vector3(0, carRideHeight, 0);
        const attitude = turnCar(0, 90);
        for (const tiltPastCarDegrees of [0, 45]) {
            const { camera } = place(
                makeInput({
                    at,
                    attitude,
                    aim: towardMinusZ,
                    //  High enough that the tilt turns the look.
                    ball: new Vector3(0, 3, -2),
                    distance: 1.5,
                    height: 0.4,
                    halfHeightDegrees: readHalfHeight(60),
                    aspect: narrow,
                    tiltPastCarDegrees,
                }),
            );
            const widest = Math.max(
                ...readCarOutline().map((corner) =>
                    Math.abs(
                        corner
                            .clone()
                            .applyQuaternion(attitude)
                            .add(at)
                            .project(camera).x,
                    ),
                ),
            );
            expect(widest, `tilt ${tiltPastCarDegrees}`).toBeLessThanOrEqual(
                0.981,
            );
        }
    });

    it.for(
        [narrow, 9 / 19.5].flatMap((screen) =>
            [60, 75, carLens.degrees].flatMap((across) =>
                [0, 45, 90].flatMap((yaw) =>
                    [8, 16].map((height) => ({ screen, across, yaw, height })),
                ),
            ),
        ),
    )(
        "keeps the car inside the sides under a ball $height m up in an upright window $screen wide, $across° across its short side, the car turned $yaw°",
        ({ screen, across, yaw, height }) => {
            const at = new Vector3(0, carRideHeight, 0);
            const { camera } = place(
                makeInput({
                    at,
                    attitude: turnCar(0, yaw),
                    aim: towardMinusZ,
                    ball: new Vector3(0, height, -2),
                    distance: 1.5,
                    height: 1,
                    halfHeightDegrees: readHalfHeight(across, screen),
                    aspect: screen,
                }),
            );
            expect(isCarInFrame(camera, at, 0.019, turnCar(0, yaw))).toBe(true);
        },
    );

    it("aims at a finite point where no look can frame the car across, an eye right beside it", () => {
        const at = new Vector3(0, 6, 0);
        const eye = new Vector3(0.6, 6.2, 0);
        const target = new Vector3(0.6, 6.2, -20);
        keepCarInFrame(makeInput({ at }), { eye, target });
        expect(target.toArray().every(Number.isFinite)).toBe(true);
    });
});

/** A car on the side wall at +x, `height` metres up, its nose straight up
 *  and its roof toward the court, and the steady heading into the wall. */
function readOnWall(height: number) {
    const at = new Vector3(20, height, 0);
    const attitude = new Quaternion().setFromEuler(
        new Euler(MathUtils.degToRad(90), MathUtils.degToRad(-90), 0, "YXZ"),
    );
    return { at, attitude, aim: new Vector3(1, 0, 0) };
}

/** The car's centre's place down the frame, 0 at the top and 1 at the
 *  bottom. */
function readPlaceDown(camera: PerspectiveCamera, at: Vector3) {
    return (1 - at.clone().project(camera).y) / 2;
}

const wallPitch = MathUtils.degToRad(60);

describe("the chase pitched up a wall", () => {
    it("holds the car near Rocket League's place on a climb at the defaults", () => {
        const wall = readOnWall(6);
        const { camera } = place(
            makeInput({ ...wall, blend: 0, chasePitch: wallPitch }),
        );
        //  Rocket League's car rides 0.65 to 0.67 down its frame on a
        //  climb, against 0.77 on the floor.
        expect(Math.abs(readPlaceDown(camera, wall.at) - 0.66)).toBeLessThan(
            0.05,
        );
        const floor = place(makeInput({ blend: 0 }));
        expect(
            readPlaceDown(floor.camera, new Vector3(0, carRideHeight, 0)),
        ).toBeCloseTo(0.79, 1);
    });

    //  At the settings' ends the climb keeps the car in the frame and no
    //  lower than the floor does: 0.08 to 0.13 of the frame higher, but
    //  for the short high boom, which keeps about the floor's place.
    it.each([
        [1.5, 0.4],
        [1.5, 2.5],
        [5, 0.4],
        [5, 2.5],
    ])(
        "keeps the car framed and no lower than the floor at distance %f, height %f",
        (distance, height) => {
            const wall = readOnWall(8);
            const climb = place(
                makeInput({
                    ...wall,
                    blend: 0,
                    chasePitch: wallPitch,
                    distance,
                    height,
                }),
            );
            const floor = place(makeInput({ blend: 0, distance, height }));
            const floorPlace = readPlaceDown(
                floor.camera,
                new Vector3(0, carRideHeight, 0),
            );
            const climbPlace = readPlaceDown(climb.camera, wall.at);
            //  The short high boom already stands nearly over the car, so
            //  its climb keeps about the floor's place.
            expect(climbPlace).toBeLessThan(floorPlace + 0.01);
            expect(
                isCarInFrame(climb.camera, wall.at, 0.019, wall.attitude),
            ).toBe(true);
        },
    );

    it("leaves the settled ball camera as it was", () => {
        const wall = readOnWall(6);
        const without = place(makeInput({ ...wall }));
        const pitched = place(makeInput({ ...wall, chasePitch: wallPitch }));
        expect(pitched.eye.distanceTo(without.eye)).toBeLessThan(1e-12);
        expect(pitched.target.distanceTo(without.target)).toBeLessThan(1e-12);
    });

    //  Low on a wall the pitched eye would stand under the sand. The boom
    //  stops 0.35 m over it, and the line of sight keeps its share.
    for (const blend of [0, 0.5, 1])
        it.each([0.5, 1, 2, 3, 4])(
            `keeps the eye over the sand ${blend} into the ball camera, the car %f m up`,
            (height) => {
                const wall = readOnWall(height);
                const eye = new Vector3();
                const target = new Vector3();
                const input = makeInput({
                    ...wall,
                    blend,
                    chasePitch: wallPitch,
                });
                placeCarEye(input, { eye, target });
                expect(eye.y).toBeGreaterThanOrEqual(0.35 - 1e-9);
                if (blend !== 0) return;
                const sight = target.clone().sub(eye);
                const look = Math.atan2(sight.y, Math.hypot(sight.x, sight.z));
                expect(MathUtils.radToDeg(look)).toBeCloseTo(
                    defaultCameraNumbers.angleDegrees +
                        MathUtils.radToDeg(wallPitch * chaseLookShare),
                    9,
                );
            },
        );

    //  Climbing a centimetre at a time from the sand, the eye moves no more
    //  than the car through the stop's engaging and its release.
    it("moves the eye smoothly through the floor stop", () => {
        const eye = new Vector3();
        const target = new Vector3();
        const last = new Vector3();
        for (let centimetres = 30; centimetres <= 400; centimetres++) {
            const wall = readOnWall(centimetres / 100);
            placeCarEye(
                makeInput({ ...wall, blend: 0, chasePitch: wallPitch }),
                { eye, target },
            );
            if (centimetres > 30)
                expect(eye.distanceTo(last)).toBeLessThan(0.03);
            last.copy(eye);
        }
    });
});

/** A car driving along the wall of `readOnWall`, toward +z with
 *  `sign` 1 and toward -z with -1, its wheels on the wall. */
function readAlongWall(height: number, sign: 1 | -1) {
    const at = new Vector3(20, height, 0);
    const nose = new Vector3(0, 0, sign);
    const roof = new Vector3(-1, 0, 0);
    const right = nose.clone().cross(roof);
    const back = nose.clone().negate();
    const attitude = new Quaternion().setFromRotationMatrix(
        new Matrix4().makeBasis(right, roof, back),
    );
    return { at, attitude, aim: new Vector3(0, 0, sign) };
}

/** The car's centre's place across the frame, 0 at the left and 1 at
 *  the right. */
function readPlaceAcross(camera: PerspectiveCamera, at: Vector3) {
    return (1 + at.clone().project(camera).x) / 2;
}

/** The wall's level normal into the court, as the pitch's hold eases it. */
const wallStandOff = new Vector3(-1, 0, 0);

describe("the chase's eye off a wall", () => {
    //  Rocket League's car rides 0.7 or 0.3 across its frame along a wall,
    //  toward the wall's side, at 00:34.5 and 00:39.25.
    it("holds the car toward the wall's side along a wall both ways", () => {
        const places = ([1, -1] as const).map((sign) => {
            const wall = readAlongWall(6, sign);
            const { camera } = place(
                makeInput({
                    ...wall,
                    blend: 0,
                    chasePitch: wallPitch,
                    chaseStandOff: wallStandOff,
                }),
            );
            return readPlaceAcross(camera, wall.at);
        });
        expect(Math.abs(places[0] - 0.3)).toBeLessThan(0.05);
        expect(places[0] + places[1]).toBeCloseTo(1, 9);
    });

    //  Up a wall the normal's level part lies along the heading, so the
    //  eye stands as before. The floor and the roof have no level part,
    //  which the pitch's hold rows cover.
    it("stands the eye as before on a straight climb", () => {
        const input = makeInput({
            ...readOnWall(6),
            blend: 0,
            chasePitch: wallPitch,
        });
        const without = place(input);
        const off = place({ ...input, chaseStandOff: wallStandOff });
        expect(off.eye.distanceTo(without.eye)).toBeLessThan(1e-12);
        expect(off.target.distanceTo(without.target)).toBeLessThan(1e-12);
    });

    /** How far the eye moves off the wall, and its sight, for `over`. */
    function readMoved(over: Partial<CarEyeInput>) {
        const input = makeInput({
            at: new Vector3(20, 6, 0),
            chasePitch: wallPitch,
            ...over,
        });
        const eye = new Vector3();
        const target = new Vector3();
        placeCarEye(input, { eye, target });
        const offEye = new Vector3();
        const offTarget = new Vector3();
        placeCarEye(
            { ...input, chaseStandOff: wallStandOff },
            { eye: offEye, target: offTarget },
        );
        const moved = offEye.clone().sub(eye);
        const sightKept = offTarget
            .clone()
            .sub(offEye)
            .distanceTo(target.clone().sub(eye));
        return { moved, sightKept };
    }

    //  A diagonal drive takes the part across its heading, and the ball
    //  camera's share takes none of it, so the settled ball camera is as
    //  before.
    it.each([
        ["a diagonal drive", 0, Math.SQRT1_2, Math.SQRT1_2],
        ["halfway into the ball camera", 0.5, 0.4, 0.6],
        ["the settled ball camera", 1, 0, 0],
    ])("stands the eye off by its share on %s", (_, blend, least, most) => {
        const whole = readMoved({ blend: 0 }).moved.length();
        expect(whole).toBeGreaterThan(0.5);
        const aim =
            blend === 0
                ? new Vector3(1, 0, 1).normalize()
                : new Vector3(0, 0, 1);
        const { moved, sightKept } = readMoved({ aim, blend });
        expect(moved.length()).toBeGreaterThanOrEqual(whole * least - 1e-9);
        expect(moved.length()).toBeLessThanOrEqual(whole * most + 1e-9);
        expect(moved.dot(aim)).toBeCloseTo(0, 12);
        expect(sightKept).toBeLessThan(1e-12);
    });

    //  At the settings' ends and on narrow lenses the car stays whole in
    //  the frame, on the wall's side of the middle or in it where the
    //  outline leaves no room.
    for (const [lens, frame] of [
        [carLens.degrees, aspect],
        [60, aspect],
        [carLens.degrees, narrow],
        [60, narrow],
    ] as const)
        it.each([
            [1.5, 0.4],
            [1.5, 2.5],
            [3, 1.2],
            [5, 0.4],
            [5, 2.5],
        ])(
            `keeps the car framed along a wall at distance %f, height %f, a ${lens} degree lens at ${frame.toFixed(2)}`,
            (distance, height) => {
                for (const sign of [1, -1] as const) {
                    const wall = readAlongWall(8, sign);
                    const { camera } = place(
                        makeInput({
                            ...wall,
                            blend: 0,
                            chasePitch: wallPitch,
                            chaseStandOff: wallStandOff,
                            distance,
                            height,
                            halfHeightDegrees: readHalfHeight(lens),
                            aspect: frame,
                        }),
                    );
                    expect(
                        isCarInFrame(camera, wall.at, 0.019, wall.attitude),
                    ).toBe(true);
                    const across = readPlaceAcross(camera, wall.at);
                    //  A wide frame has room to stand off at every boom. A
                    //  short boom on an upright phone may have none, so
                    //  the car keeps the middle, never the far side.
                    expect((across - 0.5) * sign).toBeLessThan(
                        frame > 1 ? -0.01 : 1e-9,
                    );
                }
            },
        );

    //  Just past a corner the eased normal still lags the wall under the
    //  car. A jump off it, or a drive onto the floor, ends that wall, and
    //  from then the eye moves across no more a frame than the stand-off's
    //  own easing does.
    it.each([
        ["a jump", null, true],
        ["the floor", new Vector3(0, 1, 0), false],
    ])(
        "never snaps across when %s ends the corner's wall",
        (_, next, isJump) => {
            const hold = createChasePitch();
            const onWheels = {
                isGrounded: true,
                jumpPhase: JumpPhase.Ground,
                jumpSubsteps: 0,
            };
            const jumped = {
                isGrounded: false,
                jumpPhase: JumpPhase.Held,
                jumpSubsteps: 2,
            };
            const turn = MathUtils.degToRad(15);
            const aim = new Vector3(-Math.cos(turn), 0, -Math.sin(turn));
            const corner = new Vector3(-Math.SQRT1_2, 0, -Math.SQRT1_2);
            const wall = new Vector3(-1, 0, 0);
            const base = makeInput({
                at: new Vector3(20, 6, 0),
                aim,
                blend: 0,
            });
            const share = 1 - Math.exp(-3.5 / 60);
            let last: Vector3 | null = null;
            let most = 0;
            for (let tick = 0; tick < 12; tick++) {
                const support = tick === 0 ? corner : tick < 3 ? wall : next;
                const pitch = stepChasePitch(hold, {
                    support,
                    nose: new Vector3(0, 1, 0),
                    car: tick >= 3 && isJump ? jumped : onWheels,
                    isPlaced: tick === 0,
                    deltaSeconds: 1 / 60,
                });
                const input = { ...base, chasePitch: pitch };
                const plain = place(input);
                const off = place({
                    ...input,
                    chaseStandOff: new Vector3(
                        hold.standOff.x,
                        0,
                        hold.standOff.z,
                    ),
                    chaseWall: hold.wall,
                });
                const shift = off.eye.clone().sub(plain.eye);
                if (last && tick >= 3)
                    most = Math.max(most, shift.distanceTo(last));
                last = shift;
            }
            //  The easing moves the stand-off a share of its gap a frame, the
            //  whole of it at most the place's width at the car's depth.
            expect(most).toBeLessThan(share * 1.5);
        },
    );

    //  Round a corner the eased normal lags the wall under the car, so the
    //  part across the heading can point out through that wall. The eye
    //  never moves out through the wall the car is on.
    it.each([1, -1])(
        "never stands out through the wall at a corner, %i",
        (side) => {
            const lagging = new Vector3(-Math.SQRT1_2, 0, side * -Math.SQRT1_2);
            const turn = MathUtils.degToRad(15);
            const aim = new Vector3(-Math.cos(turn), 0, side * -Math.sin(turn));
            const input = makeInput({
                at: new Vector3(20, 6, 0),
                aim,
                blend: 0,
                chasePitch: wallPitch,
            });
            const eye = new Vector3();
            const target = new Vector3();
            placeCarEye(input, { eye, target });
            const offEye = new Vector3();
            placeCarEye(
                {
                    ...input,
                    chaseStandOff: lagging,
                    chaseWall: { x: -1, z: 0 },
                },
                { eye: offEye, target },
            );
            const moved = offEye.clone().sub(eye);
            expect(moved.x).toBeLessThanOrEqual(1e-12);
            expect(moved.length()).toBeGreaterThan(0.1);
        },
    );

    //  The stand-off is level and inward: low on a wall at the floor's stop
    //  and high under the roof it keeps the eye's height and the line of
    //  sight, so the floor stop and the sight's clamp read as before, and
    //  it never carries the eye out through the wall it drives on.
    it.each([0.5, 22])("keeps the height and the sight %f m up", (height) => {
        const wall = readAlongWall(height, 1);
        const input = makeInput({ ...wall, blend: 0, chasePitch: wallPitch });
        const eye = new Vector3();
        const target = new Vector3();
        placeCarEye(input, { eye, target });
        const offEye = new Vector3();
        const offTarget = new Vector3();
        placeCarEye(
            { ...input, chaseStandOff: wallStandOff },
            { eye: offEye, target: offTarget },
        );
        expect(offEye.y).toBe(eye.y);
        expect(offTarget.y).toBe(target.y);
        expect(offEye.x).toBeLessThan(eye.x);
        expect(offEye.z).toBeCloseTo(eye.z, 12);
    });
});

describe("the sight's clamp", () => {
    //  The look stick and a hit's kick on a steep chase never carry the line
    //  over straight up or down.
    it.each([
        [52, 60, 33],
        [52, -60, -60],
        [52, -200, -137],
        [-30, -60, -55],
        [0, 30, 30],
    ])(
        "turns a line %i degrees up by %i as %i",
        (elevation, wanted, turned) => {
            const radians = clampSightTurn(
                MathUtils.degToRad(elevation),
                MathUtils.degToRad(wanted),
            );
            expect(MathUtils.radToDeg(radians)).toBeCloseTo(turned, 9);
        },
    );
});

//  The look's pitch tips the view as Rocket League's stick does: it
//  orbits the boom about the car, the eye down toward the ground to look
//  up and over the car to look down, so the car keeps its place.
describe("the look's pitch", () => {
    const floorAt = new Vector3(0, carRideHeight, 0);
    const down = readStickLook(0, -1).pitch;
    const up = readStickLook(0, 1).pitch;

    it.each(Object.values(CarBody))(
        "shows the %s at full upward travel from the sand",
        (body) => {
            const attitude = new Quaternion();
            const centre = new Vector3(0, sprungSpawnHeight, 0);
            const outlineAt = readOutlineAt(
                body,
                centre,
                attitude,
                new Vector3(),
            );
            const input = makeInput({
                blend: 0,
                body,
                outlineAt,
                aim: towardMinusZ,
            });
            const rest = place(input);
            const { eye, camera, pitchDegrees } = place({
                ...input,
                lookPitch: up,
            });
            expect(pitchDegrees - rest.pitchDegrees).toBeCloseTo(30, 0);
            expect(eye.y).toBeGreaterThanOrEqual(0.21 - 1e-9);
            const rows = readCarOutline(body).map(
                (point) => point.clone().add(outlineAt).project(camera).y,
            );
            const top = Math.max(...rows);
            const bottom = Math.min(...rows);
            // Full up can crop a third of the rear tires. Keep four fifths of
            // the silhouette and the center of mass on screen.
            expect(top + 1).toBeGreaterThan(0.8 * (top - bottom));
            expect(centre.project(camera).y).toBeGreaterThan(-1);
        },
    );

    /** Degrees the eye stands above the car, from the car's middle. */
    function readEyeElevation(eye: Vector3, at: Vector3) {
        return MathUtils.radToDeg(
            Math.atan2(eye.y - at.y, Math.hypot(eye.x - at.x, eye.z - at.z)),
        );
    }

    for (const blend of [0, 1])
        describe(`${blend === 0 ? "with the chase" : "with the ball camera"}`, () => {
            const ball = new Vector3(0, carRideHeight, 30);
            const rest = place(makeInput({ blend, ball }));

            it("turns the boom over the car to look down, the car kept in its place", () => {
                const looked = place(
                    makeInput({ blend, ball, lookPitch: down }),
                );
                expect(looked.eye.distanceTo(floorAt)).toBeCloseTo(
                    rest.eye.distanceTo(floorAt),
                    6,
                );
                expect(
                    readEyeElevation(looked.eye, floorAt) -
                        readEyeElevation(rest.eye, floorAt),
                ).toBeCloseTo(50, 3);
                //  Seen from above the car stands taller on the frame, so
                //  the frame keeper tips the look a little further down
                //  and the car rides a little higher, as Rocket League's
                //  does on its look down.
                const turned = looked.pitchDegrees - rest.pitchDegrees;
                expect(turned).toBeLessThanOrEqual(-50 + 1e-6);
                expect(turned).toBeGreaterThan(-53);
                expect(isCarInFrame(looked.camera, floorAt)).toBe(true);
                expect(readPlaceDown(looked.camera, floorAt)).toBeLessThan(
                    readPlaceDown(rest.camera, floorAt) + 1e-6,
                );
            });

            it("turns the boom down to the sand to look up, the line of sight on alone", () => {
                const looked = place(makeInput({ blend, ball, lookPitch: up }));
                expect(looked.eye.y).toBeGreaterThanOrEqual(0.21 - 1e-9);
                expect(looked.eye.y).toBeLessThan(rest.eye.y);
                //  The frame can trim the tires at the bottom of the view.
                expect(
                    Math.abs(looked.pitchDegrees - rest.pitchDegrees - 30),
                ).toBeLessThan(1);
                expect(readPlaceDown(looked.camera, floorAt)).toBeLessThan(1);
            });
        });

    it("holds the line of sight short of straight up on a wall", () => {
        const wall = readOnWall(6);
        const { pitchDegrees } = place(
            makeInput({
                ...wall,
                blend: 0,
                chasePitch: MathUtils.degToRad(80),
                lookPitch: up,
            }),
        );
        expect(pitchDegrees).toBeLessThanOrEqual(85 + 1e-6);
        expect(pitchDegrees).toBeGreaterThan(80);
    });

    it("changes nothing at rest", () => {
        const wall = readOnWall(6);
        for (const input of [
            makeInput({ blend: 0 }),
            makeInput({ ...wall, blend: 0, chasePitch: wallPitch }),
        ]) {
            const without = place(input);
            const still = place({ ...input, lookPitch: 0 });
            expect(still.eye.distanceTo(without.eye)).toBeLessThan(1e-12);
            expect(still.target.distanceTo(without.target)).toBeLessThan(1e-12);
        }
    });
});

//  The look's pitch and yaw beside the ball camera and the boom's ends.
describe("the look against the boom's ends", () => {
    const floorAt = new Vector3(0, carRideHeight, 0);

    /** The level way the line of sight looks along `aim`, positive ahead. */
    function readAhead(eye: Vector3, target: Vector3, aim: Vector3) {
        const sight = target.clone().sub(eye);
        return sight.x * aim.x + sight.z * aim.z;
    }

    //  A short, tall boom stands the eye high over the car: a look down
    //  must not carry it over the top, nor the framed sight past straight
    //  down, with or without a kick.
    for (const blend of [0, 1])
        it.each([
            [1.5, 2.5],
            [1.5, 0.4],
            [5, 2.5],
        ])(
            `keeps its heading through a look down and back, ${blend} into the ball camera, at distance %f, height %f`,
            (distance, height) => {
                const aim = new Vector3(0, 0, 1);
                for (const way of [1, -1])
                    for (let step = 0; step <= 16; step++) {
                        const degrees =
                            way === 1 ? -50 + 5 * step : 30 - 5 * step;
                        for (const kick of [0, 0.4]) {
                            const input = makeInput({
                                blend,
                                ball: new Vector3(0, carRideHeight, 2),
                                distance,
                                height,
                                lookPitch: MathUtils.degToRad(degrees),
                            });
                            const eye = new Vector3();
                            const target = new Vector3();
                            const pastEdge = placeCarEye(input, {
                                eye,
                                target,
                            });
                            keepCarInFrame(
                                input,
                                { eye, target },
                                { pastEdge },
                            );
                            turnSight(eye, target, MathUtils.degToRad(kick));
                            const sight = target.clone().sub(eye);
                            const elevation = Math.atan2(
                                sight.y,
                                Math.hypot(sight.x, sight.z),
                            );
                            expect(Math.abs(elevation)).toBeLessThanOrEqual(
                                sightMost + 1e-9,
                            );
                            expect(readAhead(eye, target, aim)).toBeGreaterThan(
                                0,
                            );
                            //  The eye stays behind the car, never over the top.
                            expect((floorAt.z - eye.z) * aim.z).toBeGreaterThan(
                                0,
                            );
                        }
                    }
            },
        );

    //  Where walls are met, a lift still easing back over the car meets a
    //  sudden look down: the eye stays behind the car all the same.
    it.each([-30, -48.6, -60])(
        "keeps the eye behind the car with a lift of %f degrees and a full look down",
        (liftDegrees) => {
            const aim = new Vector3(0, 0, 1);
            for (const blend of [0, 1]) {
                const input = makeInput({
                    blend,
                    lift: MathUtils.degToRad(liftDegrees),
                    lookPitch: MathUtils.degToRad(-50),
                });
                const eye = new Vector3();
                const target = new Vector3();
                const pastEdge = placeCarEye(input, { eye, target });
                keepCarInFrame(input, { eye, target }, { pastEdge });
                turnSight(eye, target, 0);
                expect((floorAt.z - eye.z) * aim.z).toBeGreaterThan(0);
                expect(readAhead(eye, target, aim)).toBeGreaterThan(0);
            }
        },
    );

    //  The ball camera solves its pitch on the heading before the look's
    //  yaw, so a look aside moves the eye round the car, not up, and a
    //  look up on top of it still tips the view.
    it("solves the ball camera's pitch before the look's yaw", () => {
        const ball = new Vector3(0, 3, 5);
        const heading = new Vector3(0, 0, 1);
        const aside = heading
            .clone()
            .applyAxisAngle(new Vector3(0, 1, 0), MathUtils.degToRad(-125));
        const ahead = new Vector3();
        const aheadTarget = new Vector3();
        placeCarEye(makeInput({ ball }), { eye: ahead, target: aheadTarget });
        const turned = new Vector3();
        const turnedTarget = new Vector3();
        placeCarEye(makeInput({ ball, aim: aside, ballAim: heading }), {
            eye: turned,
            target: turnedTarget,
        });
        expect(turned.y).toBeCloseTo(ahead.y, 9);
        expect(turned.distanceTo(floorAt)).toBeCloseTo(
            ahead.distanceTo(floorAt),
            9,
        );
        //  The pose tips the whole 30 degrees, and the frame keeper, which
        //  holds the car in view under the raised look, leaves most of it.
        const upInput = makeInput({
            ball,
            aim: aside,
            ballAim: heading,
            lookPitch: MathUtils.degToRad(30),
        });
        const levelInput = makeInput({ ball, aim: aside, ballAim: heading });
        const readPosePitch = (input: CarEyeInput) => {
            const eye = new Vector3();
            const target = new Vector3();
            placeCarEye(input, { eye, target });
            return MathUtils.radToDeg(
                Math.atan2(
                    target.y - eye.y,
                    Math.hypot(target.x - eye.x, target.z - eye.z),
                ),
            );
        };
        expect(readPosePitch(upInput) - readPosePitch(levelInput)).toBeCloseTo(
            30,
            6,
        );
        expect(
            place(upInput).pitchDegrees - place(levelInput).pitchDegrees,
        ).toBeGreaterThan(12);
    });
});
