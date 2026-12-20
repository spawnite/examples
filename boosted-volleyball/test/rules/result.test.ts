// @vitest-environment node
import {
    MatchResultOutcome,
    MatchResultRefusal,
    requirePlayerId,
} from "@spawnite/engine/core";
import { describe, expect, it } from "vitest";
import {
    decideReportAnswer,
    readRankedStandings,
    readRatedLeavers,
    ReportState,
} from "../../src/rules/result";
import { Side } from "../../src/rules/sides";

//  A ranked match's standings for the platform's rating: the winning
//  team first, and each player who left early ranked apart below both
//  teams, so the leaver takes the loss and the rest of the team is rated
//  as if the leaver had stayed.

describe("readRankedStandings", () => {
    it("ranks the winning team first and the other second", () => {
        expect(readRankedStandings(Side.Blue, [])).toEqual([
            { team: "blue", rank: 1 },
            { team: "orange", rank: 2 },
        ]);
    });

    it("ranks each leaver apart below both teams, on its own team's standing", () => {
        expect(
            readRankedStandings(Side.Orange, [
                { id: requirePlayerId("ada"), team: "orange" },
                { id: requirePlayerId("cy"), team: "blue" },
                { id: requirePlayerId("dee"), team: "blue" },
            ]),
        ).toEqual([
            {
                team: "orange",
                rank: 1,
                apart: [{ playerIds: ["ada"], rank: 3 }],
            },
            {
                team: "blue",
                rank: 2,
                apart: [{ playerIds: ["cy", "dee"], rank: 3 }],
            },
        ]);
    });

    it("leaves out a leaver the match put on no team", () => {
        expect(
            readRankedStandings(Side.Orange, [
                { id: requirePlayerId("eve"), team: null },
            ]),
        ).toEqual([
            { team: "orange", rank: 1 },
            { team: "blue", rank: 2 },
        ]);
    });
});

describe("readRatedLeavers", () => {
    const ids = (...names: string[]) => names.map(requirePlayerId);

    it("names each player the platform rates who is no longer here", () => {
        expect(
            readRatedLeavers(
                {
                    arrivedPlayerIds: ids("ada", "bo", "cy", "dee"),
                    leftPlayerIds: [],
                },
                new Set(["ada", "bo", "cy"]),
            ),
        ).toEqual(["dee"]);
    });

    //  The platform rates a team by who arrived at the assembly, so a
    //  player who left before the room seated anyone is rated with the
    //  team unless the report ranks the player apart.
    it("names a player who arrived at the assembly and left before the room seated anyone", () => {
        expect(
            readRatedLeavers(
                {
                    arrivedPlayerIds: ids("ada", "bo", "cy", "dee"),
                    leftPlayerIds: [],
                },
                new Set(["ada", "cy", "dee"]),
            ),
        ).toEqual(["bo"]);
    });

    it("names a player who reached the room and left before the assembly", () => {
        expect(
            readRatedLeavers(
                {
                    arrivedPlayerIds: ids("ada", "bo", "cy"),
                    leftPlayerIds: ids("dee"),
                },
                new Set(["ada", "bo", "cy"]),
            ),
        ).toEqual(["dee"]);
    });

    it("names nobody where everyone stayed", () => {
        expect(
            readRatedLeavers(
                { arrivedPlayerIds: ids("ada", "bo"), leftPlayerIds: [] },
                new Set(["ada", "bo"]),
            ),
        ).toEqual([]);
    });
});

describe("decideReportAnswer", () => {
    const answer = (
        reason: MatchResultRefusal | null,
        outcome: MatchResultOutcome | null = MatchResultOutcome.Played,
    ) => ({ reason, outcome });

    it("settles a result the platform rated", () => {
        expect(decideReportAnswer(answer(null))).toBe(ReportState.Settled);
    });

    it("settles a result an earlier, lost answer already rated", () => {
        expect(
            decideReportAnswer(answer(MatchResultRefusal.ContestSettled)),
        ).toBe(ReportState.Settled);
        expect(
            decideReportAnswer(
                answer(
                    MatchResultRefusal.ContestSettled,
                    MatchResultOutcome.Cancelled,
                ),
            ),
        ).toBe(ReportState.Failed);
    });

    it("marks a final unanswered report unconfirmed", () => {
        const unanswered = answer(MatchResultRefusal.Unavailable, null);
        expect(decideReportAnswer(unanswered)).toBe(ReportState.Failed);
    });

    it("fails a refused report", () => {
        expect(
            decideReportAnswer(answer(MatchResultRefusal.MatchCancelled)),
        ).toBe(ReportState.Failed);
    });
});
