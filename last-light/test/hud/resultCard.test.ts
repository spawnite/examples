// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    CauseMark,
    composeResultCard,
    ResultTone,
    readAwardCue,
    readPineSettlement,
    takeAwardCue,
    type ResultCard,
    type ResultFacts,
} from "../../src/hud/resultCard";
import { LedgerTone } from "../../src/hud/Card";
import {
    BiteKind,
    SiegeLoss,
    SiegeStage,
    type SiegeEndStage,
} from "../../src/night/siege";
import { readRiseCost } from "../../src/gathering/resources";
import { readKeptStake, readStakeBack } from "../../src/night/rest";
import { PineEnd } from "../../src/pine/eventTrait";
import { CacheShare } from "../../src/pine/pay";
import { BoardColumn } from "../../src/board/rules";
import { BoardFight } from "../../src/board/traits";
import { HealItem } from "../../src/deep/heals";
import { Material } from "../../src/gathering/kinds";
import { PayTier } from "../../src/landmarks/pay";
import type { PineReceipt } from "../../src/pine/receipt";
import { BoostStep } from "../../src/night/boost";

//  The night's result card as data, from a night's end and the facts the
//  page read: what it leads with, its ledger, the loss's cause and fix,
//  and the one action it offers.

const facts: ResultFacts = {
    isOwn: true,
    pot: 0,
    isRising: false,
    isStaked: false,
    level: 2,
    groupLevel: 1,
    isSettled: true,
    restSeconds: 0,
    stake: {},
    back: {},
    lostTo: SiegeLoss.None,
    wave: 2,
    waves: 3,
    bites: {},
    isOwnNight: true,
};

/** `count` bites of a kind that drained `share` of the full flame
 *  each. */
const bit = (count: number, share: number) => ({
    count,
    share: count * share,
});

/** The card for a home night that met `stage`, with `overrides`. */
function readCard(stage: SiegeEndStage, overrides: Partial<ResultFacts> = {}) {
    const card = composeResultCard(
        { kind: "home", stage },
        { ...facts, ...overrides },
    );
    if (!card) throw new Error("No card.");
    return card;
}

/** Each ledger row as its label and its amounts. */
const readLedger = (card: ResultCard) =>
    card.ledger.map(({ label, amounts, sign }) => ({ label, amounts, sign }));

/** A lost or held rise to `level`, staked with the rise's cost, as the
 *  page reads it. */
const staked = (level: number): Partial<ResultFacts> => {
    const stake = readRiseCost(level);
    return {
        isRising: true,
        isStaked: true,
        level,
        groupLevel: level - 1,
        stake,
        back: readStakeBack(stake),
    };
};

