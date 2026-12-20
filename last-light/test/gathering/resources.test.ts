// @vitest-environment node
import { expect, it } from "vitest";
import { findItem, isItemStorable } from "@spawnite/engine/inventory";
import {
    burnableTag,
    gatherMinute,
    Material,
    materialNames,
    materials,
    materialStack,
    readRiseCost,
    roundRecipe,
    benchCosts,
    convertResin,
    convertResinAmounts,
    dropRetiredItems,
    readBandYield,
    retiredItemNames,
    NodeKind,
    materialUnits,
    inUnits,
    readMaterialStack,
    nodeGathers,
    nodeHealth,
    readHitDamage,
    toolTiers,
    chopClips,
    chopLastClips,
    pickClips,
    pickLastClips,
    readStrokeTool,
    readStrokePay,
    readTierPay,
    Tool,
    type NodeGather,
    type ToolTier,
} from "../../src/gathering/resources";
import { richYieldTimes } from "../../src/gathering/rich";
import { pieceRows } from "../../src/home/pieces";
import { lanternLevels } from "../../src/lantern/lantern";
import { nightTable } from "../../src/night/table";

//  Stone has left the economy: no material,
//  price or stake names it, and an old record's stone loads as
//  nothing. The pick mines ore in its place.
it("holds no stone in a material, a price or a stake, and drops an old stone stack as nothing", () => {
    expect(materials).not.toContain("stone");
    expect(Object.keys(gatherMinute)).not.toContain("stone");
    for (let level = 1; level <= 12; level++) {
        expect(readRiseCost(level), `stake to ${level}`).not.toHaveProperty(
            "stone",
        );
    }
    for (const [item, cost] of Object.entries(benchCosts))
        expect(cost, item).not.toHaveProperty("stone");
    expect(benchCosts).not.toHaveProperty("stone-facing");
    for (const [piece, row] of Object.entries(pieceRows)) {
        expect(Object.keys(row.facings), piece).not.toContain("stone");
        for (const facing of Object.values(row.facings))
            expect(facing?.cost, piece).not.toHaveProperty("stone");
    }
    //  Still registered, so a bag that held it loads.
    expect(retiredItemNames).toEqual(
        expect.arrayContaining(["stone", "stone-facing"]),
    );
    expect(findItem("stone")).toBeDefined();
    expect(findItem("stone-facing")).toBeDefined();
    expect(
        dropRetiredItems([
            { item: "stone", count: 3 },
            { item: Material.Wood, count: 2 },
            null,
        ]),
    ).toEqual([null, { item: Material.Wood, count: 2 }, null]);
});

it("mines ore from an outcrop with the pick in eight strokes, 2 inside the line and 2, 4, 6 and 8 by the Deep's band, in ore's unit", () => {
    const ore = materialUnits[Material.Ore];
    const sulfur = materialUnits[Material.Sulfur];
    expect(Object.values(NodeKind)).not.toContain("rock");
    expect(nodeGathers[NodeKind.OreOutcrop]).toMatchObject({
        item: Material.Ore,
        tool: Tool.Pick,
        swings: 8,
    });
    expect(
        [0, 1, 2, 3, 4].map((band) => readBandYield(NodeKind.OreOutcrop, band)),
    ).toEqual([2, 2, 4, 6, 8].map((count) => count * ore));
    expect(
        [0, 1, 2, 3, 4].map((band) => readBandYield(NodeKind.SulfurVein, band)),
    ).toEqual([4, 4, 6, 8, 10].map((count) => count * sulfur));
    expect(readBandYield(NodeKind.MarkedTree, 4)).toBeUndefined();
});

it("lists sulfur and the kilns' three goods after the five gathered materials, each a bag item", () => {
    expect(materials).toEqual([
        Material.Wood,
        "ore",
        "ember",
        "blackwood",
        "heartwood",
        "sulfur",
        "charcoal",
        "heart-charcoal",
        "iron",
    ]);
    for (const material of [
        Material.Ore,
        Material.Sulfur,
        Material.Charcoal,
        Material.HeartCharcoal,
        Material.Iron,
    ]) {
        expect(findItem(material), material).toMatchObject({
            displayName: materialNames[material].displayName,
            maxStack: materialStack * materialUnits[material],
            tags:
                material === Material.Ore
                    ? ["material", burnableTag]
                    : ["material"],
        });
    }
});

