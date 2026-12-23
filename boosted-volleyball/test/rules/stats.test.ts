// @vitest-environment node
import { describe, expect, it } from "vitest";
import { PointReason } from "../../src/rules/referee";
import { readOtherSide, Side } from "../../src/rules/sides";
import {
    idleStatsCount,
    newMatchStats,
    readBestPlayer,
    readMatchName,
    readPointCredit,
    readReturningSide,
    readRowId,
    readRowPlayer,
    tallyStats,
    type MatchStats,
    type StatsCount,
    type StatsEvent,
} from "../../src/rules/stats";

//  The scoreboard's counts from what the referee judged, and the winning
//  side's best player.

/** Ada and Bo on orange, Cy and Dee on blue. */
function seated(): { stats: MatchStats; count: StatsCount } {
    let state = { stats: newMatchStats() as MatchStats, count: idleStatsCount };
    for (const [id, side] of [
        ["Ada", Side.Orange],
        ["Bo", Side.Orange],
        ["Cy", Side.Blue],
        ["Dee", Side.Blue],
    ] as const)
        state = tallyStats(state.stats, state.count, {
            kind: "seat",
            id,
            name: id,
            side,
            isBot: id === "Dee",
        });
    return state;
}

function play(events: readonly StatsEvent[]) {
    let state = seated();
    for (const event of events)
        state = tallyStats(state.stats, state.count, event);
    return state.stats;
}

const touch = (
    id: string,
    side: Side,
    more: Partial<{
        isBlock: boolean;
        isSet: boolean;
        isHeavy: boolean;
        isFault: boolean;
    }> = {},
): StatsEvent => ({
    kind: "touch",
    id,
    side,
    isBlock: false,
    isSet: false,
    isHeavy: false,
    isFault: false,
    ...more,
});
const serve = (id: string, side: Side): StatsEvent => ({
    kind: "serve",
    id,
    side,
});
const cross: StatsEvent = { kind: "cross" };
const point = (side: Side, reason = PointReason.BallDown): StatsEvent => ({
    kind: "point",
    side,
    reason,
});

/** The row of `id` as one record of counts. */
function rowOf(stats: MatchStats, id: string) {
    const at = stats.ids.indexOf(id);
    return {
        points: stats.points[at],
        aces: stats.aces[at],
        smashes: stats.smashes[at],
        blocks: stats.blocks[at],
        sets: stats.sets[at],
    };
}

