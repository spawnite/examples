import { describe, expect, it } from "vitest";
import { Spark } from "../../src/lantern/sparks";
import {
    countFighters,
    createGuardianRecord,
    guardianFighterSlope,
    guardianHealthScale,
    isClearSparkDue,
    judgeGuardianClear,
    noteFightTouch,
    readGuardianHealth,
    readGuardianReturnSeconds,
    resizeGuardianHealth,
    type GuardianFight,
} from "../../src/landmarks/guardianRule";

const fight = (): GuardianFight => ({ touches: [], fighters: 0 });

describe("a guardian's health", () => {
    it("is its band's ruled health, × (1 + 0.5 (n − 1)) for n in the fight, at most 8", () => {
        expect(readGuardianHealth(1, 1)).toBe(2000);
        expect(readGuardianHealth(1, 2)).toBe(3000);
        expect(readGuardianHealth(1, 8)).toBe(9000);
        expect(readGuardianHealth(1, 12)).toBe(9000);
        expect(readGuardianHealth(2, 1)).toBe(3000);
        expect(readGuardianHealth(3, 1)).toBe(15000);
        expect(readGuardianHealth(4, 1)).toBe(60000);
    });

    it("turns on its two knobs, each within its range", () => {
        expect(
            readGuardianHealth(1, 2, { healthScale: 2, fighterSlope: 0.75 }),
        ).toBe(2000 * 2 * 1.75);
        expect(guardianHealthScale).toEqual({ value: 1, min: 0.5, max: 2 });
        expect(guardianFighterSlope).toEqual({
            value: 0.5,
            min: 0.35,
            max: 0.75,
        });
        expect(() =>
            readGuardianHealth(1, 1, { healthScale: 3, fighterSlope: 0.5 }),
        ).toThrow(/healthScale/);
    });

    it("resizes keeping its fraction", () => {
        expect(
            resizeGuardianHealth({ current: 1500, maximum: 2000 }, 3000),
        ).toEqual({ current: 2250, maximum: 3000 });
        expect(
            resizeGuardianHealth({ current: 2000, maximum: 2000 }, 9000),
        ).toEqual({ current: 9000, maximum: 9000 });
    });
});

describe("who is in the fight", () => {
    it("counts those who hit it or were hit by it in the last 30 s, and the count only rises", () => {
        let held = fight();
        held = noteFightTouch(held, { player: "a", group: "g", atSeconds: 0 });
        held = noteFightTouch(held, { player: "b", group: "g", atSeconds: 5 });
        held = countFighters(held, 10);
        expect(held.fighters).toBe(2);
        //  At 40 s, a's touch is 40 s old and b's 35: two fell out, the
        //  count holds at 2.
        held = noteFightTouch(held, { player: "c", group: "h", atSeconds: 40 });
        held = countFighters(held, 40);
        expect(held.fighters).toBe(2);
        held = noteFightTouch(held, { player: "a", group: "g", atSeconds: 41 });
        held = noteFightTouch(held, { player: "d", group: "h", atSeconds: 41 });
        held = countFighters(held, 41);
        expect(held.fighters).toBe(3);
    });
});

describe("a guardian's return", () => {
    it("is 5, 10, 15 and 15 min after its fall in rings 1 to 4", () => {
        expect(readGuardianReturnSeconds(1)).toBe(5 * 60);
        expect(readGuardianReturnSeconds(2)).toBe(10 * 60);
        expect(readGuardianReturnSeconds(3)).toBe(15 * 60);
        expect(readGuardianReturnSeconds(4)).toBe(15 * 60);
    });
});

