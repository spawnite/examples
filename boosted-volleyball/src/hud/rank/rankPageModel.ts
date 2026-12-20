import type { TraitRecord } from "@spawnite/engine/core";
import { formatSearchTime } from "../../lobby/menuContent";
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
    type RankRung,
} from "../../lobby/rankDisplay";
import { rankedAbandonStatus } from "../../lobby/rankedAbandon";
import { RankMark, type EmblemName } from "./emblemTier";
import {
    formatRankChange,
    rankCardWords,
    RankChangeSign,
} from "../results/rankCard";

//  The Rank destination as data, apart from its look: where the player's
//  own rank stands, the wall of seven tiers with the player's tier open on
//  it, the last match's change, and Play Ranked with the reason it is
//  closed.
//  Words from the lobby's copy deck.

export const rankWords = {
    title: "Rank",
    line: "Ranked · 2v2",
    newTitle: "Earn your rank",
    newExplanation: `Ranked is 2v2 against players at your level. ${placementsRequired} matches to your rank, win or lose.`,
    placementsTitle: "Placement matches",
    placementsPlayed: (played: number) =>
        `${played} of ${placementsRequired} played`,
    /** The count says the same words on every step, from the first
     *  visit's down to one. Unranked is said once, after the first
     *  placement. */
    placementsExplanation: (left: number) =>
        left === placementsRequired - 1
            ? `${rankWords.matchesToRank(left)} Until then other players see you as Unranked.`
            : rankWords.matchesToRank(left),
    matchesToRank: (left: number) =>
        `${left} ${left === 1 ? "match" : "matches"} to your rank.`,
    /** The fifth match's reveal, stamped over the first rank. */
    firstRank: "First rank",
    firstRankLine: `From your ${placementsRequired} placement matches.`,
    /** The home's mode column says the rank cannot show in these words,
     *  which the page's own line already says. */
    unavailable: "Your rank is not available right now.",
    unavailableTitle: "Rank unavailable",
    /** The rating comes with the player's seat, so it can show again at
     *  the next one, which a match brings, though the platform may still
     *  not answer then. */
    unavailableLine:
        "Your rank is safe, and your next match counts as usual. It usually shows again after that match.",
    offlineTitle: "Ranked is offline",
    offlineLine: "Try Quick Play, Practice or a Custom match instead.",
    unreadTitle: "Your rank",
    unread: "Loading",
    championExplanation: "You are at the top of the ladder.",
    championNote: "A loss can move you down.",
    marker: "You",
    lastMatch: "Last match",
    play: "Play Ranked",
    searching: "Searching",
    /** Beside a block's clock, for a reader that cannot see it. */
    blockClock: "Time left on your Ranked cooldown.",
    /** The deck's words for the room's own Ranked abandon block. */
    abandoned: "You left a Ranked match",
};

/** Where the player's own rank stands on the page. */
export enum RankStanding {
    /** The owner's rank has not reached this page yet. */
    Unread = "unread",
    /** The platform gave no rating, or no queue service runs. */
    Unavailable = "unavailable",
    /** No Ranked result yet. */
    New = "new",
    /** One to four Ranked results. */
    Placements = "placements",
    Placed = "placed",
}

/** The owner's rank fields the page reads. */
export type RankFacts = Pick<
    TraitRecord<typeof RankTrait>,
    | "isRatingAvailable"
    | "ordinal"
    | "matchesPlayed"
    | "blockedSecondsLeft"
    | "blockedStatus"
    | "change"
>;

/** Play Ranked as the home's mode column decides it for this player: the
 *  leader, the lobby's size, a member away, a search and the queue
 *  service. The page adds the leaver's block from the owner's rank. */
export interface RankPlay {
    isEnabled: boolean;
    reason: string | null;
    /** Whether the lobby is over the queues' cap, which outlasts a block,
     *  so the cap's reason stays in place of the block's countdown. */
    isOverCap: boolean;
    /** The party's search, any mode, or null while none runs. */
    search: RankSearch | null;
}

/** A search under way, as the page's button answers it. */
export interface RankSearch {
    /** Whether this player leads it, whose own search it stays while it
     *  ends, as after Cancel or a found match, when Cancel goes. */
    isLeader: boolean;
}

export interface RankPageFacts {
    /** Null until the owner's rank reaches the page. */
    rank: RankFacts | null;
    /** Null until the lobby's record reaches the page. */
    hasQueueService: boolean | null;
    play: RankPlay;
}

/** One tier's column of the wall, lowest first. The held one shows the
 *  badge's division, and the others are the ladder's context, with
 *  nothing that measures the way left to the top. */
export interface RankColumn {
    tier: RankTier;
    name: string;
    isHeld: boolean;
}

