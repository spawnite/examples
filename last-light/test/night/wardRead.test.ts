// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    bodyClearReach,
    layRimPieces,
    measureBodyClear,
    rimInnerSpan,
} from "../../src/night/wardRead";

//  What a page places for a ward night's read: the rim's pieces on the
//  ground.

describe("the ward's rim", () => {
    it("lays its pieces on the ground round the rim, more round a wider light", () => {
        const slope = (x: number) => 0.2 * x;
        const pieces = layRimPieces(12, (x) => slope(x));
        expect(pieces.length).toBeGreaterThanOrEqual(24);
        expect(layRimPieces(24, () => 0).length).toBeGreaterThan(pieces.length);
        for (const { rim, inner } of pieces) {
            expect(Math.hypot(rim.x, rim.z)).toBeCloseTo(12, 5);
            expect(Math.hypot(inner.x, inner.z)).toBeCloseTo(
                12 - rimInnerSpan,
                5,
            );
            expect(rim.y).toBeCloseTo(slope(rim.x), 5);
            expect(inner.y).toBeCloseTo(slope(inner.x), 5);
        }
    });

    it("closes the ring: each piece ends where the next begins", () => {
        const pieces = layRimPieces(10, () => 0);
        for (let index = 0; index < pieces.length; index++) {
            const next = pieces[(index + 1) % pieces.length];
            expect(pieces[index].next.x).toBeCloseTo(next.rim.x, 5);
            expect(pieces[index].next.z).toBeCloseTo(next.rim.z, 5);
        }
    });

    it("lies at the post's height where the ground has not loaded", () => {
        for (const { rim } of layRimPieces(8, () => null))
            expect(rim.y).toBe(0);
    });
});

describe("the edge round a body", () => {
    it("keeps a tenth of its light at a body's feet and all of it past its reach", () => {
        expect(measureBodyClear(0)).toBeCloseTo(0.1, 5);
        expect(measureBodyClear(0.3)).toBeCloseTo(0.1, 5);
        expect(measureBodyClear(0.9)).toBeGreaterThan(0.1);
        expect(measureBodyClear(0.9)).toBeLessThan(1);
        expect(measureBodyClear(bodyClearReach)).toBe(1);
        expect(measureBodyClear(5)).toBe(1);
    });
});
