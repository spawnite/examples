// @vitest-environment node
import { describe, expect, it } from "vitest";
import { BoardColumn } from "../../src/board/rules";
import { NightRole } from "../../src/night/record";
import type { NightResultRecord } from "../../src/night/result";
import {
    composePinePlate,
    composeResultPlate,
    formatTotal,
    readOpenedGives,
    TotalFormat,
} from "../../src/hud/resultPlate";
import { BoardFight } from "../../src/board/traits";
import { CacheShare } from "../../src/pine/pay";
import { pineWaves } from "../../src/pine/rules";
import { HealItem } from "../../src/deep/heals";
import { Material } from "../../src/gathering/resources";
import { PayTier } from "../../src/landmarks/pay";
import { LadderGift, readLadderRows } from "../../src/lantern/ladderRows";

//  The night's result plate: the list ranked by creatures downed with the
//  local player's row marked, each row's share of the pot, the four
//  totals, and the cards of what a raised level opens.

const row = (
    account: string,
    name: string,
    creatures: number,
    role = NightRole.Member,
) => ({
    account,
    name,
    role,
    creatures,
    damage: creatures * 30,
    flame: creatures % 4,
    revives: 0,
    leads: account === "ada" ? [BoardColumn.Damage] : [],
});

const result: NightResultRecord = {
    rows: [
        row("ivo", "Ivo", 18),
        row("ada", "Ada", 31),
        row("mara", "Mara", 27),
        row("cy", "", 2, NightRole.Helper),
    ],
    wavesHeld: 4,
    waves: 4,
    kills: 78,
    lowestFlame: 0.412,
    seconds: 408,
    potEach: 57,
};

const gives = [{ key: LadderGift.Light, name: "Wider light", figure: "17 m" }];

