import { Onboarding } from "../practice/progress";
import { casualQueue } from "../room";
import { modeWords, stripWords } from "./homeContent";
import { formatSearchTime } from "./menuContent";

// Home actions, party status and the reason each mode is closed. Rank
// reads the queue decisions even when a member's Home hides those actions.

/** A button of the home's mode column. */
export enum HomeMode {
    Casual = "casual",
    Ranked = "ranked",
    Practice = "practice",
    Private = "private",
    Learn = "learn",
}

/** Where the player's own Ranked rank stands, for Ranked's line. */
export type HomeRank =
    | { kind: "new" }
    | { kind: "placements"; played: number }
    | { kind: "placed"; label: string }
    | { kind: "unavailable" };

/** What the column is drawn from: the lobby's replicated state as this
 *  page reads it. */
export interface HomeFacts {
    /** Everyone the party holds, a member whose seat waits for a return
     *  included. */
    partySize: number;
    isLeader: boolean;
    leaderName: string;
    /** Whether this page's link to the lobby's room is up. */
    isConnected: boolean;
    /** During a transfer the modes close without a reconnect prompt. */
    isLeaving?: boolean;
    /** Whether a queue service runs, which Ranked needs. */
    hasQueueService: boolean;
    /** Whether the party's search is under way, found included. */
    isSearching: boolean;
    /** Whether the search found its match, which the page now joins,
     *  false where unsaid. */
    isMatchFound?: boolean;
    /** The queue the search is for, Casual where unsaid. */
    searchMode?: HomeMode.Casual | HomeMode.Ranked;
    /** Whether the strip offers this page Cancel: the leader's, while the
     *  search can still be cancelled. */
    canCancelSearch: boolean;
    /** A member whose seat waits for a reconnect, or who is in another
     *  room, or null. */
    awayName: string | null;
    /** Whether that member is in another room, such as a match still
     *  running, rather than reconnecting. */
    isAwayElsewhere?: boolean;
    /** The search ticket's players, "You" among them, where the leader is
     *  not on it, as after a lead passed mid-search; null or unsaid where
     *  the leader searches. */
    searchingNames?: readonly string[] | null;
    /** That member's id, null or unsaid where the page cannot name the
     *  seat, as for a member it holds no entity for. */
    awayId?: string | null;
    /** Whole seconds left of that member's hold, after which the seat
     *  is freed. Unsaid where the page does not know. */
    awayHoldSeconds?: number;
    /** Seconds left of the wait the platform asked for before the party
     *  searches again, 0 for none. */
    searchWaitSeconds: number;
    /** Seconds left on the platform's block of Ranked after an abandon. */
    rankedBlockedSeconds: number;
    rank: HomeRank;
    onboarding: Onboarding;
}

/** One button of the column. */
export interface HomeModeButton {
    mode: HomeMode;
    label: string;
    /** The line under the label, only where it tells the player what
     *  the label cannot, or null. */
    line: string | null;
    /** A second line on why it is closed or what still works, or null. */
    reason: string | null;
    /** The column's main action, highlighted when the pointer rests. */
    isPrimary: boolean;
    /** The queue limit or a block closes the mode. Its line says why. */
    isLocked: boolean;
    /** Whether this player's press does something. */
    isEnabled: boolean;
    /** The mode the party searches for, marked while the others go
     *  quiet. */
    isSearched: boolean;
    /** A tag beside the label, such as Start here, or null. */
    tag: string | null;
}

/** The column: a line at its top and the buttons in order. */
export interface HomeColumn {
    /** A member sees the party's status in place of the queue buttons. */
    memberParty: MemberParty | null;
    /** For a member, who picks; while the link is lost, when modes open. */
    notice: string | null;
    /** While the party searches, what the searching mode's card says,
     *  which closes every queue; null otherwise. */
    searchLine: string | null;
    buttons: HomeModeButton[];
    /** Preferred first focus. A null preference lets the view choose
     *  the first available action. Skipping the prompt favors Quick Play. */
    focus: HomeMode | null;
    /** The member whose held seat closes the queues, for the leader's
     *  Remove beside the wait. Null where none holds them or the page
     *  cannot remove. */
    away?: { id: string; name: string } | null;
}

/** Whose party this is and what the leader is doing. */
interface MemberParty {
    title: string;
    status: string;
}

function readMemberParty(facts: HomeFacts): MemberParty | null {
    if (facts.isLeader || facts.partySize < 2 || !facts.isConnected)
        return null;
    const leader = facts.leaderName || modeWords.unnamedLeader;
    return {
        title: modeWords.memberTitle(facts.leaderName),
        status: facts.isMatchFound
            ? stripWords.found
            : facts.isSearching
              ? facts.searchingNames?.length
                  ? modeWords.searchingByNames(facts.searchingNames)
                  : modeWords.searchingByLeader(leader)
              : modeWords.memberLine(leader),
    };
}

/** Whole seconds left until the room takes a search again, for the room's
 *  `searchAgainAt` deadline and its clock `now`, rounded up so the queues
 *  open the moment the room would take them. */
