// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    cancellingForPartyChange,
    cancelWaitSeconds,
    decideLobbySearch,
    idleOwnedSearch,
    idleSearchPublication,
    searchDropped,
    searchPartyChanged,
    searchUnanswered,
    SearchState,
    type SearchHeard,
    type TicketView,
} from "../../src/lobby/search";

const waiting: TicketView = {
    id: "t1",
    queueName: "ranked",
    joinedAtSeconds: 42,
    playerIds: ["Ada", "Bo"],
    waitingIds: [],
    claimCount: 0,
    isMatched: false,
    matchId: null,
};
const foreign = {
    ...waiting,
    id: "t2",
    playerIds: ["Cy"],
    waitingIds: ["Ada"],
};
const found = {
    ticketId: waiting.id,
    matchId: "m1",
    playerIds: ["Ada", "Bo"],
    queueName: "ranked",
    claimCount: 1,
    isForeign: false,
};
const foreignFound = {
    ...found,
    ticketId: foreign.id,
    matchId: "m2",
    playerIds: ["Cy", "Ada"],
    isForeign: true,
};
const cancelled = { ticketId: waiting.id, reason: "left" };

function heard(change: Partial<SearchHeard> = {}): SearchHeard {
    return {
        nowSeconds: 100,
        isQueueless: false,
        memberIds: ["Ada", "Bo"],
        partyKey: "Ada\nBo",
        joins: [],
        leaves: [],
        tickets: [],
        ends: [],
        founds: [],
        returnedTicketIds: [],
        returnedClaims: [],
        ...change,
    };
}

function joined(
    reason: string | null = null,
    ticketId = reason === null ? waiting.id : null,
) {
    return { request: 7, reason, ticketId, retryAfterSeconds: null };
}

type Outcome = NonNullable<SearchHeard["leaves"][number]["target"]>["outcome"];

/** An outcome the engine may add later, which this lobby does not know. */
const laterOutcome = "a-later-outcome" as Outcome;

/** The answer to leave `request`, with no outcome where `outcome` is
 *  null, as a lost answer has. */
function left(outcome: Outcome | null = "ended", request = 8, claimCount = 1) {
    return {
        request,
        target: outcome === null ? null : { outcome, claimCount },
    };
}

const searching = {
    ...idleOwnedSearch,
    search: SearchState.Searching,
    ticketId: waiting.id,
    queueName: waiting.queueName,
    queuedFor: "Ada\nBo",
    listUntil: 160,
    wasListed: true,
};

const joining = {
    ...searching,
    search: SearchState.Joining,
    ticketId: "",
    wasListed: false,
    listUntil: 0,
    joinRequest: 7,
};

const cancelling = {
    ...searching,
    search: SearchState.Cancelling,
    stopUntil: 100 + cancelWaitSeconds,
    leaveRequest: 8,
};

const empty = { owned: idleOwnedSearch, publication: idleSearchPublication };

function step(
    owned: typeof idleOwnedSearch,
    change: Partial<SearchHeard> = {},
) {
    return decideLobbySearch({ ...empty, owned }, heard(change));
}

