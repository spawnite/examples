// @vitest-environment node
import { describe, expect, it } from "vitest";
import { CourseId } from "../../src/practice/activity";
import {
    builtCourses,
    countCourseStars,
    courseLayouts,
    type BuiltCourseId,
} from "../../src/practice/courses";
import {
    carefulStyles,
    flyCourse,
    newcomer,
    type PilotStyle,
} from "./coursePilot";

//  Each circuit flown on the car's own step with the real bars, the refill
//  on a deck, and the sand's and the sea's restart: by a careful newcomer's
//  script, and by the fastest line a search of 120 pilot styles found
//  (`searchFastestRun`, seed 1). The newcomer, or a careful line where
//  its script loses the line, clears each inside the
//  time set for a first clean run, and the fastest line earns three
//  stars. The star times come from the fastest line until a run flown
//  through the page, whose input is coarser and slower, sets them.

/** The latest first clean run for a newcomer, seconds. */
const newcomerLimitSeconds: Record<BuiltCourseId, number> = {
    [CourseId.BayFirstFlight]: 25,
    [CourseId.BaySteps]: 30,
    [CourseId.BayLongReach]: 50,
    [CourseId.BayPierRun]: 45,
    [CourseId.BayShoreline]: 50,
    //  The lap round the bay, about 1 km: the newcomer flies it in 152 s.
    [CourseId.BayGrandLap]: 170,
};

/** The fastest line the search found on each circuit. */
const fastestStyles: Record<BuiltCourseId, PilotStyle> = {
    [CourseId.BayFirstFlight]: {
        name: "fastest first-flight",
        cruiseSpeed: 12.846482240362093,
        climbSpeed: 4.31851417501457,
        lineUp: 1.586350891389884,
        noseTilt: 0.6657461415976286,
        lineUpShare: 0.4385060346219689,
        liftBand: 1.7472997910808772,
        holeSpeed: 0.856981255998835,
    },
    [CourseId.BaySteps]: {
        name: "fastest steps",
        cruiseSpeed: 12.952034819871187,
        climbSpeed: 7.928596459911205,
        lineUp: 4.217024358222261,
        noseTilt: 0.3161162335192784,
        lineUpShare: 0.7618682211264969,
        liftBand: 1.8560284144477919,
        holeSpeed: 1.6076356493867934,
    },
    [CourseId.BayLongReach]: {
        name: "fastest long reach",
        cruiseSpeed: 13.967881416669115,
        climbSpeed: 7.9631456702481955,
        lineUp: 4.236935777706094,
        noseTilt: 0.4025298844091594,
        lineUpShare: 0.4037946317810565,
        liftBand: 0.7527653670404106,
        holeSpeed: 2.4524565182160587,
    },
    //  Found by the same search over 60 styles (seed 1).
    [CourseId.BayPierRun]: {
        name: "fastest pier run",
        cruiseSpeed: 10.522143505746499,
        climbSpeed: 4.359925494994968,
        lineUp: 5.004215740947984,
        noseTilt: 0.11954558328725397,
        lineUpShare: 0.7948018263559788,
        liftBand: 1.379139923490584,
        holeSpeed: 1.145033514359966,
    },
    [CourseId.BayShoreline]: {
        name: "fastest shoreline",
        cruiseSpeed: 10.522143505746499,
        climbSpeed: 4.359925494994968,
        lineUp: 5.004215740947984,
        noseTilt: 0.11954558328725397,
        lineUpShare: 0.7948018263559788,
        liftBand: 1.379139923490584,
        holeSpeed: 1.145033514359966,
    },
    [CourseId.BayGrandLap]: {
        name: "fastest grand lap",
        cruiseSpeed: 13.471379981609061,
        climbSpeed: 4.87630529794842,
        lineUp: 3.4427248182473704,
        noseTilt: 0.24739541276358065,
        lineUpShare: 0.3125810401048511,
        liftBand: 1.4935532775707543,
        holeSpeed: 2.447727281274274,
    },
};

describe("the flight course flown", () => {
    it.each(builtCourses)(
        "lets a careful script fly %s clean, the newcomer's where it holds its line",
        (id) => {
            const run = flyCourse(
                courseLayouts[id],
                carefulStyles[id] ?? newcomer,
                { limitSeconds: newcomerLimitSeconds[id] + 10 },
            );
            expect(
                run,
                `${id}: ${run.gatesPassed} rings, ${run.restarts} restarts, ${run.seconds.toFixed(2)} s`,
            ).toMatchObject({ isFinished: true, restarts: 0 });
            expect(run.seconds).toBeLessThanOrEqual(newcomerLimitSeconds[id]);
            //  The bars hold out: neither runs dry on a careful line.
            expect(run.leastLiftLeft).toBeGreaterThan(0);
            expect(run.leastBoostLeft).toBeGreaterThan(0);
        },
    );

    it.each(builtCourses)("earns three stars on %s's fastest line", (id) => {
        const run = flyCourse(courseLayouts[id], fastestStyles[id], {
            limitSeconds: courseLayouts[id].times.targetSeconds,
        });
        expect(run).toMatchObject({ isFinished: true, restarts: 0 });
        const { times } = courseLayouts[id];
        expect(countCourseStars(times, run.seconds)).toBe(3);
    });
});
