// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    decideVoiceGroup,
    lobbyVoiceGroup,
    type VoiceSeat,
} from "../../src/lobby/voice";
import { Side } from "../../src/rules/sides";

//  Who hears whom, as the room groups its players: the lobby's party on
//  every screen and court, a side alone in a match, and nobody where a
//  match stands and the player holds no seat.

const lobbySeat: VoiceSeat = {
    isInMatch: false,
    side: null,
    isOutOfContest: false,
};

describe("decideVoiceGroup", () => {
    it.each([
        ["the lobby's menu, setup or a practice court", lobbySeat, "lobby"],
        [
            "a rally against bots with no match record",
            { ...lobbySeat, side: Side.Blue },
            "lobby",
        ],
        [
            "a seat on orange in a match",
            { ...lobbySeat, isInMatch: true, side: Side.Orange },
            Side.Orange,
        ],
        [
            "a seat on blue in a match",
            { ...lobbySeat, isInMatch: true, side: Side.Blue },
            Side.Blue,
        ],
        [
            "no seat yet, as the match deals them or a rejoin waits",
            { ...lobbySeat, isInMatch: true },
            undefined,
        ],
        [
            "a member who left the lobby's private contest",
            { ...lobbySeat, isInMatch: true, isOutOfContest: true },
            "lobby",
        ],
    ] as const)("%s", (_case, seat, group) => {
        expect(decideVoiceGroup(seat)).toBe(group);
    });

    it("never puts two sides of one match in one group", () => {
        const orange = decideVoiceGroup({
            ...lobbySeat,
            isInMatch: true,
            side: Side.Orange,
        });
        const blue = decideVoiceGroup({
            ...lobbySeat,
            isInMatch: true,
            side: Side.Blue,
        });
        for (const group of [orange, blue])
            expect(group).not.toBe(lobbyVoiceGroup);
        expect(orange).not.toBe(blue);
    });
});
