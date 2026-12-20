// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    HomeMode,
    readHomeColumn,
    readLearnPress,
    isFirstRunShown,
    LearnPress,
    type HomeFacts,
    readSearchWaitSeconds,
    readClosedReason,
    isInviteHeld,
} from "../../src/lobby/homeModes";
import { formatSearchTime } from "../../src/lobby/menuContent";
import { ConnectionNotice } from "@spawnite/engine";
import {
    connectionText,
    modeWords,
    stripWords,
} from "../../src/lobby/homeContent";
import { Onboarding } from "../../src/practice/progress";

//  The home's mode column as data: which modes show, in what order, which
//  one is gold, which are closed and why, for each state the lobby
//  wireframes draw (V-02 to V-05, V-09, V-11, V-14, V-24).

/** A solo leader, connected, idle, placed at Gold II, the lesson done. */
function facts(change: Partial<HomeFacts> = {}): HomeFacts {
    return {
        partySize: 1,
        isLeader: true,
        leaderName: "Jamie",
        isConnected: true,
        hasQueueService: true,
        isSearching: false,
        canCancelSearch: false,
        awayName: null,
        searchWaitSeconds: 0,
        rankedBlockedSeconds: 0,
        rank: { kind: "placed", label: "Gold II" },
        onboarding: Onboarding.Done,
        ...change,
    };
}

function modes(column: ReturnType<typeof readHomeColumn>) {
    return column.buttons.map((button) => button.mode);
}

function find(column: ReturnType<typeof readHomeColumn>, mode: HomeMode) {
    const button = column.buttons.find((each) => each.mode === mode);
    if (!button) throw new Error(`no ${mode} button`);
    return button;
}