it("keeps the crafted rounds' recipe: a charcoal, or a heart-charcoal, and a unit of sulfur make 6 revolver or 3 rifle rounds", () => {
    expect(roundRecipe).toEqual({
        cost: inUnits({ [Material.Charcoal]: 1, [Material.Sulfur]: 1 }),
        heartCost: inUnits({
            [Material.HeartCharcoal]: 1,
            [Material.Sulfur]: 1,
        }),
        revolverRounds: 6,
        rifleRounds: 3,
    });
});

it("pays a gather minute as the economy's rates: 16 wood, 4 ore, 7 sulfur, 4 blackwood, 3 heartwood or 3 ember, each in its unit", () => {
    expect(gatherMinute).toEqual(
        inUnits({
            [Material.Wood]: 16,
            [Material.Ore]: 4,
            [Material.Sulfur]: 7,
            [Material.Blackwood]: 4,
            [Material.Heartwood]: 3,
            [Material.Ember]: 3,
        }),
    );
});

it("prices each rise in the ladder's materials, each in its unit, nothing to level 2", () => {
    expect(
        [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((level) =>
            readRiseCost(level),
        ),
    ).toEqual([
        {},
        inUnits({ ember: 40, [Material.Wood]: 20 }),
        inUnits({ ember: 45, sulfur: 12 }),
        inUnits({ ember: 120, blackwood: 15 }),
        inUnits({ ember: 150, blackwood: 20, iron: 8 }),
        inUnits({ ember: 180, blackwood: 25, iron: 15 }),
        inUnits({ ember: 350, heartwood: 25, iron: 15 }),
        inUnits({ ember: 400, heartwood: 35, iron: 20 }),
        inUnits({ ember: 450, heartwood: 40, iron: 25 }),
        inUnits({ ember: 700, heartwood: 45, iron: 25, sulfur: 20 }),
        inUnits({ ember: 600, heartwood: 60, iron: 30, sulfur: 30 }),
    ]);
});

it("takes whole parts of a node's health at every tool tier, so no hit rounds", () => {
    for (const gather of Object.values(nodeGathers))
        for (const { tool, gatherRate } of toolTiers) {
            if (gather.tool !== tool && gather.tool !== null) continue;
            const exact = (nodeHealth / gather.swings) * gatherRate;
            expect(
                Math.abs(readHitDamage(gather, gatherRate) - exact),
            ).toBeLessThan(1e-9);
        }
});

it("takes the same health for the same hits in any order of tiers", () => {
    const gather = nodeGathers[NodeKind.MarkedTree];
    const damages = toolTiers
        .filter(({ tool }) => tool === gather.tool)
        .map(({ gatherRate }) => readHitDamage(gather, gatherRate));
    expect(damages).toEqual([3, 4, 6]);
    /** Health left after `order`'s hits, from whole. */
    const strike = (order: readonly number[]) =>
        order.reduce(
            (health, damage) => Math.max(health - damage, 0),
            nodeHealth,
        );
    const [first, second, third] = damages;
    for (const [a, b] of [
        [first, second],
        [first, third],
        [second, third],
    ])
        expect(strike([a, b])).toBe(strike([b, a]));
    for (const order of [
        [third, third, third, third],
        [first, first, second, third, third, third],
        [third, second, first, third, second, first, second],
    ])
        expect(strike(order)).toBe(0);
});

/** What each hit at `tiers`, one tier a hit, pays from a node of `gather`
 *  whose first tier takes `total`, until it is spent, at the middle draw,
 *  which is each stroke's share: the hits past it pay nothing. */
function payHits(
    gather: NodeGather,
    total: number,
    tiers: readonly ToolTier[],
) {
    const pays: number[] = [];
    let health = nodeHealth;
    let paid = 0;
    for (const tier of tiers) {
        if (health <= 0) break;
        const after = Math.max(
            health - readHitDamage(gather, tier.gatherRate),
            0,
        );
        const pay = readStrokePay(gather, total, tier, paid, after, 0.5);
        pays.push(pay);
        paid += pay;
        health = after;
    }
    return pays;
}

/** The tiers of `gather`'s tool, first to third. */
const readTiers = (gather: NodeGather) =>
    toolTiers.filter(({ tool }) => tool === gather.tool);

/** Every swing node's gather with the tiers of its tool. */
const swingKinds = Object.values(NodeKind).map((kind) => ({
    kind,
    gather: nodeGathers[kind],
}));

it("takes 8, 6 or 4 hits by tier and pays the tier's take, the first tier's yield and 12% and 25% more, a rich node's three times too", () => {
    for (const { kind, gather } of swingKinds)
        readTiers(gather).forEach((tier, index) => {
            for (const total of [gather.yield, gather.yield * richYieldTimes]) {
                const pays = payHits(gather, total, Array(12).fill(tier));
                const label = `${kind} at tier ${index + 1} from ${total}`;
                expect(pays, label).toHaveLength([8, 6, 4][index]);
                expect(
                    pays.reduce((sum, pay) => sum + pay, 0),
                    label,
                ).toBe(Math.round(total * [1, 1.125, 1.25][index]));
                const last = pays[pays.length - 1];
                for (const pay of pays.slice(0, -1)) {
                    expect(pay, label).toBe(pays[0]);
                    expect(pay, label).toBeGreaterThanOrEqual(1);
                    expect(pay, label).toBeLessThan(last);
                }
            }
        });
});

it("pays more a stroke and more in all at each better tier, with about half a tree's take at the fall and a quarter of a rock's at the break", () => {
    /** Each tier's stroke, bonus and take for `kind`, first to third. */
    const payTiers = (kind: NodeKind, total = nodeGathers[kind].yield) =>
        readTiers(nodeGathers[kind]).map((tier) => {
            const { stroke, bonus, take } = readTierPay(
                nodeGathers[kind],
                total,
                tier,
            );
            return [stroke, bonus, take];
        });
    expect(payTiers(NodeKind.MarkedTree)).toEqual([
        [2, 16, 32],
        [3, 18, 36],
        [5, 20, 40],
    ]);
    expect(payTiers(NodeKind.SulfurVein)).toEqual([
        [3, 8, 32],
        [4, 12, 36],
        [7, 12, 40],
    ]);
    expect(payTiers(NodeKind.OreOutcrop)).toEqual([
        [1, 8, 16],
        [2, 6, 18],
        [3, 8, 20],
    ]);
    for (const kind of [NodeKind.Blackwood, NodeKind.Heartwood])
        expect(payTiers(kind)).toEqual([
            [1, 16, 24],
            [2, 15, 27],
            [3, 18, 30],
        ]);
    for (const { kind, gather } of swingKinds) {
        const tiers = payTiers(kind);
        for (let index = 1; index < tiers.length; index++) {
            expect(tiers[index][0], kind).toBeGreaterThan(tiers[index - 1][0]);
            expect(tiers[index][2], kind).toBeGreaterThan(tiers[index - 1][2]);
        }
        const [stroke, , take] = tiers[0];
        const strokes = stroke * gather.swings;
        expect(strokes / take, kind).toBeLessThanOrEqual(gather.strokeShare);
    }
});

it("holds each material's yield, gather minute and slot at today's times its unit, so a first-tier tool's take buys what it did", () => {
    expect(materialUnits).toMatchObject({
        [Material.Wood]: 4,
        [Material.Ore]: 8,
        [Material.Sulfur]: 8,
        [Material.Blackwood]: 8,
        [Material.Heartwood]: 8,
        [Material.Ember]: 1,
        [Material.Iron]: 1,
        [Material.Charcoal]: 1,
    });
    //  Today's numbers, in units of 1.
    const before = {
        yield: {
            [NodeKind.MarkedTree]: 8,
            [NodeKind.OreOutcrop]: 2,
            [NodeKind.SulfurVein]: 4,
            [NodeKind.Blackwood]: 3,
            [NodeKind.Heartwood]: 3,
        },
        minute: {
            [Material.Wood]: 16,
            [Material.Ore]: 4,
            [Material.Sulfur]: 7,
            [Material.Blackwood]: 4,
            [Material.Heartwood]: 3,
            [Material.Ember]: 3,
        },
    };
    for (const [kind, count] of Object.entries(before.yield)) {
        const { item } = nodeGathers[kind as NodeKind];
        expect(nodeGathers[kind as NodeKind].yield, kind).toBe(
            count * materialUnits[item],
        );
    }
    for (const [material, count] of Object.entries(before.minute)) {
        expect(gatherMinute[material as keyof typeof gatherMinute]).toBe(
            count * materialUnits[material as Material],
        );
        //  A slot holds the same minutes of gathering as before.
        expect(readMaterialStack(material)).toBe(
            materialStack * materialUnits[material as Material],
        );
    }
});

it("pays each hit its own tier's stroke whatever order of tiers struck the node, and the last the rest of its tier's take", () => {
    const tree = nodeGathers[NodeKind.MarkedTree];
    const [first, second, third] = readTiers(tree);
    const pay = (tier: ToolTier) => readTierPay(tree, tree.yield, tier);
    for (const order of [
        [first, third, second, third, third],
        [third, first, first, third, third, first],
        [second, second, first, third, third, second],
    ]) {
        const pays = payHits(tree, tree.yield, order);
        const struck = order.slice(0, pays.length);
        expect(pays.slice(0, -1)).toEqual(
            struck.slice(0, -1).map((tier) => pay(tier).stroke),
        );
        const lastTier = pay(struck[struck.length - 1]);
        expect(pays.reduce((sum, each) => sum + each, 0)).toBe(lastTier.take);
    }
});

it("swings an ore outcrop and a sulfur vein with the pick's own strokes, and every trunk with the hatchet's", () => {
    for (const kind of [NodeKind.OreOutcrop, NodeKind.SulfurVein])
        expect(nodeGathers[kind]).toMatchObject({
            tool: Tool.Pick,
            swingClips: pickClips,
            lastClips: pickLastClips,
        });
    for (const kind of [
        NodeKind.MarkedTree,
        NodeKind.Blackwood,
        NodeKind.Heartwood,
    ])
        expect(nodeGathers[kind]).toMatchObject({
            tool: Tool.Axe,
            swingClips: chopClips,
            lastClips: chopLastClips,
        });
});

it("reads the tool in hand from each stroke and its last stroke, and none from any other clip", () => {
    for (const [tool, strokes, lasts] of [
        [Tool.Axe, chopClips, chopLastClips],
        [Tool.Pick, pickClips, pickLastClips],
    ] as const)
        for (const clip of [...strokes, ...Object.values(lasts)])
            expect(readStrokeTool(clip)).toBe(tool);
    expect(readStrokeTool("axe-stow")).toBeNull();
    expect(readStrokeTool("")).toBeNull();
    expect(readStrokeTool(undefined)).toBeNull();
});

it("prices nothing in resin: no material, no bench row, no rise and no drop names it", () => {
    const named = [
        ...materials,
        ...Object.values(benchCosts).flatMap((cost) => Object.keys(cost)),
        ...lanternLevels.flatMap((level) => [
            ...Object.keys(readRiseCost(level)),
        ]),
        ...nightTable.flatMap(({ drop }) => Object.keys(drop)),
    ];
    expect(named).not.toContain("resin");
});

it.each([
    [1, 1],
    [2, 2],
    [4, 3],
    [5, 3],
    [17, 11],
])("counts %i resin as %i embers, 3 for every 5 rounded up", (resin, ember) => {
    expect(convertResin(resin)).toBe(ember);
    expect(
        convertResinAmounts({ resin, ember: 2, [Material.Wood]: 1 }),
    ).toEqual({
        ember: ember + 2,
        [Material.Wood]: 1,
    });
});

it("leaves amounts that hold no resin as they are", () => {
    expect(convertResinAmounts({ [Material.Wood]: 1 })).toEqual({
        [Material.Wood]: 1,
    });
    expect(convertResinAmounts({})).toEqual({});
});

it("keeps an ember in its holder's bag: no chest and no stash takes one", () => {
    expect(isItemStorable(Material.Ember)).toBe(false);
    expect(isItemStorable(Material.Wood)).toBe(true);
});
