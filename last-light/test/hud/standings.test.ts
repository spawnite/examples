// @vitest-environment node
import { describe, expect, it } from "vitest";
import { BoardColumn } from "../../src/board/rules";
import { BoardFight, type BoardResults } from "../../src/board/traits";
import { composeStandings, readPlace } from "../../src/hud/standings";

//  The standings an end screen draws from a fight's board: the player's
//  own three numbers, and the columns once two or more were counted.

const results = (
    counted: number,
    lines: Partial<Record<BoardColumn, [string, number][]>>,
): BoardResults => ({
    fight: BoardFight.Pine,
    end: "held",
    seconds: 159,
    counted,
    columns: [BoardColumn.Damage, BoardColumn.Embers, BoardColumn.Revives].map(
        (column) => ({
            column,
            lines: (lines[column] ?? []).map(([name, value]) => ({
                name,
                value,
            })),
        }),
    ),
});

const own = (damage: [number, number], embers: [number, number]) => [
    { column: BoardColumn.Damage, rank: damage[0], value: damage[1] },
    { column: BoardColumn.Embers, rank: embers[0], value: embers[1] },
    { column: BoardColumn.Revives, rank: 0, value: 0 },
];

describe("the standings", () => {
    it("names a place among two or more, and none alone or at nothing", () => {
        expect(readPlace(2, 80)).toBe("2nd of 80");
        expect(readPlace(1, 1)).toBe("");
        expect(readPlace(0, 8)).toBe("");
    });

    it("gives a player alone their own numbers and no columns", () => {
        const standings = composeStandings(
            results(1, { [BoardColumn.Damage]: [["Rowan", 570]] }),
            own([1, 570], [0, 0]),
        );
        expect(standings?.columns).toBeNull();
        expect(standings?.numbers).toEqual([
            {
                column: BoardColumn.Damage,
                title: "Damage",
                value: 570,
                place: "",
            },
            {
                column: BoardColumn.Embers,
                title: "Flame restored",
                value: 0,
                place: "",
            },
            {
                column: BoardColumn.Revives,
                title: "Revives",
                value: 0,
                place: "",
            },
        ]);
    });

    it("ranks each column with the player's own line as You, and pins a place past the named lines at the column's foot", () => {
        const standings = composeStandings(
            results(12, {
                [BoardColumn.Damage]: [
                    ["Ada", 900],
                    ["Rowan", 640],
                ],
                [BoardColumn.Embers]: [
                    ["Ada", 6],
                    ["Ben", 4],
                ],
            }),
            own([2, 640], [9, 1]),
        );
        const [damage, embers, revives] = standings?.columns ?? [];
        expect(damage.lines).toEqual([
            { rank: 1, name: "Ada", value: 900, isOwn: false },
            { rank: 2, name: "You", value: 640, isOwn: true },
        ]);
        expect(damage.pinned).toBeNull();
        expect(embers.pinned).toEqual({
            rank: 9,
            name: "You",
            value: 1,
            isOwn: true,
        });
        expect(revives.lines).toEqual([]);
        expect(standings?.numbers[0].place).toBe("2nd of 12");
    });

    it("shows nothing for a fight nobody scored in", () => {
        expect(composeStandings(results(3, {}), own([0, 0], [0, 0]))).toBe(
            null,
        );
        expect(composeStandings(null, [])).toBe(null);
    });

    it("names a player who left in the board's words", () => {
        const standings = composeStandings(
            results(2, { [BoardColumn.Damage]: [["", 300]] }),
            own([0, 0], [0, 0]),
        );
        expect(standings?.columns?.[0].lines[0].name).toBe("A player who left");
    });
});
