// @vitest-environment node
import { describe, expect, it } from "vitest";
import { HealItem } from "../../src/deep/heals";
import { Material, nodeGathers, NodeKind } from "../../src/gathering/kinds";
import { PayTier } from "../../src/landmarks/pay";
import { readOpenedRing } from "../../src/pine/pay";
import {
    readPineLots,
    rollPine,
    type PineRollOptions,
    type RolledStack,
} from "../../src/pine/roll";
import { craftedRoundItems, RoundKind } from "../../src/weapons/arms";
import { GunFamily } from "../../src/weapons/gunFamily";

/** What the Pine's roll gave, without its tier. */
const rollStacks = (options: PineRollOptions) => rollPine(options).stacks;

//  The Pine's roll on a win: a lot for every roll, the chances the table
//  names, the level's own rounds and heals, and the same roll for one event
//  and one player.

const levels = Array.from({ length: 12 }, (_, index) => index + 1);

/** Which kind of lot `stacks` came from. */
function readKind(stacks: readonly RolledStack[], embers: number) {
    const [first] = stacks;
    if (!first) return "none";
    if (first.item === Material.Ember)
        return first.count === Math.round(embers * 0.5) ? "half" : "triple";
    if (first.item.includes("rounds")) return "rounds";
    if (first.item === HealItem.Bandage || first.item === HealItem.Tonic)
        return "heals";
    if (first.item === Material.Ore) return "ore";
    return first.item === Material.Sulfur ? "sulfur" : "wood";
}

/** The kinds `count` players roll at `level` for an event's `embers`. */
function countKinds(level: number, embers: number, count: number) {
    const counts: Record<string, number> = {};
    for (let index = 0; index < count; index++) {
        const kind = readKind(
            rollStacks({
                embers,
                level,
                atSeconds: 1_000,
                account: `p${index}`,
            }),
            embers,
        );
        counts[kind] = (counts[kind] ?? 0) + 1;
    }
    return counts;
}