describe("readHomeColumn", () => {
    it("groups the match options ahead of Practice and Learn to play (V-02)", () => {
        const column = readHomeColumn(facts());
        expect(modes(column)).toEqual([
            HomeMode.Casual,
            HomeMode.Ranked,
            HomeMode.Private,
            HomeMode.Practice,
            HomeMode.Learn,
        ]);
        expect(column.buttons.filter((b) => b.isPrimary)).toEqual([
            expect.objectContaining({ mode: HomeMode.Casual }),
        ]);
        expect(column.notice).toBeNull();
        expect(find(column, HomeMode.Ranked).line).toBe("Gold II");
        //  Lines that restate the label are gone.
        expect(find(column, HomeMode.Casual).line).toBeNull();
        expect(find(column, HomeMode.Practice).line).toBeNull();
        expect(column.buttons.every((b) => b.isEnabled)).toBe(true);
    });

    it("keeps the same order for two, with View controls at the end (V-03)", () => {
        const column = readHomeColumn(facts({ partySize: 2 }));
        expect(modes(column)).toEqual([
            HomeMode.Casual,
            HomeMode.Ranked,
            HomeMode.Private,
            HomeMode.Practice,
            HomeMode.Learn,
        ]);
        expect(find(column, HomeMode.Practice).line).toBeNull();
    });

    it.each([3, 4])(
        "keeps every card in its place for %i, Private match the gold one and the queues closed, the cap in Casual's own line so no card grows (V-04)",
        (partySize) => {
            const column = readHomeColumn(facts({ partySize }));
            expect(modes(column)).toEqual(
                modes(readHomeColumn(facts({ partySize: 2 }))),
            );
            expect(column.buttons.filter((b) => b.isPrimary)).toEqual([
                expect.objectContaining({ mode: HomeMode.Private }),
            ]);
            for (const mode of [HomeMode.Casual, HomeMode.Ranked]) {
                expect(find(column, mode).isLocked).toBe(true);
                expect(find(column, mode).isEnabled).toBe(false);
            }
            //  One line on both locked queues, in place of each one's own,
            //  so neither card grows or wraps.
            for (const mode of [HomeMode.Casual, HomeMode.Ranked])
                expect(find(column, mode).line).toBe("Play a Custom match.");
            for (const button of column.buttons)
                expect(button.reason).toBeNull();
        },
    );

    it("gives members Practice as their main action while the leader picks (V-05)", () => {
        const column = readHomeColumn(
            facts({ partySize: 4, isLeader: false, leaderName: "Jamie" }),
        );
        expect(column.notice).toBe(modeWords.memberLine("Jamie"));
        for (const button of column.buttons)
            expect(button.isEnabled).toBe(
                button.mode === HomeMode.Learn ||
                    button.mode === HomeMode.Practice,
            );
        expect(column.buttons.filter((button) => button.isPrimary)).toEqual([
            find(column, HomeMode.Practice),
        ]);
        expect(column.focus).toBeNull();
        //  The notice says who picks once, so the closed cards do not.
        expect(find(column, HomeMode.Practice).line).toBeNull();
        expect(find(column, HomeMode.Private).line).toBeNull();
    });

    it("tags Learn to play Start here until the lesson is done, for the solo leader it starts the lesson for (V-01)", () => {
        for (const onboarding of [Onboarding.None, Onboarding.Skipped]) {
            const learn = find(
                readHomeColumn(facts({ onboarding })),
                HomeMode.Learn,
            );
            expect(learn.label).toBe(modeWords.learn);
            expect(learn.tag).toBe(modeWords.learnTag);
            expect(learn.line).toBeNull();
        }
        const done = find(readHomeColumn(facts()), HomeMode.Learn);
        expect(done.tag).toBeNull();
        expect(done.line).toBeNull();
    });

    it("focuses Learn to play first while it carries Start here, else the gold card", () => {
        for (const onboarding of [Onboarding.None, Onboarding.Skipped])
            expect(readHomeColumn(facts({ onboarding })).focus).toBe(
                HomeMode.Learn,
            );
        expect(readHomeColumn(facts()).focus).toBe(HomeMode.Casual);
        //  A lobby of two gets the controls sheet, with no tag.
        expect(
            readHomeColumn(facts({ partySize: 2, onboarding: Onboarding.None }))
                .focus,
        ).toBe(HomeMode.Casual);
        expect(readHomeColumn(facts({ partySize: 3 })).focus).toBe(
            HomeMode.Private,
        );
        expect(readHomeColumn(facts({ isSearching: true })).focus).toBeNull();
    });

    it("says nothing of a rating on any card", () => {
        for (const partySize of [1, 2, 3, 4])
            for (const button of readHomeColumn(facts({ partySize })).buttons)
                expect(`${button.line} ${button.reason ?? ""}`).not.toMatch(
                    /rating/i,
                );
    });

    it("keeps the lesson's words on the loading shell and a lost link, whose card the shell draws", () => {
        const learn = find(
            readHomeColumn(facts({ isConnected: false, partySize: 2 })),
            HomeMode.Learn,
        );
        expect(learn.label).toBe(modeWords.learn);
        expect(learn.line).toBeNull();
    });

    it.each([
        ["in a lobby of two or more", { partySize: 2 }],
        ["for a member", { partySize: 2, isLeader: false }],
        ["while the party searches", { isSearching: true }],
    ] as const)(
        "names the controls sheet, not the lesson, where a press opens the sheet, with no line: %s (V-09, V-10)",
        (_case, change) => {
            for (const onboarding of [Onboarding.None, Onboarding.Done]) {
                const learn = find(
                    readHomeColumn(facts({ ...change, onboarding })),
                    HomeMode.Learn,
                );
                expect(learn.label).toBe(modeWords.learnSheet);
                expect(learn.line).toBeNull();
                expect(learn.tag).toBeNull();
                expect(learn.isEnabled).toBe(true);
            }
        },
    );

    it("closes every mode but Learn to play while the link is lost (V-11)", () => {
        const column = readHomeColumn(facts({ isConnected: false }));
        expect(column.notice).toBe(modeWords.offline);
        for (const button of column.buttons)
            expect(button.isEnabled).toBe(button.mode === HomeMode.Learn);
        expect(column.buttons.some((b) => b.isPrimary)).toBe(false);
    });

    it("closes the queues while the party searches and keeps Practice open with its line (V-14)", () => {
        const column = readHomeColumn(
            facts({ partySize: 2, isSearching: true, canCancelSearch: true }),
        );
        for (const mode of [HomeMode.Casual, HomeMode.Ranked])
            expect(find(column, mode).isEnabled).toBe(false);
        //  The searching mode alone says so, and carries the mark.
        expect(find(column, HomeMode.Casual).reason).toBe(modeWords.searching);
        expect(find(column, HomeMode.Ranked).reason).toBeNull();
        for (const button of column.buttons)
            expect(button.isSearched).toBe(button.mode === HomeMode.Casual);
        expect(find(column, HomeMode.Practice).isEnabled).toBe(true);
        expect(find(column, HomeMode.Practice).reason).toBe(
            modeWords.practiceSearching,
        );
        expect(find(column, HomeMode.Private).isEnabled).toBe(false);
        expect(column.buttons.some((b) => b.isPrimary)).toBe(false);
    });

    it.each([
        ["searching, Cancel open", true, modeWords.searching],
        ["cancelling or found, no Cancel", false, modeWords.searchEnding],
    ] as const)(
        "points the leader at Cancel only while the strip offers it: %s",
        (_case, canCancelSearch, reason) => {
            const column = readHomeColumn(
                facts({ isSearching: true, canCancelSearch }),
            );
            expect(find(column, HomeMode.Casual).reason).toBe(reason);
            expect(find(column, HomeMode.Ranked).reason).toBeNull();
        },
    );

    it.each([
        ["the leader", HomeMode.Casual, true],
        ["a member", HomeMode.Casual, false],
        ["the leader", HomeMode.Ranked, true],
        ["a member", HomeMode.Ranked, false],
    ] as const)(
        "says the match is joining once the search finds it, for %s in %s, and closes Practice (V-19)",
        (_case, searchMode, isLeader) => {
            const column = readHomeColumn(
                facts({
                    partySize: 2,
                    isLeader,
                    isSearching: true,
                    isMatchFound: true,
                    searchMode,
                }),
            );
            expect(find(column, searchMode).reason).toBe(
                modeWords.matchJoining,
            );
            expect(readClosedReason(column, HomeMode.Private)).toBe(
                modeWords.matchJoining,
            );
            //  The page leaves for the match, so Practice no longer opens,
            //  and the card says why rather than "while you search", for a
            //  member too, who could have been on a court of their own.
            const practice = find(column, HomeMode.Practice);
            expect(practice.isEnabled).toBe(false);
            expect(practice.reason).toBe(modeWords.matchJoining);
        },
    );

    it("marks Ranked and quiets the other cards while the party searches Ranked (V-14d)", () => {
        const column = readHomeColumn(
            facts({
                partySize: 2,
                isSearching: true,
                canCancelSearch: true,
                searchMode: HomeMode.Ranked,
            }),
        );
        for (const button of column.buttons) {
            expect(button.isSearched).toBe(button.mode === HomeMode.Ranked);
            if (button.mode !== HomeMode.Practice)
                expect(button.reason).toBe(
                    button.mode === HomeMode.Ranked
                        ? modeWords.searching
                        : null,
                );
        }
    });

    it("tells a member who searches, with no Cancel to press and Practice open for themselves (V-14, a member)", () => {
        const column = readHomeColumn(
            facts({ partySize: 2, isSearching: true, isLeader: false }),
        );
        expect(find(column, HomeMode.Casual).reason).toBe(
            modeWords.searchingByLeader("Jamie"),
        );
        for (const mode of [HomeMode.Ranked, HomeMode.Private])
            expect(find(column, mode).reason).toBeNull();
        const practice = find(column, HomeMode.Practice);
        expect(practice.isEnabled).toBe(true);
        expect(practice.reason).toBe(modeWords.practiceSearching);
        expect(practice.line).toBeNull();
    });

    it("counts down Ranked's block after an abandon, with Casual still primary (V-24)", () => {
        const column = readHomeColumn(facts({ rankedBlockedSeconds: 161 }));
        const ranked = find(column, HomeMode.Ranked);
        expect(ranked.isLocked).toBe(true);
        expect(ranked.isEnabled).toBe(false);
        expect(ranked.line).toBe(modeWords.rankedBlocked("2:41"));
        expect(find(column, HomeMode.Casual).isPrimary).toBe(true);
        expect(find(column, HomeMode.Casual).isEnabled).toBe(true);
    });

    it("says only Play Ranked for a player who never played, one in placements, and one with no rating, and the rank once earned", () => {
        for (const rank of [
            { kind: "new" },
            { kind: "placements", played: 3 },
            { kind: "unavailable" },
        ] as const) {
            const ranked = find(
                readHomeColumn(facts({ rank })),
                HomeMode.Ranked,
            );
            expect(ranked.label).toBe("Play Ranked");
            expect(ranked.line).toBeNull();
            expect(ranked.reason).toBeNull();
            expect(ranked.isEnabled).toBe(true);
        }
        expect(find(readHomeColumn(facts()), HomeMode.Ranked).line).toBe(
            "Gold II",
        );
    });

    it("keeps Ranked's block, cap and queue lines for a player in placements", () => {
        const placements = { kind: "placements", played: 3 } as const;
        const blocked = find(
            readHomeColumn(
                facts({ rank: placements, rankedBlockedSeconds: 161 }),
            ),
            HomeMode.Ranked,
        );
        expect(blocked.line).toBe(modeWords.rankedBlocked("2:41"));
        const capped = find(
            readHomeColumn(facts({ rank: placements, partySize: 3 })),
            HomeMode.Ranked,
        );
        expect(capped.line).toBe(modeWords.partyCap);
        //  One sentence that says what to do, which fits the card's line.
        expect(modeWords.partyCap).toBe("Play a Custom match.");
        const noQueue = find(
            readHomeColumn(facts({ rank: placements, hasQueueService: false })),
            HomeMode.Ranked,
        );
        expect(noQueue.line).toBeNull();
        expect(noQueue.reason).toBe(modeWords.rankedNeedsQueue);
    });

    it("closes Ranked with no queue service, and both queues while a member reconnects", () => {
        const noQueue = find(
            readHomeColumn(facts({ hasQueueService: false })),
            HomeMode.Ranked,
        );
        expect(noQueue.isEnabled).toBe(false);
        expect(noQueue.reason).toBe(modeWords.rankedNeedsQueue);
        const away = readHomeColumn(facts({ partySize: 2, awayName: "Alex" }));
        for (const mode of [HomeMode.Casual, HomeMode.Ranked]) {
            expect(find(away, mode).isEnabled).toBe(false);
            expect(find(away, mode).reason).toBe(modeWords.memberAway("Alex"));
        }
        expect(find(away, HomeMode.Private).isEnabled).toBe(false);
        expect(away.buttons.filter((button) => button.isPrimary)).toEqual([
            find(away, HomeMode.Practice),
        ]);
    });

    it("says the queues wait for a member in another room to come back, not to reconnect", () => {
        const away = readHomeColumn(
            facts({ partySize: 2, awayName: "Ann", isAwayElsewhere: true }),
        );
        for (const mode of [HomeMode.Casual, HomeMode.Ranked])
            expect(find(away, mode).reason).toBe(
                "Waiting for Ann to come back",
            );
        expect(away.away).toBe(null);
    });

    it("names the ticket's players on a member's party plate once the lead left the ticket", () => {
        const column = readHomeColumn(
            facts({
                isLeader: false,
                partySize: 2,
                leaderName: "Alex",
                isSearching: true,
                searchingNames: ["You", "Jamie"],
            }),
        );
        expect(column.memberParty?.status).toBe("You and Jamie are searching");
    });

    it("shows the wait for a member in another room on the locked queues, not the cap", () => {
        const column = readHomeColumn(
            facts({ partySize: 3, awayName: "Bo", isAwayElsewhere: true }),
        );
        for (const mode of [HomeMode.Casual, HomeMode.Ranked]) {
            expect(find(column, mode).line).not.toBe(modeWords.partyCap);
            expect(find(column, mode).reason).toBe(
                "Waiting for Bo to come back",
            );
        }
    });

    it("names the leader's way on while a member reconnects, and how long the hold can last", () => {
        const away = readHomeColumn(
            facts({
                partySize: 2,
                awayName: "Bea",
                awayId: "bea",
                awayHoldSeconds: 42,
            }),
        );
        expect(away.away).toEqual({ id: "bea", name: "Bea" });
        expect(find(away, HomeMode.Casual).reason).toBe(
            "Waiting up to 0:42 for Bea to reconnect",
        );
        //  A member cannot remove, and a seat with no id cannot be named.
        expect(
            readHomeColumn(
                facts({
                    partySize: 2,
                    isLeader: false,
                    awayName: "Bea",
                    awayId: "bea",
                }),
            ).away,
        ).toBeNull();
        expect(
            readHomeColumn(facts({ partySize: 2, awayName: "Bea" })).away,
        ).toBeNull();
    });

    it("closes both queues with the time left while the platform asks the party to wait, Private match open and no card gold", () => {
        const waiting = readHomeColumn(facts({ searchWaitSeconds: 4 }));
        for (const mode of [HomeMode.Casual, HomeMode.Ranked]) {
            expect(find(waiting, mode).isEnabled).toBe(false);
            expect(find(waiting, mode).reason).toBe(
                modeWords.searchAgain("0:04"),
            );
        }
        expect(find(waiting, HomeMode.Private).isEnabled).toBe(true);
        //  Casual, the lead, is closed, so no card is gold.
        expect(waiting.buttons.filter((b) => b.isPrimary)).toEqual([]);
    });
});

