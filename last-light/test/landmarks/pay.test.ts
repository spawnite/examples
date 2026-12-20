// @vitest-environment node
import { afterAll, describe, expect, it, vi } from "vitest";
import { createGroundSurface } from "@spawnite/engine/core";
import { heightfieldMapSchema } from "@spawnite/schema";
import { readSiteId } from "../../src/gathering/bands";
import { listForestSitesOn } from "../../src/gathering/forestSites";
import { readSiteYield } from "../../src/gathering/nodes";
import { placeInYard, sulfurWorkings } from "../../src/landmarks/sites";
import valleyMap from "../../src/maps/valley.json";
import { Material, nodeGathers, NodeKind } from "../../src/gathering/kinds";
import { HealItem } from "../../src/deep/heals";
import { BenchItem, readBenchUnlock } from "../../src/lantern/bench";
import {
    PayTier,
    readOpenerRing,
    ringWoodItem,
    rollPay,
    sitePay,
    tonicLevel,
    type PayRow,
} from "../../src/landmarks/pay";
import { craftedRoundItems, RoundKind } from "../../src/weapons/arms";
import { GunFamily } from "../../src/weapons/gunFamily";

//  The Deep's one pay table and its roll: each row's sure part, a pinned
//  draw of each lot, and the cache's three draws read by the opener's
//  level from one seed.

/** A stream that hands back `values` in order, then 0.999 for the count
 *  draws a test does not pin. */
function pinned(...values: number[]) {
    let index = 0;
    return () => values[index++] ?? 0.999;
}

const hotRevolver = craftedRoundItems[GunFamily.Revolver][RoundKind.Charcoal];
const hotRifle = craftedRoundItems[GunFamily.Rifle][RoundKind.Charcoal];
const topRifle = craftedRoundItems[GunFamily.Rifle][RoundKind.HeartCharcoal];

vi.hoisted(() => vi.stubEnv("SCENE_GAME_MAP", "valley"));
afterAll(() => vi.unstubAllEnvs());