describe("the lobby's intent", () => {
    it("recovers a live waiting ticket and uses its age and presser roster", () => {
        expect(step(idleOwnedSearch, { tickets: [waiting] }).shown).toEqual({
            search: SearchState.Searching,
            searchSince: 42,
            queueName: "ranked",
            queuedFor: "Ada\nBo",
        });
    });

    it("uses a successful Join before the list shows its ticket", () => {
        const joinedWithoutListing = step(joining, { joins: [joined()] });
        expect(joinedWithoutListing.owned).toMatchObject({
            search: SearchState.Searching,
            ticketId: waiting.id,
        });
        expect(
            step(joinedWithoutListing.owned, { tickets: [waiting] }).owned
                .listUntil,
        ).toBe(0);
    });

    it("names a Cancel pressed before the join's answer by the join", () => {
        const pending = { ...joining, search: SearchState.Cancelling };
        expect(step(pending).leave).toEqual({
            playerIds: ["Ada", "Bo"],
            target: { joinRequest: 7 },
        });
        expect(
            step(pending, { joins: [joined()], memberIds: ["Bo"] }).leave,
        ).toEqual({ playerIds: ["Bo"], target: { ticketId: waiting.id } });
        expect(
            step(pending, { joins: [joined("already-queued")] }).leave,
        ).toBeNull();
        expect(
            step(pending, { joins: [joined()], ends: [cancelled] }).leave,
        ).toBeNull();
    });

    it.for([
        { input: SearchState.Cancelling, outcome: SearchState.Idle },
        { input: "cancelling-group-changed", outcome: searchPartyChanged },
    ])(
        "sends one leave per stop and reports $outcome on release",
        ({ input, outcome }) => {
            const stopped = step(
                { ...searching, search: input },
                { tickets: [waiting] },
            );
            expect(stopped.shown.search).toBe(SearchState.Cancelling);
            expect(stopped.leave).toEqual({
                playerIds: ["Ada", "Bo"],
                target: { ticketId: waiting.id },
            });
            stopped.owned.leaveRequest = 8;

            const waitingForEnd = decideLobbySearch(
                stopped,
                heard({ tickets: [waiting] }),
            );
            expect(waitingForEnd.shown.search).toBe(SearchState.Cancelling);
            expect(waitingForEnd.leave).toBeNull();

            const ended = decideLobbySearch(
                waitingForEnd,
                heard({ tickets: [waiting], leaves: [left()] }),
            );
            expect(ended.shown.search).toBe(outcome);
            expect(ended.shown.queuedFor).toBe("");
            expect(ended.leave).toBeNull();
            expect(
                decideLobbySearch(ended, heard({ tickets: [waiting] })).shown
                    .search,
            ).toBe(outcome);
        },
    );

    it.each([SearchState.Cancelling, "cancelling-group-changed"])(
        "withholds a %s leave if the claim publishes before the write",
        (search) => {
            const decision = step(
                { ...searching, search },
                { founds: [found] },
            );
            expect(decision.shown.search).toBe(SearchState.Found);
            expect(decision.movingIds).toEqual(["Ada", "Bo"]);
            expect(decision.leave).toBeNull();
        },
    );

    it.each([SearchState.Cancelling, cancellingForPartyChange])(
        "ends a %s stop when the join it named answers unavailable",
        (search) => {
            const pending = { ...joining, search, stopUntil: 110 };
            const ended = step(pending, { joins: [joined(searchUnanswered)] });
            expect(ended.shown.search).toBe(
                search === SearchState.Cancelling
                    ? SearchState.Idle
                    : searchPartyChanged,
            );
            expect(ended.leave).toBeNull();
        },
    );

    it.each([
        { partyKey: "Ada\nBo", search: SearchState.Idle, playHere: true },
        { partyKey: "Ada", search: searchPartyChanged, playHere: false },
    ])(
        "uses the local Casual fallback only with the pressed roster ($partyKey)",
        ({ partyKey, search, playHere }) => {
            const change = {
                isQueueless: true,
                partyKey,
                joins: [joined(searchUnanswered)],
            };
            const noService = step(joining, change);
            expect(noService.shown.search).toBe(search);
            expect(noService.playHere).toBe(playHere);
            const cancelled = step(
                { ...joining, search: SearchState.Cancelling },
                change,
            );
            expect(cancelled.playHere).toBe(false);
            expect(cancelled.shown.search).toBe(SearchState.Idle);
        },
    );

    it("keeps a newer search through another ticket's end and shows its own reason", () => {
        expect(
            step(searching, {
                tickets: [waiting],
                ends: [{ ticketId: foreign.id, reason: "timed-out" }],
            }).shown.search,
        ).toBe(SearchState.Searching);
        expect(
            step(searching, {
                ends: [{ ticketId: waiting.id, reason: "timed-out" }],
            }).shown.search,
        ).toBe("timed-out");
    });

    it("drops a missing previously listed ticket and recovers it if it lists again", () => {
        const dropped = step(searching);
        expect(dropped.shown.search).toBe(searchDropped);
        const recovered = step(dropped.owned, { tickets: [waiting] });
        expect(recovered.shown.search).toBe(SearchState.Searching);
        expect(recovered.leave).toBeNull();
    });

    it("remembers the platform's requeue time", () => {
        const flooded = step(joining, {
            joins: [{ ...joined("flooded"), retryAfterSeconds: 12 }],
        });
        expect(flooded.searchAgainAt).toBe(112);
        expect(flooded.shown.search).toBe("flooded");
    });
});

