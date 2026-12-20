// @vitest-environment node
import { expect, it } from "vitest";
import {
    RankCardKind,
    RankChangeSign,
    readRankCard,
    readRankFrame,
    readRankReveal,
    type RankCardFacts,
} from "../../../src/hud/results/rankCard";
import { ReportState } from "../../../src/rules/result";

function facts(change: Partial<RankCardFacts> = {}): RankCardFacts {
    return {
        isRanked: true,
        resultState: ReportState.Settled,
        rank: {
            isRatingAvailable: true,
            ordinal: 16.4,
            matchesPlayed: 12,
            change: 1.6,
        },
        ...change,
    };
}

it("shows no card outside Ranked", () => {
    expect(readRankCard(facts({ isRanked: false }))).toBe(null);
});

it.each([
    [ReportState.Pending, "Updating your rank…"],
    [ReportState.None, "Updating your rank…"],
    [
        ReportState.Failed,
        "Couldn't confirm your rank change. Your Rank page shows your current rank.",
    ],
])("tells a %s report apart", (resultState, line) => {
    const card = readRankCard(facts({ resultState }));
    expect(card?.line).toBe(line);
    expect(card?.from).toBe(null);
});

it("waits while the owner's rank has not reached the page", () => {
    expect(readRankCard(facts({ rank: null }))?.kind).toBe(
        RankCardKind.Pending,
    );
});

it("names a settled rise, its step and the bar", () => {
    const card = readRankCard(facts());
    expect(card).toMatchObject({
        kind: RankCardKind.Moved,
        from: { label: "Gold II", badge: { tier: "gold", division: 2 } },
        to: { label: "Gold III", badge: { tier: "gold", division: 3 } },
        line: "Division up",
        progress: expect.closeTo(0.2),
    });
});

it.each([
    [18.5, 1.2, "Tier up", false],
    [15.5, -1, "Division down", true],
    [11.5, -1, "Tier down", true],
])("names the step from %s by %s as %s", (ordinal, change, line, isDown) => {
    const card = readRankCard(
        facts({
            rank: {
                isRatingAvailable: true,
                ordinal,
                matchesPlayed: 12,
                change,
            },
        }),
    );
    expect(card?.line).toBe(line);
    expect(card?.isDown).toBe(isDown);
});

it("reads a real zero as no change", () => {
    const card = readRankCard(
        facts({
            rank: {
                isRatingAvailable: true,
                ordinal: 15,
                matchesPlayed: 12,
                change: 0,
            },
        }),
    );
    expect(card?.kind).toBe(RankCardKind.Unchanged);
    expect(card?.line).toBe("Gold II · No change");
});

it("counts placements before the fifth result, with no division", () => {
    const card = readRankCard(
        facts({
            rank: {
                isRatingAvailable: true,
                ordinal: 22,
                matchesPlayed: 3,
                change: 2,
            },
        }),
    );
    expect(card).toMatchObject({
        kind: RankCardKind.Placement,
        line: "Your rank shows after your fifth match.",
        pips: { played: 3, total: 5 },
        from: null,
        to: null,
    });
});

it("reveals the rank at the fifth placement", () => {
    const card = readRankCard(
        facts({
            rank: {
                isRatingAvailable: true,
                ordinal: 13,
                matchesPlayed: 5,
                change: 1,
            },
        }),
    );
    expect(card).toMatchObject({
        kind: RankCardKind.Placed,
        from: { label: "Unranked" },
        to: { label: "Gold I" },
        line: "First rank",
        isDown: false,
        change: null,
        changeSign: null,
    });
});

it.each([true, false])(
    "replaces the slots with the first rank when the fifth match settles, win %s",
    (isWin) => {
        const card = readRankCard(
            facts({
                isWin,
                rank: {
                    isRatingAvailable: true,
                    ordinal: 13,
                    matchesPlayed: 5,
                    change: 1,
                },
            }),
        );
        expect(card?.kind).toBe(RankCardKind.Placed);
        expect(card?.pips).toBe(null);
        if (!card) throw new Error("No first rank.");
        expect(readRankFrame(card, 0).bar?.fill).toBe("0%");
        expect(readRankFrame(card, 450)).toMatchObject({
            bar: { fill: "25%" },
            change: null,
            changeSign: null,
        });
        expect(readRankFrame(card, 900)).toBe(card);
        expect(readRankReveal(card.kind, 699, 699).isBadgeShown).toBe(false);
        expect(readRankReveal(card.kind, 700, 700).isBadgeShown).toBe(true);
    },
);

