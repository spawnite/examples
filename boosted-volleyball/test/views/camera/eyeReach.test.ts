// @vitest-environment node
import {
    Euler,
    MathUtils,
    PerspectiveCamera,
    Quaternion,
    Vector3,
} from "three";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test runs a room, as the room's testing entry serves it
import { type TestRoom } from "@spawnite/room/testing";
import { afterEach, expect, it } from "vitest";
import { readArena } from "../../../src/arena/arena";
import { carRideHeight } from "../../../src/car/rideHeight";
import { game } from "../../../src/game";
import { Court } from "../../../src/scenes/Court";
import { tuningDefaults } from "../../../src/tuning/defaults";
import {
    ballCamBallPlace,
    clearArm,
    createCarEyeHold,
    keepCarInFrame,
    measureEyeReach,
    placeCarEye,
    settleCarEye,
} from "../../../src/views/camera/carEye";
import {
    carLens,
    defaultCameraNumbers,
} from "../../../src/settings/cameraSettings";
import { readCarOutline } from "../../../src/views/car/drawnCar";
import { startPracticeRoom } from "../../practice/practiceRoom";
import { arePointsInFrame } from "../carFrame";

//  The car's lens on a 16:9 screen: half its height, degrees.
const halfHeightDegrees = MathUtils.radToDeg(
    Math.atan(Math.tan(MathUtils.degToRad(carLens.degrees / 2)) / (16 / 9)),
);

/** Whether the frame keeps the whole drawn car at `at`, turned by
 *  `attitude`, seen by a camera with the car's lens where the frame keeper
 *  left the eye. */
function isCarFramed(
    { eye, target }: { eye: Vector3; target: Vector3 },
    at: Vector3,
    attitude = new Quaternion(),
    lens = halfHeightDegrees,
) {
    const camera = new PerspectiveCamera(lens * 2, 16 / 9);
    camera.position.copy(eye);
    camera.lookAt(target);
    camera.updateMatrixWorld();
    return arePointsInFrame(camera, {
        at,
        attitude,
        points: readCarOutline(),
    });
}

let room: TestRoom | undefined;
afterEach(() => room?.close());

async function standCourt() {
    room = await startPracticeRoom({ game, scene: Court, seed: 1 });
    await room.play(0.5);
    const arena = readArena(room.world);
    if (!arena) throw new Error("The court has no arena.");
    return { world: room.world, arena };
}

it("pulls the eye in short of an end wall the car backs into", async () => {
    const { world, arena } = await standCourt();
    const wall = arena.length / 2;
    const at = new Vector3(wall - 0.7, carRideHeight, 0);
    const eye = new Vector3(wall + 1.9, carRideHeight + 1, 0);
    const reach = measureEyeReach(world, { from: at, to: eye });
    const stands = at.clone().lerp(eye, reach / at.distanceTo(eye));
    expect(stands.x).toBeLessThanOrEqual(wall - 0.19);
    expect(stands.x).toBeGreaterThan(at.x);
});

it("leaves the eye where it stands across the see-through net", async () => {
    const { world } = await standCourt();
    const at = new Vector3(1.2, carRideHeight, 0);
    const eye = new Vector3(-1.5, carRideHeight + 1, 0);
    expect(measureEyeReach(world, { from: at, to: eye })).toBeCloseTo(
        at.distanceTo(eye),
    );
});

it("leaves the eye where it stands in the open court", async () => {
    const { world } = await standCourt();
    const at = new Vector3(5, carRideHeight, 2);
    const eye = new Vector3(5, carRideHeight + 1, -0.7);
    expect(measureEyeReach(world, { from: at, to: eye })).toBeCloseTo(
        at.distanceTo(eye),
    );
});

