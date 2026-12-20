import {
    addSpeedModifier,
    buttonInput,
    CharacterTrait,
    createQuery,
    definePlugin,
    defineSpeedModifier,
    defineSystem,
    InputTrait,
    Phase,
    readInput,
    removeSpeedModifier,
    type PredictedEntity,
    type PredictedStep,
} from "@spawnite/engine/core";
import { characters } from "@spawnite/engine/characters";
import { farmerSpeeds, walkKey } from "./farmer";
import { horses, isMounted } from "./horse.plugin";

const walkModifier = defineSpeedModifier("walk");

const walkers = createQuery(InputTrait, CharacterTrait);

const stepping: { step: PredictedStep | null } = { step: null };

/** Slows each character whose player toggled the walk to the farmer's
 *  walk, but in the saddle, where the horse keeps its canter. */
function walkCharacters(step: PredictedStep) {
    stepping.step = step;
    step.readEachPredicted(walkers, walkCharacter);
    stepping.step = null;
}

function walkCharacter(_: unknown, character: PredictedEntity) {
    const step = stepping.step;
    if (!step) return;
    if (readInput(character, walking.inputs.walk) && !isMounted(character))
        addSpeedModifier(step, character, {
            key: walkModifier,
            more: farmerSpeeds.walk / farmerSpeeds.run - 1,
        });
    else removeSpeedModifier(step, character, walkModifier);
}

//  The engine's `sprinting()` speeds a walk up and has no slow, so the
//  farm builds its walk as a game's own slow, as the engine's player page
//  says of an aimed walk.
/** The farmer's walk: one press of `walkKey` walks him, the next runs him
 *  again. A stick walks him by its tilt, with no button. */
export const walking = definePlugin(() => ({
    name: "walking",
    description:
        "The farmer's walk, toggled by one key: on, the character moves at the farmer's walk in place of the run, and off, at the run again.",
    requires: [characters, horses],
    inputs: {
        walk: buttonInput({
            keys: [walkKey],
            toggle: { keys: true },
            description:
                "Walks the player's character from one press to the next, in place of the run.",
        }),
    },
    systems: [
        defineSystem({
            name: "walk",
            phase: Phase.Rules,
            predicted: true,
            //  The ride decides who is in the saddle on this step.
            after: [horses.systems.rideHorses],
            description:
                "Slows each character whose player toggled the walk to the farmer's walk, but in the saddle.",
            run: walkCharacters,
        }),
    ],
}));