it("shows Champion with no bar and no signed number", () => {
    const card = readRankCard(
        facts({
            rank: {
                isRatingAvailable: true,
                ordinal: 37,
                matchesPlayed: 40,
                change: 1.5,
            },
        }),
    );
    expect(card?.to?.label).toBe("Champion");
    expect(card?.line).toBe("Champion reached");
    expect(card?.progress).toBe(null);
    //  The top tier has no divisions, so a share of one says nothing.
    expect(card?.change).toBe(null);
    expect(card?.changeSign).toBe(null);
    expect(card?.bar).toBe(null);
});

it("never invents a change the room did not settle for this player", () => {
    const card = readRankCard(
        facts({
            rank: {
                isRatingAvailable: true,
                ordinal: 15,
                matchesPlayed: 12,
                change: null,
            },
        }),
    );
    expect(card?.kind).toBe(RankCardKind.Failed);
});

it("says the change in one unit, a share of a division, with its sign", () => {
    expect(readRankCard(facts())).toMatchObject({
        change: "+80%",
        bar: { fill: "20%", of: "of Gold III", next: "Platinum I" },
    });
    expect(
        readRankCard(
            facts({ rank: { ...facts().rank!, ordinal: 15, change: -0.5 } }),
        ),
    ).toMatchObject({
        change: "−25%",
        bar: { fill: "50%", of: "of Gold II", next: "Gold III" },
    });
});

it("keeps where the bar stood before a change inside one division", () => {
    const card = readRankCard(
        facts({ rank: { ...facts().rank!, ordinal: 15, change: -0.5 } }),
    );
    expect(card?.kind).toBe(RankCardKind.Unchanged);
    expect(card?.progress).toBeCloseTo(0.5);
    expect(card?.previous).toBeCloseTo(0.75);
});

it("marks the placement just played as a win or a loss", () => {
    const placing = {
        rank: { ...facts().rank!, ordinal: 9, matchesPlayed: 3, change: 2 },
    };
    expect(readRankCard(facts({ ...placing, isWin: true }))?.pips).toEqual({
        played: 3,
        total: 5,
        lastIsWin: true,
    });
    expect(
        readRankCard(facts({ ...placing, isWin: false }))?.pips?.lastIsWin,
    ).toBe(false);
    expect(readRankCard(facts(placing))?.pips?.lastIsWin).toBe(null);
});

it.each([
    ["a loss wholly below the floor", -1, -0.5, 0, 0],
    ["a loss across the floor", -0.25, -1, 0.375, 0],
    ["a gain out of the floor", 0.5, 1.5, 0, 0.25],
])(
    "reads both bar positions through the ladder for %s",
    (_, ordinal, change, previous, progress) => {
        const card = readRankCard(
            facts({ rank: { ...facts().rank!, ordinal, change } }),
        );
        expect(card?.kind).toBe(RankCardKind.Unchanged);
        expect(card?.previous).toBeCloseTo(previous);
        expect(card?.progress).toBeCloseTo(progress);
    },
);

it.each([
    [1.6, "+80%", RankChangeSign.Gain],
    [-0.5, "\u221225%", RankChangeSign.Loss],
    [0, "0%", RankChangeSign.None],
    [0.004, "0%", RankChangeSign.None],
    [-0.004, "0%", RankChangeSign.None],
])("signs a change of %s as it reads", (change, text, sign) => {
    const card = readRankCard(
        facts({ rank: { ...facts().rank!, ordinal: 16.4, change } }),
    );
    expect(card?.change).toBe(text);
    expect(card?.changeSign).toBe(sign);
});

