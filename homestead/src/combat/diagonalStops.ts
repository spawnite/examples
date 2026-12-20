import {
    addTrait,
    cosine,
    createQuery,
    definePlugin,
    defineSystem,
    defineTrait,
    isMovementLocked,
    measureLength,
    Phase,
    readInput,
    sine,
    TransformTrait,
    turnTo,
    type PredictedStep,
} from "@spawnite/engine/core";
import { characters } from "@spawnite/engine/characters";

//  A tap shorter than the turn leaves the body part way round while the
//  sprite shows the tapped way, so a stop finishes the turn to the way the
//  move last held. The engine keeps a keyboard diagonal through a lift a
//  few steps apart, so that way is the diagonal the player walked.
/** The way a character's move last held, on the ground, and whether it
 *  held one on the last step. */
export const DiagonalStopTrait = defineTrait(
    "diagonalStop",
    { x: 0, z: -1, isMoving: false },
    { predicted: true },
);

const movers = createQuery(DiagonalStopTrait, TransformTrait);
const facingPoint = { x: 0, y: 0, z: 0 };

/** Keeps the way each character's move last held while the body is free
 *  to move, and turns the body to it where the move stops. */
function stepDiagonalStops(step: PredictedStep) {
    step.updateEachPredicted(movers, ([stop, transform], character) => {
        //  A key held while a clip roots the body never steered it.
        if (isMovementLocked(step, character)) {
            stop.isMoving = false;
            return;
        }
        const move = readInput(character, characters.inputs.move);
        const isMoving = move.x !== 0 || move.y !== 0;
        const wasMoving = stop.isMoving;
        stop.isMoving = isMoving;
        if (isMoving) {
            //  The step's turn of (x, 0, -y) about y by the camera's
            //  heading, as the movement reads the stick.
            const heading = readInput(character, characters.inputs.heading);
            const length = measureLength(move.x, move.y);
            stop.x =
                (move.x * cosine(heading) - move.y * sine(heading)) / length;
            stop.z =
                (-move.x * sine(heading) - move.y * cosine(heading)) / length;
            return;
        }
        if (!wasMoving) return;
        const at = transform.position;
        facingPoint.x = at.x + stop.x;
        facingPoint.y = at.y;
        facingPoint.z = at.z + stop.z;
        turnTo(step, character, facingPoint, { seconds: 0 });
    });
}

/** Faces a stop the way the move last held, the tapped way after a tap
 *  shorter than the turn, for every character a player moves. */
//  ponytail: a game-side patch over the engine's turn, which stops when
//  the key lifts. Engine support for stop facing would replace this patch.
export const diagonalStops = definePlugin(() => ({
    name: "diagonal-stops",
    requires: [characters],
    onCharacterSpawn: ({ writer, character }) => {
        addTrait(writer, character, DiagonalStopTrait);
    },
    systems: [
        defineSystem({
            name: "face",
            phase: Phase.Input,
            predicted: true,
            run: stepDiagonalStops,
        }),
    ],
}));
