// @vitest-environment node
import { describe, expect, it } from "vitest";
import { Material } from "../../src/gathering/resources";
import {
    ladder,
    LadderRise,
    LadderStep,
    readLadderLevel,
    readRiseCost,
} from "../../src/lantern/ladder";
import {
    LadderGift,
    LadderState,
    readLadderRows,
} from "../../src/lantern/ladderRows";
import { BenchItem } from "../../src/lantern/benchItem";
import { materialSources } from "../../src/lantern/needSources";
import { Spark } from "../../src/lantern/sparks";
import { readNightRow } from "../../src/night/table";
import {
    CostKind,
    listTrackRegions,
    pickTrackGifts,
    readLadderPanel,
    readOpenLevel,
    stepLevel,
    type LadderFacts,
} from "../../src/hud/ladderView";

//  The ladder screen as plain data: what a level's panel lists for one
//  home, and what the track shows. Every number is the ladder's own row.

const facts = (over: Partial<LadderFacts> = {}): LadderFacts => ({
    homeLevel: 4,
    putIn: {},
    sparks: [],
    isStaked: false,
    ...over,
});

const readPanel = (level: number, over: Partial<LadderFacts> = {}) =>
    readLadderPanel(facts(over), level);

describe("a level's panel", () => {
    it("lists the next level's costs as put in of needed, with where each comes from", () => {
        const stake = readRiseCost(5);
        const panel = readPanel(5, {
            putIn: { [Material.Ember]: 10_000, [Material.Blackwood]: 9 },
        });
        expect(panel.state).toBe(LadderState.Next);
        expect(
            panel.costs.map(({ key, needed, putIn, short }) => ({
                key,
                needed,
                putIn,
                short,
            })),
        ).toEqual([
            //  Never more than the need.
            {
                key: Material.Ember,
                needed: stake.ember,
                putIn: stake.ember,
                short: 0,
            },
            {
                key: Material.Blackwood,
                needed: stake.blackwood,
                putIn: 9,
                short: (stake.blackwood ?? 0) - 9,
            },
        ]);
        for (const { key, source } of panel.costs)
            expect(source.toLowerCase()).toBe(
                materialSources[key as Material].toLowerCase(),
            );
        expect(panel.night).toEqual({
            waves: readNightRow(5).waves.length,
            isDone: false,
        });
        expect(panel.isPlanting).toBe(false);
        expect(panel.gives).toEqual(readLadderRows(4)[4].gives);
    });

    it("shows a level beyond the next with its costs and no put-in count", () => {
        const panel = readPanel(10, {
            putIn: { [Material.Ember]: 10_000 },
            sparks: [Spark.BandThree],
        });
        expect(panel.state).toBe(LadderState.Later);
        for (const cost of panel.costs) {
            expect(cost.putIn).toBeNull();
            expect(cost.short).toBe(0);
        }
        const { stake } = readLadderLevel(10);
        expect(panel.costs.map(({ key, needed }) => [key, needed])).toEqual([
            [CostKind.Spark, 1],
            ...Object.entries(stake),
        ]);
    });

    it("shows a reached level as paid, with no count to put in", () => {
        const panel = readPanel(3);
        expect(panel.state).toBe(LadderState.Reached);
        expect(panel.costs.map(({ needed }) => needed)).toEqual(
            Object.values(readLadderLevel(3).stake),
        );
        for (const cost of panel.costs) {
            expect(cost.putIn).toBeNull();
            expect(cost.isPaid).toBe(true);
        }
        expect(panel.night?.isDone).toBe(true);
    });

    it("asks nothing but planting at level 1, and names what a home starts with", () => {
        const panel = readPanel(1);
        expect(panel.costs).toEqual([]);
        expect(panel.night).toBeNull();
        expect(panel.isPlanting).toBe(true);
        expect(panel.state).toBe(LadderState.Reached);
        expect(panel.gives.map(({ key }) => key)).toEqual([
            BenchItem.Pick,
            BenchItem.Bandage,
            LadderGift.HomePieces,
            LadderGift.Light,
            LadderGift.Tank,
        ]);
    });

    it("opens a player with no home on level 1, next, with nothing put in anywhere", () => {
        const none = { homeLevel: 0 };
        expect(readOpenLevel(0)).toBe(1);
        const panel = readPanel(1, none);
        expect(panel.state).toBe(LadderState.Next);
        expect(panel.isPlanting).toBe(true);
        for (const { level } of ladder)
            for (const cost of readPanel(level, {
                ...none,
                putIn: { [Material.Ember]: 10_000 },
            }).costs)
                expect(cost.putIn).toBeNull();
    });

    it("lists level 12's four materials, the Heart's spark and the night", () => {
        const panel = readPanel(12, { homeLevel: 11 });
        expect(readLadderLevel(12).rise).toBe(LadderRise.Heart);
        expect(panel.costs.map(({ key }) => key)).toEqual([
            CostKind.Spark,
            ...Object.keys(readLadderLevel(12).stake),
        ]);
        expect(panel.costs[0]).toMatchObject({
            name: "The Heart's spark",
            source: "Beat the Heart",
            needed: 1,
            putIn: 0,
            short: 1,
        });
        expect(panel.night?.waves).toBe(readNightRow(12).waves.length);
    });

    it("opens a home at the top on its own level, reached", () => {
        expect(readOpenLevel(12)).toBe(12);
        expect(readPanel(12, { homeLevel: 12 }).state).toBe(
            LadderState.Reached,
        );
    });

    it("counts the group's spark where it serves, as the rise takes it", () => {
        const readSpark = (sparks: Spark[]) =>
            readPanel(4, { homeLevel: 3, sparks }).costs[0];
        expect(readSpark([]).putIn).toBe(0);
        expect(readSpark([Spark.BandOne]).putIn).toBe(1);
        //  A deeper one serves.
        expect(readSpark([Spark.BandThree]).putIn).toBe(1);
        expect(
            readPanel(7, { homeLevel: 6, sparks: [Spark.BandOne] }).costs[0]
                .putIn,
        ).toBe(0);
    });

    it("counts what is put in, and everything while the rising night is fought", () => {
        const panel = readPanel(5, { isStaked: true });
        expect(panel.tally).toBe("Put in / needed");
        expect(readPanel(5).tally).toBe("Put in / needed");
        expect(readPanel(6).tally).toBeNull();
        expect(readPanel(4).tally).toBeNull();
        for (const cost of panel.costs) {
            expect(cost.putIn).toBe(cost.needed);
            expect(cost.short).toBe(0);
        }
    });
});

