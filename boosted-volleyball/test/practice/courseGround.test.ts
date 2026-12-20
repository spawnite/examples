// @vitest-environment node
import { Quaternion, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { CourseId } from "../../src/practice/activity";
import {
    courseGround,
    coursePlatforms,
    fillCourseBars,
    holdOverSea,
    measureCourseFloor,
    readCircuitGround,
    readPlatformBox,
    seaReach,
} from "../../src/practice/courseGround";
import { courseLayouts } from "../../src/practice/courses";
import { seaLevel } from "../../src/arena/coast";
import { readArenaNumbers } from "../../src/arena/dimensions";
import { buildOpenSurface } from "../../src/arena/surface";
import { readWheelContacts } from "../../src/car/sprung";
import { tuningDefaults } from "../../src/tuning/defaults";
import {
    runSprung,
    spawnHeight,
    startSprung,
    type SprungDrive,
} from "../car/sprungDrive";

//  The flight course's ground outdoors: the sea and the beach under the
//  car, and both bars refilled where a wheel rests on a deck's top.

/** A deck on the sand by the court's corner, where a car can rest one
 *  wheel on the sand and one on the deck: the course's ground with this
 *  deck in place of its own, whose refill is the same on every deck. */
const beach = { center: [-40, 1, -38], size: [16, 16] } as const;
const ground = { ...courseGround, boxes: [readPlatformBox(beach)] };
/** The deck's corner at its largest x and z. */
const corner = {
    x: beach.center[0] + beach.size[0] / 2,
    z: beach.center[2] + beach.size[1] / 2,
};
const onBeachDeck = new Vector3(
    beach.center[0],
    beach.center[1] + spawnHeight,
    beach.center[2],
);

function readCar(isGrounded: boolean) {
    return {
        isGrounded,
        boostLeftSeconds: 0.2,
        liftLeftSeconds: 0.1,
    };
}

/** Rolled a quarter turn onto its side. */
const onItsSide = new Quaternion().setFromAxisAngle(
    new Vector3(0, 0, 1),
    Math.PI / 2,
);

describe("the course's floor", () => {
    it("is the sand beside the court and the sea past the waterline", () => {
        expect(measureCourseFloor(-40, -38)).toBe(0);
        expect(measureCourseFloor(60, -120)).toBeCloseTo(-0.6, 6);
    });

    it("rises at the lighthouse's rock", () => {
        expect(measureCourseFloor(-104, -79)).toBeGreaterThan(5);
    });
});

describe("the circuit's ground", () => {
    it("stands the next circuit's deck as solid as the two it runs between", () => {
        const first = courseLayouts[CourseId.BayFirstFlight];
        const { nextPad } = first;
        expect(nextPad).toEqual(courseLayouts[CourseId.BaySteps].endPad);
        if (!nextPad) return;
        const { boxes } = readCircuitGround(first);
        expect(boxes).toHaveLength(3);
        expect(boxes).toContainEqual(readPlatformBox(nextPad));
        //  The last circuit has none after it.
        const last = courseLayouts[CourseId.BayGrandLap];
        expect(last.nextPad).toBeNull();
        expect(readCircuitGround(last).boxes).toHaveLength(2);
    });
});

describe("the sea while it takes a car back", () => {
    const pads = {
        id: CourseId.BayFirstFlight,
        startPad: { ...coursePlatforms.beach, yaw: 0 },
        endPad: coursePlatforms.pontoon,
    };
    const openSea = readCircuitGround(pads, true);
    const solidSea = readCircuitGround(pads, false);
    /** Out on the water between the beach deck and the pontoon. */
    const overWater = { x: -60, z: -62 };

    it("is no floor, the sand and the rock standing as they are", () => {
        expect(openSea.floorAt(overWater.x, overWater.z)).toBeLessThan(
            seaLevel - 5,
        );
        expect(solidSea.floorAt(overWater.x, overWater.z)).toBeCloseTo(
            seaLevel,
            6,
        );
        expect(openSea.floorAt(-40, -38)).toBe(0);
        expect(openSea.floorAt(-104, -79)).toBeGreaterThan(5);
    });

    it.each([
        { case: "level", rotation: new Quaternion() },
        {
            case: "nose down",
            rotation: new Quaternion().setFromAxisAngle(
                new Vector3(1, 0, 0),
                -0.9,
            ),
        },
        { case: "on its side", rotation: onItsSide },
    ])(
        "lets a car diving at it $case meet no water, held at the sea's reach",
        ({ rotation }) => {
            const drive = startSprung(tuningDefaults, {
                at: new Vector3(overWater.x, seaLevel + 4, overWater.z),
                rotation,
            });
            drive.court.surface = buildOpenSurface(
                readArenaNumbers(tuningDefaults),
                openSea,
            );
            drive.car.velocity.set(8, -21, 4);
            drive.car.isGrounded = false;
            const touches: string[] = [];
            let lowest = Infinity;
            runSprung(drive, 60, {}, ({ car }: SprungDrive, tick) => {
                holdOverSea(car, openSea);
                lowest = Math.min(lowest, car.centre.y);
                const wheels = readWheelContacts().filter(
                    (wheel) => wheel.isTouching,
                ).length;
                if (wheels > 0 || car.isHullTouching)
                    touches.push(`tick ${tick}: ${wheels} wheels`);
            });
            expect(touches).toEqual([]);
            expect(lowest - seaLevel).toBeGreaterThanOrEqual(seaReach - 1e-9);
            //  Held there, its fall stopped.
            expect(drive.car.centre.y - seaLevel).toBeCloseTo(seaReach, 6);
            expect(drive.car.velocity.y).toBe(0);
        },
    );

    it.each([
        {
            case: "over a deck",
            at: { x: -36, y: 0.2, z: -62 },
            ground: openSea,
        },
        {
            case: "over the sand",
            at: { x: -40, y: 0.2, z: -38 },
            ground: openSea,
        },
        {
            case: "skimming above the reach",
            at: { x: overWater.x, y: seaLevel + 1.4, z: overWater.z },
            ground: openSea,
        },
        {
            case: "where the sea is solid",
            at: { x: overWater.x, y: seaLevel + 0.5, z: overWater.z },
            ground: solidSea,
        },
    ])("leaves a car $case", ({ at, ground }) => {
        const car = { centre: { ...at }, velocity: { y: -5 } };
        holdOverSea(car, ground);
        expect(car).toEqual({ centre: at, velocity: { y: -5 } });
    });
});

describe("fillCourseBars", () => {
    const tuning = { ...tuningDefaults, courseUnlimitedBars: 0 };
    const surface = buildOpenSurface(readArenaNumbers(tuning), ground);

    /** One 60 Hz car step from `at` turned by `rotation`, on the course's
     *  ground with no keys and the bars partly spent, then the refill on
     *  the step's own wheel contacts. */
    function stepAndFill(at: Vector3, rotation = new Quaternion()) {
        const drive = startSprung(tuning, { at, rotation });
        drive.court.surface = surface;
        drive.car.boostLeftSeconds = 0.2;
        drive.car.liftLeftSeconds = 0.1;
        runSprung(drive, 1);
        fillCourseBars(drive.car, tuning, ground, readWheelContacts());
        return drive.car;
    }

    const isFull = (car: {
        boostLeftSeconds: number;
        liftLeftSeconds: number;
    }) =>
        car.boostLeftSeconds === tuning.boostSeconds &&
        car.liftLeftSeconds === tuning.liftSeconds;

    it.each([
        {
            case: "level on a deck",
            at: onBeachDeck,
            rotation: new Quaternion(),
        },
        {
            case: "with its wheels on a deck's edge, its centre just past it",
            at: new Vector3(
                corner.x + 0.02,
                beach.center[1] + spawnHeight,
                beach.center[2],
            ),
            rotation: new Quaternion().setFromAxisAngle(
                new Vector3(0, 1, 0),
                Math.atan(1 / 1.4),
            ),
        },
        {
            //  One wheel on the top, one on the side and one on the sand.
            case: "tilted over a deck's corner, one wheel on its top",
            at: new Vector3(corner.x - 0.667261, 0.480209, corner.z + 0.261339),
            rotation: new Quaternion(0.35035, 0.316286, 0.153833, 0.868074),
        },
    ])("fills both bars $case", ({ at, rotation }) => {
        const car = stepAndFill(at, rotation);
        expect(car.isGrounded).toBe(true);
        expect(isFull(car)).toBe(true);
    });

    it.each([
        {
            //  Three wheels on the deck's sides, none on its top.
            case: "tilted against a deck's corner, its wheels on the sides",
            at: new Vector3(corner.x - 0.396084, 0.937544, corner.z - 0.437973),
            rotation: new Quaternion(0.285169, 0.923869, 0.239425, 0.088437),
            isGrounded: true,
        },
        {
            case: "on the sand beside a deck",
            at: new Vector3(beach.center[0] + 12, spawnHeight, beach.center[2]),
            rotation: new Quaternion(),
            isGrounded: true,
        },
        {
            case: "against a deck's side",
            at: new Vector3(
                beach.center[0] - beach.size[0] / 2 - spawnHeight,
                0.5,
                beach.center[2],
            ),
            rotation: onItsSide,
            isGrounded: null,
        },
        {
            case: "on its side on a deck's top",
            at: onBeachDeck,
            rotation: onItsSide,
            isGrounded: null,
        },
        {
            case: "high over a deck",
            at: onBeachDeck.clone().setY(beach.center[1] + 6),
            rotation: new Quaternion(),
            isGrounded: false,
        },
    ])(
        "leaves the lift bar $case, the boost kept full",
        ({ at, rotation, isGrounded }) => {
            const car = stepAndFill(at, rotation);
            if (isGrounded !== null) expect(car.isGrounded).toBe(isGrounded);
            //  The course's boost never runs out, wherever the car is.
            expect(car.boostLeftSeconds).toBe(tuning.boostSeconds);
            expect(car.liftLeftSeconds).toBeLessThan(tuning.liftSeconds);
        },
    );

    it("takes a deck's top from the contacts alone: a level touch on the top, never a side's or the sand's", () => {
        const touch = (
            point: [number, number, number],
            normal: [number, number, number],
        ) => ({
            isTouching: true,
            point: new Vector3(...point),
            normal: new Vector3(...normal),
        });
        const level = readCar(true);
        const fill = (contacts: ReturnType<typeof touch>[]) => {
            const car = {
                ...level,
                boostLeftSeconds: 0.2,
                liftLeftSeconds: 0.1,
            };
            fillCourseBars(car, tuning, ground, contacts);
            return isFull(car);
        };
        expect(fill([touch([corner.x, 1, beach.center[2]], [0, 1, 0])])).toBe(
            true,
        );
        expect(fill([touch([corner.x, 0.5, beach.center[2]], [1, 0, 0])])).toBe(
            false,
        );
        expect(
            fill([touch([corner.x + 1, 0, beach.center[2]], [0, 1, 0])]),
        ).toBe(false);
        expect(
            fill([
                { ...touch([...beach.center], [0, 1, 0]), isTouching: false },
            ]),
        ).toBe(false);
    });

    it("leaves them on the court", () => {
        const onCourt = readCar(true);
        fillCourseBars(onCourt, tuning, null, []);
        expect(onCourt.liftLeftSeconds).toBe(0.1);
    });

    it("keeps them full in the air with the unlimited key", () => {
        const car = readCar(false);
        fillCourseBars(
            car,
            { ...tuning, courseUnlimitedBars: 1 },
            courseGround,
            [],
        );
        expect(car.boostLeftSeconds).toBe(tuning.boostSeconds);
        expect(car.liftLeftSeconds).toBe(tuning.liftSeconds);
    });

    //  Rocket League's ring maps run with unlimited boost, and the lift
    //  goes with it, so a bar never ends a run.
    it("is on by default", () => {
        expect(tuningDefaults.courseUnlimitedBars).toBe(1);
    });
});
