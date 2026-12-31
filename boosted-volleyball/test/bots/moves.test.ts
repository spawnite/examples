// @vitest-environment node
import { Quaternion, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { readArenaNumbers } from "../../src/arena/dimensions";
import { buildArenaSurface } from "../../src/arena/surface";
import { readRollWorldDirection } from "../../src/car/air";
import { createCarState, JumpPhase, noRoll } from "../../src/car/car";
import { FlipMode } from "../../src/car/flipAssist";
import { restingControls } from "../../src/car/inputs";
import { placeAtRest, stepSprungCar } from "../../src/car/sprung";
import {
    createMoveFrame,
    driveMove,
    readMoveFlip,
    readMoveFrame,
    recordMove,
    shapeMove,
    writeMoveControls,
    type MoveShape,
} from "../../src/bots/moves";
import { Side } from "../../src/rules/sides";
import { tuningDefaults, type Tuning } from "../../src/tuning/defaults";
import { referenceJump } from "../car/simulate";

//  A kept move is the car's own motion wherever it is laid down: each is
//  stepped again on the court, at headings off the one it was kept at, and
//  stays within a few centimetres of what the kept one says.

const tuning: Tuning = { ...tuningDefaults, curveRadius: 2.56 };
const court = {
    surface: buildArenaSurface(readArenaNumbers(tuning)),
    side: Side.Orange,
};

const shapes: [string, MoveShape][] = [
    ["a full jump", shapeMove({ holdTicks: 12 })],
    ["a tap of a jump", shapeMove({ holdTicks: 2 })],
    [
        "a jump tilted back",
        shapeMove({ holdTicks: 12, pitch: -1, tiltTicks: 8 }),
    ],
    [
        "a jump and a flip",
        shapeMove({
            holdTicks: 10,
            flip: { tick: 14, steer: 0, throttle: 1 },
        }),
    ],
    [
        "a jump and a flip to the side",
        shapeMove({
            holdTicks: 10,
            flip: { tick: 14, steer: 1, throttle: 1 },
        }),
    ],
    [
        "a turning run and a jump",
        shapeMove({ runTicks: 20, throttle: 1, steer: 0.5, holdTicks: 12 }),
    ],
    [
        "a boosted run",
        shapeMove({ runTicks: 60, throttle: 1, isBoosted: true }),
    ],
    ["backing up", shapeMove({ runTicks: 30, throttle: -1 })],
];

/** What the car makes of a flip's press: each shape under its tuning, and
 *  the ticks the car is in a flip for. */
const presses: {
    name: string;
    shape: MoveShape;
    part: Partial<Tuning>;
    isFlip: boolean;
}[] = [
    {
        name: "a flip forward, to its torque's end",
        shape: shapeMove({
            holdTicks: 10,
            flip: { tick: 14, steer: 0, throttle: 1 },
        }),
        part: {},
        isFlip: true,
    },
    {
        name: "a flip to the side off a turning run",
        shape: shapeMove({
            runTicks: 24,
            throttle: 1,
            steer: 0.5,
            holdTicks: 10,
            flip: { tick: 14, steer: 1, throttle: 0 },
        }),
        part: {},
        isFlip: true,
    },
    {
        name: "a flip that lands before its torque ends",
        shape: shapeMove({
            holdTicks: 2,
            flip: { tick: 6, steer: 0, throttle: 1 },
        }),
        // At 2.5 m/s under this gravity, tick six misses the flip.
        part: { ...referenceJump, rollTorqueSeconds: 2, carGravity: 30 },
        isFlip: true,
    },
    {
        name: "a press under the dead zone, a second jump",
        shape: shapeMove({
            holdTicks: 11,
            flip: { tick: 13, steer: 0, throttle: 1 },
        }),
        part: { rollDirectionThreshold: 1.5 },
        isFlip: false,
    },
    {
        name: "a press past the second action's window",
        shape: shapeMove({
            holdTicks: 10,
            flip: { tick: 30, steer: 0, throttle: 1 },
        }),
        part: { secondActionWindow: 1, secondActionWindowSeconds: 0.2 },
        isFlip: false,
    },
];

describe("a kept move's flip", () => {
    it.each(presses)(
        "is the one the car is in, for $name",
        ({ shape, part, isFlip }) => {
            const own = { ...tuning, ...part };
            const move = recordMove(shape, own);
            const yaw = 0.7;
            const stand = {
                x: -18,
                z: 3,
                faceX: -Math.sin(yaw),
                faceZ: -Math.cos(yaw),
            };
            const car = createCarState(yaw, {
                bars: own,
                at: new Vector3(stand.x, 0.17, stand.z),
                isSprung: true,
            });
            placeAtRest(car, own);
            const direction = new Vector3();
            let flipTicks = 0;
            for (let tick = 0; tick < move.ticks; tick++) {
                stepSprungCar(
                    car,
                    writeMoveControls(move, tick, { ...restingControls }),
                    court,
                    own,
                    tick / 60,
                    1 / 60,
                );
                const flip = readMoveFlip(move, tick, stand);
                const isIn = car.rollStartSeconds !== noRoll;
                expect(flip !== null).toBe(isIn);
                if (!flip) continue;
                flipTicks++;
                expect(flip.ageAtStartSeconds).toBeCloseTo(
                    tick / 60 - car.rollStartSeconds,
                    2,
                );
                expect(
                    readRollWorldDirection(car, direction).distanceTo(
                        flip.direction,
                    ),
                ).toBeLessThan(0.05);
            }
            expect(flipTicks > 0).toBe(isFlip);
            expect(flipTicks).toBeLessThan(move.ticks);
        },
    );
});

describe("a kept move's flip direction", () => {
    it("keeps its tilt off the floor, for a flip whose kick is aimed", () => {
        //  A car hovering pitched 30° down flips forward in Manual, whose
        //  kick dives along the nose: the kept move gives the car's own
        //  latched direction back, turned to a stand about +y alone.
        const car = createCarState(0, {
            bars: tuning,
            at: new Vector3(0, 7, 0),
            isSprung: true,
        });
        car.rotation.setFromAxisAngle(new Vector3(1, 0, 0), -Math.PI / 6);
        car.isGrounded = false;
        car.jumpPhase = JumpPhase.Airborne;
        car.hasRoll = true;
        car.hasSecondJump = true;
        car.floorTicks = 0;
        const forward = {
            ...restingControls,
            throttle: 1,
            pitch: 1,
            flipMode: FlipMode.Manual,
        };
        const move = driveMove(
            car,
            {
                ticks: 3,
                leadTicks: 0,
                jumpTick: -1,
                held: { ...forward, jump: true },
                drive: (_car, _tick, into) => Object.assign(into, forward),
            },
            court,
            tuning,
            0,
        );
        const kept = readRollWorldDirection(car, new Vector3());
        expect(kept.y).toBeLessThan(-0.3);
        const flip = readMoveFlip(move, 0, { x: 5, z: 2, faceX: 1, faceZ: 0 });
        expect(
            flip?.direction.distanceTo(new Vector3(-kept.z, kept.y, kept.x)),
        ).toBeLessThan(1e-9);
    });
});

describe("a kept move", () => {
    it.each(shapes)("is %s wherever it is laid down", (_name, shape) => {
        // At 0.5 m/s the turning run differs by 0.37 m/s
        // when rotated. Record and replay the same airborne turn.
        const playback = { ...tuning, ...referenceJump };
        const move = recordMove(shape, playback);
        const frame = createMoveFrame();
        for (const yaw of [0, 0.7, 2.4, -1.9, Math.PI]) {
            const stand = {
                x: -18,
                z: 3,
                faceX: -Math.sin(yaw),
                faceZ: -Math.cos(yaw),
            };
            const car = createCarState(yaw, {
                bars: playback,
                at: new Vector3(stand.x, 0.17, stand.z),
                isSprung: true,
            });
            placeAtRest(car, playback);
            let offCentre = 0;
            let offTurn = 0;
            let offSpeed = 0;
            for (let tick = 0; tick < move.ticks; tick++) {
                stepSprungCar(
                    car,
                    writeMoveControls(move, tick, { ...restingControls }),
                    court,
                    playback,
                    tick / 60,
                    1 / 60,
                );
                readMoveFrame(move, tick + 1, stand, frame);
                offCentre = Math.max(
                    offCentre,
                    frame.centre.distanceTo(car.centre),
                );
                offTurn = Math.max(
                    offTurn,
                    new Quaternion()
                        .copy(car.rotation)
                        .normalize()
                        .angleTo(frame.rotation.normalize()),
                );
                offSpeed = Math.max(
                    offSpeed,
                    frame.velocity.distanceTo(car.velocity),
                );
            }
            console.info(
                _name,
                yaw,
                offCentre.toFixed(4),
                offTurn.toFixed(4),
                offSpeed.toFixed(4),
            );
            expect(offCentre).toBeLessThan(0.05);
            expect(offTurn).toBeLessThan(0.03);
            expect(offSpeed).toBeLessThan(0.15);
        }
    });
});