it("lifts the eye over a car backed against the end wall, keeping it out of the car and the car in the frame", async () => {
    const { world, arena } = await standCourt();
    const wall = arena.length / 2;
    //  The car's rear 0.075 m off the wall, its nose into the court, and
    //  a high ball just ahead: the boom is near level behind the car.
    const at = new Vector3(wall - 0.7, carRideHeight, 0);
    const input = {
        at,
        aim: new Vector3(-1, 0, 0),
        ball: new Vector3(wall - 1.7, 15, 0),
        blend: 1,
        distance: defaultCameraNumbers.distance,
        height: defaultCameraNumbers.height,
        angleDegrees: defaultCameraNumbers.angleDegrees,
        highestDegrees: 50,
        ballPlace: ballCamBallPlace,
        ballRadius: tuningDefaults.ballRadius,
        tiltPastCarDegrees: 0,
        halfHeightDegrees,
        aspect: 16 / 9,
    };
    const place = { eye: new Vector3(), target: new Vector3() };
    const hold = createCarEyeHold();
    for (let frame = 0; frame < 30; frame++)
        settleCarEye(world, {
            input,
            place,
            hold,
            meetsWalls: true,
            deltaSeconds: 1 / 60,
        });
    expect(place.eye.distanceTo(at)).toBeGreaterThanOrEqual(clearArm - 1e-6);
    //  Far enough back to frame the car and the court past it, not its
    //  roof alone.
    expect(place.eye.distanceTo(at)).toBeGreaterThanOrEqual(
        0.7 *
            Math.hypot(
                defaultCameraNumbers.distance,
                defaultCameraNumbers.height,
            ) -
            1e-6,
    );
    expect(place.eye.x).toBeLessThanOrEqual(wall - 0.19);
    expect(isCarFramed(place, at)).toBe(true);

    // Keep the high ball just ahead while driving clear of the wall.
    // Once the lift eases out, the boom should be back at its own length.
    for (let frame = 0; frame < 300; frame++) {
        at.x = wall - 0.7 - Math.min(frame * 0.1, 12);
        input.ball.x = at.x - 1;
        settleCarEye(world, {
            input,
            place,
            hold,
            meetsWalls: true,
            deltaSeconds: 1 / 60,
        });
        expect(place.eye.distanceTo(at)).toBeGreaterThanOrEqual(
            clearArm - 1e-6,
        );
        expect(place.eye.x).toBeLessThanOrEqual(wall - 0.19);
    }
    const free = { eye: new Vector3(), target: new Vector3() };
    placeCarEye(input, free);
    expect(free.eye.distanceTo(at)).toBeCloseTo(
        Math.hypot(input.distance, input.height),
        6,
    );
    expect(place.eye.distanceTo(free.eye)).toBeLessThan(0.001);
});

it("leaves the boom whole and unlifted in the open court", async () => {
    const { world } = await standCourt();
    const at = new Vector3(5, carRideHeight, 2);
    const input = {
        at,
        aim: new Vector3(0, 0, 1),
        ball: new Vector3(5, 3, 10),
        blend: 1,
        distance: defaultCameraNumbers.distance,
        height: defaultCameraNumbers.height,
        angleDegrees: defaultCameraNumbers.angleDegrees,
        highestDegrees: 50,
        ballPlace: ballCamBallPlace,
        ballRadius: tuningDefaults.ballRadius,
        tiltPastCarDegrees: 0,
        halfHeightDegrees,
        aspect: 16 / 9,
    };
    const place = { eye: new Vector3(), target: new Vector3() };
    const hold = createCarEyeHold();
    settleCarEye(world, {
        input,
        place,
        hold,
        meetsWalls: true,
        deltaSeconds: 1 / 60,
    });
    expect(hold.lift).toBe(0);
    expect(place.eye.distanceTo(at)).toBeCloseTo(
        Math.hypot(defaultCameraNumbers.distance, defaultCameraNumbers.height),
    );
});

/** The ball camera's input with the defaults, for a car at `at`. */
function makeInput(at: Vector3, aim: Vector3, ball: Vector3) {
    return {
        at,
        aim,
        ball,
        blend: 1,
        distance: defaultCameraNumbers.distance,
        height: defaultCameraNumbers.height,
        angleDegrees: defaultCameraNumbers.angleDegrees,
        highestDegrees: 50,
        ballPlace: ballCamBallPlace,
        ballRadius: tuningDefaults.ballRadius,
        tiltPastCarDegrees: 0,
        halfHeightDegrees,
        aspect: 16 / 9,
    };
}

it("keeps the eye out of a car pressed against the roof, ball cam and chase alike", async () => {
    const { world, arena } = await standCourt();
    const at = new Vector3(5, arena.roofHeight - 0.3, 2);
    for (const blend of [1, 0]) {
        const input = {
            ...makeInput(at, new Vector3(0, 0, 1), new Vector3(5, 15, 6)),
            blend,
        };
        const place = { eye: new Vector3(), target: new Vector3() };
        const hold = createCarEyeHold();
        for (let frame = 0; frame < 30; frame++)
            settleCarEye(world, {
                input,
                place,
                hold,
                meetsWalls: true,
                deltaSeconds: 1 / 60,
            });
        expect(place.eye.distanceTo(at)).toBeGreaterThanOrEqual(
            clearArm - 1e-6,
        );
        expect(place.eye.y).toBeLessThan(arena.roofHeight - 0.19);
    }
});

