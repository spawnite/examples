// @vitest-environment node
import { describe, expect, it } from "vitest";
import { Euler, Vector3 } from "three";
import { buildArenaSurface } from "../../src/arena/surface";
import { readArenaNumbers } from "../../src/arena/dimensions";
import { createCarState, type CarState } from "../../src/car/car";
import { placeAtRest } from "../../src/car/sprung";
import type { CourseGate } from "../../src/practice/activity";
import {
    CourseCall,
    refereeCourse,
    isAirborne,
    isOutsideCourse,
    isOverPad,
    isOverSea,
    isStandingOnPad,
    readCourseBounds,
    readCourseTouch,
    isThroughGate,
} from "../../src/practice/courseRun";
import { coursePlatforms } from "../../src/practice/courseGround";
import { tuningDefaults } from "../../src/tuning/defaults";
import { seaLevel } from "../../src/arena/coast";

const gate: CourseGate = {
    center: [0, 6, 0],
    normal: [1, 0, 0],
    aperture: 4,
};

const surface = buildArenaSurface(readArenaNumbers(tuningDefaults));
const layout = {
    startPad: { center: [-20, 0, -14] as const, size: [7, 6] as const, yaw: 0 },
    endPad: { center: [-30, 0, 12] as const, size: [6, 5] as const },
    gates: [gate],
};

/** A car at rest on the sand at `x`, `z`, or `car` moved there. */
function placeCar([x, z]: [number, number], car?: CarState) {
    const placed = car ?? createCarState(0, { bars: tuningDefaults });
    placed.centre.set(x, 0, z);
    placed.previousPosition.copy(placed.centre);
    placeAtRest(placed, tuningDefaults);
    placed.isHullTouching = false;
    return placed;
}

/** A car tipped down on its front left wheel at `x`, `z`, lowered until that
 *  one wheel reaches the sand. */
function placeOneWheel([x, z]: [number, number]) {
    const car = createCarState(0, { bars: tuningDefaults });
    car.rotation.setFromEuler(new Euler(-0.35, 0, 0.35));
    for (let height = 2; height > 0; height -= 0.002) {
        car.centre.set(x, height, z);
        if (readCourseTouch(car, layout, surface).wheelsDown > 0) break;
    }
    car.previousPosition.copy(car.centre);
    return car;
}