describe("the night's result plate", () => {
    it("ranks the list by creatures, names and marks the local player's row, and pays each row its role's share", () => {
        const plate = composeResultPlate(result, {
            account: "mara",
            isHeld: true,
            ownPot: 57,
            gives,
        });
        expect(plate.rows).toEqual([
            {
                rank: 1,
                name: "Ada",
                isOwn: false,
                creatures: 31,
                damage: 930,
                flame: 3,
                revives: 0,
                leads: [BoardColumn.Damage],
                pot: 57,
            },
            {
                rank: 2,
                name: "You",
                isOwn: true,
                creatures: 27,
                damage: 810,
                flame: 3,
                revives: 0,
                leads: [],
                pot: 57,
            },
            {
                rank: 3,
                name: "Ivo",
                isOwn: false,
                creatures: 18,
                damage: 540,
                flame: 2,
                revives: 0,
                leads: [],
                pot: 57,
            },
            {
                rank: 4,
                name: "A player who left",
                isOwn: false,
                creatures: 2,
                damage: 60,
                flame: 2,
                revives: 0,
                leads: [],
                pot: 14,
            },
        ]);
        expect(plate.totals).toEqual([
            {
                label: "Waves held",
                value: "4 / 4",
                count: 4,
                format: TotalFormat.Plain,
                of: 4,
            },
            {
                label: "Creatures downed",
                value: "78",
                count: 78,
                format: TotalFormat.Plain,
            },
            {
                label: "Lowest flame",
                value: "41%",
                count: 41,
                format: TotalFormat.Percent,
            },
            {
                label: "Time",
                value: "6:48",
                count: 408,
                format: TotalFormat.Clock,
            },
        ]);
        //  Each total reads its own value at its whole count.
        for (const total of plate.totals)
            expect(formatTotal(total, total.count)).toBe(total.value);
        expect(plate.unlocks).toEqual(gives);
        expect(plate.own).toBeNull();
    });

    it("gives a player alone their own three numbers in place of a list of one", () => {
        const plate = composeResultPlate(
            { ...result, rows: [row("mara", "Mara", 27)] },
            { account: "mara", isHeld: true, ownPot: 57, gives: [] },
        );
        expect(plate.own).toEqual([
            {
                column: BoardColumn.Damage,
                title: "Damage",
                value: 810,
                place: "",
            },
            {
                column: BoardColumn.Embers,
                title: "Embers picked up",
                value: 3,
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

    it("pays no row from the pot on a lost night, and opens nothing", () => {
        const plate = composeResultPlate(
            { ...result, wavesHeld: 2, potEach: 0, lowestFlame: 0 },
            { account: "ada", isHeld: false, ownPot: 57, gives: [] },
        );
        expect(plate.rows.map(({ pot }) => pot)).toEqual([
            null,
            null,
            null,
            null,
        ]);
        expect(plate.totals[0]).toMatchObject({
            label: "Waves held",
            value: "2 / 4",
        });
        expect(plate.totals[2]).toMatchObject({
            label: "Lowest flame",
            value: "0%",
        });
        expect(plate.unlocks).toEqual([]);
    });

    it("takes the local player's own pay as the room sent it", () => {
        const plate = composeResultPlate(result, {
            account: "cy",
            isHeld: true,
            ownPot: 15,
            gives: [],
        });
        expect(plate.rows.find(({ isOwn }) => isOwn)?.pot).toBe(15);
    });
    it.each([
        {
            name: "a held rise to level 5",
            isRising: true,
            groupLevel: 5,
            opens: true,
        },
        {
            name: "a replay at level 5",
            isRising: false,
            groupLevel: 5,
            opens: false,
        },
        {
            name: "a rise the group's level has not reached",
            isRising: true,
            groupLevel: 4,
            opens: false,
        },
    ])(
        "opens the level's gifts on $name alone",
        ({ isRising, groupLevel, opens }) => {
            expect(readOpenedGives({ isRising, level: 5 }, groupLevel)).toEqual(
                opens ? readLadderRows(5)[4]?.gives : [],
            );
        },
    );

    it("reads a total part way through its count in its own form, the waves against the night's count", () => {
        const [waves, creatures, flame, time] = composeResultPlate(result, {
            account: "mara",
            isHeld: true,
            ownPot: 57,
            gives,
        }).totals;
        expect(formatTotal(waves, 2)).toBe("2 / 4");
        expect(formatTotal(creatures, 39)).toBe("39");
        expect(formatTotal(flame, 20)).toBe("20%");
        expect(formatTotal(time, 75)).toBe("1:15");
    });
});

describe("the Pine's result plate", () => {
    const board = (counted: number) => ({
        results: {
            fight: BoardFight.Pine,
            end: "held",
            seconds: 612,
            counted,
            columns: [
                {
                    column: BoardColumn.Damage,
                    lines: [
                        { name: "Ada", value: 900 },
                        { name: "Rowan", value: 570 },
                    ],
                },
                { column: BoardColumn.Embers, lines: [] },
                { column: BoardColumn.Revives, lines: [] },
            ],
        },
        own: [
            { column: BoardColumn.Damage, rank: 2, value: 570 },
            { column: BoardColumn.Embers, rank: 0, value: 0 },
            { column: BoardColumn.Revives, rank: 0, value: 0 },
        ],
        share: CacheShare.Half,
        stashed: [{ item: HealItem.Bandage, count: 2 }],
    });
    const totals = (plate: ReturnType<typeof composePinePlate>) =>
        plate.totals.map(({ label, value }) => `${label}: ${value}`);

    it("totals a win's waves, creatures, keepers and time, ranks its columns and pays its cache and roll", () => {
        const plate = composePinePlate({
            isHeld: true,
            endedAtSeconds: 100,
            tally: { wavesCleared: 4, kills: 212, seconds: 640 },
            award: {
                embers: 40,
                roll: [
                    { item: Material.Ember, count: 15 },
                    { item: HealItem.Bandage, count: 3 },
                ],
                tier: PayTier.Hoard,
            },
            board: board(14),
            mark: { wins: 3, lastWinAtSeconds: 100, leaders: [] },
            restLine: "",
            markLines: ["Held 3 times, the last on 12 December"],
        });
        expect(plate.rows).toEqual([]);
        expect(plate.own).toBeNull();
        expect(plate.unlocks).toEqual([]);
        expect(totals(plate)).toEqual([
            `Waves held: ${pineWaves} / ${pineWaves}`,
            "Creatures downed: 212",
            "Keepers: 14",
            "Time: 10:40",
        ]);
        expect(plate.pine?.stamp).toEqual({
            icon: "trophy",
            text: "Its 3rd win in this world",
        });
        expect(plate.pine?.standings?.columns).toHaveLength(3);
        expect(plate.pine?.win).toEqual({
            embers: 55,
            items: [{ item: HealItem.Bandage, count: 3 }],
            tier: PayTier.Hoard,
        });
        //  The stamp names the wins, so the lines do not again.
        expect(plate.pine?.lines).toEqual([
            "Your half cache",
            "Your pack was full: 2 bandages went to your stash",
        ]);
    });

    it("stamps no count until the world's mark counts this win", () => {
        const plate = composePinePlate({
            isHeld: true,
            endedAtSeconds: 100,
            tally: { wavesCleared: 4, kills: 212, seconds: 640 },
            mark: { wins: 2, lastWinAtSeconds: 40, leaders: [] },
            restLine: "",
        });
        expect(plate.pine?.stamp).toBeNull();
    });

    it("counts a loss's cleared waves, stamps its bell's rest, keeps the world's wins and reads its keepers from the Pine's own results", () => {
        const results = { ...board(9).results, end: "lost" };
        const plate = composePinePlate({
            isHeld: false,
            endedAtSeconds: 100,
            tally: { wavesCleared: 2, kills: 64, seconds: 300 },
            results,
            restLine: "Its bell rests for 30 minutes.",
            markLines: ["Held 3 times, the last on 12 December"],
        });
        expect(totals(plate)).toEqual([
            `Waves held: 2 / ${pineWaves}`,
            "Creatures downed: 64",
            "Keepers: 9",
            "Time: 5:00",
        ]);
        expect(plate.pine).toEqual({
            stamp: { icon: "timer", text: "Its bell rests for 30 minutes." },
            standings: null,
            win: null,
            lines: ["Held 3 times, the last on 12 December"],
        });
        //  Results the post still holds from an earlier win count nothing.
        expect(
            composePinePlate({
                isHeld: false,
                endedAtSeconds: 100,
                tally: { wavesCleared: 2, kills: 64, seconds: 300 },
                results: board(9).results,
                restLine: "",
            }).totals[2].value,
        ).toBe("0");
    });

    it("reads a player alone's own numbers in place of the columns", () => {
        const plate = composePinePlate({
            isHeld: true,
            endedAtSeconds: 100,
            tally: { wavesCleared: 4, kills: 90, seconds: 0 },
            board: board(1),
            restLine: "",
        });
        expect(plate.pine?.standings?.columns).toBeNull();
        expect(plate.pine?.standings?.numbers).toHaveLength(3);
        //  A tally with no time reads the board's.
        expect(plate.totals.at(-1)?.value).toBe("10:12");
    });
});
