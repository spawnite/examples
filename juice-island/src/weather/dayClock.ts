//  The island's day runs on the wall clock rather than from the hour a
//  room opened on, so every load does not open at the same hour and a room
//  that restarts opens where the island's day stood. Roblox's tycoons run
//  `Lighting.ClockTime` from `os.time()` the same way.

/** Real seconds a whole island day takes: the engine's twenty minutes,
 *  Minecraft's day, so one session sees the day, the sunset and the
 *  night. */
export const islandDaySeconds = 1200;

/** The island's hour at `unixSeconds` on the wall clock, from 0 up to 24:
 *  the days counted from the Unix epoch, so two rooms that open at one
 *  moment open on one hour. */
export function calculateIslandHour(unixSeconds: number) {
    return ((unixSeconds % islandDaySeconds) / islandDaySeconds) * 24;
}