describe("a clear's spark", () => {
    const now = 1_000_000;
    const groups = [
        { group: "g", level: 3, sparks: [] },
        { group: "h", level: 3, sparks: [] },
    ];
    const credits = [
        { player: "a", group: "g" },
        { player: "b", group: "g" },
        { player: "c", group: "h" },
    ];

    it("pays each eligible group's first clear a spark of the band, and the record keeps the fall and the groups", () => {
        const judged = judgeGuardianClear(createGuardianRecord("fort"), {
            nowSeconds: now,
            band: 1,
            credits,
            groups,
        });
        expect(judged.sparks).toEqual([
            { group: "g", spark: Spark.BandOne },
            { group: "h", spark: Spark.BandOne },
        ]);
        expect(judged.record.clearedGroups).toEqual(["g", "h"]);
        expect(judged.record.fellAtSeconds).toBe(now);
    });

    it("pays a depth-4 spark to a level-11 group for its rise to 12, and none to a level-12 group, which rises no more", () => {
        const judge = (level: number) =>
            judgeGuardianClear(createGuardianRecord("heart"), {
                nowSeconds: now,
                band: 4,
                credits: [{ player: "a", group: "g" }],
                groups: [{ group: "g", level, sparks: [] }],
            });
        expect(judge(11).sparks).toEqual([
            { group: "g", spark: Spark.BandFour },
        ]);
        expect(judge(12).sparks).toEqual([]);
    });

    it("keeps no day's count of later clears: the record holds the fall and the groups alone", () => {
        const judged = judgeGuardianClear(
            { ...createGuardianRecord("fort"), clearedGroups: ["g"] },
            {
                nowSeconds: now,
                band: 1,
                credits: [{ player: "a", group: "g" }],
                groups: [{ group: "g", level: 4, sparks: [Spark.BandOne] }],
            },
        );
        expect(judged).toEqual({
            sparks: [],
            record: {
                site: "fort",
                fellAtSeconds: now,
                hasReturned: false,
                clearedGroups: ["g"],
            },
        });
    });

    it("reads a clear's spark against the next spark-gated rise, past a rise that takes none", () => {
        const atFive = { level: 5, sparks: [] as Spark[] };
        expect(isClearSparkDue(atFive, Spark.BandTwo)).toBe(true);
        expect(isClearSparkDue(atFive, Spark.BandOne)).toBe(false);
        expect(
            isClearSparkDue(
                { level: 5, sparks: [Spark.BandTwo] },
                Spark.BandTwo,
            ),
        ).toBe(false);
    });

    it("pays a group one spark a clear, first or later, only when it holds none its next rise can use and this band's serves it", () => {
        //  A first clear pays no group that holds a usable spark, nor one
        //  whose next rise this band's never serves.
        const first = judgeGuardianClear(createGuardianRecord("fort"), {
            nowSeconds: now,
            band: 1,
            credits: [
                { player: "a", group: "g" },
                { player: "b", group: "h" },
                { player: "c", group: "k" },
                { player: "d", group: "k" },
            ],
            groups: [
                { group: "g", level: 3, sparks: [Spark.BandOne] },
                { group: "h", level: 5, sparks: [] },
                { group: "k", level: 3, sparks: [] },
            ],
        });
        expect(first.sparks).toEqual([{ group: "k", spark: Spark.BandOne }]);
        const record = {
            ...createGuardianRecord("fort"),
            clearedGroups: ["g"],
        };
        const holding = judgeGuardianClear(record, {
            nowSeconds: now,
            band: 2,
            credits: [{ player: "a", group: "g" }],
            groups: [{ group: "g", level: 4, sparks: [Spark.BandTwo] }],
        });
        expect(holding.sparks).toEqual([]);
        const spent = judgeGuardianClear(record, {
            nowSeconds: now,
            band: 2,
            credits: [{ player: "a", group: "g" }],
            groups: [{ group: "g", level: 4, sparks: [] }],
        });
        expect(spent.sparks).toEqual([{ group: "g", spark: Spark.BandTwo }]);
        //  Level 2's next spark-needing rise is to 4, which band 1 serves:
        //  one spark, then none while it holds it.
        const low = judgeGuardianClear(record, {
            nowSeconds: now,
            band: 1,
            credits: [{ player: "a", group: "g" }],
            groups: [{ group: "g", level: 2, sparks: [] }],
        });
        expect(low.sparks).toEqual([{ group: "g", spark: Spark.BandOne }]);
        const lowHolding = judgeGuardianClear(record, {
            nowSeconds: now,
            band: 1,
            credits: [{ player: "a", group: "g" }],
            groups: [{ group: "g", level: 2, sparks: [Spark.BandOne] }],
        });
        expect(lowHolding.sparks).toEqual([]);
        //  Level 5's next spark-gated rise is to 7 and needs band 2.
        const deeper = judgeGuardianClear(record, {
            nowSeconds: now,
            band: 1,
            credits: [{ player: "a", group: "g" }],
            groups: [{ group: "g", level: 5, sparks: [] }],
        });
        expect(deeper.sparks).toEqual([]);
    });

    it("pays a lone player no spark, and keeps the player's clear", () => {
        const judged = judgeGuardianClear(createGuardianRecord("fort"), {
            nowSeconds: now,
            band: 1,
            credits: [{ player: "a", group: "player:a" }],
            groups: [],
        });
        expect(judged.sparks).toEqual([]);
        expect(judged.record.clearedGroups).toEqual(["player:a"]);
    });

    it("keeps a living guardian at 1 or more through a resize", () => {
        expect(
            resizeGuardianHealth({ current: 1, maximum: 9000 }, 2000),
        ).toEqual({ current: 1, maximum: 2000 });
    });
});
