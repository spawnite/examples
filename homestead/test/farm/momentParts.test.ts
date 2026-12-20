// @vitest-environment node
import { expect, it } from "vitest";
import type { GoalPiece } from "../../src/kits/diorama-village";
import { readMomentIcon } from "../../src/farm/GuideMoments";

const piece = (label: string, have?: number, need?: number): GoalPiece => ({
    image: undefined,
    label,
    have,
    need,
});

it("draws the place before the gift that follows it", () => {
    const bread = piece("Bread", 3);
    const bakery = piece("Bakery");
    const pudding = piece("Bread pudding");
    expect(readMomentIcon([[bread], [bakery], [pudding]])).toBe(bakery);
});

it("draws a lone place, such as the bed or a plot beside its price", () => {
    const bed = piece("Bed");
    expect(readMomentIcon([[bed]])).toBe(bed);
    const plot = piece("Plot");
    expect(readMomentIcon([[plot], [piece("Coins", 0, 40)]])).toBe(plot);
});

it("draws the first piece where every group counts", () => {
    const wheat = piece("Wheat", 2, 6);
    expect(readMomentIcon([[wheat], [piece("Coins", 120)]])).toBe(wheat);
});
