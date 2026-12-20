import { PerspectiveCamera, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import {
    readLens,
    readScreenOutline,
    readScreenPoint,
    readScreenRadius,
    readOutlineBounds,
    readOutlineExtents,
    toViewSpace,
} from "../../../src/views/camera/screenProjection";

/** A camera at the origin looking down −z, 90° tall, 2:1 wide. */
function makeCamera() {
    const camera = new PerspectiveCamera(90, 2, 0.1, 100);
    camera.updateMatrixWorld();
    camera.updateProjectionMatrix();
    return camera;
}

const size = { width: 400, height: 200 };

describe("screen projection", () => {
    it.each([
        ["the middle", [0, 0, -5], { x: 200, y: 100, isBehind: false }],
        ["the right edge", [10, 0, -5], { x: 400, y: 100, isBehind: false }],
        ["the top edge", [0, 5, -5], { x: 200, y: 0, isBehind: false }],
        ["behind the eye", [0, 0, 5], { x: 200, y: 100, isBehind: true }],
    ])("places a point at %s in CSS pixels", (_, [x, y, z], expected) => {
        const point = readScreenPoint(new Vector3(x, y, z), makeCamera(), size);
        expect(point.x).toBeCloseTo(expected.x);
        expect(point.y).toBeCloseTo(expected.y);
        expect(point.isBehind).toBe(expected.isBehind);
    });

    it("gives a sphere's radius in pixels at its depth", () => {
        //  At 5 m, half the frame's height is 5 m, so 1 m is 20 px.
        const radius = readScreenRadius(
            new Vector3(0, 0, -5),
            1,
            makeCamera(),
            size,
        );
        expect(radius).toBeCloseTo(20);
    });

    it("gives a near sphere's outline, wider than its radius at its depth", () => {
        //  On the axis at 5 m, the outline is the tangent cone's:
        //  tan(asin(1 / 5)) of the half height, 100 px.
        const centre = new Vector3(0, 0, -5);
        const camera = makeCamera();
        const outline = readOutlineExtents(centre, 1, camera, size);
        for (const reach of Object.values(outline)) {
            expect(reach).toBeCloseTo(100 / Math.sqrt(24), 0);
            expect(reach).toBeGreaterThan(
                readScreenRadius(centre, 1, camera, size),
            );
        }
    });

    it("gives the long side of a sphere off the axis, which stretches outward on that side only", () => {
        //  At the frame's top corner the outline stretches away from the
        //  middle, past the radius at its depth by more than a tenth.
        const centre = new Vector3(6, 3, -4);
        const camera = makeCamera();
        const outline = readOutlineExtents(centre, 1, camera, size);
        expect(outline.upRight).toBeGreaterThan(
            readScreenRadius(centre, 1, camera, size) * 1.1,
        );
        //  It stretches toward the corner, away from the middle.
        expect(outline.right).toBeGreaterThan(outline.left);
        expect(outline.upRight).toBeGreaterThan(outline.upLeft);
    });

    it("gives the reach straight up of a sphere below the middle, past its diagonals", () => {
        //  Off the axis below the middle, the outline's top point stands
        //  higher than any of the marks' sides reads it: an axis box needs
        //  its own up.
        const centre = new Vector3(0, -2.2, -4);
        const camera = makeCamera();
        const bounds = readOutlineBounds(centre, 1, camera, size);
        const extents = readOutlineExtents(centre, 1, camera, size);
        expect(bounds.up).toBeGreaterThan(
            Math.max(
                extents.right,
                extents.left,
                extents.upRight,
                extents.upLeft,
            ),
        );
        //  Within 2% of the outline's own top, sampled finely.
        const middle = readScreenPoint(centre, camera, size).y;
        let top = Infinity;
        for (let step = 0; step < 3600; step++) {
            const angle = (step / 3600) * Math.PI * 2;
            const toward = new Vector3(Math.cos(angle), Math.sin(angle), 0);
            const view = centre.clone();
            const distance = view.length();
            const share = 1 / (distance * distance);
            const axis = view.clone().divideScalar(distance);
            const ring = Math.sqrt(1 - share);
            const across = new Vector3(0, 1, 0).cross(axis).normalize();
            const along = new Vector3().crossVectors(view, across).normalize();
            const point = view
                .clone()
                .multiplyScalar(1 - share)
                .addScaledVector(across, ring * toward.x)
                .addScaledVector(along, ring * toward.y);
            top = Math.min(top, readScreenPoint(point, camera, size).y);
        }
        expect(bounds.up).toBeCloseTo(middle - top, 0);
    });

    it("moves a point into the camera's own space", () => {
        const camera = makeCamera();
        camera.position.set(0, 0, 3);
        camera.updateMatrixWorld();
        const view = toViewSpace(new Vector3(1, 2, 0), camera, new Vector3());
        expect(view.toArray()).toEqual([1, 2, -3]);
    });

    it("reads the lens of a perspective camera and nothing else", () => {
        const lens = readLens(makeCamera(), 660);
        expect(lens?.rows).toBe(660);
        expect(lens?.tanHalfHeight).toBeCloseTo(1);
        expect(lens?.aspect).toBe(2);
        expect(readLens(new Vector3() as never, 660)).toBeNull();
    });
});

describe("readScreenOutline", () => {
    it("places a polygon in front of the eye corner by corner", () => {
        const outline = readScreenOutline(
            [
                new Vector3(-10, 0, -5),
                new Vector3(0, 5, -5),
                new Vector3(0, 0, -5),
            ],
            makeCamera(),
            size,
        );
        expect(
            outline.map(({ x, y }) => [Math.round(x) + 0, Math.round(y) + 0]),
        ).toEqual([
            [0, 100],
            [200, 0],
            [200, 100],
        ]);
    });

    it("keeps only the part in front of the eye", () => {
        //  A floor strip 1 m down from 5 m behind the eye to 5 m before it.
        const outline = readScreenOutline(
            [
                new Vector3(-1, -1, 5),
                new Vector3(1, -1, 5),
                new Vector3(1, -1, -5),
                new Vector3(-1, -1, -5),
            ],
            makeCamera(),
            size,
        );
        expect(outline).toHaveLength(4);
        for (const { x, y } of outline) {
            expect(Number.isFinite(x) && Number.isFinite(y)).toBe(true);
            //  Below the horizon, and lower the nearer it comes.
            expect(y).toBeGreaterThan(100);
        }
        expect(Math.max(...outline.map(({ y }) => y))).toBeGreaterThan(1e3);
    });

    it("is empty for a polygon wholly behind the eye", () => {
        const outline = readScreenOutline(
            [new Vector3(-1, 0, 5), new Vector3(1, 0, 5), new Vector3(0, 1, 5)],
            makeCamera(),
            size,
        );
        expect(outline).toEqual([]);
    });
});