describe("readClosedReason", () => {
    //  Why a closed card does nothing, wherever the column keeps it: the
    //  card's reason, the cap's or the block's line on a locked card, or
    //  the column's notice for a member or a lost link.
    it.each<[string, Partial<HomeFacts>, string | null]>([
        ["an open queue", {}, null],
        ["three players", { partySize: 3 }, modeWords.partyCap],
        ["four players", { partySize: 4 }, modeWords.partyCap],
        [
            "an idle member of two",
            { partySize: 2, isLeader: false },
            modeWords.memberLine("Jamie"),
        ],
        [
            "the leader's search",
            { isSearching: true, canCancelSearch: true },
            modeWords.searching,
        ],
        [
            "a member during the leader's search",
            { partySize: 2, isLeader: false, isSearching: true },
            modeWords.searchingByLeader("Jamie"),
        ],
        [
            "the platform's wait",
            { searchWaitSeconds: 12 },
            modeWords.searchAgain(formatSearchTime(12)),
        ],
        [
            "a block after an abandon",
            { rankedBlockedSeconds: 90 },
            modeWords.rankedBlocked(formatSearchTime(90)),
        ],
        [
            "no queue service",
            { hasQueueService: false },
            modeWords.rankedNeedsQueue,
        ],
        ["a lost link", { isConnected: false }, modeWords.offline],
    ])("Ranked for %s", (_, change, reason) => {
        const column = readHomeColumn(facts(change));
        expect(readClosedReason(column, HomeMode.Ranked)).toBe(reason);
    });
});

