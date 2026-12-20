// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    readOpeningSpan,
    readOpeningSpans,
    readOpeningView,
    roundOpeningLeastSpan,
    squareOpeningSpans,
} from "../../src/map/mapOpening";
import { designMapValley, forestEdgeValley } from "../../src/lantern/valley";

//  The span the map opens at round the reader: wide enough for the home
//  and the nearest landmark, within a floor of 1,600 m and a ceiling of the
//  valley's whole circle, or the forest edge's own local view.

const valley = designMapValley;
const openingLeastSpan = roundOpeningLeastSpan;
const openingMostSpan = 2 * (designMapValley.radius ?? 0);

describe("the map's opening span", () => {
    it("takes in the home and the nearest landmark, with a margin", () => {
        const span = readOpeningSpan({
            valley,
            reader: { x: 100, z: 100 },
            home: { x: 100, z: 320 },
            landmarks: [
                { x: -550, z: 100 },
                { x: 900, z: 900 },
            ],
        });
        //  The landmark 650 m west is the farthest of the two kept: the
        //  view's half reaches past it.
        expect(span / 2).toBeGreaterThan(650);
        expect(span).toBeLessThan(2000);
    });

    it("takes in the place the player chose in place of the nearest landmark", () => {
        const near = {
            valley,
            reader: { x: 100, z: 100 },
            home: { x: 100, z: 320 },
            landmarks: [{ x: 60, z: 60 }],
        };
        expect(readOpeningSpan({ ...near, chosen: null })).toBe(
            openingLeastSpan,
        );
        const span = readOpeningSpan({ ...near, chosen: { x: 100, z: -620 } });
        expect(span / 2).toBeGreaterThan(720);
        expect(span).toBeLessThan(openingMostSpan);
    });

    it("opens 1,600 m across at least where both stand close", () => {
        expect(openingLeastSpan).toBe(1600);
        expect(
            readOpeningSpan({
                valley,
                reader: { x: 0, z: 0 },
                home: { x: 20, z: 10 },
                landmarks: [{ x: -30, z: 0 }],
            }),
        ).toBe(openingLeastSpan);
    });

    it("stops at the valley's whole circle, and reads with no home", () => {
        expect(readOpeningSpans(valley)).toEqual({
            least: openingLeastSpan,
            most: openingMostSpan,
        });
        expect(
            readOpeningSpan({
                valley,
                reader: { x: -1100, z: -1100 },
                home: null,
                landmarks: [{ x: 1100, z: 1100 }],
            }),
        ).toBe(openingMostSpan);
        expect(
            readOpeningSpan({
                valley,
                reader: { x: 0, z: 0 },
                home: null,
                landmarks: [],
            }),
        ).toBe(openingLeastSpan);
    });

    it("opens the square on its middle where only all of it takes in the home", () => {
        //  600 m across: on the reader at the west side, the home 425 m
        //  east would stand past the view's east edge.
        expect(
            readOpeningView({
                valley: forestEdgeValley,
                map: { span: 600, middle: { x: 0, z: 0 } },
                reader: { x: -275, z: -20 },
                home: { x: 150, z: -20 },
                landmarks: [],
            }),
        ).toEqual({
            span: 2 * forestEdgeValley.halfSize,
            center: { x: 0, z: 0 },
        });
    });

    it("opens on the reader, and on the valley's middle where only its whole circle takes in what it keeps", () => {
        const near = {
            valley,
            reader: { x: 100, z: 100 },
            home: { x: 100, z: 320 },
            landmarks: [{ x: 60, z: 60 }],
        };
        const map = { span: 2400, middle: { x: 0, z: 0 } };
        expect(readOpeningView({ ...near, map })).toEqual({
            span: openingLeastSpan,
            center: near.reader,
        });
        //  Far south at the rim, the home 1,660 m north: on the reader, the
        //  whole circle's view would end 40 m past the home's south.
        const far = readOpeningView({
            valley,
            map,
            reader: { x: 0, z: -1160 },
            home: { x: 0, z: 500 },
            landmarks: [],
        });
        expect(far).toEqual({ span: openingMostSpan, center: { x: 0, z: 0 } });
        for (const point of [
            { x: 0, z: -1160 },
            { x: 0, z: 500 },
        ])
            expect(Math.abs(point.z - far.center.z)).toBeLessThan(far.span / 2);
    });

    it("opens the forest edge's square map on a local view, 400 m across at least", () => {
        expect(readOpeningSpans(forestEdgeValley)).toBe(squareOpeningSpans);
        expect(
            readOpeningSpan({
                valley: forestEdgeValley,
                reader: { x: 0, z: 0 },
                home: { x: 20, z: 10 },
                landmarks: [{ x: -30, z: 0 }],
            }),
        ).toBe(400);
    });
});
