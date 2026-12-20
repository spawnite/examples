import { scaleStoredAmounts } from "../gathering/unitScale";
import {
    addTrait,
    defineSave,
    defineTrait,
    Reach,
    setTrait,
    type Authority,
    type Entity,
    type JoinStep,
} from "@spawnite/engine/core";
import { z } from "@spawnite/schema";
import { Material, type Materials } from "../gathering/resources";
import { convertResinAmounts, dropRetiredMaterials } from "../gathering/kinds";

//  What a player holds of the night's materials, the drops held nights
//  give and what a bell stakes for a rise, is the character's bag the
//  gathering fills: one store, read and spent through the gathering's
//  door. The night keeps its own record of a player beside it, in the
//  player's record: the levels whose drop the player has had, since a
//  level's drop pays once (B-01, M-40), and what a full bag could not take
//  of a stake back or a drop.

export {
    addMaterials,
    isAffordable,
    readMaterials,
    takeMaterials,
} from "../gathering/materials";

/** Nothing owed, as a new player's record holds it. */
const noneOwed: Materials = {};
const noItemsOwed: Readonly<Record<string, number>> = {};

const noLevels: readonly number[] = [];

/** The night's record of a player: the levels whose drop the player has
 *  had, each once, and the materials owed that the bag had no room
 *  for. */
export const NightRewardsTrait = defineTrait(
    "nightRewards",
    {
        droppedLevels: () => [] as number[],
        owed: () => ({ ...noneOwed }),
        /** Rolled items, by name, that neither the bag nor the stash had
         *  room for, which reach the bag when it has room. */
        owedItems: (): Record<string, number> => ({}),
    },
    { reach: Reach.Authority },
);

/** `stacks` cut to what is still owed of each, by `owedItems` and `owed`;
 *  a stack with nothing owed goes. */
export function readStillOwed<Stack extends { item: string; count: number }>(
    stacks: readonly Stack[],
    owedItems: Readonly<Record<string, number>>,
    owed: Readonly<Record<string, number | undefined>>,
): Stack[] {
    return stacks.flatMap((stack) => {
        const left = (owedItems[stack.item] ?? 0) + (owed[stack.item] ?? 0);
        const count = Math.min(stack.count, left);
        return count > 0 ? [{ ...stack, count }] : [];
    });
}

/** The night's record of a player, as plain values to write. */
interface Rewards {
    droppedLevels: number[];
    owed: Materials;
    owedItems: Record<string, number>;
}

function writeRewards(
    writer: Authority | JoinStep,
    player: Entity,
    rewards: Rewards,
) {
    if (player.has(NightRewardsTrait))
        setTrait(writer, player, NightRewardsTrait, rewards);
    else addTrait(writer, player, NightRewardsTrait, rewards);
}

/** The levels whose drop `player` has had, in the order they paid. */
export const readDroppedLevels = (player: Entity): readonly number[] =>
    player.get(NightRewardsTrait)?.droppedLevels ?? noLevels;

/** What `player` is owed that the bag had no room for. */
export const readOwed = (player: Entity): Materials =>
    player.get(NightRewardsTrait)?.owed ?? noneOwed;

/** The rolled items `player` is owed, by name. */
export const readOwedItems = (
    player: Entity,
): Readonly<Record<string, number>> =>
    player.get(NightRewardsTrait)?.owedItems ?? noItemsOwed;

/** `player`'s rewards as plain values, to write back with a change. */
const readRewards = (player: Entity): Rewards => ({
    droppedLevels: [...readDroppedLevels(player)],
    owed: readOwed(player),
    owedItems: { ...readOwedItems(player) },
});

/** Marks `level`'s drop paid to `player`, so it pays the player no more. */
export function markDropped(
    writer: Authority | JoinStep,
    player: Entity,
    level: number,
) {
    const levels = readDroppedLevels(player);
    if (levels.includes(level)) return;
    writeRewards(writer, player, {
        ...readRewards(player),
        droppedLevels: [...levels, level],
    });
}

/** `first` and `second` added together. */
export function sumMaterials(first: Materials, second: Materials): Materials {
    const sum: Materials = { ...first };
    for (const [material, count] of Object.entries(second) as [
        keyof Materials,
        number,
    ][])
        if (count > 0) sum[material] = (sum[material] ?? 0) + count;
    return sum;
}

/** Owes `player` `amounts` beside what it is owed already. */
export function oweMaterials(
    writer: Authority,
    player: Entity,
    amounts: Materials,
) {
    writeRewards(writer, player, {
        ...readRewards(player),
        owed: sumMaterials(readOwed(player), amounts),
    });
}

/** Sets what `player` is owed to `owed`, such as what is left once the bag
 *  took a part of it. */