describe("tallyStats", () => {
    it("adds one row a driver, once, with the bot marked", () => {
        const { stats } = seated();
        expect(stats.ids).toEqual(["Ada", "Bo", "Cy", "Dee"]);
        expect(stats.isBots).toEqual([false, false, false, true]);
        const again = tallyStats(stats, idleStatsCount, {
            kind: "seat",
            id: "Ada",
            name: "Ada",
            side: Side.Orange,
            isBot: false,
        });
        expect(again.stats).toBe(stats);
    });

    it.each([
        {
            what: "a point on the floor goes to the side's last car on the ball",
            events: [
                serve("Ada", Side.Orange),
                touch("Ada", Side.Orange),
                touch("Cy", Side.Blue),
                touch("Bo", Side.Orange, { isSet: true }),
                touch("Ada", Side.Orange, { isHeavy: true }),
                point(Side.Orange),
            ],
            id: "Ada",
            row: { points: 1, aces: 0, smashes: 1, blocks: 0, sets: 0 },
        },
        {
            what: "the setter's press counts a set",
            events: [touch("Bo", Side.Orange, { isSet: true })],
            id: "Bo",
            row: { points: 0, aces: 0, smashes: 0, blocks: 0, sets: 1 },
        },
        {
            what: "a serve no receiver touched is the server's ace and point",
            events: [
                serve("Cy", Side.Blue),
                touch("Cy", Side.Blue),
                point(Side.Blue),
            ],
            id: "Cy",
            row: { points: 1, aces: 1, smashes: 0, blocks: 0, sets: 0 },
        },
        {
            what: "a serve a receiver touched is no ace",
            events: [
                serve("Cy", Side.Blue),
                touch("Cy", Side.Blue),
                touch("Ada", Side.Orange),
                point(Side.Blue),
            ],
            id: "Cy",
            row: { points: 1, aces: 0, smashes: 0, blocks: 0, sets: 0 },
        },
        {
            what: "the room's lob is no one's ace",
            events: [serve("", Side.Blue), point(Side.Blue)],
            id: "Cy",
            row: { points: 0, aces: 0, smashes: 0, blocks: 0, sets: 0 },
        },
        {
            what: "a block counts, and a point from the other side's fault goes to the side's last car",
            events: [
                serve("Ada", Side.Orange),
                touch("Ada", Side.Orange),
                touch("Dee", Side.Blue, { isBlock: true }),
                point(Side.Blue, PointReason.TooManyTouches),
            ],
            id: "Dee",
            row: { points: 1, aces: 0, smashes: 0, blocks: 1, sets: 0 },
        },
        {
            what: "two block launches in one contact are one block",
            events: [
                touch("Ada", Side.Orange, { isHeavy: true }),
                touch("Dee", Side.Blue, { isBlock: true }),
                touch("Dee", Side.Blue, { isBlock: true }),
            ],
            id: "Dee",
            row: { points: 0, aces: 0, smashes: 0, blocks: 1, sets: 0 },
        },
        {
            what: "a heavy hit that crosses the net is a smash",
            events: [touch("Ada", Side.Orange, { isHeavy: true }), cross],
            id: "Ada",
            row: { points: 0, aces: 0, smashes: 1, blocks: 0, sets: 0 },
        },
        {
            what: "a heavy hit that crosses and comes back before a touch is one smash",
            events: [
                touch("Ada", Side.Orange, { isHeavy: true }),
                cross,
                cross,
            ],
            id: "Ada",
            row: { points: 0, aces: 0, smashes: 1, blocks: 0, sets: 0 },
        },
        {
            what: "a heavy hit blocked on its own half before it crosses is no smash",
            events: [
                touch("Ada", Side.Orange, { isHeavy: true }),
                touch("Dee", Side.Blue, { isBlock: true }),
                cross,
            ],
            id: "Ada",
            row: { points: 0, aces: 0, smashes: 0, blocks: 0, sets: 0 },
        },
        {
            what: "a heavy hit its own side touches next, short of the net, is no smash",
            events: [
                touch("Ada", Side.Orange, { isHeavy: true }),
                touch("Bo", Side.Orange),
                touch("Cy", Side.Blue),
                point(Side.Blue, PointReason.DoubleTouch),
            ],
            id: "Ada",
            row: { points: 0, aces: 0, smashes: 0, blocks: 0, sets: 0 },
        },
        {
            what: "a heavy block that wins the point is a block, not a smash",
            events: [
                serve("Ada", Side.Orange),
                touch("Ada", Side.Orange),
                touch("Dee", Side.Blue, { isBlock: true, isHeavy: true }),
                point(Side.Blue),
            ],
            id: "Dee",
            row: { points: 1, aces: 0, smashes: 0, blocks: 1, sets: 0 },
        },
        {
            what: "a heavy block that bounces back over the net is no smash",
            events: [
                touch("Dee", Side.Blue, { isBlock: true, isHeavy: true }),
                cross,
            ],
            id: "Dee",
            row: { points: 0, aces: 0, smashes: 0, blocks: 1, sets: 0 },
        },
        {
            what: "an idle car's touch leaves the point to the side's last driver",
            events: [
                touch("Cy", Side.Blue),
                touch("Ada", Side.Orange),
                touch("", Side.Orange),
                point(Side.Orange),
            ],
            id: "Ada",
            row: { points: 1, aces: 0, smashes: 0, blocks: 0, sets: 0 },
        },
        {
            what: "a set the referee faults counts nothing",
            events: [touch("Bo", Side.Orange, { isSet: true, isFault: true })],
            id: "Bo",
            row: { points: 0, aces: 0, smashes: 0, blocks: 0, sets: 0 },
        },
        {
            what: "a serve back over the net that a teammate plays is no ace",
            events: [
                serve("Cy", Side.Blue),
                touch("Cy", Side.Blue),
                cross,
                cross,
                touch("Dee", Side.Blue),
                point(Side.Blue),
            ],
            id: "Cy",
            row: { points: 0, aces: 0, smashes: 0, blocks: 0, sets: 0 },
        },
        {
            what: "a point won by the other side's fault, with no touch of the winners', is no one's",
            events: [
                serve("Ada", Side.Orange),
                touch("Ada", Side.Orange),
                touch("Bo", Side.Orange),
                point(Side.Blue, PointReason.ServeTouched),
            ],
            id: "Cy",
            row: { points: 0, aces: 0, smashes: 0, blocks: 0, sets: 0 },
        },
        {
            what: "an idle car's touch receives the serve, so it is no ace",
            events: [
                serve("Cy", Side.Blue),
                touch("Cy", Side.Blue),
                touch("", Side.Orange),
                point(Side.Blue),
            ],
            id: "Cy",
            row: { points: 1, aces: 0, smashes: 0, blocks: 0, sets: 0 },
        },
        {
            what: "a count for an id with no row changes nothing",
            events: [touch("Eve", Side.Orange, { isHeavy: true })],
            id: "Ada",
            row: { points: 0, aces: 0, smashes: 0, blocks: 0, sets: 0 },
        },
    ])("$what", ({ events, id, row }) => {
        expect(rowOf(play(events), id)).toEqual(row);
    });

    it("credits a timeout lob to the server until a teammate plays the ball", () => {
        // The room launches the lob, so it counts as the server's touch
        // without making the server eligible for an ace.
        const lob = [serve("", Side.Blue), touch("Cy", Side.Blue)];
        const untouched = play([...lob, point(Side.Blue)]);
        expect(rowOf(untouched, "Cy")).toMatchObject({ points: 1, aces: 0 });
        expect(rowOf(untouched, "Dee").points).toBe(0);

        const returned = play([
            ...lob,
            touch("Ada", Side.Orange),
            touch("Dee", Side.Blue, { isHeavy: true }),
            point(Side.Blue),
        ]);
        expect(rowOf(returned, "Cy").points).toBe(0);
        expect(rowOf(returned, "Dee").points).toBe(1);
    });

    it("forgets the last cars and the serve after a point", () => {
        const stats = play([
            touch("Ada", Side.Orange),
            point(Side.Blue, PointReason.DoubleTouch),
            serve("", Side.Blue),
            point(Side.Orange),
        ]);
        expect(rowOf(stats, "Ada").points).toBe(0);
    });

    it("forgets a heavy hit waiting to cross after a point", () => {
        const stats = play([
            touch("Ada", Side.Orange, { isHeavy: true }),
            point(Side.Blue, PointReason.DoubleTouch),
            cross,
        ]);
        expect(rowOf(stats, "Ada").smashes).toBe(0);
    });
});

