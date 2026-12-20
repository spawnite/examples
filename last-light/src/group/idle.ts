import {
    addTrait,
    defineTrait,
    findCharacter,
    InputTrait,
    isEvery,
    readPlayers,
    readUnixSeconds,
    Reach,
    setTrait,
    type AuthoritativeStep,
    type PlayerEntity,
} from "@spawnite/engine/core";

//  When each seated player last gave input, on the room alone: what tells
//  a leader who is in the world but idle from one who is present (T-1).
//  A key or a stick held counts, as a turn of the camera does, so a player
//  running with one key down for ten minutes is never idle.
//  ponytail: the game reads the character's raw input because the engine
//  gives the room no seconds since a player's input; the engine read of
//  that time would move this countdown into the engine.

/** Seconds since a player's last input after which the player is idle:
 *  10 min, the leader's window for planting (T-1, K-5). */
export const idleSeconds = 10 * 60;

/** Seconds between two looks at every seated player's input. */
const lookSeconds = 0.5;

/** The second `player` last gave input, and the angles it held then, so
 *  a turn of the camera reads as input. Room-only, and kept in no save. */
export const InputStampTrait = defineTrait(
    "inputStamp",
    () => ({ atSeconds: -1, angles: [] as number[] }),
    { reach: Reach.Authority, types: { atSeconds: "float64" } },
);

/** What of a character's input a look reads. */
interface InputRead {
    buttons: number;
    axes: readonly number[];
    vectors: readonly number[];
    angles: readonly number[];
}

/** Whether `input` is active against the `angles` the last look held: a
 *  button or an axis held, or the angles turned. */
export function isInputActive(
    input: InputRead,
    angles: readonly number[],
): boolean {
    if (input.buttons !== 0) return true;
    if (input.axes.some((value) => value !== 0)) return true;
    if (input.vectors.some((value) => value !== 0)) return true;
    return (
        input.angles.length !== angles.length ||
        input.angles.some((value, at) => value !== angles[at])
    );
}

/** Stamps each seated player whose input is active now, and each player
 *  new to the world, as the room does twice a second. */
export function stampInputs(step: AuthoritativeStep) {
    if (!isEvery(step, lookSeconds)) return;
    const nowSeconds = readUnixSeconds(step);
    for (const player of readPlayers(step.world)) {
        const input = findCharacter(step.world, player)?.get(InputTrait);
        const stamp = player.get(InputStampTrait);
        const angles = input ? [...input.angles] : [];
        if (!stamp)
            addTrait(step, player, InputStampTrait, {
                atSeconds: nowSeconds,
                angles,
            });
        else if (input && isInputActive(input, stamp.angles))
            setTrait(step, player, InputStampTrait, {
                atSeconds: nowSeconds,
                angles,
            });
    }
}

/** Whether `player` gave input within `idleSeconds` of `nowSeconds`. A
 *  player the room has not looked at yet counts as active. */
export function isActiveNow(player: PlayerEntity, nowSeconds: number) {
    const stamp = player.get(InputStampTrait);
    return !stamp || nowSeconds - stamp.atSeconds < idleSeconds;
}
