// @vitest-environment node
import { Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { readArenaNumbers } from "../../src/arena/dimensions";
import { buildOpenSurface } from "../../src/arena/surface";
import { createCarState } from "../../src/car/car";
import { restingControls } from "../../src/car/inputs";
import {
    placeAtRest,
    readWheelContacts,
    stepSprungCar,
} from "../../src/car/sprung";
import {
    fillCourseBars,
    readCircuitGround,
} from "../../src/practice/courseGround";
import { CourseCall, refereeCourse } from "../../src/practice/courseRun";
import {
    builtCourses,
    courseLayouts,
    readCourseSpawn,
} from "../../src/practice/courses";
import { Side } from "../../src/rules/sides";
import { tuningDefaults } from "../../src/tuning/defaults";

//  The course's bars and bounds as a player meets them on the car's own
//  step: the lift held straight up from a start deck, then let go, the
//  car falling back onto the deck it left. The bars are unlimited here,
//  whatever the default. With the lift limited, the bar
//  ran dry after 4 s, about 37 m up, and the fall back onto the deck, or
//  the 25 m ceiling on the way up, started the circuit again.

const tickSeconds = 1 / 60;

describe("a climb on the lift and the fall back", () => {
    it.for(builtCourses)(
        "keeps the run on %s through an 8 s climb and the fall onto its start deck",
        (id) => {
            const layout = courseLayouts[id];
            const tuning = { ...tuningDefaults, courseUnlimitedBars: 1 };
            const ground = readCircuitGround(layout);
            const court = {
                surface: buildOpenSurface(readArenaNumbers(tuning), ground),
                side: Side.Orange,
            };
            const spawn = readCourseSpawn(layout);
            const car = createCarState(spawn.yaw, {
                bars: tuning,
                at: new Vector3(spawn.x, spawn.y, spawn.z),
            });
            placeAtRest(car, tuning);
            car.centre.y += spawn.y;
            const lifting = { ...restingControls, lift: true };
            let peak = car.centre.y;
            const run = { gateIndex: 0, isSandRestart: true };
            for (let tick = 0; tick * tickSeconds < 20; tick++) {
                const controls =
                    tick * tickSeconds < 8 ? lifting : restingControls;
                car.previousPosition.copy(car.centre);
                stepSprungCar(
                    car,
                    controls,
                    court,
                    tuning,
                    tick * tickSeconds,
                    tickSeconds,
                );
                fillCourseBars(car, tuning, ground, readWheelContacts());
                peak = Math.max(peak, car.centre.y);
                expect(
                    refereeCourse(car, { layout, run, surface: court.surface }),
                    `${(tick * tickSeconds).toFixed(2)} s at ${car.centre.y.toFixed(2)} m`,
                ).toBe(CourseCall.None);
            }
            //  Well past the old bar's 37 m, and back at rest on its deck.
            expect(peak - spawn.y).toBeGreaterThan(50);
            expect(car.isGrounded).toBe(true);
            expect(car.centre.y - layout.startPad.center[1]).toBeGreaterThan(0);
        },
    );
});
