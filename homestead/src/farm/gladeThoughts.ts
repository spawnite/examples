import { GuideStep } from "./guide";
import { GuideMoment } from "./momentState";

//  The player is an adventurer on the way
//  to their grandfather's village, and the glade is his old camp on the
//  road. Each line says why a step matters, never how: the goal plate
//  says what to do. The wording is a first draft for review in play.

/** The glade's thoughts, in the order the steps meet them. */
export const gladeThoughtMoments = [
    GuideMoment.ThoughtWake,
    GuideMoment.ThoughtNearAxe,
    GuideMoment.ThoughtFellOaks,
    GuideMoment.ThoughtCraftWeapon,
    GuideMoment.ThoughtTrainPost,
    GuideMoment.ThoughtDodgeDummy,
    GuideMoment.ThoughtTravelFarm,
] as const;

/** One of the glade's thoughts. */
export type GladeThoughtMoment = (typeof gladeThoughtMoments)[number];

/** Each thought's line. */
export const gladeThoughts: Record<GladeThoughtMoment, string> = {
    [GuideMoment.ThoughtWake]:
        "Almost there. Grandpa's farm is just north of his old camp.",
    [GuideMoment.ThoughtNearAxe]:
        "His letter said the axe would still be here.",
    [GuideMoment.ThoughtFellOaks]:
        "Two oaks. Enough wood for what he asked me to make.",
    [GuideMoment.ThoughtCraftWeapon]:
        "A sword of oak. 'Never walk the woods empty-handed,' he wrote.",
    [GuideMoment.ThoughtTrainPost]: "Three quick cuts, the way he taught me.",
    [GuideMoment.ThoughtDodgeDummy]:
        "His dummy swings back. He taught me to step away.",
    [GuideMoment.ThoughtTravelFarm]: "The gate is open. North, to Grandpa.",
};

/** The guide's step each thought belongs to: it falls due as the step
 *  starts and is done once the step has passed. */
export const gladeThoughtSteps: Record<GladeThoughtMoment, GuideStep> = {
    [GuideMoment.ThoughtWake]: GuideStep.PullAxe,
    [GuideMoment.ThoughtNearAxe]: GuideStep.PullAxe,
    [GuideMoment.ThoughtFellOaks]: GuideStep.FellOaks,
    [GuideMoment.ThoughtCraftWeapon]: GuideStep.CraftWeapon,
    [GuideMoment.ThoughtTrainPost]: GuideStep.TrainPost,
    [GuideMoment.ThoughtDodgeDummy]: GuideStep.DodgeDummy,
    [GuideMoment.ThoughtTravelFarm]: GuideStep.TravelFarm,
};

/** Metres from the axe's stump at which the player thinks of his letter:
 *  past halfway along the 4.9 m from where the player wakes. */
export const nearAxeReach = 3;

/** Seconds a thought stands, of game time, unless a click ends it. */
export const thoughtSeconds = 5;

/** The title card a new farm's glade opens on: the game's name, the
 *  story's one line, the seconds of game time it stands unless the
 *  player moves first, and the step it shows at. */
export const gladeTitle = {
    name: "Homestead",
    line: "Grandfather's old camp",
    seconds: 3,
    step: GuideStep.PullAxe,
} as const;
