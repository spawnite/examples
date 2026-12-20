// @vitest-environment node
import { hashNumbers } from "@spawnite/engine/core";
import { expect, it } from "vitest";
import { hashPoint } from "../../src/views/scatter";

//  The scatter draws from the engine's exact hash, so a plant stands in one
//  place on every page.

it("draws a point's scatter from the engine's hashNumbers of its millimetres and salt", () => {
    for (const [x, z, salt] of [
        [0, 0, 0],
        [12.5, -3.25, 5],
        [-40.0004, 71.9, 31],
    ])
        expect(hashPoint(x, z, salt)).toBe(
            hashNumbers(Math.round(x * 1000), Math.round(z * 1000), salt),
        );
});
