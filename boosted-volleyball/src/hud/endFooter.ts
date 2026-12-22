import { MatchReturnState, MatchSearchState } from "@spawnite/engine/matches";
import { formatSearchTime, menuWords } from "../lobby/menuContent";
import { PartyReturn } from "../lobby/partyLeader";
import type { LeaveAskProps } from "./private/LeaveAsk";

//  The results' way out as data: the top search status with its one
//  Cancel, the time left over the buttons, the buttons in their order with
//  the first the primary, and the line under them. One function decides
//  it, so every state's words and buttons are a table test.

/** An offered results action and its current availability. */
export interface EndAction<State extends string> {
    state: State;
    isPending: boolean;
    isEnabled: boolean;
    /** The platform's line for the action, null for none. During a live
     *  search only a refusal's line, as the top status says the rest. */
    reason: string | null;
    press: () => void;
}

/** Play again as the engine's hook gives it: a search pending is a start
 *  on its way unless `isCancelling` says a cancel is. */
export interface EndSearchAction extends EndAction<MatchSearchState> {
    isCancelling: boolean;
}

/** A private match's command on its results. */
export type EndPress = Omit<EndAction<string>, "state">;

/** Who a private match's results belong to. */
export enum PrivateEndRole {
    Leader = "leader",
    Member = "member",
    /** The party's leader, who left the contest and still holds Play again,
     *  Back to setup and Back to lobby for the players who stayed. */
    LeaderWhoLeft = "leader-who-left",
}

/** A private match's results: untimed, the leader's Play again, Back to
 *  setup and Back to lobby, and a member's own ways out. */
export interface PrivateEndFacts {
    role: PrivateEndRole;
    leaderName: string;
    rematch: EndPress;
    /** The party back to the private setup, its sides and skill kept. Null
     *  for the lesson's first bot match, which the player never set up and
     *  whose way on is Rematch rather than Play again. */
    backToLobby: EndPress | null;
    /** The leader's ends the private match for the party, a member's
     *  takes the member out of it. */
    leave: EndPress;
    /** A member's way to their own lobby, null for the leader. */
    leaveParty?: EndPress | null;
    /** The one ask before the leader's Leave with a friend in the lobby,
     *  or before a member's Leave party, null where nothing asks. */
    leaveAsk: LeaveAskProps | null;
}

export interface EndFooterFacts {
    /** The match room's mode. Undefined for a practice match with no match room. */
    isInPlace: boolean | undefined;
    /** Time until automatic return, or null for an untimed result. */
    secondsLeft: number | null;
    playAgain: EndSearchAction | null;
    backToLobby: EndAction<MatchReturnState> | null;
    /** Set on a private match's results alone. */
    privateMatch?: PrivateEndFacts | null;
    /** The match's mode as the search names it, such as "Quick Play". */
    modeName?: string;
    /** Seconds this page has seen the search running. */
    searchSeconds?: number;
    /** On the lobby's own court, a member's view: the leader's name, who
     *  takes the party back, "" while it is unknown. Unset otherwise. */
    takenBackBy?: string | null;
    /** In a queue match, what Back to lobby does about the party. */
    partyReturn?: PartyReturn;
    /** Who takes a member along, "" while it is unknown. */
    partyLeaderName?: string;
}

/** A button of the way out. */
export enum EndButton {
    PlayAgain = "play-again",
    BackToLobby = "back-to-lobby",
    Rematch = "rematch",
    Leave = "leave",
    LeaveParty = "leave-party",
}

export interface EndFooterButton {
    key: EndButton;
    label: string;
    isEnabled: boolean;
    /** Null for a slot kept closed, which has nothing to press. */
    press: (() => void) | null;
    /** The player's own way on, closed while the party waits for a member.
     *  The focus waits on it rather than move to a way out. */
    isAwaited?: boolean;
}

/** The search's status at the top of the results, with its one Cancel. */
export interface EndSearchStatus {
    title: string;
    clock: string | null;
    line: string | null;
    /** A match was found: the status slot's strongest look. */
    isFound: boolean;
    /** Null where nothing can be cancelled, as once a match is found. */
    cancel: { isEnabled: boolean; press: () => void } | null;
}

export interface EndFooter {
    search: EndSearchStatus | null;
    /** Beside the buttons: the time left, or the private match's status. */
    countdown: string | null;
    /** The countdown waits on a clock or on another player, so a small
     *  ring stands before it. */
    isWaiting: boolean;
    buttons: EndFooterButton[];
    /** Under the buttons. */
    status: string | null;
}