it("says the bar's own fill beside it and the next step at its end", () => {
    const card = readRankCard(
        facts({ rank: { ...facts().rank!, ordinal: 23.5, change: -1 } }),
    );
    //  Platinum III at 75% of the division: the number is the fill.
    expect(card?.progress).toBeCloseTo(0.75);
    expect(card?.bar).toEqual({
        fill: "75%",
        of: "of Platinum III",
        next: "Diamond I",
    });
});

it.each([
    ["a step up, from the new division's start", 16.4, 1.6, 0],
    ["a step down, from the new division's top", 11.5, -1, 1],
])("keeps where the bar stood for %s", (_, ordinal, change, previous) => {
    const card = readRankCard(
        facts({ rank: { ...facts().rank!, ordinal, change } }),
    );
    expect(card?.kind).toBe(RankCardKind.Moved);
    expect(card?.previous).toBe(previous);
});

it("counts from the old fill through a full bar, then reveals the new emblem at zero", () => {
    const card = readRankCard(facts());
    if (!card) throw new Error("No card.");
    const frame = (ms: number) => readRankFrame(card, ms);
    expect(frame(0)).toMatchObject({
        to: { label: "Gold II" },
        bar: { fill: "40%" },
    });
    expect(frame(600)).toMatchObject({
        to: { label: "Gold II" },
        bar: { fill: "100%" },
        change: "+60%",
    });
    expect(frame(850)).toMatchObject({
        to: { label: "Gold III" },
        bar: { fill: "0%" },
        change: "+60%",
    });
    expect(frame(1150).progress).toBeGreaterThan(0);
    expect(frame(1150).progress).toBeLessThan(0.2);
    expect(frame(1500)).toMatchObject({
        to: { label: "Gold III" },
        bar: { fill: "20%" },
        change: "+80%",
    });
});

it.each([
    [15.4, 0.6, 40, 70],
    [15, -0.5, 75, 50],
])("counts with the moving edge for %s", (ordinal, change, start, end) => {
    const card = readRankCard(
        facts({
            rank: {
                isRatingAvailable: true,
                ordinal,
                matchesPlayed: 12,
                change,
            },
        }),
    );
    if (!card) throw new Error("No card.");
    expect(readRankFrame(card, 0).bar?.fill).toBe(start + "%");
    const middle = readRankFrame(card, 350);
    expect(middle.progress).toBeGreaterThan(Math.min(start, end) / 100);
    expect(middle.progress).toBeLessThan(Math.max(start, end) / 100);
    expect(middle.bar?.fill).toBe(
        Math.floor((middle.progress ?? 0) * 100) + "%",
    );
    expect(readRankFrame(card, 900)).toBe(card);
});

it("keeps the plate on late settlement and waits for the emblem before showing the row badge", () => {
    const { Pending, Moved } = RankCardKind;
    expect(readRankReveal(Pending, 699, 699).isCardShown).toBe(false);
    expect(readRankReveal(Pending, 2000, 2000)).toMatchObject({
        isCardShown: true,
        isBadgeShown: false,
    });
    expect(readRankReveal(Moved, 2000, 0)).toMatchObject({
        isCardShown: true,
        isBadgeShown: false,
        elapsed: -400,
    });
    expect(readRankReveal(Moved, 3199, 1199).isBadgeShown).toBe(false);
    expect(readRankReveal(Moved, 3200, 1200).isBadgeShown).toBe(true);
    expect(readRankReveal(Moved, 1899, 1899).isBadgeShown).toBe(false);
    expect(readRankReveal(Moved, 1900, 1900).isBadgeShown).toBe(true);
});

it("holds Champion without a bar until the lower tier appears", () => {
    const card = readRankCard(
        facts({ rank: { ...facts().rank!, ordinal: 35.5, change: -1 } }),
    );
    if (!card) throw new Error("No card.");
    expect(readRankFrame(card, 799)).toMatchObject({
        to: { label: "Champion" },
        progress: null,
        bar: null,
        change: null,
    });
    expect(readRankFrame(card, 800)).toMatchObject({
        to: { label: "Ace III" },
        progress: 1,
    });
});
