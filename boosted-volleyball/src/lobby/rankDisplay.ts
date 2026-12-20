import type { RatingRecord } from "@spawnite/engine/core";

/** The seven displayed tiers and the two states that have no tier yet. */
export enum RankTier {
    Unavailable = "unavailable",
    Unranked = "unranked",
    Bronze = "bronze",
    Silver = "silver",
    Gold = "gold",
    Platinum = "platinum",
    Diamond = "diamond",
    Ace = "ace",
    Champion = "champion",
}

/** The platform rating fields used for the displayed rank, never the raw mean. */
export type RankDisplayRating = Pick<RatingRecord, "ordinal" | "matchesPlayed">;

/** The badge the room may show to other players. */
export interface RankBadge {
    tier: RankTier;
    division: 1 | 2 | 3 | null;
}

export const placementsRequired = 5;

/** Rank thresholds in ordinal points, not a separate matchmaking rating. */
const ladder = [
    { tier: RankTier.Bronze, name: "Bronze", startsAt: 0 },
    { tier: RankTier.Silver, name: "Silver", startsAt: 6 },
    { tier: RankTier.Gold, name: "Gold", startsAt: 12 },
    { tier: RankTier.Platinum, name: "Platinum", startsAt: 18 },
    { tier: RankTier.Diamond, name: "Diamond", startsAt: 24 },
    { tier: RankTier.Ace, name: "Ace", startsAt: 30 },
    { tier: RankTier.Champion, name: "Champion", startsAt: 36 },
] as const;

/** The divisions' numerals, division 1 first. */
export const divisionNames = ["I", "II", "III"] as const;

/** Reads the badge from one current rating; null means no rating is available. */
export function readRankBadge(rating: RankDisplayRating | null): RankBadge {
    if (rating === null) return { tier: RankTier.Unavailable, division: null };
    if (rating.matchesPlayed < placementsRequired)
        return { tier: RankTier.Unranked, division: null };
    const ordinal = Math.max(0, rating.ordinal);
    let band: (typeof ladder)[number] = ladder[0];
    for (const candidate of ladder) {
        if (ordinal < candidate.startsAt) break;
        band = candidate;
    }
    const points = ordinal - band.startsAt;
    const division =
        band.tier === RankTier.Champion
            ? null
            : points >= 4
              ? 3
              : points >= 2
                ? 2
                : 1;
    return { tier: band.tier, division };
}

/** A player's own rank label, including placement progress while unranked. */
export function describeRank(rating: RankDisplayRating | null): string {
    const badge = readRankBadge(rating);
    if (rating === null) return "Rating unavailable";
    if (badge.tier === RankTier.Unranked)
        return `Placements ${rating.matchesPlayed}/${placementsRequired}`;
    return describeRankBadge(badge) ?? "Rating unavailable";
}

/** A badge as others read it, such as "Gold II" or "Champion": "Unranked"
 *  before the fifth placement, null where the rank cannot be read. */
export function describeRankBadge(badge: RankBadge): string | null {
    if (badge.tier === RankTier.Unavailable) return null;
    if (badge.tier === RankTier.Unranked) return "Unranked";
    const band = ladder.find(({ tier }) => tier === badge.tier);
    if (!band) return null;
    return badge.division === null
        ? band.name
        : `${band.name} ${divisionNames[badge.division - 1]}`;
}

/** One tier of the ladder, its divisions highest first, none for Champion. */
export interface RankRung {
    tier: RankTier;
    name: string;
    /** The ordinal where the tier starts. */
    startsAt: number;
    divisions: {
        division: NonNullable<RankBadge["division"]>;
        label: string;
    }[];
}

/** How far a rating stands through its division: the next step's label
 *  and the share of the division already climbed, 0 to 1. */
export interface RankProgress {
    next: string;
    fraction: number;
}

/** The words a rank bar carries: its own fill beside the bar's start,
 *  such as "20%" with "of Gold III", and the next step at its end. */
export interface RankBarWords {
    fill: string;
    of: string;
    next: string;
}

/** The bar's words for `progress` through the division named `label`.
 *  The fill is floored past float noise, so a bar a fifth full reads 20%,
 *  never 19%, and a bar short of full never reads 100%. */
export function readRankBarWords(
    progress: RankProgress,
    label: string,
): RankBarWords {
    return {
        fill: `${Math.floor(progress.fraction * 100 + 1e-9)}%`,
        of: `of ${label}`,
        next: progress.next,
    };
}

export interface RankLadder {
    /** Highest first. */
    rungs: RankRung[];
    progress: RankProgress | null;
}

/** The ladder for the rank page and the results, from the badge's own
 *  mapping, and how far `rating` stands through its division toward the
 *  next step: null before the fifth placement, at Champion, or with no
 *  rating. */
export function readRankLadder(rating: RankDisplayRating | null): RankLadder {
    //  The ordinal points of one division, as `readRankBadge` splits a
    //  tier's six.
    const divisionPoints = 2;
    const divisions = [3, 2, 1] as const;
    const rungs = [...ladder].reverse().map(({ tier, name, startsAt }) => ({
        tier,
        name,
        startsAt,
        divisions:
            tier === RankTier.Champion
                ? []
                : divisions.map((division) => ({
                      division,
                      label: `${name} ${divisionNames[division - 1]}`,
                  })),
    }));
    const badge = readRankBadge(rating);
    const at = ladder.findIndex(({ tier }) => tier === badge.tier);
    const band = ladder[at];
    if (!rating || !band || badge.division === null)
        return { rungs, progress: null };
    const start = band.startsAt + (badge.division - 1) * divisionPoints;
    const fraction = (Math.max(0, rating.ordinal) - start) / divisionPoints;
    const above = ladder[at + 1];
    const next =
        badge.division !== 3
            ? `${band.name} ${divisionNames[badge.division]}`
            : above?.tier === RankTier.Champion
              ? above.name
              : `${above?.name ?? band.name} ${divisionNames[0]}`;
    return { rungs, progress: { next, fraction } };
}

/** Where the bar stood before the last match, in the frame of the division
 *  `after` stands in, read through the ladder so its floor at zero holds
 *  on both sides of the match. Inside one division it is the fill before;
 *  after a step it is the edge the player came in by, the start going up
 *  and the top going down. Null with no bar now, at Champion, or with no
 *  rank before, as after the fifth placement. `change` is the match's
 *  ordinal points. */
export function readPreviousFraction(
    after: RankDisplayRating,
    change: number,
): number | null {
    if (readRankLadder(after).progress === null) return null;
    const before = {
        ordinal: after.ordinal - change,
        matchesPlayed: after.matchesPlayed - 1,
    };
    const was = readRankBadge(before);
    const now = readRankBadge(after);
    if (was.tier === RankTier.Unranked) return null;
    if (was.tier === now.tier && was.division === now.division)
        return readRankLadder(before).progress?.fraction ?? null;
    return change > 0 ? 0 : 1;
}
