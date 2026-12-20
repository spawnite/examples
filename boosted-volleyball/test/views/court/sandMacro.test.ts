import { describe, expect, it } from "vitest";
import { buildSandMacroPixels } from "../../../src/views/court/sandMacro";

const size = 64;
const pixels = buildSandMacroPixels(size);
const at = (x: number, y: number, channel: number) =>
    pixels[(y * size + x) * 4 + channel] / 255;

describe("the sand's macro map", () => {
    it("tiles with no seam: each edge steps to the opposite edge no more than the steepest step inside the map", () => {
        for (const channel of [0, 1]) {
            let inside = 0;
            let across = 0;
            for (let y = 0; y < size - 1; y++) {
                for (let x = 0; x < size - 1; x++) {
                    inside = Math.max(
                        inside,
                        Math.abs(at(x + 1, y, channel) - at(x, y, channel)),
                        Math.abs(at(x, y + 1, channel) - at(x, y, channel)),
                    );
                }
            }
            for (let i = 0; i < size; i++) {
                across = Math.max(
                    across,
                    Math.abs(at(0, i, channel) - at(size - 1, i, channel)),
                    Math.abs(at(i, 0, channel) - at(i, size - 1, channel)),
                );
            }
            expect(across).toBeLessThanOrEqual(inside + 2 / 255);
        }
    });

    it("spans most of its range in both the patches and the streaks", () => {
        for (const channel of [0, 1]) {
            const values = Array.from({ length: size * size }, (_, i) =>
                at(i % size, Math.floor(i / size), channel),
            );
            expect(Math.max(...values) - Math.min(...values)).toBeGreaterThan(
                0.6,
            );
        }
    });

    it("keeps crest and lee in balance over the wind tile", () => {
        const side = 256;
        const sand = buildSandMacroPixels(side);
        let sum = 0;
        let dark = 0;
        let light = 0;
        for (let at = 2; at < sand.length; at += 4) {
            const relief = sand[at] / 255;
            sum += relief;
            if (relief < 0.25) dark++;
            if (relief > 0.75) light++;
        }
        const count = side * side;
        expect(sum / count).toBeCloseTo(0.5, 2);
        expect(dark / count).toBeGreaterThan(0.05);
        expect(light / count).toBeGreaterThan(0.05);
    });

    it("draws the streaks longer along the map's u than across it", () => {
        //  The mean step between neighbours: a streak changes slowly along
        //  its length and quickly across it.
        let alongU = 0;
        let alongV = 0;
        for (let y = 0; y < size - 1; y++) {
            for (let x = 0; x < size - 1; x++) {
                alongU += Math.abs(at(x + 1, y, 1) - at(x, y, 1));
                alongV += Math.abs(at(x, y + 1, 1) - at(x, y, 1));
            }
        }
        expect(alongV).toBeGreaterThan(alongU * 2);
    });
});
