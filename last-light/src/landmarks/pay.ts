import type { ItemStack } from "@spawnite/engine/inventory";
import { HealItem } from "../deep/heals";
import {
    Material,
    materialUnits,
    nodeGathers,
    NodeKind,
} from "../gathering/kinds";
import { readKitDepth, requireOpenLevel } from "../lantern/ladder";
import { BenchItem } from "../lantern/benchItem";
import { topLevel } from "../lantern/lantern";
import { craftedRoundItems, RoundKind } from "../weapons/arms";
import { GunFamily } from "../weapons/gunFamily";

//  What each place in the Deep pays, as one table read by one roll. A row
//  holds a sure part every credited player takes and a list of draws,
//  each one number from a stream that picks one lot by its chance or
//  nothing. The room rolls a chest from its seeded stream (`chest.ts`), so
//  a test pins a roll and a later number is one edit here. Every number is
//  a first table, provisional until the economy model sets the amounts.

/** A ring of the Deep, which a row pays by. */
export type PayRing = 1 | 2 | 3 | 4;

/** The level the tonic opens at the bench, from which a night supply is a
 *  tonic: the ladder's. */
export const tonicLevel = requireOpenLevel(BenchItem.Tonic);

/** The level from which the cache's kit draws top rifle rounds and
 *  tonics: the ladder's for the rifle's top round, which the kit gives. */
export const topKitLevel = requireOpenLevel(BenchItem.RifleHeartCharcoalRounds);

/** The item a lot names for its ring's wood, counted in trunks: a camp's
 *  ring, or the cache opener's. */
export const ringWoodItem = "ring-wood";

/** Each ring's wood, and how much one trunk of it yields. */
const ringWoods: Readonly<Record<PayRing, { item: Material; trunk: number }>> =
    {
        1: {
            item: Material.Wood,
            trunk: nodeGathers[NodeKind.MarkedTree].yield,
        },
        2: {
            item: Material.Blackwood,
            trunk: nodeGathers[NodeKind.Blackwood].yield,
        },
        3: {
            item: Material.Heartwood,
            trunk: nodeGathers[NodeKind.Heartwood].yield,
        },
        4: {
            item: Material.Heartwood,
            trunk: nodeGathers[NodeKind.Heartwood].yield,
        },
    };

/** One stack a row names: an item and its count, or the count's range,
 *  both ends included. */
export interface PayStack {
    item: string;
    count: number | readonly [min: number, max: number];
}

/** The levels a lot is drawn for, both ends included. */
type PayLevels = readonly [from: number, to: number];

/** One lot of a draw, taken where the draw's number falls in its chance:
 *  stacks to give, another lot of one of the row's draws named by their
 *  places, or the sure embers so many times in all. */
export type PayLot = { chance: number; levels?: PayLevels } & (
    | { give: readonly PayStack[] }
    | { again: readonly number[] }
    | { sureTimes: number }
);

/** One draw: its lots in order, the chances of those an opener's level
 *  reads at most 1 together, and the rest nothing. */
export interface PayDraw {
    lots: readonly PayLot[];
}

/** One row of the table: what every opener takes, and the draws on top. */
export interface PayRow {
    sure: readonly PayStack[];
    draws: readonly PayDraw[];
}

const hotRevolverRounds =
    craftedRoundItems[GunFamily.Revolver][RoundKind.Charcoal].item;
const hotRifleRounds =
    craftedRoundItems[GunFamily.Rifle][RoundKind.Charcoal].item;
const topRifleRounds =
    craftedRoundItems[GunFamily.Rifle][RoundKind.HeartCharcoal].item;

/** A camp's row at `embers`, its ring's fixed floor. */
function campRow(embers: number): PayRow {
    return {
        sure: [{ item: Material.Ember, count: embers }],
        draws: [
            {
                lots: [
                    { chance: 0.25, give: [{ item: ringWoodItem, count: 1 }] },
                    {
                        chance: 0.1,
                        give: [
                            {
                                item: Material.Sulfur,
                                count: [
                                    2 * materialUnits[Material.Sulfur],
                                    3 * materialUnits[Material.Sulfur],
                                ],
                            },
                        ],
                    },
                    {
                        chance: 0.025,
                        give: [{ item: HealItem.Bandage, count: 1 }],
                    },
                    {
                        chance: 0.025,
                        give: [{ item: hotRevolverRounds, count: 6 }],
                    },
                    //  The hoard: five times the floor in all.
                    { chance: 0.02, sureTimes: 5 },
                ],
            },
        ],
    };
}

/** A fort's row at `embers`, three of its ring's camps: the spark is its
 *  guardian's, outside the table (`guardianRule.ts`). */
function fortRow(embers: number): PayRow {
    return {
        sure: [{ item: Material.Ember, count: embers }],
        draws: [
            {
                lots: [
                    {
                        chance: 1,
                        levels: [1, tonicLevel - 1],
                        give: [{ item: HealItem.Bandage, count: 1 }],
                    },
                    {
                        chance: 1,
                        levels: [tonicLevel, topLevel],
                        give: [{ item: HealItem.Tonic, count: 1 }],
                    },
                    //  ponytail: the flare joins as a lot here once it is a
                    //  bag item. Today it is a count on the night's
                    //  record.
                ],
            },
        ],
    };
}

/** The one table: a camp's and a fort's row by ring, the Heart the
 *  ring-4 fort, and the PvP cache's, whose wood is its opener's ring. A
 *  sulfur working pays its veins alone and has no row. */
