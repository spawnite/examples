// @vitest-environment node
import { Vector3 } from "three";
import { ConvexHull } from "three/addons/math/ConvexHull.js";
import { expect, it } from "vitest";
import { defaultCharacterController } from "@spawnite/engine/core";
import { fallenLogCollider } from "../../src/forest/fallenLog";

//  The fallen log's prism: a flat crown a keeper stands on, and sides too
//  steep to walk, so he stands on the crown or comes off the log.

const points =
    fallenLogCollider !== false &&
    fallenLogCollider.shape.type === "convex-hull"
        ? (fallenLogCollider.shape.points ?? [])
        : [];
const corners: Vector3[] = [];
for (let at = 0; at < points.length; at += 3)
    corners.push(new Vector3().fromArray(points, at));
const faces = new ConvexHull().setFromPoints(corners).faces;

it("tops the log with a flat crown 0.37 m up and 0.18 m across", () => {
    const top = Math.max(...corners.map(({ y }) => y));
    const crown = corners.filter(({ y }) => y === top);
    expect(top).toBe(0.37);
    expect(crown.length).toBe(4);
    const across = crown.map(({ z }) => z);
    expect(Math.max(...across) - Math.min(...across)).toBeCloseTo(0.18, 6);
    //  One face of the hull lies flat along the crown.
    expect(faces.some(({ normal }) => normal.y > 1 - 1e-9)).toBe(true);
});

it("stands every upward side steeper than the walk's climb", () => {
    const climb = defaultCharacterController.maxSlopeRadians;
    const sides = faces.filter(
        ({ normal }) => normal.y > 0 && normal.y < 1 - 1e-9,
    );
    expect(sides.length).toBeGreaterThan(0);
    for (const { normal } of sides)
        expect(Math.acos(normal.y)).toBeGreaterThan(climb);
    //  59 degrees, from the crown's edge to the widest at the log's axis.
    expect(
        (Math.min(...sides.map(({ normal }) => Math.acos(normal.y))) * 180) /
            Math.PI,
    ).toBeCloseTo(58.7, 1);
});
