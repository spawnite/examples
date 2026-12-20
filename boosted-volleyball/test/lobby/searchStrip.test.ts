// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    readSearchStrip,
    readTicketNames,
    readSearchEndNotice,
    readSearchEndPlay,
    type StripFacts,
} from "../../src/lobby/searchStrip";
import { stripWords } from "../../src/lobby/homeContent";
import { HomeMode } from "../../src/lobby/homeModes";
import { describeSearchEnd } from "../../src/lobby/menuContent";
import { SearchState, searchPartyChanged } from "../../src/lobby/search";

//  The search strip as data, for each state the lobby wireframes draw
//  (V-14 to V-19), read from the lobby's replicated search alone.

/** The leader Jamie's Casual search, 22 seconds in, nobody new. */
function facts(change: Partial<StripFacts> = {}): StripFacts {
    return {
        search: SearchState.Searching,
        queueName: "casual",
        elapsedSeconds: 22,
        isLeader: true,
        leaderName: "Jamie",
        partySize: 1,
        newMemberName: null,
        isCancelPressed: false,
        queuedNames: ["Jamie"],
        isQueued: true,
        isLeaderQueued: true,
        ...change,
    };
}

describe("readSearchStrip", () => {
    it("shows nothing with no search", () => {
        expect(readSearchStrip(facts({ search: SearchState.Idle }))).toBe(null);
        expect(readSearchStrip(facts({ search: "timed-out" }))).toBe(null);
    });

    it("shows the mode, the clock, the bots' line and Cancel for a Casual search (V-14)", () => {
        expect(readSearchStrip(facts())).toEqual({
            title: stripWords.searching("Quick Play"),
            clock: "0:22",
            line: stripWords.casualFilling,
            canCancel: true,
            isWorking: true,
            nextMode: HomeMode.Casual,
        });
        expect(
            readSearchStrip(
                facts({ search: SearchState.Joining, elapsedSeconds: 0 }),
            )?.title,
        ).toBe(stripWords.searching("Quick Play"));
    });

    it("says when bots may fill a Casual search's seats, and that they may once it passes that second", () => {
        expect(readSearchStrip(facts({ elapsedSeconds: 19 }))?.line).toBe(
            stripWords.casualFill,
        );
        expect(readSearchStrip(facts({ elapsedSeconds: 20 }))?.line).toBe(
            stripWords.casualFilling,
        );
    });

    it("tells a member who searches and who cancels, with no Cancel", () => {
        expect(readSearchStrip(facts({ isLeader: false }))).toEqual({
            title: stripWords.memberSearching("Jamie", "Quick Play"),
            clock: "0:22",
            line: stripWords.memberLine("Jamie"),
            canCancel: false,
            isWorking: true,
            nextMode: null,
        });
    });

    it("holds Cancel back while a cancel runs", () => {
        const strip = readSearchStrip(
            facts({ search: SearchState.Cancelling }),
        );
        expect(strip?.title).toBe(stripWords.cancelling);
        expect(strip?.canCancel).toBe(false);
    });

    it("says a Ranked search past a minute is slow and that Casual is Cancel, then Quick Play (V-15 at launch)", () => {
        const slow = facts({ queueName: "ranked", elapsedSeconds: 62 });
        expect(readSearchStrip(slow)).toEqual({
            title: stripWords.searching("Ranked"),
            clock: "1:02",
            line: stripWords.rankedSlow,
            canCancel: true,
            isWorking: true,
            nextMode: HomeMode.Casual,
        });
        expect(
            readSearchStrip({ ...slow, elapsedSeconds: 59 })?.line,
        ).toBeNull();
    });

    it.each([
        { queueName: "casual", mode: HomeMode.Casual },
        { queueName: "ranked", mode: HomeMode.Ranked },
    ])(
        "names a friend whose arrival cancels a $queueName search, with that mode's Play next for the leader (V-16)",
        ({ queueName, mode }) => {
            const cancelling = facts({
                search: SearchState.Cancelling,
                queueName,
                partySize: 2,
                newMemberName: "Alex",
            });
            expect(readSearchStrip(cancelling)).toEqual({
                title: stripWords.friendCancels("Alex"),
                clock: null,
                line: stripWords.friendCancelsLine,
                canCancel: false,
                isWorking: true,
                nextMode: mode,
            });
            //  A member's page cannot tell the leader's Cancel from the
            //  room's, so it reads a plain cancel.
            expect(readSearchStrip({ ...cancelling, isLeader: false })).toEqual(
                expect.objectContaining({
                    title: stripWords.cancelling,
                    line: null,
                    nextMode: null,
                }),
            );
        },
    );

    it("reads a cancel the leader pressed as the leader's own, a friend beside it or not, with no Play of the room's", () => {
        expect(
            readSearchStrip(
                facts({
                    search: SearchState.Cancelling,
                    queueName: "ranked",
                    partySize: 2,
                    newMemberName: "Alex",
                    isCancelPressed: true,
                }),
            ),
        ).toEqual({
            title: stripWords.cancelling,
            clock: null,
            line: null,
            canCancel: false,
            isWorking: true,
            nextMode: null,
        });
    });

    it("reads a cancel with a third player in it as the leader's own", () => {
        expect(
            readSearchStrip(
                facts({
                    search: SearchState.Cancelling,
                    partySize: 3,
                    newMemberName: "Sam",
                }),
            ),
        ).toMatchObject({ title: stripWords.cancelling, line: null });
    });

    it("reads a cancel that returns to searching as the search it was, Cancel back", () => {
        const returned = readSearchStrip(
            facts({ search: SearchState.Searching, elapsedSeconds: 35 }),
        );
        expect(returned).toMatchObject({
            title: stripWords.searching("Quick Play"),
            clock: "0:35",
            canCancel: true,
            isWorking: true,
        });
    });

    it("keeps a search going beside a friend it could not take, Casual next for the pair (V-18 at launch)", () => {
        expect(
            readSearchStrip(
                facts({
                    queueName: "ranked",
                    elapsedSeconds: 46,
                    partySize: 2,
                    newMemberName: "Alex",
                }),
            ),
        ).toEqual({
            title: stripWords.searching("Ranked"),
            clock: "0:46",
            line: stripWords.friendKeepsGoing("Alex"),
            canCancel: true,
            isWorking: true,
            nextMode: HomeMode.Casual,
        });
    });

    it("offers no search together to a party the queues no longer take", () => {
        const three = readSearchStrip(
            facts({ partySize: 3, newMemberName: "Sam" }),
        );
        expect(three).toMatchObject({
            line: stripWords.casualFilling,
            nextMode: HomeMode.Casual,
        });
        expect(
            readSearchStrip(
                facts({
                    queueName: "ranked",
                    partySize: 3,
                    newMemberName: "Sam",
                }),
            ),
        ).toMatchObject({ line: null, nextMode: HomeMode.Casual });
    });

    describe("a third player beside a pair's search", () => {
        /** Jamie and Alex search; Sam came third, past what the queues take. */
        const pair = {
            partySize: 3,
            newMemberName: "Sam",
            queuedNames: ["Jamie", "Alex"],
        };

        it("tells the player left out who searches, with nothing to press", () => {
            expect(
                readSearchStrip(
                    facts({ ...pair, isLeader: false, isQueued: false }),
                ),
            ).toEqual({
                title: "Jamie and Alex are searching for Quick Play",
                clock: "0:22",
                line: null,
                canCancel: false,
                isWorking: true,
                nextMode: null,
            });
            expect(
                readSearchStrip(
                    facts({
                        ...pair,
                        search: SearchState.Found,
                        isLeader: false,
                        isQueued: false,
                    }),
                ),
            ).toMatchObject({
                title: "Jamie and Alex found a match",
                canCancel: false,
                isWorking: false,
            });
        });

        it("keeps Cancel for a leader the lead passed to mid-search", () => {
            expect(
                readSearchStrip(
                    facts({ ...pair, isLeader: true, isQueued: false }),
                )?.canCancel,
            ).toBe(true);
        });

        it("names only the searchers whose names have arrived", () => {
            expect(
                readSearchStrip(
                    facts({
                        ...pair,
                        queuedNames: ["", "Alex"],
                        isLeader: false,
                        isQueued: false,
                    }),
                )?.title,
            ).toBe("Alex is searching for Quick Play");
        });

        it("tells the left-out player whose searchers have no names yet that friends search, never that they join", () => {
            const unnamed = {
                ...pair,
                queuedNames: ["", ""],
                isLeader: false,
                isQueued: false,
            };
            expect(readSearchStrip(facts(unnamed))?.title).toBe(
                "Your friends are searching for Quick Play",
            );
            expect(
                readSearchStrip(
                    facts({ ...unnamed, search: SearchState.Found }),
                ),
            ).toMatchObject({
                title: "Your friends found a match",
                line: null,
            });
        });

        it("names the ticket's players to the pair once the lead passed to the player left out", () => {
            expect(
                readSearchStrip(
                    facts({
                        ...pair,
                        queuedNames: ["You", "Jamie"],
                        isLeader: false,
                        leaderName: "Sam",
                        isLeaderQueued: false,
                    }),
                ),
            ).toMatchObject({
                title: "You and Jamie are searching for Quick Play",
                line: stripWords.memberLine("Sam"),
                canCancel: false,
            });
        });

        it("says You are searching where this player alone stays on the ticket", () => {
            expect(stripWords.othersSearching(["You"], "Ranked")).toBe(
                "You are searching for Ranked",
            );
        });

        it("never promises the pair's next match to the third player", () => {
            expect(
                readSearchStrip(facts({ ...pair, search: SearchState.Found }))
                    ?.title,
            ).toBe(stripWords.found);
        });
    });

    it("turns into the found banner with no Cancel (V-19), and names a friend a claim beat the cancel to", () => {
        expect(readSearchStrip(facts({ search: SearchState.Found }))).toEqual({
            title: stripWords.found,
            clock: null,
            line: stripWords.foundLine("Quick Play"),
            canCancel: false,
            isWorking: false,
            nextMode: null,
        });
        expect(
            readSearchStrip(
                facts({ search: SearchState.Found, newMemberName: "Alex" }),
            )?.title,
        ).toBe(stripWords.foundBeforeCancel("Alex"));
    });

    it("says the match came before a Cancel the queue could not take, with no Cancel left to press (item 9)", () => {
        //  The queue matched the ticket before the leader's Cancel reached
        //  it: the room cannot honour the Cancel, so the strip says why the
        //  page joins anyway.
        expect(
            readSearchStrip(
                facts({ search: SearchState.Found, isCancelPressed: true }),
            ),
        ).toMatchObject({
            title: stripWords.found,
            line: stripWords.foundOverCancel("Quick Play"),
            canCancel: false,
            nextMode: null,
        });
    });
});

