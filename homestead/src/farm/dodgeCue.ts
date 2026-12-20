import { measureLength, readTrait, type World } from "@spawnite/engine/core";
import {
    HayknotAct,
    HayknotTrait,
    HayknotVariant,
    hayknotVariants,
} from "../combat/hayknots";
import { DodgeShowingTrait, ShowingAct } from "./dodgeShowing";
import { DummyTrainingTrait } from "./dummyTraining";
import { readGoalWords } from "./goalPlate";
import { findDummy, findPlayersCharacter, GuideStep, readFoot } from "./guide";
import { FarmItem } from "./items";

//  The glade holds the goal plate back, so a first player who stood and
//  traded blows read nothing. The two goals a picture cannot say carry
//  their words on the marker instead, where the player looks: the dodge as
//  Punch-Out's and Hades' foes are read (from memory), a call at the tell,
//  and the road out by its name.

/** The dodge lesson's lines over the dummy, one at a time. */
export const dodgeCues = {
    /** The player stands past its reach, where it never swings. */
    approach: "Go close. It will swing",
    /** In its reach before the swing. */
    wait: "Wait for its swing",
    stepAway: "Step away!",
    /** Its swing hit the player, so the dodge waits for the next. */
    struck: "It hit you. Step away sooner",
    /** Its swing missed, which lands the lesson. */
    dodged: "Well dodged!",
} as const;

/** Whether the dodge has landed and the dummy rests, before the guide's
 *  next step starts: the guide leads to the road from here. */
export const isDodgeResting = (world: World, step: GuideStep) =>
    step === GuideStep.DodgeDummy &&
    !!world.get(DummyTrainingTrait)?.isDodgeLanded;

/** The dummy's line for what it does now. */
function readDodgeCue(world: World) {
    const dummy = findDummy(world);
    const knot = dummy && readTrait(dummy, HayknotTrait);
    const at = readFoot(dummy);
    const feet = readFoot(findPlayersCharacter(world));
    if (!knot || !at || !feet) return null;
    //  The dog shows the dodge, and speaks for itself.
    const isDogs =
        knot.act === HayknotAct.Idle
            ? world.get(DodgeShowingTrait)?.act !== ShowingAct.None
            : knot.isLureSwing;
    if (knot.hasLure || isDogs) return null;
    if (knot.act === HayknotAct.Tell) return dodgeCues.stepAway;
    if (knot.act !== HayknotAct.Idle && knot.isStruck) return dodgeCues.struck;
    if (knot.act === HayknotAct.Lash) return dodgeCues.stepAway;
    if (knot.act === HayknotAct.Recover) return dodgeCues.dodged;
    const { reach } = hayknotVariants[HayknotVariant.Dummy];
    return measureLength(feet[0] - at[0], feet[2] - at[2]) > reach
        ? dodgeCues.approach
        : dodgeCues.wait;
}

/** The words on the guide's marker at `step`, or null where its picture
 *  stands alone. */
export function readMarkerWords(world: World, step: GuideStep) {
    if (step === GuideStep.TravelFarm || isDodgeResting(world, step))
        return readGoalWords(GuideStep.TravelFarm, FarmItem.Wheat).title;
    return step === GuideStep.DodgeDummy ? readDodgeCue(world) : null;
}
