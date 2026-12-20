// @vitest-environment node
import { describe, expect, it } from "vitest";
import { Material, readRiseCost } from "../../src/gathering/resources";
import { benchUnlocks, BenchItem, listUnlocked } from "../../src/lantern/bench";
import {
    ladder,
    LadderRise,
    LadderStep,
    readKitEmbers,
    requireOpenLevel,
    readWildCoal,
} from "../../src/lantern/ladder";
import { readSparkBand, readSparksSpent } from "../../src/lantern/sparks";
import { readSparkNeed } from "../../src/lantern/needSources";
import { readTankSeconds } from "../../src/lantern/lantern";
import { readHealSlots } from "../../src/deep/heals";
import { sitePay } from "../../src/landmarks/pay";
import { NightDifficulty } from "../../src/night/difficulty";
import { readNightRow } from "../../src/night/table";

//  The ladder as one table: each level's way up, stake, tank and what it
//  opens, and the pay by ring, as the design page's "The ladder" gives
//  them. Every rule that reads a level's number reads it here.

describe("the ladder", () => {
    it("holds twelve levels, whose stakes sum to 3,035 embers and 138 iron", () => {
        expect(ladder.map((row) => row.level)).toEqual([
            1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12,
        ]);
        const sum = (material: Material) =>
            ladder.reduce(
                (total, row) => total + (row.stake[material] ?? 0),
                0,
            );
        expect(sum(Material.Ember)).toBe(3035);
        expect(sum(Material.Iron)).toBe(138);
        expect(ladder[2].stake).toEqual({
            [Material.Ember]: 40,
            [Material.Wood]: 80,
        });
        expect(ladder[11].stake).toEqual({
            [Material.Ember]: 600,
            [Material.Heartwood]: 480,
            [Material.Iron]: 30,
            [Material.Sulfur]: 240,
        });
    });

    it("stakes level 3 past the first win and inside the win and a camp's chest", () => {
        //  A solo's first held night pays its pot and its drop's embers;
        //  a band-1 burnt camp's chest pays its sure embers. Each side
        //  keeps 4 embers of margin, so a stray coal never skips the camp
        //  and the camp's chest alone always pays the rest.
        const first = readNightRow(2);
        const win =
            first.pot[NightDifficulty.Standard] +
            (first.drop[Material.Ember] ?? 0);
        const chest = sitePay.camp[1].sure.reduce(
            (sum, { item, count }) =>
                item === Material.Ember && typeof count === "number"
                    ? sum + count
                    : sum,
            0,
        );
        const stake = readRiseCost(3)[Material.Ember] ?? 0;
        expect(win).toBe(36);
        expect(chest).toBe(8);
        expect(stake - win).toBe(4);
        expect(win + chest - stake).toBe(4);
    });

    it("stakes each rise from its row", () => {
        expect(readRiseCost(4)).toEqual({
            [Material.Ember]: 45,
            [Material.Sulfur]: 96,
        });
        expect(readRiseCost(6)).toEqual({
            [Material.Ember]: 150,
            [Material.Blackwood]: 160,
            [Material.Iron]: 8,
        });
        //  Level 1 plants: the nearest rise's stake, level 2's nothing.
        expect(readRiseCost(1)).toEqual({});
    });

    it("raises 4, 7 and 10 on a guardian's spark and 12 on the Heart's", () => {
        expect(ladder.map((row) => row.rise)).toEqual([
            LadderRise.Planting,
            LadderRise.Night,
            LadderRise.Night,
            LadderRise.Spark,
            LadderRise.Night,
            LadderRise.Night,
            LadderRise.Spark,
            LadderRise.Night,
            LadderRise.Night,
            LadderRise.Spark,
            LadderRise.Night,
            LadderRise.Heart,
        ]);
        expect(ladder.map((row) => readSparkBand(row.level))).toEqual([
            0, 0, 0, 1, 0, 0, 2, 0, 0, 3, 0, 4,
        ]);
        //  The rings a home lays: one for each spark spent.
        expect([3, 4, 6, 7, 9, 10, 11, 12].map(readSparksSpent)).toEqual([
            0, 1, 1, 2, 2, 3, 3, 4,
        ]);
    });

    it("names where each need of a rise comes from, the spark's guardian among them", () => {
        const needs = [4, 7, 10, 12].map((level) => {
            const band = readSparkBand(level);
            return band === 0 ? null : readSparkNeed(band);
        });
        expect(needs).toEqual([
            "a Deep 1 or deeper guardian's spark, from a watch fort or the Heart",
            "a Deep 2 or deeper guardian's spark, from a watch fort or the Heart",
            "a Deep 3 or deeper guardian's spark, from a watch fort or the Heart",
            "a Deep 4 spark, from the Heart",
        ]);
    });

    it("fills a tank of 72 hours through level 6, then 96 to 168", () => {
        expect(ladder.map((row) => row.tankHours)).toEqual([
            72, 72, 72, 72, 72, 72, 96, 108, 120, 144, 156, 168,
        ]);
        expect(readTankSeconds(1)).toBe(72 * 3600);
        expect(readTankSeconds(12)).toBe(168 * 3600);
    });

    it("opens something at every level from 2", () => {
        for (const row of ladder.slice(1))
            expect(row.opens.length, `level ${row.level}`).toBeGreaterThan(0);
    });

    it("opens each entry at one level only", () => {
        const opens = ladder.flatMap((row) => row.opens);
        expect(
            opens.filter((open, index) => opens.indexOf(open) !== index),
        ).toEqual([]);
    });

    it("opens every bench row at the level the design page's ladder names", () => {
        expect(
            Object.fromEntries(
                benchUnlocks.map(({ item, level }) => [item, level]),
            ),
        ).toEqual({
            [BenchItem.Pick]: 1,
            [BenchItem.Bandage]: 1,
            [BenchItem.RevolverCharcoalRounds]: 2,
            [BenchItem.RifleCharcoalRounds]: 2,
            [BenchItem.SingleShotRifle]: 3,
            [BenchItem.DoubleAction]: 4,
            [BenchItem.RifledSingleShot]: 4,
            [BenchItem.BlackwoodAxe]: 4,
            [BenchItem.BlackwoodPick]: 4,
            [BenchItem.Tonic]: 5,
            [BenchItem.BlackwoodRevolver]: 6,
            [BenchItem.MagazineRefit]: 6,
            [BenchItem.HeartwoodAxe]: 7,
            [BenchItem.HeartwoodPick]: 7,
            [BenchItem.RevolverHeartCharcoalRounds]: 7,
            [BenchItem.RifleHeartCharcoalRounds]: 7,
            [BenchItem.HeartwoodRevolver]: 8,
            [BenchItem.HeartwoodRifle]: 9,
            [BenchItem.FinishedClaim]: 12,
        });
        expect(listUnlocked(3).map((unlock) => unlock.item)).not.toContain(
            BenchItem.DoubleAction,
        );
        expect(listUnlocked(4).map((unlock) => unlock.item)).toContain(
            BenchItem.DoubleAction,
        );
    });

    it("opens doors at 2, windows and stairs at 3, the garden bed at 4 and the blackwood facing at 11 as steps the hammer builds, with no bench row", () => {
        expect(requireOpenLevel(LadderStep.Doors)).toBe(2);
        expect(requireOpenLevel(LadderStep.Windows)).toBe(3);
        expect(requireOpenLevel(LadderStep.Stairs)).toBe(3);
        expect(requireOpenLevel(LadderStep.GardenBed)).toBe(4);
        expect(requireOpenLevel(LadderStep.BlackwoodFacing)).toBe(11);
        //  The bench's own ids for the three, which the hammer now builds.
        const benchItems: string[] = Object.values(BenchItem);
        for (const id of ["door", "window", "blackwood-facing"])
            expect(benchItems, id).not.toContain(id);
    });

    it("keeps the larger chest and the heal slots as rows of their own, and no pack step, which is parked", () => {
        expect(requireOpenLevel(LadderStep.LargerChest)).toBe(5);
        const steps: string[] = Object.values(LadderStep);
        expect(steps.filter((step) => step.startsWith("pack"))).toEqual([]);
        expect(requireOpenLevel(LadderStep.HealSlotThree)).toBe(6);
        expect(requireOpenLevel(LadderStep.HealSlotFour)).toBe(10);
        expect([1, 5, 6, 9, 10, 12].map(readHealSlots)).toEqual([
            2, 2, 3, 3, 4, 4,
        ]);
    });

    it("prices each level's kit in embers beside the level that opens it", () => {
        //  The double action's 60, the rifled single shot's 163 and the two
        //  grade-2 tools' 20 each.
        expect(readKitEmbers(4)).toBe(263);
        //  The heavy refit's 304, which carries the brace and the lens.
        expect(readKitEmbers(9)).toBe(304);
        expect(readKitEmbers(10)).toBe(0);
    });
});

describe("pay by ring", () => {
    it("pays a wild common 1 to 4 embers by ring, a thrower 3 times and a heavy 5 times", () => {
        expect(
            [1, 2, 3, 4].map((ring) => readWildCoal("common", ring)),
        ).toEqual([1, 2, 3, 4]);
        expect(readWildCoal("thrower", 1)).toBe(3);
        expect(readWildCoal("common", 3)).toBe(3);
        expect(readWildCoal("heavy", 2)).toBe(10);
        //  Inside the line, and past the deepest ring, the nearest ring's.
        expect(readWildCoal("common", 0)).toBe(1);
        expect(readWildCoal("common", 5)).toBe(4);
    });
});
