// @vitest-environment node
import { expect, it } from "vitest";
import {
    RankActionKind,
    RankStanding,
    readRankPage,
    type RankFacts,
    type RankPageFacts,
} from "../../../src/hud/rank/rankPageModel";
import { RankChangeSign } from "../../../src/hud/results/rankCard";
import { rankedAbandonStatus } from "../../../src/lobby/rankedAbandon";
import { RankMark } from "../../../src/hud/rank/emblemTier";
import { RankTier } from "../../../src/lobby/rankDisplay";

const open = { isEnabled: true, reason: null, isOverCap: false, search: null };

const placed: RankFacts = {
    isRatingAvailable: true,
    ordinal: 15,
    matchesPlayed: 9,
    blockedSecondsLeft: 0,
    blockedStatus: null,
    change: null,
};

function facts(change: Partial<RankPageFacts> = {}): RankPageFacts {
    return { rank: placed, hasQueueService: true, play: open, ...change };
}

function rank(change: Partial<RankFacts>): RankFacts {
    return { ...placed, ...change };
}

it("shows a placed player's tier, the bar to the next division and the marker", () => {
    const page = readRankPage(facts());
    expect(page.standing).toBe(RankStanding.Placed);
    expect(page.emblem).toBe(RankTier.Gold);
    expect(page.title).toBe("Gold II");
    expect(page.line).toBe(null);
    expect(page.progress).toBe(0.5);
    expect(page.bar).toEqual({
        fill: "50%",
        of: "of Gold II",
        next: "Gold III",
    });
    expect(page.pips).toBe(null);
    expect(page.explanation).toBe(null);
});

it("lays the wall out lowest first, one column a tier", () => {
    const { wall } = readRankPage(facts());
    expect(wall.map(({ name }) => name)).toEqual([
        "Bronze",
        "Silver",
        "Gold",
        "Platinum",
        "Diamond",
        "Ace",
        "Champion",
    ]);
});

it("holds the player's tier and its division", () => {
    const page = readRankPage(facts());
    expect(page.wall.map(({ name, isHeld }) => [name, isHeld])).toEqual([
        ["Bronze", false],
        ["Silver", false],
        ["Gold", true],
        ["Platinum", false],
        ["Diamond", false],
        ["Ace", false],
        ["Champion", false],
    ]);
    expect(page.badge.division).toBe(2);
});

it("holds Champion, which has no division", () => {
    const page = readRankPage(
        facts({ rank: rank({ ordinal: 41, matchesPlayed: 30 }) }),
    );
    expect(page.wall.at(-1)?.isHeld).toBe(true);
    expect(page.badge.division).toBe(null);
});

it.each([
    ["an unread rank", { rank: null }, null],
    [
        "a first visit",
        { rank: rank({ ordinal: 0, matchesPlayed: 0 }) },
        RankTier.Unranked,
    ],
    [
        "placements",
        { rank: rank({ ordinal: 30, matchesPlayed: 3 }) },
        RankTier.Unranked,
    ],
    [
        "an unavailable rank",
        { rank: rank({ isRatingAvailable: false }) },
        RankTier.Unavailable,
    ],
    [
        "no queue",
        { rank: rank({ isRatingAvailable: false }), hasQueueService: false },
        RankMark.Offline,
    ],
])("holds no column for %s, under its own mark", (_, change, emblem) => {
    const page = readRankPage(facts(change));
    expect(page.wall.some(({ isHeld }) => isHeld)).toBe(false);
    expect(page.emblem).toBe(emblem);
});

