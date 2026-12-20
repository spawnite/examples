import {
    readGameSeconds,
    readRoomSeconds,
    readUnixSeconds,
    type TickSource,
    type World,
} from "@spawnite/engine/core";

//  The two clocks a night's beats are stamped on, game seconds and the
//  room's Unix seconds, read once for a whole read: at a step's tick for
//  the rules, or where a page draws, to the fraction of a tick, so a wall
//  rising over seconds moves every frame rather than at the room's 20
//  steps a second beside the bodies the engine eases.

/** Game seconds and Unix seconds at one moment. */
export interface ClockSeconds {
    game: number;
    unix: number;
}

/** Both clocks at the tick `source` reads, as a rule reads them, written
 *  into `into`. */
export function readStepClockSeconds(
    source: TickSource,
    into: ClockSeconds,
): ClockSeconds {
    into.game = readGameSeconds(source);
    into.unix = readUnixSeconds(source);
    return into;
}

/** Both clocks where `world`'s page draws now, to the fraction of a tick,
 *  written into `into`: the room's clock, and the Unix stamp of the tick
 *  carried on by the same fraction. */
export function readDrawnClockSeconds(
    world: World,
    into: ClockSeconds,
): ClockSeconds {
    into.game = readRoomSeconds(world);
    //  ponytail: the engine reads Unix seconds at a whole tick only, so the
    //  fraction is carried at one Unix second a game second. A room slowed
    //  under load counts more, and its wall then moves on by a few
    //  milliseconds at each step. An engine read of the drawn Unix clock
    //  would lift it.
    into.unix = readUnixSeconds(world) + into.game - readGameSeconds(world);
    return into;
}