/** The last settled match's change, as a share of one division. */
export interface RankChange {
    /** "Last match", which names what the change is. */
    label: string;
    /** Such as "+18%", or "No rank change" where it rounds to nothing. */
    text: string;
    sign: RankChangeSign;
    /** Where the bar stood before the match, 0 to 1, as the results'
     *  card reads it; null with no bar. */
    previous: number | null;
}

/** What the page's one button does. */
export enum RankActionKind {
    Play = "play",
    /** The player's own search, shown closed: the search strip above
     *  holds its one Cancel, as on every lobby screen. */
    Searching = "searching",
    /** The leader's search, which the player cannot cancel, shown closed
     *  with the home's reason. */
    PartySearching = "party-searching",
    /** Closed while the rank, its block or the queue's state loads. */
    Loading = "loading",
}

/** The page's one button: Play Ranked closed in place with its reason,
 *  or the search's own state while one runs. */
export interface RankAction extends Pick<RankPlay, "isEnabled" | "reason"> {
    label: string;
    kind: RankActionKind;
    /** The time left on a leaver's block, inside the closed button, such
     *  as "2:41"; null with no block. */
    clock: string | null;
}

/** A leaver's Ranked block: the time left and its cause. */
interface RankBlock {
    clock: string;
    status: string;
}

export interface RankPageView {
    standing: RankStanding;
    badge: RankBadge;
    /** The emblem the page shows: the tier, Unranked's night before the
     *  first rank, the clouded sun where the rank cannot show, the storm
     *  where neither the rank nor the queue is there, or null for a
     *  loading crest while the rank has not reached the page. */
    emblem: EmblemName | null;
    /** "Gold II", "Champion" or "Placement matches"; null with no rank. */
    title: string | null;
    /** Under the title: the placements played, or why the rank cannot
     *  show. */
    line: string | null;
    /** The share of the division climbed, 0 to 1, or null for no bar. */
    progress: number | null;
    /** The bar's words, null for no bar. */
    bar: RankBarWords | null;
    pips: { played: number; total: number } | null;
    /** The fifth match's stamp over the first rank, null otherwise. */
    reveal: string | null;
    explanation: string | null;
    /** A smaller line after the explanation, such as Champion's
     *  demotion, null otherwise. */
    note: string | null;
    /** Lowest first. */
    wall: RankColumn[];
    change: RankChange | null;
    action: RankAction;
}

/** The wall for a placed `badge`, or for no placed rank, from the
 *  ladder's `rungs`, highest first. */
function readRankWall(
    rungs: readonly RankRung[],
    badge: RankBadge | null,
): RankColumn[] {
    const lowestFirst = [...rungs].reverse();
    const held = badge
        ? lowestFirst.findIndex(({ tier }) => tier === badge.tier)
        : -1;
    return lowestFirst.map(({ tier, name }, index) => ({
        tier,
        name,
        isHeld: index === held,
    }));
}

/** `change` ordinal points as the card's signed words. */
function readChangeWords(
    change: number,
): Pick<RankChange, "label" | "text" | "sign"> {
    const { change: text, changeSign: sign } = formatRankChange(change);
    return {
        label: rankWords.lastMatch,
        text: sign === RankChangeSign.None ? rankCardWords.noChange : text,
        sign,
    };
}

/** The reason a block on the Ranked queue gives, counted down. */
function readBlock(rank: RankFacts | null): RankBlock | null {
    if (!rank || rank.blockedSecondsLeft <= 0) return null;
    return {
        clock: formatSearchTime(Math.ceil(rank.blockedSecondsLeft)),
        status:
            rank.blockedStatus === null ||
            rank.blockedStatus === rankedAbandonStatus
                ? rankWords.abandoned
                : rank.blockedStatus,
    };
}

/** The page's one button for `play`: Play Ranked, or the search's own
 *  state while one runs, which is no penalty and shows no lock. */
function readAction({
    play,
    block,
    reason,
    isLoading,
}: {
    play: RankPlay;
    block: RankBlock | null;
    reason: string | null;
    /** The rank or the queue's state has not reached the page. */
    isLoading: boolean;
}): RankAction {
    if (isLoading)
        return {
            label: rankWords.play,
            kind: RankActionKind.Loading,
            isEnabled: false,
            reason: null,
            clock: null,
        };
    if (play.search !== null)
        return {
            label: rankWords.searching,
            kind: play.search.isLeader
                ? RankActionKind.Searching
                : RankActionKind.PartySearching,
            isEnabled: false,
            reason: play.search.isLeader ? null : reason,
            clock: null,
        };
    //  The party cap outlasts a block, so its reason stays in place.
    const shownBlock = play.isOverCap ? null : block;
    return {
        label: rankWords.play,
        kind: RankActionKind.Play,
        isEnabled: play.isEnabled && block === null,
        reason: shownBlock?.status ?? reason,
        clock: shownBlock?.clock ?? null,
    };
}