it.each([
    [
        "a win worth 0.36 points",
        0.36,
        { text: "+18%", sign: RankChangeSign.Gain, previous: 0.32 },
    ],
    [
        "a loss of 0.5 points",
        -0.5,
        { text: "\u221225%", sign: RankChangeSign.Loss, previous: 0.75 },
    ],
    [
        "no change",
        0,
        { text: "No rank change", sign: RankChangeSign.None, previous: 0.5 },
    ],
])(
    "shows the last match's change as a share of a division for %s",
    (_, change, shown) => {
        const page = readRankPage(facts({ rank: rank({ change }) }));
        expect(page.change?.text).toBe(shown.text);
        expect(page.change?.sign).toBe(shown.sign);
        //  Where the bar stood before, read through the ladder as the
        //  results' card reads it.
        expect(page.change?.previous).toBeCloseTo(shown.previous, 9);
        expect(page.change?.label).toBe("Last match");
    },
);

it("reveals the first rank after the fifth match, in place of a change", () => {
    const page = readRankPage(
        facts({ rank: rank({ ordinal: 6.4, matchesPlayed: 5, change: 6.4 }) }),
    );
    expect(page.change).toBe(null);
    //  The reveal is a stamp of its own, the line under it says whence.
    expect(page.reveal).toBe("First rank");
    expect(page.explanation).toBe("From your 5 placement matches.");
    expect(
        readRankPage(
            facts({
                rank: rank({ ordinal: 6.4, matchesPlayed: 6, change: 0.4 }),
            }),
        ).explanation,
    ).toBe(null);
    expect(readRankPage(facts()).reveal).toBe(null);
});

it("shows no change before a match settles, during placements or at no rank", () => {
    expect(readRankPage(facts()).change).toBe(null);
    expect(
        readRankPage(
            facts({ rank: rank({ ordinal: 9, matchesPlayed: 3, change: 1 }) }),
        ).change,
    ).toBe(null);
    expect(
        readRankPage(
            facts({ rank: rank({ isRatingAvailable: false, change: 1 }) }),
        ).change,
    ).toBe(null);
});

it("tells an unread rank from an unavailable one and both from a first zero", () => {
    const unread = readRankPage(facts({ rank: null }));
    expect(unread.standing).toBe(RankStanding.Unread);
    expect(unread.title).toBe("Your rank");
    expect(unread.pips).toBe(null);
    const unavailable = readRankPage(
        facts({
            rank: rank({
                isRatingAvailable: false,
                ordinal: 0,
                matchesPlayed: 0,
            }),
        }),
    );
    expect(unavailable.standing).toBe(RankStanding.Unavailable);
    expect(unavailable.title).toBe("Rank unavailable");
    expect(unavailable.line).toBe(
        "Your rank is safe, and your next match counts as usual. It usually shows again after that match.",
    );
    expect(unavailable.pips).toBe(null);
    const first = readRankPage(
        facts({ rank: rank({ ordinal: 0, matchesPlayed: 0 }) }),
    );
    expect(first.standing).toBe(RankStanding.New);
    expect(first.title).toBe("Earn your rank");
    expect(first.line).toBe("0 of 5 played");
    expect(first.pips).toEqual({ played: 0, total: 5 });
    expect(first.explanation).toBe(
        "Ranked is 2v2 against players at your level. 5 matches to your rank, win or lose.",
    );
    expect(first.action.isEnabled).toBe(true);
});

it("keeps Play Ranked open on an unavailable rank, since Ranked still plays", () => {
    const page = readRankPage(
        facts({ rank: rank({ isRatingAvailable: false }) }),
    );
    expect(page.action).toEqual({
        label: "Play Ranked",
        kind: RankActionKind.Play,
        isEnabled: true,
        reason: null,
        clock: null,
    });
});

it.each([
    [
        "no reason of its own",
        { isEnabled: false, reason: null, isOverCap: false, search: null },
    ],
    [
        "the home's queue reason",
        {
            isEnabled: false,
            reason: "Ranked needs the online queue",
            isOverCap: false,
            search: null,
        },
    ],
])(
    "explains offline play once beside the closed Play Ranked, with %s",
    (_, play) => {
        const page = readRankPage(
            facts({
                rank: rank({ isRatingAvailable: false }),
                hasQueueService: false,
                play,
            }),
        );
        expect(page.title).toBe("Ranked is offline");
        expect(page.line).toBe(
            "Try Quick Play, Practice or a Custom match instead.",
        );
        expect(page.action.isEnabled).toBe(false);
        expect(page.action.reason).toBeNull();
        //  The queue's own mark, apart from the clouded sun.
        expect(page.emblem).toBe(RankMark.Offline);
    },
);