describe("the stop's answer", () => {
    const stoppers = [
        { stopper: "the leader's Cancel", search: SearchState.Cancelling },
        { stopper: "the room's own stop", search: cancellingForPartyChange },
    ];
    const ends: {
        outcome: Outcome;
        stopper: (typeof stoppers)[number];
        shows: string;
    }[] = [
        { outcome: "ended", stopper: stoppers[0], shows: SearchState.Idle },
        { outcome: "ended", stopper: stoppers[1], shows: searchPartyChanged },
        {
            outcome: "not-queued",
            stopper: stoppers[0],
            shows: SearchState.Idle,
        },
        {
            outcome: "not-queued",
            stopper: stoppers[1],
            shows: searchPartyChanged,
        },
    ];

    it.each(ends)(
        "ends $stopper.stopper on $outcome and ignores repeat waiting listings",
        ({ outcome, stopper, shows }) => {
            const settled = step(
                { ...cancelling, search: stopper.search },
                { tickets: [waiting], leaves: [left(outcome)] },
            );
            expect(settled.shown.search).toBe(shows);
            expect(settled.movingIds).toEqual([]);
            const stale = step(settled.owned, { tickets: [waiting] });
            expect(stale.shown.search).toBe(shows);
            expect(stale.leave).toBeNull();
        },
    );

    it("ends a stop on not-queued before any ticket was known", () => {
        const pending = {
            ...joining,
            search: SearchState.Cancelling,
            joinRequest: 0,
            leaveRequest: 8,
            stopUntil: 110,
        };
        expect(
            step(pending, { leaves: [left("not-queued")] }).shown.search,
        ).toBe(SearchState.Idle);
    });

    it.each(stoppers)(
        "waits for publication on already-matched ($stopper)",
        ({ search }) => {
            const settled = step(
                { ...cancelling, search },
                { tickets: [waiting], leaves: [left("already-matched")] },
            );
            expect(settled.shown.search).toBe(SearchState.Cancelling);
            const later = step(settled.owned, {
                nowSeconds: 200,
                tickets: [waiting],
            });
            expect(later.shown.search).toBe(SearchState.Cancelling);
            expect(later.leave).toBeNull();
            expect(step(later.owned, { founds: [found] }).shown.search).toBe(
                SearchState.Found,
            );
            expect(step(later.owned, { ends: [cancelled] }).shown.search).toBe(
                search === SearchState.Cancelling
                    ? SearchState.Idle
                    : searchPartyChanged,
            );
        },
    );

    it("leaves Cancelling when a listed ticket disappears after already-matched", () => {
        const settled = step(cancelling, {
            tickets: [waiting],
            leaves: [left("already-matched")],
        });
        expect(settled.shown.search).toBe(SearchState.Cancelling);
        const dropped = decideLobbySearch(settled, heard({ nowSeconds: 101 }));
        expect(dropped.shown.search).toBe(searchDropped);
        expect(dropped.leave).toBeNull();
    });

    it("leaves Cancelling at the Join grace bound if an already-matched ticket never lists", () => {
        const settled = step(
            { ...cancelling, wasListed: false },
            { leaves: [left("already-matched")] },
        );
        expect(settled.shown.search).toBe(SearchState.Cancelling);
        expect(
            decideLobbySearch(settled, heard({ nowSeconds: 159 })).shown.search,
        ).toBe(SearchState.Cancelling);
        const dropped = decideLobbySearch(settled, heard({ nowSeconds: 160 }));
        expect(dropped.shown.search).toBe(searchDropped);
        expect(dropped.leave).toBeNull();
    });

    it.each(stoppers)(
        "searches on when a ticket another room pressed answers not-owner ($stopper)",
        ({ search }) => {
            //  The lobby took this ticket up from the list, with no press.
            const theirs = step(idleOwnedSearch, { tickets: [waiting] });
            expect(theirs.shown.search).toBe(SearchState.Searching);
            const stopping = step(
                { ...theirs.owned, search },
                { tickets: [waiting] },
            );
            expect(stopping.leave?.target).toEqual({ ticketId: waiting.id });
            stopping.owned.leaveRequest = 8;
            const refused = decideLobbySearch(
                stopping,
                heard({ tickets: [waiting], leaves: [left("not-owner")] }),
            );
            expect(refused.shown.search).toBe(SearchState.Searching);
            expect(refused.leave).toBeNull();
            const later = decideLobbySearch(
                refused,
                heard({ nowSeconds: 200, tickets: [waiting] }),
            );
            expect(later.shown.search).toBe(SearchState.Searching);
            expect(later.leave).toBeNull();
        },
    );

    it.each([null, laterOutcome])(
        "reads the ticket at the bound after an answer with outcome %s",
        (outcome) => {
            const stillWaiting = step(cancelling, {
                tickets: [waiting],
                leaves: [left(outcome)],
            });
            expect(stillWaiting.shown.search).toBe(SearchState.Cancelling);
            expect(stillWaiting.leave).toBeNull();
            const atBound = decideLobbySearch(
                stillWaiting,
                heard({ nowSeconds: 110, tickets: [waiting] }),
            );
            expect(atBound.shown.search).toBe(SearchState.Searching);
            expect(atBound.leave).toBeNull();
            const press = { ...atBound.owned, search: SearchState.Cancelling };
            expect(
                decideLobbySearch(
                    { ...atBound, owned: press },
                    heard({ nowSeconds: 111, tickets: [waiting] }),
                ).leave?.target,
            ).toEqual({ ticketId: waiting.id });
        },
    );

    it.each([true, false])(
        "offers a further Cancel at the bound only if the ticket still waits (%s)",
        (isListed) => {
            const atBound = step(cancelling, {
                nowSeconds: 100 + cancelWaitSeconds,
                tickets: isListed ? [waiting] : [],
                leaves: [left(null)],
            });
            expect(atBound.shown.search).toBe(
                isListed ? SearchState.Searching : searchUnanswered,
            );
            expect(atBound.leave).toBeNull();
        },
    );

    it("holds the bound while the join a stop named has not answered", () => {
        const pending = {
            ...joining,
            search: SearchState.Cancelling,
            stopUntil: 110,
        };
        expect(step(pending, { nowSeconds: 200 }).shown.search).toBe(
            SearchState.Cancelling,
        );
    });

    it.each(stoppers)(
        "stops again when the claim it met gives the ticket back ($stopper)",
        ({ search }) => {
            const met = step(
                { ...cancelling, search },
                { tickets: [waiting], leaves: [left("already-matched")] },
            );
            const moving = decideLobbySearch(met, heard({ founds: [found] }));
            expect(moving.shown.search).toBe(SearchState.Found);
            const givenBack = { ...waiting, claimCount: 1 };
            const again = decideLobbySearch(
                moving,
                heard({ nowSeconds: 120, tickets: [givenBack] }),
            );
            expect(again.shown.search).toBe(SearchState.Cancelling);
            expect(again.movingIds).toEqual([]);
            expect(again.leave).toEqual({
                playerIds: ["Ada", "Bo"],
                target: { ticketId: waiting.id },
            });
            again.owned.leaveRequest = 9;
            expect(again.owned.stopUntil).toBe(120 + cancelWaitSeconds);
            const ended = decideLobbySearch(
                again,
                heard({
                    nowSeconds: 121,
                    tickets: [givenBack],
                    leaves: [left("ended", 9)],
                }),
            );
            expect(ended.shown.search).toBe(
                search === SearchState.Cancelling
                    ? SearchState.Idle
                    : searchPartyChanged,
            );
            expect(
                decideLobbySearch(
                    ended,
                    heard({ nowSeconds: 122, tickets: [givenBack] }),
                ).shown.search,
            ).toBe(ended.shown.search);
        },
    );

    it("stops again once when a listing passes the claim it met", () => {
        const met = step(cancelling, {
            tickets: [waiting],
            leaves: [left("already-matched")],
        });
        const moving = decideLobbySearch(met, heard({ founds: [found] }));
        //  The give-back at count 1 was never listed; count 2 waits, unpublished.
        const later = { ...waiting, claimCount: 2 };
        const again = decideLobbySearch(moving, heard({ tickets: [later] }));
        expect(again.leave?.target).toEqual({ ticketId: waiting.id });
        again.owned.leaveRequest = 9;
        const newer = decideLobbySearch(
            again,
            heard({
                tickets: [later],
                leaves: [left("already-matched", 9, 2)],
            }),
        );
        expect(newer.leave).toBeNull();
        expect(newer.shown.search).toBe(SearchState.Cancelling);
        expect(
            decideLobbySearch(
                newer,
                heard({ nowSeconds: 150, tickets: [later] }),
            ).leave,
        ).toBeNull();
    });

    it("follows a newer claim without sending again for the one given back", () => {
        const met = step(cancelling, {
            tickets: [waiting],
            leaves: [left("already-matched")],
        });
        const moving = decideLobbySearch(met, heard({ founds: [found] }));
        const givenBack = { ...waiting, claimCount: 1 };
        const again = decideLobbySearch(
            moving,
            heard({ tickets: [givenBack] }),
        );
        again.owned.leaveRequest = 9;
        const newer = decideLobbySearch(
            again,
            heard({
                tickets: [givenBack],
                leaves: [left("already-matched", 9, 2)],
            }),
        );
        expect(newer.shown.search).toBe(SearchState.Cancelling);
        for (const nowSeconds of [101, 150])
            expect(
                decideLobbySearch(
                    newer,
                    heard({ nowSeconds, tickets: [givenBack] }),
                ).leave,
            ).toBeNull();
    });

    it("restarts the bound when a slow join answers a stop that named it", () => {
        const pending = {
            ...joining,
            search: cancellingForPartyChange,
            leaveRequest: 8,
            stopUntil: 110,
        };
        const answered = step(pending, { nowSeconds: 200, joins: [joined()] });
        expect(answered.shown.search).toBe(SearchState.Cancelling);
        expect(answered.owned.leaveRequest).toBe(8);
        expect(answered.owned.stopUntil).toBe(200 + cancelWaitSeconds);
        expect(
            decideLobbySearch(
                answered,
                heard({ nowSeconds: 201, leaves: [left("ended")] }),
            ).shown.search,
        ).toBe(searchPartyChanged);
    });

    it("reads only the answer to its own leave", () => {
        const second = { ...cancelling, leaveRequest: 9 };
        const earlier = step(second, {
            tickets: [waiting],
            leaves: [left("ended", 8)],
        });
        expect(earlier.shown.search).toBe(SearchState.Cancelling);
        expect(earlier.owned.leaveRequest).toBe(9);
        expect(
            step(earlier.owned, {
                tickets: [waiting],
                leaves: [left("ended", 9)],
            }).shown.search,
        ).toBe(SearchState.Idle);
    });
});