it("keeps the whole car in the frame against the roof and at the end wall, with walls met or passed, at every attitude a flight reaches", async () => {
    const { world, arena } = await standCourt();
    const wall = arena.length / 2;
    //  Under the roof, and in the air at the end wall, where a wall leaves
    //  the eye no room behind the car.
    const spots = [
        new Vector3(5, arena.roofHeight - 0.5, 2),
        new Vector3(wall - 0.8, 3, 0),
    ];
    const missed: string[] = [];
    for (const at of spots)
        for (const pitch of [-90, -45, 0, 45, 90])
            for (const roll of [0, 90]) {
                const attitude = new Quaternion().setFromEuler(
                    new Euler(
                        MathUtils.degToRad(pitch),
                        Math.PI / 2,
                        MathUtils.degToRad(roll),
                        "YXZ",
                    ),
                );
                const input = {
                    ...makeInput(
                        at,
                        new Vector3(-1, 0, 0),
                        new Vector3(at.x - 4, 15, at.z),
                    ),
                    attitude,
                };
                for (const meetsWalls of [false, true]) {
                    const place = { eye: new Vector3(), target: new Vector3() };
                    const hold = createCarEyeHold();
                    for (let frame = 0; frame < 30; frame++)
                        settleCarEye(world, {
                            input,
                            place,
                            hold,
                            meetsWalls,
                            deltaSeconds: 1 / 60,
                        });
                    if (!isCarFramed(place, at, attitude))
                        missed.push(
                            `${at.toArray().join()} pitch ${pitch} roll ${roll} walls ${meetsWalls}`,
                        );
                }
            }
    expect(missed).toEqual([]);
});

it("holds the eye still at a wall at 120 frames a second", async () => {
    const { world, arena } = await standCourt();
    const wall = arena.length / 2;
    const at = new Vector3(wall - 0.7, carRideHeight, 0);
    const input = makeInput(
        at,
        new Vector3(-1, 0, 0),
        new Vector3(wall - 1.7, 15, 0),
    );
    const place = { eye: new Vector3(), target: new Vector3() };
    const hold = createCarEyeHold();
    const last = new Vector3();
    let most = 0;
    //  Three seconds: the boom eases out over the first, and the last
    //  second must hold still.
    for (let frame = 0; frame < 360; frame++) {
        settleCarEye(world, {
            input,
            place,
            hold,
            meetsWalls: true,
            deltaSeconds: 1 / 120,
        });
        if (frame > 240) most = Math.max(most, place.eye.distanceTo(last));
        last.copy(place.eye);
    }
    expect(most).toBeLessThan(1e-6);
});

it("keeps the eye on its side of a car at the wall while a rising ball crosses the point where both sides clear", async () => {
    const { world, arena } = await standCourt();
    const wall = arena.length / 2;
    const at = new Vector3(wall - 0.7, 6, 0);
    const ball = new Vector3(wall - 4, 7.6, 0);
    const input = makeInput(at, new Vector3(-1, 0, 0), ball);
    const place = { eye: new Vector3(), target: new Vector3() };
    const hold = createCarEyeHold();
    const last = new Vector3();
    let most = 0;
    //  The ball rises 1 m over 2 s, a frame at 120 a second.
    for (let frame = 0; frame < 240; frame++) {
        ball.y = 7.6 + frame / 240;
        settleCarEye(world, {
            input,
            place,
            hold,
            meetsWalls: true,
            deltaSeconds: 1 / 120,
        });
        if (frame > 0) most = Math.max(most, place.eye.distanceTo(last));
        last.copy(place.eye);
    }
    expect(most).toBeLessThan(0.3);
});

