// @vitest-environment node
import { Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { regionOf, sliceOf } from "./readGunPart";

//  The guns' model tests measure where a surface crosses a plane inside a
//  region, so a slice must keep a crossing that passes through the region
//  with both of its ends outside it.

/** A part of one triangle of steel. */
const triangleOf = (corners: Vector3[]) =>
    Object.assign(
        corners.map((at) => ({ material: "steel", at })),
        { triangles: [[0, 1, 2]] as [number, number, number][] },
    );

describe("a gun part's slice", () => {
    it("keeps a crossing that passes through the kept region, its ends outside it", () => {
        const part = triangleOf([
            new Vector3(0.02, -1, -1),
            new Vector3(0.02, -1, 1),
            new Vector3(0.02, 3, 1),
        ]);
        const slice = sliceOf(
            part,
            "steel",
            "z",
            0,
            regionOf({ y: [-0.1, 0.1] }),
        );
        expect(slice.isEmpty()).toBe(false);
        expect(slice.max.x).toBeCloseTo(0.02, 6);
    });

    it("keeps a crossing through a band narrower than any sampling, and clips it to the band", () => {
        const part = triangleOf([
            new Vector3(0.02, -0.05, -0.1),
            new Vector3(0.02, -0.05, 0.1),
            new Vector3(0.02, 0.15, 0.1),
        ]);
        const band = regionOf({ y: [0.00001, 0.00151] });
        const slice = sliceOf(part, "steel", "z", 0, band);
        expect(slice.isEmpty()).toBe(false);
        expect(slice.min.y).toBeCloseTo(0.00001, 6);
        expect(slice.max.y).toBeCloseTo(0.00151, 6);
    });

    it("keeps nothing where the crossing misses the region", () => {
        const part = triangleOf([
            new Vector3(0.02, -1, -1),
            new Vector3(0.02, -1, 1),
            new Vector3(0.02, 3, 1),
        ]);
        const slice = sliceOf(
            part,
            "steel",
            "z",
            0,
            regionOf({ x: [0.03, 1] }),
        );
        expect(slice.isEmpty()).toBe(true);
    });
});