describe("readSearchEndNotice", () => {
    const pair = {
        partySize: 2,
        isLeader: true,
        isCancelPressed: false,
        play: "Quick Play",
        mode: HomeMode.Casual,
    };

    it("explains Ranked sign-in to a solo guest and a party separately", () => {
        const ranked = { ...pair, play: "Play Ranked", mode: HomeMode.Ranked };
        expect(
            readSearchEndNotice("sign-in-needed", { ...ranked, partySize: 1 }),
        ).toBe("Sign in to play Ranked.");
        expect(readSearchEndNotice("sign-in-needed", ranked)).toBe(
            "Everyone in your party must sign in to play Ranked.",
        );
    });

    it("asks the leader of a pair whose search a friend's arrival cancelled to search together in the same mode (V-17)", () => {
        expect(readSearchEndNotice(searchPartyChanged, pair)).toBe(
            stripWords.cancelledForFriend("Quick Play"),
        );
        expect(
            readSearchEndNotice(searchPartyChanged, {
                ...pair,
                play: "Play Ranked",
            }),
        ).toBe(stripWords.cancelledForFriend("Play Ranked"));
        //  It opens with the party change's own sentence, as every page's.
        expect(stripWords.cancelledForFriend("Quick Play")).toBe(
            `${describeSearchEnd(searchPartyChanged)} Press Quick Play to search together.`,
        );
    });

    it("reads the party's change as the menu does for a member, a party of three or one, and a cancel the leader pressed", () => {
        for (const change of [
            { isLeader: false },
            { partySize: 3 },
            //  A party that shrank to one has nobody to search with.
            { partySize: 1 },
            { isCancelPressed: true },
        ])
            expect(
                readSearchEndNotice(searchPartyChanged, { ...pair, ...change }),
            ).toBe(describeSearchEnd(searchPartyChanged));
    });

    it("reads every other end as the menu does, and nothing while a search runs or none ran", () => {
        expect(
            readSearchEndNotice("dropped", { ...pair, play: "Play Ranked" }),
        ).toBe(describeSearchEnd("dropped", "Play Ranked"));
        expect(readSearchEndNotice(SearchState.Idle, pair)).toBeNull();
        expect(readSearchEndNotice(SearchState.Searching, pair)).toBeNull();
    });
});