it("keeps the eye on its side of a car at the wall as the car climbs toward the roof and comes down again", async () => {
    const { world, arena } = await standCourt();
    const wall = arena.length / 2;
    //  From 14 m to 16.6 m and back: below the height where the wall's top
    //  edge closes the room over the car, at about 17.2 m, and a switch to
    //  under the car is the only clear pose left.
    const low = 14;
    const high = 16.6;
    const at = new Vector3(wall - 0.7, low, 0);
    const ball = new Vector3(wall - 2.2, low + 0.5, 0);
    const input = makeInput(at, new Vector3(-1, 0, 0), ball);
    const place = { eye: new Vector3(), target: new Vector3() };
    const hold = createCarEyeHold();
    const last = new Vector3();
    let most = 0;
    //  Up over 2.5 s and back, a frame at 120 a second.
    for (let frame = 0; frame < 600; frame++) {
        const share = frame < 300 ? frame / 300 : (600 - frame) / 300;
        at.y = low + (high - low) * share;
        ball.y = at.y + 0.5;
        settleCarEye(world, {
            input,
            place,
            hold,
            meetsWalls: true,
            deltaSeconds: 1 / 120,
        });
        expect(place.eye.distanceTo(at)).toBeGreaterThanOrEqual(
            clearArm - 1e-6,
        );
        if (frame > 0) most = Math.max(most, place.eye.distanceTo(last));
        last.copy(place.eye);
    }
    //  A tenth of the boom a frame at most: a jump from over the car to
    //  under it moves the eye several times that.
    expect(most).toBeLessThan(
        0.11 *
            Math.hypot(
                defaultCameraNumbers.distance,
                defaultCameraNumbers.height,
            ),
    );
});

it("leaves the eye where the boom puts it, past the end wall, while the camera does not meet walls", async () => {
    const { world, arena } = await standCourt();
    const wall = arena.length / 2;
    const at = new Vector3(wall - 0.7, carRideHeight, 0);
    const input = makeInput(
        at,
        new Vector3(-1, 0, 0),
        new Vector3(wall - 1.7, 15, 0),
    );
    const place = { eye: new Vector3(), target: new Vector3() };
    const hold = createCarEyeHold();
    for (let frame = 0; frame < 30; frame++)
        settleCarEye(world, {
            input,
            place,
            hold,
            meetsWalls: false,
            deltaSeconds: 1 / 60,
        });
    const boomed = { eye: new Vector3(), target: new Vector3() };
    placeCarEye(input, boomed);
    keepCarInFrame(input, boomed);
    expect(place.eye.distanceTo(boomed.eye)).toBeLessThan(1e-9);
    expect(place.target.distanceTo(boomed.target)).toBeLessThan(1e-9);
    expect(place.eye.x).toBeGreaterThan(wall);
});

/** The car's attitude facing −X, the court's end wall at its back, and
 *  pitched by `pitch` degrees. */
function faceIntoCourt(pitch = 0) {
    return new Quaternion().setFromEuler(
        new Euler(MathUtils.degToRad(pitch), Math.PI / 2, 0, "YXZ"),
    );
}

it("keeps the whole car in the frame every frame at the end wall's corners, through both transitions and a switch of the wall mode", async () => {
    const { world, arena } = await standCourt();
    const wall = arena.length / 2;
    const spots = [
        new Vector3(wall - 0.7, 3, 0),
        new Vector3(wall - 0.7, arena.roofHeight - 0.5, 0),
        new Vector3(wall - 0.7, carRideHeight, 0),
    ];
    const missed: string[] = [];
    for (const at of spots)
        for (const pitch of [0, 90, -90]) {
            const attitude = faceIntoCourt(at.y === carRideHeight ? 0 : pitch);
            const input = {
                ...makeInput(
                    at,
                    new Vector3(-1, 0, 0),
                    new Vector3(at.x - 4, 15, at.z),
                ),
                attitude,
            };
            const place = { eye: new Vector3(), target: new Vector3() };
            const hold = createCarEyeHold();
            //  Chase, a transition to the ball camera and back, each
            //  half a second at 60 frames a second, walls met from the
            //  second half.
            for (let frame = 0; frame < 120; frame++) {
                input.blend = MathUtils.clamp(
                    frame < 60 ? frame / 30 - 0.5 : (120 - frame) / 30 - 0.5,
                    0,
                    1,
                );
                const meetsWalls = frame >= 30;
                settleCarEye(world, {
                    input,
                    place,
                    hold,
                    meetsWalls,
                    deltaSeconds: 1 / 60,
                });
                if (!isCarFramed(place, at, attitude))
                    missed.push(
                        `${at.toArray().join()} pitch ${pitch} frame ${frame}`,
                    );
            }
        }
    expect(missed).toEqual([]);
});

