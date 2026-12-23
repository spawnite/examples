import { type World } from "@spawnite/engine/core";
import {
    findGuideWaypoint,
    isSavingForMouth,
    GuideStep,
    isAreaStep,
    isLeadingFromGreeting,
    readShownGuideStep,
} from "../guide";

//  The guide's chain first: at a goal a press or two away, such as the
//  first sowing, its marker stays. At a goal that waits on a stretch of
//  farming, saving for a site, filling the board, a night for the barn,
//  or a woodlot tree's growth, a moment the farming meets takes the
//  marker while the goal waits on nothing the player can do now, as
//  `isLessonOverChain` says. The harbour road's wait for the cart's
//  first trip yields too.
/** The steps whose marker a moment may take. */
const yieldingSteps = new Set([
    GuideStep.BuildMill,
    GuideStep.BuildBakery,
    GuideStep.FillRequests,
    GuideStep.RepairFarmhand,
    GuideStep.RepairWoodcutter,
    GuideStep.RepairBaker,
    GuideStep.RepairCartDriver,
    GuideStep.BuildVillageBakery,
    //  The cart's first trip waits on the clock. The order, the road's
    //  last step, yields only while Elsie's crate waits on her bake.
    GuideStep.CartRun,
    //  The harbour's sites wait on saving as the village's houses do, a
    //  ship on its hours, and the quay hand's own load on the clock.
    GuideStep.BuildQuay,
    GuideStep.LoadShip,
    GuideStep.OpenHill,
    GuideStep.RepairStallkeeper,
    GuideStep.RepairQuayHand,
    GuideStep.RepairCarter,
    GuideStep.BuildCraftStreet,
    GuideStep.ShipOnItsOwn,
    //  Past the last chapter the order is a side activity, so a lesson
    //  takes the marker from it while it waits.
    GuideStep.BestOrder,
    GuideStep.Done,
]);

/** Where the chain's goal stands for the player now. */
export enum ChainGoal {
    /** It marks nothing. */
    None = "none",
    /** It marks a place the player can act at now: a press, a walk, a
     *  good to gather or sell. */
    Now = "now",
    /** Its marker rests over where the goal's next good comes from, such
     *  as a growing crop the coins wait on. */
    Resting = "resting",
    /** It waits on the clock: a source that gives only later, such as a
     *  mill grinding the step's own batch. */
    Waiting = "waiting",
}

/** What `isLessonOverChain` reads of the chain. */
export interface ChainFacts {
    /** Whether the chain's step waits on a stretch of farming, saving or
     *  the clock, so a lesson may come in while it waits. */
    isYielding: boolean;
    goal: ChainGoal;
}

//  A lesson takes the plate and its marker only while the chain's goal
//  waits on nothing the player can do now, so the plate never names a
//  side goal while the chain's own lies in reach. A lesson that waits
//  shows when the goal next waits.
/** Whether a lesson may take the plate and its marker from the chain's
 *  goal: while it marks nothing or waits on the clock, or while a
 *  yielding step's marker rests. */
export const isLessonOverChain = ({ isYielding, goal }: ChainFacts) =>
    goal === ChainGoal.None ||
    goal === ChainGoal.Waiting ||
    (isYielding && goal === ChainGoal.Resting);

/** Where the chain's goal stands now, as `ChainGoal` says. */
function readChainGoal(world: World) {
    const waypoint = findGuideWaypoint(world);
    if (!waypoint) return ChainGoal.None;
    if (waypoint.isWaiting) return ChainGoal.Waiting;
    return waypoint.isResting ? ChainGoal.Resting : ChainGoal.Now;
}

/** Whether the chain's goal keeps the plate and the marker from every
 *  lesson now. */
export function isChainKeeping(world: World) {
    const step = readShownGuideStep(world);
    //  The farm's fights come before its farming, so a fight keeps the
    //  marker and the plate until its area is cleared, whatever the
    //  hour.
    if (isAreaStep(step)) return true;
    //  A mine mouth is a build while the player saves for its next stage,
    //  as the harbour's sites are. The goal a greeter's line asked for
    //  keeps the marker as a goal a press away does, until the player
    //  first reaches it.
    const isYielding =
        (yieldingSteps.has(step) || isSavingForMouth(world, step)) &&
        !isLeadingFromGreeting(world);
    return !isLessonOverChain({ isYielding, goal: readChainGoal(world) });
}
