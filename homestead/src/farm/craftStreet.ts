import {
    createQuery,
    defineTrait,
    findEntity,
    InteractedEvent,
    readEvents,
    type AuthoritativeStep,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import { BuildStageTrait, type WorkshopCost } from "../kits/diorama-village";
import { raiseRepairStage } from "./houses";
import { FarmItem } from "./items";
import { ForgeTool } from "./forged";

//  The harbour's craft street, the farm's rules and not the kit's. Its
//  district opens as a building site the player pays to finish, as the
//  quay does, and once built its three shops sell upgrades and
//  the smith stands at his forge. Stardew Valley's Robin raises each later
//  building for more; the numbers were chosen by the dispatcher on fork 1
//  for the maintainer to tune after playing.

/** The street's site: its cost and the presses that raise it. About one
 *  and a half quays, since it opens three shops and the forge. */
export const craftStreetRules: { cost: WorkshopCost; buildStages: number } = {
    cost: {
        coins: 900,
        items: { [FarmItem.Wood]: 24, [FarmItem.Stone]: 16 },
    },
    buildStages: 4,
};

/** On the street's site at its gate. Its stages are the kit's
 *  `BuildStageTrait` beside it. */
export const CraftStreetTrait = defineTrait("craftStreet", {});

const streets = createQuery(CraftStreetTrait, BuildStageTrait);

/** The street's site, where the harbour stands. */
export const findCraftStreet = (world: World) => findEntity(world, streets);

/** The stages `street`'s site stands raised by, 0 where none stands. */
export const readStreetStage = (street: Entity | undefined) =>
    street?.get(BuildStageTrait)?.stage ?? 0;

/** Whether the street stands finished on `world`: its gate gone, its
 *  shops open and the smith at the forge. */
export function isCraftStreetBuilt(world: World) {
    const build = findCraftStreet(world)?.get(BuildStageTrait);
    return !!build && build.stage >= build.buildStages;
}

/** Raises the street's site a stage at each press that pays one. */
export function takeCraftStreetPresses(step: AuthoritativeStep) {
    for (const { entity, record } of readEvents(step, InteractedEvent)) {
        const presser = record.by;
        if (
            entity?.has(CraftStreetTrait) &&
            presser &&
            !isCraftStreetBuilt(step.world)
        )
            raiseRepairStage(step, entity, presser);
    }
}

/** Metres from the forge within which its offers show over it. */
export const forgeReach = 6;

/** A forge offer: its name on the forge's card, the copper ore it takes
 *  and its coins. */
export interface ForgeOffer {
    name: string;
    copperOre: number;
    coins: number;
}

//  Shown at the forge from the street's opening, so the smith's need is
//  what points the player to the mine. The numbers were chosen by the dispatcher
//  on the street's fork 1, and forge.ts forges them.
/** What the smith offers to forge, each for copper ore and coins. */
export const forgeOffers: Record<ForgeTool, ForgeOffer> = {
    [ForgeTool.Pickaxe]: { name: "Pickaxe", copperOre: 12, coins: 200 },
    [ForgeTool.Axe]: { name: "Axe", copperOre: 12, coins: 200 },
    [ForgeTool.WateringCan]: {
        name: "Wide can",
        copperOre: 8,
        coins: 150,
    },
};