describe("readBestPlayer", () => {
    function withCounts(
        counts: Record<
            string,
            { points?: number; blocks?: number; smashes?: number }
        >,
    ): MatchStats {
        const { stats } = seated();
        const read = (id: string, key: "points" | "blocks" | "smashes") =>
            counts[id]?.[key] ?? 0;
        return {
            ...stats,
            points: stats.ids.map((id) => read(id, "points")),
            blocks: stats.ids.map((id) => read(id, "blocks")),
            smashes: stats.ids.map((id) => read(id, "smashes")),
        };
    }

    type Counts = Record<
        string,
        { points?: number; blocks?: number; smashes?: number }
    >;

    it.each<{ what: string; counts: Counts; best: string | null }>([
        {
            what: "the most points and blocks together",
            counts: { Ada: { points: 3 }, Bo: { points: 1, blocks: 3 } },
            best: "Bo",
        },
        {
            what: "a tie broken by smashes",
            counts: {
                Ada: { points: 2, smashes: 1 },
                Bo: { points: 2, smashes: 4 },
            },
            best: "Bo",
        },
        {
            what: "no mark on a full tie",
            counts: { Ada: { points: 2 }, Bo: { points: 2 } },
            best: null,
        },
        {
            what: "only the winning side, however the losers counted",
            counts: { Ada: { points: 1 }, Cy: { points: 9 } },
            best: "Ada",
        },
    ])("$what", ({ counts, best }) => {
        expect(readBestPlayer(withCounts(counts), Side.Orange)).toBe(best);
    });
});

describe("readRowId", () => {
    it.each([
        { player: "p1", side: Side.Orange },
        { player: "p1", side: Side.Blue },
        { player: "a@b", side: Side.Blue },
    ])(
        "keys $player's row on $side apart, and reads the player back",
        ({ player, side }) => {
            const id = readRowId(player, side);
            expect(id).not.toBe(readRowId(player, readOtherSide(side)));
            expect(readRowPlayer(id)).toBe(player);
        },
    );

    it("reads a bot's row as its own", () => {
        expect(readRowPlayer("bot:orange:0")).toBe("bot:orange:0");
    });
});

