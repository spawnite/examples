import {
    editList,
    type AuthoritativeStep,
    type Entity,
} from "@spawnite/engine/core";
import {
    addItem,
    countItem,
    InventoryTrait,
    removeItem,
} from "@spawnite/engine/inventory";
import { HealItem, healRows } from "../deep/heals";
import {
    findToolTier,
    Tool,
    ToolItem,
    toolTiers,
} from "../gathering/resources";
import { requireOpenLevel } from "../lantern/ladder";
import { BenchItem } from "../lantern/benchItem";

//  The kit a play check stands the creator with: one tier of a tool in
//  place of the others, and the best tools and heals a home's level has
//  opened, each read from the bench row the ladder opens it with, as the
//  level's guns are.

/** A heal group's worth of heals: one slot of bandages and one of
 *  tonics. */
export const healLoad: Readonly<Record<HealItem, number>> = {
    [HealItem.Bandage]: healRows[HealItem.Bandage].maxStack,
    [HealItem.Tonic]: healRows[HealItem.Tonic].maxStack,
};

/** Each heal's bench row, which the ladder opens it with. */
const healBenchItems: Readonly<Record<HealItem, BenchItem>> = {
    [HealItem.Bandage]: BenchItem.Bandage,
    [HealItem.Tonic]: BenchItem.Tonic,
};

/** Each tool's refits in order, after the start kit's tool. */
const toolSteps = {
    [Tool.Axe]: [
        [BenchItem.BlackwoodAxe, ToolItem.BlackwoodAxe],
        [BenchItem.HeartwoodAxe, ToolItem.HeartwoodAxe],
    ],
    [Tool.Pick]: [
        [BenchItem.BlackwoodPick, ToolItem.BlackwoodPick],
        [BenchItem.HeartwoodPick, ToolItem.HeartwoodPick],
    ],
} as const;

/** The best axe and pick the ladder has opened at `level`. */
export function readLadderTools(level: number): (Tool | ToolItem)[] {
    return ([Tool.Axe, Tool.Pick] as const).map((tool) => {
        let best: Tool | ToolItem = tool;
        for (const [item, refit] of toolSteps[tool])
            if (requireOpenLevel(item) <= level) best = refit;
        return best;
    });
}

/** A heal group's worth of each heal the ladder has opened at `level`. */
export function readLadderHeals(
    level: number,
): Partial<Record<HealItem, number>> {
    const heals: Partial<Record<HealItem, number>> = {};
    for (const heal of Object.values(HealItem))
        if (requireOpenLevel(healBenchItems[heal]) <= level)
            heals[heal] = healLoad[heal];
    return heals;
}

/** Puts `tools` in `character`'s bag in place of every other tier of
 *  each one's tool, all of them or, where the bag has no room, none:
 *  answers whether it holds them. */
export function giveToolTier(
    step: AuthoritativeStep,
    character: Entity,
    tools: readonly (Tool | ToolItem)[],
): boolean {
    //  An edit publishes a new array, so this one keeps the bag as it was.
    const before = character.get(InventoryTrait)?.stacks ?? [];
    for (const given of tools) {
        const tool = findToolTier(given)?.tool;
        for (const tier of toolTiers) {
            if (tier.tool !== tool || tier.item === given) continue;
            const count = countItem(character, tier.item);
            if (count > 0)
                removeItem(step, character, { item: tier.item, count });
        }
        if (countItem(character, given) === 0)
            addItem(step, character, { item: given, count: 1 });
    }
    const isHeld = tools.every((tool) => countItem(character, tool) > 0);
    //  Whole or not at all: a bag with no room for one gets its tiers back.
    if (!isHeld)
        editList(step, character, InventoryTrait.fields.stacks).copyFrom(
            before,
        );
    return isHeld;
}