it("keeps a known rank on the wall with the queue offline, the reason on the plate over Play Ranked", () => {
    const page = readRankPage(
        facts({
            rank: rank({ ordinal: 20.5, matchesPlayed: 9 }),
            hasQueueService: false,
            play: {
                isEnabled: false,
                reason: "Ranked needs the online queue",
                isOverCap: false,
                search: null,
            },
        }),
    );
    expect(page.title).toBe("Platinum II");
    expect(page.wall.find(({ isHeld }) => isHeld)?.tier).toBe(
        RankTier.Platinum,
    );
    expect(page.action.isEnabled).toBe(false);
    expect(page.action.reason).toBe(
        "Ranked is offline. Try Quick Play, Practice or a Custom match instead.",
    );
    const first = readRankPage(
        facts({
            rank: rank({ ordinal: 0, matchesPlayed: 0 }),
            hasQueueService: false,
        }),
    );
    expect(first.title).toBe("Earn your rank");
    expect(first.emblem).toBe(RankTier.Unranked);
    expect(first.action.reason).toBe(
        "Ranked is offline. Try Quick Play, Practice or a Custom match instead.",
    );
});

it("shows placement progress with no provisional division", () => {
    const page = readRankPage(
        facts({ rank: rank({ ordinal: 30, matchesPlayed: 4 }) }),
    );
    expect(page.standing).toBe(RankStanding.Placements);
    expect(page.line).toBe("4 of 5 played");
    expect(page.progress).toBe(null);
    expect(page.explanation).toBe("1 match to your rank.");
    const explain = (played: number) =>
        readRankPage(
            facts({ rank: rank({ ordinal: 30, matchesPlayed: played }) }),
        ).explanation;
    //  Unranked is said once, after the first placement.
    expect(explain(1)).toBe(
        "4 matches to your rank. Until then other players see you as Unranked.",
    );
    expect(explain(2)).toBe("3 matches to your rank.");
    expect(explain(3)).toBe("2 matches to your rank.");
});

it("places a player at the fifth result", () => {
    const page = readRankPage(
        facts({ rank: rank({ ordinal: 6.4, matchesPlayed: 5 }) }),
    );
    expect(page.standing).toBe(RankStanding.Placed);
    expect(page.title).toBe("Silver I");
});

it("gives Champion no division, no bar and no next step", () => {
    const page = readRankPage(
        facts({ rank: rank({ ordinal: 41, matchesPlayed: 30 }) }),
    );
    expect(page.title).toBe("Champion");
    expect(page.line).toBe(null);
    expect(page.progress).toBe(null);
    expect(page.emblem).toBe(RankTier.Champion);
});

it("keeps Play Ranked in place, closed with the home's reason", () => {
    const page = readRankPage(
        facts({
            play: {
                isEnabled: false,
                reason: "Sam is away",
                isOverCap: false,
                search: null,
            },
        }),
    );
    expect(page.action).toEqual({
        label: "Play Ranked",
        kind: RankActionKind.Play,
        isEnabled: false,
        reason: "Sam is away",
        clock: null,
    });
});

it("shows the player's own search as Searching, closed with no reason, since the strip above cancels it", () => {
    const page = readRankPage(
        facts({
            play: {
                isEnabled: false,
                reason: "Searching. Cancel above to switch mode.",
                isOverCap: false,
                search: { isLeader: true },
            },
        }),
    );
    expect(page.action).toEqual({
        label: "Searching",
        kind: RankActionKind.Searching,
        isEnabled: false,
        reason: null,
        clock: null,
    });
});

