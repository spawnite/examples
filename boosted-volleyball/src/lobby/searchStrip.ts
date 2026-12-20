import { QueueJoinRefusal } from "@spawnite/engine/core";
import { casualQueue, casualWaitSeconds } from "../room";
import { cardWords, stripWords } from "./homeContent";
import { HomeMode } from "./homeModes";
import {
    describeSearchEnd,
    formatSearchTime,
    rankedOfferSeconds,
} from "./menuContent";
import { isSearching, SearchState, searchPartyChanged } from "./search";

//  The search strip as data, apart from its look: what it says and
//  whether Cancel shows for each state of the party's search, read from the lobby's replicated
//  record alone (`LobbyTrait`'s `search`, `searchSince`, `queuedFor` and
//  `queueName`) and the party's members.

/** What the strip reads. */
export interface StripFacts {
    /** The lobby's `search`: a `SearchState` or the last end's reason. */
    search: string;
    /** The lobby's `queueName`: `casual` or `ranked`. */
    queueName: string;
    /** Whole seconds since the search's ticket was made. */
    elapsedSeconds: number;
    isLeader: boolean;
    leaderName: string;
    /** The party's players, the friend who joined included. */
    partySize: number;
    /** A member the search's ticket does not hold, a friend who joined
     *  after the press, or null. */
    newMemberName: string | null;
    /** The leader pressed Cancel on this page (`useSearchIntent`), so a
     *  cancel under way is theirs and not the room's. */
    isCancelPressed: boolean;
    /** The names of the members the search's ticket holds, `queuedFor`. */
    queuedNames: string[];
    /** Whether the ticket holds this player. */
    isQueued: boolean;
    /** Whether the ticket holds the party's leader, which a lead passed
     *  mid-search to a member left out can make false. */
    isLeaderQueued: boolean;
}

/** The strip as it shows. */
export interface StripView {
    title: string;
    /** The search's time, such as "0:42", beside the title while it runs,
     *  or null. */
    clock: string | null;
    line: string | null;
    /** Whether this player's Cancel ends the search now. Every change of
     *  mode is Cancel, then the other Play. */
    canCancel: boolean;
    /** Whether the search still works, which the spinner shows. */
    isWorking: boolean;
    /** The Play button the focus goes to once Cancel ends the search: the
     *  second of the two presses the line names, or null with no Cancel. */
    nextMode: HomeMode | null;
}

/** The mode's name the strip shows for `queueName`. */
export function readModeName(queueName: string): string {
    return queueName === "ranked" ? "Ranked" : "Quick Play";
}

/** The strip for `facts`, or null with no search under way. */
export function readSearchStrip(facts: StripFacts): StripView | null {
    if (!isSearching(facts.search)) return null;
    const mode = readModeName(facts.queueName);
    const isRanked = facts.queueName === "ranked";
    const friend = facts.newMemberName;
    //  A friend who joined a solo search: the room cancels it so the pair
    //  can search together, or keeps it where the friend cannot join that
    //  search. A third player changes neither, so the strip reads as if
    //  none came.
    const companion =
        friend !== null && facts.partySize <= casualQueue.maxGroupSize
            ? friend
            : null;
    //  A player a search leaves out, as a third player beside a pair the
    //  queues take whole: who searches, and nothing to press but for a
    //  leader the lead passed to, whose Cancel the room still takes.
    const searching = facts.queuedNames.filter((name) => name !== "");
    if (
        !facts.isQueued &&
        facts.partySize > casualQueue.maxGroupSize &&
        facts.search !== SearchState.Cancelling
    ) {
        const isFound = facts.search === SearchState.Found;
        return {
            title:
                searching.length === 0
                    ? isFound
                        ? stripWords.friendsFound
                        : stripWords.friendsSearching(mode)
                    : isFound
                      ? stripWords.othersFound(searching)
                      : stripWords.othersSearching(searching, mode),
            clock: isFound ? null : formatSearchTime(facts.elapsedSeconds),
            line: null,
            canCancel: facts.isLeader && !isFound,
            isWorking: !isFound,
            nextMode: null,
        };
    }
    if (facts.search === SearchState.Found)
        return {
            title:
                companion === null
                    ? stripWords.found
                    : stripWords.foundBeforeCancel(companion),
            clock: null,
            line:
                companion !== null
                    ? null
                    : facts.isCancelPressed
                      ? stripWords.foundOverCancel(mode)
                      : stripWords.foundLine(mode),
            canCancel: false,
            isWorking: false,
            nextMode: null,
        };
    //  The room's own cancel names the friend and the same mode's Play as
    //  the press that searches together. Only the leader's page knows a
    //  Cancel it pressed, which is theirs whoever joined, so a member's
    //  page reads a plain cancel.
    const roomCanceller =
        facts.isCancelPressed || !facts.isLeader ? null : companion;
    if (facts.search === SearchState.Cancelling)
        return {
            title:
                roomCanceller === null
                    ? stripWords.cancelling
                    : stripWords.friendCancels(roomCanceller),
            clock: null,
            line: roomCanceller === null ? null : stripWords.friendCancelsLine,
            canCancel: false,
            isWorking: true,
            nextMode:
                roomCanceller !== null
                    ? isRanked
                        ? HomeMode.Ranked
                        : HomeMode.Casual
                    : null,
        };
    const clock = formatSearchTime(facts.elapsedSeconds);
    if (!facts.isLeader)
        return {
            //  A leader off the ticket is not searching: the ticket's
            //  players are, this one among them.
            title:
                facts.isLeaderQueued || searching.length === 0
                    ? stripWords.memberSearching(facts.leaderName, mode)
                    : stripWords.othersSearching(searching, mode),
            clock,
            line: stripWords.memberLine(facts.leaderName),
            canCancel: false,
            isWorking: true,
            nextMode: null,
        };
    const isSlow = isRanked && facts.elapsedSeconds >= rankedOfferSeconds;
    return {
        title: stripWords.searching(mode),
        clock,
        line:
            companion !== null
                ? stripWords.friendKeepsGoing(companion)
                : isSlow
                  ? stripWords.rankedSlow
                  : isRanked
                    ? null
                    : facts.elapsedSeconds < casualWaitSeconds
                      ? stripWords.casualFill
                      : stripWords.casualFilling,
        canCancel: true,
        isWorking: true,
        //  A search kept beside a friend is one the friend cannot join, so
        //  the pair plays Quick Play next, as does anyone leaving Ranked.
        nextMode: HomeMode.Casual,
    };
}

