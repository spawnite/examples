import {
    createQuery,
    defineTrait,
    isPlayer,
    isQueueServiceConfigured,
    MatchResultEvent,
    Reach,
    readEvents,
    readPlayerId,
    readQueueEligibility,
    readRating,
    updateEach,
    type AuthoritativeStep,
} from "@spawnite/engine/core";
import { rankedQueue, room } from "../room";
import { RankTier, readRankBadge, type RankBadge } from "./rankDisplay";

/** A player's private ranked rating, the latest result's change and the
 *  time left on the platform's Ranked queue block. */
export const RankTrait = defineTrait(
    "courtRank",
    {
        isRatingAvailable: false,
        ordinal: 0,
        matchesPlayed: 0,
        change: null as number | null,
        blockedSecondsLeft: 0,
        blockedStatus: null as string | null,
    },
    { reach: Reach.Owner },
);

/** Only the badge, never placement progress, rating or eligibility. */
export const PublicRankTrait = defineTrait(
    "courtPublicRank",
    {
        tier: RankTier.Unavailable,
        division: null as RankBadge["division"],
    },
    { reach: Reach.Everyone },
);

const ranked = createQuery(RankTrait, PublicRankTrait);
const changes = new Map<string, number>();

/** Copies the platform's rating and Ranked eligibility onto the player.
 *  A room with no queue service has no real rating to display. */
export function showRanks(step: AuthoritativeStep) {
    const available = isQueueServiceConfigured(step);
    const rating = room.ratings!.ranked;
    changes.clear();
    for (const { record } of readEvents(step, MatchResultEvent))
        for (const { playerId, before, after } of record.ratings)
            changes.set(playerId, after.ordinal - before.ordinal);
    updateEach(step, ranked, ([rank, badge], player) => {
        if (!isPlayer(player)) return;
        const read = available ? readRating(step, player, rating) : null;
        const eligibility = available
            ? readQueueEligibility(step, player, rankedQueue)
            : null;
        const change = changes.get(readPlayerId(player));
        rank.isRatingAvailable = read !== null;
        rank.ordinal = read?.ordinal ?? 0;
        rank.matchesPlayed = read?.matchesPlayed ?? 0;
        rank.blockedSecondsLeft = eligibility?.blockedSecondsLeft ?? 0;
        rank.blockedStatus = eligibility?.status ?? null;
        if (change !== undefined) rank.change = change;
        const displayed = readRankBadge(read);
        badge.tier = displayed.tier;
        badge.division = displayed.division;
    });
}
