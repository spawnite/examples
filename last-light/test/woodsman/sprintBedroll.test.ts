// @vitest-environment node
import { describe, expect, it } from "vitest";
import { ArmPart, Carry, measurePassThrough, Target } from "./passThrough";
import { findMissingReads } from "./passThroughBaseline";

//  The sprint's chest twists about 26 degrees each way, which carries each
//  upper arm back past the pack's top corners. The bedroll's ends stand
//  there, flush with the body's sides: past them, they took the shoulder's
//  half of the arm under the roll's end, 1.9 cm empty-handed and 2.6 cm
//  with the revolver, read 2026-12-05.

/** Metres the shoulder's half of an arm may pass into the pack: a brush
 *  of the roll's cloth, no part showing through it. */
const mostDepth = 0.005;

describe("the keeper's sprint under the pack's bedroll", () => {
    it("carries both upper arms past the bedroll's ends, empty-handed and with the revolver", async () => {
        const cases = [{ clip: "run", state: "sprinting" as const }];
        const carries = [Carry.Empty, Carry.Revolver];
        const reads = await measurePassThrough({
            cases,
            carries,
            frameSeconds: 1 / 30,
        });
        //  A row a frame missed is left out, and would read as no depth.
        expect(findMissingReads(reads, cases, carries)).toEqual([]);
        const shoulders = reads.filter(
            (read) =>
                read.part === ArmPart.Shoulder && read.target === Target.Pack,
        );
        const deepest = Math.max(0, ...shoulders.map((read) => read.depth));
        expect(deepest).toBeLessThan(mostDepth);
    }, 600_000);
});