it("shows a member the leader's search as Searching, closed with the home's reason", () => {
    const page = readRankPage(
        facts({
            play: {
                isEnabled: false,
                reason: "Jamie is searching",
                isOverCap: false,
                search: { isLeader: false },
            },
        }),
    );
    expect(page.action).toEqual({
        label: "Searching",
        kind: RankActionKind.PartySearching,
        isEnabled: false,
        reason: "Jamie is searching",
        clock: null,
    });
});

it("counts down a leaver's Ranked block on the button", () => {
    const blocked = readRankPage(
        facts({
            rank: rank({
                blockedSecondsLeft: 161,
                blockedStatus: rankedAbandonStatus,
            }),
        }),
    );
    //  The countdown stands inside the button, the cause beside it.
    expect(blocked.action).toEqual({
        label: "Play Ranked",
        kind: RankActionKind.Play,
        isEnabled: false,
        reason: "You left a Ranked match",
        clock: "2:41",
    });
    const other = readRankPage(
        facts({
            rank: rank({ blockedSecondsLeft: 30, blockedStatus: "Paused" }),
        }),
    );
    expect(other.action.reason).toBe("Paused");
    expect(other.action.clock).toBe("0:30");
});

it("says an unread rank is loading, under a loading crest rather than Unranked's night", () => {
    const page = readRankPage(facts({ rank: null }));
    expect(page.title).toBe("Your rank");
    expect(page.line).toBe("Loading");
    expect(page.emblem).toBe(null);
});

it.each([
    ["the rank", { rank: null }],
    ["the queue's state", { hasQueueService: null }],
])(
    "keeps Play Ranked closed while %s loads, with no lock and no reason",
    (_, change) => {
        const page = readRankPage(facts(change));
        expect(page.action).toEqual({
            label: "Play Ranked",
            kind: RankActionKind.Loading,
            isEnabled: false,
            reason: null,
            clock: null,
        });
    },
);

it("keeps a known rank on the wall while the queue's state loads", () => {
    const page = readRankPage(facts({ hasQueueService: null }));
    expect(page.title).toBe("Gold II");
    expect(page.wall.find(({ isHeld }) => isHeld)?.tier).toBe(RankTier.Gold);
});

it("tells a Champion there is no tier above", () => {
    const page = readRankPage(
        facts({ rank: rank({ ordinal: 37, matchesPlayed: 90 }) }),
    );
    expect(page.title).toBe("Champion");
    //  The achievement first, the demotion second and smaller.
    expect(page.explanation).toBe("You are at the top of the ladder.");
    expect(page.note).toBe("A loss can move you down.");
    expect(
        readRankPage(facts({ rank: rank({ ordinal: 15, matchesPlayed: 9 }) }))
            .note,
    ).toBe(null);
});

it("shows Champion no change, which has no division to measure it by", () => {
    const page = readRankPage(
        facts({ rank: rank({ ordinal: 41, matchesPlayed: 30, change: 0.36 }) }),
    );
    expect(page.change).toBe(null);
});

it("keeps the party cap's reason over a block, since the cap outlasts it", () => {
    const cap = "Play a Custom match.";
    const page = readRankPage(
        facts({
            rank: rank({
                blockedSecondsLeft: 90,
                blockedStatus: rankedAbandonStatus,
            }),
            play: {
                isEnabled: false,
                reason: cap,
                isOverCap: true,
                search: null,
            },
        }),
    );
    expect(page.action).toEqual({
        label: "Play Ranked",
        kind: RankActionKind.Play,
        isEnabled: false,
        reason: cap,
        clock: null,
    });
});

it("reads a loss at the ladder's floor as the results' card does", () => {
    const page = readRankPage(
        facts({ rank: rank({ ordinal: -0.8, matchesPlayed: 9, change: -1 }) }),
    );
    expect(page.progress).toBe(0);
    expect(page.change?.previous).toBeCloseTo(0.1, 9);
});
