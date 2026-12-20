// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    RoundKind,
    roundTiers,
    WeaponId,
    weaponIds,
} from "../../src/weapons/arms";
import {
    readHelperScale,
    sustainedFire,
} from "../../src/weapons/sustainedFire";
import { readReferenceGun } from "../../src/weapons/ladderGuns";

describe("each weapon's sustained fire", () => {
    it("holds every weapon a player hits a creature with, so none deals unscaled", () => {
        for (const weapon of weaponIds)
            expect(sustainedFire[weapon]?.quick).toBeGreaterThan(0);
    });

    it("keeps K-1's two hands for the guns, the quick at least the slow", () => {
        expect(sustainedFire[WeaponId.HeartwoodRifle]).toMatchObject({
            slow: 268.2,
            quick: 307.4,
        });
        for (const weapon of weaponIds) {
            const { slow, quick } = sustainedFire[weapon];
            expect(quick).toBeGreaterThanOrEqual(slow);
        }
    });

    it("names the reference gun of each level the night is sized for, the long gun the ladder opened a level before", () => {
        expect(
            [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map(readReferenceGun),
        ).toEqual([
            WeaponId.Revolver,
            WeaponId.Revolver,
            WeaponId.Revolver,
            WeaponId.SingleShotRifle,
            WeaponId.RifledSingleShot,
            WeaponId.RifledSingleShot,
            WeaponId.Rifle,
            WeaponId.Rifle,
            WeaponId.Rifle,
            WeaponId.HeartwoodRifle,
            WeaponId.HeartwoodRifle,
            WeaponId.HeartwoodRifle,
        ]);
    });
});

describe("a helper's scale", () => {
    it("holds a level-11 helper's heavy refit to the first rifle's 66.3 a second at a level-4 night", () => {
        const scale = readHelperScale(
            WeaponId.HeartwoodRifle,
            4,
            RoundKind.Plain,
        );
        expect(
            sustainedFire[WeaponId.HeartwoodRifle].quick * scale,
        ).toBeCloseTo(66.3, 5);
    });

    it("never passes 1, for any weapon at any level", () => {
        for (let level = 1; level <= 12; level++)
            for (const weapon of weaponIds)
                expect(
                    readHelperScale(weapon, level, RoundKind.Plain),
                ).toBeLessThanOrEqual(1);
        expect(readHelperScale(WeaponId.Revolver, 12, RoundKind.Plain)).toBe(1);
    });

    it("folds a crafted round into the cap, so a round lifts no helper past the reference", () => {
        const scale = readHelperScale(
            WeaponId.SingleShotRifle,
            4,
            RoundKind.HeartCharcoal,
        );
        const multiplier =
            roundTiers[RoundKind.HeartCharcoal].creatureMultiplier;
        expect(
            sustainedFire[WeaponId.SingleShotRifle].quick * multiplier * scale,
        ).toBeCloseTo(66.3, 5);
    });

    it("holds a weapon missing from the table to the weakest scale, never to full damage", () => {
        expect(readHelperScale("sling", 1, RoundKind.Plain)).toBeLessThan(0.05);
        expect(readHelperScale(undefined, 1, RoundKind.Plain)).toBeLessThan(
            0.05,
        );
    });
});
