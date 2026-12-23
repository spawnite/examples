import {
    readGameSeconds,
    readSecondsSince,
    type World,
} from "@spawnite/engine/core";
import { WelcomeBackTrait } from "../closedTime";

/** The wall clock's seconds since 1970. */
export const readWallSeconds = () => Date.now() / 1000;

/** The land as it stands:each map's part as the world keeps it, the
 *  part of the map the player stands on read from its entities, and the
 *  game-wide day, hour, guide and tally. */
/** A stamp in the wall clock's seconds, and the game second it was read
 *  at, which play since runs it on from. */
interface Stamp {
    atSeconds: number;
    gameSeconds: number;
}

//  Kept beside the save rather than on the world, since a save reads the
//  world and writes nothing to it, and a save between two steps must see
//  the stamp the one before it issued.
/** How long a stamp holds while no game second passes: the span of a
 *  page's read before it leaves, up to four reads that each wait 5 s for
 *  the store's answer.
 *  ponytail: the engine keeps that span to itself, so a pause shorter
 *  than it can stamp a close up to 20 s early. A save read handed the
 *  moment its save began lifts this. */
const stampHoldSeconds = 20;

/** Each world's latest stamp a save was issued. */
const issuedStamps = new WeakMap<World, Stamp>();

/** `stamp` run on by the game seconds played since it, or none. */
const readStampNow = (world: World, stamp: Stamp | undefined) =>
    stamp
        ? stamp.atSeconds + readSecondsSince(world, stamp.gameSeconds)
        : -Infinity;

/** The wall clock's seconds a save is stamped at, which it keeps as the
 *  world's latest: never before the load it came from, run on by the game
 *  seconds played since, and never before a save the world issued. Where
 *  the wall clock stands behind that save, as after it was set back, the
 *  stamp runs on from it by the play since. So a clock set back and
 *  corrected again pays no closed time twice.
 *  With no game second played since the last stamp, a read keeps it for
 *  `stampHoldSeconds`: a page's read before it leaves holds the step and
 *  reads until two reads agree, and a stamp that ran on with the wall
 *  clock never did. A longer pause, such as the menu held open, stamps
 *  the wall clock again, so a load soon after counts no time it did not
 *  stand closed.
 *  ponytail: game seconds run with the wall clock while the page plays,
 *  and faster under a devtools speed-up, which stamps a save ahead and
 *  counts less closed time at the next load, never more. */
export function readSavedAtSeconds(world: World) {
    const card = world.get(WelcomeBackTrait);
    const wallSeconds = readWallSeconds();
    const issued = issuedStamps.get(world);
    if (
        issued &&
        issued.gameSeconds === readGameSeconds(world) &&
        wallSeconds < issued.atSeconds + stampHoldSeconds
    )
        return issued.atSeconds;
    const loaded =
        card?.creditedAtSeconds == null
            ? undefined
            : {
                  atSeconds: card.creditedAtSeconds,
                  gameSeconds: card.creditedAtGameSeconds,
              };
    const atSeconds = Math.max(
        wallSeconds,
        readStampNow(world, loaded),
        issued && wallSeconds < issued.atSeconds
            ? readStampNow(world, issued)
            : -Infinity,
    );
    issuedStamps.set(world, { atSeconds, gameSeconds: readGameSeconds(world) });
    return atSeconds;
}
