import { describe, expect, it } from "vitest";
import { HealLesson, readHealLesson } from "../../src/quickUse/healLesson";

describe("the line that teaches the quick key", () => {
    const hurt = {
        health: 60,
        maximum: 100,
        shownHeals: 1,
        heals: 1,
        isHealInHand: false,
    };

    it("shows to a hurt player with a heal, and to no other", () => {
        expect(readHealLesson(hurt)).toBe(HealLesson.Press);
        expect(readHealLesson({ ...hurt, health: 100 })).toBeNull();
        expect(readHealLesson({ ...hurt, health: 0 })).toBeNull();
        expect(readHealLesson({ ...hurt, isHealInHand: true })).toBeNull();
        expect(readHealLesson({ ...hurt, shownHeals: 0, heals: 0 })).toBeNull();
    });

    it("teaches the hold where the card shows none of the heal in the bag", () => {
        expect(readHealLesson({ ...hurt, shownHeals: 0 })).toBe(
            HealLesson.Hold,
        );
    });
});