describe("the night's result card", () => {
    it("names a lost night's cause with its wave, and one fix for the kind that drained the most flame", () => {
        const card = readCard(SiegeStage.Lost, {
            lostTo: SiegeLoss.Flame,
            wave: 3,
            waves: 4,
            bites: {
                [BiteKind.Hunter]: bit(2, 0.01),
                [BiteKind.Runner]: bit(2, 1 / 3),
                [BiteKind.Heavy]: bit(1, 0.08),
            },
        });
        expect(card.title).toBe("Night lost");
        expect(card.tone).toBe(ResultTone.Lost);
        expect(card.cause?.text).toBe("The flame went out in wave 3 of 4");
        expect(card.fix).toBe("Runners reached it twice. Shoot them first.");
    });

    it("names the flame-biters' fix where their many bites took the most flame", () => {
        const card = readCard(SiegeStage.Lost, {
            lostTo: SiegeLoss.Flame,
            bites: {
                [BiteKind.FlameBiter]: bit(48, 0.48),
                [BiteKind.Runner]: bit(1, 0.33),
            },
        });
        expect(card.fix).toBe(
            "Flame-biters bit it 48 times. Shoot the biters in green coats.",
        );
    });

    it("names no cause and no fix for a night whose lantern went, with flame left", () => {
        const card = composeResultCard(
            { kind: "home", stage: SiegeStage.Lost },
            {
                ...facts,
                lostTo: SiegeLoss.None,
                bites: { [BiteKind.Runner]: { count: 2, share: 0.4 } },
                isOwnNight: true,
            },
        );
        expect(card.cause).toBeUndefined();
        expect(card.fix).toBeUndefined();
    });

    it("ranks the kinds by their share of the flame, so the fix never names the many small bites", () => {
        //  Four hunter blows of 1% against three runner bursts of a third.
        const card = readCard(SiegeStage.Lost, {
            lostTo: SiegeLoss.Runner,
            bites: {
                [BiteKind.Hunter]: bit(4, 0.01),
                [BiteKind.Runner]: bit(3, 1 / 3),
            },
        });
        expect(card.cause?.text).toBe("The flame went out in wave 2 of 3");
        expect(card.fix).toBe("Runners reached it 3 times. Shoot them first.");
    });

    it("names no last blow: a runner's burst that takes the last sliver after heavies took the most leaves the fix to the heavies", () => {
        const card = readCard(SiegeStage.Lost, {
            lostTo: SiegeLoss.Runner,
            bites: {
                [BiteKind.Heavy]: bit(10, 0.08),
                [BiteKind.Runner]: bit(1, 1 / 3),
            },
        });
        expect(card.cause?.text).toBe("The flame went out in wave 2 of 3");
        expect(card.fix).toBe(
            "Heavies struck it 10 times. Shoot them at the light's edge.",
        );
    });

    it("names each kind's own fix, and the flame out or every defender down as the cause", () => {
        const fixOf = (kind: BiteKind, count: number) =>
            readCard(SiegeStage.Lost, {
                lostTo: SiegeLoss.Flame,
                bites: { [kind]: bit(count, 0.05) },
            }).fix;
        expect(fixOf(BiteKind.Heavy, 1)).toBe(
            "Heavies struck it once. Shoot them at the light's edge.",
        );
        expect(fixOf(BiteKind.FlameBiter, 3)).toBe(
            "Flame-biters bit it 3 times. Shoot the biters in green coats.",
        );
        expect(fixOf(BiteKind.Hunter, 4)).toBe(
            "Hunters struck it 4 times. Stay where they can reach you.",
        );
        expect(
            readCard(SiegeStage.Lost, { lostTo: SiegeLoss.Runner }).cause?.text,
        ).toBe("The flame went out in wave 2 of 3");
        const downs = readCard(SiegeStage.Lost, {
            lostTo: SiegeLoss.Downs,
            bites: { [BiteKind.Runner]: bit(5, 0.2) },
        });
        expect(downs.cause?.text).toBe(
            "Everyone was down at once, in wave 2 of 3",
        );
        //  A loss to the downs names the downs' fix, never the bites'.
        expect(downs.fix).toBe(
            "Stay near each other, so one can revive another.",
        );
    });

    it("names a wave's time running out as the cause, with no fix from the bites", () => {
        const card = readCard(SiegeStage.Lost, {
            lostTo: SiegeLoss.Time,
            bites: { [BiteKind.Runner]: bit(5, 0.2) },
        });
        expect(card.cause).toEqual({
            mark: CauseMark.Time,
            text: "Time ran out in wave 2 of 3",
        });
        expect(card.fix).toBeUndefined();
    });

    it("tells a solo lost to the downs of its own second fall, with nobody to stay near", () => {
        //  A solo loses to the downs only once its one get-up is spent.
        const solo = readCard(SiegeStage.Lost, {
            lostTo: SiegeLoss.Downs,
            isSolo: true,
        });
        expect(solo.cause?.text).toBe(
            "You went down again after getting up, in wave 2 of 3",
        );
        expect(solo.fix).toBe(
            "Back away from the crowd before it reaches you.",
        );
        //  A solo's flame loss names the bites as a party's does.
        expect(
            readCard(SiegeStage.Lost, {
                lostTo: SiegeLoss.Runner,
                isSolo: true,
                bites: { [BiteKind.Runner]: bit(4, 1 / 3) },
            }).fix,
        ).toBe("Runners reached it 4 times. Shoot them first.");
    });

    it("gives a bystander the cause and no fix, since the fix teaches the night's own players", () => {
        const card = readCard(SiegeStage.Lost, {
            isOwn: false,
            isOwnNight: false,
            lostTo: SiegeLoss.Flame,
            bites: { [BiteKind.Runner]: bit(3, 1 / 3) },
        });
        expect(card.cause?.text).toBe("The flame went out in wave 2 of 3");
        expect(card.fix).toBeUndefined();
    });

    it("leads a lost staked night with its net, then what was paid and what came back, matching the lantern's window to the unit", () => {
        const card = readCard(SiegeStage.Lost, {
            ...staked(3),
            lostTo: SiegeLoss.Flame,
        });
        const costs = readRiseCost(3);
        expect(readLedger(card)).toEqual([
            {
                label: "Stake lost",
                amounts: readKeptStake(costs),
                sign: "-",
            },
            { label: "The stake", amounts: costs, sign: undefined },
            {
                label: "Stake back",
                amounts: readStakeBack(costs),
                sign: undefined,
            },
        ]);
        expect(card.ledger[0].tone).toBe(LedgerTone.Lead);
        //  Paid less what came back is the net, of every material.
        for (const [material, paid] of Object.entries(costs))
            expect(
                paid - (readStakeBack(costs)[material as Material] ?? 0),
            ).toBe(card.ledger[0].amounts[material as Material]);
        expect(card.headline).toBe("Home lantern stays level 2");
    });

    it("leads a held rise with the level, then the pot won and the stake paid", () => {
        const card = readCard(SiegeStage.Held, {
            ...staked(5),
            groupLevel: 5,
            pot: 100,
        });
        expect(card.title).toBe("Night defended");
        expect(card.tone).toBe(ResultTone.Held);
        expect(card.headline).toBe("Home lantern level 5");
        expect(card.seal).toEqual({ from: 4, level: 5, isRaised: true });
        expect(readLedger(card)).toEqual([
            {
                label: "The night's pot",
                amounts: { ember: 100 },
                sign: "+",
            },
            { label: "The stake", amounts: readRiseCost(5), sign: undefined },
        ]);
        //  Each member wins the pot whole, so the card names no split.
        expect(card.ledgerNote).toBeUndefined();
        expect(card.primary.label).toBe("Continue");
    });

    it("names a lost unstaked night's pot as the share the room sent, a helper's quarter so named", () => {
        const read = (isHelper: boolean, pot = 29) =>
            readCard(SiegeStage.Lost, {
                pot,
                isRising: false,
                isStaked: false,
                isHelper,
            }).ledgerNote;
        expect(read(false)).toBe("The night's pot of 29 embers is lost.");
        expect(read(true)).toBe("Your quarter of the pot, 29 embers, is lost.");
        expect(read(false, 1)).toBe("The night's pot of 1 ember is lost.");
        expect(read(true, 1)).toBe(
            "Your quarter of the pot, 1 ember, is lost.",
        );
    });

    it("leads a held replay with its net, half its pot", () => {
        const card = readCard(SiegeStage.Held, {
            level: 2,
            groupLevel: 2,
            pot: 20,
        });
        expect(card.headline).toBe("Home lantern keeps level 2");
        expect(readLedger(card)).toEqual([
            {
                label: "Half the night's pot",
                amounts: { ember: 20 },
                sign: "+",
            },
        ]);
    });

    describe("a boosted night", () => {
        //  Ada's part of a rise to 5 with the flame's step: the stake's
        //  embers and her 6 of the boost.
        const cost = readRiseCost(5);
        const paid = {
            ...cost,
            [Material.Ember]: (cost[Material.Ember] ?? 0) + 6,
        };
        const boosted = {
            ...staked(5),
            stake: paid,
            boost: BoostStep.Flame,
        };

        it("leads a lost rise with all it cost, the stake's tenth and the boost, as the room paid back", () => {
            const back = readStakeBack(cost);
            const card = readCard(SiegeStage.Lost, {
                ...boosted,
                back,
                lostTo: SiegeLoss.Flame,
            });
            const lost = Object.fromEntries(
                Object.entries(paid).flatMap(([material, count]) => {
                    const left = count - (back[material as Material] ?? 0);
                    return left > 0 ? [[material, left]] : [];
                }),
            );
            expect(readLedger(card)).toEqual([
                { label: "Stake and boost lost", amounts: lost, sign: "-" },
                { label: "Put in", amounts: paid, sign: undefined },
                { label: "Stake back", amounts: back, sign: undefined },
            ]);
            expect(card.ledgerNote).toBe(
                "A tenth of the stake is kept, and the boost is spent.",
            );
        });

        it("names a held night's boost as spent, on a rise and on a replay", () => {
            const rise = readCard(SiegeStage.Held, {
                ...boosted,
                groupLevel: 5,
                pot: 57,
            });
            expect(readLedger(rise)[1]).toEqual({
                label: "Stake and boost",
                amounts: paid,
                sign: undefined,
            });
            const replay = readCard(SiegeStage.Held, {
                level: 4,
                groupLevel: 4,
                pot: 22,
                isStaked: true,
                stake: { [Material.Ember]: 3 },
                boost: BoostStep.Flame,
            });
            expect(readLedger(replay)).toEqual([
                {
                    label: "Half the night's pot",
                    amounts: { ember: 22 },
                    sign: "+",
                },
                {
                    label: "The boost",
                    amounts: { [Material.Ember]: 3 },
                    sign: undefined,
                },
            ]);
        });

        it("gives the boost back with the stake on a night that ended unfinished", () => {
            const card = readCard(SiegeStage.Retreat, {
                ...boosted,
                back: paid,
            });
            expect(readLedger(card)).toEqual([
                {
                    label: "Stake and boost back",
                    amounts: paid,
                    sign: undefined,
                },
            ]);
        });
    });

    it("names no rise before the settlement raised the level", () => {
        const card = readCard(SiegeStage.Held, {
            ...staked(3),
            groupLevel: 2,
            isSettled: false,
        });
        expect(card.headline).toBe("Home lantern keeps level 2");
        expect(card.seal.isRaised).toBe(false);
    });

    it("names the bell's rest after a lost night from level 4, and goes back to the lantern", () => {
        const card = readCard(SiegeStage.Lost, {
            ...staked(4),
            restSeconds: 300,
            lostTo: SiegeLoss.Flame,
        });
        expect(card.rest).toEqual({ seconds: 300 });
        expect(card.primary).toEqual({ label: "Back to the lantern" });
    });

    it("tells a helper whose lantern it was", () => {
        const card = readCard(SiegeStage.Lost, {
            isOwn: false,
            lostTo: SiegeLoss.Flame,
        });
        expect(card.headline).toBe("Their lantern stays level 1");
    });

    it("names no next step on any card, so Continue is the card's one ask", () => {
        const cards = [
            readCard(SiegeStage.Held, { groupLevel: 2 }),
            readCard(SiegeStage.Lost, {
                ...staked(4),
                restSeconds: 300,
                lostTo: SiegeLoss.Flame,
            }),
            readCard(SiegeStage.Lost, {
                isFixture: true,
                lostTo: SiegeLoss.Flame,
            }),
        ];
        for (const card of cards) expect(card).not.toHaveProperty("next");
    });

    it("folds what the night's drop paid into the pot's one package, on a rise and on a replay, with no row of its own", () => {
        const lead = (facts: Partial<ResultFacts>) => {
            const ledger = readLedger(readCard(SiegeStage.Held, facts));
            expect(ledger.map(({ label }) => label)).not.toContain(
                "First hold's find",
            );
            return ledger[0];
        };
        const firstNight = {
            isRising: true,
            level: 2,
            groupLevel: 2,
            pot: 34,
        };
        expect(lead({ ...firstNight, find: { ember: 2, sulfur: 4 } })).toEqual({
            label: "The night's pot and first hold's find",
            amounts: { ember: 36, sulfur: 4 },
            sign: "+",
        });
        //  A helper's quarter holds the find the same way.
        expect(
            lead({ ...firstNight, isHelper: true, find: { ember: 2 } }),
        ).toEqual({
            label: "Your quarter of the pot and first hold's find",
            amounts: { ember: 36 },
            sign: "+",
        });
        //  A level whose drop paid the player before: the pot alone.
        expect(lead(firstNight)).toEqual({
            label: "The night's pot",
            amounts: { ember: 34 },
            sign: "+",
        });
        expect(lead({ ...firstNight, find: {} })?.amounts).toEqual({
            ember: 34,
        });
        //  A member's first hold of a level on a replay is paid it too.
        expect(
            lead({ level: 4, groupLevel: 4, pot: 22, find: { ember: 7 } }),
        ).toEqual({
            label: "Half the night's pot and first hold's find",
            amounts: { ember: 29 },
            sign: "+",
        });
    });

    it("names a held rise's whole pot and no stake back, though the level is not raised yet", () => {
        const card = readCard(SiegeStage.Held, {
            ...staked(3),
            groupLevel: 2,
            isSettled: true,
            pot: 30,
        });
        expect(readLedger(card)).toEqual([
            { label: "The night's pot", amounts: { ember: 30 }, sign: "+" },
        ]);
    });

    it("gives the stake back on a night that ended unfinished, and no pot", () => {
        const card = readCard(SiegeStage.Retreat, { ...staked(3), pot: 0 });
        expect(card.title).toBe("The night ended unfinished");
        expect(readLedger(card)).toEqual([
            { label: "Stake back", amounts: readRiseCost(3), sign: undefined },
        ]);
    });

    it("names a helper's quarter of a held night's pot, and no stake", () => {
        const card = readCard(SiegeStage.Held, {
            ...staked(3),
            isStaked: false,
            isHelper: true,
            groupLevel: 3,
            isSettled: true,
            pot: 7,
        });
        expect(readLedger(card)).toEqual([
            {
                label: "Your quarter of the pot",
                amounts: { ember: 7 },
                sign: "+",
            },
        ]);
    });

    it.each([
        [false, "The Pine's flame fell"],
        [true, "The Pine's time ran out"],
    ])(
        "names the Pine's loss when the clock ran out: %s",
        (isTimedOut, title) => {
            const card = composeResultCard(
                { kind: "pine", end: PineEnd.Lost, isTimedOut },
                facts,
            );
            expect(card?.title).toBe(title);
            expect(card?.primary.label).toBe("Continue");
        },
    );
});

