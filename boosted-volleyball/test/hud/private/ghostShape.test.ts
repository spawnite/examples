// @vitest-environment node
import { BoxGeometry, Group, Mesh } from "three";
import { describe, expect, it } from "vitest";
import { mergeGhostShape } from "../../../src/hud/private/ghostShape";

//  The ghost car's one shape, built from the stock car's model, which every
//  car on the court draws from too.

describe("mergeGhostShape", () => {
    it("places each part where the model holds it, and leaves the model's own shapes as they were", () => {
        const root = new Group();
        const wheel = new Mesh(new BoxGeometry(1, 1, 1));
        wheel.position.set(2, 0, 0);
        root.add(wheel);
        const before = Array.from(
            wheel.geometry.getAttribute("position").array,
        );
        const shape = mergeGhostShape(root);
        const xs = Array.from(
            { length: shape.getAttribute("position").count },
            (_, index) => shape.getAttribute("position").getX(index),
        );
        expect(Math.min(...xs)).toBeCloseTo(1.5);
        expect(Math.max(...xs)).toBeCloseTo(2.5);
        expect(
            Array.from(wheel.geometry.getAttribute("position").array),
        ).toEqual(before);
    });
});