export function readSearchWaitSeconds(deadline: number, now: number): number {
    return Math.max(0, Math.ceil(deadline - now));
}

/** Ranked's line: the rank the player has earned, or null before the
 *  placements end, which the Rank page counts, and where none is read. */
function readRankedLine(rank: HomeRank): string | null {
    return rank.kind === "placed" ? rank.label : null;
}

/** Whether a lobby of `partySize` is over the queues' cap, which closes
 *  both until someone leaves. */
export function isOverPartyCap(partySize: number): boolean {
    return partySize > casualQueue.maxGroupSize;
}

/** Whether Invite holds back while the party searches: a friend's
 *  arrival ends the search, so the home offers no Invite until it ends. */
export function isInviteHeld(facts: HomeFacts): boolean {
    return facts.isSearching;
}

/** The home's mode column for `facts`. */
export function readHomeColumn(facts: HomeFacts): HomeColumn {
    const isOverCap = isOverPartyCap(facts.partySize);
    const isBlocked = facts.rankedBlockedSeconds > 0;
    //  What closes either queue for the whole lobby, in the order a player
    //  should hear it.
    const isSearchWaiting = facts.searchWaitSeconds > 0;
    const isMatchFound = facts.isSearching && facts.isMatchFound === true;
    const queueReason = !facts.isConnected
        ? null
        : facts.isSearching
          ? isMatchFound
              ? modeWords.matchJoining
              : !facts.isLeader
                ? modeWords.searchingByLeader(facts.leaderName)
                : facts.canCancelSearch
                  ? modeWords.searching
                  : modeWords.searchEnding
          : facts.awayName !== null && facts.isAwayElsewhere
            ? modeWords.memberElsewhere(facts.awayName)
            : facts.awayName !== null
              ? modeWords.memberAway(
                    facts.awayName,
                    facts.awayHoldSeconds
                        ? formatSearchTime(facts.awayHoldSeconds)
                        : undefined,
                )
              : null;
    //  The platform's wait closes the queues alone: the room takes a
    //  private match meanwhile.
    const searchReason =
        queueReason ??
        (facts.isConnected && isSearchWaiting
            ? modeWords.searchAgain(
                  formatSearchTime(Math.ceil(facts.searchWaitSeconds)),
              )
            : null);
    const canLead = facts.isConnected && facts.isLeader;
    //  While the party searches, the searching mode alone says so, so the
    //  column does not repeat one line down every closed card.
    const searchedMode = facts.isSearching
        ? (facts.searchMode ?? HomeMode.Casual)
        : null;
    const readReason = (mode: HomeMode, reason: string | null) =>
        searchedMode === null || searchedMode === mode ? reason : null;
    const isQueueOpen =
        canLead &&
        !isOverCap &&
        !facts.isSearching &&
        facts.awayName === null &&
        !isSearchWaiting;
    //  The cap's sentence points to a Custom match, so it gives way while a
    //  member's wait closes that too, and the wait's line shows instead.
    const capLine =
        isOverCap && facts.awayName === null ? modeWords.partyCap : null;
    const limit = capLine
        ? modeWords.queueLimit(casualQueue.maxGroupSize)
        : null;
    // Quick Play names the absent member. The other two match rows
    // show that the same wait applies without repeating the name.
    const waitingFor = canLead && !facts.isSearching ? facts.awayName : null;
    const waitTag = waitingFor !== null ? modeWords.waiting : null;
    const casual: HomeModeButton = {
        mode: HomeMode.Casual,
        label: modeWords.casual,
        // The Rank page uses the full reason. Home shows the limit on both rows.
        line: capLine,
        reason:
            capLine !== null ? null : readReason(HomeMode.Casual, searchReason),
        isPrimary: false,
        isLocked: isOverCap,
        isEnabled: isQueueOpen,
        isSearched: searchedMode === HomeMode.Casual,
        tag: limit,
    };
    const ranked: HomeModeButton = {
        mode: HomeMode.Ranked,
        label: modeWords.ranked,
        line:
            capLine ??
            (isBlocked
                ? modeWords.rankedBlocked(
                      formatSearchTime(Math.ceil(facts.rankedBlockedSeconds)),
                  )
                : readRankedLine(facts.rank)),
        //  The cap's line stands alone on both locked queues, as on Casual.
        reason:
            capLine !== null
                ? null
                : (readReason(HomeMode.Ranked, searchReason) ??
                  (facts.hasQueueService ? null : modeWords.rankedNeedsQueue)),
        isPrimary: false,
        isLocked: isOverCap || isBlocked || !facts.hasQueueService,
        isEnabled: isQueueOpen && !isBlocked && facts.hasQueueService,
        isSearched: searchedMode === HomeMode.Ranked,
        tag: waitTag ?? limit,
    };
    const practice: HomeModeButton = {
        mode: HomeMode.Practice,
        label: modeWords.practice,
        line: null,
        //  Every connected player opens Practice for themselves: a party
        //  member's pick goes to a court of their own and moves nobody
        //  else. Once the search finds its match, the page leaves for it
        //  and Practice closes.
        reason: !facts.isConnected
            ? null
            : isMatchFound
              ? modeWords.matchJoining
              : facts.isSearching
                ? modeWords.practiceSearching
                : null,
        isPrimary: false,
        isLocked: false,
        isEnabled: facts.isConnected && !isMatchFound,
        isSearched: false,
        tag: null,
    };
    const privateMatch: HomeModeButton = {
        mode: HomeMode.Private,
        label: modeWords.privateMatch,
        line: null,
        //  The room refuses a private match while the party searches or a
        //  member's seat waits.
        reason: readReason(HomeMode.Private, queueReason),
        isPrimary: false,
        isLocked: false,
        isEnabled: canLead && !facts.isSearching && facts.awayName === null,
        isSearched: false,
        tag: waitTag,
    };
    const isDone = facts.onboarding === Onboarding.Done;
    //  The card names what a press opens: the lesson, or the controls
    //  sheet.
    const isSheet = isLearnSheet(facts);
    const learn: HomeModeButton = {
        mode: HomeMode.Learn,
        label: isSheet ? modeWords.learnSheet : modeWords.learn,
        line: null,
        reason: null,
        isPrimary: false,
        isLocked: false,
        //  Open for everyone, a member and a lost link included: the
        //  controls sheet needs no room.
        isEnabled: true,
        isSearched: false,
        tag: !isSheet && !isDone ? modeWords.learnTag : null,
    };
    // Group the match options together. A friend's arrival changes
    // which ones the leader can start, without moving the rows.
    const buttons = [casual, ranked, privateMatch, practice, learn];
    const lead = isOverCap ? HomeMode.Private : HomeMode.Casual;
    const memberParty = readMemberParty(facts);
    const isLeadShown =
        canLead &&
        !facts.isSearching &&
        waitingFor === null &&
        !(isSearchWaiting && lead === HomeMode.Casual);
    // Practice opens a separate court, so a member can play while the
    // leader picks a match and a leader can play while someone is away.
    const primary =
        memberParty || waitingFor !== null
            ? HomeMode.Practice
            : isLeadShown
              ? lead
              : null;
    const away =
        waitingFor !== null && facts.awayId
            ? { id: facts.awayId, name: waitingFor }
            : null;
    return {
        memberParty,
        away,
        focus: learn.tag !== null ? HomeMode.Learn : isLeadShown ? lead : null,
        searchLine: searchedMode === null ? null : searchReason,
        notice: !facts.isConnected
            ? facts.isLeaving
                ? null
                : modeWords.offline
            : facts.isLeader
              ? null
              : modeWords.memberLine(facts.leaderName),
        buttons: buttons.map((button) =>
            button.mode === primary && button.isEnabled
                ? { ...button, isPrimary: true }
                : button,
        ),
    };
}