describe("the course's referee", () => {
    it("passes a centre that crosses the hole along the ring's normal", () => {
        expect(
            isThroughGate(
                new Vector3(-0.2, 6, 1.5),
                new Vector3(0.2, 6.1, 1.5),
                gate,
            ),
        ).toBe(true);
    });

    it("counts nothing outside the hole, backwards or short of the plane", () => {
        expect(
            isThroughGate(
                new Vector3(-0.2, 6, 2.2),
                new Vector3(0.2, 6, 2.2),
                gate,
            ),
        ).toBe(false);
        expect(
            isThroughGate(
                new Vector3(0.2, 6, 0),
                new Vector3(-0.2, 6, 0),
                gate,
            ),
        ).toBe(false);
        expect(
            isThroughGate(
                new Vector3(-0.4, 6, 0),
                new Vector3(-0.1, 6, 0),
                gate,
            ),
        ).toBe(false);
    });

    it("passes a flat ring flown down through", () => {
        const flat: CourseGate = {
            center: [0, 9, 0],
            normal: [0, -1, 0],
            aperture: 4.5,
        };
        expect(
            isThroughGate(new Vector3(1, 9.2, 0), new Vector3(1, 8.9, 0), flat),
        ).toBe(true);
        expect(
            isThroughGate(new Vector3(1, 8.9, 0), new Vector3(1, 9.2, 0), flat),
        ).toBe(false);
    });

    it("reads a pad with half a car's length of edge", () => {
        const pad = { center: [-20, 0, -14] as const, size: [7, 6] as const };
        expect(isOverPad(pad, new Vector3(-20, 0, -14))).toBe(true);
        expect(isOverPad(pad, new Vector3(-16, 0, -14))).toBe(true);
        expect(isOverPad(pad, new Vector3(-15.5, 0, -14))).toBe(false);
        //  Standing on it takes its height too: not under it, nor high
        //  over it.
        const top = pad.center[1];
        expect(isStandingOnPad(pad, new Vector3(-20, top + 0.6, -14))).toBe(
            true,
        );
        expect(isStandingOnPad(pad, new Vector3(-20, top - 3, -14))).toBe(
            false,
        );
        expect(isStandingOnPad(pad, new Vector3(-20, top + 5, -14))).toBe(
            false,
        );
        expect(isStandingOnPad(pad, new Vector3(-15.5, top + 0.6, -14))).toBe(
            false,
        );
        expect(isOverPad(pad, new Vector3(-20, 0, -10.3))).toBe(false);
    });

    it("calls a pass, a restart off the decks and the finish", () => {
        const car = placeCar([-20, -14]);
        const run = { gateIndex: 0, isSandRestart: true };
        const read = { layout, run, surface };
        //  On the start pad, the clock waiting or running.
        expect(refereeCourse(car, read)).toBe(CourseCall.None);
        //  Off both pads, even with no take-off, as a car rolled off its
        //  deck's edge is.
        placeCar([-5, 0], car);
        expect(refereeCourse(car, read)).toBe(CourseCall.Restart);
        run.isSandRestart = false;
        expect(refereeCourse(car, read)).toBe(CourseCall.None);
        run.isSandRestart = true;
        placeCar([-20, -14], car);
        expect(refereeCourse(car, read)).toBe(CourseCall.None);
        //  The end pad before the last ring is safe but no finish.
        placeCar([-30, 12], car);
        expect(refereeCourse(car, read)).toBe(CourseCall.None);
        car.previousPosition.set(-0.2, 6, 0);
        car.centre.set(0.2, 6, 0);
        expect(refereeCourse(car, read)).toBe(CourseCall.Passed);
        run.gateIndex = 1;
        placeCar([-30, 12], car);
        expect(refereeCourse(car, read)).toBe(CourseCall.Finish);
        //  Over the end pad in the air is no finish yet.
        car.centre.set(-30, 4, 12);
        expect(refereeCourse(car, read)).toBe(CourseCall.None);
    });

    it("reads a car low over the sea before its wheels reach the water", () => {
        const pads = {
            startPad: { ...coursePlatforms.beach, yaw: 0 },
            endPad: coursePlatforms.pontoon,
        };
        //  Out on the water between the decks, its wheels just over it:
        //  the sea's, before any wheel meets it.
        expect(isOverSea(pads, new Vector3(-60, seaLevel + 0.8, -62))).toBe(
            true,
        );
        //  Held at the sea's reach, as the drive holds it: the sea's too.
        expect(isOverSea(pads, new Vector3(-60, seaLevel + 1, -62))).toBe(true);
        //  Higher, skimming the water, it flies on.
        expect(isOverSea(pads, new Vector3(-60, seaLevel + 1.4, -62))).toBe(
            false,
        );
        //  On the beach deck, in the shallows, it stands on its deck.
        const [x, top, z] = coursePlatforms.beach.center;
        expect(isOverSea(pads, new Vector3(x, top + 0.6, z))).toBe(false);
        //  Over the beach, inland of the waterline, the sand's touch acts.
        expect(isOverSea(pads, new Vector3(0, 0.5, -20))).toBe(false);
    });

    it("bounds a circuit far round its decks and rings, with a high ceiling", () => {
        const bounds = readCourseBounds(layout);
        //  The decks' and the ring's farthest edges, -33 and 2 along x, then
        //  150 m; the ring's top, 8 m, then 100 m.
        expect(bounds.min[0]).toBeCloseTo(-183, 5);
        expect(bounds.max[0]).toBeCloseTo(152, 5);
        expect(bounds.ceiling).toBeCloseTo(108, 5);
        expect(readCourseBounds(layout)).toBe(bounds);
        //  Drifting 60 m wide of the circuit, or climbing 50 m over it, it
        //  flies on.
        const wide = new Vector3(-10, 20, 75);
        expect(isOutsideCourse(layout, wide)).toBe(false);
        expect(isOutsideCourse(layout, new Vector3(-90, 3, 0))).toBe(false);
        expect(isOutsideCourse(layout, new Vector3(-10, 60, 0))).toBe(false);
        //  Lost, far past the circuit or high over it, it starts again.
        expect(isOutsideCourse(layout, new Vector3(-10, 20, 200))).toBe(true);
        expect(isOutsideCourse(layout, new Vector3(-200, 3, 0))).toBe(true);
        expect(isOutsideCourse(layout, new Vector3(-10, 110, 0))).toBe(true);
        const car = placeCar([-20, -14]);
        const run = { gateIndex: 0, isSandRestart: true };
        car.centre.copy(wide);
        car.previousPosition.copy(wide);
        expect(refereeCourse(car, { layout, run, surface })).toBe(
            CourseCall.None,
        );
        car.centre.set(-10, 20, 200);
        car.previousPosition.copy(car.centre);
        expect(refereeCourse(car, { layout, run, surface })).toBe(
            CourseCall.Restart,
        );
    });

    it("finishes on the first wheel on the end pad, never on the roof", () => {
        const run = { gateIndex: 1, isSandRestart: true };
        const read = { layout, run, surface };
        //  Upside down on the pad, the roof on the sand: no finish, and the
        //  pad keeps it safe.
        const car = placeCar([-30, 12]);
        car.rotation.setFromAxisAngle(new Vector3(0, 0, 1), Math.PI);
        car.centre.y = 0.25;
        car.isHullTouching = true;
        car.hullNormal.set(0, 1, 0);
        expect(readCourseTouch(car, layout, surface).wheelsDown).toBe(0);
        expect(refereeCourse(car, read)).toBe(CourseCall.None);
        //  One wheel down just inside the pad's edge: the finish.
        const tilted = placeOneWheel([-27.2, 12]);
        const edge = readCourseTouch(tilted, layout, surface);
        expect(edge.wheelsDown).toBe(1);
        expect(edge.isOnEndPad).toBe(true);
        expect(refereeCourse(tilted, read)).toBe(CourseCall.Finish);
        //  Across the edge, the centre inside its allowance, the front wheels
        //  just off the pad and the rear ones on the sand past it: no finish,
        //  and the rear wheels touch the sand.
        const past = placeCar(
            [-27 + 0.55, 12],
            createCarState(Math.PI / 2, { bars: tuningDefaults }),
        );
        expect(isOverPad(layout.endPad, past.centre)).toBe(true);
        const touch = readCourseTouch(past, layout, surface);
        expect(touch.wheelsDown).toBe(4);
        expect(touch.isOnEndPad).toBe(false);
        expect(refereeCourse(past, read)).toBe(CourseCall.Restart);
    });

    it("takes no finish from wheels on the roof above the end pad, and restarts", () => {
        const run = { gateIndex: 1, isSandRestart: true };
        const car = placeCar([-30, 12]);
        car.rotation.setFromAxisAngle(new Vector3(0, 0, 1), Math.PI);
        //  Upside down, raised until its wheels reach the roof.
        for (let height = 15; height < 40; height += 0.01) {
            car.centre.set(-30, height, 12);
            if (readCourseTouch(car, layout, surface).wheelsDown > 0) break;
        }
        const touch = readCourseTouch(car, layout, surface);
        expect(touch.wheelsDown).toBeGreaterThan(0);
        expect(touch.isOnEndPad).toBe(false);
        expect(touch.isOffDeck).toBe(true);
        expect(refereeCourse(car, { layout, run, surface })).toBe(
            CourseCall.Restart,
        );
    });

    it("restarts on one wheel on the sand off both pads", () => {
        const run = { gateIndex: 0, isSandRestart: true };
        const car = placeOneWheel([-5, 0]);
        expect(readCourseTouch(car, layout, surface).wheelsDown).toBe(1);
        expect(isAirborne(car, surface)).toBe(false);
        expect(refereeCourse(car, { layout, run, surface })).toBe(
            CourseCall.Restart,
        );
        //  Lifted clear of the sand, it is in the air.
        car.centre.y += 0.5;
        expect(isAirborne(car, surface)).toBe(true);
    });

    it("reads the sand and a wall as off the decks, and the air as neither", () => {
        const car = placeCar([-5, 0]);
        expect(readCourseTouch(car, layout, surface).isOffDeck).toBe(true);
        expect(isAirborne(car, surface)).toBe(false);
        //  On its side against the side wall, wheels on the wall, as on a
        //  deck's flank.
        car.centre.set(-5, 6, -24.8);
        car.rotation.setFromUnitVectors(
            new Vector3(0, 1, 0),
            new Vector3(0, 0, 1),
        );
        const wall = readCourseTouch(car, layout, surface);
        expect(wall.wheelsDown).toBeGreaterThan(0);
        expect(wall.isOffDeck).toBe(true);
        //  In the air.
        car.centre.set(-5, 6, 0);
        expect(isAirborne(car, surface)).toBe(true);
        expect(readCourseTouch(car, layout, surface).isOffDeck).toBe(false);
        //  Its hull dropped on the sand.
        car.isHullTouching = true;
        car.hullNormal.set(0, 1, 0);
        expect(readCourseTouch(car, layout, surface).isOffDeck).toBe(true);
        //  Its hull on a pad's top, upside down, is on the deck.
        car.centre.set(-20, 0.25, -14);
        expect(readCourseTouch(car, layout, surface).isOffDeck).toBe(false);
    });

    it("reads a wheel on a wall beside a pad as off the decks", () => {
        //  A wheel over a pad's footprint but well under its top, as on a
        //  raised deck's flank: off the deck.
        const raised = {
            ...layout,
            startPad: { ...layout.startPad, center: [-20, 3, -14] as const },
        };
        const car = placeCar([-20, -14]);
        expect(readCourseTouch(car, raised, surface).isOffDeck).toBe(true);
        expect(readCourseTouch(car, layout, surface).isOffDeck).toBe(false);
    });
});