export const endWords = {
    playAgain: "Play again",
    backToLobby: "Back to lobby",
    /** A queue match's leader, whose press takes the members too. */
    takeParty: "Take party to lobby",
    takingParty: "Taking the party back to the lobby.",
    /** A member's line while the leader's press takes them along. */
    takenAlong: (leader: string) =>
        `${leader || "The leader"} is taking the party back to the lobby.`,
    /** The way on from the lesson's first bot match. */
    rematch: "Rematch",
    /** The leader's way to the custom match's setup, sides kept. */
    backToSetup: "Back to setup",
    /** A member's way to the party's lobby, sitting out the leader's next
     *  match. */
    backToPartyLobby: "Back to party lobby",
    /** A member's way out of the party to the player's own lobby. */
    leaveParty: "Leave party",
    leaving: (seconds: number) => `Back to the lobby in ${seconds} s`,
    /** A member's countdown on the lobby's own court, the leader named. */
    takenBack: (leader: string, seconds: number) =>
        `${leader || "The leader"} takes the party back to the lobby in ${seconds} s`,
    /** The same once the countdown has run out. */
    takenBackNow: (leader: string) =>
        `${leader || "The leader"} takes the party back to the lobby.`,
    /** The game's own words before a return to free practice. */
    freePlay: (seconds: number) => `Free play in ${seconds} s`,
    searching: (mode: string) => `Searching · ${mode}`,
    starting: "Starting search…",
    /** A refused or unconfirmed return, with Back to lobby open again. */
    retry: (reason: string) => `${reason} Try again.`,
    cancelling: "Cancelling…",
    found: "Match found",
    foundLine: (mode: string) => `${mode} · 2v2 · Joining match…`,
    /** The leader's name, or none while the leader's seat binds again. */
    memberStatus: (leader: string) =>
        leader
            ? `Waiting for ${leader} to play again or leave`
            : "Waiting for the leader to play again or leave",
    /** The leader who left the contest, who still holds both. */
    leaderWhoLeftStatus: "You left. Play again is for the players who stayed.",
};

/** The search's status at the top while a search is live: its verb on
 *  the way, then the clock once the queue holds it. */
function readSearchStatus(
    playAgain: EndSearchAction,
    modeName: string,
    searchSeconds: number,
): EndSearchStatus {
    if (playAgain.state === MatchSearchState.Found)
        return {
            title: endWords.found,
            clock: null,
            line: endWords.foundLine(modeName),
            isFound: true,
            cancel: null,
        };
    const isSearching = playAgain.state === MatchSearchState.Searching;
    const cancel = {
        isEnabled: isSearching && !playAgain.isPending && playAgain.isEnabled,
        press: playAgain.press,
    };
    if (isSearching && playAgain.isCancelling)
        return {
            title: endWords.cancelling,
            clock: null,
            line: null,
            isFound: false,
            cancel,
        };
    if (!isSearching || playAgain.isPending)
        return {
            title: endWords.starting,
            clock: null,
            line: null,
            isFound: false,
            cancel,
        };
    return {
        title: endWords.searching(modeName),
        clock: formatSearchTime(searchSeconds),
        line: null,
        isFound: false,
        cancel,
    };
}

/** A private match's way out, untimed. */
function readPrivateFooter(facts: PrivateEndFacts): EndFooter {
    const button = (key: EndButton, label: string, press: EndPress) => ({
        key,
        label,
        isEnabled: press.isEnabled && !press.isPending,
        press: press.press,
    });
    if (facts.role === PrivateEndRole.Member)
        return {
            search: null,
            countdown: endWords.memberStatus(facts.leaderName),
            isWaiting: true,
            buttons: [
                //  The leader's press, in its place and closed: the status
                //  beside it says whose it is.
                {
                    key: EndButton.Rematch,
                    label: endWords.playAgain,
                    isEnabled: false,
                    press: null,
                },
                button(EndButton.Leave, endWords.backToPartyLobby, facts.leave),
                ...(facts.leaveParty
                    ? [
                          button(
                              EndButton.LeaveParty,
                              endWords.leaveParty,
                              facts.leaveParty,
                          ),
                      ]
                    : []),
            ],
            status: facts.leave.reason ?? facts.leaveParty?.reason ?? null,
        };
    return {
        search: null,
        countdown:
            facts.role === PrivateEndRole.Leader
                ? null
                : endWords.leaderWhoLeftStatus,
        isWaiting: false,
        buttons: [
            {
                ...button(
                    EndButton.Rematch,
                    facts.backToLobby ? endWords.playAgain : endWords.rematch,
                    facts.rematch,
                ),
                //  A command on its way closes every button. Only a missing
                //  member closes this one alone.
                isAwaited:
                    !facts.rematch.isEnabled &&
                    !facts.rematch.isPending &&
                    facts.leave.isEnabled,
            },
            ...(facts.backToLobby
                ? [
                      button(
                          EndButton.BackToLobby,
                          endWords.backToSetup,
                          facts.backToLobby,
                      ),
                  ]
                : []),
            //  The leader's Leave ends the match and takes the party to the
            //  lobby, so it says where it lands.
            button(EndButton.Leave, endWords.backToLobby, facts.leave),
        ],
        status:
            facts.rematch.reason ??
            facts.backToLobby?.reason ??
            facts.leave.reason,
    };
}

