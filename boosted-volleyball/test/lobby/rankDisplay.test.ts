// @vitest-environment node
import { expect, it } from "vitest";
import {
    readRankBadge,
    describeRank,
    readRankLadder,
    readPreviousFraction,
} from "../../src/lobby/rankDisplay";

it.each([
    [-10, 5, "bronze", 1],
    [1.99, 5, "bronze", 1],
    [2, 5, "bronze", 2],
    [4, 5, "bronze", 3],
    [5.99, 5, "bronze", 3],
    [6, 5, "silver", 1],
    [12, 5, "gold", 1],
    [18, 5, "platinum", 1],
    [24, 5, "diamond", 1],
    [30, 5, "ace", 1],
    [34, 5, "ace", 3],
    [36, 5, "champion", null],
    [100, 5, "champion", null],
])(
    "maps ordinal %s after %s placements to %s division %s",
    (ordinal, matchesPlayed, tier, division) => {
        expect(readRankBadge({ ordinal, matchesPlayed })).toEqual({
            tier,
            division,
        });
    },
);

it("never shows a provisional division before the fifth result", () => {
    expect(readRankBadge({ ordinal: 40, matchesPlayed: 4 })).toEqual({
        tier: "unranked",
        division: null,
    });
    expect(describeRank({ ordinal: 40, matchesPlayed: 4 })).toBe(
        "Placements 4/5",
    );
});

it("distinguishes an unavailable read from the first zero", () => {
    expect(readRankBadge(null)).toEqual({
        tier: "unavailable",
        division: null,
    });
    expect(readRankBadge({ ordinal: 0, matchesPlayed: 0 })).toEqual({
        tier: "unranked",
        division: null,
    });
    expect(describeRank(null)).toBe("Rating unavailable");
    expect(describeRank({ ordinal: 0, matchesPlayed: 0 })).toBe(
        "Placements 0/5",
    );
});

it("shows the tier and division instead of the platform's ordinal", () => {
    expect(describeRank({ ordinal: 17.26, matchesPlayed: 5 })).toBe("Gold III");
    expect(describeRank({ ordinal: 36, matchesPlayed: 9 })).toBe("Champion");
});

it("lists the ladder highest first, each tier's divisions highest first", () => {
    const { rungs } = readRankLadder(null);
    expect(rungs.map(({ name }) => name)).toEqual([
        "Champion",
        "Ace",
        "Diamond",
        "Platinum",
        "Gold",
        "Silver",
        "Bronze",
    ]);
    expect(rungs[0]?.divisions).toEqual([]);
    expect(rungs[4]?.divisions).toEqual([
        { division: 3, label: "Gold III" },
        { division: 2, label: "Gold II" },
        { division: 1, label: "Gold I" },
    ]);
});

it.each([
    [13, "Gold II", 0.5],
    [12, "Gold II", 0],
    [16.5, "Platinum I", 0.25],
    [35, "Champion", 0.5],
    [-3, "Bronze II", 0],
])(
    "measures ordinal %s's progress to %s as %s of its division",
    (ordinal, next, fraction) => {
        expect(readRankLadder({ ordinal, matchesPlayed: 7 }).progress).toEqual({
            next,
            fraction,
        });
    },
);

it("gives Champion, placements and an unavailable rating no progress", () => {
    expect(readRankLadder({ ordinal: 40, matchesPlayed: 9 }).progress).toBe(
        null,
    );
    expect(readRankLadder({ ordinal: 13, matchesPlayed: 4 }).progress).toBe(
        null,
    );
    expect(readRankLadder(null).progress).toBe(null);
});

it("starts each division where the badge's mapping starts it", () => {
    for (const rung of readRankLadder(null).rungs)
        for (const { division, label } of rung.divisions) {
            const progress = readRankLadder({
                ordinal: rung.startsAt + (division - 1) * 2,
                matchesPlayed: 5,
            });
            expect(
                describeRank({
                    ordinal: rung.startsAt + (division - 1) * 2,
                    matchesPlayed: 5,
                }),
            ).toBe(label);
            expect(progress.progress?.fraction).toBe(0);
        }
});

//  Where the bar stood before the last match, in the frame of the
//  division the player stands in now: the Rank page and the results'
//  card stripe the change from it, both read through the ladder's floor.
it.each([
    ["a gain inside one division", 15, 0.36, 0.32],
    ["a loss inside one division", 15, -0.5, 0.75],
    ["a loss across the floor", -0.8, -1, 0.1],
    ["a loss wholly below the floor", -1.5, -0.5, 0],
    ["a gain out of the floor", 0.5, 1.5, 0],
    ["a step up, from the new division's start", 16.4, 1.6, 0],
    ["a step down, from the new division's top", 11.5, -1, 1],
])("reads where the bar stood before %s", (_, ordinal, change, previous) => {
    expect(
        readPreviousFraction({ ordinal, matchesPlayed: 12 }, change),
    ).toBeCloseTo(previous, 9);
});

it.each([
    ["Champion, which has no bar", 41, 1],
    ["the first rank, which had no rank before it", 6.4, 6.4, 5],
])("reads no bar before for %s", (_, ordinal, change, matchesPlayed = 12) => {
    expect(readPreviousFraction({ ordinal, matchesPlayed }, change)).toBe(null);
});
