// @vitest-environment node
import { describe, expect, it } from "vitest";
import { CourseId, LessonId } from "../../src/practice/activity";
import { DrillKind } from "../../src/practice/drillKind";
import {
    dropRetiredCourses,
    dropRetiredDrills,
    newPracticeProgress,
    Onboarding,
    savedProgressSchema,
} from "../../src/practice/progress";

//  The saved progress's steps: to version 2, the court's six circuits,
//  which no build flies, leave a version 1 record, and to version 3 a last
//  drill no build has, the set drill, leaves a version 2 record. Everything
//  else stays. The room's load of each kind of record is in
//  test/settings/playerSettings.test.ts.

const bay = {
    [CourseId.BayFirstFlight]: { isCleared: true, bestTicks: 560 },
    [CourseId.BaySteps]: { isCleared: false, bestTicks: null },
};
const indoor = {
    "first-flight": { isCleared: true, bestTicks: 300 },
    steps: { isCleared: true, bestTicks: 400 },
    hairpin: { isCleared: true, bestTicks: 1180 },
    dive: { isCleared: false, bestTicks: null },
    weave: { isCleared: true, bestTicks: 900 },
    lighthouse: { isCleared: true, bestTicks: 1500 },
};
const rest = {
    onboarding: Onboarding.Done,
    clearedLessons: [LessonId.Serve],
    lastDrill: DrillKind.Hang,
};

describe("dropRetiredCourses", () => {
    it.each([
        {
            kept: "the bay's bests from a record with the court's",
            v1: { ...rest, courses: { ...indoor, ...bay } },
            v2: { ...rest, courses: bay },
        },
        {
            kept: "a record of the court's bests alone as no best",
            v1: { ...rest, courses: indoor },
            v2: { ...rest, courses: {} },
        },
        {
            kept: "a record of the bay's bests alone as it was",
            v1: { ...rest, courses: bay },
            v2: { ...rest, courses: bay },
        },
        {
            kept: "an empty record as it was",
            v1: newPracticeProgress(),
            v2: newPracticeProgress(),
        },
        {
            kept: "the reserved full flight's key",
            v1: {
                ...rest,
                courses: {
                    ...indoor,
                    [CourseId.FullFlight]: {
                        isCleared: false,
                        bestTicks: null,
                    },
                },
            },
            v2: {
                ...rest,
                courses: {
                    [CourseId.FullFlight]: {
                        isCleared: false,
                        bestTicks: null,
                    },
                },
            },
        },
    ])("keeps $kept", ({ v1, v2 }) => {
        expect(dropRetiredCourses(v1)).toEqual(v2);
    });

    it("leaves a key it does not retire for the schema to refuse", () => {
        const v1 = { ...rest, courses: { ...bay, moon: indoor.steps } };
        expect(dropRetiredCourses(v1)).toEqual(v1);
    });
});

describe("dropRetiredDrills", () => {
    it("clears a last drill no build has", () => {
        const v2 = { ...rest, lastDrill: "set", courses: bay };
        expect(dropRetiredDrills(v2)).toEqual({
            ...rest,
            lastDrill: null,
            courses: bay,
        });
    });

    it.each([DrillKind.Hang, null])("keeps the last drill %s", (lastDrill) => {
        const v2 = { ...rest, lastDrill, courses: bay };
        expect(dropRetiredDrills(v2)).toEqual(v2);
    });

    it("leaves a drill it does not retire for the schema to refuse", () => {
        const v2 = { ...rest, lastDrill: "moon", courses: bay };
        expect(dropRetiredDrills(v2)).toEqual(v2);
        expect(savedProgressSchema.safeParse(v2).success).toBe(false);
    });
});

describe("the saved progress", () => {
    it("reads a version 2 record of the bay's bests", () => {
        expect(
            savedProgressSchema.safeParse({ ...rest, courses: bay }).success,
        ).toBe(true);
    });

    it.each([CourseId.BayPierRun, CourseId.BayShoreline, CourseId.BayGrandLap])(
        "reads a record holding a best on %s, an id added after it",
        (id) => {
            const saved = {
                ...rest,
                courses: { ...bay, [id]: { isCleared: true, bestTicks: 2400 } },
            };
            expect(savedProgressSchema.safeParse(saved).success).toBe(true);
            //  And the version step keeps it.
            expect(dropRetiredCourses(saved)).toEqual(saved);
        },
    );

    it("refuses a version 3 record whose last drill is the set drill", () => {
        const saved = { ...rest, lastDrill: "set", courses: bay };
        expect(savedProgressSchema.safeParse(saved).success).toBe(false);
    });

    it.each(["hairpin", "moon"])(
        "refuses a version 2 record holding the course key %s",
        (key) => {
            const saved = { ...rest, courses: { ...bay, [key]: indoor.steps } };
            expect(savedProgressSchema.safeParse(saved).success).toBe(false);
        },
    );
});
