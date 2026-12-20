import {
    addOrSetTrait,
    createQuery,
    defineTrait,
    findCharacter,
    Reach,
    readEach,
    readPlayerId,
    readPlayers,
    type AuthoritativeStep,
    type Entity,
} from "@spawnite/engine/core";
import { NightRecordTrait } from "./record";

//  Which nights a character was placed for. A bell marks each listed
//  player's character, so one the room makes again lacks the mark and is
//  owed a return, `src/night/returns.ts`.

/** On a character, the room's alone: the record ids of the standing nights
 *  it was placed for, by their bells or a return. Never saved, since a
 *  restart interrupts the nights. */
export const NightPlacedTrait = defineTrait(
    "nightPlaced",
    { nights: () => [] as string[] },
    { reach: Reach.Authority },
);

const records = createQuery(NightRecordTrait);

/** Whether `character` was placed for the night `id`. */
export const isPlacedForNight = (character: Entity, id: string) =>
    character.get(NightPlacedTrait)?.nights.includes(id) ?? false;

/** Marks `character` as placed for the night `id`, and forgets each night
 *  whose record is gone. */
export function notePlaced(
    step: AuthoritativeStep,
    character: Entity,
    id: string,
) {
    const nights = character.get(NightPlacedTrait)?.nights ?? [];
    if (nights.includes(id)) return;
    const standing = new Set<string>();
    readEach(step.world, records, ([record]) => {
        standing.add(record.id);
    });
    addOrSetTrait(step, character, NightPlacedTrait, {
        nights: [...nights.filter((each) => standing.has(each)), id],
    });
}

/** Marks the character of each of `accounts` in the room as placed for the
 *  night `id`, as its bell fixes its list. */
export function markPlaced(
    step: AuthoritativeStep,
    id: string,
    accounts: readonly string[],
) {
    for (const player of readPlayers(step.world)) {
        if (!accounts.includes(readPlayerId(player))) continue;
        const character = findCharacter(step.world, player);
        if (character) notePlaced(step, character, id);
    }
}