/** The search status, countdown, buttons and line the player sees at the
 *  results. */
export function readEndFooter({
    isInPlace,
    secondsLeft,
    playAgain,
    backToLobby,
    privateMatch = null,
    modeName = "",
    searchSeconds = 0,
    takenBackBy = null,
    partyReturn = PartyReturn.None,
    partyLeaderName = "",
}: EndFooterFacts): EndFooter {
    if (privateMatch) return readPrivateFooter(privateMatch);
    const isQueueMatch = isInPlace === false;
    const hasLiveSearch =
        playAgain?.isPending === true ||
        playAgain?.state === MatchSearchState.Searching ||
        playAgain?.state === MatchSearchState.Found;
    const isReturning =
        backToLobby?.isPending === true ||
        backToLobby?.state === MatchReturnState.Returning;
    const canRetry =
        backToLobby?.state === MatchReturnState.Refused ||
        backToLobby?.state === MatchReturnState.Unconfirmed;
    const locksIdleActions =
        isQueueMatch &&
        secondsLeft !== null &&
        secondsLeft <= 0 &&
        !hasLiveSearch;
    const showsCountdown =
        secondsLeft !== null &&
        secondsLeft > 0 &&
        !hasLiveSearch &&
        (!isQueueMatch || (!isReturning && !canRetry));
    const isStartingTimedReturn =
        locksIdleActions && backToLobby !== null && !isReturning && !canRetry;
    const partyLine =
        partyReturn === PartyReturn.Taking
            ? endWords.takingParty
            : partyReturn === PartyReturn.TakenAlong
              ? endWords.takenAlong(partyLeaderName)
              : null;
    const buttons: EndFooterButton[] = [];
    if (playAgain)
        buttons.push({
            key: EndButton.PlayAgain,
            label: endWords.playAgain,
            //  A live search's one Cancel is at the top: Play again stays
            //  in its place, closed.
            isEnabled:
                playAgain.isEnabled &&
                !playAgain.isPending &&
                !hasLiveSearch &&
                !locksIdleActions,
            press: playAgain.press,
        });
    //  A queue match's Play again stays in its place, closed, where the
    //  hook withdraws it, so Back to lobby never moves.
    else if (isQueueMatch)
        buttons.push({
            key: EndButton.PlayAgain,
            label: endWords.playAgain,
            isEnabled: false,
            press: null,
        });
    if (backToLobby)
        buttons.push({
            key: EndButton.BackToLobby,
            label:
                partyReturn === PartyReturn.Offered ||
                partyReturn === PartyReturn.Taking
                    ? endWords.takeParty
                    : endWords.backToLobby,
            isEnabled:
                backToLobby.isEnabled &&
                !isReturning &&
                (!locksIdleActions || canRetry),
            press: backToLobby.press,
        });
    return {
        search:
            playAgain && hasLiveSearch
                ? readSearchStatus(playAgain, modeName, searchSeconds)
                : null,
        countdown:
            showsCountdown && secondsLeft !== null
                ? takenBackBy !== null
                    ? endWords.takenBack(takenBackBy, secondsLeft)
                    : isQueueMatch || backToLobby
                      ? endWords.leaving(secondsLeft)
                      : endWords.freePlay(secondsLeft)
                : null,
        isWaiting: showsCountdown && secondsLeft !== null,
        buttons,
        status: isStartingTimedReturn
            ? menuWords.goingHome
            : canRetry && backToLobby?.reason
              ? endWords.retry(backToLobby.reason)
              : (isReturning && partyLine) ||
                backToLobby?.reason ||
                playAgain?.reason ||
                (takenBackBy !== null && !showsCountdown
                    ? endWords.takenBackNow(takenBackBy)
                    : null),
    };
}