describe("the course's next deck and a hard landing", () => {
    const nextPad = { center: [-10, 0, 16] as const, size: [6, 6] as const };
    const chained = { ...layout, nextPad };

    it("keeps a car that lands on the next circuit's deck flying, with no finish", () => {
        const car = placeCar([-10, 16]);
        const touch = readCourseTouch(car, chained, surface);
        expect(touch.wheelsDown).toBe(4);
        expect(touch.isOffDeck).toBe(false);
        expect(touch.isOnEndPad).toBe(false);
        for (const gateIndex of [0, 1])
            expect(
                refereeCourse(car, {
                    layout: chained,
                    run: { gateIndex, isSandRestart: true },
                    surface,
                }),
            ).toBe(CourseCall.None);
        //  Without a next circuit, the same spot is off the decks.
        expect(readCourseTouch(car, layout, surface).isOffDeck).toBe(true);
    });

    it("bounds a circuit round the next circuit's deck too", () => {
        //  A next deck 60 m out along x, its far edge at 63 m.
        const far = { center: [60, 0, 0] as const, size: [6, 6] as const };
        const reaching = { ...layout, nextPad: far };
        expect(readCourseBounds(reaching).max[0]).toBeCloseTo(213, 5);
        const past = new Vector3(200, 5, 0);
        expect(isOutsideCourse(reaching, past)).toBe(false);
        expect(isOutsideCourse(layout, past)).toBe(true);
        expect(isOutsideCourse(reaching, new Vector3(214, 5, 0))).toBe(true);
    });

    it("stands the ceiling 100 m over a deck's top that sits higher than every ring", () => {
        //  A deck's top at 40 m, its sides 7 m across: the ceiling is
        //  140 m, whatever the deck's width.
        const high = {
            center: [-10, 40, 16] as const,
            size: [14, 14] as const,
        };
        expect(
            readCourseBounds({ ...layout, nextPad: high }).ceiling,
        ).toBeCloseTo(140, 5);
        expect(
            readCourseBounds({ ...layout, endPad: high }).ceiling,
        ).toBeCloseTo(140, 5);
    });

    it("reads no sea over the next circuit's deck", () => {
        const pads = {
            startPad: { ...coursePlatforms.beach, yaw: 0 },
            endPad: coursePlatforms.pontoon,
        };
        //  The wheel's deck stands on open water.
        const [x, , z] = coursePlatforms.wheel.center;
        const low = new Vector3(x, seaLevel + 0.6, z);
        expect(isOverSea(pads, low)).toBe(true);
        expect(
            isOverSea({ ...pads, nextPad: coursePlatforms.wheel }, low),
        ).toBe(false);
    });

    //  A fall from the lift's height, 23 m/s at the most, can press the
    //  car's centre just under the deck's top for a tick before its step
    //  lifts it, measured at 0.01 m.
    it("keeps a car whose hull presses into a deck's top on landing", () => {
        const car = placeCar([-20, -14]);
        car.isHullTouching = true;
        car.hullNormal.set(0, 1, 0);
        for (const sink of [0, 0.05, 0.3]) {
            car.centre.y = -sink;
            expect(readCourseTouch(car, layout, surface).isOffDeck).toBe(false);
        }
        //  A hull against a deck's side is still off it.
        car.hullNormal.set(1, 0, 0);
        expect(readCourseTouch(car, layout, surface).isOffDeck).toBe(true);
    });
});