describe("readSearchWaitSeconds", () => {
    it.each([
        [24.25, 20, 5],
        [24.25, 24, 1],
        [24.25, 24.25, 0],
        [24.25, 24.5, 0],
        [0, 12, 0],
    ])(
        "a deadline at %s with the room's clock at %s leaves %s seconds",
        (deadline, now, seconds) => {
            expect(readSearchWaitSeconds(deadline, now)).toBe(seconds);
        },
    );
});

describe("readLearnPress", () => {
    it("starts the lesson for a connected leader alone and idle, and opens the controls sheet otherwise (V-10)", () => {
        expect(readLearnPress(facts())).toBe(LearnPress.Lesson);
        expect(readLearnPress(facts({ partySize: 2 }))).toBe(LearnPress.Sheet);
        expect(readLearnPress(facts({ isLeader: false }))).toBe(
            LearnPress.Sheet,
        );
        expect(readLearnPress(facts({ isSearching: true }))).toBe(
            LearnPress.Sheet,
        );
        expect(readLearnPress(facts({ isConnected: false }))).toBe(
            LearnPress.Sheet,
        );
    });
});

describe("isFirstRunShown", () => {
    it("opens the prompt for a solo newcomer who leads, and never for an invited friend, a returning player or a search (V-01, V-09)", () => {
        const newcomer = facts({ onboarding: Onboarding.None });
        expect(isFirstRunShown(newcomer)).toBe(true);
        expect(isFirstRunShown({ ...newcomer, isLeader: false })).toBe(false);
        expect(isFirstRunShown({ ...newcomer, partySize: 2 })).toBe(false);
        expect(isFirstRunShown({ ...newcomer, isSearching: true })).toBe(false);
        expect(isFirstRunShown({ ...newcomer, isConnected: false })).toBe(
            false,
        );
        for (const onboarding of [Onboarding.Skipped, Onboarding.Done])
            expect(isFirstRunShown(facts({ onboarding }))).toBe(false);
    });
});

