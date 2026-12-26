import {
    defineTrait,
    readGameSeconds,
    readSecondsSince,
    readUnixSeconds,
    setTrait,
    type Authority,
    type World,
} from "@spawnite/engine/core";

//  The next load pays for the time the farm stood closed, so the save keeps
//  the moment its player was last here. Play marks that moment and the
//  save's `read` copies it: a `read` of the clock itself would give another
//  record at each read, and the platform takes a load for town only from a
//  record that reads as it was stored.

/** Seconds between two marks while the farm runs. A close counts as closed
 *  what passed since the last one. */
const markSeconds = 1;

/** Seconds between two marks while a menu holds the farm still, which a
 *  close counts as closed too: well under the least closed time a load
 *  pays for. */
export const stillHereSeconds = 20;

/** On the world: the moment the player was last here. */
export const LastHereTrait = defineTrait("lastHere", {
    /** In the Unix clock's seconds, or null before the first step. */
    atSeconds: null as number | null,
    /** The game second it was marked at. */
    atGameSeconds: 0,
});

/** The moment the player was last here, as the land's save keeps it. */
export const readLastHereSeconds = (world: World) =>
    world.get(LastHereTrait)?.atSeconds ?? null;

/** Whether the last mark is old enough for the next: seldom while the farm
 *  runs, since each second of play marks. */
export const isMarkDue = (world: World) =>
    readUnixSeconds(world) - (readLastHereSeconds(world) ?? -Infinity) >=
    markSeconds;

/** Marks the load of a save that kept `savedAtSeconds`: the clock now, or
 *  the save's own moment where the clock was set back behind it. */
export const markLoadHere = (
    writer: Authority,
    world: World,
    savedAtSeconds: number | null,
) =>
    setTrait(writer, world, LastHereTrait, {
        atSeconds: Math.max(
            savedAtSeconds ?? -Infinity,
            readUnixSeconds(world),
        ),
        atGameSeconds: readGameSeconds(world),
    });

/** Marks the player here now. A clock behind the last mark, as
 *  after it was set back, moves the mark on by the play since instead, so
 *  a clock set back and corrected again pays no closed time twice.
 *  ponytail: game seconds run faster than the clock under a devtools
 *  speed-up, which marks ahead and counts less closed time, never more. */
export function markHere(writer: Authority, world: World) {
    const last = world.get(LastHereTrait);
    const played =
        last && last.atSeconds !== null
            ? last.atSeconds + readSecondsSince(world, last.atGameSeconds)
            : -Infinity;
    const atSeconds = Math.max(readUnixSeconds(world), played);
    if (atSeconds - (last?.atSeconds ?? -Infinity) < markSeconds) return;
    setTrait(writer, world, LastHereTrait, {
        atSeconds,
        atGameSeconds: readGameSeconds(world),
    });
}
