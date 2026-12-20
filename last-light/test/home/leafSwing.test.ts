// @vitest-environment node
import { describe, expect, it } from "vitest";
import { leafOpenRadians, stepLeafAngle } from "../../src/home/leafSwing";

//  A door's or a gate's leaf swings to where it stands on a damped hinge:
//  fast at first, slowing into its stop, and never past it.

/** The leaf's angle after `seconds` of frames `delta` apart, from `from`. */
function swing(from: number, isOpen: boolean, seconds: number, delta = 1 / 60) {
    const angles = [from];
    for (let time = 0; time < seconds - 1e-9; time += delta)
        angles.push(stepLeafAngle(angles.at(-1)!, isOpen, delta));
    return angles;
}

describe("a leaf's swing", () => {
    it("opens most of the way in a quarter second and rests open within half a second", () => {
        const angles = swing(0, true, 0.5);
        const atQuarter = angles[Math.round(0.25 * 60)];
        expect(atQuarter).toBeGreaterThan(leafOpenRadians * 0.85);
        expect(atQuarter).toBeLessThan(leafOpenRadians);
        expect(angles.at(-1)).toBe(leafOpenRadians);
    });

    it("never swings past its stop, and slows as it nears it", () => {
        const angles = swing(0, true, 0.5);
        const steps = angles
            .slice(1)
            .map((angle, index) => angle - angles[index]);
        expect(Math.max(...angles)).toBeLessThanOrEqual(leafOpenRadians);
        expect(steps.every((step) => step >= 0)).toBe(true);
        expect(steps[1]).toBeGreaterThan(steps[10]);
    });

    it("shuts the same way back", () => {
        const angles = swing(leafOpenRadians, false, 0.5);
        expect(angles.at(-1)).toBe(0);
        expect(Math.min(...angles)).toBeGreaterThanOrEqual(0);
    });

    it("swings alike at 30 and 144 frames a second", () => {
        const slow = swing(0, true, 0.2, 1 / 30).at(-1)!;
        const fast = swing(0, true, 0.2, 1 / 144).at(-1)!;
        expect(Math.abs(slow - fast)).toBeLessThan(0.01);
    });
});
