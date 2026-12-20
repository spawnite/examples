// @vitest-environment node
import { describe, expect, it } from "vitest";
import { readGridCell } from "../../src/map/mapGrid";

//  The callout grid: lettered columns west to east and numbered rows north
//  to south, as Rust's map grid lets a group say a place by voice.

describe("the map's grid", () => {
    it("names the cell a point stands in, A1 at the north-west corner", () => {
        expect(readGridCell(-1199, -1199, 1200)).toBe("A1");
        expect(readGridCell(0, 0, 1200)).toBe("E5");
        expect(readGridCell(1199, 1199, 1200)).toBe("H8");
        expect(readGridCell(-1, 1, 1200)).toBe("D5");
    });
});
