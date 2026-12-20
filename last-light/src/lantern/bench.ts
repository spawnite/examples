import {
    findCharacter,
    readPlayerId,
    type PlayerEntity,
    type World,
} from "@spawnite/engine/core";
import { defineItem } from "@spawnite/engine/inventory";
import type { IconName } from "@spawnite/engine";
import { countItem } from "@spawnite/engine/inventory";
import { isAffordable } from "../gathering/materials";
import { readItemIcon } from "../items/icons";
import {
    benchCosts,
    roundRecipe,
    Tool,
    ToolItem,
    findToolTier,
    toolRefits,
    toolTiers,
    type Materials,
} from "../gathering/resources";
import {
    retiredRoundItems,
    roundItems,
    GunFamily,
    type Gun,
    weaponData,
    WeaponId,
    weaponIds,
} from "../weapons/arms";
import { findPlayerGroup, GroupTrait } from "../group/group";
import { readTableTier, TableRefusal } from "../home/table";
import { findOrderTable, TableRead, type TableAt } from "../home/tables";
import { TableWorkTrait } from "../home/traits";
import { type LanternLevel } from "./lantern";
import { healTag, readHealRow } from "../deep/heals";
import { LadderStep, requireOpenLevel } from "./ladder";
import { BenchItem } from "./benchItem";
import {
    craftOrdersMost,
    madeAnywhere,
    multiplyCost,
    readCraftQueue,
} from "./craftQueue";

export { BenchItem } from "./benchItem";

//  The bench: a crafting table under a roof of the group's home, where
//  every recipe but a bandage and the pick is made. Each level unlocks
//  what a player may make there, as data, and what a player can make is their
//  group's level, the rows a newcomer inherits. Each row costs
//  the materials the gathering's `benchCosts` names for it, its embers paid
//  from the purse. A refit opens at the ladder's level and also takes
//  the item before it. The items are placeholders, a name and an icon:
//  the building and weapons streams give each its look and use.

/** One row of the bench: what a level unlocks. */
export interface BenchUnlock {
    item: BenchItem;
    displayName: string;
    icon: IconName;
    /** The level a lantern of the group must reach. */
    level: LanternLevel;
    /** What making one takes from the player. */
    cost: Materials;
    /** How many one make gives: a round's batch. */
    count: number;
    /** The gun or the tool a refit takes in its place, from the bag or
     *  the hand; none for any other row. */
    trades?: WeaponId | Tool | ToolItem;
}

/** One row as the ladder's data writes it. */
type BenchRow = Omit<BenchUnlock, "item" | "cost" | "count"> &
    Partial<Pick<BenchUnlock, "count">>;

/** A tool refit's level, icon, and the tool tier it takes. */
function readToolRow(name: keyof typeof ToolItem): BenchRow {
    const refit = toolRefits[ToolItem[name]];
    return {
        level: requireOpenLevel(BenchItem[name]),
        displayName: refit.displayName,
        icon: refit.tool === Tool.Axe ? "hatchet" : "pickaxe",
        trades: refit.trades,
    };
}

/** A bench item that grants a gun: one whose id is a weapon's. */
type GunBenchItem = Extract<BenchItem, `${WeaponId}`>;

/** Every gun by its id's string, the key a gun's bench item shares. */
const gunsById: Readonly<Record<`${WeaponId}`, Gun>> = weaponData;

/** A gun row's level, icon and the gun it takes, named for the gun the
 *  bench grants, so the bench and the bag read one name. */
function readGunRow(item: GunBenchItem, trades?: WeaponId): BenchRow {
    const { displayName, family } = gunsById[item];
    return {
        level: requireOpenLevel(item),
        displayName,
        icon: family === GunFamily.Revolver ? "revolver" : "rifle",
        ...(trades && { trades }),
    };
}

