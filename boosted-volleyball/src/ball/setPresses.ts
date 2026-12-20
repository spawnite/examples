import {
    defineEvent,
    emitEvent,
    EventReplication,
    readGameSeconds,
    type CommandCause,
    type Entity,
    type PredictedStep,
    type World,
} from "@spawnite/engine/core";

//  The set press's one record. The room decides each press once, in the
//  hit's handler, and says what it found here, so a page never infers a
//  press from the set's cooldown.

/** A set press the rules took, on the car that pressed: the room alone
 *  emits it, with the press's command as its cause. A press refused before
 *  it counts, as cooling, with its side's set spent, at the held serve or
 *  on a dead ball, emits nothing. */
export const SetPressedEvent = defineEvent(
    "courtSetPressed",
    {
        /** Whether the press set the ball. False for a whiff, which
         *  charges the set's whiff cooldown, 0 s included. A press another
         *  car's claim beats in the same tick is refused and emits
         *  nothing. */
        isSet: false,
    },
    { replication: EventReplication.Cosmetic },
);

/** A press this page's predicted step guessed for its own car. */
export interface SetPressGuess {
    readonly car: Entity;
    readonly isSet: boolean;
    /** Whether a refused press found the ball in reach, as at the net or
     *  too fast. */
    readonly isReached?: boolean;
    /** The press's command, which the room's event names as its cause on
     *  this page. */
    readonly requestId: number;
    /** The game seconds of the tick the guess ran on. */
    readonly atSeconds: number;
}

/** The guesses a page keeps, newest last: more than a car presses in the
 *  round trip a view could still be waiting on. */
const guessLimit = 8;

const guesses = new WeakMap<World, SetPressGuess[]>();

/** The press of `command`, which found a ball it could set where `isSet`:
 *  the room emits it, and the presser's page notes its guess, once a
 *  request id, so a re-run after a correction notes nothing new. */
export function noteSetPress(
    step: PredictedStep,
    command: {
        readonly entity: Entity;
        readonly requestId: number;
        readonly cause: CommandCause;
    },
    { isSet, isReached = false }: { isSet: boolean; isReached?: boolean },
) {
    if (step.authoritative) {
        emitEvent(
            step,
            SetPressedEvent,
            { isSet },
            { entity: command.entity, cause: command.cause },
        );
        return;
    }
    //  ponytail: a page's predicted step cannot emit, so the presser's page
    //  plays its own guess at once and the view skips the room's event
    //  with the same cause. The engine's predicted effects step
    //  (`playPredictedEffect`, `isAlreadyPlayed`) replaces this note and
    //  that skip once it is built, as the hit's own guess too.
    let list = guesses.get(step.world);
    if (!list) guesses.set(step.world, (list = []));
    if (list.some((guess) => guess.requestId === command.requestId)) return;
    list.push({
        car: command.entity,
        isSet,
        isReached,
        requestId: command.requestId,
        atSeconds: readGameSeconds(step),
    });
    if (list.length > guessLimit) list.shift();
}

/** The presses this page guessed for its own car, newest last. */
export function readSetPressGuesses(world: World): readonly SetPressGuess[] {
    return guesses.get(world) ?? [];
}
