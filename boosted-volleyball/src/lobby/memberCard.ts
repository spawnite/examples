import { cardWords, plateWords } from "./homeContent";
import { canLeaveParty, canRemove, PartyRole } from "./partyRole";
import type { RankTier } from "./rankDisplay";

//  A party member's card on the home: a press on a member's plate opens
//  it, with what this page's player may do to that member. Party actions
//  wait for the page's link, since a page that lost it reaches nobody;
//  a mute is the page's own and needs none.

/** What a member's card shows beside its rows. */
export interface MemberCard {
    /** The member's name, with no "(you)". */
    name: string;
    /** The public tier, such as "Gold II", or null where none reads. */
    tier: string | null;
    /** The tier's emblem, or null where none reads. */
    emblem: RankTier | null;
    /** From `readMemberCardState`. */
    state: string;
    /** Whether the member's seat waits for a reconnect. */
    isAway: boolean;
}

/** One row of a member's card, in the card's order. */
export enum MemberCardAction {
    /** The app's own card on the member: add friend, report and block. */
    ViewProfile = "view-profile",
    MakeLeader = "make-leader",
    Remove = "remove",
    Mute = "mute",
    LeaveParty = "leave-party",
}

/** What decides a card's rows. */
export interface MemberCardFacts {
    /** This page's player's place in the party. */
    role: PartyRole;
    /** Whether the card is this page's player's own. */
    isYou: boolean;
    /** Whether the page's link to the lobby's room is joined. */
    isLinked: boolean;
    /** Whether the page hears the room's voice now. */
    isVoiceOn: boolean;
    /** Whether the member's seat waits for a reconnect: the lead never
     *  passes to someone away. */
    isAway: boolean;
}

/** The rows `facts` offers, in order. */
export function readMemberCardActions({
    role,
    isYou,
    isLinked,
    isVoiceOn,
    isAway,
}: MemberCardFacts): MemberCardAction[] {
    if (isYou)
        return isLinked && canLeaveParty(role)
            ? [MemberCardAction.LeaveParty]
            : [];
    const actions: MemberCardAction[] = [];
    //  `canRemove` reads the ids only to keep the leader off their own row,
    //  which `isYou` already did.
    if (isLinked && canRemove({ role, playerId: null, targetId: "" })) {
        if (!isAway) actions.push(MemberCardAction.MakeLeader);
        actions.push(MemberCardAction.Remove);
    }
    if (isVoiceOn) actions.push(MemberCardAction.Mute);
    //  Last, as the app counts no pad's press on it yet, so the focus a
    //  card opens with lands on a row the pad can press. The app's card
    //  needs no link to the lobby's room.
    actions.push(MemberCardAction.ViewProfile);
    return actions;
}

/** Whether a press on a plate opens its card: every plate but a lone
 *  player's own, which would hold nothing. */
export function canOpenMemberCard({
    role,
    isYou,
}: Pick<MemberCardFacts, "role" | "isYou">): boolean {
    return !isYou || role === PartyRole.Leader || role === PartyRole.Member;
}

/** What a member is doing, as the plate reads it. */
export interface MemberStateFacts {
    isArriving: boolean;
    isAway: boolean;
    isPracticing: boolean;
    isWaitingForNextSearch: boolean;
}

/** The card's state line: the plate's state, and "In lobby" where the
 *  plate says nothing or marks a fresh arrival. */
export function readMemberCardState({
    isAway,
    isPracticing,
    isWaitingForNextSearch,
}: MemberStateFacts): string {
    if (isWaitingForNextSearch) return plateWords.joinsNext;
    if (isAway) return plateWords.reconnecting;
    if (isPracticing) return plateWords.practicing;
    return cardWords.inLobby;
}