/** Where `rank` stands. */
function readStanding(rank: RankFacts | null): RankStanding {
    if (rank === null) return RankStanding.Unread;
    if (!rank.isRatingAvailable) return RankStanding.Unavailable;
    if (rank.matchesPlayed === 0) return RankStanding.New;
    return rank.matchesPlayed < placementsRequired
        ? RankStanding.Placements
        : RankStanding.Placed;
}

/** The Rank page for `facts`. */
export function readRankPage({
    rank,
    hasQueueService,
    play,
}: RankPageFacts): RankPageView {
    const standing = readStanding(rank);
    const rating =
        rank && rank.isRatingAvailable
            ? { ordinal: rank.ordinal, matchesPlayed: rank.matchesPlayed }
            : null;
    const badge = readRankBadge(rating);
    const { rungs, progress } = readRankLadder(rating);
    const isPlaced = standing === RankStanding.Placed;
    const block = readBlock(rank);
    // With a rank to show, only the button can explain a closed queue.
    // Otherwise the storm card says it once, with the alternatives.
    const isOfflineCard =
        hasQueueService === false && standing === RankStanding.Unavailable;
    const isSaidOnCard =
        standing === RankStanding.Unavailable &&
        (isOfflineCard || play.reason === rankWords.unavailable);
    const reason = isSaidOnCard
        ? null
        : hasQueueService === false
          ? `${rankWords.offlineTitle}. ${rankWords.offlineLine}`
          : play.reason;
    const action = readAction({
        play,
        block,
        reason,
        isLoading: standing === RankStanding.Unread || hasQueueService === null,
    });
    const wall = readRankWall(rungs, isPlaced ? badge : null);
    const emblem = isPlaced
        ? badge.tier
        : isOfflineCard
          ? RankMark.Offline
          : standing === RankStanding.Unavailable
            ? RankTier.Unavailable
            : standing === RankStanding.Unread
              ? null
              : RankTier.Unranked;
    //  The fifth match reveals the first rank: its change is the climb
    //  from the start, which says nothing a player can read.
    const isFirstRank = rank?.matchesPlayed === placementsRequired;
    //  Champion has no division to measure a change by, and the page holds
    //  no other measure a player reads.
    const change =
        isPlaced &&
        rank?.change != null &&
        !isFirstRank &&
        badge.tier !== RankTier.Champion
            ? {
                  ...readChangeWords(rank.change),
                  previous: rating
                      ? readPreviousFraction(rating, rank.change)
                      : null,
              }
            : null;
    const common = {
        standing,
        badge,
        emblem,
        wall,
        change,
        action,
        reveal: null,
        note: null,
    };
    if (isOfflineCard)
        return {
            ...common,
            title: rankWords.offlineTitle,
            line: rankWords.offlineLine,
            progress: null,
            bar: null,
            pips: null,
            explanation: null,
        };
    switch (standing) {
        case RankStanding.Unread:
            return {
                ...common,
                title: rankWords.unreadTitle,
                line: rankWords.unread,
                progress: null,
                bar: null,
                pips: null,
                explanation: null,
            };
        case RankStanding.Unavailable:
            return {
                ...common,
                title: rankWords.unavailableTitle,
                line: rankWords.unavailableLine,
                progress: null,
                bar: null,
                pips: null,
                explanation: null,
            };
        case RankStanding.New:
            return {
                ...common,
                title: rankWords.newTitle,
                line: rankWords.placementsPlayed(0),
                progress: null,
                bar: null,
                pips: { played: 0, total: placementsRequired },
                explanation: rankWords.newExplanation,
            };
        case RankStanding.Placements: {
            const played = rank?.matchesPlayed ?? 0;
            return {
                ...common,
                title: rankWords.placementsTitle,
                line: rankWords.placementsPlayed(played),
                progress: null,
                bar: null,
                pips: { played, total: placementsRequired },
                explanation: rankWords.placementsExplanation(
                    placementsRequired - played,
                ),
            };
        }
        case RankStanding.Placed:
            return {
                ...common,
                title: describeRank(rating),
                line: null,
                progress: progress?.fraction ?? null,
                bar: progress
                    ? readRankBarWords(progress, describeRank(rating))
                    : null,
                pips: null,
                reveal: isFirstRank ? rankWords.firstRank : null,
                explanation:
                    badge.tier === RankTier.Champion
                        ? rankWords.championExplanation
                        : isFirstRank
                          ? rankWords.firstRankLine
                          : null,
                note:
                    badge.tier === RankTier.Champion
                        ? rankWords.championNote
                        : null,
            };
    }
}
