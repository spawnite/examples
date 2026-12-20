import type { TraitRecord } from "@spawnite/engine/core";
import type { RankTrait } from "../../lobby/rank";
import {
    describeRank,
    placementsRequired,
    readRankBadge,
    readRankBarWords,
    readPreviousFraction,
    readRankLadder,
    RankTier,
    type RankBadge,
    type RankBarWords,
    type RankProgress,
} from "../../lobby/rankDisplay";
import { endTiming } from "../../rules/endTiming";
import { ReportState } from "../../rules/result";

//  The Ranked card under the results' verdict, as data: a settled rise,
//  fall or no change, a placement, the fifth placement's reveal, a report
//  still pending, or one the platform refused. It never invents a change
//  the room did not settle. Words from the lobby's copy deck.

export const rankCardWords = {
    head: "Your rank",
    pending: "Updating your rank…",
    pendingLine: "It shows here and on the Rank page once it settles.",
    failed: "Couldn't confirm your rank change. Your Rank page shows your current rank.",
    placement: "Your rank shows after your fifth match.",
    unranked: "Unranked",
    unchanged: (label: string) => `${label} · No change`,
    divisionUp: "Division up",
    divisionDown: "Division down",
    tierUp: "Tier up",
    tierDown: "Tier down",
    /** The fifth placement: the rank shows for the first time. */
    placed: "First rank",
    championReached: "Champion reached",
    /** The change's unit, named after its share on the card and on the
     *  Rank page alike. */
    divisionUnit: "of a division",
    noChange: "No rank change",
    placementCount: (played: number, total: number, won: boolean | null) =>
        `Placement ${played} of ${total}${won === null ? "" : won ? " · Win" : " · Loss"}`,
    from: (label: string) => `from ${label}`,
    /** Champion has no divisions and no bar. */
    topTier: "Top tier",
};

export enum RankCardKind {
    Pending = "pending",
    Failed = "failed",
    Placement = "placement",
    /** The fifth placement: the rank shows for the first time. */
    Placed = "placed",
    Moved = "moved",
    Unchanged = "unchanged",
}

/** Which way the change reads once rounded to its shown percent. */
export enum RankChangeSign {
    Gain = "gain",
    Loss = "loss",
    /** Zero, or a change too small to show a percent. */
    None = "none",
}

/** The owner's rank fields the card reads. */
export type RankCardRank = Pick<
    TraitRecord<typeof RankTrait>,
    "isRatingAvailable" | "ordinal" | "matchesPlayed" | "change"
>;

export interface RankCardFacts {
    isRanked: boolean;
    /** Where the rated result stands, a `ReportState`. */
    resultState: string;
    /** Null until the owner's rank reaches the page. */
    rank: RankCardRank | null;
    /** Whether the player's side won, null for a spectator or unknown. */
    isWin?: boolean | null;
}

/** One end of the change: the badge and its label. */
export interface RankCardEnd {
    badge: RankBadge;
    label: string;
}

export interface RankCard {
    kind: RankCardKind;
    head: string;
    from: RankCardEnd | null;
    to: RankCardEnd | null;
    line: string;
    detail: string | null;
    /** The share of the new division climbed, null for no bar. */
    progress: number | null;
    /** Where the bar stood before the change: inside one division where
     *  it stood, after a step the new division's edge it came in by, at
     *  its start up or its top down; null when no bar shows. */
    previous: number | null;
    /** The change in the bar's own unit, a share of one division, signed,
     *  such as "+80%", null with no settled change. */
    change: string | null;
    /** Which way `change` reads, null with no settled change. */
    changeSign: RankChangeSign | null;
    /** The bar's words: its fill, the division it fills and the next
     *  step, null for no bar. */
    bar: RankBarWords | null;
    /** The pre-match bar and the signed change, in ordinal points. */
    motion: { start: RankProgress | null; delta: number } | null;
    pips: { played: number; total: number; lastIsWin: boolean | null } | null;
    /** A step down the ladder, drawn without the gold of good news. */
    isDown: boolean;
}

