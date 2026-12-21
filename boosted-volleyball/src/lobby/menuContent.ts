//  The lobby's other content as data: the drills' names, the match
//  room's panes and the engine menu's items, the search's end reasons and
//  the party's slot colors. The home's words are `homeContent`.

import { DrillKind } from "../practice/drills";
import { ReportState } from "../rules/result";
import { Side } from "../rules/sides";
import { courtColors } from "../views/court/courtMaterials";
import { describeRank } from "./rankDisplay";

/** What a menu button does. */
export enum MenuAction {
    PlayCasual = "play-casual",
    PlayRanked = "play-ranked",
    Invite = "invite",
    Back = "back",
    CancelSearch = "cancel-search",
    /** Resets the drill under way, the leader's alone, in practice. */
    ResetDrill = "reset-drill",
    /** Asks the way home again, after the platform refused it. */
    GoHome = "go-home",
    /** Leaves the match that plays, from the engine's menu. */
    LeaveMatch = "leave-match",
}

/** Every sentence the menu shows. */
export const menuWords = {
    /** On either Play while a member's seat waits for a reconnect, and
     *  on a held Rematch. */
    memberAway: (name: string) => `Waiting for ${name} to reconnect`,
    /** On Play Ranked where no queue service runs, as under `spawnite
     *  dev`, since no match there can be rated. */
    rankedNeedsQueue: "Ranked needs the online queue",
    /** For a while after a press that moved the party's cars. */
    drillResetBy: (name: string) => `${name} reset the shot`,
    /** In Quick Play's place while the party searches. */
    searching: (elapsed: string) => `Searching ${elapsed}`,
    joining: "Joining the queue…",
    found: "Match found",
    /** After "Match found", while the party moves to the match. */
    joiningMatch: "Joining match…",
    /** The engine menu's item that ends the party's search. */
    cancelSearch: "Cancel search",
    cancelling: "Cancelling…",
    inviteFailed: "The invite sheet did not open. Try again.",
    /** Where the app did not count the press, as a gamepad's. */
    inviteByPress: "Open invites with a click, a tap or the I key.",
    /** The Party button opens invites. In a group P opens the roster. */
    friendsByPress: "Click or tap Party to open invites.",
    friendsFailed: "Couldn't open invites. Try again.",
    partyByPress: "Press P or select the count to manage your party.",
    partyFailed: "Couldn't open party details. Try again.",
    goingHome: "Heading back to your lobby…",
    /** A refused return: the press asks the platform again, as its
     *  queues page says, and the menu's Leave stays the other way out. */
    homeFailed:
        "Couldn't get back to your lobby. Try again, or leave from the menu.",
    goHomeAgain: "Back to your lobby",
    /** The last match's result, on the menu: by forfeit where the other
     *  side had no car left. */
    lastMatch: (
        winner: string,
        orange: number,
        blue: number,
        isForfeit = false,
    ) =>
        `Last match: ${winner} won ${orange} : ${blue}${isForfeit ? " by forfeit" : ""}`,
    leftEarly: (names: readonly string[]) => `Left early: ${names.join(", ")}`,
    /** The player's tier and division, or placement progress, on Play Ranked. */
    rating: describeRank,
    /** How far the last ranked match moved the player's rating. */
    ratingChange: (change: number) =>
        `Rating ${change < 0 ? "−" : "+"}${Math.abs(change).toFixed(1)}`,
    /** The engine menu's item while a match plays, and the ask's button
     *  that leaves. */
    leaveMatch: "Leave match",
    /** The one ask before any Leave match. */
    leaveMatchAsk: "Leave the match?",
    /** The same for the leader of the lobby court's match with a friend,
     *  whose leave ends it for the party. */
    endMatchAsk: "End the match for everyone?",
    /** The leader's Remove on a member's row. */
    remove: "Remove",
    removeAsk: (name: string) => `Remove ${name} from the party?`,
    /** Under Remove's ask: where the member goes. */
    removeDetail: (name: string) => `${name} goes back to their own lobby.`,
    /** The room's `busy`: a match found or a move to one under way. */
    partyBusy: "Not while the party moves to a match.",
    partyRefused: "That didn't go through. Try again.",
    /** One line to the player the party's lead passes to. */
    leadPassedToYou: "You now lead the party.",
    /** Under Leave match in Quick Play. */
    leaveCasual: "A bot takes your seat.",
    /** Under Leave match in Ranked, whose leaver takes the loss. */
    leaveRanked: "Counts as a loss and blocks Ranked for 3 minutes.",
    /** Under Leave match while a Ranked match's room assembles: a match
     *  left short is cancelled with no rated loss. */
    leaveRankedAssembling:
        "Blocks Ranked for 3 minutes. Counts as a loss if the match starts.",
    /** Under Leave match in a private match, whose leaver goes back to
     *  the lobby while the rest play on. */
    leavePrivate: "Takes you back to the lobby.",
    /** Under Leave match on the lobby's own court, the leader's alone. */
    leaveInPlace: "Ends the match for the party.",
    /** The same, for a leader whose party is the leader alone. */
    leaveInPlaceAlone: "Ends the match.",
    /** On the way home while the rated result waits for its answer. */
    ratingPending: "Updating your rating…",
    /** On the way home where the platform refused the rated result or
     *  never answered it, so the rating may or may not have moved. */
    ratingFailed: "Couldn't confirm your rating change for this match.",
};

