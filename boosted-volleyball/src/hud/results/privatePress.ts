import {
    CommandStatus,
    ConnectionState,
    ConnectionTrait,
    PlayerTrait,
    readTrait,
    type World,
} from "@spawnite/engine";
import { PrivateMatchRefusal } from "../../lobby/matchRoomRecord";
import { readLobbyParty } from "../../lobby/party";
import { modeWords } from "../../lobby/homeContent";
import { EndButton, type EndPress } from "../endFooter";

//  A private match's results send one command at a time: Play again, Back
//  to setup or a way out. Each start and each End moves the contest's epoch on,
//  so a press belongs to the epoch it was sent in and holds nothing once
//  the contest moves.

/** The room's answer to a command it did not take: its refusal, or
 *  `unconfirmed` where the page never heard back. */
export interface PrivateAnswer {
    reason: string;
}

/** The command this page sent last, its epoch, and the answer where the
 *  room did not take it. No answer means it is still on its way, or was
 *  taken and waits for the contest to move. */
export interface PrivateSent {
    epoch: number;
    key: EndButton;
    answer: PrivateAnswer | null;
}

export interface PrivatePressOptions {
    sent: PrivateSent | null;
    /** The contest's epoch now, null with no record. */
    epoch: number | null;
    key: EndButton;
    /** Whether the player's role holds this command. */
    isAllowed: boolean;
    away: PartyAway;
}

/** Whether a party member keeps the party from starting, and the name of
 *  the held seat where the room holds one. */
export interface PartyAway {
    isAway: boolean;
    name: string | null;
}

/** The party's members now: one whose seat waits for a reconnect, or one
 *  bound to the party but not in the room. Values only, so a page that
 *  reads it with `useWorldRead` draws again on a reconnect. */
export function readPartyAway(world: World): PartyAway {
    const { members, memberIds } = readLobbyParty(world);
    const held = members.find(
        (player) =>
            readTrait(player, ConnectionTrait)?.state === ConnectionState.Held,
    );
    if (held)
        return {
            isAway: true,
            name: readTrait(held, PlayerTrait)?.name ?? null,
        };
    return { isAway: memberIds.length > members.length, name: null };
}

/** Who the party waits for, or null with everyone here: the room starts
 *  no match without them. */
export function readAwayLine(away: PartyAway): string | null {
    return away.isAway
        ? modeWords.memberAway(away.name ?? "a party member")
        : null;
}

/** The words for a refused or unconfirmed private command. */
export const privateRefusalWords = {
    searching: "Cancel the party's search to play again.",
    busy: "The court is busy. Try again.",
    unconfirmed: "Couldn't confirm. Try again.",
    failed: {
        [EndButton.Rematch]: "Couldn't start the match.",
        //  The private results' Back to setup.
        [EndButton.BackToLobby]: "Couldn't go back to setup.",
        //  The leader's Back to lobby and a member's Back to party lobby.
        [EndButton.Leave]: "Couldn't go back to the lobby.",
    } as Partial<Record<EndButton, string>>,
};

/** The line under a refused command, or null where the board has already
 *  moved and says the rest, or where the member it waited for is back. */
function readRefusalLine(
    key: EndButton,
    { reason }: PrivateAnswer,
    away: PartyAway,
): string | null {
    switch (reason) {
        case "unconfirmed":
            return privateRefusalWords.unconfirmed;
        case PrivateMatchRefusal.StaleEpoch:
        case PrivateMatchRefusal.NoContest:
            return null;
        case PrivateMatchRefusal.MemberAway:
            return readAwayLine(away);
        case PrivateMatchRefusal.Searching:
            return privateRefusalWords.searching;
        case PrivateMatchRefusal.Busy:
            return privateRefusalWords.busy;
        default:
            return privateRefusalWords.failed[key] ?? null;
    }
}

/** Whether `key` waits on the room, whether it can be pressed, and the
 *  line its refusal left: one command at a time in the current contest,
 *  never one of an earlier contest. */
export function readPrivatePress({
    sent,
    epoch,
    key,
    isAllowed,
    away,
}: PrivatePressOptions): Pick<EndPress, "isPending" | "isEnabled" | "reason"> {
    const current = sent !== null && sent.epoch === epoch ? sent : null;
    if (current === null || current.answer !== null)
        return {
            isPending: false,
            isEnabled: isAllowed,
            reason:
                current?.answer && current.key === key
                    ? readRefusalLine(key, current.answer, away)
                    : null,
        };
    return {
        isPending: current.key === key,
        isEnabled: false,
        reason: null,
    };
}

/** The page's command once `answered` hears back: a refusal or a lost
 *  answer reopens the buttons with its line, an acceptance holds them
 *  until the contest moves. An answer to an older command changes
 *  nothing. */
export function answerPrivateCommand(
    now: PrivateSent | null,
    answered: PrivateSent,
    result: { status: CommandStatus; reason?: string },
): PrivateSent | null {
    if (now !== answered) return now;
    if (result.status === CommandStatus.Refused)
        return { ...answered, answer: { reason: result.reason ?? "" } };
    if (result.status === CommandStatus.Unknown)
        return { ...answered, answer: { reason: "unconfirmed" } };
    return now;
}
