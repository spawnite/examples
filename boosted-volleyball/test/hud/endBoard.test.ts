// @vitest-environment node
import { expect, it } from "vitest";
import {
    OwnVerdict,
    readAccolades,
    readBoardSide,
    readEndBoard,
    readOwnVerdict,
    readProfilePlayer,
    readVerdictSide,
} from "../../src/hud/endBoard";
import { Side } from "../../src/rules/sides";
import type { MatchStats } from "../../src/rules/stats";

//  The scoreboard's model: the winners first, each team's rows by points,
//  ties in seat order, the local row lit, the best player marked and a
//  leaver named.

const stats: MatchStats = {
    ids: ["Ada", "Cy", "Bo", "Dee"],
    names: ["Ada", "Cy", "Bo", "Bot Dee"],
    sides: [Side.Orange, Side.Blue, Side.Orange, Side.Blue],
    isBots: [false, false, false, true],
    points: [1, 2, 3, 4],
    aces: [0, 1, 0, 0],
    smashes: [5, 0, 0, 0],
    blocks: [0, 0, 2, 0],
    sets: [0, 0, 0, 7],
};

it("puts the winners first, each team by points, with each row's counts and marks", () => {
    const [first, second] = readEndBoard({
        stats,
        winner: Side.Blue,
        localId: "Ada",
        bestId: "Dee",
        goneIds: ["Bo"],
    });
    expect(first).toMatchObject({ side: Side.Blue, isWinner: true });
    expect(first?.rows.map((row) => row.id)).toEqual(["Dee", "Cy"]);
    expect(first?.rows[0]).toMatchObject({
        name: "Bot Dee",
        isBot: true,
        isBest: true,
        values: [4, 0, 0, 0, 7],
    });
    expect(second?.rows.map((row) => [row.id, row.isYou, row.isGone])).toEqual([
        ["Bo", false, true],
        ["Ada", true, false],
    ]);
});

it("names each human row's player, for the badge, and no player for a bot", () => {
    const teams = readEndBoard({
        stats: { ...stats, ids: ["Ada@orange", "Cy", "Bo", "Dee"] },
        winner: Side.Blue,
        localId: "Ada",
        bestId: null,
        goneIds: [],
    });
    expect(
        teams.flatMap((team) => team.rows.map((row) => [row.id, row.playerId])),
    ).toEqual([
        ["Dee", null],
        ["Cy", "Cy"],
        ["Bo", "Bo"],
        ["Ada@orange", "Ada"],
    ]);
});

it.each([
    { localId: "Cy", side: Side.Blue },
    { localId: "Eve", side: null },
    { localId: null, side: null },
])("reads $localId's side as $side", ({ localId, side }) => {
    expect(readBoardSide(stats, localId)).toBe(side);
});

it("lights both rows of a player who drove for each side, and reads the later side as theirs", () => {
    const moved: MatchStats = {
        ids: ["Ada@orange", "Cy@blue", "Ada@blue"],
        names: ["Ada", "Cy", "Ada"],
        sides: [Side.Orange, Side.Blue, Side.Blue],
        isBots: [false, false, false],
        points: [1, 0, 2],
        aces: [0, 0, 0],
        smashes: [0, 0, 0],
        blocks: [0, 0, 0],
        sets: [0, 0, 0],
    };
    const teams = readEndBoard({
        stats: moved,
        winner: Side.Blue,
        localId: "Ada",
        bestId: null,
        goneIds: ["Cy"],
    });
    expect(
        teams.flatMap((team) =>
            team.rows.map((row) => [row.id, row.isYou, row.isGone]),
        ),
    ).toEqual([
        ["Ada@blue", true, false],
        ["Cy@blue", false, true],
        ["Ada@orange", true, false],
    ]);
    expect(readBoardSide(moved, "Ada")).toBe(Side.Blue);
});

