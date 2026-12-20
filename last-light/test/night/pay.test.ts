// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    readLeftLevel,
    readNightReturns,
    readNightShare,
} from "../../src/night/pay";
import {
    NightOutcome,
    NightRole,
    type NightRecordFields,
} from "../../src/night/record";
import { Material } from "../../src/gathering/resources";
import { readStakeBack } from "../../src/night/rest";

//  What a night paid each player on its list, as one decision: the
//  settlement pays by it and the player's card reads it.

const stake = { ember: 25, [Material.Wood]: 20 };
const rise: NightRecordFields = {
    id: "7@1.0,2.0#3.000",
    isRise: true,
    isOpen: true,
    pot: 61,
    list: [
        { account: "ada", role: NightRole.Member },
        { account: "ben", role: NightRole.Member },
        { account: "cy", role: NightRole.Helper },
    ],
    staker: "ada",
    stake,
    deposits: [],
    sources: [],
    boostEmbers: 0,
    outcome: NightOutcome.Running,
};
const replay: NightRecordFields = { ...rise, isRise: false, stake: {} };

describe("a player's part of a night", () => {
    it.each([
        //  The staker, another member and a helper: the pot, then what
        //  came back of the stake.
        ["a held rise", rise, NightOutcome.Held, [61, 61, 15], {}],
        ["a held replay", replay, NightOutcome.Held, [30, 30, 7], {}],
        [
            "a lost rise",
            rise,
            NightOutcome.Lost,
            [61, 61, 15],
            readStakeBack(stake),
        ],
        [
            "an interrupted rise",
            rise,
            NightOutcome.Interrupted,
            [0, 0, 0],
            stake,
        ],
        ["a rise still running", rise, NightOutcome.Running, [0, 0, 0], stake],
    ] as const)("on %s", (_, record, outcome, pots, back) => {
        const parts = ["ada", "ben", "cy"].map((account) =>
            readNightShare(record, outcome, account),
        );
        expect(parts.map((part) => part?.pot)).toEqual(pots);
        expect(parts.map((part) => part?.stakeBack)).toEqual([back, {}, {}]);
        //  The stake is its ringer's alone.
        expect(parts.map((part) => part?.stake)).toEqual([
            record.stake,
            {},
            {},
        ]);
        expect(parts.map((part) => part?.role)).toEqual([
            NightRole.Member,
            NightRole.Member,
            NightRole.Helper,
        ]);
        expect(parts[0]).toMatchObject({
            night: record.id,
            isRise: record.isRise,
            outcome,
        });
    });

    it("gives each player who put something in their own share back, and shows their own alone", () => {
        //  The design page's worked loss, and a helper who put in 7.
        const staked: NightRecordFields = {
            ...rise,
            stake: { ember: 45, sulfur: 12 },
            deposits: [
                { account: "ada", embers: 23 },
                { account: "ben", embers: 15 },
                { account: "cy", embers: 7 },
            ],
            sources: [{ material: Material.Sulfur, count: 12, from: "ben" }],
        };
        const read = (outcome: NightOutcome) =>
            ["ada", "ben", "cy"].map((account) => {
                const part = readNightShare(staked, outcome, account);
                return [part?.stake, part?.stakeBack];
            });
        expect(read(NightOutcome.Lost)).toEqual([
            [{ ember: 23 }, { ember: 21 }],
            [
                { ember: 15, sulfur: 12 },
                { ember: 13, sulfur: 10 },
            ],
            [{ ember: 7 }, { ember: 6 }],
        ]);
        expect(read(NightOutcome.Held).map(([, back]) => back)).toEqual([
            {},
            {},
            {},
        ]);
        expect(read(NightOutcome.Interrupted)).toEqual([
            [{ ember: 23 }, { ember: 23 }],
            [
                { ember: 15, sulfur: 12 },
                { ember: 15, sulfur: 12 },
            ],
            [{ ember: 7 }, { ember: 7 }],
        ]);
        //  A player who put in and is off the list by the end is still owed.
        expect(readNightReturns(staked, NightOutcome.Lost)).toEqual(
            new Map([
                ["ada", { ember: 21 }],
                ["ben", { ember: 13, sulfur: 10 }],
                ["cy", { ember: 6 }],
            ]),
        );
    });

    it("spends the boost on a held and a lost night, and gives it back with the stake on an interrupted one", () => {
        //  A stake of 45 embers and a boost of 9, from 30 and 24.
        const boosted: NightRecordFields = {
            ...rise,
            stake: { ember: 45 },
            boostEmbers: 9,
            deposits: [
                { account: "ada", embers: 30 },
                { account: "ben", embers: 24 },
            ],
        };
        const back = (record: NightRecordFields, outcome: NightOutcome) =>
            readNightReturns(record, outcome);
        expect(back(boosted, NightOutcome.Held)).toEqual(new Map());
        //  The loss keeps 5 of the stake and the whole boost: 40 back.
        expect(back(boosted, NightOutcome.Lost)).toEqual(
            new Map([
                ["ada", { ember: 22 }],
                ["ben", { ember: 18 }],
            ]),
        );
        expect(back(boosted, NightOutcome.Interrupted)).toEqual(
            new Map([
                ["ada", { ember: 30 }],
                ["ben", { ember: 24 }],
            ]),
        );
        //  A replay stakes nothing: its boost alone is spent or given back.
        const replayed: NightRecordFields = {
            ...boosted,
            isRise: false,
            stake: {},
            deposits: [{ account: "ada", embers: 9 }],
        };
        expect(back(replayed, NightOutcome.Held)).toEqual(new Map());
        expect(back(replayed, NightOutcome.Lost)).toEqual(new Map());
        expect(back(replayed, NightOutcome.Interrupted)).toEqual(
            new Map([["ada", { ember: 9 }]]),
        );
    });

    it.each([
        //  A held rise raised the lantern to its level, a rise that did not
        //  hold left it a level under, and a replay is of the group's own
        //  level, which no end moves.
        [true, NightOutcome.Held, 7],
        [true, NightOutcome.Lost, 6],
        [true, NightOutcome.Interrupted, 6],
        [false, NightOutcome.Held, 7],
        [false, NightOutcome.Lost, 7],
        [false, NightOutcome.Interrupted, 7],
    ] as const)(
        "leaves a night to 7 with rise %s, ended %s, at level %i",
        (isRise, outcome, level) => {
            expect(readLeftLevel({ isRise, outcome }, 7)).toBe(level);
        },
    );

    it("is none for a player off its list, the host's group or not", () => {
        expect(readNightShare(rise, NightOutcome.Held, "dee")).toBeNull();
    });
});
