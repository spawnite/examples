// @vitest-environment node
import { describe, expect, it } from "vitest";
import { CourseId } from "../../../src/practice/activity";
import {
    measureCourseFloor,
    readPlatformBox,
} from "../../../src/practice/courseGround";
import { builtCourses, courseLayouts } from "../../../src/practice/courses";
import { seaLevel } from "../../../src/arena/coast";
import {
    deckPostSpacing,
    deckLampHeight,
    readDeckLamps,
    readDeckPosts,
    readDeckSkirt,
    readDrawnDecks,
    readNextDeck,
    readPadCues,
} from "../../../src/views/practice/courseDecks";

describe("the course's decks as drawn", () => {
    it("draws a deck the circuit starts and ends on once", () => {
        const lap = courseLayouts[CourseId.BayGrandLap];
        expect(readDrawnDecks(lap)).toEqual([lap.startPad]);
    });

    it("draws the next circuit's deck from the start, so the player sees where the course goes on", () => {
        const steps = courseLayouts[CourseId.BaySteps];
        const reach = courseLayouts[CourseId.BayLongReach];
        expect(readDrawnDecks(steps)).toEqual([
            steps.startPad,
            steps.endPad,
            reach.endPad,
        ]);
    });

    it("trims the next circuit's deck where it stands apart from this circuit's own", () => {
        const flight = courseLayouts[CourseId.BayFirstFlight];
        expect(readNextDeck(flight)).toBe(flight.nextPad);
        //  Shoreline ends on the beach deck the grand lap ends on too, and
        //  the grand lap has no next circuit.
        expect(readNextDeck(courseLayouts[CourseId.BayShoreline])).toBeNull();
        expect(readNextDeck(courseLayouts[CourseId.BayGrandLap])).toBeNull();
    });

    it("shows the start's arrows only while the clock waits, and a shared deck's finish once the landing is the one to take", () => {
        const lap = courseLayouts[CourseId.BayGrandLap];
        const rings = lap.gates.length;
        expect(readPadCues(lap, 0, true)).toEqual({ start: true, end: false });
        expect(readPadCues(lap, 0, false)).toEqual({
            start: false,
            end: false,
        });
        expect(readPadCues(lap, rings - 1, false)).toEqual({
            start: false,
            end: false,
        });
        expect(readPadCues(lap, rings, false)).toEqual({
            start: false,
            end: true,
        });
        const steps = courseLayouts[CourseId.BaySteps];
        expect(readPadCues(steps, 0, true)).toEqual({ start: true, end: true });
        expect(readPadCues(steps, 1, false)).toEqual({
            start: false,
            end: true,
        });
    });

    it.each(builtCourses)(
        "dresses every solid side of %s's decks down past the water or the ground",
        (id) => {
            for (const pad of readDrawnDecks(courseLayouts[id])) {
                const box = readPlatformBox(pad);
                const skirt = readDeckSkirt(pad);
                expect(skirt.top).toBe(box.max[1]);
                const [x, , z] = pad.center;
                const [w, d] = pad.size;
                const lowest = Math.min(
                    seaLevel,
                    ...[-1, 1].flatMap((sx) =>
                        [-1, 1].map((sz) =>
                            measureCourseFloor(
                                x + (sx * w) / 2,
                                z + (sz * d) / 2,
                            ),
                        ),
                    ),
                );
                expect(skirt.bottom).toBeLessThan(lowest);
            }
        },
    );

    it.each(builtCourses)(
        "stands %s's posts on its decks' sides, a corner on each, at most the spacing apart",
        (id) => {
            for (const pad of readDrawnDecks(courseLayouts[id])) {
                const posts = readDeckPosts(pad);
                const [cx, , cz] = pad.center;
                const [w, d] = pad.size;
                for (const [x, z] of posts) {
                    const onSide =
                        Math.abs(Math.abs(x - cx) - w / 2) < 1e-9 ||
                        Math.abs(Math.abs(z - cz) - d / 2) < 1e-9;
                    expect(onSide).toBe(true);
                }
                for (const [sx, sz] of [
                    [-1, -1],
                    [-1, 1],
                    [1, -1],
                    [1, 1],
                ])
                    expect(posts).toContainEqual([
                        cx + (sx * w) / 2,
                        cz + (sz * d) / 2,
                    ]);
                //  Along each side, corner to corner, no two posts farther
                //  apart than the spacing.
                const sides = [
                    {
                        fixed: 1,
                        at: cz - d / 2,
                        along: 0,
                        from: cx - w / 2,
                        to: cx + w / 2,
                    },
                    {
                        fixed: 1,
                        at: cz + d / 2,
                        along: 0,
                        from: cx - w / 2,
                        to: cx + w / 2,
                    },
                    {
                        fixed: 0,
                        at: cx - w / 2,
                        along: 1,
                        from: cz - d / 2,
                        to: cz + d / 2,
                    },
                    {
                        fixed: 0,
                        at: cx + w / 2,
                        along: 1,
                        from: cz - d / 2,
                        to: cz + d / 2,
                    },
                ] as const;
                for (const side of sides) {
                    const stops = posts
                        .filter(
                            (post) =>
                                Math.abs(post[side.fixed] - side.at) < 1e-9,
                        )
                        .map((post) => post[side.along])
                        .sort((first, second) => first - second);
                    expect(stops[0]).toBeCloseTo(side.from, 9);
                    expect(stops.at(-1)).toBeCloseTo(side.to, 9);
                    for (let index = 1; index < stops.length; index++) {
                        //  Each post once: a corner or a post twice leaves
                        //  a gap of nothing.
                        const gap = stops[index] - stops[index - 1];
                        expect(gap).toBeGreaterThan(0.5);
                        expect(gap).toBeLessThanOrEqual(deckPostSpacing + 1e-9);
                    }
                }
            }
        },
    );
});

describe("the landing deck's lamps", () => {
    it("stands a lamp over each corner of the deck's top", () => {
        for (const id of builtCourses) {
            const pad = courseLayouts[id].endPad;
            const [x, y, z] = pad.center;
            const [width, depth] = pad.size;
            const lamps = readDeckLamps(pad);
            expect(lamps).toHaveLength(4);
            for (const [lx, ly, lz] of lamps) {
                expect(Math.abs(Math.abs(lx - x) - width / 2)).toBeLessThan(
                    0.01,
                );
                expect(Math.abs(Math.abs(lz - z) - depth / 2)).toBeLessThan(
                    0.01,
                );
                expect(ly).toBeCloseTo(y + deckLampHeight, 6);
            }
            //  One at each corner, none twice.
            const keys = new Set(lamps.map(([lx, , lz]) => `${lx},${lz}`));
            expect(keys.size).toBe(4);
        }
    });
});
