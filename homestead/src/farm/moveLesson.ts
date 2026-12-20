import { InputKind, readKeyLabel } from "@spawnite/engine";
import { readInput, type Entity } from "@spawnite/engine/core";
import { characters } from "@spawnite/engine/characters";

const move = characters.inputs.move;

/** One set of movement keys' caps as a keyboard lays them: the up key
 *  over the left, the down and the right. */
export interface MoveCaps {
    up: string;
    left: string;
    down: string;
    right: string;
}

/** Each set of the movement keys' caps, in the declaration's order: W, A,
 *  S and D, then the arrows, by default. */
export const moveCapSets: readonly MoveCaps[] = readMoveCapSets();

function readMoveCapSets(): MoveCaps[] {
    if (move.kind !== InputKind.Vector || !move.keys) return [];
    const { up, left, down, right } = move.keys;
    return up.flatMap((upKey, index) => {
        const [leftKey, downKey, rightKey] = [
            left[index],
            down[index],
            right[index],
        ];
        if (!leftKey || !downKey || !rightKey) return [];
        return [
            {
                up: readKeyLabel(upKey),
                left: readKeyLabel(leftKey),
                down: readKeyLabel(downKey),
                right: readKeyLabel(rightKey),
            },
        ];
    });
}

//  The player's own move, not the ground speed: the farmer settles onto
//  the glade as he spawns, which moves him before any press.
/** Whether `character`'s player steers it, which ends the title card. */
export const isSteered = (character: Entity) => {
    const { x, y } = readInput(character, move);
    return x !== 0 || y !== 0;
};

//  The farmer runs by default, so the coach
//  teaches the move itself.
/** What the movement coach teaches. */
export const moveLesson = {
    /** The action's name, the loudest word on the coach. */
    label: "Move",
    /** How far the shown knob travels, as a share of the way from the
     *  stick's centre to its edge. */
    knobReach: 0.6,
    /** Metres the player walks from where the coach first shows before
     *  it leaves for good: a step or two of the farmer, about a fifth of
     *  a second of his run, so it leaves once the player is moving. */
    walkMetres: 0.8,
    //  ponytail: a step's read sees no distance walked, so the coach
    //  counts it and sends the lesson's end; the world keeps no record of
    //  it. A distance on the character's trait lifts it into the rule.
    /** Whether `character` has done what the coach teaches in one read:
     *  never, since the coach ends it once `walkMetres` are walked. */
    isDone: (_character: Entity) => false,
};
