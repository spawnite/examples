// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    HitTier,
    measureStrength,
    readHitHeat,
    readHitTier,
    readTierShare,
} from "../../src/ball/hitTier";
import {
    findTuningRecordProblems,
    tuningDefaults,
} from "../../src/tuning/defaults";

//  How hard a hit was, and the tier and the flame's heat its look and sound
//  share, as tables over the tuning's cut points.
const referenceTiers = {
    hitMediumStrength: 7.5,
    hitHeavyStrength: 11,
    hitFlameStrength: 20,
};

describe("measureStrength", () => {
    it("is the geometric mean of the closing and the leave speeds", () => {
        expect(
            measureStrength({ closingSpeed: 4, speed: 16, timing: 0 }),
        ).toBeCloseTo(8);
    });

    it("reads a timed roll from a standstill by its timing and speed", () => {
        expect(
            measureStrength({ closingSpeed: 0, speed: 24, timing: 0.5 }),
        ).toBeCloseTo(12);
    });
});

describe("readHitTier", () => {
    it.each([
        { strength: 2, tier: HitTier.Light },
        { strength: 7.4, tier: HitTier.Light },
        { strength: 7.5, tier: HitTier.Medium },
        { strength: 10.9, tier: HitTier.Medium },
        { strength: 11, tier: HitTier.Heavy },
        { strength: 30, tier: HitTier.Heavy },
    ])(
        "reads $strength m/s as $tier at the reference cuts",
        ({ strength, tier }) => {
            expect(readHitTier(strength, referenceTiers)).toBe(tier);
        },
    );

    it("moves with the tuning's cut points", () => {
        const tuning = {
            ...tuningDefaults,
            hitMediumStrength: 4,
            hitHeavyStrength: 9,
        };
        expect(readHitTier(5, tuning)).toBe(HitTier.Medium);
        expect(readHitTier(10, tuning)).toBe(HitTier.Heavy);
    });

    it("keeps the medium cut under the heavy one", () => {
        expect(
            findTuningRecordProblems({
                ...tuningDefaults,
                ...referenceTiers,
                hitMediumStrength: 16,
            }),
        ).not.toEqual([]);
    });
});

describe("readHitHeat", () => {
    it("is 0 under the medium cut, rises from it and is whole from the flame's strength", () => {
        const { hitMediumStrength: medium, hitFlameStrength: flame } =
            tuningDefaults;
        expect(readHitHeat(medium - 1, tuningDefaults)).toBe(0);
        expect(readHitHeat(medium, tuningDefaults)).toBe(0);
        expect(readHitHeat((medium + flame) / 2, tuningDefaults)).toBeCloseTo(
            0.5,
        );
        expect(readHitHeat(flame, tuningDefaults)).toBe(1);
        expect(readHitHeat(flame + 10, tuningDefaults)).toBe(1);
    });

    it("keeps the flame's strength above the medium cut", () => {
        expect(
            findTuningRecordProblems({
                ...tuningDefaults,
                hitFlameStrength: tuningDefaults.hitMediumStrength,
            }),
        ).not.toEqual([]);
    });
});

describe("readTierShare", () => {
    const { hitMediumStrength: medium, hitHeavyStrength: heavy } =
        tuningDefaults;

    it("reads how far into its own tier a strength stands, 0 to 1", () => {
        expect(readTierShare(medium - 1, tuningDefaults)).toBe(0);
        expect(readTierShare(medium, tuningDefaults)).toBe(0);
        expect(readTierShare((medium + heavy) / 2, tuningDefaults)).toBeCloseTo(
            0.5,
        );
        const flame = tuningDefaults.hitFlameStrength;
        expect(readTierShare(heavy, tuningDefaults)).toBe(
            flame <= heavy ? 1 : 0,
        );
        expect(readTierShare(Math.max(flame, heavy), tuningDefaults)).toBe(1);
        expect(readTierShare(40, tuningDefaults)).toBe(1);
    });

    it("ranks a stronger slow hit over a weaker glancing fast one in the same tier", () => {
        const glancing = measureStrength({
            closingSpeed: 4,
            speed: 24,
            timing: 0,
        });
        const square = measureStrength({
            closingSpeed: 10,
            speed: 10,
            timing: 0,
        });
        expect(readHitTier(glancing, referenceTiers)).toBe(HitTier.Medium);
        expect(readHitTier(square, referenceTiers)).toBe(HitTier.Medium);
        expect(readTierShare(square, referenceTiers)).toBeGreaterThan(
            readTierShare(glancing, referenceTiers),
        );
    });

    it("reads a timed roll by its timed strength", () => {
        const timed = measureStrength({
            closingSpeed: 0,
            speed: 18.5,
            timing: 0.5,
        });
        expect(readTierShare(timed, referenceTiers)).toBeCloseTo(0.5);
    });

    it("reads a heavy hit whole where the flame is whole at or under the heavy cut", () => {
        const tuning = {
            ...referenceTiers,
            hitHeavyStrength: 15,
            hitFlameStrength: 12,
        };
        expect(readTierShare(15, tuning)).toBe(1);
        expect(readTierShare(30, tuning)).toBe(1);
    });
});
