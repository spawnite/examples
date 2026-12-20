// @vitest-environment node
import { describe, expect, it } from "vitest";
import { postClearMetres } from "../../src/home/rules";
import {
    homeEdgeLift,
    homeEdgeLook,
    buildingEdgeLook,
    layHomeEdge,
    readHomeEdge,
    readHomeEdgeFrameOpacity,
    readHomeEdgeOpacity,
} from "../../src/lantern/homeEdgeRead";
import { readLightRadius } from "../../src/lantern/lantern";

//  The line on the ground where a home's light ends, which its own members
//  see by day and nobody else does.

describe("the home's edge", () => {
    it("stands at the light's radius for the home's levels", () => {
        for (const level of [1, 3, 7] as const)
            expect(
                readHomeEdge({ members: ["ada"], level, playerId: "ada" })
                    ?.radius,
            ).toBe(readLightRadius(level));
    });

    it("shows to a member alone", () => {
        expect(
            readHomeEdge({ members: ["ada", "bo"], level: 2, playerId: "bo" }),
        ).not.toBeNull();
        expect(
            readHomeEdge({ members: ["ada"], level: 2, playerId: "cy" }),
        ).toBeNull();
        expect(
            readHomeEdge({ members: ["ada"], level: 2, playerId: "" }),
        ).toBeNull();
    });

    it("draws a few screen pixels wide, the same at every distance, never a band of ground", () => {
        const edge = readHomeEdge({
            members: ["ada"],
            level: 1,
            playerId: "ada",
        });
        expect(edge).not.toHaveProperty("width");
        expect(edge?.lineWidth).toBeGreaterThanOrEqual(1);
        expect(edge?.lineWidth).toBeLessThanOrEqual(3);
    });

    it("shows faint by day and none once the lamp throws its whole light", () => {
        const edge = readHomeEdge({
            members: ["ada"],
            level: 1,
            playerId: "ada",
        });
        const opacity = edge?.opacity ?? 0;
        expect(opacity).toBeGreaterThan(0);
        expect(opacity).toBeLessThan(0.6);
        expect(readHomeEdgeOpacity(opacity, 0)).toBe(opacity);
        expect(readHomeEdgeOpacity(opacity, 0.5)).toBeCloseTo(opacity / 2, 9);
        expect(readHomeEdgeOpacity(opacity, 1)).toBe(0);
    });

    it("shows at every hour while the home's light is out, with no pool's edge in its place", () => {
        const opacity = homeEdgeLook.opacity;
        expect(readHomeEdgeOpacity(opacity, 1, false)).toBe(opacity);
        expect(readHomeEdgeOpacity(opacity, 0, false)).toBe(opacity);
        //  Lit again at night, it gives way to the pool.
        expect(readHomeEdgeOpacity(opacity, 1, true)).toBe(0);
    });

    it("stays at its building look at every hour with the hammer out, and fades as at rest once it is away", () => {
        const at = { members: ["ada"], level: 2, playerId: "ada" } as const;
        const resting = readHomeEdge(at);
        const building = readHomeEdge({ ...at, isBuilding: true });
        if (!resting || !building) throw new Error("A member sees the edge.");
        for (const isPooled of [true, false])
            for (const lampShare of [0, 0.5, 1])
                expect(
                    readHomeEdgeFrameOpacity(building, lampShare, isPooled),
                ).toBe(building.opacity);
        expect(readHomeEdgeFrameOpacity(resting, 1, true)).toBe(0);
        expect(readHomeEdgeFrameOpacity(resting, 1, false)).toBe(
            resting.opacity,
        );
        expect(readHomeEdgeFrameOpacity(resting, 0.5, true)).toBeCloseTo(
            resting.opacity / 2,
            9,
        );
    });

    it("lies on the ground round the lantern, closed", () => {
        const points = layHomeEdge(
            { x: 10, y: 2, z: -4 },
            12,
            ({ x, z }) => x * 0.1 + z * 0.05,
        );
        expect(points[0]).toEqual(points[points.length - 1]);
        for (const [x, y, z] of points) {
            expect(Math.hypot(x, z)).toBeCloseTo(12, 9);
            expect(y + 2).toBeCloseTo(
                (10 + x) * 0.1 + (-4 + z) * 0.05 + homeEdgeLift,
                9,
            );
        }
    });

    it("brightens with the hammer out, and draws no ring at the post while nothing refuses", () => {
        const at = { members: ["ada"], level: 2, playerId: "ada" } as const;
        const resting = readHomeEdge(at);
        const building = readHomeEdge({ ...at, isBuilding: true });
        expect(resting?.postRing).toBeNull();
        expect(building?.radius).toBe(resting?.radius);
        expect(building?.opacity).toBeGreaterThan(resting?.opacity ?? 1);
        expect(building?.postRing).toBeNull();
    });

    it("rings the post in the refusal's red while the post is what refuses", () => {
        const refusing = readHomeEdge({
            members: ["ada"],
            level: 2,
            playerId: "ada",
            isBuilding: true,
            isRingRefusing: true,
        });
        expect(refusing?.postRing?.radius).toBe(postClearMetres);
        expect(refusing?.postRing?.color).toBe(
            buildingEdgeLook.refusingRing.color,
        );
        //  Still the building edge's opacity at night.
        expect(refusing && readHomeEdgeFrameOpacity(refusing, 1, true)).toBe(
            refusing?.opacity,
        );
    });
});
