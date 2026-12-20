// @vitest-environment node
import { describe, expect, it } from "vitest";
import { readRoofColor, roofColors } from "../../src/home/look";

//  A home's roof takes the stain the game gives its owner: the owners
//  spread over every stain, and a roof with no owner takes the first.
describe("a home's roof colour", () => {
    it("spreads the owners over every stain", () => {
        const counts = new Map(roofColors.map((color) => [color, 0]));
        const owners = 300;
        for (let index = 0; index < owners; index++) {
            const color = readRoofColor(`player-${index}`);
            counts.set(color, (counts.get(color) ?? 0) + 1);
        }
        for (const count of counts.values())
            expect(count).toBeGreaterThan(owners * 0.2);
    });

    it("gives a roof with no owner the first stain", () => {
        expect(readRoofColor("")).toBe(roofColors[0]);
    });
});