describe("the Pine's award cue", () => {
    const award = (
        tier: PayTier | "",
        roll = [{ item: "bandage", count: 2 }],
    ) => ({
        embers: 45,
        roll,
        tier,
    });

    it("marks the award line with its roll's tier", () => {
        const card = composeResultCard(
            { kind: "pine", end: PineEnd.Held },
            { ...facts, pineAward: award(PayTier.Hoard) },
        );
        expect(card.award).toEqual({
            text: "You earned 45 embers and 2 bandages.",
            tier: PayTier.Hoard,
        });
    });

    it("names the local player's own embers and roll on the Pine's card, and no spark or gather", () => {
        const pine = (end: PineEnd, overrides: Partial<ResultFacts> = {}) =>
            composeResultCard(
                { kind: "pine", end },
                { ...facts, ...overrides },
            );
        const paid = pine(PineEnd.Held, {
            pineAward: {
                embers: 45,
                roll: [{ item: HealItem.Bandage, count: 2 }],
            },
        });
        expect(paid.title).toBe("The Pine held");
        //  The pay takes the place of the board's line.
        expect(paid.detail).toBeUndefined();
        expect(paid.award?.text).toBe("You earned 45 embers and 2 bandages.");
        expect(paid.ledgerNote).toBeUndefined();
        expect(
            pine(PineEnd.Held, {
                pineAward: {
                    embers: 90,
                    roll: [{ item: Material.Ember, count: 45 }],
                },
            }).award?.text,
        ).toBe("You earned 90 embers and 45 embers more.");
        expect(
            pine(PineEnd.Held, {
                pineAward: {
                    embers: 45,
                    roll: [{ item: HealItem.Bandage, count: 2 }],
                    waiting: [{ item: HealItem.Bandage, count: 2 }],
                },
            }).award?.text,
        ).toBe(
            "You earned 45 embers and 2 bandages. Waiting for room in your pack: 2 bandages.",
        );
        //  A full pack names the embers that wait, too.
        expect(
            pine(PineEnd.Held, {
                pineAward: {
                    embers: 45,
                    roll: [{ item: Material.Ember, count: 23 }],
                    waiting: [{ item: Material.Ember, count: 68 }],
                },
            }).award?.text,
        ).toBe(
            "You earned 45 embers and 23 embers more. Waiting for room in your pack: 68 embers.",
        );
        //  Before the settlement reaches the page, or for a player it
        //  did not pay, no amount is promised.
        for (const unpaid of [
            pine(PineEnd.Held),
            pine(PineEnd.Held, { pineAward: { embers: 0, roll: [] } }),
        ]) {
            //  No board follows the card, so none is named.
            expect(unpaid.detail).toBeUndefined();
            expect(unpaid.award).toBeUndefined();
        }
        const lost = pine(PineEnd.Lost, {
            pineAward: { embers: 9, roll: [] },
        });
        expect(lost.detail).toBe("Its bell rests for 30 minutes.");
        expect(lost.award).toEqual({ text: "You earned 9 embers." });
        for (const end of [PineEnd.Held, PineEnd.Lost]) {
            const card = pine(end);
            for (const text of [card.detail, card.award?.text, card.ledgerNote])
                expect(text ?? "").not.toMatch(/spark|gather|minute of/i);
        }
    });

    it("holds the Pine's own board: the standings, the cache's share, the stash and the mark", () => {
        const pineMark = {
            wins: 3,
            lastWinAtSeconds: 1_764_600_000,
            leaders: [{ column: BoardColumn.Damage, name: "Ada" }],
        };
        const pine = (end: PineEnd, pineBoard?: ResultFacts["pineBoard"]) =>
            composeResultCard(
                { kind: "pine", end },
                { ...facts, ...(pineBoard && { pineBoard }), pineMark },
            );
        const board = (
            share: CacheShare | "",
        ): NonNullable<ResultFacts["pineBoard"]> => ({
            results: {
                fight: BoardFight.Pine,
                end: PineEnd.Held,
                seconds: 159,
                counted: 2,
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
            share,
            stashed: [{ item: HealItem.Bandage, count: 2 }],
        });
        const held = pine(PineEnd.Held, board(CacheShare.Half));
        expect(held.standings?.columns?.[0].lines[1]).toMatchObject({
            name: "You",
            isOwn: true,
        });
        expect(held.standings?.numbers[0].place).toBe("2nd of 2");
        expect(held.shareLine).toBe("Your half cache");
        expect(held.stashedLine).toBe(
            "Your pack was full: 2 bandages went to your stash",
        );
        //  A win's leaders are this fight's, whom the columns name.
        expect(held.markLines).toHaveLength(1);
        expect(held.markLines?.[0]).toMatch(/^Held 3 times, the last on /);
        //  A full cache needs no line beyond the pay.
        expect(pine(PineEnd.Held, board(CacheShare.Full)).shareLine).toBe(
            undefined,
        );
        expect(pine(PineEnd.Lost, board(CacheShare.Loss)).markLines).toEqual([
            expect.stringMatching(/^Held 3 times, the last on /),
            "Last win's leaders: Ada in damage",
        ]);
        //  A player it did not count has no board but the world's mark,
        //  and a win's leaders, whom no standings name.
        for (const end of [PineEnd.Held, PineEnd.Lost]) {
            const uncounted = pine(end);
            expect(uncounted.standings).toBeUndefined();
            expect(uncounted.markLines).toEqual([
                expect.stringMatching(/^Held 3 times, the last on /),
                "Last win's leaders: Ada in damage",
            ]);
        }
        //  A home night's card holds none of it.
        const home = composeResultCard(
            { kind: "home", stage: SiegeStage.Held },
            { ...facts, pineBoard: board(CacheShare.Full), pineMark },
        );
        expect(home.standings).toBeUndefined();
        expect(home.markLines).toBeUndefined();
    });

    it("gives each of the three tiers its cue, and none for no roll", () => {
        expect(readAwardCue(award(PayTier.Floor))).toBe(PayTier.Floor);
        expect(readAwardCue(award(PayTier.Draw))).toBe(PayTier.Draw);
        expect(readAwardCue(award(PayTier.Hoard))).toBe(PayTier.Hoard);
        expect(readAwardCue(award(""))).toBeNull();
        expect(readAwardCue(award(PayTier.Hoard, []))).toBeNull();
        expect(readAwardCue(undefined)).toBeNull();
    });

    it("sounds each settlement's cue once, by its world, its player and its end", () => {
        const one = {};
        const other = {};
        expect(takeAwardCue(one, "ada", 5_000)).toBe(true);
        expect(takeAwardCue(one, "ada", 5_000)).toBe(false);
        //  Another world's win at the same second, or another player's.
        expect(takeAwardCue(other, "ada", 5_000)).toBe(true);
        expect(takeAwardCue(one, "ben", 5_000)).toBe(true);
        //  A later win sounds, and the first stays heard after it.
        expect(takeAwardCue(one, "ada", 6_000)).toBe(true);
        expect(takeAwardCue(one, "ada", 5_000)).toBe(false);
    });
});

describe("the Pine's pay a card keeps", () => {
    const endedAt = 5_000;
    const receipt = (over: Partial<PineReceipt> = {}): PineReceipt => ({
        embers: 45,
        roll: [{ item: Material.Sulfur, count: 5 }],
        waiting: [],
        rollTier: PayTier.Draw,
        endedAtSeconds: endedAt,
        ...over,
    });

    it.each([
        { name: "its event's settlement", over: {}, isKept: true },
        {
            name: "a different end one step later",
            over: { endedAtSeconds: endedAt + 0.05 },
            isKept: false,
        },
        {
            name: "an earlier event's",
            over: { endedAtSeconds: endedAt - 1 },
            isKept: false,
        },
        {
            name: "a later event's",
            over: { endedAtSeconds: endedAt + 60 },
            isKept: false,
        },
    ])("keeps $name: $isKept", ({ over, isKept }) => {
        const pay = readPineSettlement(receipt(over), endedAt);
        expect(pay !== null).toBe(isKept);
    });

    it("copies the pay out with the event's end second", () => {
        const held = receipt();
        const pay = readPineSettlement(held, endedAt);
        expect(pay).toEqual({
            award: {
                embers: 45,
                roll: [{ item: Material.Sulfur, count: 5 }],
                waiting: [],
                tier: PayTier.Draw,
            },
            atSeconds: endedAt,
        });
        expect(pay?.award.roll).not.toBe(held.roll);
        expect(pay?.award.roll[0]).not.toBe(held.roll[0]);
    });

    it("keeps nothing before the receipt arrives", () => {
        expect(readPineSettlement(undefined, endedAt)).toBeNull();
    });

    const waitingFive = [{ item: Material.Sulfur, count: 5 }];
    const kept = readPineSettlement(receipt({ waiting: waitingFive }), endedAt);

    it.each([
        {
            name: "a part delivered",
            over: { waiting: [{ item: Material.Sulfur, count: 2 }] },
            waiting: [{ item: Material.Sulfur, count: 2 }],
        },
        { name: "all delivered", over: { waiting: [] }, waiting: [] },
        //  Its receipt gone, the card cannot know what still waits.
        {
            name: "another Pine settlement",
            over: { endedAtSeconds: endedAt + 60 * 60 },
            waiting: [],
        },
        { name: "no receipt", over: null, waiting: [] },
    ])(
        "follows its own receipt's waiting line, with $name",
        ({ over, waiting }) => {
            const held = over === null ? undefined : receipt(over);
            const pay = readPineSettlement(held, endedAt, kept);
            expect(pay?.award.waiting).toEqual(waiting);
            //  What it earned and its tier stay as they were.
            expect(pay?.award.embers).toBe(45);
            expect(pay?.award.roll).toEqual([
                { item: Material.Sulfur, count: 5 },
            ]);
            expect(pay?.award.tier).toBe(PayTier.Draw);
            expect(pay?.atSeconds).toBe(endedAt);
        },
    );
});
