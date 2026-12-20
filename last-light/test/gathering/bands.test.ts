// @vitest-environment node
import { describe, expect, it } from "vitest";
import { MathUtils } from "three";
import {
    Band,
    isInValleyWedge,
    readYardWedgeSide,
    YardWedgeSide,
    isInWedge,
    listWedgeEdges,
    measureToValleyWedge,
    nameBand,
    readBand,
    readValleyBand,
    wedgeSetback,
} from "../../src/gathering/bands";
import { lineRadius, pinePosition } from "../../src/lantern/claims";
import {
    designMapValley,
    designValley,
    forestEdgeValley,
} from "../../src/lantern/valley";
import { pastLine, wedgeFromDegrees, wedgeToDegrees } from "../pastLine";
import { NodeKind } from "../../src/gathering/resources";
import { readSiteYield } from "../../src/gathering/nodes";
import { bandStarts } from "../../src/gathering/bands";

//  The wedge: a third of the dark's turn, from its setback past the line
//  outward, where player damage is on in a PvE world, read beside the
//  bands.

/** `pastLine`'s point as the reads' `x`, `z` arguments. */
function pointAt(degrees: number, past: number): [number, number] {
    const { x, z } = pastLine(degrees, past);
    return [x, z];
}

const fromDegrees = wedgeFromDegrees;
const toDegrees = wedgeToDegrees;

