import {
    addTrait,
    CharacterTrait,
    createQuery,
    definePlugin,
    defineSystem,
    defineTrait,
    DownedTrait,
    isMovementLocked,
    JumpBufferTrait,
    measureLength,
    Phase,
    playClip,
    readInput,
    readTrait,
    VelocityTrait,
    type Entity,
    type PredictedStep,
} from "@spawnite/engine/core";
import { characters, type CanJumpContext } from "@spawnite/engine/characters";
import { countDown } from "./hitFeel";

//  Street Fighter's four-frame pre-jump (from memory): the knees bend on
//  the ground before the body leaves it. Three frames here, since four
//  made a late jump miss the Gate Root's sweep. Link's Awakening's Roc's
//  Feather and CrossCode's hop draw no squat at all (from memory), and
//  the engine's jump leaves on the press.
/** The jump's squat: on the ground before it leaves, and as it lands. */
export const jumpSquat = {
    /** The sheet's clip: its first frame the squat before the jump, its
     *  second the squat it lands in. */
    clip: "squat",
    /** Seconds the knees bend before the body leaves: three steps at the
     *  world's 60 a second. */
    takeoffSeconds: 3 / 60,
    /** Seconds the landing's squat shows. */
    landSeconds: 0.1,
    /** Metres a second above which the body runs through both squats,
     *  as a drawn squat would slide under a run. */
    runSpeed: 1,
};

/** A character's squat: the seconds left before it leaves, whether it
 *  squats now, whether it stood on the ground at the last step, and the
 *  take-offs and landings it made, so a view starts each dust once. */
export const JumpSquatTrait = defineTrait(
    "jumpSquat",
    {
        seconds: 0,
        isSquatting: false,
        isGrounded: true,
        takeoffs: 0,
        landings: 0,
    },
    { predicted: true },
);

/** The press the movement keeps while the knees bend: a press up to a
 *  tenth of a second before a landing, as Celeste keeps, then the squat
 *  after it, and a step to spare. */
export const jumpBufferSeconds = 0.1 + jumpSquat.takeoffSeconds + 1 / 60;

/** Whether `character` may leave the ground: in the air as the engine
 *  allows, and on the ground only once its squat has bent its knees.
 *  The characters' `canJump`. */
export function canJumpAfterSquat({
    character,
    isAllowedByDefault,
}: CanJumpContext) {
    const squat = readTrait(character, JumpSquatTrait);
    if (!squat || !character.get(CharacterTrait)?.isGrounded)
        return isAllowedByDefault;
    return isAllowedByDefault && squat.isSquatting && squat.seconds === 0;
}

const squatters = createQuery(JumpSquatTrait, CharacterTrait, VelocityTrait);

/** Plays the squat's frame from `start` for `seconds`, dropped as the
 *  character steers or leaves the ground. */
function playSquat(
    step: PredictedStep,
    character: Entity,
    start: number,
    seconds: number,
) {
    playClip(step, character, jumpSquat.clip, {
        start,
        end: start + seconds,
        stopOnMove: true,
    });
}

/** Steps each character's squat: it starts on a press of jump on the
 *  ground, or one the movement kept from just before a landing, bends
 *  the knees until the movement launches it, and squats again as it
 *  lands. */
function stepSquats(step: PredictedStep) {
    step.updateEachPredicted(
        squatters,
        ([squat, state, velocity], character) => {
            const wasGrounded = squat.isGrounded;
            squat.isGrounded = state.isGrounded;
            const isFree =
                !character.has(DownedTrait) &&
                !isMovementLocked(step, character);
            const isRunning =
                measureLength(velocity.x, velocity.z) > jumpSquat.runSpeed;
            if (squat.isSquatting) {
                if (!state.isGrounded) {
                    squat.isSquatting = false;
                    squat.takeoffs += 1;
                } else if (!isFree || squat.seconds === 0)
                    //  The movement refused the launch, or a swing took
                    //  the body: the press is spent.
                    squat.isSquatting = false;
                else
                    squat.seconds = countDown(squat.seconds, step.deltaSeconds);
                return;
            }
            if (!state.isGrounded || !isFree) return;
            const isPressed =
                readInput(character, characters.inputs.jump) ||
                (character.get(JumpBufferTrait)?.seconds ?? 0) > 0;
            if (isPressed) {
                squat.isSquatting = true;
                squat.seconds = jumpSquat.takeoffSeconds;
                if (!isRunning)
                    playSquat(step, character, 0, jumpSquat.takeoffSeconds);
                return;
            }
            if (wasGrounded) return;
            squat.landings += 1;
            if (!isRunning)
                playSquat(
                    step,
                    character,
                    jumpSquat.takeoffSeconds,
                    jumpSquat.landSeconds,
                );
        },
    );
}

/** The jump's squat before the body leaves the ground and as it lands,
 *  for every character the player controls. `characters({ canJump:
 *  canJumpAfterSquat, movement: { jumpBufferSeconds } })` holds the press
 *  through it. */
//  ponytail: a game-side delay over the engine's jump, which launches on
//  the press; a take-off time on the controller's jump, with a squat
//  pose, would lift it for every game.
export const jumps = definePlugin(() => ({
    name: "jumps",
    requires: [characters],
    onCharacterSpawn: ({ writer, character }) => {
        addTrait(writer, character, JumpSquatTrait);
    },
    systems: [
        defineSystem({
            name: "squat",
            phase: Phase.Input,
            predicted: true,
            run: stepSquats,
        }),
    ],
}));
