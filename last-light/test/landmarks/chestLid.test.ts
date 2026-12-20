import { describe, expect, it } from "vitest";
import {
    chestLidOpen,
    chestLidSeconds,
    readChestLidTurn,
    stepChestLid,
} from "../../src/landmarks/chestLid";

//  The landmark chest's lid swings open on its hinge over a fraction of a
//  second when the chest is emptied, and stands open, with no swap.

describe("stepChestLid", () => {
    it("swings open over its seconds, not at once", () => {
        const after = stepChestLid(0, true, chestLidSeconds / 4);
        expect(after).toBeGreaterThan(0);
        expect(after).toBeLessThan(1);
    });

    it("stands fully open once its seconds have passed", () => {
        let share = 0;
        for (let frame = 0; frame < 60; frame++)
            share = stepChestLid(share, true, 1 / 60);
        expect(share).toBe(1);
        expect(readChestLidTurn(share)).toBeCloseTo(chestLidOpen);
    });

    it("closes again when the chest is offered once more", () => {
        expect(stepChestLid(1, false, 10)).toBe(0);
        expect(readChestLidTurn(0)).toBe(0);
    });

    it("throws the lid back past upright, as the open chest stood", () => {
        expect(chestLidOpen).toBeGreaterThan(Math.PI / 2);
        expect(chestLidOpen).toBeLessThan(Math.PI * 0.65);
    });
});