/** Who reads the end of a search, and how it ended for them. */
export interface SearchEndFacts {
    partySize: number;
    isLeader: boolean;
    /** The leader pressed Cancel on this page. */
    isCancelPressed: boolean;
    /** The searched mode's Play, such as "Quick Play". */
    play: string;
    /** The searched mode. */
    mode: HomeMode;
}

/** Whether a friend's arrival cancelled the search, so the pair's leader
 *  is asked to search together. */
function isCancelledForFriend(search: string, facts: SearchEndFacts) {
    return (
        search === searchPartyChanged &&
        facts.partySize >= 2 &&
        facts.partySize <= casualQueue.maxGroupSize &&
        facts.isLeader &&
        !facts.isCancelPressed
    );
}

/** The sentence for why the last search ended, or null while one runs or
 *  none ran. A search a friend's arrival cancelled asks the pair's leader,
 *  who alone can press it, to search together with `play`. A Ranked
 *  sign-in refusal addresses the solo player or their party. */
export function readSearchEndNotice(
    search: string,
    facts: SearchEndFacts,
): string | null {
    if (search === SearchState.Idle || isSearching(search)) return null;
    if (
        search === QueueJoinRefusal.SignInNeeded &&
        facts.mode === HomeMode.Ranked
    )
        return facts.partySize > 1
            ? stripWords.partyRankedSignIn
            : stripWords.rankedSignIn;
    if (isCancelledForFriend(search, facts))
        return stripWords.cancelledForFriend(facts.play);
    return describeSearchEnd(search, facts.play);
}

/** The Play the end notice asks the pair's leader to press after a
 *  friend's arrival cancelled the search, the searched mode, or null. It
 *  reads the ended search alone, so a page that never drew the room's
 *  cancel, or arrived after it, still knows it. */
export function readSearchEndPlay(
    search: string,
    facts: SearchEndFacts,
): HomeMode | null {
    return isCancelledForFriend(search, facts) ? facts.mode : null;
}

/** What `readTicketNames` reads. */
export interface TicketNamesFacts {
    /** The members this room holds a player for, in the party's order. */
    memberIds: readonly string[];
    /** Each of those members' names, by the same index. */
    names: readonly string[];
    /** The search ticket's players, `queuedFor`. */
    queued: ReadonlySet<string>;
    myId: string;
}

/** The search ticket's players' names, this player first as "You". */
export function readTicketNames(facts: TicketNamesFacts): string[] {
    return [
        ...(facts.queued.has(facts.myId) ? [cardWords.you] : []),
        ...facts.memberIds.flatMap((id, index) =>
            facts.queued.has(id) && id !== facts.myId
                ? [facts.names[index] ?? ""]
                : [],
        ),
    ];
}
