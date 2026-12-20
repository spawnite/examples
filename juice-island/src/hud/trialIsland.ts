import {
    useHeldWorld,
    useWorldDirectory,
    WorldDirectoryStatus,
} from "@spawnite/engine";

//  A trial island: a guest's own, which the platform erases unless its
//  owner signs in. The game reads it from the island's `expiresAt` alone,
//  never from the player's kind, as the trial worlds page's "What the game
//  reads" sets it. Only its owner enters one, so the island here is the
//  player's own whenever it is a trial island.

const dayMilliseconds = 24 * 60 * 60 * 1000;

const lastDayFormat = new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
});

/** When the platform may erase the island here, epoch milliseconds at the
 *  start of that UTC day, where it is a trial island; null for an island
 *  kept for good, or before the directory answers. */
export function useIslandExpiresAt(): number | null {
    const held = useHeldWorld();
    const worlds = useWorldDirectory();
    const directory =
        worlds.status === WorldDirectoryStatus.Ready ? worlds.directory : null;
    if (held === null || directory === null) return null;
    return (
        directory.mine.find((each) => each.id === held.id)?.expiresAt ?? null
    );
}

/** The last day a trial island lasts, such as "14 Dec": the UTC day
 *  before `expiresAt`, the start of the day the platform may erase it. */
export function describeLastDay(expiresAt: number): string {
    return lastDayFormat.format(expiresAt - dayMilliseconds);
}
