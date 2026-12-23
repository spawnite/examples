// @vitest-environment node
import { holdTestTempo } from "../tempo";
import { describe, expect, it } from "vitest";
import { blinkLook, readBlinkTrail } from "../../../src/combat/views/Blink";
import {
    chainArcLook,
    readChainArc,
} from "../../../src/combat/views/ChainBolt";
import { readRimPoint } from "../../../src/combat/views/RuneCircle";

holdTestTempo();

describe("the chain bolt's drawn arc", () => {
    it("runs out from the last body to the next before it holds, so the chain reads as travelling", () => {
        expect(readChainArc(0).share).toBe(0);
        expect(readChainArc(chainArcLook.growSeconds / 2).share).toBeCloseTo(
            0.5,
        );
        expect(readChainArc(chainArcLook.growSeconds).share).toBe(1);
    });

    it("flickers through its frames and fades out by its end", () => {
        const frames = new Set(
            [0, 0.04, 0.08, 0.12].map((seconds) => readChainArc(seconds).frame),
        );
        expect(frames.size).toBeGreaterThan(1);
        expect(readChainArc(chainArcLook.growSeconds).opacity).toBe(1);
        expect(readChainArc(chainArcLook.seconds).opacity).toBe(0);
        expect(readChainArc(chainArcLook.seconds + 1).opacity).toBe(0);
    });
});

describe("the blink's trail", () => {
    it("fades in under a fifth of a second, then out by its end", () => {
        expect(readBlinkTrail(0)).toBe(0);
        expect(blinkLook.trailInSeconds).toBeLessThan(0.2);
        expect(readBlinkTrail(blinkLook.trailInSeconds)).toBe(1);
        expect(readBlinkTrail(blinkLook.trailSeconds)).toBe(0);
        expect(readBlinkTrail(-1)).toBe(0);
    });
});

describe("the rune circle's rim", () => {
    it("sets each point on the ground round the circle's edge", () => {
        const at = { x: 2, y: 1, z: -3 };
        const out = { x: 0, y: 0, z: 0 };
        for (let index = 0; index < 8; index += 1) {
            readRimPoint(at, { radius: 1.8, index, count: 8 }, out);
            expect(Math.hypot(out.x - at.x, out.z - at.z)).toBeCloseTo(1.8);
            expect(out.y).toBe(at.y);
        }
    });
});