describe("the wedge", () => {
    it("holds the dark between its two bearings, from its setback outward", () => {
        const middle = (fromDegrees + toDegrees) / 2;
        expect(isInWedge(...pointAt(middle, wedgeSetback + 0.01))).toBe(true);
        expect(isInWedge(...pointAt(middle, 40))).toBe(true);
        expect(isInWedge(...pointAt(fromDegrees + 0.5, 30))).toBe(true);
        expect(isInWedge(...pointAt(toDegrees - 0.5, 30))).toBe(true);
    });

    it("stops at the line, so the bowl inside it is never the wedge", () => {
        const middle = (fromDegrees + toDegrees) / 2;
        expect(isInWedge(...pointAt(middle, 0))).toBe(false);
        expect(isInWedge(...pointAt(middle, -0.01))).toBe(false);
        expect(isInWedge(...pointAt(middle, -50))).toBe(false);
        expect(isInWedge(pinePosition.x, pinePosition.z)).toBe(false);
    });

    it("leaves the dark past either edge outside it", () => {
        expect(isInWedge(...pointAt(fromDegrees - 0.5, 30))).toBe(false);
        expect(isInWedge(...pointAt(toDegrees + 0.5, 30))).toBe(false);
        expect(isInWedge(...pointAt(toDegrees + 90, 30))).toBe(false);
        expect(readBand(...pointAt(toDegrees + 0.5, 30))).not.toBe(Band.Woods);
    });

    it("spans a third of a turn on every valley", () => {
        for (const valley of [forestEdgeValley, designMapValley]) {
            const [from, to] = valley.wedgeBearings;
            expect(MathUtils.radToDeg(to - from)).toBeCloseTo(120);
        }
    });

    it("reads the same zone north and south of due west on the valley", () => {
        for (const [degreesFromWest, inside] of [
            [0, true],
            [59, true],
            [61, false],
        ] as const) {
            for (const side of [-1, 1]) {
                const bearing = MathUtils.degToRad(
                    180 + side * degreesFromWest,
                );
                expect(
                    isInValleyWedge(
                        designMapValley,
                        900 * Math.cos(bearing),
                        900 * Math.sin(bearing),
                    ),
                    `${side * degreesFromWest}° from west`,
                ).toBe(inside);
            }
        }
    });

    it("begins 50 m past the line at the design's scale, 20 m on the forest edge, so the strip past the line is outside it", () => {
        expect(designValley.wedgeSetback).toBe(50);
        expect(wedgeSetback).toBeCloseTo(20);
        const middle = (fromDegrees + toDegrees) / 2;
        expect(isInWedge(...pointAt(middle, 10))).toBe(false);
        expect(isInWedge(...pointAt(middle, wedgeSetback - 0.01))).toBe(false);
        expect(isInWedge(...pointAt(middle, wedgeSetback + 0.01))).toBe(true);
        const [from, to] = designMapValley.wedgeBearings;
        const at = (metres: number) =>
            [
                Math.cos((from + to) / 2) * metres,
                Math.sin((from + to) / 2) * metres,
            ] as const;
        expect(isInValleyWedge(designMapValley, ...at(649))).toBe(false);
        expect(isInValleyWedge(designMapValley, ...at(651))).toBe(true);
    });

    it("reads a yard in the wedge clear of its open setback and up to touching its edges, and out of it only clear of them", () => {
        const wedge = (from: number, to: number) => ({
            ...designMapValley,
            pine: { x: 0, z: 0 },
            wedgeBearings: [from, to] as const,
        });
        const across = wedge((2 * Math.PI) / 3, (4 * Math.PI) / 3);
        for (const [x, side] of [
            [-640.99, YardWedgeSide.Out],
            [-641, YardWedgeSide.Edge],
            [-658.99, YardWedgeSide.Edge],
            [-659, YardWedgeSide.Edge],
            [-659.01, YardWedgeSide.In],
        ] as const)
            expect(
                readYardWedgeSide(across, { x, z: 0, radius: 9 }),
                `${x}`,
            ).toBe(side);
        const fromEdge = wedge(0, Math.PI / 2);
        const toEdge = wedge(-Math.PI / 2, 0);
        for (const [off, side] of [
            [-9.01, YardWedgeSide.Out],
            [-9, YardWedgeSide.Edge],
            [8.99, YardWedgeSide.Edge],
            [9, YardWedgeSide.In],
            [9.01, YardWedgeSide.In],
        ] as const) {
            expect(
                readYardWedgeSide(fromEdge, { x: 1000, z: off, radius: 9 }),
                `${off}`,
            ).toBe(side);
            expect(
                readYardWedgeSide(toEdge, { x: 1000, z: -off, radius: 9 }),
                `${off}`,
            ).toBe(side);
        }
    });

    it("leaves the forest edge's depth 4 corner, where the boss's grove stands, outside it", () => {
        //  The south-west corner holds the map's deepest dark.
        const corner: [number, number] = [
            -forestEdgeValley.halfSize + 5,
            -forestEdgeValley.halfSize + 5,
        ];
        expect(readBand(...corner)).toBe(Band.Fourth);
        expect(isInWedge(...corner)).toBe(false);
    });

    it("reads the design map's wedge at the design's own distances", () => {
        const [from, to] = designMapValley.wedgeBearings;
        const middle = (from + to) / 2;
        const at = (metres: number) =>
            [Math.cos(middle) * metres, Math.sin(middle) * metres] as const;
        expect(
            isInValleyWedge(
                designMapValley,
                ...at(designValley.lineRadius + designValley.wedgeSetback + 10),
            ),
        ).toBe(true);
        expect(
            isInValleyWedge(
                designMapValley,
                ...at(designValley.lineRadius - 10),
            ),
        ).toBe(false);
    });

    it("measures the metres to the forest edge's wedge from its own Pine, off the map's middle", () => {
        //  The wedge starts 260 m from the Pine at (60, 90): its 240 m line
        //  and 20 m setback, between 75 and 195 degrees.
        const from = (degrees: number, metres: number) => {
            const bearing = MathUtils.degToRad(degrees);
            return measureToValleyWedge(
                forestEdgeValley,
                60 + Math.cos(bearing) * metres,
                90 + Math.sin(bearing) * metres,
            );
        };
        expect(from(135, 300)).toBe(0);
        //  Short of the setback, between the bearings: the arc is nearest.
        expect(from(135, 250)).toBeCloseTo(10, 6);
        expect(from(0, 0)).toBeCloseTo(260, 6);
        //  Past the 195-degree edge: square to it.
        expect(from(205, 300)).toBeCloseTo(
            300 * Math.sin(MathUtils.degToRad(10)),
            6,
        );
        //  Behind the Pine, 120 degrees from either edge: its start.
        expect(from(315, 100)).toBeCloseTo(Math.sqrt(103_600), 6);
    });

    it("lists each edge in the dark from its setback to the map's side, and none where the line meets the side", () => {
        const edges = listWedgeEdges(forestEdgeValley);
        //  The north edge's bearing leaves the map inside the line, so no
        //  dark lies along it on the forest edge.
        expect(edges).toHaveLength(1);
        const [edge] = edges;
        expect(Math.hypot(edge.from.x - 60, edge.from.z - 90)).toBeCloseTo(
            lineRadius + wedgeSetback,
        );
        const half = forestEdgeValley.halfSize;
        expect(Math.max(Math.abs(edge.to.x), Math.abs(edge.to.z))).toBeCloseTo(
            half,
        );
        expect(edge.bearing).toBe(forestEdgeValley.wedgeBearings[1]);
        expect(listWedgeEdges(designMapValley)).toHaveLength(2);
    });

    it("ends both valley edges at its circular rim", () => {
        const edges = listWedgeEdges(designMapValley);
        expect(edges).toHaveLength(2);
        for (const { from, to } of edges) {
            expect(Math.hypot(from.x, from.z)).toBeCloseTo(650);
            expect(Math.hypot(to.x, to.z)).toBeCloseTo(1200);
        }
    });
});

