import { describe, expect, it } from "vitest";
import { cardWords, plateWords } from "../../src/lobby/homeContent";
import {
    canOpenMemberCard,
    MemberCardAction,
    readMemberCardActions,
    readMemberCardState,
    type MemberCardFacts,
} from "../../src/lobby/memberCard";
import { PartyRole } from "../../src/lobby/partyRole";

const facts = (overrides: Partial<MemberCardFacts>): MemberCardFacts => ({
    role: PartyRole.Leader,
    isYou: false,
    isLinked: true,
    isVoiceOn: false,
    isAway: false,
    ...overrides,
});

describe("readMemberCardActions", () => {
    it.each([
        {
            name: "the leader on a member's card",
            card: facts({}),
            actions: [
                MemberCardAction.MakeLeader,
                MemberCardAction.Remove,
                MemberCardAction.ViewProfile,
            ],
        },
        {
            name: "the leader on a member's card with voice on",
            card: facts({ isVoiceOn: true }),
            actions: [
                MemberCardAction.MakeLeader,
                MemberCardAction.Remove,
                MemberCardAction.Mute,
                MemberCardAction.ViewProfile,
            ],
        },
        {
            name: "the leader on a reconnecting member's card",
            card: facts({ isAway: true }),
            actions: [MemberCardAction.Remove, MemberCardAction.ViewProfile],
        },
        {
            name: "a member on the leader's card",
            card: facts({ role: PartyRole.Member }),
            actions: [MemberCardAction.ViewProfile],
        },
        {
            name: "a member on another's card with voice on",
            card: facts({ role: PartyRole.Member, isVoiceOn: true }),
            actions: [MemberCardAction.Mute, MemberCardAction.ViewProfile],
        },
        {
            name: "a member on their own card",
            card: facts({ role: PartyRole.Member, isYou: true }),
            actions: [MemberCardAction.LeaveParty],
        },
        {
            name: "the leader on their own card, voice on",
            card: facts({ isYou: true, isVoiceOn: true }),
            actions: [MemberCardAction.LeaveParty],
        },
        {
            name: "a page that lost its link, the leader on a member's card",
            card: facts({ isLinked: false, isVoiceOn: true }),
            actions: [MemberCardAction.Mute, MemberCardAction.ViewProfile],
        },
        {
            name: "a page that lost its link, on its own card",
            card: facts({
                role: PartyRole.Member,
                isYou: true,
                isLinked: false,
            }),
            actions: [],
        },
    ])("offers $name what is theirs", ({ card, actions }) => {
        expect(readMemberCardActions(card)).toEqual(actions);
    });
});

describe("canOpenMemberCard", () => {
    it.each([
        [PartyRole.Alone, true, false],
        [PartyRole.None, true, false],
        [PartyRole.Member, true, true],
        [PartyRole.Leader, true, true],
        [PartyRole.Leader, false, true],
        [PartyRole.Member, false, true],
    ])(
        "opens for a %s on a plate whose isYou is %s: %s",
        (role, isYou, isOpen) => {
            expect(canOpenMemberCard({ role, isYou })).toBe(isOpen);
        },
    );
});

describe("readMemberCardState", () => {
    it.each([
        [{}, cardWords.inLobby],
        [{ isArriving: true }, cardWords.inLobby],
        [{ isPracticing: true }, plateWords.practicing],
        [{ isAway: true }, plateWords.reconnecting],
        [{ isWaitingForNextSearch: true, isAway: true }, plateWords.joinsNext],
    ])("names %o as %s", (state, line) => {
        expect(
            readMemberCardState({
                isArriving: false,
                isAway: false,
                isPracticing: false,
                isWaitingForNextSearch: false,
                ...state,
            }),
        ).toBe(line);
    });
});
