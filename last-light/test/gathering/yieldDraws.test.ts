import { expect, it } from "vitest";
import {
    benchCosts,
    deepPlainWoodYield,
    firstTierSwings,
    Material,
    nodeGathers,
    NodeKind,
    readStrokePay,
    readTierPay,
    readVariedYield,
    toolTiers,
    type ToolTier,
} from "../../src/gathering/resources";
import { readSiteId } from "../../src/gathering/bands";
import { BenchItem } from "../../src/lantern/bench";
import { firstBellBandages } from "../../src/lantern/bell";
import { readTreePays, readTreeTotal } from "./treePays";

//  Wood's two draws: what a tree holds and what each hit pays, over a
//  woodland of sites, so the averages here are what a player gathers.

const tree = nodeGathers[NodeKind.MarkedTree];
const axes = toolTiers.filter(({ tool }) => tool === tree.tool);
const woodland = Array.from({ length: 4_000 }, (_, index) =>
    readSiteId(NodeKind.MarkedTree, (index % 80) * 7.3, (index / 80) * 6.1),
);
const readMean = (counts: readonly number[]) =>
    counts.reduce((sum, count) => sum + count, 0) / counts.length;

/** What each hit at `tier` pays from the tree at `siteId`, to its fall. */
function fell(siteId: string, tier: ToolTier) {
    const pays = readTreePays(siteId, { tier });
    const paid = pays.reduce((sum, pay) => sum + pay, 0);
    return { total: readTreeTotal(siteId), paid, pays };
}

it.each([
    { name: "Axe", strokes: [1, 2, 3], stroke: 2, take: 32 },
    { name: "Blackwood axe", strokes: [2, 3, 4], stroke: 3, take: 36 },
    { name: "Heartwood axe", strokes: [4, 5, 6], stroke: 5, take: 40 },
])(
    "pays $strokes wood a hit with the $name, $stroke on average, and $take a tree on average",
    ({ name, strokes, stroke, take }) => {
        const tier = axes.find(({ displayName }) => displayName === name);
        if (!tier) throw new Error(`No ${name}.`);
        const trees = woodland.map((siteId) => fell(siteId, tier));
        const hits = trees.flatMap(({ pays }) => pays.slice(0, -1));
        //  Today's share, and near as many hits either side of it.
        expect(readTierPay(tree, tree.yield, tier)).toMatchObject({
            stroke,
            take,
        });
        expect(Math.abs(readMean(hits) / stroke - 1)).toBeLessThan(0.03);
        for (const count of strokes)
            expect(
                hits.filter((hit) => hit === count).length / hits.length,
                `${count} wood`,
            ).toBeGreaterThan(0.2);
        //  A bigger or smaller tree's share can reach one more or less.
        expect(Math.min(...hits)).toBeGreaterThanOrEqual(
            Math.max(strokes[0] - 1, 1),
        );
        expect(Math.max(...hits)).toBeLessThanOrEqual(strokes[2] + 1);
        expect(
            Math.abs(readMean(trees.map(({ paid }) => paid)) / take - 1),
        ).toBeLessThan(0.02);
    },
);

it("varies within a tree: nearly every first-tier fell pays more than one amount before its last hit", () => {
    const varied = woodland.filter(
        (siteId) => new Set(fell(siteId, axes[0]).pays.slice(0, -1)).size > 1,
    );
    expect(varied.length / woodland.length).toBeGreaterThan(0.95);
});

it("holds 28 to 36 wood a tree, 32 on average, which a first-tier axe takes whole whatever its hits drew", () => {
    const trees = woodland.map((siteId) => fell(siteId, axes[0]));
    const totals = trees.map(({ total }) => total);
    expect(Math.min(...totals)).toBe(28);
    expect(Math.max(...totals)).toBe(36);
    expect(Math.abs(readMean(totals) / 32 - 1)).toBeLessThan(0.01);
    for (const { total, paid, pays } of trees) {
        expect(paid).toBe(total);
        expect(pays).toHaveLength(firstTierSwings);
        //  The fall still pays the most.
        expect(Math.max(...pays)).toBe(pays[pays.length - 1]);
    }
});

it("holds enough in the least tree for the first night's bandages", () => {
    const least = readVariedYield(tree, tree.yield, 0);
    expect(least).toBeGreaterThanOrEqual(
        benchCosts[BenchItem.Bandage][Material.Wood] * firstBellBandages,
    );
});

it("leaves every other node's yield and strokes as they are, and the Deep's plain trunk varies as the woods' do", () => {
    expect(deepPlainWoodYield).toBe(tree.yield);
    for (const kind of Object.values(NodeKind)) {
        const gather = nodeGathers[kind];
        if (gather === tree) continue;
        const tiers = toolTiers.filter(({ tool }) => tool === gather.tool);
        for (const roll of [0, 0.5, 0.999]) {
            expect(readVariedYield(gather, gather.yield, roll), kind).toBe(
                gather.yield,
            );
            for (const tier of tiers)
                expect(
                    readStrokePay(gather, gather.yield, tier, 0, 1, roll),
                    kind,
                ).toBe(readTierPay(gather, gather.yield, tier).stroke);
        }
    }
});
