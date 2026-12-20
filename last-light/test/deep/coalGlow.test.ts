// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    createCoalGroundGlow,
    measureCoalGlow,
} from "../../src/deep/EmberCoalView";
import { coalGlow } from "../../src/forest/propMaterials";

//  A coal's checks show one strength on screen at every hour, held through
//  the frame's exposure by the engine's exposure weight, and the glow on
//  the ground round it is whole by night and dims by day, where the coal
//  itself lies.

describe("an ember coal's glow", () => {
    it("shows the same strength at noon as at night", () => {
        expect(measureCoalGlow(0).glow).toBe(measureCoalGlow(1).glow);
    });

    it("lays its ground glow whole by night", () => {
        const night = measureCoalGlow(1);
        expect(night.ground).toBeCloseTo(night.glow, 9);
    });

    it("draws its checks pure, so the Deep's night grade spares them", () => {
        //  The model's core, #ff8020 at linear blue 0.014, reads a display
        //  saturation of 0.87 under the grade's 0.95: a tenth of its blue
        //  reads 0.95, and its lip and wall more.
        const { r, g, b } = coalGlow.color;
        expect(b).toBeLessThanOrEqual(r / 10);
        expect(g).toBe(r);
    });

    it("lays its ground glow pure, so the Deep's night grade spares it", () => {
        //  #ff6a20's blue read a display saturation of 0.87, under the
        //  grade's 0.95.
        const glow = createCoalGroundGlow();
        expect(glow.color.b).toBe(0);
        expect(glow.color.r).toBeGreaterThan(glow.color.g * 4);
        glow.dispose();
    });

    it("throws no ground glow by day, and its whole by the lamp share at night", () => {
        const noon = measureCoalGlow(0);
        expect(noon.ground).toBe(0);
        expect(noon.glow).toBeGreaterThan(0);
        expect(measureCoalGlow(0.5).ground).toBeCloseTo(noon.glow / 2);
        expect(measureCoalGlow(1).ground).toBe(noon.glow);
    });
});
