import {
    applyImpulse,
    buttonInput,
    ControlledTrait,
    createQuery,
    defineEvent,
    definePlugin,
    emitEvent,
    GamepadButton,
    readInput,
    TransformTrait,
    type PredictedStep,
    defineSystem,
    Phase,
} from "@spawnite/engine/core";
import { Vector3 } from "three";
import { RollMachine } from "./Roll";
import {
    cooldowns,
    defineCooldown,
    isCoolingDown,
    startCooldown,
} from "@spawnite/engine/cooldowns";

//  Predict the cooldown so the player's page starts it on the press.
//  Only the room pushes the ball in multiplayer. Every page sees the
//  same shot through the room's stream.

/** Metres from the character's feet to the centre of the ball. */
const kickReach = 1.4;
/** Newton-seconds forward and up, enough for a low shot at about
 *  5 m/s on the half-kilogram ball. */
const kickAlong = 2.4;
const kickUp = 0.8;

/** The wait between two kicks, since a button held down reads true each
 *  tick. */
const kickCooldown = defineCooldown("exampleKick");
const kickCooldownSeconds = 0.5;

export const BallKickedEvent = defineEvent("ballKicked", { at: new Vector3() });

export const kicks = definePlugin(() => ({
    name: "kicks",
    description: "Kicks a ball within reach on F or the gamepad's east button.",
    inputs: {
        kick: buttonInput({
            keys: ["KeyF"],
            gamepad: [GamepadButton.East],
            touch: { label: "Kick" },
            description: "Kick the ball",
        }),
    },
    systems: [
        defineSystem({
            name: "kick",
            phase: Phase.Rules,
            predicted: true,
            after: [cooldowns.systems.countDown],
            description:
                "Kicks the ball forward if it is in front and within reach.",
            run: kickBall,
        }),
    ],
}));

const characters = createQuery(TransformTrait, ControlledTrait);
const forward = new Vector3();
const toBall = new Vector3();

function kickBall(step: PredictedStep) {
    const ball = step.world.queryFirst(RollMachine.trait);
    const centre = ball?.get(TransformTrait)?.position;
    if (!ball || !centre) return;
    step.readEachPredicted(
        characters,
        ([{ position, rotation }], character) => {
            if (!readInput(character, kicks.inputs.kick)) return;
            if (isCoolingDown(character, kickCooldown)) return;
            toBall.subVectors(centre, position);
            if (toBall.length() > kickReach) return;
            forward.set(0, 0, -1).applyQuaternion(rotation).setY(0);
            if (forward.dot(toBall) <= 0) return;
            if (step.authoritative) {
                forward.setLength(kickAlong).setY(kickUp);
                applyImpulse(step, ball, forward);
                emitEvent(
                    step,
                    BallKickedEvent,
                    { at: centre },
                    { entity: ball },
                );
            }
            startCooldown(step, character, {
                key: kickCooldown,
                seconds: kickCooldownSeconds,
            });
        },
    );
}
