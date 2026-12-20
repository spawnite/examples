// @vitest-environment node
import { describe, expect, it } from "vitest";
import { MathUtils } from "three";
import { placePvpZoneLabel } from "../../src/map/pvpZoneLabel";
import {
    designMapValley,
    designValley,
    forestEdgeValley,
    type Valley,
} from "../../src/lantern/valley";

//  Where the map writes "PvP zone": inside the hatch and on the map's
//  drawn ground, a disc round the map's middle, on every valley.

/** The wedge's inner rim on `valley`. */
function readInner(valley: Valley) {
    return (designValley.lineRadius + designValley.wedgeSetback) * valley.scale;
}

/** The label's place on `valley`, as the map asks for it. */
function place(valley: Valley, bearings: Valley["wedgeBearings"]) {
    const inner = readInner(valley);
    return placePvpZoneLabel({
        pine: valley.pine,
        radius: inner + 70,
        minRadius: inner + 10,
        bearings,
        halfSize: valley.halfSize,
    });
}

/** Whether `point` stands on the drawn ground, 30 m inside its disc. */
function isOnGround(valley: Valley, point: { x: number; z: number }) {
    return Math.hypot(point.x, point.z) <= valley.halfSize - 30;
}

describe("the PvP zone's label", () => {
    it("stands inside the wedge, past its setback, on the drawn ground of every valley", () => {
        for (const valley of [forestEdgeValley, designMapValley]) {
            const point = place(valley, valley.wedgeBearings);
            expect(isOnGround(valley, point), `${valley.halfSize}`).toBe(true);
            const dx = point.x - valley.pine.x;
            const dz = point.z - valley.pine.z;
            const bearing =
                (MathUtils.radToDeg(Math.atan2(dz, dx)) + 360) % 360;
            const [from, to] = valley.wedgeBearings.map(MathUtils.radToDeg);
            expect(bearing).toBeGreaterThan(from);
            expect(bearing).toBeLessThan(to);
            expect(Math.hypot(dx, dz)).toBeGreaterThan(readInner(valley));
        }
    });

    it("keeps the wedge's middle bearing and 70 m past the rim where it fits", () => {
        const [from, to] = designMapValley.wedgeBearings;
        const radius = readInner(designMapValley) + 70;
        const point = place(designMapValley, designMapValley.wedgeBearings);
        expect(point.x).toBeCloseTo(Math.cos((from + to) / 2) * radius, 6);
        expect(point.z).toBeCloseTo(Math.sin((from + to) / 2) * radius, 6);
    });

    it("tries its least radius where the steps inward pass over the ground's edge", () => {
        const point = placePvpZoneLabel({
            pine: { x: 0, z: 0 },
            radius: 303,
            minRadius: 268,
            bearings: [0, Math.PI / 6],
            halfSize: 300,
        });
        expect(Math.hypot(point.x, point.z)).toBeCloseTo(268, 6);
    });

    it("steps inward toward the rim where no bearing fits at its radius", () => {
        const point = placePvpZoneLabel({
            pine: { x: 0, z: 0 },
            radius: 290,
            minRadius: 200,
            bearings: [0, Math.PI / 6],
            halfSize: 300,
        });
        const distance = Math.hypot(point.x, point.z);
        expect(distance).toBeLessThanOrEqual(270);
        expect(distance).toBeGreaterThanOrEqual(200);
    });
});
