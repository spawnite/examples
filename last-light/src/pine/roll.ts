import { createSeededRandom, hash32 } from "@spawnite/engine/core";
import { HealItem } from "../deep/heals";
import {
    Material,
    nodeGathers,
    NodeKind,
    readBandYield,
    materialUnits,
} from "../gathering/kinds";
import {
    PayTier,
    ringWoodItem,
    rollPay,
    tonicLevel,
    type PaidRoll,
    type PaidStack,
    type PayLot,
    type PayRing,
} from "../landmarks/pay";
import { craftedRoundItems, RoundKind } from "../weapons/arms";
import { GunFamily } from "../weapons/gunFamily";
import {
    CacheShare,
    readOpenedRing,
    readPineLevel,
    type PineCache,
} from "./pay";

//  The Pine's roll on a win: one draw from one table, read by the Deep's
//  own `rollPay`, and every lot gives something, so a win is never the
//  same twice. The room seeds it by the event and the player, so a restart
//  or a return pays the same roll. Every number is a first table the
//  economy model will move.

/** The chance of each of the ring's three materials: wood, sulfur and ore
 *  share the draw's quarter. */
const materialChance = 0.25 / 3;

/** The level a long gun stands for in the pack: the single-shot rifle's. */
const rifleLevel = 3;
/** The level the top round opens at. */
const topRoundLevel = 7;

const round = (
    family: GunFamily.Revolver | GunFamily.Rifle,
    kind: RoundKind.Charcoal | RoundKind.HeartCharcoal,
) => craftedRoundItems[family][kind].item;

/** One outcrop of `ring`'s ore, as the gather table gives it, or a plain
 *  outcrop's where the table has no row: never an empty lot, and never a
 *  throw in the middle of a settlement. */
const readRingOre = (ring: PayRing) =>
    readBandYield(NodeKind.OreOutcrop, ring) ||
    nodeGathers[NodeKind.OreOutcrop].yield;

/** The draw for an opener of `ring`, whose lots an opener's level reads
 *  sum to 1: rounds 30%, heals 20%, the ring's wood, sulfur or one outcrop
 *  of its ore 25%, half the embers again 20%, and three times the embers
 *  in all 5%. The rounds are the level's own gun's: the revolver's before
 *  the rifle at level 3. */
export const readPineLots = (ring: PayRing): readonly PayLot[] => [
    {
        chance: 0.3,
        levels: [1, rifleLevel - 1],
        give: [
            {
                item: round(GunFamily.Revolver, RoundKind.Charcoal),
                count: 24,
            },
        ],
    },
    {
        chance: 0.3,
        levels: [rifleLevel, topRoundLevel - 1],
        give: [{ item: round(GunFamily.Rifle, RoundKind.Charcoal), count: 24 }],
    },
    {
        chance: 0.3,
        levels: [topRoundLevel, 12],
        give: [
            {
                item: round(GunFamily.Rifle, RoundKind.HeartCharcoal),
                count: 12,
            },
        ],
    },
    {
        chance: 0.2,
        levels: [1, tonicLevel - 1],
        give: [{ item: HealItem.Bandage, count: 2 }],
    },
    {
        chance: 0.2,
        levels: [tonicLevel, 12],
        give: [{ item: HealItem.Tonic, count: 1 }],
    },
    { chance: materialChance, give: [{ item: ringWoodItem, count: 1 }] },
    {
        chance: materialChance,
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
    {
        chance: materialChance,
        give: [
            {
                item: Material.Ore,
                count: readRingOre(ring),
            },
        ],
    },
    { chance: 0.2, sureTimes: 1.5 },
    { chance: 0.05, sureTimes: 3 },
];

/** Whether `cache` rolls: a win's full or half cache. A loss rolls
 *  nothing. */
export const isRollPaid = (cache: Pick<PineCache, "share">) =>
    cache.share === CacheShare.Full || cache.share === CacheShare.Half;

/** One stack a roll gave. */
export type RolledStack = PaidStack;

/** What `rollPine` reads. */
export interface PineRollOptions {
    /** The embers the player's cache paid, which an embers lot reads. */
    embers: number;
    /** The player's lantern level, whose lots and ring the draw reads. */
    level: number;
    /** Unix seconds the event ended at, which keys the seed. */
    atSeconds: number;
    account: string;
}

/** Rolls the Pine's draw for one player, the same each time for one event
 *  and one player: what it gave on top of the cache's embers, and its
 *  tier. Embers a lot adds come as an ember stack, rounded half up. Every
 *  lot is a draw to the site table, so the Pine reads its own three: an
 *  item the floor, half again a draw, three times the hoard. */
export function rollPine({
    embers,
    level,
    atSeconds,
    account,
}: PineRollOptions): PaidRoll {
    const at = readPineLevel(level);
    const ring = readOpenedRing(at) as PayRing;
    const { stacks } = rollPay(
        {
            sure: [{ item: Material.Ember, count: embers }],
            draws: [{ lots: readPineLots(ring) }],
        },
        { ring, level: at },
        createSeededRandom(hash32(`pine:${atSeconds}:${account}`)),
    );
    //  The cache's own embers are paid apart from the roll.
    const rolled = stacks.flatMap((stack) => {
        if (stack.item !== Material.Ember) return [stack];
        const count = stack.count - embers;
        return count > 0 ? [{ ...stack, count }] : [];
    });
    const added =
        rolled.find(({ item }) => item === Material.Ember)?.count ?? 0;
    const tier =
        added >= 2 * embers && added > 0
            ? PayTier.Hoard
            : added > 0
              ? PayTier.Draw
              : PayTier.Floor;
    return { stacks: rolled, tier };
}
