// @vitest-environment node
import { describe, expect, it } from "vitest";
import { BoxGeometry, PlaneGeometry, type BufferGeometry } from "three";
import { SoupDepth } from "./meshDepth";

/** A geometry's points and triangles, as the measure reads a mesh. */
const readSoup = (...geometries: BufferGeometry[]) => {
    const points: number[] = [];
    const triangles: number[] = [];
    for (const geometry of geometries) {
        const base = points.length / 3;
        points.push(...geometry.getAttribute("position").array);
        triangles.push(...geometry.index!.array.map((at) => at + base));
    }
    return {
        points: Float32Array.from(points),
        triangles: Uint32Array.from(triangles),
    };
};

describe("the depth of a point inside drawn faces", () => {
    const box = new BoxGeometry(0.4, 0.4, 0.4);

    it("reads a point inside a closed body by its nearest face", () => {
        const depth = new SoupDepth(readSoup(box));
        expect(depth.readDepth(0.18, 0, 0)).toBeCloseTo(0.02, 4);
        expect(depth.readDepth(0, -0.15, 0.05)).toBeCloseTo(0.05, 4);
    });

    it("reads a point outside it as 0, however near", () => {
        const depth = new SoupDepth(readSoup(box));
        expect(depth.readDepth(0.21, 0, 0)).toBe(0);
        expect(depth.readDepth(0.5, 0.5, 0.5)).toBe(0);
    });

    it("reads a point's distance to the nearest face's surface, away from every corner, and below 0 inside", () => {
        const depth = new SoupDepth(readSoup(box));
        //  1 cm off a face's middle, 28 cm from its nearest corner.
        expect(depth.readSignedDistance(0.21, 0, 0)).toBeCloseTo(0.01, 4);
        expect(depth.readSignedDistance(0.18, 0, 0)).toBeCloseTo(-0.02, 4);
        expect(depth.readSignedDistance(0.5, 0, 0)).toBe(0.15);
    });

    it("reads a point deeper than its reach as the reach, never as clear", () => {
        //  The box's middle stands 20 cm from every face, past the 15 cm
        //  the query searches.
        expect(new SoupDepth(readSoup(box)).readDepth(0, 0, 0)).toBe(0.15);
    });

    it("reads a point deeper than the depth its caller holds the same, and any other as 0", () => {
        const second = new BoxGeometry(0.3, 0.3, 0.3).translate(0.2, 0.1, 0.05);
        const depth = new SoupDepth(readSoup(box, second));
        const steps = Array.from(
            { length: 9 },
            (_, index) => index * 0.053 - 0.237,
        );
        let inside = 0;
        for (const x of steps)
            for (const y of steps)
                for (const z of steps) {
                    const whole = depth.readDepth(x, y, z);
                    if (whole > 0) inside++;
                    for (const held of [whole * 0.98, whole, whole + 0.001])
                        expect(depth.readDepth(x, y, z, held)).toBe(
                            whole > held ? whole : 0,
                        );
                }
        expect(inside).toBeGreaterThan(100);
    });

    it("reads a point behind an open sheet as 0", () => {
        //  A skirt's sheet, its back toward the point: no body winds
        //  round it.
        const skirt = new PlaneGeometry(0.4, 0.4);
        expect(new SoupDepth(readSoup(skirt)).readDepth(0, 0, -0.02)).toBe(0);
    });

    //  ponytail: the nearest face's side decides first, so a point inside
    //  a closed body, in front of a lining that faces inward, reads 0. The
    //  winding number alone would read it, but hid a real 7.7 cm pass of
    //  the idle's forearm into the pack's open sheets. A query that tells
    //  a lining from an open sheet lifts it, and turns this test red.
    it.fails(
        "reads a point inside a closed body, in front of an inward lining, by the lining",
        () => {
            const lining = new PlaneGeometry(0.3, 0.3)
                .rotateY(-Math.PI / 2)
                .translate(0.12, 0, 0);
            const depth = new SoupDepth(readSoup(box, lining));
            expect(depth.readDepth(0.07, 0, 0)).toBeCloseTo(0.05, 3);
        },
    );
});