describe("readReturningSide", () => {
    const { Orange, Blue } = Side;
    const rows = {
        ids: ["Ada@orange", "Bo@orange", "bot:blue:0", "Cy@blue", "Cy@orange"],
        sides: [Orange, Orange, Blue, Blue, Orange],
    };
    it.each<{
        what: string;
        id: string;
        privateSides?: Record<string, Side>;
        side: Side | null;
    }>([
        { what: "the side of their row", id: "Ada", side: Orange },
        { what: "the side they opened on, of two rows", id: "Cy", side: Blue },
        { what: "nothing with no row", id: "Eve", side: null },
        { what: "nothing for a bot's row", id: "bot:blue:0", side: null },
        {
            what: "their side in a private match, over their row",
            id: "Ada",
            privateSides: { Ada: Blue },
            side: Blue,
        },
        {
            what: "their row where a private match has no side for them",
            id: "Ada",
            privateSides: { Bo: Blue },
            side: Orange,
        },
    ])("gives $what", ({ id, privateSides, side }) => {
        expect(readReturningSide({ stats: rows, privateSides }, id)).toBe(side);
    });
});

describe("the point's scorer", () => {
    const after = (events: readonly StatsEvent[]) => {
        let state = seated();
        for (const event of events)
            state = tallyStats(state.stats, state.count, event);
        return state;
    };

    it.each([
        {
            name: "a player's own touch credits the player",
            events: [touch("Ada", Side.Orange)],
            scorer: "Ada",
        },
        {
            name: "an idle car's touch leaves the side's last driver credited",
            events: [touch("Ada", Side.Orange), touch("", Side.Orange)],
            scorer: "Ada",
        },
        {
            name: "a side no driver touched credits no one",
            events: [touch("", Side.Orange)],
            scorer: "",
        },
    ])("$name", ({ events, scorer }) => {
        const { stats, count } = after(events);
        expect(
            readPointCredit({ stats, count, side: Side.Orange }).playerId,
        ).toBe(scorer);
    });

    it("credits a bot's row to no player", () => {
        const { stats, count } = after([
            touch("Cy", Side.Blue),
            touch("Dee", Side.Blue),
        ]);
        expect(
            readPointCredit({ stats, count, side: Side.Blue }).playerId,
        ).toBe("");
    });

    it("reads a player's id from a row on either side", () => {
        const id = readRowId("player-7", Side.Blue);
        let state = tallyStats(newMatchStats(), idleStatsCount, {
            kind: "seat",
            id,
            name: "Seven",
            side: Side.Blue,
            isBot: false,
        });
        state = tallyStats(state.stats, state.count, touch(id, Side.Blue));
        expect(readPointCredit({ ...state, side: Side.Blue }).playerId).toBe(
            "player-7",
        );
    });
});

describe("the point's scorer's name", () => {
    const after = (events: readonly StatsEvent[]) => {
        let state = seated();
        for (const event of events)
            state = tallyStats(state.stats, state.count, event);
        return state;
    };

    it.each([
        {
            name: "a player's touch names the player",
            events: [touch("Ada", Side.Orange)],
            side: Side.Orange,
            shown: "Ada",
        },
        {
            name: "a bot's touch names the bot",
            events: [touch("Cy", Side.Blue), touch("Dee", Side.Blue)],
            side: Side.Blue,
            shown: "Dee",
        },
        {
            name: "a side no driver touched names no one",
            events: [touch("Ada", Side.Orange)],
            side: Side.Blue,
            shown: "",
        },
    ])("$name", ({ events, side, shown }) => {
        const { stats, count } = after(events);
        expect(readPointCredit({ stats, count, side }).name).toBe(shown);
    });

    it("names a bot without its tag", () => {
        let state = tallyStats(newMatchStats(), idleStatsCount, {
            kind: "seat",
            id: "bot:blue:1",
            name: "Kai (bot)",
            side: Side.Blue,
            isBot: true,
        });
        state = tallyStats(
            state.stats,
            state.count,
            touch("bot:blue:1", Side.Blue),
        );
        expect(readPointCredit({ ...state, side: Side.Blue }).name).toBe("Kai");
    });
});

describe("readMatchName", () => {
    //  A match names a bot as a player, with no bot words, and keeps a
    //  player's own name whole.
    it.each([
        ["a player", "Ari", false, "Ari"],
        ["a bot", "Kai (bot)", true, "Kai"],
        ["a bot in capitals", "NOA (BOT)", true, "NOA"],
        ["a player who typed the tag", "Ada (bot)", false, "Ada (bot)"],
        [
            "a name with brackets inside",
            "Max (the bot) Jr",
            true,
            "Max (the bot) Jr",
        ],
    ])("%s", (_, name, isBot, shown) => {
        expect(readMatchName(name, isBot)).toBe(shown);
    });
});