describe("a camp's chest", () => {
    it("pays every credited player its ring's embers, 8, 12, 16 and 20, and nothing more on a dry roll", () => {
        const embers = ([1, 2, 3, 4] as const).map((ring) =>
            rollPay(sitePay.camp[ring], { ring, level: 4 }, pinned(0.99)),
        );
        expect(embers.every((roll) => roll.tier === PayTier.Floor)).toBe(true);
        expect(embers.map((roll) => roll.stacks)).toEqual([
            [{ item: Material.Ember, count: 8 }],
            [{ item: Material.Ember, count: 12 }],
            [{ item: Material.Ember, count: 16 }],
            [{ item: Material.Ember, count: 20 }],
        ]);
    });

    it("rolls one draw on top: a trunk of the ring's wood at 25%, sulfur at 10%, a bandage or six hot rounds at 2.5% each, a hoard at 2%", () => {
        const camp = (ring: 1 | 2 | 3 | 4, ...draws: number[]) =>
            rollPay(sitePay.camp[ring], { ring, level: 4 }, pinned(...draws))
                .stacks;
        //  0 to 0.25: one trunk's yield of the ring's wood.
        expect(camp(1, 0.1)).toContainEqual({
            item: Material.Wood,
            count: nodeGathers[NodeKind.MarkedTree].yield,
        });
        expect(camp(2, 0.2)).toContainEqual({
            item: Material.Blackwood,
            count: nodeGathers[NodeKind.Blackwood].yield,
        });
        expect(camp(4, 0.24)).toContainEqual({
            item: Material.Heartwood,
            count: nodeGathers[NodeKind.Heartwood].yield,
        });
        //  0.25 to 0.35: 16 to 24 sulfur, the count's own draw.
        expect(camp(1, 0.3, 0)).toContainEqual({
            item: Material.Sulfur,
            count: 16,
        });
        expect(camp(1, 0.34, 0.99)).toContainEqual({
            item: Material.Sulfur,
            count: 24,
        });
        //  0.35 to 0.375 a bandage, to 0.4 six hot revolver rounds.
        expect(camp(3, 0.36)).toContainEqual({
            item: HealItem.Bandage,
            count: 1,
        });
        expect(camp(3, 0.38)).toContainEqual({
            item: hotRevolver.item,
            count: 6,
        });
        //  0.4 to 0.42: the hoard, five times the floor in all.
        expect(
            rollPay(sitePay.camp[2], { ring: 2, level: 4 }, pinned(0.36)).tier,
        ).toBe(PayTier.Draw);
        expect(
            rollPay(sitePay.camp[2], { ring: 2, level: 4 }, pinned(0.41)).tier,
        ).toBe(PayTier.Hoard);
        expect(camp(2, 0.41)).toEqual([{ item: Material.Ember, count: 60 }]);
        //  From 0.42: nothing more.
        expect(camp(2, 0.43)).toEqual([{ item: Material.Ember, count: 12 }]);
    });

    it("turns from one lot to the next at each chance's edge", () => {
        const items = (roll: number) =>
            rollPay(sitePay.camp[1], { ring: 1, level: 4 }, pinned(roll, 0))
                .stacks.slice(1)
                .map((each) => each.item);
        const edges: [number, string[]][] = [
            [0.249, [Material.Wood]],
            [0.251, [Material.Sulfur]],
            [0.349, [Material.Sulfur]],
            [0.351, [HealItem.Bandage]],
            [0.374, [HealItem.Bandage]],
            [0.376, [hotRevolver.item]],
            [0.399, [hotRevolver.item]],
            [0.401, []],
            [0.419, []],
            [0.421, []],
        ];
        for (const [roll, expected] of edges)
            expect(items(roll), `${roll}`).toEqual(expected);
        expect(
            rollPay(sitePay.camp[1], { ring: 1, level: 4 }, pinned(0.419)).tier,
        ).toBe(PayTier.Hoard);
        expect(
            rollPay(sitePay.camp[1], { ring: 1, level: 4 }, pinned(0.421)).tier,
        ).toBe(PayTier.Floor);
    });

    it("refuses a second lot that names no draw of its row, rather than pay nothing", () => {
        const row: PayRow = {
            sure: [{ item: Material.Ember, count: 1 }],
            draws: [{ lots: [{ chance: 1, again: [3] }] }],
        };
        expect(() => rollPay(row, { ring: 1, level: 1 }, pinned(0))).toThrow(
            "no draw 3",
        );
    });
    it("refuses a second lot that lands on another second lot, rather than pay nothing", () => {
        const row: PayRow = {
            sure: [{ item: Material.Ember, count: 1 }],
            draws: [{ lots: [{ chance: 1, again: [0] }] }],
        };
        expect(() => rollPay(row, { ring: 1, level: 1 }, pinned(0))).toThrow(
            "asks for a third",
        );
    });
});

describe("a fort's chest", () => {
    it("pays three of its ring's camps' embers and one sure night supply: a tonic from the tonic's level, a bandage below it", () => {
        expect(tonicLevel).toBe(readBenchUnlock(BenchItem.Tonic).level);
        const fort = (ring: 1 | 2 | 3 | 4, level: number) =>
            rollPay(sitePay.fort[ring], { ring, level }, pinned(0.99)).stacks;
        expect(fort(1, 4)).toEqual([
            { item: Material.Ember, count: 24 },
            { item: HealItem.Bandage, count: 1 },
        ]);
        expect(fort(2, 5)).toEqual([
            { item: Material.Ember, count: 36 },
            { item: HealItem.Tonic, count: 1 },
        ]);
        //  The Heart is the ring-4 fort.
        expect(fort(4, 12)).toEqual([
            { item: Material.Ember, count: 60 },
            { item: HealItem.Tonic, count: 1 },
        ]);
    });
});