/** The rating's line on the way home from a ranked match, by where its
 *  result stands, a `ReportState`, and how far it moved the player's
 *  rating, null where the platform named no change for the player; null
 *  for a match that rates nobody. */
export function describeRating(
    state: string,
    change: number | null,
): string | null {
    switch (state) {
        case ReportState.Pending:
            return menuWords.ratingPending;
        case ReportState.Settled:
            return change === null ? null : menuWords.ratingChange(change);
        case ReportState.Failed:
            return menuWords.ratingFailed;
        default:
            return null;
    }
}

/** The sentence for why the party's search ended or never started, by
 *  the platform's `QueueJoinRefusal` or `TicketEndReason`, where the
 *  party pressed `play`, such as "Quick Play". The platform can add a
 *  reason, so every other one reads the default. */
export function describeSearchEnd(reason: string, play = "Quick Play"): string {
    switch (reason) {
        case "timed-out":
            return "No match found in time. Search again.";
        case "flooded":
            return "Too many searches at once. Try again in a moment.";
        case "unavailable":
            return "The queue didn't answer. Search again.";
        //  The ticket may still live: the same press answers it.
        case "dropped":
            return `Lost track of the search. Press ${play} to pick it up.`;
        case "group-changed":
        case "not-in-room":
            return "The search stopped: the party changed.";
        case "member-missed":
        case "match-cancelled":
            return "Not enough players joined that match. Search again.";
        case "group-too-large":
            return "Parties of up to two. One player leaves to play.";
        case "sign-in-needed":
            return "Everyone in the party needs to sign in for this mode.";
        case "version-retired":
        case "update-required":
            return "The game updated. Search again.";
        default:
            return "The search stopped. Search again.";
    }
}

/** The search's time as the menu shows it, such as `0:42`. */
export function formatSearchTime(seconds: number): string {
    const whole = Math.max(0, Math.floor(seconds));
    const minutes = Math.floor(whole / 60);
    return `${minutes}:${String(whole % 60).padStart(2, "0")}`;
}

/** A party slot's dot: the colour of the member's car, by the side it
 *  takes, so the dot and the car on the court agree. An open slot takes
 *  the side a joining friend's car takes. */
export const partySidePaints: Readonly<Record<Side, string>> = {
    [Side.Orange]: courtColors.orange,
    [Side.Blue]: courtColors.blue,
};

/** Seconds a Ranked search runs before the menu offers Quick Play instead. */
export const rankedOfferSeconds = 60;

/** Seconds "Match found" shows before "Joining match". */
export const matchFoundSeconds = 1.5;

/** Seconds a friend's arrival stays marked on the party's slot. */
export const arrivalMarkSeconds = 4;

/** Each drill's name, on the Training page's tiles and the pack's
 *  plate. */
export const drillWords: Readonly<Record<DrillKind, { label: string }>> = {
    [DrillKind.FreePlay]: { label: "Free play" },
    [DrillKind.Smash]: { label: "Smash" },
    [DrillKind.Dig]: { label: "Dig" },
    [DrillKind.WallRead]: { label: "Wall read" },
    [DrillKind.Serve]: { label: "Serve" },
    [DrillKind.Hang]: { label: "Hanging ball" },
};

/** Seconds the panel names the player who reset the drill. */
export const drillResetNoteSeconds = 3;

/** The party's notices, which every member hears once for each change. */
export const partyWords = {
    joined: (name: string) => `${name} joined the party`,
    left: (name: string) => `${name} left the party`,
    leads: (name: string) => `${name} leads the party now`,
    count: (size: number, most: number) => `${size} of ${most}`,
    manage: (count: string) => `Manage party, ${count}`,
    label: "Party",
};
