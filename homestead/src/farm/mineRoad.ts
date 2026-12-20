import {
    readGameSecondsAfter,
    setTrait,
    type AuthoritativeStep,
    type World,
} from "@spawnite/engine/core";
import { isJobHeld } from "./book";
import { craftStreetRules } from "./craftStreet";
import { goalChapters, readPipName } from "./goalPlate";
import { GuideStep, GuideTrait, villageCheer } from "./guide";
import { isHillHouseLivedIn, readCraftStreetStage } from "./harbourSites";
import { HillHouse } from "./hill";
import { VillagerJob } from "./jobs";
import { FarmMap, FarmMapTrait } from "./maps";
import { QuayHandLoadTrait } from "./quay";

//  My Time at Portia and My Time at Sandrock open a new worksite on a
//  civic project the town finishes, and Stardew Valley's mines open as
//  the town's need for ore shows. The road to the mine opens once the
//  harbour runs itself: its villagers at work, a ship loaded with no
//  press of the player's, and the smith asking for ore. Isla's job is the mine's, so the first step counts her
//  moved in, not at work.

/** Whether the hill's villagers run the town: Posy at the produce stall
 *  and Corin at the quay hold their jobs, and Isla lives in her house. */
export const isTownRunning = (world: World) =>
    isJobHeld(world, VillagerJob.Stall) &&
    isJobHeld(world, VillagerJob.Quay) &&
    isHillHouseLivedIn(world, HillHouse.Carter);

/** Whether the smith asks for ore: the craft street stands, its forge
 *  lit with its offers in ore. */
export const isSmithAsking = (world: World) =>
    readCraftStreetStage(world) >= craftStreetRules.buildStages;

/** Whether the quay hand has loaded a docked ship with no press of the
 *  player's, a fact the land save keeps. */
export const isShipLoadedByHand = (world: World) =>
    !!world.get(QuayHandLoadTrait)?.isShipLoadedByHand;

/** Whether the harbour has earned the mine: its three steps met now. */
export const isMineEarned = (world: World) =>
    isTownRunning(world) && isSmithAsking(world) && isShipLoadedByHand(world);

/** One of the mine road's steps: the harbour chapter's pip it is, by
 *  the pip's last step, and whether it is met now. */
interface MineRoadStepRule {
    end: GuideStep;
    isMet: (world: World) => boolean;
}

/** The harbour chapter's pip ending at `end`, as the plate names it;
 *  throws where the chapter has none. */
function requireHarbourPipName(end: GuideStep) {
    const pip = goalChapters
        .find((chapter) => chapter.map === FarmMap.Harbour)
        ?.pips.find((rule) => rule.end === end);
    if (!pip)
        throw new Error(`The harbour's chapter has no pip ending at ${end}.`);
    return readPipName(pip);
}

//  Read at a call, not at load: this file reaches guide.ts through
//  goalPlate.ts, so the steps may not be defined yet as this one loads.
/** The mine road's three steps, in the harbour chapter's order. */
const readMineRoadRules = (): readonly MineRoadStepRule[] => [
    { end: GuideStep.RepairCarter, isMet: isTownRunning },
    { end: GuideStep.BuildCraftStreet, isMet: isSmithAsking },
    { end: GuideStep.ShipOnItsOwn, isMet: isShipLoadedByHand },
];

/** The mine road's three steps, each by the harbour chapter's words and
 *  whether it is met now, as the gate's card and the route show them. */
export const readMineRoadSteps = (world: World) =>
    readMineRoadRules().map(({ end, isMet }) => ({
        name: requireHarbourPipName(end),
        end,
        isDone: isMet(world),
    }));

/** Opens the road to the mine the step the harbour earns it, on whichever
 *  map the player stands, since the quay hand loads through the time
 *  away too, and starts its cheer, which no crowd waits on. */
export function openMine(step: AuthoritativeStep) {
    const at = step.world.get(FarmMapTrait);
    if (!at || at.opened.includes(FarmMap.Mine)) return;
    if (!isMineEarned(step.world)) return;
    setTrait(step, step.world, FarmMapTrait, {
        opened: [...at.opened, FarmMap.Mine],
    });
    const startsAt = readGameSecondsAfter(step, villageCheer.leadSeconds);
    setTrait(step, step.world, GuideTrait, {
        cheerTo: FarmMap.Mine,
        cheerStartsAtSeconds: startsAt,
        gatheredAtSeconds: startsAt,
    });
}
