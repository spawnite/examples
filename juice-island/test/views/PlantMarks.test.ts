// @vitest-environment node
import { expect, it } from "vitest";
import { growRingLayers } from "../../src/views/ChainViews";
import { plantMarkLayers } from "../../src/views/PlantMarks";

//  A growing tree's countdown takes pointer events, so where one in front
//  overlaps a planting pin, the pin must draw on top to keep its tap.

it("stands the planting pin above a growing tree's countdown", () => {
    expect(Math.min(...plantMarkLayers)).toBeGreaterThan(
        Math.max(...growRingLayers),
    );
});
