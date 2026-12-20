import type { QueueLeaveOutcome } from "@spawnite/engine/core";

/** Where lobby matchmaking stands. A finished search can show a platform reason. */
export enum SearchState {
    Idle = "idle",
    Joining = "joining",
    Searching = "searching",
    Cancelling = "cancelling",
    Found = "found",
}

export const searchUnanswered = "unavailable";
export const searchPartyChanged = "group-changed";
export const searchDropped = "dropped";

/** The same Cancel path with a reason for the old roster's release. */
export const cancellingForPartyChange = "cancelling-group-changed";

function isCancelling(search: string): boolean {
    return (
        search === SearchState.Cancelling || search === cancellingForPartyChange
    );
}

export const cancelWaitSeconds = 10;
const listWaitSeconds = 60;
const foundWaitSeconds = 60;

export function isSearching(search: string): boolean {
    return (
        search === SearchState.Joining ||
        search === SearchState.Searching ||
        isCancelling(search) ||
        search === SearchState.Found
    );
}

export function isCancellable(owned: OwnedSearch): boolean {
    return (
        owned.search === SearchState.Joining ||
        owned.search === SearchState.Searching
    );
}

const split = (lines: string) => (lines === "" ? [] : lines.split("\n"));

/** The lobby's press and the ticket it may act on. */
export const idleOwnedSearch = {
    search: SearchState.Idle as string,
    queueName: "",
    queuedFor: "",
    searchSince: 0,
    ticketId: "",
    wasListed: false,
    joinRequest: 0,
    //  The grace period for an acknowledged or unanswered Join.
    listUntil: 0,
    //  An accepted Cancel sends one leave that names this search. After it
    //  sends, it waits through stopUntil, or, while stopUntil is negative,
    //  follows the claim of count -stopUntil that the leave met.
    leaveRequest: 0,
    stopUntil: 0,
    //  The ids of tickets known ended, one a line.
    released: "",
};

type OwnedSearch = typeof idleOwnedSearch;

/** Publication state, including the last observed count for each claim. */
export const idleSearchPublication = {
    claims: "{}",
    ended: "{}",
    returnedMatches: "{}",
    hasOwnedFound: false,
};

interface Claim {
    matchId: string | null;
    count: number;
    roster: string[];
    queueName: string;
    since: number;
    until: number;
    isForeign: boolean;
    wasListed: boolean;
    state: "unpublished" | "moving" | "returned" | "expired" | "finished";
}

export interface TicketView {
    id: string;
    isMatched: boolean;
    claimCount: number;
    joinedAtSeconds: number;
    queueName: string;
    matchId: string | null;
    playerIds: readonly string[];
    waitingIds: readonly string[];
}

export interface ReturnedClaim {
    ticketId: string;
    matchId: string;
}

interface ReturnedMatchHistory {
    matchIds: string[];
    minimumClaimCount: number;
}

export interface SearchHeard {
    nowSeconds: number;
    isQueueless: boolean;
    partyKey: string;
    memberIds: readonly string[];
    joins: readonly {
        request: number;
        reason: string | null;
        ticketId: string | null;
        retryAfterSeconds: number | null;
    }[];
    //  `target` is the outcome for the search a leave named, or null where
    //  the answer carries none.
    leaves: readonly {
        request: number;
        target: {
            outcome: `${QueueLeaveOutcome}`;
            claimCount: number | null;
        } | null;
    }[];
    founds: readonly {
        ticketId: string;
        matchId: string;
        claimCount: number;
        playerIds: readonly string[];
        queueName: string;
        isForeign: boolean;
    }[];
    returnedTicketIds: readonly string[];
    returnedClaims: readonly ReturnedClaim[];
    ends: readonly { ticketId: string; reason: string }[];
    tickets: readonly TicketView[];
}

type Table<T> = Record<string, T | undefined>;