describe("published claims", () => {
    const claimOrders = [
        {
            order: "first observation",
            observations: [1],
            count: 1,
            showsFound: true,
        },
        {
            order: "repeated observation",
            observations: [1, 1],
            count: 1,
            showsFound: true,
        },
        {
            order: "equal-count give-back",
            observations: [1],
            previousFound: true,
            count: 1,
            showsFound: false,
        },
        {
            order: "older event after a higher count",
            observations: [2],
            previousFound: true,
            count: 1,
            showsFound: false,
        },
        {
            order: "first event for a higher count",
            observations: [2],
            previousFound: true,
            count: 2,
            showsFound: true,
        },
    ];

    it.each(
        claimOrders.flatMap((order) =>
            [false, true].flatMap((isForeign) =>
                [false, true].map((isConsumed) => ({
                    ...order,
                    isForeign,
                    isConsumed,
                })),
            ),
        ),
    )(
        "reads Found after $order (foreign $isForeign, consumed $isConsumed)",
        ({
            observations,
            previousFound,
            count,
            showsFound,
            isForeign,
            isConsumed,
        }) => {
            const ticket = isForeign ? foreign : waiting;
            const word = isForeign ? foreignFound : found;
            let decision = step(isForeign ? idleOwnedSearch : cancelling, {
                founds: previousFound ? [word] : [],
            });
            for (const claimCount of observations)
                decision = decideLobbySearch(
                    decision,
                    heard({
                        tickets: [{ ...ticket, claimCount }],
                    }),
                );

            expect(decision.shown.search).not.toBe(SearchState.Found);
            expect(decision.movingIds).toEqual([]);
            const result = decideLobbySearch(
                decision,
                heard({
                    founds: [{ ...word, claimCount: count }],
                    tickets: isConsumed
                        ? []
                        : [
                              {
                                  ...ticket,
                                  claimCount: observations.at(-1)!,
                                  isMatched: showsFound,
                                  matchId: showsFound ? word.matchId : null,
                              },
                          ],
                }),
            );
            expect(result.shown.search === SearchState.Found).toBe(showsFound);
            expect(result.movingIds).toEqual(
                showsFound ? (isForeign ? ["Ada"] : ["Ada", "Bo"]) : [],
            );
        },
    );

    it("prefers owned Found while moving only the union of published rosters still here", () => {
        const decision = step(cancelling, {
            founds: [foreignFound, { ...found, playerIds: ["Bo"] }],
        });
        expect(decision.shown).toMatchObject({
            search: SearchState.Found,
            queuedFor: "Bo",
        });
        expect(decision.movingIds.sort()).toEqual(["Ada", "Bo"]);
    });

    it("ignores a stale waiting word, accepts an equal-count give-back and suppresses older events", () => {
        const first = step(searching, { founds: [found] });
        const stale = decideLobbySearch(first, heard({ tickets: [waiting] }));
        expect(stale.shown.search).toBe(SearchState.Found);
        const givenBack = decideLobbySearch(
            stale,
            heard({
                tickets: [{ ...waiting, claimCount: 1 }],
            }),
        );
        expect(givenBack.shown.search).toBe(SearchState.Searching);
        expect(givenBack.movingIds).toEqual([]);
        expect(
            decideLobbySearch(
                givenBack,
                heard({
                    tickets: [{ ...waiting, claimCount: 1 }],
                    founds: [found],
                }),
            ).shown.search,
        ).toBe(SearchState.Searching);

        const next = { ...found, matchId: "m3", claimCount: 2 };
        expect(
            decideLobbySearch(givenBack, heard({ founds: [next] })).shown
                .search,
        ).toBe(SearchState.Found);
    });

    it("keeps an event-only claim for the platform's movement window", () => {
        const first = step(searching, { founds: [found] });
        expect(
            decideLobbySearch(first, heard({ nowSeconds: 159 })).shown.search,
        ).toBe(SearchState.Found);
        const expired = decideLobbySearch(first, heard({ nowSeconds: 160 }));
        expect(expired.shown.search).toBe(SearchState.Idle);
        expect(expired.movingIds).toEqual([]);
    });

    it("ignores a Found event for players who already left", () => {
        const word = { ...found, playerIds: ["Ada"] };
        const remaining = heard({ memberIds: ["Bo"], partyKey: "Bo" });
        const late = decideLobbySearch(
            { ...empty, owned: cancelling },
            { ...remaining, founds: [word] },
        );
        expect(late.shown.search).toBe(SearchState.Idle);
        expect(late.movingIds).toEqual([]);
        expect(decideLobbySearch(late, remaining).movingIds).toEqual([]);
    });

    it.each([null, searchUnanswered])(
        "keeps a consumed ticket idle after the return and a Join reply of %s",
        (reason) => {
            const soloFound = { ...found, playerIds: ["Ada"] };
            const pending = { ...joining, queuedFor: "Ada" };
            const departed = step(pending, { memberIds: [], partyKey: "" });
            expect(departed.shown.search).toBe(SearchState.Idle);

            const returned = decideLobbySearch(
                departed,
                heard({
                    memberIds: ["Ada"],
                    partyKey: "Ada",
                    returnedTicketIds: [waiting.id],
                    founds: [soloFound],
                    joins: [joined(reason)],
                }),
            );
            expect(returned.shown.search).toBe(SearchState.Idle);
            expect(returned.movingIds).toEqual([]);
            expect(returned.leave).toBeNull();
            expect(returned.playHere).toBe(false);
            expect(
                decideLobbySearch(
                    returned,
                    heard({
                        memberIds: ["Ada"],
                        partyKey: "Ada",
                        founds: [soloFound],
                    }),
                ).shown.search,
            ).toBe(SearchState.Idle);
        },
    );

    it("binds a return only to the ticket it names", () => {
        const decision = step(searching, {
            returnedTicketIds: [foreign.id],
            founds: [found, foreignFound],
        });
        expect(decision.shown.search).toBe(SearchState.Found);
        expect(decision.movingIds.sort()).toEqual(["Ada", "Bo"]);
        expect(decision.owned.ticketId).toBe(waiting.id);
    });

    const cancelledAttempt = { ticketId: waiting.id, matchId: found.matchId };
    const oldMatchListing = {
        ...waiting,
        isMatched: true,
        matchId: found.matchId,
        claimCount: 1,
    };
    const requeued = { ...waiting, claimCount: 1 };
    const nextClaim = { ...found, matchId: "m3", claimCount: 2 };

    it.for([
        { previouslyListed: false, waitsBeforeClaim: true },
        { previouslyListed: true, waitsBeforeClaim: true },
        { previouslyListed: false, waitsBeforeClaim: false },
        { previouslyListed: true, waitsBeforeClaim: false },
    ])(
        "accepts the next claim after a cancelled return ($previouslyListed previously listed, $waitsBeforeClaim waits first)",
        ({ previouslyListed, waitsBeforeClaim }) => {
            const before = previouslyListed
                ? step(searching, { tickets: [oldMatchListing] })
                : { ...empty, owned: joining };
            const returned = decideLobbySearch(
                before,
                heard({
                    returnedClaims: [cancelledAttempt],
                    tickets: [oldMatchListing],
                    founds: [found],
                    joins: previouslyListed ? [] : [joined()],
                }),
            );
            expect(returned.shown.search).toBe(SearchState.Idle);
            expect(returned.movingIds).toEqual([]);

            const replay = decideLobbySearch(
                returned,
                heard({ founds: [found] }),
            );
            expect(replay.shown.search).toBe(SearchState.Idle);
            expect(replay.movingIds).toEqual([]);

            const beforeClaim = waitsBeforeClaim
                ? decideLobbySearch(replay, heard({ tickets: [requeued] }))
                : replay;
            if (waitsBeforeClaim)
                expect(beforeClaim.shown).toMatchObject({
                    search: SearchState.Searching,
                    queuedFor: "Ada\nBo",
                    searchSince: 42,
                });
            const next = decideLobbySearch(
                beforeClaim,
                heard({
                    returnedClaims: [cancelledAttempt],
                    founds: [found, nextClaim],
                }),
            );
            expect(next.shown.search).toBe(SearchState.Found);
            expect(next.movingIds).toEqual(["Ada", "Bo"]);
        },
    );

    it.for([
        { staleCount: 0, returnedCount: 1, isObserved: false, isEnded: false },
        { staleCount: 1, returnedCount: 2, isObserved: true, isEnded: false },
        { staleCount: 1, returnedCount: 2, isObserved: true, isEnded: true },
    ])(
        "ignores a pre-claim waiting word after a cancelled return at count $returnedCount (ended $isEnded)",
        ({ staleCount, returnedCount, isObserved, isEnded }) => {
            const stale = { ...waiting, claimCount: staleCount };
            const before = step(searching, { tickets: [stale] });
            const returned = decideLobbySearch(
                before,
                heard({
                    returnedClaims: [cancelledAttempt],
                    founds: isObserved
                        ? [{ ...found, claimCount: returnedCount }]
                        : [],
                    tickets: [stale],
                }),
            );
            expect(returned.shown.search).toBe(SearchState.Idle);
            expect(returned.owned.ticketId).toBe("");

            const confirmed = { ...waiting, claimCount: returnedCount };
            const next = decideLobbySearch(
                returned,
                heard({
                    tickets: [confirmed],
                    ends: isEnded
                        ? [{ ticketId: waiting.id, reason: "member-missed" }]
                        : [],
                }),
            );
            expect(next.shown.search).toBe(
                isEnded ? SearchState.Idle : SearchState.Searching,
            );
            expect(next.movingIds).toEqual([]);
        },
    );

    it("ends the returned ticket only when its explicit end arrives", () => {
        const returned = step(searching, {
            returnedClaims: [cancelledAttempt],
            tickets: [requeued],
        });
        expect(returned.shown.search).toBe(SearchState.Searching);
        const ended = decideLobbySearch(
            returned,
            heard({
                returnedClaims: [cancelledAttempt],
                ends: [{ ticketId: waiting.id, reason: "member-missed" }],
                tickets: [requeued],
            }),
        );
        expect(ended.shown.search).toBe("member-missed");
        const replay = decideLobbySearch(
            ended,
            heard({ tickets: [requeued], founds: [found, nextClaim] }),
        );
        expect(replay.shown.search).toBe("member-missed");
        expect(replay.movingIds).toEqual([]);
    });

    it("uses a live matched listing after the event-only movement window expires", () => {
        const first = step(searching, { founds: [found] });
        const expired = decideLobbySearch(first, heard({ nowSeconds: 160 }));
        expect(expired.shown.search).toBe(SearchState.Idle);
        const replay = decideLobbySearch(
            expired,
            heard({
                nowSeconds: 161,
                founds: [found],
            }),
        );
        expect(replay.shown.search).toBe(SearchState.Idle);
        const listed = decideLobbySearch(
            replay,
            heard({
                nowSeconds: 162,
                tickets: [
                    {
                        ...waiting,
                        claimCount: 1,
                        matchId: found.matchId,
                        isMatched: true,
                    },
                ],
            }),
        );
        expect(listed.shown.search).toBe(SearchState.Found);
        expect(listed.movingIds).toEqual(["Ada", "Bo"]);
    });

    it("finds a returned ticket after a published listing briefly disappears", () => {
        const live = {
            ...waiting,
            claimCount: 1,
            matchId: found.matchId,
            isMatched: true,
        };
        const first = step(searching, { tickets: [live] });
        const omitted = decideLobbySearch(first, heard());
        expect(omitted.shown.search).toBe(SearchState.Idle);
        const returned = { ...waiting, claimCount: live.claimCount };
        const again = decideLobbySearch(
            omitted,
            heard({ tickets: [returned] }),
        );
        expect(again.shown.search).toBe(SearchState.Searching);
        expect(again.movingIds).toEqual([]);
        const press = { ...again.owned, search: SearchState.Cancelling };
        expect(
            decideLobbySearch(
                { owned: press, publication: again.publication },
                heard({ tickets: [returned] }),
            ).leave,
        ).toEqual({
            playerIds: ["Ada", "Bo"],
            target: { ticketId: waiting.id },
        });
    });

    it("lets a published end win over a claim in the same step", () => {
        expect(
            step(cancelling, { founds: [found], ends: [cancelled] }).shown
                .search,
        ).toBe(SearchState.Idle);
    });
});

