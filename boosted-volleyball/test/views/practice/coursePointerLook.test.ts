// @vitest-environment node
import { Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { readDrawnExtent } from "../../../src/views/practice/coursePointer";
import { Color } from "three";
import {
    makeBeaconMaterial,
    makePointerBodies,
} from "../../../src/views/practice/coursePointerLook";

//  The pointer's drawn bodies against the bound the frame's checks read:
//  every point of each body and its rim stands inside it.

describe("makePointerBodies", () => {
    it.each(
        [...makePointerBodies()].map(([outline, shapes], index) => ({
            index,
            outline,
            shapes,
        })),
    )(
        "keeps shape $index's body and rim inside its drawn extent",
        ({ outline, shapes }) => {
            const extent = readDrawnExtent(outline);
            //  The geometry stores float32 positions.
            const slack = 1e-6;
            const point = new Vector3();
            for (const geometry of [shapes.body, shapes.rim]) {
                const place = geometry.getAttribute("position");
                for (let index = 0; index < place.count; index++) {
                    point.fromBufferAttribute(place, index);
                    expect(point.x).toBeGreaterThanOrEqual(extent.x[0] - slack);
                    expect(point.x).toBeLessThanOrEqual(extent.x[1] + slack);
                    expect(point.y).toBeGreaterThanOrEqual(extent.y[0] - slack);
                    expect(point.y).toBeLessThanOrEqual(extent.y[1] + slack);
                    expect(point.z).toBeGreaterThanOrEqual(extent.z[0] - slack);
                    expect(point.z).toBeLessThanOrEqual(extent.z[1] + slack);
                }
            }
        },
    );
});

describe("makeBeaconMaterial", () => {
    it("draws the column's two faces in one pass", () => {
        const { material } = makeBeaconMaterial(new Color(1, 1, 1));
        expect(material.forceSinglePass).toBe(true);
        material.dispose();
    });
});
