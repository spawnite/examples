// @vitest-environment node
import { describe, expect, it } from "vitest";
import { Material } from "../../src/gathering/kinds";
import { readRiseCost } from "../../src/gathering/resources";
import {
    findSparkFor,
    readSparkBand,
    readSparksSpent,
    Spark,
    spendSpark,
} from "../../src/lantern/sparks";
import { readCalledNight } from "../../src/lantern/rise";
import type { LanternLevel } from "../../src/lantern/lantern";

//  Which night a bell calls (M-39), the spark a rise spends (Q8, M-31)
//  and what the lantern's window says of the next rise (C-05), as pure
//  reads of a group's record and the ringer's bag.

/** A group's record at `level` holding `sparks`. */
const group = (level: LanternLevel, sparks: Spark[] = []) => ({
    level,
    sparks,
});

describe("sparks", () => {
    it("asks for sparks at levels 4, 7, 10, and 12 only", () => {
        expect(
            [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((level) =>
                readSparkBand(level),
            ),
        ).toEqual([0, 0, 1, 0, 0, 2, 0, 0, 3, 0, 4]);
    });

    it("spends the shallowest banded spark that serves, a deeper band serving a shallower level", () => {
        expect(findSparkFor([Spark.BandTwo, Spark.BandOne], 4)).toBe(
            Spark.BandOne,
        );
        expect(findSparkFor([Spark.BandFour, Spark.BandTwo], 7)).toBe(
            Spark.BandTwo,
        );
        expect(findSparkFor([Spark.BandThree], 4)).toBe(Spark.BandThree);
        expect(findSparkFor([Spark.BandFour, Spark.BandThree], 12)).toBe(
            Spark.BandFour,
        );
    });

    it("spends an any spark only when no banded one serves", () => {
        expect(findSparkFor([Spark.Any, Spark.BandThree], 7)).toBe(
            Spark.BandThree,
        );
        expect(findSparkFor([Spark.BandOne, Spark.Any], 10)).toBe(Spark.Any);
    });

    it("finds none where no spark held serves, and none where the level asks none", () => {
        expect(findSparkFor([Spark.BandOne], 7)).toBeNull();
        expect(findSparkFor([], 4)).toBeNull();
        expect(findSparkFor([Spark.BandOne], 3)).toBeNull();
    });

    it("counts the spent sparks that lay a home's rings", () => {
        expect(
            [1, 2, 3, 4, 5, 8, 12].map((level) => readSparksSpent(level)),
        ).toEqual([0, 0, 0, 1, 1, 2, 4]);
    });

    it("takes out the one spark a rise spends, the rest as they were", () => {
        expect(
            spendSpark([Spark.BandTwo, Spark.BandOne, Spark.BandOne], 4),
        ).toEqual([Spark.BandTwo, Spark.BandOne]);
        expect(spendSpark([Spark.BandOne], 6)).toEqual([Spark.BandOne]);
        expect(spendSpark([Spark.Any], 3)).toEqual([Spark.Any]);
    });
});

describe("the bell's night", () => {
    it("calls a level-1 group's first bell the free rise to 2", () => {
        expect(readCalledNight(group(1), {})).toEqual({
            isRising: true,
            level: 2,
            stake: {},
            spark: null,
        });
    });

    it("calls a rise to 3 on its materials alone, and a repeat at 2 without them", () => {
        expect(readCalledNight(group(2), readRiseCost(3))).toEqual({
            isRising: true,
            level: 3,
            stake: readRiseCost(3),
            spark: null,
        });
        expect(
            readCalledNight(group(2), { [Material.Wood]: 20, ember: 24 }),
        ).toEqual({
            isRising: false,
            level: 2,
            stake: {},
            spark: null,
        });
    });

    it.each([
        { level: 3, rises: Spark.BandOne, short: null },
        { level: 6, rises: Spark.BandTwo, short: Spark.BandOne },
        { level: 9, rises: Spark.BandThree, short: Spark.BandTwo },
        { level: 11, rises: Spark.BandFour, short: Spark.BandThree },
    ] as const)(
        "rises from $level on a $rises spark and the materials, and repeats on a shallower one",
        ({ level, rises, short }) => {
            const next = level + 1;
            const bag = readRiseCost(next);
            expect(readCalledNight(group(level, [rises]), bag)).toEqual({
                isRising: true,
                level: next,
                stake: readRiseCost(next),
                spark: rises,
            });
            expect(
                readCalledNight(group(level, short ? [short] : []), bag),
            ).toEqual({
                isRising: false,
                level,
                stake: {},
                spark: null,
            });
            //  An any spark, the Pine's, serves every level but the
            //  heart's 12.
            expect(
                readCalledNight(group(level, [Spark.Any]), bag).isRising,
            ).toBe(next !== 12);
            //  A spark with the materials one short: a repeat night.
            const [material, count] = Object.entries(readRiseCost(next))[0];
            expect(
                readCalledNight(group(level, [rises]), {
                    ...bag,
                    [material]: (count ?? 0) - 1,
                }).isRising,
            ).toBe(false);
        },
    );

    it("calls a repeat with no spark, whatever the bag holds, and at the top level", () => {
        expect(readCalledNight(group(3), readRiseCost(4))).toEqual({
            isRising: false,
            level: 3,
            stake: {},
            spark: null,
        });
        expect(readCalledNight(group(12, [Spark.Any]), { ember: 999 })).toEqual(
            { isRising: false, level: 12, stake: {}, spark: null },
        );
    });

    it("rises a scene's fixture lantern free, as its nights stake nothing", () => {
        expect(readCalledNight(group(6), null)).toEqual({
            isRising: true,
            level: 7,
            stake: {},
            spark: null,
        });
        expect(readCalledNight(group(12), null).isRising).toBe(false);
    });
});
