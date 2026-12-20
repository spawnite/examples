//  The home's words as data, the lobby wireframes' copy deck word for word:
//  the rail, the mode column, the cars' plates, the first-run prompt, the
//  controls sheet, the connection line and the search strip. The layout in
//  `hud/home/` draws them, so a change of words touches no layout.

import {
    ConnectionNotice,
    LeaveToHomeResult,
    type ConnectionText,
} from "@spawnite/engine";
import { casualWaitSeconds } from "../room";
import { formatSearchTime, menuWords } from "./menuContent";

/** The rail's words. */
export const railWords = {
    title: "Boosted Volleyball",
    home: "Home",
    garage: "Garage",
    shop: "Shop",
    rank: "Rank",
    settings: "Settings",
    /** Not in the deck: the rail's button that fills the screen, and
     *  its name while the screen is filled. */
    fullscreen: "Fullscreen",
    exitFullscreen: "Exit fullscreen",
};

const names = new Intl.ListFormat("en", { type: "conjunction" });

/** "is" for one other player, "are" for several or for "You". */
function readVerb(subjects: readonly string[]): string {
    return subjects.length === 1 && subjects[0] !== "You" ? "is" : "are";
}

/** The mode column's words. */
export const modeWords = {
    casual: "Quick Play",
    ranked: "Play Ranked",
    /** Not in the deck: the platform asked the party to wait before
     *  searching again. */
    searchAgain: (clock: string) => `Search again in ${clock}`,
    rankedBlocked: (clock: string) =>
        `Opens in ${clock} · You left a Ranked match`,
    practice: "Practice",
    practiceSearching: "Open while you search",
    privateMatch: "Custom match",
    learn: "Learn to play",
    learnTag: "Start here",
    /** Not in the deck: where a press opens the controls sheet and not
     *  the lesson, the card says so. */
    learnSheet: "View controls",
    /** Rank points to the mode the whole party can play. */
    partyCap: "Play a Custom match.",
    queueLimit: (count: number) => `Party of ${count} max`,
    waiting: "Waiting",
    memberTitle: (leader: string) =>
        leader ? `${leader}’s party` : "Your party",
    unnamedLeader: "Your leader",
    memberLine: (leader: string) => `${leader} picks the match`,
    searching: "Searching",
    /** Not in the deck: the search can no longer be cancelled, while it
     *  ends or a match is found. */
    searchEnding: "Modes open once the search ends",
    /** Not in the deck: the search found its match, which the page now
     *  joins. */
    matchJoining: "Joining the match",
    /** Not in the deck: a member's view of the leader's search, which
     *  only the leader cancels. */
    searchingByLeader: (leader: string) => `${leader} is searching`,
    /** The same where the leader is not on the search's ticket: its
     *  players, "You" among them. */
    searchingByNames: (searching: readonly string[]) =>
        `${names.format(searching)} ${readVerb(searching)} searching`,
    offline: "Online modes open when you reconnect",
    /** Not in the deck: who `memberAway` waits for where the page holds
     *  no seat to name. */
    someMember: "a party member",
    /** A member in another room, such as a match still running, holds
     *  either queue until they are back. */
    memberElsewhere: (name: string) => `Waiting for ${name} to come back`,
    /** Not in the deck: a member whose seat waits for a reconnect holds
     *  either queue, the game's sentence before the deck, with the most
     *  the wait can last where the page knows it. */
    memberAway: (name: string, clock?: string) =>
        clock
            ? `Waiting up to ${clock} for ${name} to reconnect`
            : `Waiting for ${name} to reconnect`,
    /** Not in the deck: a room with no queue service, as under `spawnite
     *  dev`, rates nothing. */
    rankedNeedsQueue: "Ranked needs the online queue",
    controllerConnected: "Controller connected",
    joinedParty: (leader: string) => `You joined ${leader}'s party`,
};

/** The cars' plates' words. */
export const plateWords = {
    you: (name: string) => `${name} (you)`,
    joined: "Joined",
    practicing: "Practicing",
    joinsNext: "Joins the next search",
    /** Not in the deck: a member whose seat waits for a reconnect. */
    reconnecting: "Reconnecting",
    /** A member in another room, such as a match still running. */
    away: "Away",
    /** An away member whose name this page never saw. */
    partyMember: "Party member",
    invite: "Invite a friend",
    /** Each free spot after the next one. */
    inviteMore: "Invite",
};

