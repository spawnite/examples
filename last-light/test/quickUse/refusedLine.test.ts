// @vitest-environment node
import { Refusal } from "@spawnite/engine/core";
import { describe, expect, it } from "vitest";
import { HealItem, HealRefusal } from "../../src/deep/heals";
import {
    readRefusedLine,
    type RefusedPress,
} from "../../src/quickUse/quickPage";

describe("a refused press's line", () => {
    const cooling: RefusedPress = {
        reason: Refusal.CoolingDown,
        item: HealItem.Tonic,
        atSeconds: 100,
        cooldownEndsAtSeconds: 104.5,
    };
    const read = (
        refused: RefusedPress,
        nowSeconds: number,
        cooldownSeconds = 0,
    ) => readRefusedLine(refused, { nowSeconds, cooldownSeconds });

    it("counts a cooldown down to its end", () => {
        expect(read(cooling, 100, 4.5)).toBe("Heal ready in 4.5 s");
        expect(read(cooling, 103.5, 1)).toBe("Heal ready in 1.0 s");
        expect(read(cooling, 104.5, 0)).toBeNull();
    });

    it("stays gone where the cooldown was reset and a later heal starts its own", () => {
        expect(read(cooling, 101, 0)).toBeNull();
        expect(read(cooling, 103, 5)).toBeNull();
    });

    it("shows any other reason for three seconds", () => {
        const full: RefusedPress = {
            ...cooling,
            reason: HealRefusal.FullHealth,
            cooldownEndsAtSeconds: null,
        };
        expect(read(full, 102.9)).toBe("Your health is full");
        expect(read(full, 103)).toBeNull();
    });
});