export function setOwed(writer: Authority, player: Entity, owed: Materials) {
    writeRewards(writer, player, { ...readRewards(player), owed });
}

/** Owes `player` each of `stacks`, on top of what the player is owed. */
export function oweItems(
    writer: Authority,
    player: Entity,
    stacks: readonly { item: string; count: number }[],
) {
    const owedItems = { ...readOwedItems(player) };
    for (const { item, count } of stacks)
        owedItems[item] = (owedItems[item] ?? 0) + count;
    writeRewards(writer, player, { ...readRewards(player), owedItems });
}

/** Sets the rolled items `player` is owed to `owedItems`. */
export function setOwedItems(
    writer: Authority,
    player: Entity,
    owedItems: Record<string, number>,
) {
    writeRewards(writer, player, { ...readRewards(player), owedItems });
}

const amount = z.int().check(z.positive());

/** The night's record of the player: kept in the player's record in each
 *  world, beside the bag it pays into, as `src/game.ts` moves it. */
export const rewardsSave = defineSave({
    scopes: ["player"],
    version: 13,
    migrations: {
        //  Version 1 kept the UTC day of the last drop; the rolling wait
        //  counts from a moment, so that day's start stands in for it, as
        //  the lantern's save moved its last rise.
        2: ({ dropDay, ...fields }: { dropDay: number }) => ({
            ...fields,
            droppedAtSeconds: dropDay < 0 ? -1 : dropDay * 86_400,
        }),
        //  Version 2 kept no record of what the 20 hours paid; version 4
        //  drops the 20 hours, so none is kept here either.
        3: (fields: { droppedAtSeconds: number }) => ({
            ...fields,
            dropped: {},
        }),
        //  Version 3 kept a rolling 20 hours of drops, which a level's
        //  drop paid once replaces (B-01). No record says which levels
        //  paid, so none is marked: a player before launch may be paid a
        //  level's drop once more.
        4: ({
            droppedAtSeconds: _droppedAtSeconds,
            dropped: _dropped,
            ...fields
        }: {
            droppedAtSeconds: number;
            dropped: unknown;
        }) => ({ ...fields, droppedLevels: [] }),
        //  Version 4 kept no thank-you: none paid yet.
        5: (fields: object) => ({ ...fields, thanks: [] }),
        //  Version 5 kept no full cache at the Pine: none paid yet.
        6: (fields: object) => ({ ...fields, pineFullAtSeconds: -1 }),
        //  Versions 7 and 8 added and dropped a mark of whether the first
        //  home planting had raised a creature, which no planting raises
        //  now: the schema leaves the mark out.
        7: (fields: object) => fields,
        8: (fields: object) => fields,
        //  Version 8 could owe stone, which left the economy: it goes, and
        //  every other amount stays.
        9: ({ owed, ...fields }: { owed: Record<string, number> }) => ({
            ...fields,
            owed: dropRetiredMaterials(owed),
        }),
        //  Version 9 kept the player's last full cache at the Pine, whose
        //  20 hours paid a second win a quarter; every win pays its share
        //  now, so the stamp goes. It also starts the rolled items owed.
        10: ({
            pineFullAtSeconds: _pineFullAtSeconds,
            ...fields
        }: {
            pineFullAtSeconds: unknown;
        }) => ({ ...fields, owedItems: {} }),
        //  Version 10 could owe resin, which became embers at 3 for 5.
        11: ({ owed, ...fields }: { owed: Record<string, number> }) => ({
            ...fields,
            owed: convertResinAmounts(owed),
        }),
        //  Version 11 kept the moments of a helper's gather thank-yous,
        //  which a quarter of the night's pot replaces, with no limit a
        //  day: the stamps go.
        12: ({ thanks: _thanks, ...fields }: { thanks: unknown }) => fields,
        //  Version 12 kept what was owed before each material took its
        //  unit.
        13: ({
            owed,
            owedItems,
            ...fields
        }: {
            owed: Record<string, number>;
            owedItems: Record<string, number>;
        }) => ({
            ...fields,
            owed: scaleStoredAmounts(owed),
            owedItems: scaleStoredAmounts(owedItems),
        }),
    },
    schema: z.object({
        droppedLevels: z.array(z.int().check(z.gte(1), z.lte(12))),
        owed: z.partialRecord(z.enum(Material), amount),
        owedItems: z.record(z.string(), amount),
    }),
    read: ({ player }) => readRewards(player),
    restore: ({ player, writer }, saved) =>
        writeRewards(writer, player, {
            droppedLevels: [...saved.droppedLevels],
            owed: { ...saved.owed },
            owedItems: { ...saved.owedItems },
        }),
});