describe("the depths on the design map", () => {
    it("starts depth 1 at the line, 600 m from the Pine, and depths 2, 3 and 4 at 750, 900 and 1,050 m", () => {
        //  East of the Pine, at the valley's own distances.
        const depthAt = (metres: number) =>
            readValleyBand(
                designMapValley,
                designMapValley.pine.x + metres,
                designMapValley.pine.z,
            );
        expect(
            [599, 601, 740, 749, 760, 890, 899, 910, 1040, 1049, 1060].map(
                depthAt,
            ),
        ).toEqual([
            Band.Woods,
            Band.First,
            Band.First,
            Band.First,
            Band.Second,
            Band.Second,
            Band.Second,
            Band.Third,
            Band.Third,
            Band.Third,
            Band.Fourth,
        ]);
        //  The line belongs to the woods, and each depth's start to it.
        expect([600, 750, 900, 1050].map(depthAt)).toEqual([
            Band.Woods,
            Band.Second,
            Band.Third,
            Band.Fourth,
        ]);
    });
});

describe("the depths' names", () => {
    it("names each depth of the Deep as the map does, and the woods none", () => {
        expect(nameBand(Band.First)).toBe("Deep 1");
        expect(nameBand(Band.Fourth)).toBe("Deep 4");
        expect(nameBand(Band.Woods)).toBeNull();
    });
});

describe("the ore by band", () => {
    it("pays an outcrop 16 inside the line, and 16, 32, 48 and 64 in the Deep's four bands", () => {
        //  A point 10 m into each band, along one bearing.
        const depths = [
            -100,
            10,
            bandStarts[Band.Second] + 10,
            bandStarts[Band.Third] + 10,
            bandStarts[Band.Fourth] + 10,
        ];
        const yields = depths.map((past) => {
            const [x, z] = pointAt(30, past);
            return readSiteYield({ kind: NodeKind.OreOutcrop, x, z });
        });
        expect(yields).toEqual([16, 16, 32, 48, 64]);
    });

    it("pays a sulfur vein 32 inside the line and in the first band, and 48, 64 and 80 in the three past it", () => {
        const depths = [
            -100,
            10,
            bandStarts[Band.Second] + 10,
            bandStarts[Band.Third] + 10,
            bandStarts[Band.Fourth] + 10,
        ];
        const yields = depths.map((past) => {
            const [x, z] = pointAt(30, past);
            return readSiteYield({ kind: NodeKind.SulfurVein, x, z });
        });
        expect(yields).toEqual([32, 32, 48, 64, 80]);
    });
});