describe("the Pine's roll", () => {
    it("gives every level lots whose chances sum to 1", () => {
        for (const level of levels) {
            const sum = readPineLots(readOpenedRing(level) as 1 | 2 | 3 | 4)
                .filter(
                    ({ levels: [from, to] = [1, 12] }) =>
                        level >= from && level <= to,
                )
                .reduce((total, { chance }) => total + chance, 0);
            expect(sum).toBeCloseTo(1, 9);
        }
    });

    it("rolls the table's chances over many players, and never nothing", () => {
        const counts = countKinds(4, 90, 20_000);
        const share = (kind: string) => (counts[kind] ?? 0) / 20_000;
        expect(counts.none).toBeUndefined();
        expect(share("rounds")).toBeCloseTo(0.3, 2);
        expect(share("heals")).toBeCloseTo(0.2, 2);
        expect(share("wood")).toBeCloseTo(0.25 / 3, 2);
        expect(share("sulfur")).toBeCloseTo(0.25 / 3, 2);
        expect(share("ore")).toBeCloseTo(0.25 / 3, 2);
        expect(share("half")).toBeCloseTo(0.2, 2);
        expect(share("triple")).toBeCloseTo(0.05, 2);
    });

    it("rolls the same for one event and one player, and apart for another", () => {
        const options = { embers: 45, level: 2, account: "ada" };
        expect(rollStacks({ ...options, atSeconds: 5_000 })).toEqual(
            rollStacks({ ...options, atSeconds: 5_000 }),
        );
        const rolls = new Set(
            Array.from({ length: 40 }, (_, index) =>
                JSON.stringify(
                    rollStacks({ ...options, atSeconds: 5_000 + index }),
                ),
            ),
        );
        expect(rolls.size).toBeGreaterThan(1);
    });

    it("reads a level as the pay reads it, so one cache names one ring", () => {
        const options = {
            embers: 45,
            account: "ada",
            atSeconds: 1_763_023_400,
        };
        //  This seed draws the ring's wood, which tells ring 1 from ring 2.
        expect(rollStacks({ ...options, level: 3 })[0]?.item).toBe(
            Material.Wood,
        );
        expect(rollStacks({ ...options, level: 4 })[0]?.item).toBe(
            Material.Blackwood,
        );
        for (const [level, whole] of [
            [0, 1],
            [3.5, 3],
            [13, 12],
            [Number.POSITIVE_INFINITY, 12],
            [Number.NaN, 1],
            [undefined as unknown as number, 1],
        ]) {
            expect(rollStacks({ ...options, level })).toEqual(
                rollStacks({ ...options, level: whole }),
            );
            expect(readOpenedRing(level)).toBe(readOpenedRing(whole));
        }
    });

    it("gives the level's own rounds and heals, and the ring's wood", () => {
        const seen = (level: number) => {
            const items = new Map<string, number>();
            for (let index = 0; index < 400; index++)
                for (const { item, count } of rollStacks({
                    embers: 45,
                    level,
                    atSeconds: 1_000,
                    account: `p${index}`,
                }))
                    items.set(item, Math.max(items.get(item) ?? 0, count));
            return items;
        };
        const two = seen(2);
        expect(
            two.get(
                craftedRoundItems[GunFamily.Revolver][RoundKind.Charcoal].item,
            ),
        ).toBe(24);
        expect(two.get(HealItem.Bandage)).toBe(2);
        expect(two.get(Material.Wood)).toBe(
            nodeGathers[NodeKind.MarkedTree].yield,
        );
        expect(two.has(HealItem.Tonic)).toBe(false);
        const eight = seen(8);
        expect(
            eight.get(
                craftedRoundItems[GunFamily.Rifle][RoundKind.HeartCharcoal]
                    .item,
            ),
        ).toBe(12);
        expect(eight.get(HealItem.Tonic)).toBe(1);
        expect(eight.get(Material.Heartwood)).toBe(
            nodeGathers[NodeKind.Heartwood].yield,
        );
        const five = seen(5);
        expect(
            five.get(
                craftedRoundItems[GunFamily.Rifle][RoundKind.Charcoal].item,
            ),
        ).toBe(24);
        expect(five.get(Material.Blackwood)).toBe(
            nodeGathers[NodeKind.Blackwood].yield,
        );
    });

    it.each([
        { level: 1, ore: 16 },
        { level: 3, ore: 16 },
        { level: 4, ore: 32 },
        { level: 7, ore: 48 },
        { level: 10, ore: 64 },
        { level: 12, ore: 64 },
    ])(
        "gives level $level one outcrop of its ring: $ore ore",
        ({ level, ore }) => {
            const counts = new Set<number>();
            for (let index = 0; index < 400; index++)
                for (const { item, count } of rollStacks({
                    embers: 45,
                    level,
                    atSeconds: 1_000,
                    account: `p${index}`,
                }))
                    if (item === Material.Ore) counts.add(count);
            expect([...counts]).toEqual([ore]);
        },
    );

    it("reads the three-times lot as the hoard, half again as a draw, and an item as the floor", () => {
        const tiers = new Map<string, Set<PayTier>>();
        for (let index = 0; index < 600; index++) {
            const options = {
                embers: 45,
                level: 1,
                atSeconds: 1_000,
                account: `p${index}`,
            };
            const { stacks, tier } = rollPine(options);
            const kind =
                stacks[0]?.item === Material.Ember
                    ? stacks[0].count === 90
                        ? "triple"
                        : "half"
                    : "item";
            tiers.set(kind, (tiers.get(kind) ?? new Set()).add(tier));
        }
        expect([...(tiers.get("triple") ?? [])]).toEqual([PayTier.Hoard]);
        expect([...(tiers.get("half") ?? [])]).toEqual([PayTier.Draw]);
        expect([...(tiers.get("item") ?? [])]).toEqual([PayTier.Floor]);
    });

    it("gives 32 to 48 sulfur in whole units", () => {
        const counts = new Set<number>();
        for (let index = 0; index < 2_000; index++)
            for (const { item, count } of rollStacks({
                embers: 45,
                level: 5,
                atSeconds: 1_000,
                account: `p${index}`,
            }))
                if (item === Material.Sulfur) counts.add(count);
        expect([...counts].sort((a, b) => a - b)).toEqual(
            Array.from({ length: 17 }, (_, index) => 32 + index),
        );
    });

    it("adds half the paid embers again, or twice more for three times in all", () => {
        const counts = new Set<number>();
        for (let index = 0; index < 400; index++)
            for (const { item, count } of rollStacks({
                embers: 45,
                level: 1,
                atSeconds: 1_000,
                account: `p${index}`,
            }))
                if (item === Material.Ember) counts.add(count);
        expect([...counts].sort((a, b) => a - b)).toEqual([23, 90]);
    });
});
