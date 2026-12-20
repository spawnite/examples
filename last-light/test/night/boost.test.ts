// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    BoostStep,
    boostFromLevel,
    isBoostOpen,
    readBoostBill,
    readBoostEffects,
    readBoostHeadPrice,
    readBoostScale,
} from "../../src/night/boost";

//  The night's boost: one slider of three steps, its price a head and what
//  each step's card says it adds.

describe("the boost's steps", () => {
    it.each([
        { step: BoostStep.None, flame: 1, gun: 1 },
        { step: BoostStep.Flame, flame: 1.2, gun: 1 },
        { step: BoostStep.FlameAndGun, flame: 1.2, gun: 1.15 },
        { step: BoostStep.More, flame: 1.4, gun: 1.3 },
    ])("step $step scales the flame by $flame and a hit by $gun", (row) => {
        expect(readBoostScale(row.step)).toEqual({
            flame: row.flame,
            gun: row.gun,
        });
    });

    it("prices a head from the pot each player wins, rounded up, and none for no step", () => {
        //  The level-4 home's night to 5 pays 57 each.
        expect(
            [
                BoostStep.None,
                BoostStep.Flame,
                BoostStep.FlameAndGun,
                BoostStep.More,
            ].map((step) => readBoostHeadPrice(step, 57)),
        ).toEqual([0, 6, 15, 26]);
        expect(readBoostBill(BoostStep.Flame, 57, 3)).toBe(18);
        expect(readBoostBill(BoostStep.None, 57, 3)).toBe(0);
    });

    it("opens from the night to level 4", () => {
        expect(boostFromLevel).toBe(4);
        expect([2, 3, 4, 12].map(isBoostOpen)).toEqual([
            false,
            false,
            true,
            true,
        ]);
    });
});

describe("the boost's cards", () => {
    it.each([
        { step: BoostStep.None, effects: [] },
        { step: BoostStep.Flame, effects: ["+20% flame"] },
        { step: BoostStep.FlameAndGun, effects: ["+20% flame", "+15% damage"] },
        { step: BoostStep.More, effects: ["+40% flame", "+30% damage"] },
    ])("step $step says it adds $effects", ({ step, effects }) => {
        expect(readBoostEffects(step)).toEqual(effects);
    });

    it("reads each share from the step's own scale, so a card never says other than the night does", () => {
        for (const step of [
            BoostStep.Flame,
            BoostStep.FlameAndGun,
            BoostStep.More,
        ]) {
            const scale = readBoostScale(step);
            const percent = (times: number) =>
                `+${Math.round((times - 1) * 100)}%`;
            expect(readBoostEffects(step)).toEqual([
                `${percent(scale.flame)} flame`,
                ...(scale.gun > 1 ? [`${percent(scale.gun)} damage`] : []),
            ]);
        }
    });
});
