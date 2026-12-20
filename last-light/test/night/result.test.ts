// @vitest-environment node
import { describe, expect, it } from "vitest";
import { NightRole } from "../../src/night/record";
import { BoardColumn } from "../../src/board/rules";
import { composeNightResult, rankResultRows } from "../../src/night/result";

//  The night's result as its plate lists it: one row a listed player, in
//  the list's order, and the night's four totals.

const list = [
    { account: "ada", role: NightRole.Member },
    { account: "ben", role: NightRole.Member },
    { account: "cy", role: NightRole.Helper },
];

const tally = (damage: number, revives: number) => ({
    damage: { value: damage, reachedAtSeconds: 0 },
    embers: { value: 0, reachedAtSeconds: 0 },
    revives: { value: revives, reachedAtSeconds: 0 },
});

describe("the night's result", () => {
    it("lists every listed player with its creatures, damage and revives, and a player the fight never met at none", () => {
        const result = composeNightResult({
            list,
            tally: {
                players: { ben: tally(860.4, 0), ada: tally(1_010, 1) },
                order: ["ada", "ben"],
                kills: { ada: 31, ben: 27, dan: 4 },
                names: { ben: "Ben" },
            },
            names: { ada: "Ada" },
            isHeld: true,
            wavesCleared: 4,
            waves: 4,
            kills: 66,
            lowestFlame: 0.41,
            seconds: 408,
            potEach: 57,
        });
        expect(result.rows).toEqual([
            {
                account: "ada",
                name: "Ada",
                role: NightRole.Member,
                creatures: 31,
                damage: 1_010,
                flame: 0,
                revives: 1,
                leads: [BoardColumn.Damage, BoardColumn.Revives],
            },
            {
                account: "ben",
                name: "Ben",
                role: NightRole.Member,
                creatures: 27,
                damage: 860,
                flame: 0,
                revives: 0,
                leads: [],
            },
            {
                account: "cy",
                name: "",
                role: NightRole.Helper,
                creatures: 0,
                damage: 0,
                flame: 0,
                revives: 0,
                leads: [],
            },
        ]);
        //  Dan downed four and is on no list: the total keeps them.
        expect(result).toMatchObject({
            wavesHeld: 4,
            waves: 4,
            kills: 66,
            lowestFlame: 0.41,
            seconds: 408,
            potEach: 57,
        });
    });

    it("carries each row's embers picked up and the columns it leads as the board ranks them, a tie to who reached it first", () => {
        const column = (value: number, reachedAtSeconds: number) => ({
            value,
            reachedAtSeconds,
        });
        const result = composeNightResult({
            list,
            tally: {
                players: {
                    ada: {
                        damage: column(900, 30),
                        embers: column(4, 50),
                        revives: column(0, 0),
                    },
                    ben: {
                        damage: column(900, 20),
                        embers: column(4, 40),
                        revives: column(1, 60),
                    },
                    cy: {
                        damage: column(100, 10),
                        embers: column(2, 10),
                        revives: column(0, 0),
                    },
                },
                order: ["cy", "ada", "ben"],
                kills: {},
                names: {},
            },
            names: {},
            isHeld: true,
            wavesCleared: 3,
            waves: 3,
            kills: 0,
            lowestFlame: 1,
            seconds: 0,
            potEach: 0,
        });
        expect(
            result.rows.map(({ account, flame, leads }) => ({
                account,
                flame,
                leads,
            })),
        ).toEqual([
            { account: "ada", flame: 4, leads: [] },
            {
                account: "ben",
                flame: 4,
                leads: [
                    BoardColumn.Damage,
                    BoardColumn.Embers,
                    BoardColumn.Revives,
                ],
            },
            { account: "cy", flame: 2, leads: [] },
        ]);
    });

    it.each([
        { name: "held", isHeld: true, wavesCleared: 4, wavesHeld: 4 },
        {
            name: "lost after clearing two",
            isHeld: false,
            wavesCleared: 2,
            wavesHeld: 2,
        },
        {
            name: "lost before its first",
            isHeld: false,
            wavesCleared: 0,
            wavesHeld: 0,
        },
    ])(
        "counts the waves held on a night $name",
        ({ isHeld, wavesCleared, wavesHeld }) => {
            const result = composeNightResult({
                list,
                tally: { players: {}, order: [], kills: {}, names: {} },
                names: {},
                isHeld,
                wavesCleared,
                waves: 4,
                kills: 0,
                lowestFlame: 1,
                seconds: 0,
                potEach: 57,
            });
            expect(result.wavesHeld).toBe(wavesHeld);
            expect(result.potEach).toBe(isHeld ? 57 : 0);
        },
    );

    it("ranks the rows by creatures downed, then damage, then the list's order", () => {
        const row = (account: string, creatures: number, damage: number) => ({
            account,
            name: account,
            role: NightRole.Member,
            creatures,
            damage,
            revives: 0,
        });
        const ranked = rankResultRows([
            row("ada", 18, 590),
            row("ben", 27, 860),
            row("cy", 27, 900),
            row("dan", 18, 590),
        ]);
        expect(ranked.map(({ account }) => account)).toEqual([
            "cy",
            "ben",
            "ada",
            "dan",
        ]);
    });
});
