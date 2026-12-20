// @vitest-environment node
import { expect, it } from "vitest";
import { readLiveBoard } from "../../../src/hud/match/liveBoard";
import { Side } from "../../../src/rules/sides";
import type { MatchStats } from "../../../src/rules/stats";

//  The scoreboard a held key shows during a match: the end board's rows,
//  with the local player's team on top, no winner and no MVP yet, and a
//  player who left the room named so.

const stats: MatchStats = {
    ids: ["Ada@orange", "Cy@blue", "Bo@orange", "bot:blue:1"],
    names: ["Ada", "Cy", "Bo", "Bot Dee"],
    sides: [Side.Orange, Side.Blue, Side.Orange, Side.Blue],
    isBots: [false, false, false, true],
    points: [1, 2, 3, 4],
    aces: [0, 1, 0, 0],
    smashes: [5, 0, 0, 0],
    blocks: [0, 0, 2, 0],
    sets: [0, 0, 0, 7],
};

it("puts the local player's team first with no winner and no MVP", () => {
    const teams = readLiveBoard({
        stats,
        localId: "Cy",
        presentIds: ["Ada", "Cy", "Bo"],
        leftIds: [],
    });
    expect(teams.map((team) => [team.side, team.isWinner])).toEqual([
        [Side.Blue, false],
        [Side.Orange, false],
    ]);
    expect(teams[0]?.rows.map((row) => [row.id, row.isYou])).toEqual([
        ["bot:blue:1", false],
        ["Cy@blue", true],
    ]);
    expect(teams.flatMap((team) => team.rows).some((row) => row.isBest)).toBe(
        false,
    );
    expect(teams[1]?.rows.map((row) => row.values)).toEqual([
        [3, 0, 0, 2, 0],
        [1, 0, 5, 0, 0],
    ]);
});

it("shows orange first to a page with no row, such as a spectator's", () => {
    const teams = readLiveBoard({
        stats,
        localId: "Eve",
        presentIds: ["Ada", "Cy", "Bo", "Eve"],
        leftIds: [],
    });
    expect(teams.map((team) => team.side)).toEqual([Side.Orange, Side.Blue]);
});

it("names a player who left the room, and never a bot", () => {
    const teams = readLiveBoard({
        stats,
        localId: "Ada",
        presentIds: ["Ada", "Cy"],
        leftIds: [],
    });
    const rows = teams.flatMap((team) => team.rows);
    expect(rows.filter((row) => row.isGone).map((row) => row.id)).toEqual([
        "Bo@orange",
    ]);
});

it("names a private match's player who went home but stays in the room", () => {
    const teams = readLiveBoard({
        stats,
        localId: "Ada",
        presentIds: ["Ada", "Cy", "Bo"],
        leftIds: ["Cy"],
    });
    const rows = teams.flatMap((team) => team.rows);
    expect(rows.filter((row) => row.isGone).map((row) => row.id)).toEqual([
        "Cy@blue",
    ]);
});
