// @vitest-environment node
import { describe, expect, it } from "vitest";
import { CourseId } from "../../src/practice/activity";
import { builtCourses, courseLayouts } from "../../src/practice/courses";
import { readCourseStartLine } from "../../src/practice/courseWords";

//  The start card's line under the circuit's name: the route, where it
//  ends and what restarts it, in at most two rows of the hint plate.

/** About what two rows of the hint plate hold at its body size. */
const twoRows = 84;

describe("readCourseStartLine", () => {
    it.each(builtCourses)(
        "names %s's rings, its finish and its restart in two rows",
        (id) => {
            const rings = courseLayouts[id].gates.length;
            const line = readCourseStartLine(id, { isSandRestart: true });
            expect(line).toContain(`${rings} rings`);
            expect(line).toMatch(/land/i);
            expect(line).toMatch(/restarts/);
            expect(line.length).toBeLessThanOrEqual(twoRows);
        },
    );

    it.each([
        [CourseId.BayFirstFlight, "Land on the pontoon to finish."],
        [CourseId.BaySteps, "Land on the high deck to finish."],
        [CourseId.BayLongReach, "Land by the wheel to finish."],
    ] as const)("names %s's own end deck", (id, finish) => {
        for (const isSandRestart of [true, false])
            expect(readCourseStartLine(id, { isSandRestart })).toContain(
                finish,
            );
    });

    it("leaves the sand's restart out where it is off", () => {
        const [first] = builtCourses;
        expect(
            readCourseStartLine(first, { isSandRestart: false }),
        ).not.toMatch(/restarts/);
    });
});
