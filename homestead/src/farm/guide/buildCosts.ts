import { type Entity, type World } from "@spawnite/engine/core";
import { countItem } from "@spawnite/engine/inventory";
import { readStageCost, type WorkshopRecipe } from "../../kits/diorama-village";
import { FarmItem, isFarmItem } from "../items";

/** What a goal reads: the world, and the player's character and their
 *  wallet's coins, written in place each step. */
export interface GoalRead {
    world: World;
    character: Entity;
    coins: number;
}

/** A staged build's next stage alone, as a one-stage build: a mouth's
 *  press pays one board, so the guide asks for that board's cost. */
export const readNextStage = ({ build, stage }: MissingCostOptions) => ({
    build: { cost: readStageCost(build, stage), buildStages: 1 },
    stage: 0,
});

/** The coins the next stage of a staged build raised by `stage` pays, or
 *  none once it stands finished. */
export const readNextStageCoins = ({ build, stage }: MissingCostOptions) =>
    stage < (build.buildStages ?? 1)
        ? readStageCost(build, stage).coins
        : undefined;

/** What a goal can lack before its place takes a press: an item for
 *  the bag, or the coins. */
export type GuideNeed = FarmItem | typeof coinsNeed;

/** The coins as a goal's need. */
export const coinsNeed = "coins";

/** What a site still takes: each stage's share from `stage` on. */
export function readCostLeft(
    recipe: Pick<WorkshopRecipe, "cost" | "buildStages">,
    stage: number,
) {
    let coins = 0;
    const items = new Map<string, number>();
    for (let next = stage; next < (recipe.buildStages ?? 1); next += 1) {
        const share = readStageCost(recipe, next);
        coins += share.coins;
        for (const [item, count] of Object.entries(share.items))
            items.set(item, (items.get(item) ?? 0) + count);
    }
    return { coins, items };
}

/** What `findMissingCost` takes: a staged build's cost and stages, and
 *  the stages it stands raised by. */
export interface MissingCostOptions {
    build: Pick<WorkshopRecipe, "cost" | "buildStages">;
    stage: number;
}

/** The first of a staged build's cost left the player lacks, or none. */
export function findMissingCost(
    { build, stage }: MissingCostOptions,
    { character, coins }: GoalRead,
): GuideNeed | undefined {
    const left = readCostLeft(build, stage);
    for (const [item, count] of left.items)
        if (isFarmItem(item) && countItem(character, item) < count) return item;
    return coins < left.coins ? coinsNeed : undefined;
}

/** The first of a staged build's next stage the player lacks, or none
 *  once it stands whole. */
export const findMissingStageCost = (
    options: MissingCostOptions,
    read: GoalRead,
) =>
    options.stage < (options.build.buildStages ?? 1)
        ? findMissingCost(readNextStage(options), read)
        : undefined;
