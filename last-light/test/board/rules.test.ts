// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    BoardColumn,
    composeBoard,
    readNamedCount,
    type BoardEntry,
} from "../../src/board/rules";

/** A player's entry: each column's value, reached at `atSeconds`. */
function entry(
    account: string,
    values: Partial<Record<BoardColumn, number>>,
    atSeconds: Partial<Record<BoardColumn, number>> = {},
): BoardEntry {
    const column = (name: BoardColumn) => ({
        value: values[name] ?? 0,
        reachedAtSeconds: atSeconds[name] ?? 0,
    });
    return {
        account,
        tally: {
            [BoardColumn.Damage]: column(BoardColumn.Damage),
            [BoardColumn.Embers]: column(BoardColumn.Embers),
            [BoardColumn.Revives]: column(BoardColumn.Revives),
        },
    };
}

/** `count` players, the first doing the most damage. */
const crowd = (count: number) =>
    Array.from({ length: count }, (_, index) =>
        entry(`p${index}`, {
            [BoardColumn.Damage]: 1000 - index,
            [BoardColumn.Embers]: 1 + index,
            [BoardColumn.Revives]: 1,
        }),
    );

const namedIn = (board: ReturnType<typeof composeBoard>, column: BoardColumn) =>
    board.columns
        .find((each) => each.column === column)
        ?.lines.map((line) => line.account);

describe("who the board names", () => {
    it("names everyone at 8 or fewer, the top 8 above, the top 10 from 80", () => {
        expect(readNamedCount(3)).toBe(3);
        expect(readNamedCount(8)).toBe(8);
        expect(readNamedCount(9)).toBe(8);
        expect(readNamedCount(79)).toBe(8);
        expect(readNamedCount(80)).toBe(10);
        expect(readNamedCount(100)).toBe(10);
    });

    it("names all 8 players of 8 in each column", () => {
        const board = composeBoard(crowd(8));
        for (const column of Object.values(BoardColumn))
            expect(namedIn(board, column)).toHaveLength(8);
    });

    it("names the top 8 of 9, and every one of the 9 reads a rank", () => {
        const players = crowd(9);
        const board = composeBoard(players);
        expect(namedIn(board, BoardColumn.Damage)).toEqual([
            "p0",
            "p1",
            "p2",
            "p3",
            "p4",
            "p5",
            "p6",
            "p7",
        ]);
        expect(namedIn(board, BoardColumn.Embers)?.[0]).toBe("p8");
        expect(board.rankings.get("p8")?.[BoardColumn.Damage]).toEqual({
            rank: 9,
            value: 992,
        });
    });

    it("names the top 10 of 80", () => {
        const board = composeBoard(crowd(80));
        expect(namedIn(board, BoardColumn.Damage)).toHaveLength(10);
        expect(board.rankings.get("p79")?.[BoardColumn.Damage].rank).toBe(80);
    });
});

describe("ties and zero", () => {
    it("gives a tie to the player who reached the value first", () => {
        const board = composeBoard([
            entry(
                "late",
                { [BoardColumn.Damage]: 300 },
                { [BoardColumn.Damage]: 50 },
            ),
            entry(
                "early",
                { [BoardColumn.Damage]: 300 },
                { [BoardColumn.Damage]: 20 },
            ),
        ]);
        expect(namedIn(board, BoardColumn.Damage)).toEqual(["early", "late"]);
        expect(board.rankings.get("late")?.[BoardColumn.Damage].rank).toBe(2);
    });

    it("names nobody in a column whose best value is zero", () => {
        const board = composeBoard([
            entry("a", { [BoardColumn.Damage]: 40 }),
            entry("b", { [BoardColumn.Damage]: 10 }),
        ]);
        expect(namedIn(board, BoardColumn.Revives)).toEqual([]);
        expect(board.rankings.get("a")?.[BoardColumn.Revives]).toEqual({
            rank: 0,
            value: 0,
        });
    });

    it("names a player at zero after the rest in a column others lead, in the fight's order", () => {
        const board = composeBoard([
            entry("c", {}, { [BoardColumn.Embers]: 1 }),
            entry("a", { [BoardColumn.Embers]: 4 }),
            entry("b", {}),
        ]);
        expect(namedIn(board, BoardColumn.Embers)).toEqual(["a", "c", "b"]);
        expect(board.rankings.get("b")?.[BoardColumn.Embers]).toEqual({
            rank: 3,
            value: 0,
        });
    });

    it("names a player at zero last among 9, past the top 8", () => {
        const players = crowd(9);
        players[0] = entry("p0", { [BoardColumn.Damage]: 0 });
        const board = composeBoard(players);
        expect(namedIn(board, BoardColumn.Damage)).not.toContain("p0");
        expect(board.rankings.get("p0")?.[BoardColumn.Damage].rank).toBe(9);
    });
});
