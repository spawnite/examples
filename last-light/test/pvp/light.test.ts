// @vitest-environment node
import { describe, expect, it } from "vitest";
import { measureLength } from "@spawnite/engine/core";
import type { LanternLight } from "../../src/night/lanterns";
import {
    findHoldPoint,
    findNearestUnlit,
    isInLights,
    measureToSegment,
} from "../../src/pvp/light";

//  The nearest ground no claim's light holds, which the hold stands a
//  marked character on: out of one light, and out of two that overlap.

/** A level-1 light, 12 m round `x`, `z`. */
function light(x: number, z: number) {
    return { x, z, radius: 12 } as LanternLight;
}

describe("the nearest unlit ground", () => {
    it("answers none for a point no light holds", () => {
        expect(findNearestUnlit([light(0, 0)], 13, 0, 0.02)).toBeNull();
    });

    it("stands a point inside one light straight out past its rim", () => {
        const out = findNearestUnlit([light(0, 0)], 0, 11, 0.02);
        expect(out?.x).toBeCloseTo(0, 6);
        expect(out?.z).toBeCloseTo(12.02, 6);
    });

    it("stands a point where two lights overlap where their rims cross, outside both", () => {
        const lights = [light(0, 0), light(20, 0)];
        const out = findNearestUnlit(lights, 10, 6, 0.02);
        if (!out) throw new Error("No way out.");
        //  The rims, grown by the margin, cross at (10, 6.67).
        expect(out.x).toBeCloseTo(10, 6);
        expect(out.z).toBeCloseTo(Math.sqrt(12.02 * 12.02 - 100), 6);
        for (const each of lights)
            expect(
                measureLength(out.x - each.x, out.z - each.z),
            ).toBeGreaterThanOrEqual(12);
    });

    it("finds a way out where a narrow gap leaves less than the margin between two lights", () => {
        //  0.01 m of unlit ground between two lights: the way out stands
        //  where the two rims, grown by the margin, cross.
        const lights = [light(0, 0), light(24.01, 0)];
        const out = findNearestUnlit(lights, 11.8383, 0, 0.02);
        if (!out) throw new Error("No way out.");
        for (const each of lights)
            expect(
                measureLength(out.x - each.x, out.z - each.z),
            ).toBeGreaterThanOrEqual(12.02 - 1e-6);
    });

    it("counts the rim as lit, as healing does", () => {
        expect(isInLights([light(0, 0)], 12, 0)).toBe(true);
        expect(isInLights([light(0, 0)], 11.999, 0)).toBe(true);
        expect(isInLights([light(0, 0)], 12.001, 0)).toBe(false);
    });

    it("holds a move on the side it came in by: sliding along the rim short of the middle, stopping where it entered past it", () => {
        const one = [light(0, 0)];
        //  Short of the middle, it slides to the rim point nearest its end.
        const slid = findHoldPoint(
            one,
            { x: -2, z: -12.5 },
            { x: 1, z: -11.5 },
            0.02,
        );
        expect(slid?.z).toBeLessThan(-11.9);
        expect(slid?.x).toBeGreaterThan(0.5);
        //  Past the middle, it stops where it came in, not on the far rim.
        const stopped = findHoldPoint(
            one,
            { x: 0, z: -12.5 },
            { x: 0, z: 4 },
            0.02,
        );
        expect(stopped?.x).toBeCloseTo(0, 6);
        expect(stopped?.z).toBeCloseTo(-12.02, 6);
    });

    it("stops a move that crosses a light whole, or two that overlap, where it entered", () => {
        const one = [light(0, 0)];
        for (const to of [
            { x: 0, z: 13 },
            { x: 0, z: 40 },
        ]) {
            const held = findHoldPoint(one, { x: 0, z: -12.5 }, to, 0.02);
            expect(held?.x).toBeCloseTo(0, 6);
            expect(held?.z).toBeCloseTo(-12.02, 6);
        }
        const two = [light(0, 0), light(20, 0)];
        const held = findHoldPoint(
            two,
            { x: -12.5, z: 0 },
            { x: 40, z: 0 },
            0.02,
        );
        expect(held?.x).toBeCloseTo(-12.02, 6);
        expect(held?.z).toBeCloseTo(0, 6);
    });

    it("measures a light's distance to the whole move, so a light the move crosses far from either end counts", () => {
        //  The middle of a 100 m move passes 3 m from the light.
        expect(
            measureToSegment({ x: 0, z: 3 }, { x: -50, z: 0 }, { x: 50, z: 0 }),
        ).toBeCloseTo(3, 6);
        expect(
            measureToSegment(
                { x: 60, z: 0 },
                { x: -50, z: 0 },
                { x: 50, z: 0 },
            ),
        ).toBeCloseTo(10, 6);
    });
});
