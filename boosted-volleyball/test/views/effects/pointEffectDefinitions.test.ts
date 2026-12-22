// @vitest-environment node
import { describe, expect, it } from "vitest";
import { products, pointEffectSlot } from "../../../src/products";
import {
    readPointEffectSeconds,
    readPointSeconds,
} from "../../../src/rules/celebration";
import { pointEffectProductKeys } from "../../../src/rules/pointEffect";
import { Side } from "../../../src/rules/sides";
import { tuningDefaults } from "../../../src/tuning/defaults";
import {
    bloomTiming,
    readBloomPace,
} from "../../../src/views/effects/pearlBloom";
import {
    isHeardPointShown,
    PointEffectName,
    pointEffects,
    readBallHideAfterSeconds,
    pointEffectProducts,
    readPointEffectName,
    type PointEffectDefinition,
} from "../../../src/views/effects/pointEffectDefinitions";

describe("the point's effects", () => {
    it("hold one definition for each name, filed under its own name", () => {
        for (const name of Object.values(PointEffectName))
            expect(pointEffects[name].name).toBe(name);
    });

    it("play a product's effect by the table, and the sand fan for the stock key, no key or a key the table lacks", () => {
        //  A second effect stands in for the one a product will name.
        const other = "other-effect" as PointEffectName;
        const products = new Map([["pointEffectTest", other]]);
        expect(readPointEffectName("pointEffectTest", products)).toBe(other);
        expect(readPointEffectName("", products)).toBe(PointEffectName.SandFan);
        expect(readPointEffectName(null, products)).toBe(
            PointEffectName.SandFan,
        );
        expect(readPointEffectName(undefined, products)).toBe(
            PointEffectName.SandFan,
        );
        for (const unknown of ["pointEffect99", "constructor", "__proto__"])
            expect(readPointEffectName(unknown, products)).toBe(
                PointEffectName.SandFan,
            );
        //  An effect's own name is not a product key.
        expect(readPointEffectName(other, products)).toBe(
            PointEffectName.SandFan,
        );
    });

    it("play the pearl bloom for the first point effect product, and hold a row for every point effect product the game sells", () => {
        expect(readPointEffectName("pearlBloom")).toBe(
            PointEffectName.PearlBloom,
        );
        const declared = Object.entries(products)
            .filter(([, product]) => product.slot === pointEffectSlot)
            .map(([key]) => key);
        expect(declared).toContain("pearlBloom");
        expect(pointEffectProductKeys).toEqual(declared);
        expect([...pointEffectProducts.keys()].sort()).toEqual(
            [...declared].sort(),
        );
    });

    it("play a point the match shows, and nothing for one a page caught up past", () => {
        const current = { atSeconds: 100, shownAtSeconds: 100 };
        expect(isHeardPointShown(current)).toBe(true);
        //  The page caught up to the next serve: the match shows no point.
        expect(isHeardPointShown({ ...current, shownAtSeconds: null })).toBe(
            false,
        );
        //  Two points drained together: the earlier one is no longer shown.
        expect(isHeardPointShown({ ...current, shownAtSeconds: 108.5 })).toBe(
            false,
        );
    });

    it("take the ball on the frame the effect's own drawn age reaches its hide, whatever the page's clock did", () => {
        const fan = pointEffects[PointEffectName.SandFan];
        const hide = fan.ballHideSeconds ?? 0;
        expect(hide).toBeGreaterThan(0);
        //  Heard at 100.1 s on a page 100 ms ahead of the room. A catch-up
        //  frame then steps the page's clock four ticks while the effect
        //  draws 16.7 ms: the ball stays.
        const caughtUp = {
            age: 1 / 60,
            atSeconds: 100,
            nowSeconds: 100.1 + 4 / 60,
        };
        expect(readBallHideAfterSeconds(caughtUp, fan)).toBeNull();
        //  The frame the effect's age reaches its hide takes the ball from
        //  that frame on, a page ahead of the room or behind it.
        for (const nowSeconds of [100.2, 99.98]) {
            const after = readBallHideAfterSeconds(
                { age: hide, atSeconds: 100, nowSeconds },
                fan,
            );
            expect(after).not.toBeNull();
            expect(100 + (after ?? 0)).toBeCloseTo(nowSeconds, 9);
        }
        const keepsBall: PointEffectDefinition = {
            ...fan,
            ballHideSeconds: null,
        };
        expect(
            readBallHideAfterSeconds(
                { age: 0.5, atSeconds: 100, nowSeconds: 100.6 },
                keepsBall,
            ),
        ).toBeNull();
    });

    it("have played their hit well before the winning point cuts to the winners", () => {
        const cutAt = readPointSeconds(Side.Orange, tuningDefaults);
        const pace = readBloomPace(
            readPointEffectSeconds(Side.Orange, tuningDefaults),
        );
        //  When each effect's last beat has landed, seconds after the point.
        const landedAt: Record<PointEffectName, number> = {
            [PointEffectName.SandFan]:
                pointEffects[PointEffectName.SandFan].seconds,
            [PointEffectName.PearlBloom]: bloomTiming.burstSeconds / pace,
        };
        for (const name of Object.values(PointEffectName))
            expect(cutAt - landedAt[name]).toBeGreaterThan(0.35);
    });
});