/** A party member's card, which a press on the member's plate opens. */
export const cardWords = {
    /** The state line of a member on the stage with nothing else to say. */
    inLobby: "In lobby",
    you: "You",
    leader: "Leader",
    /** Opens the app's own card on the member: add friend, report and
     *  block. */
    viewProfile: "View profile",
    makeLeader: "Make leader",
    /** Where the app did not count a press on a row, as a gamepad's. */
    byPress: "Choose this with a click or a tap.",
    leaderFailed: "Couldn't pass the lead. Try again.",
    profileFailed: "Couldn't open the profile. Try again.",
    remove: "Remove from party",
    mute: "Mute",
    /** A muted player's row: only Settings unmutes. */
    muted: "Muted",
    mutedLine: "Unmute in Settings",
    close: "Close",
    /** The mark on a member's tag while they speak. */
    speaking: "Speaking",
    /** The plate's spoken name, which says it opens the card. */
    open: (name: string) => `${name}, party member`,
};

/** One voice of the first-run prompt. */
export interface FirstRunCopy {
    headline: string;
    line: string;
    start: string;
    skip: string;
}

/** The first-run prompt's three options, in the deck's order. */
export const firstRunOptions: readonly FirstRunCopy[] = [
    {
        headline: "Learn the moves first",
        line: "Six short steps on the real court teach you to serve, set, flip and fly.",
        start: "Start the lesson",
        skip: "Skip for now",
    },
    {
        headline: "Welcome to the beach",
        line: "Never played a car game? No problem. We will show you each move, one at a time.",
        start: "Show me how",
        skip: "I'll jump in",
    },
    {
        headline: "It's volleyball. With cars.",
        line: "Try each move in a short lesson.",
        start: "Learn to play",
        skip: "Skip",
    },
];

/** The option the prompt shows: the wireframes' question 2 recommends the
 *  third, which says what the game is before it offers the lesson. The
 *  first is the safe fallback, one index away. */
export const firstRunCopy: FirstRunCopy = firstRunOptions[2];

/** The controls sheet's words. */
export const sheetWords = {
    title: "How to play",
    line: "Choose Learn to play in Practice for a guided lesson.",
    move: "Move",
    keyboard: "Keyboard and mouse",
    controller: "Controller",
    inUse: (device: string) => `${device} (in use)`,
    done: "Got it",
    /** Not in the deck: the one reset every practice activity shares. */
    reset: "Reset the shot or the step",
    practice: "Try them in Practice.",
};

/** The engine's sentences for a failed rejoin, without its "Play again":
 *  the home's Retry beside the line tries the room again. */
export const connectionText: ConnectionText = {
    [ConnectionNotice.Failed]: "Couldn't reconnect.",
    [ConnectionNotice.RejoinFailedSaved]:
        "Couldn't rejoin the game. Your progress was saved.",
    [ConnectionNotice.RejoinFailedNotSaved]:
        "Couldn't rejoin the game. Your latest progress may not have been saved.",
};

/** The connection line's words. */
export const connectionWords = {
    lost: "Lost connection to your lobby",
    /** Under the lost link, beside Retry. */
    trying: "Online modes open when you reconnect",
    retry: "Retry",
    connecting: "Connecting to your lobby…",
};

