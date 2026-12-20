// @vitest-environment node
import { expect, it } from "vitest";
import { burnableMaterials } from "../../src/gathering/kinds";
import { KilnInput, KilnReturn } from "../../src/home/kiln";
import {
    readReturnLine,
    writeKilnCost,
    writeKilnHint,
    writeRefusedLine,
} from "../../src/home/KilnRows";

it("tags every material a recipe burns, and no other, as one a kiln takes", () => {
    expect([...burnableMaterials].sort()).toEqual(
        Object.values(KilnInput).sort(),
    );
});

it("names each batch's cost, and why a stack came back", () => {
    expect(writeKilnCost(KilnInput.Wood)).toBe("4 wood");
    expect(writeKilnCost(KilnInput.Ore)).toBe("16 ore and 4 wood");
    const read = (input: KilnInput, reason: KilnReturn) =>
        readReturnLine({ input, reason });
    expect(read(KilnInput.Ore, KilnReturn.LevelTooLow)).toBe(
        "Iron opens at lantern level 4.",
    );
    expect(read(KilnInput.Heartwood, KilnReturn.LevelTooLow)).toBe(
        "Heart-charcoal opens at lantern level 7.",
    );
    expect(read(KilnInput.Ore, KilnReturn.NoWood)).toBe(
        "Iron needs Wood from your bag too: 4 for every 16 Ore.",
    );
    expect(read(KilnInput.Wood, KilnReturn.TooFew)).toBe(
        "Charcoal takes 4 wood at a time.",
    );
    expect(read(KilnInput.Wood, KilnReturn.Full)).toBe(
        "The kiln is full. Take out what it made, or let it burn down.",
    );
});

it("names by their item names the inputs open at the home's level", () => {
    expect(writeKilnHint(2, false)).toBe("Drag Wood here from your bag.");
    expect(writeKilnHint(4, false)).toBe(
        "Drag Wood or Ore here from your bag.",
    );
    expect(writeKilnHint(7, false)).toBe(
        "Drag Wood, Ore or Heartwood here from your bag.",
    );
    expect(writeKilnHint(4, true)).toBe(
        "Tap Wood or Ore in your bag, then a cell here.",
    );
    //  A home below the kiln's level still reads what it will take.
    expect(writeKilnHint(0, false)).toBe("Drag Wood here from your bag.");
});

it("says why a dragged item the kiln does not burn came back, and what it takes", () => {
    expect(writeRefusedLine("blackwood", 4)).toBe(
        "The kiln does not burn Blackwood. It takes Wood and Ore.",
    );
    expect(writeRefusedLine("charcoal", 7)).toBe(
        "The kiln does not burn Charcoal. It takes Wood, Ore and Heartwood.",
    );
    expect(writeRefusedLine("blackwood", 2)).toBe(
        "The kiln does not burn Blackwood. It takes Wood.",
    );
});