describe("the track", () => {
    it("opens on the next level, and steps within the 12", () => {
        expect(readOpenLevel(4)).toBe(5);
        expect(stepLevel(5, 1)).toBe(6);
        expect(stepLevel(1, -1)).toBe(1);
        expect(stepLevel(12, 1)).toBe(12);
    });

    it("gives each level an icon or two, what it opens before what grows", () => {
        for (const { level, gives } of readLadderRows(0)) {
            const gifts = pickTrackGifts(gives);
            expect(gifts.length, `level ${level}`).toBeGreaterThanOrEqual(1);
            expect(gifts.length, `level ${level}`).toBeLessThanOrEqual(2);
        }
        const [first, second] = pickTrackGifts(readLadderRows(0)[4].gives);
        expect([first.key, second.key]).toEqual([
            LadderStep.LargerChest,
            BenchItem.Tonic,
        ]);
        //  A level that opens nothing shows what grows.
        expect(pickTrackGifts(readLadderRows(0)[11].gives)[0].key).toBe(
            LadderGift.Tank,
        );
    });

    it("names the four stretches of ground the ladder's rings open", () => {
        expect(listTrackRegions()).toEqual([
            { name: "The valley and Deep 1", from: 1, to: 3 },
            { name: "Deep 2", from: 4, to: 6 },
            { name: "Deep 3", from: 7, to: 9 },
            { name: "Deep 4", from: 10, to: 12 },
        ]);
    });
});
