import {
    defineEvent,
    emitEvent,
    findCharacterPlayer,
    type AuthoritativeStep,
    type Entity,
} from "@spawnite/engine/core";

//  Why a press on a chest, a cargo bag or a stash chest opened nothing. An
//  Interact press answers no refusal of its own, so the room tells the
//  presser alone with this event, as the Pine's bell post does.

/** Why a press opened no storage. */
export enum OpenRefusal {
    /** A chest whose lantern the presser keeps no part of. */
    NotKeeper = "not-keeper",
    /** A cargo bag the opener rule keeps from the presser here. */
    NotOpener = "not-opener",
    /** A cargo bag only its owner may open, as a valley respawn drops. */
    OwnerOnly = "owner-only",
    /** A cargo bag whose ten minutes ended. */
    Gone = "gone",
    /** Past the storage's reach, or any other check of the engine's. */
    OutOfRange = "out-of-range",
}

/** Why a press opened no storage. */
interface OpenRefusedRecord {
    reason: OpenRefusal;
}

/** A press on `entity` that opened no storage, emitted to the presser
 *  alone. */
export const OpenRefusedEvent = defineEvent<OpenRefusedRecord>(
    "storageOpenRefused",
    { reason: OpenRefusal.OutOfRange },
);

/** What `tellOpenRefused` takes: the character that pressed, and why its
 *  press opened nothing. */
export interface TellOpenRefusedOptions {
    by: Entity;
    reason: OpenRefusal;
}

/** Tells the player behind `by` why the press on `entity` opened
 *  nothing. */
export function tellOpenRefused(
    step: AuthoritativeStep,
    entity: Entity,
    { by, reason }: TellOpenRefusedOptions,
) {
    const player = findCharacterPlayer(step.world, by);
    if (player)
        emitEvent(step, OpenRefusedEvent, { reason }, { entity, to: player });
}