const tierOrder = readRankLadder(null)
    .rungs.map(({ tier }) => tier)
    .reverse();

/** Ordinal points in one division, as `readRankLadder` splits a tier. */
const divisionPoints = 2;

/** A change as the card writes it, with the sign it reads as. */
export interface RankChangeWords {
    change: string;
    changeSign: RankChangeSign;
}

/** `change` ordinal points as a signed share of one division, with the
 *  sign it reads as once rounded. */
export function formatRankChange(change: number): RankChangeWords {
    const percent = Math.round((Math.abs(change) / divisionPoints) * 100);
    if (percent === 0) return { change: "0%", changeSign: RankChangeSign.None };
    return change < 0
        ? { change: `\u2212${percent}%`, changeSign: RankChangeSign.Loss }
        : { change: `+${percent}%`, changeSign: RankChangeSign.Gain };
}

/** Where `badge` stands on the ladder, as one number to compare. */
function readStep(badge: RankBadge): number {
    return tierOrder.indexOf(badge.tier) * 4 + (badge.division ?? 0);
}

function card(
    kind: RankCardKind,
    line: string,
    rest: Partial<RankCard> = {},
): RankCard {
    return {
        kind,
        head: rankCardWords.head,
        from: null,
        to: null,
        line,
        detail: null,
        progress: null,
        previous: null,
        change: null,
        changeSign: null,
        bar: null,
        pips: null,
        motion: null,
        isDown: false,
        ...rest,
    };
}

/** The Ranked card for `facts`, null outside Ranked. */
export function readRankCard({
    isRanked,
    resultState,
    rank,
    isWin = null,
}: RankCardFacts): RankCard | null {
    if (!isRanked) return null;
    if (resultState === ReportState.Failed)
        return card(RankCardKind.Failed, rankCardWords.failed);
    if (resultState !== ReportState.Settled || rank === null)
        return card(RankCardKind.Pending, rankCardWords.pending, {
            detail: rankCardWords.pendingLine,
        });
    if (!rank.isRatingAvailable || rank.change === null)
        return card(RankCardKind.Failed, rankCardWords.failed);
    const after = { ordinal: rank.ordinal, matchesPlayed: rank.matchesPlayed };
    if (after.matchesPlayed < placementsRequired)
        return card(RankCardKind.Placement, rankCardWords.placement, {
            pips: {
                played: after.matchesPlayed,
                total: placementsRequired,
                lastIsWin: isWin,
            },
        });
    //  The room writes the rating after the match on the tick its change
    //  lands, so the rating before it is one match and `change` back.
    const before = {
        ordinal: rank.ordinal - rank.change,
        matchesPlayed: rank.matchesPlayed - 1,
    };
    const toBadge = readRankBadge(after);
    const to = { badge: toBadge, label: describeRank(after) };
    const ladderProgress = readRankLadder(after).progress;
    const progress = ladderProgress?.fraction ?? null;
    const bar = {
        progress,
        //  The top tier has no divisions, so a share of one says nothing.
        ...(toBadge.tier === RankTier.Champion
            ? { change: null, changeSign: null }
            : formatRankChange(rank.change)),
        bar: ladderProgress ? readRankBarWords(ladderProgress, to.label) : null,
    };
    const fromBadge = readRankBadge(before);
    if (fromBadge.tier === RankTier.Unranked)
        return card(RankCardKind.Placed, rankCardWords.placed, {
            from: { badge: fromBadge, label: rankCardWords.unranked },
            to,
            ...bar,
            //  The first rank shows no change: there was no rank before it,
            //  and no slots, since its stamp says the placements are done.
            change: null,
            changeSign: null,
        });
    const motion = {
        start: readRankLadder(before).progress,
        delta: rank.change,
    };
    const from = { badge: fromBadge, label: describeRank(before) };
    const fromStep = readStep(fromBadge);
    const toStep = readStep(toBadge);
    if (fromStep === toStep)
        return card(RankCardKind.Unchanged, rankCardWords.unchanged(to.label), {
            to,
            ...bar,
            motion,
            previous: readPreviousFraction(after, rank.change),
        });
    const isTierChange = fromBadge.tier !== toBadge.tier;
    const line =
        toBadge.tier === RankTier.Champion &&
        fromBadge.tier !== RankTier.Champion
            ? rankCardWords.championReached
            : toStep > fromStep
              ? isTierChange
                  ? rankCardWords.tierUp
                  : rankCardWords.divisionUp
              : isTierChange
                ? rankCardWords.tierDown
                : rankCardWords.divisionDown;
    const isDown = toStep < fromStep;
    return card(RankCardKind.Moved, line, {
        from,
        to,
        ...bar,
        motion,
        previous: readPreviousFraction(after, rank.change),
        isDown,
    });
}