function publishSearch(
    before: typeof idleSearchPublication,
    heard: SearchHeard,
) {
    const claims: Table<Claim> = JSON.parse(before.claims);
    const ended: Table<string> = JSON.parse(before.ended);
    const returnedMatches: Table<ReturnedMatchHistory> = JSON.parse(
        before.returnedMatches,
    );
    const here = new Set(heard.memberIds);
    for (const { ticketId, reason } of heard.ends) {
        ended[ticketId] = reason;
        delete claims[ticketId];
        delete returnedMatches[ticketId];
    }
    for (const ticketId of heard.returnedTicketIds) {
        ended[ticketId] ??= SearchState.Idle;
        delete claims[ticketId];
        delete returnedMatches[ticketId];
    }
    // A cancelled match can send the same ticket back to waiting. Omit
    // the old match's publication even if this is its first observation.
    for (const { ticketId, matchId } of heard.returnedClaims) {
        if (ended[ticketId] !== undefined) continue;
        // Admission to the match proves at least the ticket's first claim.
        const history = (returnedMatches[ticketId] ??= {
            matchIds: [],
            minimumClaimCount: 1,
        });
        if (!history.matchIds.includes(matchId)) history.matchIds.push(matchId);
        const claim = claims[ticketId];
        if (claim?.matchId === matchId)
            history.minimumClaimCount = Math.max(
                history.minimumClaimCount,
                claim.count,
            );
    }
    const findReturnedMatch = (ticketId: string, matchId: string | null) => {
        const history = returnedMatches[ticketId];
        return matchId !== null && history?.matchIds.includes(matchId)
            ? history
            : undefined;
    };
    const noteReturnedClaimCount = (
        ticketId: string,
        matchId: string | null,
        count: number,
    ) => {
        const history = findReturnedMatch(ticketId, matchId);
        if (history)
            history.minimumClaimCount = Math.max(
                history.minimumClaimCount,
                count,
            );
    };
    for (const ticket of heard.tickets)
        noteReturnedClaimCount(ticket.id, ticket.matchId, ticket.claimCount);
    for (const found of heard.founds)
        noteReturnedClaimCount(found.ticketId, found.matchId, found.claimCount);
    const isBeforeReturnedClaim = (ticketId: string, count: number) => {
        const history = returnedMatches[ticketId];
        return (
            history !== undefined &&
            count <
                Math.max(
                    history.minimumClaimCount,
                    claims[ticketId]?.count ?? 0,
                )
        );
    };
    const listings = heard.tickets.filter(
        (ticket) =>
            findReturnedMatch(ticket.id, ticket.matchId) === undefined &&
            !isBeforeReturnedClaim(ticket.id, ticket.claimCount),
    );
    const tickets = new Map(listings.map((ticket) => [ticket.id, ticket]));

    for (const [id, claim] of Object.entries(claims)) {
        if (claim?.state !== "moving") continue;
        if (findReturnedMatch(id, claim.matchId)) {
            claim.state = "finished";
            continue;
        }
        const ticket = tickets.get(id);
        const gaveBack =
            ticket !== undefined &&
            !ticket.isMatched &&
            ticket.matchId === null &&
            ticket.claimCount >= claim.count;
        const finished =
            !claim.roster.some((player) => here.has(player)) ||
            (claim.wasListed && ticket === undefined);
        const expired =
            (ticket === undefined || ticket.claimCount < claim.count) &&
            claim.until <= heard.nowSeconds;
        if (gaveBack) claim.state = "returned";
        else if (finished || expired) {
            //  A late matched listing can confirm an expired event.
            claim.state = finished ? "finished" : "expired";
        }
    }

    for (const ticket of listings) {
        const claim = claims[ticket.id];
        if (
            ended[ticket.id] !== undefined ||
            ticket.claimCount < (claim?.count ?? 0)
        )
            continue;
        const roster = [...ticket.playerIds, ...ticket.waitingIds];
        const sameClaim = claim?.count === ticket.claimCount;
        if (
            sameClaim &&
            (claim.state === "finished" || claim.state === "expired") &&
            !ticket.isMatched &&
            ticket.matchId === null
        ) {
            claim.state = "returned";
        } else if (
            ticket.isMatched &&
            !(sameClaim && claim.state === "finished") &&
            roster.some((player) => here.has(player))
        ) {
            claims[ticket.id] = {
                matchId: ticket.matchId,
                count: ticket.claimCount,
                roster,
                queueName: ticket.queueName,
                since: ticket.joinedAtSeconds,
                until:
                    sameClaim && claim.state === "moving"
                        ? claim.until
                        : heard.nowSeconds + foundWaitSeconds,
                isForeign: ticket.waitingIds.length > 0,
                wasListed: true,
                state: "moving",
            };
        } else if (ticket.claimCount > (claim?.count ?? 0)) {
            //  A new count can arrive before its match is published,
            //  even when the ticket word has no match ID yet.
            claims[ticket.id] = {
                matchId: ticket.matchId,
                count: ticket.claimCount,
                roster,
                queueName: ticket.queueName,
                since: ticket.joinedAtSeconds,
                until: 0,
                isForeign: ticket.waitingIds.length > 0,
                wasListed: false,
                state: "unpublished",
            };
        }
    }

    for (const found of heard.founds) {
        const claim = claims[found.ticketId];
        if (
            ended[found.ticketId] !== undefined ||
            findReturnedMatch(found.ticketId, found.matchId) !== undefined ||
            isBeforeReturnedClaim(found.ticketId, found.claimCount) ||
            (claim !== undefined &&
                (found.claimCount < claim.count ||
                    (found.claimCount === claim.count &&
                        claim.state !== "unpublished")))
        )
            continue;
        claims[found.ticketId] = {
            matchId: found.matchId,
            count: found.claimCount,
            roster: [...found.playerIds],
            queueName: found.queueName,
            since: tickets.get(found.ticketId)?.joinedAtSeconds ?? 0,
            until: heard.nowSeconds + foundWaitSeconds,
            isForeign: found.isForeign,
            wasListed: false,
            state: found.playerIds.some((player) => here.has(player))
                ? "moving"
                : "finished",
        };
    }

    const moving = Object.values(claims).filter(
        (claim) => claim?.state === "moving",
    );
    const finished = new Set(
        Object.entries(claims)
            .filter(
                ([, claim]) =>
                    claim?.state === "finished" || claim?.state === "expired",
            )
            .map(([id]) => id),
    );
    for (const id of Object.keys(returnedMatches))
        if (!tickets.has(id) && claims[id]?.state !== "moving")
            finished.add(id);
    const own = moving.find((claim) => !claim?.isForeign);
    const foreign = moving.find((claim) => claim?.isForeign);
    //  The count of each claim that gave its ticket back to waiting.
    const returned = new Map<string, number>();
    for (const [id, claim] of Object.entries(claims))
        if (claim?.state === "returned") returned.set(id, claim.count);
    return {
        returned,
        record: {
            claims: JSON.stringify(claims),
            ended: JSON.stringify(ended),
            returnedMatches: JSON.stringify(returnedMatches),
        },
        ended,
        own,
        finished,
        listings,
        found: own ?? foreign,
        movingIds: [
            ...new Set(moving.flatMap((claim) => claim?.roster ?? [])),
        ].filter((player) => here.has(player)),
        hasWaitingMember: listings.some(
            (ticket) =>
                ended[ticket.id] === undefined &&
                ticket.waitingIds.some((id) => here.has(id)),
        ),
        hasOwnedFound: own !== undefined,
    };
}

