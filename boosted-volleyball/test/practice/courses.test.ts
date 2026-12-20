// @vitest-environment node
import { describe, expect, it } from "vitest";
import { measureLength } from "@spawnite/engine/core";
import { readArenaNumbers } from "../../src/arena/dimensions";
import { buildOpenSurface } from "../../src/arena/surface";
import { findCourseBlock } from "../../src/practice/courseFit";
import { courseGround } from "../../src/practice/courseGround";
import { CourseId } from "../../src/practice/activity";
import {
    builtCourses,
    courseLayouts,
    findCourse,
    readNextStar,
    findNextCourse,
    isCourseOpen,
    readCourseSpawn,
    type BuiltCourseId,
} from "../../src/practice/courses";
import { tuningDefaults } from "../../src/tuning/defaults";

const surface = buildOpenSurface(
    readArenaNumbers(tuningDefaults),
    courseGround,
);

/** A circuit's length from its start deck through its rings to its end
 *  deck, metres. */
function measureRoute(layout: (typeof courseLayouts)[BuiltCourseId]) {
    const points = [
        layout.startPad.center,
        ...layout.gates.map((gate) => gate.center),
        layout.endPad.center,
    ];
    let length = 0;
    for (let index = 1; index < points.length; index++) {
        const [ax, ay, az] = points[index - 1];
        const [bx, by, bz] = points[index];
        length += measureLength(bx - ax, by - ay, bz - az);
    }
    return length;
}

describe("the flight course's layouts", () => {
    it("builds the six outdoor circuits, the last a lap back to its own deck, the full flight reserved", () => {
        expect(builtCourses).toEqual([
            CourseId.BayFirstFlight,
            CourseId.BaySteps,
            CourseId.BayLongReach,
            CourseId.BayPierRun,
            CourseId.BayShoreline,
            CourseId.BayGrandLap,
        ]);
        expect(findCourse(CourseId.FullFlight)).toBeNull();
        const lap = courseLayouts[CourseId.BayGrandLap];
        expect(lap.endPad.center).toEqual(lap.startPad.center);
        //  The longest, in rings and in length.
        const lengths = builtCourses.map((id) =>
            measureRoute(courseLayouts[id]),
        );
        expect(Math.max(...lengths)).toBe(lengths.at(-1));
        expect(lap.gates.length).toBe(
            Math.max(
                ...builtCourses.map((id) => courseLayouts[id].gates.length),
            ),
        );
        //  Mixed spacing: the long reach's open legs and its tight run.
        const legs = courseLayouts[CourseId.BayLongReach].gates
            .slice(1)
            .map((gate, index, rest) => {
                const before = (
                    rest[index - 1] ??
                    courseLayouts[CourseId.BayLongReach].gates[0]
                ).center;
                return measureLength(
                    gate.center[0] - before[0],
                    gate.center[1] - before[1],
                    gate.center[2] - before[2],
                );
            });
        expect(Math.max(...legs)).toBeGreaterThan(60);
        expect(Math.min(...legs)).toBeLessThan(13);
    });

    it("starts each circuit on the pad the one before it ends on", () => {
        for (const [index, id] of builtCourses.entries()) {
            const next = builtCourses[index + 1];
            expect(findNextCourse(id)).toBe(next ?? null);
            if (!next) continue;
            const { endPad } = courseLayouts[id];
            const { startPad } = courseLayouts[next];
            expect(startPad.center).toEqual(endPad.center);
            expect(startPad.size).toEqual(endPad.size);
        }
    });

    it.each(builtCourses)(
        "keeps every ring of %s clear of the ground and its pads on their decks",
        (id) => {
            const layout = courseLayouts[id];
            for (const gate of layout.gates)
                expect(measureLength(...gate.normal)).toBeCloseTo(1, 6);
            expect(findCourseBlock(layout, surface)).toBeNull();
        },
    );

    it("finds a circuit a larger arena grows into", () => {
        const large = buildOpenSurface(
            readArenaNumbers({ ...tuningDefaults, arenaWidth: 90 }),
            courseGround,
        );
        //  First flight with its start deck on the beach by the court's
        //  corner, where a wider floor reaches it.
        const layout = courseLayouts[CourseId.BayFirstFlight];
        const nearCourt = {
            ...layout,
            startPad: { ...layout.startPad, center: [-40, 1, -38] as const },
        };
        expect(findCourseBlock(nearCourt, large)).not.toBeNull();
    });

    it.each(builtCourses)("leaves %s clear of the largest arena", (id) => {
        const largest = buildOpenSurface(
            readArenaNumbers({
                ...tuningDefaults,
                arenaLength: 110,
                arenaWidth: 90,
            }),
            courseGround,
        );
        expect(findCourseBlock(courseLayouts[id], largest)).toBeNull();
    });

    it.each(builtCourses)("starts the car on %s's start pad", (id) => {
        const layout = courseLayouts[id];
        const spawn = readCourseSpawn(layout);
        const { center, size } = layout.startPad;
        expect(Math.abs(spawn.x - center[0])).toBeLessThan(size[0] / 2);
        expect(Math.abs(spawn.z - center[2])).toBeLessThan(size[1] / 2);
        expect(spawn.y).toBe(center[1]);
        //  It faces into the pad, toward the first ring.
        const first = layout.gates[0].center;
        const facing = [-Math.sin(spawn.yaw), -Math.cos(spawn.yaw)];
        const toRing = [first[0] - spawn.x, first[2] - spawn.z];
        expect(facing[0] * toRing[0] + facing[1] * toRing[1]).toBeGreaterThan(
            0,
        );
    });
});