describe("the PvP cache", () => {
    it.each([
        [1, 1],
        [3, 1],
        [4, 2],
        [6, 2],
        [7, 3],
        [9, 3],
        [10, 4],
        [12, 4],
    ])(
        "reads a level-%i opener's ring as its kit's depth, %i",
        (level, ring) => {
            expect(readOpenerRing(level)).toBe(ring);
        },
    );

    //  One window's stream: the sum's draw, then draw one, draw two and
    //  draw three, with a count's draw after each lot that has one.
    const windowDraws = [0.5, 0.2, 0.7, 0.3, 0.4, 0.1];

    it("pays its sum and three draws, picked from one window's draws by a level-3 opener's table", () => {
        expect(
            rollPay(
                sitePay.cache,
                { ring: readOpenerRing(3), level: 3 },
                pinned(...windowDraws),
            ).stacks,
        ).toEqual([
            //  0.5 of 120 to 160.
            { item: Material.Ember, count: 140 },
            //  Draw one, 0.2: hot rifle rounds, the kit to level 6. Draw
            //  three, 0.3, is a second lot of draw one or two: 0.4 picks
            //  draw one, and 0.1 its hot rounds again.
            { item: hotRifle.item, count: 12 },
            //  Draw two, 0.7: the opener's ring's wood, two trunks.
            {
                item: Material.Wood,
                count: 2 * nodeGathers[NodeKind.MarkedTree].yield,
            },
        ]);
    });

    it("reads the same window's draws through a level-9 opener's table", () => {
        const { stacks } = rollPay(
            sitePay.cache,
            { ring: readOpenerRing(9), level: 9 },
            pinned(...windowDraws),
        );
        expect(stacks).toEqual([
            { item: Material.Ember, count: 140 },
            //  From level 7 the kit is top rounds or a tonic: 0.2 and 0.1
            //  take the top rounds twice.
            { item: topRifle.item, count: 12 },
            {
                item: Material.Heartwood,
                count: 2 * nodeGathers[NodeKind.Heartwood].yield,
            },
        ]);
    });

    it("turns the kit from hot rifle rounds to top rounds between levels 6 and 7, the repeated kit draw too", () => {
        const kit = (level: number) =>
            rollPay(
                sitePay.cache,
                { ring: readOpenerRing(level), level },
                pinned(...windowDraws),
            ).stacks[1];
        expect(kit(6)).toEqual({ item: hotRifle.item, count: 12 });
        expect(kit(7)).toEqual({ item: topRifle.item, count: 12 });
    });

    it("turns the kit's heal from bandages to a tonic between levels 6 and 7, the repeated kit draw too", () => {
        //  The sum, draw one at 0.7, draw two at 0.2 and its count, draw
        //  three at 0.4 picking draw one at 0.1, and its lot at 0.8.
        const heal = { [HealItem.Bandage]: true, [HealItem.Tonic]: true };
        const heals = (level: number) =>
            rollPay(
                sitePay.cache,
                { ring: readOpenerRing(level), level },
                pinned(0.5, 0.7, 0.2, 0.3, 0.4, 0.1, 0.8),
            ).stacks.filter((each) => each.item in heal);
        expect(heals(6)).toEqual([{ item: HealItem.Bandage, count: 4 }]);
        expect(heals(7)).toEqual([{ item: HealItem.Tonic, count: 2 }]);
    });

    it("makes the sum three times its draw in all one time in ten, at draw three", () => {
        const opener = { ring: 1, level: 3 } as const;
        //  The sum, the kit, the raw, the sulfur's count, then draw three.
        const jackpot = rollPay(
            sitePay.cache,
            opener,
            pinned(0, 0.7, 0.2, 0.5, 0.901),
        );
        expect(jackpot.tier).toBe(PayTier.Hoard);
        expect(jackpot.stacks).toEqual([
            { item: Material.Ember, count: 360 },
            { item: HealItem.Bandage, count: 2 },
            { item: Material.Sulfur, count: 40 },
        ]);
        expect(
            rollPay(sitePay.cache, opener, pinned(0.999, 0.7, 0.2, 0.5, 0.901))
                .stacks[0],
        ).toEqual({ item: Material.Ember, count: 480 });
        //  Just under the tenth, draw three repeats draw one instead.
        const repeat = rollPay(
            sitePay.cache,
            opener,
            pinned(0, 0.7, 0.2, 0.5, 0.899, 0, 0),
        );
        expect(repeat.tier).toBe(PayTier.Draw);
        expect(repeat.stacks).toEqual([
            { item: Material.Ember, count: 120 },
            { item: HealItem.Bandage, count: 2 },
            { item: Material.Sulfur, count: 40 },
            { item: hotRifle.item, count: 6 },
        ]);
    });

    it("names only embers, sulfur, a ring's wood, a bandage, a tonic and crafted rounds in any row: never a spark, a gun, a tool, a coat, a look or a kiln good", () => {
        const allowed = new Set<string>([
            Material.Ember,
            Material.Sulfur,
            ringWoodItem,
            HealItem.Bandage,
            HealItem.Tonic,
            hotRevolver.item,
            hotRifle.item,
            topRifle.item,
        ]);
        const rows: PayRow[] = [
            ...Object.values(sitePay.camp),
            ...Object.values(sitePay.fort),
            sitePay.cache,
        ];
        for (const row of rows) {
            for (const stack of row.sure)
                expect(allowed, stack.item).toContain(stack.item);
            for (const draw of row.draws)
                for (const lot of draw.lots)
                    if ("give" in lot)
                        for (const stack of lot.give)
                            expect(allowed, stack.item).toContain(stack.item);
        }
    });
});

