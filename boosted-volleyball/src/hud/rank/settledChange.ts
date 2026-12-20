import type { TraitRecord } from "@spawnite/engine/core";
import type { RankTrait } from "../../lobby/rank";

//  The last match's rank change, kept for the Rank page across the way
//  back to the lobby. The match's room settles the change into the
//  owner's rank, and the lobby's room starts that rank with no change.
//  The hosted site loads the lobby in a new frame, so the change is kept
//  in the tab's session storage, as the music carries its track, and the
//  page shows it while the player's rating still stands where that match
//  left it.

/** The owner's rank fields a kept change reads. */
export type SettledRank = Pick<
    TraitRecord<typeof RankTrait>,
    "isRatingAvailable" | "ordinal" | "matchesPlayed" | "change"
>;

/** A settled change, whose it is, and the rating it left. */
export interface SettledChange {
    playerId: string;
    ordinal: number;
    matchesPlayed: number;
    change: number;
}

const storageKey = "sandshot.settledRankChange";

/** Keeps `rank`'s change for `playerId` once the room has settled one. */
export function keepSettledChange(rank: SettledRank, playerId: string) {
    if (!rank.isRatingAvailable || rank.change === null) return;
    const kept: SettledChange = {
        playerId,
        ordinal: rank.ordinal,
        matchesPlayed: rank.matchesPlayed,
        change: rank.change,
    };
    try {
        globalThis.sessionStorage?.setItem(storageKey, JSON.stringify(kept));
    } catch {
        //  A page that cannot keep it shows the next Rank page no change.
    }
}

/** The change the tab kept, or null for none or an entry of another
 *  shape. */
export function readKeptChange(): SettledChange | null {
    try {
        const kept = JSON.parse(
            globalThis.sessionStorage?.getItem(storageKey) ?? "null",
        ) as Partial<SettledChange> | null;
        return typeof kept?.playerId === "string" &&
            typeof kept.ordinal === "number" &&
            typeof kept.matchesPlayed === "number" &&
            typeof kept.change === "number"
            ? {
                  playerId: kept.playerId,
                  ordinal: kept.ordinal,
                  matchesPlayed: kept.matchesPlayed,
                  change: kept.change,
              }
            : null;
    } catch {
        return null;
    }
}

/** The change the page shows for `playerId`'s `rank`: the room's own, or
 *  the `kept` one while the rating still stands where it left it. A newer
 *  rating, a newer match or another player drops it. */
export function readShownChange(
    rank: SettledRank,
    playerId: string | null,
    kept: SettledChange | null,
): number | null {
    if (!rank.isRatingAvailable) return null;
    if (rank.change !== null) return rank.change;
    return kept !== null &&
        kept.playerId === playerId &&
        kept.ordinal === rank.ordinal &&
        kept.matchesPlayed === rank.matchesPlayed
        ? kept.change
        : null;
}
