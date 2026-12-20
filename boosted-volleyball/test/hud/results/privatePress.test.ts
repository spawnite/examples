// @vitest-environment node
import { CommandStatus } from "@spawnite/engine";
import { describe, expect, it } from "vitest";
import { EndButton } from "../../../src/hud/endFooter";
import {
    answerPrivateCommand,
    readPrivatePress,
    type PartyAway,
    type PrivateSent,
} from "../../../src/hud/results/privatePress";
import { LobbyRefusal } from "../../../src/lobby/lobby";
import { PrivateMatchRefusal } from "../../../src/lobby/matchRoomRecord";

const rematch = EndButton.Rematch;
//  The private results' Back to setup, and the Back to lobby of the
//  leader and the member.
const setup = EndButton.BackToLobby;
const back = EndButton.Leave;
const sent = (epoch: number, key: EndButton): PrivateSent => ({
    epoch,
    key,
    answer: null,
});
const refused = (
    epoch: number,
    key: EndButton,
    reason: string,
): PrivateSent => ({ epoch, key, answer: { reason } });

it.each([
    {
        name: "nothing pressed opens every allowed command",
        sent: null,
        epoch: 3,
        key: rematch,
        isAllowed: true,
        expected: { isPending: false, isEnabled: true, reason: null },
    },
    {
        name: "a command the role does not hold stays closed",
        sent: null,
        epoch: 3,
        key: rematch,
        isAllowed: false,
        expected: { isPending: false, isEnabled: false, reason: null },
    },
    {
        name: "a Rematch on its way is pending and closed",
        sent: sent(3, rematch),
        epoch: 3,
        key: rematch,
        isAllowed: true,
        expected: { isPending: true, isEnabled: false, reason: null },
    },
    {
        name: "Back to setup closes while Rematch is on its way, so the two never race",
        sent: sent(3, rematch),
        epoch: 3,
        key: setup,
        isAllowed: true,
        expected: { isPending: false, isEnabled: false, reason: null },
    },
    {
        name: "the next contest's board opens Rematch again after an accepted Rematch",
        sent: sent(3, rematch),
        epoch: 4,
        key: rematch,
        isAllowed: true,
        expected: { isPending: false, isEnabled: true, reason: null },
    },
    {
        name: "a new contest after an accepted Back to setup opens it again",
        sent: sent(5, setup),
        epoch: 6,
        key: setup,
        isAllowed: true,
        expected: { isPending: false, isEnabled: true, reason: null },
    },
    {
        name: "a member's Back in an earlier contest holds nothing in this one",
        sent: sent(2, back),
        epoch: 3,
        key: back,
        isAllowed: true,
        expected: { isPending: false, isEnabled: true, reason: null },
    },
    {
        name: "no record yet holds nothing",
        sent: sent(3, rematch),
        epoch: null,
        key: rematch,
        isAllowed: true,
        expected: { isPending: false, isEnabled: true, reason: null },
    },
    {
        name: "a refused Rematch opens again and says why",
        sent: refused(3, rematch, PrivateMatchRefusal.MemberAway),
        epoch: 3,
        key: rematch,
        isAllowed: true,
        expected: {
            isPending: false,
            isEnabled: true,
            reason: "Waiting for Mia to reconnect",
        },
    },
    {
        name: "a refused Rematch reopens Back to setup with no line of its own",
        sent: refused(3, rematch, PrivateMatchRefusal.Busy),
        epoch: 3,
        key: setup,
        isAllowed: true,
        expected: { isPending: false, isEnabled: true, reason: null },
    },
    {
        name: "a refusal from an earlier contest says nothing in this one",
        sent: refused(3, rematch, PrivateMatchRefusal.Busy),
        epoch: 4,
        key: rematch,
        isAllowed: true,
        expected: { isPending: false, isEnabled: true, reason: null },
    },
])("$name", ({ sent, epoch, key, isAllowed, expected }) => {
    expect(
        readPrivatePress({
            sent,
            epoch,
            key,
            isAllowed,
            away: { isAway: true, name: "Mia" },
        }),
    ).toEqual(expected);
});

describe("the line a refused or unconfirmed command shows", () => {
    const line = (key: EndButton, reason: string, away: PartyAway) =>
        readPrivatePress({
            sent: refused(1, key, reason),
            epoch: 1,
            key,
            isAllowed: true,
            away,
        }).reason;
    const nobody: PartyAway = { isAway: false, name: null };

    it.each([
        {
            key: rematch,
            reason: PrivateMatchRefusal.MemberAway,
            away: { isAway: true, name: "Mia" },
            expected: "Waiting for Mia to reconnect",
        },
        {
            key: rematch,
            reason: PrivateMatchRefusal.MemberAway,
            away: { isAway: true, name: null },
            expected: "Waiting for a party member to reconnect",
        },
        {
            key: rematch,
            reason: PrivateMatchRefusal.MemberAway,
            away: nobody,
            expected: null,
        },
        {
            key: rematch,
            reason: PrivateMatchRefusal.Searching,
            away: nobody,
            expected: "Cancel the party's search to play again.",
        },
        {
            key: rematch,
            reason: PrivateMatchRefusal.Busy,
            away: nobody,
            expected: "The court is busy. Try again.",
        },
        {
            key: rematch,
            reason: PrivateMatchRefusal.NotLeader,
            away: nobody,
            expected: "Couldn't start the match.",
        },
        {
            key: setup,
            reason: PrivateMatchRefusal.NoContest,
            away: nobody,
            expected: null,
        },
        {
            key: setup,
            reason: PrivateMatchRefusal.NotLeader,
            away: nobody,
            expected: "Couldn't go back to setup.",
        },
        {
            key: rematch,
            reason: PrivateMatchRefusal.StaleEpoch,
            away: nobody,
            expected: null,
        },
        {
            key: back,
            reason: LobbyRefusal.NotOnResult,
            away: nobody,
            expected: "Couldn't go back to the lobby.",
        },
        {
            key: setup,
            reason: "unconfirmed",
            away: nobody,
            expected: "Couldn't confirm. Try again.",
        },
    ])("$key refused for $reason", ({ key, reason, away, expected }) => {
        expect(line(key, reason, away)).toBe(expected);
    });
});

describe("answering the command that was sent", () => {
    const first = sent(3, rematch);

    it("keeps an accepted command pending until the contest moves", () => {
        expect(
            answerPrivateCommand(first, first, {
                status: CommandStatus.Accepted,
            }),
        ).toBe(first);
    });

    it("records a refusal on the command it answers", () => {
        expect(
            answerPrivateCommand(first, first, {
                status: CommandStatus.Refused,
                reason: PrivateMatchRefusal.Busy,
            }),
        ).toEqual(refused(3, rematch, PrivateMatchRefusal.Busy));
    });

    it("reads an answer the page never got as unconfirmed", () => {
        expect(
            answerPrivateCommand(first, first, {
                status: CommandStatus.Unknown,
            }),
        ).toEqual(refused(3, rematch, "unconfirmed"));
    });

    it("lets a retry's acceptance stand over an old refusal", () => {
        const retry = sent(3, rematch);
        expect(
            answerPrivateCommand(retry, first, {
                status: CommandStatus.Refused,
                reason: PrivateMatchRefusal.Busy,
            }),
        ).toBe(retry);
    });

    it("drops an old answer that lands after the contest moved on", () => {
        const next = sent(4, setup);
        expect(
            answerPrivateCommand(next, first, {
                status: CommandStatus.Refused,
                reason: PrivateMatchRefusal.StaleEpoch,
            }),
        ).toBe(next);
    });
});
