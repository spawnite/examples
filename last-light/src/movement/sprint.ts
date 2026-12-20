import {
    addTrait,
    CharacterTrait,
    createQuery,
    DamagedEvent,
    definePlugin,
    defineSystem,
    defineTrait,
    InputTrait,
    Phase,
    readHeldPose,
    readInput,
    readEvents,
    readGameSecondsAfter,
    readInputChanges,
    readSecondsUntil,
    setHeldPose,
    setTrait,
    type AuthoritativeStep,
    type Entity,
    type PredictedStep,
} from "@spawnite/engine/core";
import { characters } from "@spawnite/engine/characters";
import {
    endSprint,
    isSprinting,
    sprinting,
    type CanSprintContext,
    type SprintOptions,
} from "@spawnite/engine/sprinting";
import { isHealSprintPress, readHealInUse } from "../deep/heals";
import { arms } from "../weapons/arms.plugin";
import { isThrowerBrand } from "../night/claw";
import { keeperSpeeds } from "./speeds";

//  The keeper's sprint: Shift held runs him at the sprint of `speeds.ts`
//  on the engine's sprinting, 1.67 times his jog, where shipped games
//  sprint at 1.33 to 1.73 times their jog. It lasts as long as
//  Shift is held, with no meter, as Unity's Starter Assets' sprint does,
//  since the valley is built for long walks. An aim or a heal's use stops
//  it while held, and a held Shift sprints again as either ends. A press
//  of the trigger ends it until Shift is pressed again, and a thrower's
//  landing brand stops it briefly. Each value is a feel value for the play
//  check.

/** A thrower's landing brand stops a sprint for `seconds`, and no brand
 *  stops one again for `guardSeconds` after: the design's "Creatures in
 *  the Deep". A common's bite stops none. Each a guess for the play. */
export const brandSprintStop = { seconds: 0.6, guardSeconds: 2 } as const;

/** Game seconds a brand's stop on a character's sprint ends at, and those
 *  before which no brand stops it again; -1 before the first. The room
 *  writes it, and the player's predicted step reads it, so the player's
 *  page takes one correction. */
export const SprintStopTrait = defineTrait("keeperSprintStop", {
    untilAtSeconds: -1,
    guardUntilAtSeconds: -1,
});

/** Whether a brand's stop holds `character`'s sprint this step. */
const isSprintStopped = (
    step: PredictedStep | AuthoritativeStep,
    character: Entity,
) =>
    readSecondsUntil(
        step,
        character.get(SprintStopTrait)?.untilAtSeconds ?? -1,
    ) > 0;

/** What `sprinting()` takes for the keeper. */
export const keeperSprint: SprintOptions = {
    speedMultiplier: keeperSpeeds.sprint / keeperSpeeds.jog,
    canSprint: canKeeperSprint,
};

/** No sprint while the gun is aimed, which slows him to his walk, while
 *  the trigger is held, so a held trigger never sprints a step, or while a
 *  brand's stop holds him. A heal's use holds a Shift held into it off at
 *  the jog, and a fresh press of Shift during it runs and ends the use
 *  (`src/quickUse/quickRules.ts`). */
export function canKeeperSprint({
    step,
    character,
    isAllowedByDefault,
}: CanSprintContext) {
    return (
        isAllowedByDefault &&
        !readInput(character, arms.inputs.aiming) &&
        !readInput(character, arms.inputs.trigger) &&
        !isSprintStopped(step, character) &&
        (!readHealInUse(character) || isHealSprintPress(step, character))
    );
}

/** Starts a stop on each character a thrower's brand landed on this step,
 *  unless the last stop's guard still runs: the room's alone. */
