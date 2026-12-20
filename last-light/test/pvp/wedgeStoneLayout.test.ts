// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    isInWedge,
    listWedgeEdges,
    readDepthPastLine,
    wedgeSetback,
} from "../../src/gathering/bands";
import {
    designMapValley,
    designValley,
    forestEdgeValley,
} from "../../src/lantern/valley";
import {
    listWedgeStones,
    wedgeStoneSpacing,
} from "../../src/pvp/wedgeStoneLayout";

//  The wedge's line of stones: one every few metres along each edge that
//  runs through the dark, from the wedge's setback past the line to the
//  map's side.

describe("the wedge's line of stones", () => {
    it("starts at the setback and ends at the playable rim on both valley seams", () => {
        const valley = designMapValley;
        const stones = listWedgeStones(valley);
        const [south, north] = valley.wedgeBearings;
        const square = listWedgeStones({ ...valley, radius: undefined });
        expect(square).toHaveLength(294);
        expect(stones).toHaveLength(220);
        const inner =
            (designValley.lineRadius + designValley.wedgeSetback) *
            valley.scale;
        const rim = valley.radius!;
        for (const bearing of [south, north]) {
            const dx = Math.cos(bearing);
            const dz = Math.sin(bearing);
            const distances = stones.flatMap((stone) => {
                const x = stone.x - valley.pine.x;
                const z = stone.z - valley.pine.z;
                return Math.abs(dx * z - dz * x) < 1 ? [dx * x + dz * z] : [];
            });
            expect(distances).toHaveLength(110);
            expect(Math.min(...distances)).toBeGreaterThan(inner);
            expect(Math.min(...distances)).toBeLessThan(
                inner + wedgeStoneSpacing,
            );
            expect(Math.max(...distances)).toBeGreaterThan(
                rim - wedgeStoneSpacing,
            );
            expect(Math.max(...distances)).toBeLessThan(rim);
        }
    });

    it("stands along the edge in the dark, a few metres apart, from just past the setback to the map's side", () => {
        const stones = listWedgeStones(forestEdgeValley);
        const [edge] = listWedgeEdges(forestEdgeValley);
        const length = Math.hypot(
            edge.to.x - edge.from.x,
            edge.to.z - edge.from.z,
        );
        expect(stones.length).toBeGreaterThan(length / wedgeStoneSpacing - 2);
        //  The first stone stands within a spacing of the setback.
        expect(
            Math.min(...stones.map(({ x, z }) => readDepthPastLine(x, z))),
        ).toBeLessThan(wedgeSetback + wedgeStoneSpacing);
        for (const stone of stones) {
            expect(readDepthPastLine(stone.x, stone.z)).toBeGreaterThan(
                wedgeSetback,
            );
            //  Within a metre of the edge's own line.
            const across =
                (stone.x - edge.from.x) * Math.sin(edge.bearing) -
                (stone.z - edge.from.z) * Math.cos(edge.bearing);
            expect(Math.abs(across)).toBeLessThan(1);
            expect(Math.abs(stone.x)).toBeLessThan(forestEdgeValley.halfSize);
            expect(Math.abs(stone.z)).toBeLessThan(forestEdgeValley.halfSize);
        }
    });

    it("turns each stone's faces across the edge, so its seam faces either side", () => {
        const [edge] = listWedgeEdges(forestEdgeValley);
        for (const stone of listWedgeStones(forestEdgeValley)) {
            //  The file's +x, turned by the yaw, lies along the edge.
            const alongX = Math.cos(stone.yawRadians);
            const alongZ = -Math.sin(stone.yawRadians);
            const dot =
                alongX * Math.cos(edge.bearing) +
                alongZ * Math.sin(edge.bearing);
            expect(Math.abs(dot)).toBeGreaterThan(0.95);
        }
    });

    it("leaves out a place the ground refuses", () => {
        const all = listWedgeStones(forestEdgeValley);
        const kept = listWedgeStones(forestEdgeValley, (x) => x > -250);
        expect(kept.length).toBeLessThan(all.length);
        expect(kept.every(({ x }) => x > -250)).toBe(true);
    });

    it("places the same stones on every load, half of them in the wedge's own ground", () => {
        expect(listWedgeStones(forestEdgeValley)).toEqual(
            listWedgeStones(forestEdgeValley),
        );
        const stones = listWedgeStones(forestEdgeValley);
        const inside = stones.filter(({ x, z }) => isInWedge(x, z)).length;
        expect(inside).toBeGreaterThan(0);
        expect(inside).toBeLessThan(stones.length);
    });
});
