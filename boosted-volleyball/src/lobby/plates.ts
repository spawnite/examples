import { casualQueue } from "../room";
import { plateWords } from "./homeContent";
import { describeRankBadge, RankTier, type RankBadge } from "./rankDisplay";

//  A car's plate on the home as data: the party's information stands on
//  the cars, so each plate carries its player's name, the leader's crown
//  and one line with the public badge and the member's state.

/** What one plate is drawn from. */
export interface PlateFacts {
    name: string;
    isYou: boolean;
    isLeader: boolean;
    /** The player's public badge, `PublicRankTrait`. */
    badge: RankBadge;
    /** Whether the player joined a moment ago. */
    isArriving: boolean;
    /** Whether a search under way left the player out, so they play
     *  from the next one, `readIsWaitingForNextSearch`. */
    isWaitingForNextSearch: boolean;
    /** Whether the player's seat waits for a reconnect. */
    isAway: boolean;
    isPracticing?: boolean;
}

/** One plate as it shows. */
export interface Plate {
    name: string;
    /** Whether the crown shows beside the name. */
    isLeader: boolean;
    /** The tier and the state, "" for neither. */
    line: string;
    /** The tier whose small emblem leads the line, null for a rank that
     *  cannot be read. */
    emblem: RankTier | null;
    /** Whether the plate's edge marks a friend who just joined. */
    isMarked: boolean;
}

/** The plate for `facts`. */
export function readPlate(facts: PlateFacts): Plate {
    const state = facts.isWaitingForNextSearch
        ? plateWords.joinsNext
        : facts.isAway
          ? plateWords.reconnecting
          : facts.isPracticing
            ? plateWords.practicing
            : facts.isArriving
              ? plateWords.joined
              : null;
    return {
        name: facts.isYou ? plateWords.you(facts.name) : facts.name,
        isLeader: facts.isLeader,
        line:
            state === plateWords.practicing
                ? state
                : [describeRankBadge(facts.badge), state]
                      .filter((part) => part !== null)
                      .join(" · "),
        emblem:
            facts.badge.tier === RankTier.Unavailable ? null : facts.badge.tier,
        isMarked: facts.isArriving || facts.isWaitingForNextSearch,
    };
}

/** What says whether a search left a member out. */
export interface NextSearchFacts {
    /** Whether the party's search runs, cancels or found a match. */
    isSearchUnderWay: boolean;
    /** Whether the search's ticket holds the member, `queuedFor`. */
    isQueued: boolean;
    partySize: number;
}

/** Whether a member came after the search's press and searches with the
 *  party from the next one: a party the queues still take. */
export function readIsWaitingForNextSearch(facts: NextSearchFacts): boolean {
    return (
        facts.isSearchUnderWay &&
        !facts.isQueued &&
        facts.partySize <= casualQueue.maxGroupSize
    );
}