/** The search strip's words. */
export const stripWords = {
    rankedSignIn: "Sign in to play Ranked.",
    partyRankedSignIn: "Everyone in your party must sign in to play Ranked.",
    /** The search's clock stands beside it on its own. */
    searching: (mode: string) => `Searching for ${mode}`,
    /** Under a Quick Play search's clock until the queue may start with bots,
     *  `casualWaitSeconds` in. It may, so the line says "can". */
    casualFill: `Bots can fill empty seats at ${formatSearchTime(casualWaitSeconds)}`,
    /** The same line once the search passes that second. */
    casualFilling: "Bots can now fill empty seats",
    /** The menu's and the hint bar's word for the same action. */
    cancel: menuWords.cancelSearch,
    cancelling: "Cancelling…",
    /** The deck's line with its way to Quick Play added, as a choice:
     *  every change of mode is Cancel, then the other Play. */
    rankedSlow: "Ranked is slow now. Cancel to try Quick Play.",
    friendCancels: (name: string) => `${name} joined. Cancelling search…`,
    friendCancelsLine: "So you can play together",
    /** The deck's line names Quick Play; a Ranked search names Play
     *  Ranked. */
    cancelledForFriend: (play: string) =>
        `The search stopped: the party changed. Press ${play} to search together.`,
    friendKeepsGoing: (name: string) =>
        `${name} joined. Your search keeps going.`,
    memberSearching: (leader: string, mode: string) =>
        `${leader} is searching for ${mode}`,
    memberLine: (leader: string) => `Only ${leader} can cancel`,
    found: "Match found",
    foundLine: (mode: string) => `Joining ${mode}…`,
    foundBeforeCancel: (name: string) =>
        `Match found. ${name} plays the next one with you.`,
    /** The queue matched the search before the leader's Cancel reached
     *  it, so the page joins anyway. */
    foundOverCancel: (mode: string) =>
        `Found before your Cancel. Joining ${mode}…`,
    /** What a member a search leaves out reads: who searches. */
    othersSearching: (searching: string[], mode: string) =>
        `${names.format(searching)} ${readVerb(searching)} searching for ${mode}`,
    /** The same where no searcher's name has arrived yet. */
    friendsSearching: (mode: string) =>
        `Your friends are searching for ${mode}`,
    friendsFound: "Your friends found a match",
    othersFound: (searching: string[]) =>
        `${names.format(searching)} found a match`,
};

/** The hint bar's labels. */
export const hintWords = {
    select: "Select",
    invite: "Invite",
    settings: "Settings",
    back: "Back",
    cancelSearch: menuWords.cancelSearch,
    retry: "Retry",
    start: "Start",
    startMatch: "Start match",
    switchSide: "Switch side",
    previousTab: "Previous tab",
    nextTab: "Next tab",
};

/** The line the Leave party dialog shows when the player stays. The app
 *  gives the reason for a refused move in a toast. Null as the page goes. */
export function describeLeavePartyStay(
    result: LeaveToHomeResult,
): string | null {
    switch (result) {
        case LeaveToHomeResult.Leaving:
            return null;
        case LeaveToHomeResult.AlreadyHome:
            return privateWords.leavePartyHome;
        default:
            return privateWords.leavePartyUnavailable;
    }
}

/** The private match's setup words. */
export const privateWords = {
    title: "Custom match",
    line: "2v2 · First to 7",
    /** The leader's way out, which ends it for the party. */
    leave: "Leave custom match",
    /** The one ask before the leader's Leave, with a friend in the lobby. */
    leaveAsk: "End the custom match for everyone?",
    /** Under the leader's ask: where the press takes the party. */
    leaveDetail: "The party goes back to the lobby together.",
    /** Leaves the group for a fresh lobby. */
    leaveParty: "Leave party",
    /** The one ask before Leave party. */
    leavePartyAsk: "Leave the party?",
    /** Under the ask: where Leave party takes the player, and that the
     *  others stay. */
    leavePartyDetail:
        "You go back to your own lobby. The others stay in the party.",
    /** In the ask while the app takes the player home. */
    leavingParty: "Leaving the party…",
    /** In the ask where the member is in their own lobby already. */
    leavePartyHome: "You're in your own lobby already.",
    /** The move was refused or the room has no app to take the player
     *  home: a moment later it usually goes. */
    leavePartyUnavailable: "That didn't go through. Try again in a moment.",
    /** The leader's ask's button, which ends the match for the party. */
    endMatch: "End match",
    leaveNo: "Stay",
    botSkill: "Bot skill",
    switchSide: "Switch side",
    start: "Start match",
    waitingFor: "Waiting for",
    toStart: "to start",
    waiting: (leader: string) => `Waiting for ${leader} to start`,
};
