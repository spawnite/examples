// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    readIsWaitingForNextSearch,
    readPlate,
    type PlateFacts,
} from "../../src/lobby/plates";
import { plateWords } from "../../src/lobby/homeContent";
import { describeRankBadge, RankTier } from "../../src/lobby/rankDisplay";

//  A car's plate on the home as data: the name, the leader's crown and
//  one line with the tier and the member's state (V-03, V-05, V-18).

function facts(change: Partial<PlateFacts> = {}): PlateFacts {
    return {
        name: "Alex",
        isYou: false,
        isLeader: false,
        badge: { tier: RankTier.Silver, division: 1 },
        isArriving: false,
        isWaitingForNextSearch: false,
        isAway: false,
        ...change,
    };
}

describe("describeRankBadge", () => {
    it("names a tier and its division, the top tier alone, an unplaced player Unranked and an unread rank nothing", () => {
        expect(describeRankBadge({ tier: RankTier.Gold, division: 2 })).toBe(
            "Gold II",
        );
        expect(
            describeRankBadge({ tier: RankTier.Champion, division: null }),
        ).toBe("Champion");
        expect(
            describeRankBadge({ tier: RankTier.Unranked, division: null }),
        ).toBe("Unranked");
        expect(
            describeRankBadge({ tier: RankTier.Unavailable, division: null }),
        ).toBeNull();
    });
});

describe("readPlate", () => {
    it("keeps the rank emblem beside a single practice label", () => {
        expect(readPlate(facts({ isPracticing: true }))).toMatchObject({
            line: "Practicing",
            emblem: RankTier.Silver,
        });
    });

    it("shows a friend's name and tier", () => {
        expect(readPlate(facts())).toEqual({
            name: "Alex",
            isLeader: false,
            line: "Silver I",
            emblem: RankTier.Silver,
            isMarked: false,
        });
    });

    it("marks your own plate and the leader's with the crown alone", () => {
        const plate = readPlate(
            facts({
                name: "Jamie",
                isYou: true,
                isLeader: true,
                badge: { tier: RankTier.Gold, division: 2 },
            }),
        );
        expect(plate.name).toBe(plateWords.you("Jamie"));
        expect(plate.isLeader).toBe(true);
        expect(plate.line).toBe("Gold II");
    });

    it("edges a friend who just joined in gold, and one a Ranked search left out says so (V-16, V-18)", () => {
        expect(readPlate(facts({ isArriving: true }))).toMatchObject({
            line: `Silver I · ${plateWords.joined}`,
            isMarked: true,
        });
        expect(
            readPlate(
                facts({ isArriving: true, isWaitingForNextSearch: true }),
            ),
        ).toMatchObject({
            line: `Silver I · ${plateWords.joinsNext}`,
            isMarked: true,
        });
        //  Still left out once the arrival's moment has passed.
        expect(
            readPlate(facts({ isWaitingForNextSearch: true })),
        ).toMatchObject({
            line: `Silver I · ${plateWords.joinsNext}`,
            isMarked: true,
        });
    });

    it("says a held seat reconnects, and leaves an unread rank off the line", () => {
        expect(readPlate(facts({ isAway: true })).line).toBe(
            `Silver I · ${plateWords.reconnecting}`,
        );
        expect(
            readPlate(
                facts({
                    isLeader: true,
                    badge: { tier: RankTier.Unavailable, division: null },
                }),
            ).line,
        ).toBe("");
        expect(
            readPlate(
                facts({
                    badge: { tier: RankTier.Unavailable, division: null },
                }),
            ).line,
        ).toBe("");
    });

    it("carries the tier's emblem, Unranked's night before the fifth placement, and none for an unread rank", () => {
        expect(
            readPlate(facts({ badge: { tier: RankTier.Gold, division: 2 } }))
                .emblem,
        ).toBe(RankTier.Gold);
        expect(
            readPlate(
                facts({ badge: { tier: RankTier.Unranked, division: null } }),
            ).emblem,
        ).toBe(RankTier.Unranked);
        expect(
            readPlate(
                facts({
                    badge: { tier: RankTier.Unavailable, division: null },
                }),
            ).emblem,
        ).toBeNull();
    });
});

describe("readIsWaitingForNextSearch", () => {
    it("marks a friend the search left out, in any state of it, only where the queues take the party", () => {
        const left = { isSearchUnderWay: true, isQueued: false, partySize: 2 };
        expect(readIsWaitingForNextSearch(left)).toBe(true);
        expect(readIsWaitingForNextSearch({ ...left, isQueued: true })).toBe(
            false,
        );
        expect(
            readIsWaitingForNextSearch({ ...left, isSearchUnderWay: false }),
        ).toBe(false);
        expect(readIsWaitingForNextSearch({ ...left, partySize: 3 })).toBe(
            false,
        );
    });
});
