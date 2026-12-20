import {
    addOrSetTrait,
    defineTrait,
    Reach,
    type AuthoritativeStep,
    type World,
} from "@spawnite/engine/core";
import {
    requireNightKnobs,
    startingKnobs,
    type NightKnobOverrides,
    type NightKnobs,
} from "./table";

//  The night's knobs as the room runs them: the table's starts, or the
//  values a bench case wrote before its bell. A room's setting rather than
//  a record, so it is neither replicated nor saved, and a page never reads
//  it. The room reads its siege budget, the Deep's body bound and sleep range,
//  the Pine's cap and whether a home wave has its time limit here. The siege also reads the ward's
//  fixed help, the embers, the flare and the stand after a death outside.

/** The room's population and siege settings, on its world. Absent until
 *  something writes it, when `readNightKnobs` answers the table's starts. */
//  ponytail: a continue lays the starts over an older checkpoint's knobs
//  one level deep, so a field added later inside `beat` restores as
//  undefined. A deep default in the engine's checkpoint restore, or a
//  default read per nested field here, lifts it.
export const NightKnobsTrait = defineTrait(
    "nightKnobs",
    () => ({ ...startingKnobs }),
    { reach: Reach.Authority },
);

/** The population and siege settings the room runs on now. */
export function readNightKnobs(world: World): NightKnobs {
    return world.get(NightKnobsTrait) ?? startingKnobs;
}

/** Writes the room's knobs: the table's starts with `overrides` over them,
 *  each checked inside its range by `requireNightKnobs`, which throws
 *  naming the knob out of range and leaves the knobs as they stood. */
export function setNightKnobs(
    step: AuthoritativeStep,
    overrides: NightKnobOverrides,
) {
    addOrSetTrait(
        step,
        step.world,
        NightKnobsTrait,
        requireNightKnobs(overrides),
    );
}
