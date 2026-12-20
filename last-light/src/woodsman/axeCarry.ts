import { readToolCarry } from "./toolCarry";
import { readPlaySeconds } from "./playSeconds";
import { stopStroke } from "./strokeLegs";
import {
    ClipSlot,
    createQuery,
    DownedTrait,
    isClipPlaying,
    playClip,
    readEach,
    type AuthoritativeStep,
    type Entity,
    type SystemStep,
    UpperBodyClipTrait,
} from "@spawnite/engine/core";
import { isStrokeClip, readStrokeOf } from "../gathering/resources";

//  The keeper's stroke order and its let-go on a knockout, each read from
//  the stroke's one record, his upper body's play (./strokeLegs.ts), and
//  the predicate the weapons read over the tool carry in toolCarry.ts.

/** Whether a tool is in `character`'s right hand on `step`'s tick: from
 *  its equip to its unequip's let-go, the room's record of the tool he
 *  equipped, the hatchet or the pick. What keeps the right hand from a
 *  weapon, so a weapon waits for the tool's unequip. */
export function isToolInRightHand(_step: SystemStep, character: Entity) {
    return readToolCarry(character).tool !== null;
}

const strokers = createQuery(UpperBodyClipTrait, DownedTrait);
//  Scratch, written in place each step.
const downed: Entity[] = [];

/** Lets go of each downed keeper's stroke, his swing or its recovery, so
 *  he falls with no stroke over the fall. A step, a jump or a crouch lets
 *  only his legs go (./strokeLegs.ts), and a newer play on his upper body,
 *  such as a tool's unequip or a gun's draw, takes the stroke's place. */
export function stopDownedStrokes(step: AuthoritativeStep) {
    downed.length = 0;
    readEach(step.world, strokers, ([upper], character) => {
        if (
            isStrokeClip(upper.name) &&
            isClipPlaying(step, character, upper.plays)
        )
            downed.push(character);
    });
    for (const character of downed) stopStroke(step, character);
    downed.length = 0;
}

/** Plays `character`'s stroke on as its last stroke in `lastClips`, from
 *  where it stands on `step`'s next tick to `end`. It serves a hit that
 *  spent the node after the press chose a plain stroke, such as when
 *  another player's hit landed first. The two keep the same keys to the
 *  pull, so the swap shows nothing, and the swing and its recovery keep
 *  their ticks. */
export function continueAsLastStroke(
    step: AuthoritativeStep,
    character: Entity,
    lastClips: Readonly<Record<string, string>>,
    end: number,
) {
    const upper = character.get(UpperBodyClipTrait);
    if (!upper || !isClipPlaying(step, character, upper.plays)) return;
    const last = lastClips[upper.name];
    if (!last) return;
    //  On his upper body; legs that held the stroke carry onto it.
    playClip(step, character, last, {
        slot: ClipSlot.UpperBody,
        start: readPlaySeconds(step, upper) + upper.speed * step.deltaSeconds,
        end,
        speed: upper.speed,
    });
}

/** The stroke after the one `character` last played, so the strokes in
 *  `strokes` alternate however the swings fell; null for none. */
export function readNextStroke(
    _step: SystemStep,
    character: Entity,
    strokes: readonly string[],
): string | null {
    if (strokes.length === 0) return null;
    const record = character.get(UpperBodyClipTrait);
    //  A stroke stopped still counts, so the next is its other.
    const last = readStrokeOf(record?.name || record?.stoppedName || "");
    const index = strokes.indexOf(last);
    return strokes[(index + 1) % strokes.length];
}