describe("isCourseOpen", () => {
    it("opens only the first circuit to a newcomer", () => {
        expect(builtCourses.map((id) => isCourseOpen(id, {}))).toEqual(
            builtCourses.map((_, index) => index === 0),
        );
    });

    it("opens each circuit once the one before it is cleared", () => {
        const courses = {
            [CourseId.BayFirstFlight]: { isCleared: true, bestTicks: 1200 },
            [CourseId.BaySteps]: { isCleared: true, bestTicks: 1500 },
        };
        expect(builtCourses.map((id) => isCourseOpen(id, courses))).toEqual(
            builtCourses.map((_, index) => index <= 2),
        );
    });

    it("opens the pier run, the shoreline and the grand lap in turn, each after the one before it", () => {
        const cleared = { isCleared: true, bestTicks: 3000 };
        expect(
            isCourseOpen(CourseId.BayPierRun, {
                [CourseId.BayLongReach]: cleared,
            }),
        ).toBe(true);
        expect(
            isCourseOpen(CourseId.BayShoreline, {
                [CourseId.BayLongReach]: cleared,
            }),
        ).toBe(false);
        expect(
            isCourseOpen(CourseId.BayGrandLap, {
                [CourseId.BayShoreline]: cleared,
            }),
        ).toBe(true);
        expect(
            isCourseOpen(CourseId.BayGrandLap, {
                [CourseId.BayPierRun]: cleared,
            }),
        ).toBe(false);
        expect(findNextCourse(CourseId.BayGrandLap)).toBeNull();
    });

    it("keeps a circuit flown before open whatever the one before it", () => {
        expect(
            isCourseOpen(CourseId.BayLongReach, {
                [CourseId.BayLongReach]: { isCleared: true, bestTicks: 1800 },
            }),
        ).toBe(true);
    });

    //  A restored record or a recording made before the court's circuits
    //  left can still hold one of their ids: every read of an id goes
    //  through these, and finds nothing for it.
    it.each([
        "first-flight",
        "steps",
        "hairpin",
        "dive",
        "weave",
        "lighthouse",
    ])(
        "finds no layout, place or opening for the court's retired %s",
        (retired) => {
            const id = retired as CourseId;
            expect(findCourse(id)).toBeNull();
            expect(findNextCourse(id)).toBeNull();
            expect(
                isCourseOpen(id, { [id]: { isCleared: true, bestTicks: 1 } }),
            ).toBe(false);
        },
    );

    it("opens no circuit the course does not build", () => {
        expect(isCourseOpen(CourseId.FullFlight, {})).toBe(false);
    });
});

describe("readNextStar", () => {
    const times = { targetSeconds: 10, topSeconds: 6 };
    it.each([
        { seconds: 12, next: { stars: 2, seconds: 10 } },
        { seconds: 8, next: { stars: 3, seconds: 6 } },
        { seconds: 5, next: null },
    ])("after $seconds s, names $next", ({ seconds, next }) => {
        expect(readNextStar(times, seconds)).toEqual(next);
    });
});