/** Why `mode`'s card does nothing for this player, or null where it is
 *  open: the card's reason, else a locked card's line, which holds the
 *  cap or the block, else the search's line, else the column's notice
 *  for a member or a lost link. A page that offers the same action away from the column, such
 *  as Rank's Play Ranked, says the same. */
export function readClosedReason(
    column: HomeColumn,
    mode: HomeMode,
): string | null {
    const button = column.buttons.find((each) => each.mode === mode);
    if (button === undefined || button.isEnabled) return null;
    return (
        button.reason ??
        (button.isLocked ? button.line : null) ??
        column.searchLine ??
        column.notice
    );
}

/** Whether Learn to play opens the controls sheet in a live lobby: in a
 *  party, for a member and while the party searches. On a lost link the
 *  card keeps the lesson's words. */
function isLearnSheet(facts: HomeFacts): boolean {
    if (!facts.isConnected) return false;
    return facts.partySize > 1 || !facts.isLeader || facts.isSearching;
}

/** What Learn to play does for this player. */
export enum LearnPress {
    /** The six-step lesson on the court. */
    Lesson = "lesson",
    /** The controls sheet, for this player alone. */
    Sheet = "sheet",
}

/** The lesson owns the court, so it runs only for a connected leader
 *  alone with no search under way, as `startLesson` admits; anyone else
 *  gets the controls sheet. */
export function readLearnPress(facts: HomeFacts): LearnPress {
    return facts.isConnected &&
        facts.isLeader &&
        facts.partySize === 1 &&
        !facts.isSearching
        ? LearnPress.Lesson
        : LearnPress.Sheet;
}

/** Whether the first-run prompt opens over the home: for a solo newcomer
 *  who leads their own lobby, never for a friend an invite brought, and
 *  only until the onboarding is skipped or done. */
export function isFirstRunShown(facts: HomeFacts): boolean {
    return (
        facts.isConnected &&
        facts.isLeader &&
        facts.partySize === 1 &&
        !facts.isSearching &&
        facts.onboarding === Onboarding.None
    );
}