describe("readSearchEndPlay", () => {
    const pair = {
        partySize: 2,
        isLeader: true,
        isCancelPressed: false,
        play: "Play Ranked",
        mode: HomeMode.Ranked,
    };

    it("names the Play the friend's-arrival notice asks the pair's leader to press, from the searched mode", () => {
        expect(readSearchEndPlay(searchPartyChanged, pair)).toBe(
            HomeMode.Ranked,
        );
        expect(
            readSearchEndPlay(searchPartyChanged, {
                ...pair,
                play: "Quick Play",
                mode: HomeMode.Casual,
            }),
        ).toBe(HomeMode.Casual);
    });

    it("names none where the notice asks nobody to search together", () => {
        for (const change of [
            { isLeader: false },
            { partySize: 3 },
            { partySize: 1 },
            //  A pressed Cancel keeps its own Play, Quick Play.
            { isCancelPressed: true },
        ])
            expect(
                readSearchEndPlay(searchPartyChanged, { ...pair, ...change }),
            ).toBeNull();
        expect(readSearchEndPlay("dropped", pair)).toBeNull();
        expect(readSearchEndPlay(SearchState.Idle, pair)).toBeNull();
        expect(readSearchEndPlay(SearchState.Searching, pair)).toBeNull();
    });
});

describe("readTicketNames", () => {
    it("lists the ticket's players in the party's order, this player first as You", () => {
        expect(
            readTicketNames({
                memberIds: ["jamie", "me", "sam"],
                names: ["Jamie", "Me", "Sam"],
                queued: new Set(["jamie", "me"]),
                myId: "me",
            }),
        ).toEqual(["You", "Jamie"]);
        expect(
            readTicketNames({
                memberIds: ["jamie", "me", "sam"],
                names: ["Jamie", "Me", "Sam"],
                queued: new Set(["jamie", "sam"]),
                myId: "me",
            }),
        ).toEqual(["Jamie", "Sam"]);
    });
});