function stopSprintsOnBrands(step: AuthoritativeStep) {
    for (const { entity, record } of readEvents(step, DamagedEvent)) {
        if (!isThrowerBrand(record.weapon)) continue;
        //  A brand that took no health stops nothing and spends no guard.
        if (record.healthTaken <= 0 || !entity?.has(CharacterTrait)) continue;
        const kept = entity.get(SprintStopTrait);
        if (kept && readSecondsUntil(step, kept.guardUntilAtSeconds) > 0)
            continue;
        const stop = {
            untilAtSeconds: readGameSecondsAfter(step, brandSprintStop.seconds),
            guardUntilAtSeconds: readGameSecondsAfter(
                step,
                brandSprintStop.guardSeconds,
            ),
        };
        if (kept) setTrait(step, entity, SprintStopTrait, stop);
        else addTrait(step, entity, SprintStopTrait, stop);
    }
}

const keepers = createQuery(InputTrait, CharacterTrait);

/** Ends each sprint whose player holds the trigger or pressed it within
 *  the tick, before the sprint runs, so the speed leaves on that step and
 *  the sprint waits for Shift to be pressed again. A tap shorter than a
 *  tick reads only in the tick's changes. A brand's stop refuses the
 *  sprint in `canKeeperSprint` instead, so a held Shift runs on once the
 *  stop ends. */
function endSprintsOnTrigger(step: PredictedStep) {
    step.readEachPredicted(keepers, (_, character) => {
        if (!isSprinting(character)) return;
        if (
            readInput(character, arms.inputs.trigger) ||
            wasTriggerPressed(step, character)
        )
            endSprint(step, character);
    });
}

/** The held pose states the keeper's stance picks, which his guns'
 *  poses declare (`weapons/keeperHolds.ts`): the sprint's lean, and the
 *  revolver's crouched low ready. */
const sprintingState = "sprinting";
const crouchedState = "crouched";

/** Stores each keeper's held pose state from his stance: the gun's sprint
 *  while he sprints, its crouched low ready while he crouches where the
 *  pose has one, its low ready otherwise, so every page holds the gun from
 *  the step's record. A raise plays over each, and a pose with neither,
 *  such as empty hands', keeps its own.
 *  ponytail: the game picks each stance's clip until the engine supports
 *  held clips per stance. */
function holdGunsByStance(step: PredictedStep) {
    step.readEachPredicted(keepers, (_, character) => {
        const { pose, state } = readHeldPose(character);
        if (!pose.states.includes(sprintingState)) return;
        const wanted = isSprinting(character)
            ? sprintingState
            : character.get(CharacterTrait)?.isCrouched &&
                pose.states.includes(crouchedState)
              ? crouchedState
              : pose.states[0];
        if (wanted !== undefined && state !== wanted)
            setHeldPose(step, character, { state: wanted });
    });
}

/** Whether the trigger went down within the tick being stepped. */
function wasTriggerPressed(step: PredictedStep, character: Entity) {
    for (const change of readInputChanges(step, character, arms.inputs.trigger))
        if (change.isDown) return true;
    return false;
}

/** Ends sprints on trigger presses and a brand's stop, and picks the gun's
 *  pose by stance. */
export const keeperSprintRules = definePlugin(() => ({
    name: "keeper-sprint-rules",
    description:
        "Ends a sprint on a trigger press or a thrower's landing brand, and picks the gun's pose by stance.",
    requires: [characters, sprinting, arms],
    systems: [
        defineSystem({
            name: "stopSprintOnBrand",
            phase: Phase.Rules,
            before: [sprinting.systems.sprint],
            description:
                "Stops a sprint for 0.6 s when a thrower's brand lands, with 2 s before another brand can stop it.",
            run: stopSprintsOnBrands,
        }),
        defineSystem({
            name: "endSprintOnTrigger",
            phase: Phase.Rules,
            predicted: true,
            before: [sprinting.systems.sprint],
            description:
                "Ends each sprint whose player pressed the trigger, until Shift is pressed again.",
            run: endSprintsOnTrigger,
        }),
        defineSystem({
            name: "holdGunByStance",
            phase: Phase.Rules,
            predicted: true,
            after: [sprinting.systems.sprint],
            description:
                "Stores each keeper's held pose state from his stance: the gun's sprint while he sprints, its crouched low ready while he crouches where it has one, its low ready otherwise.",
            run: holdGunsByStance,
        }),
    ],
}));