const phases = [
    { phase: "idle", owned: idleOwnedSearch, state: {} },
    { phase: "joining", owned: joining, state: {} },
    {
        phase: "joining with Cancel",
        owned: { ...joining, search: SearchState.Cancelling },
        state: {},
    },
    {
        phase: "joining with its leave sent",
        owned: {
            ...joining,
            search: SearchState.Cancelling,
            leaveRequest: 8,
            stopUntil: 110,
        },
        state: {},
    },
    {
        phase: "searching listed",
        owned: searching,
        state: { tickets: [waiting] },
    },
    {
        phase: "searching unlisted",
        owned: { ...searching, wasListed: false },
        state: {},
    },
    {
        phase: "cancelling in flight",
        owned: cancelling,
        state: { tickets: [waiting] },
    },
    {
        phase: "awaiting publication",
        owned: { ...cancelling, leaveRequest: 0, stopUntil: -1 },
        state: {},
    },
    { phase: "past the bound", owned: cancelling, state: { nowSeconds: 111 } },
];
const replies: {
    reply: string;
    messages?: Partial<SearchHeard>;
    outcome?: Outcome | null;
}[] = [
    { reply: "none", messages: {} },
    { reply: "Join success", messages: { joins: [joined()] } },
    { reply: "Join refusal", messages: { joins: [joined("already-queued")] } },
    {
        reply: "Join unavailable",
        messages: { joins: [joined(searchUnanswered)] },
    },
    ...(
        [
            "ended",
            "not-queued",
            "already-matched",
            "not-owner",
            null,
            laterOutcome,
        ] as const
    ).map((outcome) => ({
        reply: `leave ${outcome ?? "with no outcome"}`,
        outcome,
    })),
];
const observations: {
    observation: string;
    words: Partial<SearchHeard>;
    hasForeign?: boolean;
    previousClaim?: true;
}[] = [
    { observation: "none", words: {} },
    { observation: "own waiting", words: { tickets: [waiting] } },
    {
        observation: "foreign waiting",
        words: { tickets: [foreign] },
        hasForeign: true,
    },
    { observation: "owned Found", words: { founds: [found] } },
    {
        observation: "foreign Found",
        words: { founds: [foreignFound] },
        hasForeign: true,
    },
    {
        observation: "equal-count give-back",
        words: { tickets: [{ ...waiting, claimCount: 1 }] },
        previousClaim: true,
    },
    {
        observation: "higher-count waiting word",
        words: { tickets: [{ ...waiting, claimCount: 2 }] },
        previousClaim: true,
    },
    {
        observation: "owned end",
        words: { ends: [cancelled] },
        previousClaim: true,
    },
    {
        observation: "foreign end",
        words: { ends: [{ ...cancelled, ticketId: foreign.id }] },
        hasForeign: true,
    },
];