it("keeps the eye clear of the end wall and the whole car in the frame every frame while the car reverses into it, and when walls switch on there, on the narrowest lens", async () => {
    const { world, arena } = await standCourt();
    const wall = arena.length / 2;
    const lens = MathUtils.radToDeg(
        Math.atan(Math.tan(MathUtils.degToRad(30)) / (16 / 9)),
    );
    const attitude = faceIntoCourt();
    const missed: string[] = [];
    const check = (at: Vector3, place: { eye: Vector3; target: Vector3 }) => {
        const reach = measureEyeReach(world, { from: at, to: place.eye });
        const isClear = reach >= place.eye.distanceTo(at) - 1e-6;
        const isFramed = isCarFramed(place, at, attitude, lens);
        return isClear && isFramed ? undefined : `${isClear} ${isFramed}`;
    };
    //  From x = 25 back to the wall at 0.15 m a frame, walls met.
    const at = new Vector3(25, 3, 0);
    const ball = new Vector3();
    const input = {
        ...makeInput(at, new Vector3(-1, 0, 0), ball),
        attitude,
        halfHeightDegrees: lens,
    };
    const place = { eye: new Vector3(), target: new Vector3() };
    const hold = createCarEyeHold();
    for (let frame = 0; at.x < wall - 0.7; frame++) {
        at.x = Math.min(25 + frame * 0.15, wall - 0.7);
        ball.set(at.x - 4, 0.9, 0);
        settleCarEye(world, {
            input,
            place,
            hold,
            meetsWalls: true,
            deltaSeconds: 1 / 60,
        });
        const miss = check(at, place);
        if (miss) missed.push(`reversing at x ${at.x.toFixed(2)}: ${miss}`);
    }
    //  Standing at the wall: a frame with walls passed, then met.
    const still = new Vector3(wall - 0.7, 3, 0);
    const stillInput = {
        ...makeInput(
            still,
            new Vector3(-1, 0, 0),
            new Vector3(still.x - 4, 0.9, 0),
        ),
        attitude,
        halfHeightDegrees: lens,
    };
    const stillPlace = { eye: new Vector3(), target: new Vector3() };
    const stillHold = createCarEyeHold();
    for (const meetsWalls of [false, true]) {
        settleCarEye(world, {
            input: stillInput,
            place: stillPlace,
            hold: stillHold,
            meetsWalls,
            deltaSeconds: 1 / 60,
        });
    }
    const miss = check(still, stillPlace);
    if (miss) missed.push(`first frame with walls met: ${miss}`);
    expect(missed).toEqual([]);
});

it("aims at a finite point with the eye clear of the walls every frame as a car at the end wall climbs into the roof's corner", async () => {
    const { world, arena } = await standCourt();
    const wall = arena.length / 2;
    const at = new Vector3(wall - 1, 14, 0);
    const ball = new Vector3();
    const input = {
        ...makeInput(at, new Vector3(-1, 0, 0), ball),
        attitude: faceIntoCourt(),
    };
    const place = { eye: new Vector3(), target: new Vector3() };
    const hold = createCarEyeHold();
    const missed: string[] = [];
    //  0.02 m a frame at 60 frames a second, up to under the roof.
    for (let frame = 0; at.y < arena.roofHeight - 0.5; frame++) {
        at.y = 14 + frame * 0.02;
        ball.set(at.x - 4, at.y + 0.5, 0);
        settleCarEye(world, {
            input,
            place,
            hold,
            meetsWalls: true,
            deltaSeconds: 1 / 60,
        });
        const reach = measureEyeReach(world, { from: at, to: place.eye });
        const isClear = reach >= place.eye.distanceTo(at) - 1e-6;
        const isFinite = [
            ...place.eye.toArray(),
            ...place.target.toArray(),
        ].every(Number.isFinite);
        if (!isClear || !isFinite)
            missed.push(`y ${at.y.toFixed(2)}: ${isClear} ${isFinite}`);
    }
    expect(missed).toEqual([]);
});

it("holds the pitch to half the ball camera's fastest turn while the heading swings, walls met or not", async () => {
    const { world } = await standCourt();
    for (const meetsWalls of [false, true]) {
        const place = { eye: new Vector3(), target: new Vector3() };
        const hold = createCarEyeHold();
        const pitches = [3, 1].map((height) => {
            settleCarEye(world, {
                input: {
                    ...makeInput(
                        new Vector3(0, carRideHeight, 0),
                        new Vector3(0, 0, 1),
                        new Vector3(3, height, 1),
                    ),
                    ballCamFastestTurn: 720,
                },
                place,
                hold,
                meetsWalls,
                deltaSeconds: 1 / 60,
            });
            const sight = place.target.clone().sub(place.eye).normalize();
            return MathUtils.radToDeg(Math.asin(sight.y));
        });
        expect(pitches[0] - pitches[1]).toBeCloseTo(6, 3);
    }
});
