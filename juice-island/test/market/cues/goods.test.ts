import { Vector3 } from "three";
import { expect, it } from "vitest";
import {
    createBottleGeometry,
    createLimeGeometry,
} from "../../../src/market/cues/goods";

it.each([
    ["lime", createLimeGeometry, 0.46, 0.46],
    ["bottle", createBottleGeometry, 0.3, 0.58],
] as const)(
    "fits each %s in a centred display slot with the colours baked in",
    (_, createGeometry, diameter, height) => {
        const geometry = createGeometry();
        const position = geometry.getAttribute("position");
        geometry.computeBoundingBox();
        const box = geometry.boundingBox;
        if (!box) throw new Error("Expected a display mesh");
        const centre = box.getCenter(new Vector3());
        expect(centre.length()).toBeLessThan(0.01);
        const size = box.getSize(new Vector3());
        expect(size.x).toBeCloseTo(diameter);
        expect(size.z).toBeCloseTo(diameter);
        expect(size.y).toBeCloseTo(height);
        expect(geometry.getAttribute("color").count).toBe(position.count);
        geometry.dispose();
    },
);