export const sitePay: {
    camp: Readonly<Record<PayRing, PayRow>>;
    fort: Readonly<Record<PayRing, PayRow>>;
    cache: PayRow;
} = {
    camp: { 1: campRow(8), 2: campRow(12), 3: campRow(16), 4: campRow(20) },
    fort: { 1: fortRow(24), 2: fortRow(36), 3: fortRow(48), 4: fortRow(60) },
    cache: {
        //  Never scaled by the zone (`chest.ts`).
        sure: [{ item: Material.Ember, count: [120, 160] }],
        draws: [
            //  Draw one, the kit, by the opener's level.
            {
                lots: [
                    {
                        chance: 0.5,
                        levels: [1, topKitLevel - 1],
                        give: [{ item: hotRifleRounds, count: 6 }],
                    },
                    {
                        chance: 0.5,
                        levels: [1, topKitLevel - 1],
                        give: [{ item: HealItem.Bandage, count: 2 }],
                    },
                    {
                        chance: 0.5,
                        levels: [topKitLevel, topLevel],
                        give: [{ item: topRifleRounds, count: 6 }],
                    },
                    {
                        chance: 0.5,
                        levels: [topKitLevel, topLevel],
                        give: [{ item: HealItem.Tonic, count: 1 }],
                    },
                    //  ponytail: the flare joins the kit from level 7 once
                    //  it is a bag item.
                ],
            },
            //  Draw two, the raw: sulfur or the opener's ring's wood.
            {
                lots: [
                    {
                        chance: 0.5,
                        give: [
                            {
                                item: Material.Sulfur,
                                count: [
                                    4 * materialUnits[Material.Sulfur],
                                    6 * materialUnits[Material.Sulfur],
                                ],
                            },
                        ],
                    },
                    { chance: 0.5, give: [{ item: ringWoodItem, count: 2 }] },
                ],
            },
            //  Draw three: a second lot of draw one or two, or one time in
            //  ten the sum three times in all.
            {
                lots: [
                    { chance: 0.9, again: [0, 1] },
                    { chance: 0.1, sureTimes: 3 },
                ],
            },
        ],
    },
};

/** The ring whose wood a cache opener at `level` takes: the depth whose
 *  kit that level has opened, `readKitDepth`. */
export function readOpenerRing(level: number): PayRing {
    return readKitDepth(level);
}

/** Who a roll is for: the ring its wood is read from and the opener's
 *  level, which picks the lots a draw reads. */
export interface PayOpener {
    ring: PayRing;
    level: number;
}

/** One stack a roll gave. */
export type PaidStack = Pick<ItemStack, "item" | "count">;

/** How a roll reads at its opening, by sound and colour: the floor alone,
 *  a draw on top, or the hoard. */
export enum PayTier {
    Floor = "floor",
    Draw = "draw",
    Hoard = "hoard",
}

/** What a roll gave and its tier. */
export interface PaidRoll {
    stacks: PaidStack[];
    tier: PayTier;
}

/** A count from `count`'s range, drawn where it is one. */
function drawCount(count: PayStack["count"], draw: () => number) {
    if (typeof count === "number") return count;
    const [min, max] = count;
    return min + Math.floor(draw() * (max - min + 1));
}

/** Rolls `row` for `opener` from `draw`, a stream from 0 up to 1: the
 *  sure part's counts in order, then one number a draw for its lot and
 *  one for each count a lot draws. The stacks come merged by item, in the
 *  order each first came. A lot's added embers round half up. The tier is
 *  the hoard where a lot multiplied the sure embers, a draw where a lot of
 *  a chance under 1 gave, and the floor otherwise, a sure lot such as a
 *  fort's night supply included. */
export function rollPay(
    row: PayRow,
    opener: PayOpener,
    draw: () => number,
): PaidRoll {
    let tier = PayTier.Floor;
    const paid = new Map<string, number>();
    const add = (item: string, count: number) => {
        const wood = item === ringWoodItem ? ringWoods[opener.ring] : null;
        const name = wood ? wood.item : item;
        const amount = wood ? count * wood.trunk : count;
        if (amount > 0) paid.set(name, (paid.get(name) ?? 0) + amount);
    };
    let sureEmbers = 0;
    for (const stack of row.sure) {
        const count = drawCount(stack.count, draw);
        if (stack.item === Material.Ember) sureEmbers += count;
        add(stack.item, count);
    }
    const rollDraw = (index: number, isAgain: boolean) => {
        const lots = row.draws[index]?.lots;
        //  A table's slip, such as a second lot naming no draw of its row,
        //  fails loudly rather than pay nothing.
        if (!lots) throw new Error(`The row has no draw ${index}.`);
        const roll = draw();
        let below = 0;
        for (const lot of lots) {
            const [from, to] = lot.levels ?? [1, topLevel];
            if (opener.level < from || opener.level > to) continue;
            below += lot.chance;
            if (roll >= below) continue;
            if (lot.chance < 1 && tier === PayTier.Floor) tier = PayTier.Draw;
            if ("give" in lot)
                for (const stack of lot.give)
                    add(stack.item, drawCount(stack.count, draw));
            else if ("sureTimes" in lot) {
                tier = PayTier.Hoard;
                add(
                    Material.Ember,
                    Math.round(sureEmbers * (lot.sureTimes - 1)),
                );
            }
            //  A second lot never asks for a third: a table whose second
            //  lot lands on another fails loudly rather than pay nothing.
            else if (isAgain)
                throw new Error(`Draw ${index}'s lot asks for a third.`);
            else
                rollDraw(
                    lot.again[Math.floor(draw() * lot.again.length)] ?? -1,
                    true,
                );
            return;
        }
    };
    for (let index = 0; index < row.draws.length; index++)
        rollDraw(index, false);
    return {
        stacks: [...paid].map(([item, count]) => ({ item, count })),
        tier,
    };
}