/** What each level unlocks, the loop page's ladder, one row an item. */
const benchRows: Record<BenchItem, BenchRow> = {
    //  Chosen: at level 1, the level every new lantern stands at, so a bag
    //  with no pick, such as one whose pick is in the stash, can make one.
    [BenchItem.Pick]: {
        level: requireOpenLevel(BenchItem.Pick),
        displayName: "Pick",
        icon: "pickaxe",
    },
    //  A tool's refits gather 4/3 and 2 times as fast (N7-08, Q8).
    [BenchItem.BlackwoodAxe]: readToolRow("BlackwoodAxe"),
    [BenchItem.HeartwoodAxe]: readToolRow("HeartwoodAxe"),
    [BenchItem.BlackwoodPick]: readToolRow("BlackwoodPick"),
    [BenchItem.HeartwoodPick]: readToolRow("HeartwoodPick"),
    //  Chosen: at level 1, so a newcomer's first trip past the line can
    //  carry one; the design names its cost and no level.
    [BenchItem.Bandage]: {
        level: requireOpenLevel(BenchItem.Bandage),
        displayName: "Bandage",
        icon: "bandage",
    },
    //  The fast heal, from level 5, once the kiln's charcoal and
    //  the camps' sulfur come in.
    [BenchItem.Tonic]: {
        level: requireOpenLevel(BenchItem.Tonic),
        displayName: "Tonic",
        icon: "droplet",
    },
    //  The long gun is one rifle the player keeps and refits:
    //  the three-round rifle here, each refit below taking
    //  the one before it. The second gun, in hand
    //  within the first hour.
    [BenchItem.SingleShotRifle]: readGunRow(BenchItem.SingleShotRifle),
    //  The trigger cocks the hammer, so the revolver fires every 0.4 s
    //  where the thumb took 0.8.
    [BenchItem.DoubleAction]: readGunRow(
        BenchItem.DoubleAction,
        WeaponId.Revolver,
    ),
    //  A fourth round, a quicker bolt, clip and top-up, and the aimed
    //  spread a third tighter.
    [BenchItem.RifledSingleShot]: readGunRow(
        BenchItem.RifledSingleShot,
        WeaponId.SingleShotRifle,
    ),
    //  Five rounds by a stripper clip and a 1.3 s bolt, 300 a hit.
    [BenchItem.MagazineRefit]: readGunRow(
        BenchItem.MagazineRefit,
        WeaponId.RifledSingleShot,
    ),
    //  A speedloader halves the reload to 1.2 s, and each hit deals 50, on
    //  the same top-break.
    [BenchItem.BlackwoodRevolver]: readGunRow(
        BenchItem.BlackwoodRevolver,
        WeaponId.DoubleActionRevolver,
    ),
    //  450 a hit and six rounds, the aim zoomed 1.5x by the scope, and
    //  90% of the climb back by the braced stock where 70% came back.
    [BenchItem.HeartwoodRifle]: readGunRow(
        BenchItem.HeartwoodRifle,
        WeaponId.Rifle,
    ),
    //  125 a hit.
    [BenchItem.HeartwoodRevolver]: readGunRow(
        BenchItem.HeartwoodRevolver,
        WeaponId.BlackwoodRevolver,
    ),
    //  The kiln makes the charcoal for the round tiers. A charcoal or a
    //  heart-charcoal and a sulfur make 6 revolver or 3 rifle rounds (N7-06).
    [BenchItem.RevolverCharcoalRounds]: {
        level: requireOpenLevel(BenchItem.RevolverCharcoalRounds),
        displayName: "Charcoal revolver rounds",
        icon: "bullet",
        count: roundRecipe.revolverRounds,
    },
    [BenchItem.RifleCharcoalRounds]: {
        level: requireOpenLevel(BenchItem.RifleCharcoalRounds),
        displayName: "Charcoal rifle rounds",
        icon: "bullet",
        count: roundRecipe.rifleRounds,
    },
    [BenchItem.RevolverHeartCharcoalRounds]: {
        level: requireOpenLevel(BenchItem.RevolverHeartCharcoalRounds),
        displayName: "Heart-charcoal revolver rounds",
        icon: "bullet",
        count: roundRecipe.revolverRounds,
    },
    [BenchItem.RifleHeartCharcoalRounds]: {
        level: requireOpenLevel(BenchItem.RifleHeartCharcoalRounds),
        displayName: "Heart-charcoal rifle rounds",
        icon: "bullet",
        count: roundRecipe.rifleRounds,
    },
    [BenchItem.FinishedClaim]: {
        level: requireOpenLevel(BenchItem.FinishedClaim),
        displayName: "The finished claim",
        icon: "crown",
    },
};

/** A step of the ladder the bench makes nothing for: what a level
 *  unlocks for the group, which the bench's window reads out beside its
 *  rows. */
export interface LadderMark {
    key: string;
    displayName: string;
    icon: IconName;
    /** The level a lantern of the group must reach. */
    level: LanternLevel;
}

/** The communal chest's capacity: from level 5 every chest of the group
 *  holds 24 stacks, `readChestSlots` in the home. The hammer places a
 *  chest and nothing is made for it, as Valheim's and Rust's benches make
 *  no storage. */
export const largeChestMark: LadderMark = {
    key: LadderStep.LargerChest,
    displayName: "Larger chest",
    icon: "gift",
    level: requireOpenLevel(LadderStep.LargerChest),
};

/** Every mark of the ladder, in its order. */
export const ladderMarks: readonly LadderMark[] = [largeChestMark];

/** Every row of the bench, in the ladder's order. */
export const benchUnlocks: readonly BenchUnlock[] =
    Object.values(BenchItem).map(readBenchUnlock);

/** The items another stream registers: the gathering's tools, and the
 *  arms' guns and their rounds. */
const itemsRegisteredElsewhere = new Set<string>([
    ...toolTiers.map((tier) => tier.item),
    ...weaponIds,
    ...roundItems,
    ...retiredRoundItems,
]);

//  Each row's item registered once, so a bag holds it by name. A heal stacks as its row says and carries the heal group's
//  tag.
for (const item of Object.values(BenchItem)) {
    if (itemsRegisteredElsewhere.has(item)) continue;
    const heal = readHealRow(item);
    defineItem(item, {
        displayName: benchRows[item].displayName,
        icon: readItemIcon(item, benchRows[item].icon),
        ...(heal && { maxStack: heal.maxStack, tags: [healTag] }),
    });
}