/** Only the plate's first entrance waits on the board. A late report
 *  changes its contents in place and holds the first frame for the same
 *  short beat. The player's row cannot give away a new emblem. */
export function readRankReveal(
    kind: RankCardKind,
    boardMilliseconds: number,
    resultMilliseconds: number,
) {
    const t = endTiming;
    const isStep = kind === RankCardKind.Moved;
    const isCardShown = boardMilliseconds >= t.card - t.board;
    const end = (isStep ? t.divisionEnd : t.ordinaryEnd) - t.fill;
    const elapsed = Math.min(
        end,
        boardMilliseconds - (t.fill - t.board),
        resultMilliseconds - (t.fill - t.card),
    );
    return {
        elapsed,
        isCardShown,
        isBadgeShown:
            kind !== RankCardKind.Pending &&
            (kind !== RankCardKind.Placed || isCardShown) &&
            (!isStep || elapsed >= t.emblem - t.fill),
        isFinished: elapsed >= end,
    };
}

/** One bar and its count move together. A step holds the full old bar
 *  before changing the emblem, then holds the new bar at its entry edge.
 *  The total change belongs to the whole trip across the boundary. */
export function readRankFrame(card: RankCard, ms: number): RankCard {
    const t = endTiming;
    const isStep = card.kind === RankCardKind.Moved;
    const isFirst = card.kind === RankCardKind.Placed;
    const end = (isStep ? t.divisionEnd : t.ordinaryEnd) - t.fill;
    if ((!isFirst && !card.motion) || ms >= end) return card;
    const isOld = isStep && ms < t.emblem - t.fill;
    const to = isOld ? card.from : card.to;
    const bar = isOld ? card.motion?.start : card.bar;
    // Champion has no bar to empty on the way down.
    if (isOld && !bar)
        return {
            ...card,
            kind: RankCardKind.Unchanged,
            from: null,
            to,
            previous: null,
            progress: null,
            bar: null,
            change: null,
            changeSign: null,
        };
    const previous = isOld
        ? card.motion?.start?.fraction
        : isFirst
          ? 0
          : card.previous;
    const target = isOld ? (card.isDown ? 0 : 1) : card.progress;
    if (!to || !bar || previous == null || target === null) return card;
    const begin = isStep && !isOld ? t.remainder - t.fill : 0;
    const stop = isOld ? t.full - t.fill : end;
    const fraction = Math.min(1, Math.max(0, (ms - begin) / (stop - begin)));
    const eased = fraction * fraction * (3 - 2 * fraction);
    const progress = previous + (target - previous) * eased;
    const words = readRankBarWords(
        { next: bar.next, fraction: progress },
        to.label,
    );
    // The first rank fills from zero, without claiming a gain.
    if (!card.motion) return { ...card, progress, bar: words };
    const counted = isOld
        ? (progress - previous) * divisionPoints
        : card.motion.delta - (target - progress) * divisionPoints;
    const change = formatRankChange(counted);
    return {
        ...card,
        kind: isOld ? RankCardKind.Unchanged : card.kind,
        from: isOld ? null : card.from,
        to,
        previous,
        progress,
        bar: words,
        // A count starting at zero is not a verdict of "No rank change".
        change:
            change.changeSign === RankChangeSign.None ? null : change.change,
        changeSign: change.changeSign,
    };
}