describe("the home's words", () => {
    it("says what a player can do, not what happens by itself", () => {
        expect(stripWords.rankedSlow).toBe(
            "Ranked is slow now. Cancel to try Quick Play.",
        );
    });

    it("leaves Play again out of a failed rejoin, since the Retry beside it tries again", () => {
        for (const notice of [
            ConnectionNotice.Failed,
            ConnectionNotice.RejoinFailedSaved,
            ConnectionNotice.RejoinFailedNotSaved,
        ]) {
            const text = connectionText[notice];
            expect(text).toBeDefined();
            expect(text).not.toMatch(/play again/i);
        }
        expect(connectionText[ConnectionNotice.RejoinFailedSaved]).toBe(
            "Couldn't rejoin the game. Your progress was saved.",
        );
    });

    it.each([
        [
            "a pair searching Ranked",
            { partySize: 2, searchMode: HomeMode.Ranked },
        ],
        [
            "a pair searching Casual",
            { partySize: 2, searchMode: HomeMode.Casual },
        ],
        ["a solo searching", { partySize: 1, searchMode: HomeMode.Ranked }],
    ] as const)(
        "holds Invite for the whole search, whatever its size: %s (V-14d)",
        (_case, change) => {
            expect(isInviteHeld(facts({ ...change, isSearching: true }))).toBe(
                true,
            );
            expect(isInviteHeld(facts({ ...change, isSearching: false }))).toBe(
                false,
            );
        },
    );
});