/** The room's own stop read as the leader's: the reason it ends with is
 *  its one difference. */
const asLeaders = (search: string) =>
    search === cancellingForPartyChange
        ? SearchState.Cancelling
        : search === searchPartyChanged
          ? SearchState.Idle
          : search;

it.each(
    phases.flatMap((phase) =>
        replies.flatMap((reply) =>
            observations.flatMap((observation) =>
                ["this leave", "an earlier leave"].map((answers) => ({
                    ...phase,
                    ...reply,
                    ...observation,
                    answers,
                })),
            ),
        ),
    ),
)(
    "keeps publication and intent independent ($phase, $reply, $observation, $answers)",
    ({
        owned,
        state,
        messages,
        outcome,
        words,
        hasForeign,
        previousClaim,
        answers,
    }) => {
        const isLeave = messages === undefined;
        const request = answers === "this leave" ? 8 : 6;
        const said: Partial<SearchHeard> = isLeave
            ? { leaves: [left(outcome ?? null, request)] }
            : messages;
        const publication = previousClaim
            ? step(idleOwnedSearch, { founds: [found] }).publication
            : idleSearchPublication;
        const before = { owned, publication };
        const evidence = heard({
            ...state,
            ...words,
            tickets: hasForeign
                ? [...(state.tickets ?? []), ...(words.tickets ?? [])]
                : (words.tickets ?? state.tickets ?? []),
        });
        const listening = decideLobbySearch(before, evidence);
        const replying = decideLobbySearch(before, { ...evidence, ...said });
        expect(replying.publication).toEqual(listening.publication);
        expect(replying.movingIds).toEqual(listening.movingIds);
        if (hasForeign) {
            const localOnly = decideLobbySearch(
                before,
                heard({ ...state, ...said }),
            );
            expect(replying.owned).toMatchObject({
                ticketId: localOnly.owned.ticketId,
                joinRequest: localOnly.owned.joinRequest,
                leaveRequest: localOnly.owned.leaveRequest,
                stopUntil: localOnly.owned.stopUntil,
                search: localOnly.owned.search,
            });
            expect(replying.leave).toEqual(localOnly.leave);
        }
        //  An answer to another leave changes nothing.
        if (isLeave && request !== owned.leaveRequest) {
            expect(replying.owned).toEqual(listening.owned);
            expect(replying.leave).toEqual(listening.leave);
        }
        if (owned.search !== SearchState.Cancelling) return;
        const roomStop = decideLobbySearch(
            {
                owned: { ...owned, search: cancellingForPartyChange },
                publication,
            },
            { ...evidence, ...said },
        );
        expect({
            ...roomStop.owned,
            search: asLeaders(roomStop.owned.search),
        }).toEqual(replying.owned);
        expect(roomStop.leave).toEqual(replying.leave);
        expect({
            ...roomStop.shown,
            search: asLeaders(roomStop.shown.search),
        }).toEqual(replying.shown);
    },
);