describe("each place's items, by its level", () => {
    /** Each item a lot of `row` can give an opener at `level`. */
    const readItems = (row: PayRow, level: number) => {
        const items = new Set<string>(row.sure.map((stack) => stack.item));
        for (const draw of row.draws)
            for (const lot of draw.lots) {
                const [from, to] = lot.levels ?? [1, 12];
                if ("give" in lot && level >= from && level <= to)
                    for (const stack of lot.give) items.add(stack.item);
            }
        return [...items].sort();
    };
    const levels = Array.from({ length: 12 }, (_, index) => index + 1);

    it("gives a camp embers, sulfur, its wood, a bandage and hot revolver rounds at every level, never a tonic or top rounds", () => {
        const camp = [
            Material.Ember,
            Material.Sulfur,
            ringWoodItem,
            HealItem.Bandage,
            hotRevolver.item,
        ].sort();
        for (const ring of [1, 2, 3, 4] as const)
            for (const level of levels)
                expect(readItems(sitePay.camp[ring], level)).toEqual(camp);
    });

    it("gives a fort embers and a bandage below the tonic's level, and a tonic from it", () => {
        for (const ring of [1, 2, 3, 4] as const)
            for (const level of levels)
                expect(readItems(sitePay.fort[ring], level)).toEqual(
                    [
                        Material.Ember,
                        level < tonicLevel ? HealItem.Bandage : HealItem.Tonic,
                    ].sort(),
                );
    });

    it("gives the cache hot rifle rounds and bandages to level 6, and top rifle rounds and a tonic from 7, never both", () => {
        const raw = [Material.Ember, Material.Sulfur, ringWoodItem];
        for (const level of levels)
            expect(readItems(sitePay.cache, level)).toEqual(
                [
                    ...raw,
                    ...(level < 7
                        ? [hotRifle.item, HealItem.Bandage]
                        : [topRifle.item, HealItem.Tonic]),
                ].sort(),
            );
    });
});

it("raises the guaranteed reward at every deeper depth each site kind occupies", () => {
    const ground = createGroundSurface(heightfieldMapSchema.parse(valleyMap));
    const sites = new Map(
        listForestSitesOn(ground).map((site) => [site.id, site]),
    );
    const depths = [1, 2, 3, 4] as const;
    const sulfur = depths.map((band) =>
        sulfurWorkings
            .filter((working) => working.band === band)
            .map((working) =>
                working.nodes.reduce((total, { kind, at }) => {
                    const { x, z } = placeInYard(working, at);
                    const node = sites.get(readSiteId(kind, x, z));
                    if (!node)
                        throw new Error(
                            "The working has a missing vein: " + working.id,
                        );
                    const amount = readSiteYield(node);
                    expect(amount, working.id).toBe(8 * (band + 2));
                    return total + amount;
                }, 0),
            ),
    );
    const floor = (row: PayRow) =>
        row.sure
            .filter(({ item }) => item === Material.Ember)
            .reduce(
                (total, { count }) =>
                    total + (typeof count === "number" ? count : count[0]),
                0,
            );
    //  18, 24, 40 and 48 sulfur before the sulfur's unit.
    expect(sulfur.map((totals) => [...new Set(totals)])).toEqual([
        [144],
        [192],
        [320],
        [384],
    ]);
    const cases = [
        {
            kind: "camp",
            counts: depths.map((band) => [floor(sitePay.camp[band])]),
        },
        {
            kind: "fort through the Heart",
            counts: depths.map((band) => [floor(sitePay.fort[band])]),
        },
        { kind: "sulfur working", counts: sulfur },
    ];
    for (const { kind, counts } of cases) {
        let previousHigh = 0;
        for (const [index, values] of counts.entries()) {
            const site = kind + ", depth " + depths[index];
            expect(values.length, site).toBeGreaterThan(0);
            expect(values.every(Number.isFinite), site).toBe(true);
            expect(Math.min(...values), site).toBeGreaterThan(previousHigh);
            previousHigh = Math.max(...values);
        }
    }
});
