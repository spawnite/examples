// @vitest-environment node
import { describe, expect, it } from "vitest";
import { clipCeiling, clipKnee, createClipCurve } from "../../src/sound/clip";

//  The effects' last stage: a soft clip that leaves everything under its
//  knee as it is and rounds what passes it under the ceiling, so the
//  compressor's overshoot on a sharp attack never reaches full scale.

/** The curve's output at input `x`, from -1 to 1, read as the browser's
 *  wave shaper reads it, between the nearest two points. */
function shape(curve: Float32Array, x: number) {
    const at = ((x + 1) / 2) * (curve.length - 1);
    const below = Math.floor(at);
    const above = Math.min(below + 1, curve.length - 1);
    return curve[below] + (curve[above] - curve[below]) * (at - below);
}

describe("createClipCurve", () => {
    const curve = createClipCurve(4097);

    it.each([0, 0.25, 0.5, 0.8, clipKnee])(
        "leaves %f under the knee as it is, either way up",
        (x) => {
            expect(shape(curve, x)).toBeCloseTo(x, 4);
            expect(shape(curve, -x)).toBeCloseTo(-x, 4);
        },
    );

    it("holds the loudest input under the ceiling", () => {
        expect(Math.max(...curve)).toBeLessThanOrEqual(clipCeiling);
        expect(Math.min(...curve)).toBeGreaterThanOrEqual(-clipCeiling);
    });

    it("rises all the way, with no step at the knee", () => {
        const steps = curve.slice(1).map((y, index) => y - curve[index]);
        expect(Math.min(...steps)).toBeGreaterThan(0);
        expect(Math.max(...steps)).toBeLessThan(2 / (curve.length - 1) + 1e-6);
    });

    it("puts its knee 1.5 dB under full scale and its ceiling 0.3 dB under", () => {
        expect(20 * Math.log10(clipKnee)).toBeCloseTo(-1.5, 5);
        expect(20 * Math.log10(clipCeiling)).toBeCloseTo(-0.3, 5);
    });
});