/** A stop's leave: the players it names, and the search it ends, by its
 *  ticket or, before the join's answer, by the join. */
export interface SearchLeave {
    playerIds: string[];
    target: { ticketId: string } | { joinRequest: number };
}

/** Reconciles the lobby's press and the published platform view. */
export function decideLobbySearch(
    before: { owned: OwnedSearch; publication: typeof idleSearchPublication },
    heard: SearchHeard,
) {
    const published = publishSearch(before.publication, heard);
    const owned = { ...before.owned };
    const now = heard.nowSeconds;
    const released = new Set(split(owned.released));
    let leave: SearchLeave | null = null;
    let searchAgainAt: number | null = null;
    let playHere = false;

    const finish = (reason: string, keepTicket = false) => {
        const stopped =
            owned.search === cancellingForPartyChange
                ? searchPartyChanged
                : SearchState.Idle;
        owned.search = reason === "left" ? stopped : reason;
        owned.joinRequest = 0;
        owned.listUntil = 0;
        owned.leaveRequest = 0;
        owned.stopUntil = 0;
        if (!keepTicket) {
            owned.ticketId = "";
            owned.wasListed = false;
        }
    };

    for (const { ticketId } of heard.ends) released.add(ticketId);
    for (const ticketId of heard.returnedTicketIds) released.add(ticketId);

    const join = heard.joins.find(
        ({ request }) => request === owned.joinRequest,
    );
    // Nobody from the pressed roster has a seat left to act on its search.
    // A later Join answer belongs to that departure, even after they return.
    const isPressedRosterGone =
        owned.queuedFor !== "" &&
        !split(owned.queuedFor).some((id) => heard.memberIds.includes(id));
    if (
        isPressedRosterGone &&
        (isSearching(owned.search) || owned.listUntil > 0)
    ) {
        finish(SearchState.Idle);
    } else if (join !== undefined && owned.joinRequest !== 0) {
        owned.joinRequest = 0;
        if (join.ticketId !== null && join.reason === null) {
            owned.ticketId = join.ticketId;
            owned.listUntil = now + listWaitSeconds;
            if (!isCancelling(owned.search))
                owned.search = SearchState.Searching;
            //  A stop that named this join waits for its leave from here.
            else if (owned.stopUntil > 0)
                owned.stopUntil = now + cancelWaitSeconds;
        } else if (
            join.reason === searchUnanswered &&
            isCancelling(owned.search)
        ) {
            //  The join holds no ticket once its void settles, and the
            //  room ends one a late void finds, so the stop is over. A
            //  ticket listed meanwhile is read as any other.
            finish("left");
        } else if (join.reason === searchUnanswered && heard.isQueueless) {
            if (published.found) {
                finish("left");
            } else {
                playHere = heard.partyKey === owned.queuedFor;
                finish(playHere ? SearchState.Idle : searchPartyChanged);
            }
        } else if (join.reason === searchUnanswered) {
            owned.listUntil = now + listWaitSeconds;
            owned.search = searchUnanswered;
        } else {
            if (join.retryAfterSeconds !== null)
                searchAgainAt = now + join.retryAfterSeconds;
            finish(join.reason ?? searchUnanswered);
        }
    }

    for (const { request, target } of heard.leaves) {
        if (request === 0 || request !== owned.leaveRequest) continue;
        owned.leaveRequest = 0;
        switch (target?.outcome) {
            case "ended":
            case "not-queued":
                //  Released, so a listing that lags cannot take it up.
                if (owned.ticketId !== "") released.add(owned.ticketId);
                else finish("left");
                break;
            case "already-matched":
                //  A match claimed at least once moves its players.
                owned.stopUntil = -(target.claimCount ?? 1);
                break;
            case "not-owner":
                //  The ticket is live and this room cannot end it.
                owned.search = SearchState.Searching;
                owned.stopUntil = 0;
                break;
            default:
            //  An answer with no outcome, or one this lobby does not know,
            //  waits for stopUntil.
        }
    }

    if (owned.ticketId !== "" && released.has(owned.ticketId))
        finish(published.ended[owned.ticketId] ?? "left");
    else if (published.finished.has(owned.ticketId)) finish(SearchState.Idle);

    const isWaiting = (ticket: TicketView) =>
        ticket.waitingIds.length === 0 &&
        ticket.matchId === null &&
        !ticket.isMatched &&
        !released.has(ticket.id);
    const listed = published.listings.find(
        (ticket) =>
            ticket.id === owned.ticketId &&
            ticket.waitingIds.length === 0 &&
            !released.has(ticket.id),
    );
    const matchesPress = (ticket: TicketView) =>
        ticket.queueName === owned.queueName &&
        ticket.playerIds.length === split(owned.queuedFor).length &&
        split(owned.queuedFor).every((id) => ticket.playerIds.includes(id));
    const recover =
        owned.ticketId === "" && owned.joinRequest === 0
            ? published.listings.find(
                  (ticket) =>
                      isWaiting(ticket) &&
                      ticket.playerIds.some((id) =>
                          heard.memberIds.includes(id),
                      ) &&
                      !published.finished.has(ticket.id) &&
                      (owned.listUntil === 0 || matchesPress(ticket)),
              )
            : undefined;
    const ticket = listed ?? recover;
    if (ticket !== undefined) {
        owned.ticketId = ticket.id;
        owned.queueName = ticket.queueName;
        owned.queuedFor = ticket.playerIds.join("\n");
        owned.searchSince = ticket.joinedAtSeconds;
        owned.wasListed = true;
        owned.listUntil = 0;
        if (!isCancelling(owned.search) && isWaiting(ticket))
            owned.search = SearchState.Searching;
    }

    const ticketDropped =
        ticket === undefined &&
        (owned.wasListed || now >= owned.listUntil) &&
        !published.own;
    //  A claim the stop met that gives the ticket back leaves the players
    //  queued, so the stop sends its leave again. A waiting listing at a
    //  higher count proves that claim over too, and a newer claim's own
    //  answer then holds the stop once more.
    //  ponytail: a claim never published reads as live at its own count,
    //  since the ticket's record cannot tell it from one given back. The
    //  stop then waits for the ticket's end or its next claim.
    if (
        owned.stopUntil < 0 &&
        ticket !== undefined &&
        isWaiting(ticket) &&
        ((published.returned.get(ticket.id) ?? 0) >= -owned.stopUntil ||
            ticket.claimCount > -owned.stopUntil)
    )
        owned.stopUntil = 0;
    if (isCancelling(owned.search) && !published.own) {
        if (owned.stopUntil < 0) {
            if (ticketDropped) finish(searchDropped);
        } else if (owned.stopUntil === 0) {
            const playerIds = split(owned.queuedFor).filter((id) =>
                heard.memberIds.includes(id),
            );
            if (playerIds.length > 0)
                leave = {
                    playerIds,
                    target:
                        owned.ticketId !== ""
                            ? { ticketId: owned.ticketId }
                            : { joinRequest: owned.joinRequest },
                };
            owned.stopUntil = now + cancelWaitSeconds;
        } else if (owned.joinRequest === 0 && now >= owned.stopUntil) {
            //  ponytail: a stop whose answer an outage holds back reads the
            //  ticket at stopUntil, and a ticket still waiting shows again
            //  for a further Cancel. The held answer can still end it.
            finish(searchUnanswered, true);
            if (ticket !== undefined && isWaiting(ticket))
                owned.search = SearchState.Searching;
        }
    } else if (owned.search === SearchState.Searching && ticketDropped) {
        finish(searchDropped);
    } else if (owned.listUntil > 0 && now >= owned.listUntil) {
        owned.listUntil = 0;
    }

    owned.released = [...released].join("\n");
    const found = published.found;
    return {
        owned,
        publication: {
            ...published.record,
            hasOwnedFound: published.hasOwnedFound,
        },
        shown: {
            search: found
                ? SearchState.Found
                : isCancelling(owned.search)
                  ? SearchState.Cancelling
                  : owned.search,
            queuedFor: found
                ? found.roster.join("\n")
                : isSearching(owned.search)
                  ? owned.queuedFor
                  : "",
            queueName: found?.queueName ?? owned.queueName,
            searchSince: found?.since || owned.searchSince,
        },
        movingIds: published.movingIds,
        leave,
        searchAgainAt,
        playHere,
        hasWaitingMember: published.hasWaitingMember,
    };
}