/** The level of the group of the player of id `playerId`, whose rows the
 *  bench makes, or 0 for a player in no group. */
export function readCraftLevel(world: World, playerId: string): number {
    return findPlayerGroup(world, playerId)?.get(GroupTrait)?.level ?? 0;
}

/** The rows `level` unlocks, every level below it included. */
export function listUnlocked(level: number): BenchUnlock[] {
    return benchUnlocks.filter((unlock) => unlock.level <= level);
}

/** Why a player may not make an item at the bench. */
export enum BenchRefusal {
    /** The group has not reached the item's level. */
    Locked = "locked",
    /** No crafting table of the group stands within reach. */
    NoBench = "no-bench",
    /** The table in reach is shut by its home's night, from the bell's
     *  admission to the night's end. */
    HomeGone = "home-gone",
    /** The crafting table in reach has no roof of its home over it. */
    TableNoCover = "table-no-cover",
    /** The night is over and the table, or its roof, has not returned. */
    TableNotBack = "table-not-back",
    /** The table's tier, its home's lantern's, is below the item's. */
    TableTier = "table-tier",
    /** The queue it would join, the table's or the player's own, holds
     *  `craftOrdersMost` orders. */
    QueueFull = "queue-full",
    /** A refit asked for more than one: each takes the gun before it. */
    OneAtATime = "one-at-a-time",
    /** The player holds too little of the materials it costs. */
    NotEnough = "not-enough",
    /** A refit, and the bag holds no gun it refits. */
    NoGunToRefit = "no-gun-to-refit",
    /** A tool's refit, and the bag holds no tier of the tool before it. */
    NoToolToRefit = "no-tool-to-refit",
}

/** Checks whether the player may queue `count` batches of `item`: at the
 *  group's bench unless it is made anywhere, unlocked, holding a refit's
 *  gun or tool, with room in the queue and every batch's cost. */
export function findCraftRefusal(
    world: World,
    player: PlayerEntity,
    item: BenchItem,
    count = 1,
): BenchRefusal | null {
    const unlock = benchRows[item];
    const playerId = readPlayerId(player);
    const isAnywhere = madeAnywhere.has(item);
    const table = isAnywhere
        ? null
        : findOrderTable(world, player, TableRead.Fresh);
    if (!isAnywhere) {
        const refusal = readTableRefusal(table, unlock.level);
        if (refusal) return refusal;
    }
    //  A basic made anywhere is open to a player in no group too.
    const level = readCraftLevel(world, playerId);
    if ((isAnywhere ? Math.max(level, 1) : level) < unlock.level)
        return BenchRefusal.Locked;
    if (unlock.trades && count > 1) return BenchRefusal.OneAtATime;
    if (unlock.trades && !isHoldingItem(world, player, unlock.trades))
        return isTool(unlock.trades)
            ? BenchRefusal.NoToolToRefit
            : BenchRefusal.NoGunToRefit;
    //  What needs the table waits in the table's queue, and what is made
    //  anywhere in the player's own.
    const character = findCharacter(world, player);
    const orders = table
        ? table.entity.get(TableWorkTrait)?.orders
        : character && readCraftQueue(character).orders;
    if ((orders?.length ?? 0) >= craftOrdersMost) return BenchRefusal.QueueFull;
    if (!isAffordable(world, player, multiplyCost(readCost(item), count)))
        return BenchRefusal.NotEnough;
    return null;
}

/** Why the player may not make an item of `level` at `table`, the table
 *  in reach, or null where the table makes it. */
export function readTableRefusal(
    table: TableAt | null,
    level: number,
): BenchRefusal | null {
    if (!table) return BenchRefusal.NoBench;
    switch (table.refusal) {
        case null:
            break;
        case TableRefusal.Night:
            return BenchRefusal.HomeGone;
        case TableRefusal.NotBack:
            return BenchRefusal.TableNotBack;
        case TableRefusal.NoCover:
            return BenchRefusal.TableNoCover;
        case TableRefusal.OutOfReach:
            return BenchRefusal.NoBench;
    }
    const needs = readTableTier(level);
    return needs !== null && (table.tier ?? 0) < needs
        ? BenchRefusal.TableTier
        : null;
}

/** Whether `player`'s character's bag holds `item`, a gun drawn or not,
 *  or a tool. */
export function isHoldingItem(
    world: World,
    player: PlayerEntity,
    item: NonNullable<BenchUnlock["trades"]>,
) {
    const character = findCharacter(world, player);
    return character !== null && countItem(character, item) > 0;
}

/** Whether a refit trades `traded`, a tool, rather than a gun. */
function isTool(traded: WeaponId | Tool | ToolItem): traded is Tool | ToolItem {
    return findToolTier(traded) !== undefined;
}

/** The row of `item`: one make gives one unless the row says more. */
export function readBenchUnlock(item: BenchItem): BenchUnlock {
    return { item, count: 1, ...benchRows[item], cost: readCost(item) };
}

/** What making `item` takes: its row of `benchCosts`, which
 *  names every bench item, so a row left out is a type error here. */
export function readCost(item: BenchItem): Materials {
    return benchCosts[item];
}