it.each([
    {
        what: "the car's side over the board's",
        carSide: Side.Orange,
        side: Side.Orange,
    },
    {
        what: "the board with no car, neutral where the player played both sides",
        carSide: null,
        side: null,
    },
])("reads the verdict's side from $what", ({ carSide, side }) => {
    const moved: MatchStats = {
        ids: ["Ada@orange", "Ada@blue"],
        names: ["Ada", "Ada"],
        sides: [Side.Orange, Side.Blue],
        isBots: [false, false],
        points: [0, 0],
        aces: [0, 0],
        smashes: [0, 0],
        blocks: [0, 0],
        sets: [0, 0],
    };
    expect(readVerdictSide(carSide, moved, "Ada")).toBe(side);
});

it("reads the verdict's side from the board's one row with no car", () => {
    expect(readVerdictSide(null, stats, "Cy")).toBe(Side.Blue);
});

it("keeps seat order between rows with the same points", () => {
    const tied: MatchStats = { ...stats, points: [2, 0, 2, 0] };
    const [first, second] = readEndBoard({
        stats: tied,
        winner: Side.Orange,
        localId: null,
        bestId: null,
        goneIds: [],
    });
    expect(first?.rows.map((row) => row.id)).toEqual(["Ada", "Bo"]);
    expect(second?.rows.map((row) => row.id)).toEqual(["Cy", "Dee"]);
});

it.each([
    {
        id: "Ada",
        accolades: [
            { title: "SMASHER", count: 5, noun: "Smashes" },
            { title: "SCORER", count: 1, noun: "Point" },
        ],
    },
    {
        id: "Bo",
        accolades: [
            { title: "SCORER", count: 3, noun: "Points" },
            { title: "BLOCKER", count: 2, noun: "Blocks" },
        ],
    },
    {
        id: "Cy",
        accolades: [
            { title: "SCORER", count: 2, noun: "Points" },
            { title: "ACE", count: 1, noun: "Ace" },
        ],
    },
    {
        id: "Dee",
        accolades: [
            { title: "SETTER", count: 7, noun: "Sets" },
            { title: "SCORER", count: 4, noun: "Points" },
        ],
    },
    { id: "Eve", accolades: [] },
    { id: null, accolades: [] },
])(
    "gives $id at most two accolades, the largest counts first",
    ({ id, accolades }) => {
        expect(readAccolades(stats, id)).toEqual(accolades);
    },
);

it("gives a row with no count no accolade, and breaks a tie by the columns' order", () => {
    const even: MatchStats = {
        ...stats,
        points: [0, 2, 0, 0],
        aces: [0, 2, 0, 0],
        smashes: [0, 2, 0, 0],
        blocks: [0, 0, 0, 0],
        sets: [0, 0, 0, 0],
    };
    expect(readAccolades(even, "Ada")).toEqual([]);
    expect(readAccolades(even, "Cy").map((each) => each.title)).toEqual([
        "SCORER",
        "ACE",
    ]);
});

it("stars no player who left the match", () => {
    const rows = readEndBoard({
        stats,
        winner: Side.Blue,
        localId: "Ada",
        bestId: "Bo",
        goneIds: ["Bo"],
    }).flatMap((team) => team.rows);
    expect(rows.find((row) => row.id === "Bo")?.isBest).toBe(false);
});

it.each([
    { case: "a winner", mySide: Side.Orange, own: OwnVerdict.Victory },
    { case: "a loser", mySide: Side.Blue, own: OwnVerdict.Defeat },
    { case: "a spectator", mySide: null, own: null },
])("gives $case's verdict its own word", ({ mySide, own }) => {
    expect(readOwnVerdict(mySide, Side.Orange)).toBe(own);
});

//  A press on a row opens the app's card on its player: a person still in
//  the match, never a bot, a player who left or the player's own row.
it.each([
    { name: "another player", row: {}, player: "Cy" },
    { name: "a bot", row: { isBot: true, playerId: null }, player: null },
    { name: "a player who left", row: { isGone: true }, player: null },
    { name: "the player's own row", row: { isYou: true }, player: null },
])("opens a card for $name: $player", ({ row, player }) => {
    expect(
        readProfilePlayer({
            id: "Cy",
            playerId: "Cy",
            name: "Cy",
            isBot: false,
            isYou: false,
            isBest: false,
            isGone: false,
            values: [],
            ...row,
        }),
    ).toBe(player);
});
