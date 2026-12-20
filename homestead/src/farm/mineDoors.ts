import {
    createQuery,
    defineTrait,
    findEntity,
    Not,
    type World,
} from "@spawnite/engine/core";
import { BuildStageTrait } from "../kits/diorama-village";
import { FarmItem } from "./items";
import { readKeptMap } from "./keptLand";
import { FarmMap, LeftMapTrait } from "./maps";
import { MineDoor } from "./mineRooms";
import type { SiteRules } from "./SiteGate";

//  The mine's three mouths, apart from the inside's rules in
//  mineInside.ts so the stall, the store and the quay read the gallery's
//  door with no loop between them.

//  Stardew Valley's and Sun Haven's mines open a floor when the player
//  reaches it; here a boarded mouth is a site paid in stages, as the
//  village's houses are repaired, each stage taking down a board (call
//  2). No door takes a payment before its room is playable.
/** Each mouth's site, all its stages together, or null while its room
 *  is not built and its boards carry no price: the main mouth's two
 *  stages each 75 coins, 4 wood and 2 stone, the west's three each 100
 *  coins, 4 wood and 3 stone, and the ledge's three each 150 coins, 5
 *  wood and 4 stone. */
export const mouthRules: Record<MineDoor, SiteRules | null> = {
    [MineDoor.West]: {
        cost: {
            coins: 300,
            items: { [FarmItem.Wood]: 12, [FarmItem.Stone]: 9 },
        },
        buildStages: 3,
    },
    [MineDoor.Main]: {
        cost: {
            coins: 150,
            items: { [FarmItem.Wood]: 8, [FarmItem.Stone]: 4 },
        },
        buildStages: 2,
    },
    [MineDoor.Ledge]: {
        cost: {
            coins: 450,
            items: { [FarmItem.Wood]: 15, [FarmItem.Stone]: 12 },
        },
        buildStages: 3,
    },
};

/** On a mouth's site on the mountainside: the door it boards. Its
 *  stages are the kit's `BuildStageTrait` beside it. */
export const MineMouthTrait = defineTrait("mineMouth", {
    door: MineDoor.Main,
});

const standingMouths = createQuery(
    MineMouthTrait,
    BuildStageTrait,
    Not(LeftMapTrait),
);

/** `door`'s mouth site, where the mountainside stands. */
export const findMouth = (world: World, door: MineDoor) =>
    findEntity(
        world,
        standingMouths,
        (mouth) => mouth.get(MineMouthTrait)?.door === door,
    );

/** The stages `door`'s mouth stands taken down by: its site's where the
 *  mountainside stands, else the stage the land keeps for it. */
export function readMouthStage(world: World, door: MineDoor) {
    const site = findMouth(world, door)?.get(BuildStageTrait);
    if (site) return site.stage;
    return readKeptMap(world, FarmMap.Mine)?.mouths?.[door] ?? 0;
}

/** Whether `door`'s mouth stands open: its room built and its last
 *  stage paid. */
export function isMouthOpen(world: World, door: MineDoor) {
    const rules = mouthRules[door];
    return !!rules && readMouthStage(world, door) >= rules.buildStages;
}
