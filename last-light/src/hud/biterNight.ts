import type { Entity, World } from "@spawnite/engine/core";

/** Which night a page marks its flame-biters on. */
export interface BiterNight {
    /** The night, or none before the page first marks them. */
    night?: Entity;
    /** Whether the flame-biter's line has started on this page. */
    isShown: boolean;
}

export const noBiterNight: BiterNight = { isShown: false };

/** The night once the flame-biter's line starts on `siege`, or by day for
 *  none: the first start alone counts, so a line a menu held and that
 *  resumes on a retry moves nothing. */
export function readAfterLine(
    state: BiterNight,
    siege: Entity | null,
): BiterNight {
    if (state.isShown) return state;
    return { night: siege ?? state.night, isShown: true };
}

/** The night once the page marks `siege`'s flame-biters for an untaught
 *  player: it moves with the nights only until the line has started. */
export function readAfterMark(state: BiterNight, siege: Entity): BiterNight {
    if (state.isShown || state.night === siege) return state;
    return { night: siege, isShown: false };
}

/** The player's record's flame-biter mark before and after a change. */
export interface BiterRecordFacts {
    wasTaught: boolean;
    isTaught: boolean;
}

/** No night once the record's mark comes off, as a play check's start over
 *  takes it: the player is untaught again. A mark the room has yet to keep
 *  moves nothing. */
export const readAfterRecord = (
    state: BiterNight,
    { wasTaught, isTaught }: BiterRecordFacts,
): BiterNight => (wasTaught && !isTaught ? noBiterNight : state);

/** What `readMarksBiters` reads: the night shown, whether the player's
 *  record holds the flame-biter's lesson, and the page's night. */
export interface BiterMarkFacts {
    siege: Entity;
    isTaught: boolean;
    state: BiterNight;
}

/** Whether `siege` marks its flame-biters: on every night until their
 *  line starts, and through the night it starts on. A returning player,
 *  whose record holds the lesson, and a later night read them by their
 *  green alone. */
export const readMarksBiters = ({ siege, isTaught, state }: BiterMarkFacts) =>
    state.night === siege || (!isTaught && !state.isShown);

/** Each world's page's night: page memory alone, since the line's mark in
 *  the player's record says the rest. */
const biterNights = new WeakMap<World, BiterNight>();

/** `world`'s page's night. */
export function readBiterNight(world: World): BiterNight {
    return biterNights.get(world) ?? noBiterNight;
}

/** Records that the flame-biter's line started on `siege`, or by day. */
export function noteBiterLine(world: World, siege: Entity | null) {
    biterNights.set(world, readAfterLine(readBiterNight(world), siege));
}

/** Records that the page marks `siege`'s flame-biters while untaught. */
export function noteBiterMarks(world: World, siege: Entity) {
    biterNights.set(world, readAfterMark(readBiterNight(world), siege));
}

/** Records a change of the player's record's flame-biter mark. */
export function noteBiterRecord(world: World, facts: BiterRecordFacts) {
    biterNights.set(world, readAfterRecord(readBiterNight(world), facts));
}
