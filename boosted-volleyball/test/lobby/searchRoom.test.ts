// @vitest-environment node
import { WorldProvider } from "@spawnite/engine";
import { cleanup, renderHook } from "@testing-library/react/pure";
import globalJsdom from "global-jsdom";
import { createElement } from "react";
import { MenuScreen, useLobbyMenu } from "../../src/lobby/useLobbyMenu";
import {
    ArrivalWay,
    CommandStatus,
    definePlugin,
    defineSystem,
    emitEvent,
    isInputIgnored,
    isTicketMatchFound,
    joinQueue,
    LeaveReason,
    leaveQueue,
    MatchFoundEvent,
    Phase,
    QueueJoinRefusal,
    QueueJoinedEvent,
    QueueLeaveOutcome,
    QueueLeaveRefusal,
    QueueLeftEvent,
    readArrival,
    readControlled,
    readPlayerId,
    readScheduledMove,
    readTickets,
    requirePlayerId,
    requireRoomId,
    RoomMoveEffect,
    RoomMoveReason,
    ReturnCause,
    sendCommand,
    TicketEndedEvent,
    TicketEndReason,
    type AuthoritativeStep,
    type PrivateRoomMember,
    type TicketRecord,
    type World,
} from "@spawnite/engine/core";
import {
    addPlayer,
    dropPlayer,
    removePlayer,
    test as engineIt,
} from "@spawnite/engine/testing";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test uses the room's hosted queue
import {
    createTestQueue,
    StallDirection,
    startTestRoom,
    type TestPage,
    type TestQueue,
    type TestQueueJoinRequest,
    type TestRoom,
} from "@spawnite/room/testing";
import { afterEach, expect, it, vi } from "vitest";
import { CarTrait } from "../../src/car/car";
import { game } from "../../src/game";
import {
    findLobby,
    lobbies,
    LobbyTrait,
    LobbyView,
    MemberTrait,
    SearchState,
} from "../../src/lobby/lobby";
import { room } from "../../src/room";

// The hosted queue cannot add waiting members from another room. The
// foreign-ticket case supplies its view while leaving all room writes live.
vi.mock("@spawnite/engine/core", async (importOriginal) => {
    const core = await importOriginal<typeof import("@spawnite/engine/core")>();
    return {
        ...core,
        isTicketMatchFound: vi.fn(core.isTicketMatchFound),
        joinQueue: vi.fn(core.joinQueue),
        leaveQueue: vi.fn(core.leaveQueue),
        readArrival: vi.fn(core.readArrival),
        readTickets: vi.fn(core.readTickets),
        readScheduledMove: vi.fn(core.readScheduledMove),
    };
});

vi.setConfig({ testTimeout: 30_000 });

const rooms: TestRoom[] = [];
const link = { latencyMilliseconds: 0, jitterMilliseconds: 0 };

afterEach(async () => {
    for (const room of rooms.splice(0).reverse()) await room.close();
    vi.mocked(isTicketMatchFound).mockRestore();
    vi.mocked(joinQueue).mockRestore();
    vi.mocked(leaveQueue).mockRestore();
    vi.mocked(readArrival).mockRestore();
    vi.mocked(readTickets).mockRestore();
    vi.mocked(readScheduledMove).mockRestore();
});

function searchOf(world: World) {
    return findLobby(world)?.get(LobbyTrait);
}

/** Each leave the lobby sent: the players it named and the search. */
function readLeaves() {
    return vi
        .mocked(leaveQueue)
        .mock.calls.map(([, players, options]) => [
            players.map(readPlayerId),
            options,
        ]);
}

function recordQueue() {
    const joins: TestQueueJoinRequest[] = [];
    const queue = createTestQueue({
        onJoinQueue: (request) => {
            joins.push(request);
            return undefined;
        },
    });
    return { queue, joins };
}

async function openLobby(
    queue: TestQueue,
    observe?: (world: World, step: AuthoritativeStep) => void,
    members: readonly PrivateRoomMember[] | null = null,
) {
    const testPlugins = observe
        ? [
              definePlugin(() => ({
                  name: "test-search-order",
                  systems: [
                      defineSystem({
                          name: "observe",
                          phase: Phase.Rules,
                          after: [lobbies.systems.lobby],
                          run: (step) => observe(step.world, step),
                      }),
                  ],
              }))(),
          ]
        : [];
    const lobby = await startTestRoom({
        game,
        scene: () => null,
        queue,
        kind: "lobby",
        roomId: requireRoomId("search-order-lobby"),
        privateRoom: { leaderPlayerId: requirePlayerId("Ada"), members },
        testPlugins,
    });
    rooms.push(lobby);
    return lobby;
}

function play(page: TestPage, mode: "casual" | "ranked") {
    const command =
        mode === "casual"
            ? lobbies.commands.playCasual
            : lobbies.commands.playRanked;
    return sendCommand(page.world, command, {});
}

function cancel(page: TestPage) {
    return sendCommand(page.world, lobbies.commands.cancelSearch, {});
}

async function startSearch(
    lobby: TestRoom,
    page: TestPage,
    mode: "casual" | "ranked",
) {
    expect((await lobby.playUntil(play(page, mode))).status).toBe(
        CommandStatus.Accepted,
    );
    await lobby.playUntil(
        () => searchOf(lobby.world)?.search === SearchState.Searching,
    );
    const [ticket] = await lobby.runAuthoritativeSystem(readTickets);
    if (!ticket) throw new Error("The queue showed no ticket.");
    return ticket.id;
}

async function finishCancel(lobby: TestRoom, page: TestPage) {
    expect((await lobby.playUntil(cancel(page))).status).toBe(
        CommandStatus.Accepted,
    );
    await lobby.playUntil(
        () => searchOf(lobby.world)?.search === SearchState.Idle,
    );
}

it("requires Cancel before the leader switches Ranked to Casual", async () => {
    const { queue, joins } = recordQueue();
    const lobby = await openLobby(queue);
    const ada = await lobby.joinPage({ name: "Ada", link });
    const ranked = await startSearch(lobby, ada, "ranked");

    expect(await lobby.playUntil(play(ada, "casual"))).toMatchObject({
        status: CommandStatus.Refused,
        reason: "busy",
    });
    expect(
        (await lobby.runAuthoritativeSystem(readTickets)).map(({ id }) => id),
    ).toEqual([ranked]);
    await finishCancel(lobby, ada);
    expect(await startSearch(lobby, ada, "casual")).not.toBe(ranked);
    expect(joins.map(({ queueName }) => queueName)).toEqual([
        "ranked",
        "casual",
    ]);
});

it.each(["casual", "ranked"] as const)(
    "cancels a solo %s search when the second member joins",
    async (mode) => {
        const { queue, joins } = recordQueue();
        const lobby = await openLobby(queue);
        const ada = await lobby.joinPage({ name: "Ada", link });
        const solo = await startSearch(lobby, ada, mode);
        const bo = await lobby.joinPage({ name: "Bo", link });
        await lobby.play(0.5);

        expect(searchOf(lobby.world)).toMatchObject({
            search: "group-changed",
            leader: ada.player,
            queuedFor: "",
        });
        expect(readLeaves()).toEqual([[["Ada"], { ticketId: solo }]]);
        expect(joins.map(({ playerIds }) => playerIds)).toEqual([["Ada"]]);
        expect(await lobby.playUntil(play(bo, mode))).toMatchObject({
            status: CommandStatus.Refused,
            reason: "not-leader",
        });

        expect(await startSearch(lobby, ada, mode)).not.toBe(solo);
        expect(joins.map(({ playerIds }) => playerIds)).toEqual([
            ["Ada"],
            ["Ada", "Bo"],
        ]);
        expect(leaveQueue).toHaveBeenCalledTimes(1);
    },
);

it("cancels Ranked when a guest joins and shows the usual refusal on the next press", async () => {
    const guest = requirePlayerId("Guest");
    const queue = createTestQueue({
        onJoinQueue: ({ playerIds, queueName }) =>
            queueName === "ranked" && playerIds.includes(guest)
                ? QueueJoinRefusal.SignInNeeded
                : undefined,
    });
    const lobby = await openLobby(queue);
    const ada = await lobby.joinPage({ name: "Ada", link });
    await startSearch(lobby, ada, "ranked");
    // The hosted fixture supplies the backend's guest refusal for this seat.
    await lobby.joinPage({ name: "Guest", link });
    await lobby.play(0.5);

    expect(searchOf(lobby.world)?.search).toBe("group-changed");
    expect(leaveQueue).toHaveBeenCalledTimes(1);
    expect((await lobby.playUntil(play(ada, "ranked"))).status).toBe(
        CommandStatus.Accepted,
    );
    await lobby.playUntil(
        () => searchOf(lobby.world)?.search === QueueJoinRefusal.SignInNeeded,
    );
    expect(leaveQueue).toHaveBeenCalledTimes(1);
});

it("stops a solo search without handing the lead to the arriving opener", async () => {
    const { queue, joins } = recordQueue();
    const lobby = await openLobby(queue);
    const bo = await lobby.joinPage({ name: "Bo", link });
    const solo = await startSearch(lobby, bo, "casual");
    await lobby.joinPage({ name: "Ada", link });
    await lobby.play(0.5);

    expect(searchOf(lobby.world)).toMatchObject({
        search: "group-changed",
        leader: bo.player,
        queuedFor: "",
    });
    expect(readLeaves()).toEqual([[["Bo"], { ticketId: solo }]]);
    expect(joins.map(({ playerIds }) => playerIds)).toEqual([["Bo"]]);
});

it("keeps a pair's search when a third member arrives", async () => {
    const { queue } = recordQueue();
    const lobby = await openLobby(queue);
    const ada = await lobby.joinPage({ name: "Ada", link });
    await lobby.joinPage({ name: "Bo", link });
    const pair = await startSearch(lobby, ada, "casual");
    await lobby.joinPage({ name: "Cy", link });
    await lobby.play(0.25);

    expect(searchOf(lobby.world)).toMatchObject({
        search: SearchState.Searching,
        queuedFor: "Ada\nBo",
        leader: ada.player,
    });
    expect((await readOnlyTicket(lobby)).id).toBe(pair);
    expect(leaveQueue).not.toHaveBeenCalled();
});

it("lets a published claim win when a friend arrives", async () => {
    const { queue, joins } = recordQueue();
    const match = await startTestRoom({
        game,
        scene: () => null,
        queue,
        kind: "match",
        matchRoom: true,
        roomId: requireRoomId("search-order-match"),
    });
    rooms.push(match);
    const { lobby, ada, publish } = await openStagedLobby(queue);
    const solo = await startSearch(lobby, ada, "casual");
    const ticket = await readOnlyTicket(lobby);
    await publish((step) => publishFound(step, ticket));
    expect(searchOf(lobby.world)?.search).toBe(SearchState.Found);
    const bo = await lobby.joinPage({ name: "Bo", link });
    expect(searchOf(lobby.world)?.search).toBe(SearchState.Found);
    expect(leaveQueue).not.toHaveBeenCalled();

    queue.assignMatch({ room: match, ticketIds: [solo] });
    await lobby.playUntil(() => match.pages.length === 1);
    expect(match.pages.map((page) => page.name)).toEqual(["Ada"]);
    await lobby.playUntil(() => searchOf(lobby.world)?.leader === bo.player);
    await lobby.playUntil(
        () => searchOf(lobby.world)?.search === SearchState.Idle,
    );
    await startSearch(lobby, bo, "casual");
    expect(joins.map(({ playerIds }) => playerIds)).toEqual([["Ada"], ["Bo"]]);
    expect(leaveQueue).not.toHaveBeenCalled();
});

const resultsTicket: TicketRecord = {
    id: "foreign-ranked" as TicketRecord["id"],
    joinRequest: null,
    queueName: "ranked",
    playerIds: [requirePlayerId("Cy")],
    waitingPlayerIds: [requirePlayerId("Bo")],
    pool: null,
    joinedAtSeconds: 0,
    matchId: null,
    claimCount: 0,
};

it("refuses Play for a member waiting on a results-room ticket without leaving it", async () => {
    const { queue, joins } = recordQueue();
    const lobby = await openLobby(queue);
    const ada = await lobby.joinPage({ name: "Ada", link });
    await lobby.joinPage({ name: "Bo", link });
    vi.mocked(readTickets).mockReturnValue([resultsTicket]);

    expect(await lobby.playUntil(play(ada, "casual"))).toMatchObject({
        status: CommandStatus.Refused,
        reason: "busy",
    });
    await lobby.play(0.25);
    expect(searchOf(lobby.world)).toMatchObject({
        search: QueueJoinRefusal.AlreadyQueued,
        queuedFor: "",
    });
    expect(await lobby.playUntil(cancel(ada))).toMatchObject({
        status: CommandStatus.Refused,
        reason: "not-searching",
    });
    expect(leaveQueue).not.toHaveBeenCalled();
    expect(joins).toEqual([]);

    vi.mocked(readTickets).mockRestore();
    await startSearch(lobby, ada, "casual");
    expect(joins.map(({ playerIds }) => playerIds)).toEqual([["Ada", "Bo"]]);
});

it("follows a claim on a results-room ticket without issuing a leave", async () => {
    const { queue, joins } = recordQueue();
    const lobby = await openLobby(queue);
    const ada = await lobby.joinPage({ name: "Ada", link });
    const bo = await lobby.joinPage({ name: "Bo", link });
    vi.mocked(readTickets).mockReturnValue([resultsTicket]);
    await lobby.play(0.25);
    expect(searchOf(lobby.world)?.search).toBe(SearchState.Idle);

    expect(await lobby.playUntil(cancel(ada), { maxSeconds: 2 })).toMatchObject(
        {
            status: CommandStatus.Refused,
            reason: "not-searching",
        },
    );
    ada.stallLink(0.5, { direction: StallDirection.ToRoom });
    let duplicateReplied = false;
    const duplicateCancel = cancel(ada).then((reply) => {
        duplicateReplied = true;
        return reply;
    });

    const published = {
        ...resultsTicket,
        matchId: "results-claim" as NonNullable<TicketRecord["matchId"]>,
        claimCount: 1,
    };
    vi.mocked(readTickets).mockReturnValue([published]);
    vi.mocked(isTicketMatchFound).mockReturnValue(true);

    await lobby.playUntil(
        () => searchOf(lobby.world)?.search === SearchState.Found,
        { maxSeconds: 2 },
    );
    expect(searchOf(lobby.world)?.queuedFor).toBe("Cy\nBo");
    expect(ada.player.get(MemberTrait)?.isMoving).toBe(false);
    expect(bo.player.get(MemberTrait)?.isMoving).toBe(true);
    expect(duplicateReplied).toBe(false);
    expect(
        await lobby.playUntil(duplicateCancel, { maxSeconds: 2 }),
    ).toMatchObject({
        status: CommandStatus.Refused,
        reason: "not-searching",
    });

    //  A waiting word from before this claim must not end the move.
    vi.mocked(readTickets).mockReturnValue([resultsTicket]);
    vi.mocked(isTicketMatchFound).mockReturnValue(false);
    await lobby.play(0.25);
    expect(searchOf(lobby.world)?.search).toBe(SearchState.Found);
    expect(bo.player.get(MemberTrait)?.isMoving).toBe(true);

    vi.mocked(readTickets).mockReturnValue([published]);
    vi.mocked(isTicketMatchFound).mockReturnValue(true);
    await lobby.play(0.25);
    expect(searchOf(lobby.world)?.search).toBe(SearchState.Found);

    //  A waiting word at the claim's count can be a genuine give-back.
    vi.mocked(readTickets).mockReturnValue([
        { ...resultsTicket, claimCount: 1 },
    ]);
    vi.mocked(isTicketMatchFound).mockReturnValue(false);
    await lobby.play(0.25);
    expect(searchOf(lobby.world)?.search).toBe(SearchState.Idle);
    expect(bo.player.get(MemberTrait)?.isMoving).toBe(false);

    vi.mocked(readTickets).mockReturnValue([published]);
    vi.mocked(isTicketMatchFound).mockReturnValue(true);
    await lobby.play(0.25);
    expect(searchOf(lobby.world)?.search).toBe(SearchState.Found);
    expect(bo.player.get(MemberTrait)?.isMoving).toBe(true);

    vi.mocked(readTickets).mockReturnValue([]);
    await lobby.play(0.25);
    expect(searchOf(lobby.world)?.search).toBe(SearchState.Idle);
    expect(bo.player.get(MemberTrait)?.isMoving).toBe(false);
    expect(leaveQueue).not.toHaveBeenCalled();
    expect(joins).toEqual([]);
});

it.each(["disappears", "goes back to waiting"] as const)(
    "honors the local arrival Cancel when the foreign claim %s",
    async (outcome) => {
        const { queue, joins } = recordQueue();
        const readQueueTickets = vi.mocked(readTickets).getMockImplementation();
        if (!readQueueTickets)
            throw new Error("The fixture needs the real queue read.");
        const published = {
            ...resultsTicket,
            matchId: "results-claim" as NonNullable<TicketRecord["matchId"]>,
            claimCount: 1,
        };
        let foreign: TicketRecord | undefined;
        let cancelAccepted = false;
        vi.mocked(readTickets).mockImplementation((step) => {
            const local = readQueueTickets(step);
            return foreign ? [...local, foreign] : local;
        });
        vi.mocked(isTicketMatchFound).mockImplementation(
            (_step, ticket) =>
                ticket.id === published.id && ticket.matchId !== null,
        );
        const lobby = await openLobby(queue, (world, step) => {
            if (
                cancelAccepted ||
                searchOf(world)?.search !== SearchState.Cancelling
            )
                return;
            cancelAccepted = true;
            foreign = published;
            emitEvent(step, MatchFoundEvent, {
                ticketId: published.id,
                joinRequest: published.joinRequest,
                matchId: published.matchId,
                roomId: requireRoomId("foreign-results-match"),
                queueName: published.queueName,
                playerIds: published.playerIds,
                waitingPlayerIds: published.waitingPlayerIds,
                claimCount: published.claimCount,
            });
        });
        const ada = await lobby.joinPage({ name: "Ada", link });
        const local = await startSearch(lobby, ada, "casual");
        const bo = await lobby.joinPage({ name: "Bo", link });

        await lobby.playUntil(
            () => searchOf(lobby.world)?.search === SearchState.Found,
            { maxSeconds: 2 },
        );
        expect(searchOf(lobby.world)?.queuedFor).toBe("Cy\nBo");
        expect(ada.player.get(MemberTrait)?.isMoving).toBe(false);
        expect(bo.player.get(MemberTrait)?.isMoving).toBe(true);

        foreign =
            outcome === "disappears"
                ? undefined
                : { ...resultsTicket, claimCount: 1 };
        await lobby.play(0.5);
        expect(readLeaves()).toEqual([[["Ada"], { ticketId: local }]]);
        expect(
            (await lobby.runAuthoritativeSystem(readTickets)).some(
                ({ id }) => id === local,
            ),
        ).toBe(false);
        expect(searchOf(lobby.world)?.search).toBe("group-changed");
        expect(bo.player.get(MemberTrait)?.isMoving).toBe(false);
        expect(joins.map(({ playerIds }) => playerIds)).toEqual([["Ada"]]);
    },
);

async function openStagedLobby(queue: TestQueue) {
    let deliver: ((step: AuthoritativeStep) => void) | undefined;
    const lobby = await openLobby(queue, (_world, step) => {
        const word = deliver;
        deliver = undefined;
        word?.(step);
    });
    const ada = await lobby.joinPage({ name: "Ada", link });
    const publish = async (word: (step: AuthoritativeStep) => void) => {
        deliver = word;
        await lobby.play(0.25);
    };
    return { lobby, ada, publish };
}

const adaId = requirePlayerId("Ada");
const localMatch = "staged-match" as NonNullable<TicketRecord["matchId"]>;

function publishEnd(
    step: AuthoritativeStep,
    ticket: Pick<TicketRecord, "id" | "joinRequest">,
) {
    emitEvent(step, TicketEndedEvent, {
        ticketId: ticket.id,
        joinRequest: ticket.joinRequest,
        queueName: "casual",
        playerIds: [adaId],
        waitingPlayerIds: [],
        reason: TicketEndReason.Left,
        playerId: adaId,
        pool: null,
        changedFields: null,
        maxPlayers: null,
    });
}

function publishFound(
    step: AuthoritativeStep,
    ticket: ReturnType<typeof readTickets>[number],
) {
    emitEvent(step, MatchFoundEvent, {
        ticketId: ticket.id,
        joinRequest: ticket.joinRequest,
        matchId: localMatch,
        roomId: requireRoomId("staged-match"),
        queueName: ticket.queueName,
        playerIds: [...ticket.playerIds],
        waitingPlayerIds: [...ticket.waitingPlayerIds],
        claimCount: 1,
    });
}

/** Answers a stop's leave with `outcome` for `ticketId`, or with no
 *  outcome, as a lost answer does. */
function answerLeave(
    step: AuthoritativeStep,
    request: number,
    outcome: QueueLeaveOutcome | null,
    ticketId: TicketRecord["id"] | null = null,
) {
    const isMatched = outcome === QueueLeaveOutcome.AlreadyMatched;
    emitEvent(step, QueueLeftEvent, {
        request,
        playerIds: [adaId],
        refused:
            outcome === null
                ? [
                      {
                          playerId: adaId,
                          reason: QueueLeaveRefusal.Unavailable,
                          matchId: null,
                          ticketId: null,
                          claimCount: null,
                          ticketPlayers: null,
                      },
                  ]
                : [],
        ...(outcome !== null && {
            target: {
                joinRequest: null,
                ticketId,
                outcome,
                matchId: isMatched ? localMatch : null,
                claimCount: isMatched ? 1 : null,
            },
        }),
    });
}

async function readOnlyTicket(lobby: TestRoom) {
    const [ticket] = await lobby.runAuthoritativeSystem(readTickets);
    if (!ticket) throw new Error("The queue showed no ticket.");
    return ticket;
}

it("stops again when the claim a Cancel met gives the ticket back", async () => {
    const { queue } = recordQueue();
    const { lobby, ada, publish } = await openStagedLobby(queue);
    await startSearch(lobby, ada, "casual");
    const ticket = await readOnlyTicket(lobby);
    vi.mocked(readTickets).mockReturnValue([ticket]);
    vi.mocked(leaveQueue).mockReturnValueOnce(100).mockReturnValueOnce(101);

    expect((await lobby.playUntil(cancel(ada))).status).toBe(
        CommandStatus.Accepted,
    );
    await publish((step) =>
        answerLeave(step, 100, QueueLeaveOutcome.AlreadyMatched, ticket.id),
    );
    await publish((step) => publishFound(step, ticket));
    expect(searchOf(lobby.world)?.search).toBe(SearchState.Found);

    //  The match fails before anyone moves, and the ticket waits again.
    vi.mocked(readTickets).mockReturnValue([{ ...ticket, claimCount: 1 }]);
    await lobby.play(0.25);
    expect(searchOf(lobby.world)?.search).toBe(SearchState.Cancelling);
    expect(ada.player.get(MemberTrait)?.isMoving).toBe(false);
    expect(readLeaves()).toEqual([
        [["Ada"], { ticketId: ticket.id }],
        [["Ada"], { ticketId: ticket.id }],
    ]);
    await publish((step) =>
        answerLeave(step, 101, QueueLeaveOutcome.Ended, ticket.id),
    );
    expect(searchOf(lobby.world)?.search).toBe(SearchState.Idle);
});

it.each(["published", "aborted"] as const)(
    "keeps an already-matched stop Cancelling until the claim is %s",
    async (outcome) => {
        const { queue } = recordQueue();
        const { lobby, ada, publish } = await openStagedLobby(queue);
        await startSearch(lobby, ada, "casual");
        const ticket = await readOnlyTicket(lobby);
        vi.mocked(readTickets).mockReturnValue([ticket]);
        vi.mocked(leaveQueue).mockReturnValue(100);

        expect((await lobby.playUntil(cancel(ada))).status).toBe(
            CommandStatus.Accepted,
        );
        await publish((step) =>
            answerLeave(step, 100, QueueLeaveOutcome.AlreadyMatched, ticket.id),
        );
        expect(searchOf(lobby.world)?.search).toBe(SearchState.Cancelling);
        expect(ada.player.get(MemberTrait)?.isMoving).toBe(false);

        if (outcome === "published")
            await publish((step) => publishFound(step, ticket));
        else await publish((step) => publishEnd(step, ticket));
        expect(searchOf(lobby.world)?.search).toBe(
            outcome === "published" ? SearchState.Found : SearchState.Idle,
        );
        expect(ada.player.get(MemberTrait)?.isMoving).toBe(
            outcome === "published",
        );
        expect(leaveQueue).toHaveBeenCalledTimes(1);
    },
);

it("ends a search cancelled in the step it was pressed", async () => {
    const { queue, joins } = recordQueue();
    const lobby = await openLobby(queue);
    const ada = await lobby.joinPage({ name: "Ada", link });
    //  Both presses reach the room in one step. The leave names the join
    //  or its ticket, as the join's answer comes before or with it.
    const pressed = play(ada, "casual");
    const cancelled = cancel(ada);
    expect((await lobby.playUntil(pressed)).status).toBe(
        CommandStatus.Accepted,
    );
    expect((await lobby.playUntil(cancelled)).status).toBe(
        CommandStatus.Accepted,
    );
    await lobby.playUntil(
        () => searchOf(lobby.world)?.search === SearchState.Idle,
    );
    expect(leaveQueue).toHaveBeenCalledTimes(1);
    expect(await lobby.runAuthoritativeSystem(readTickets)).toEqual([]);
    expect(joins).toHaveLength(1);
});

it.each(["refused", "unavailable"] as const)(
    "settles a Cancel named by its join when the join is %s",
    async (outcome) => {
        const { queue } = recordQueue();
        const { lobby, ada, publish } = await openStagedLobby(queue);
        vi.mocked(joinQueue).mockReturnValue(99);
        vi.mocked(leaveQueue).mockReturnValue(100);
        expect((await lobby.playUntil(play(ada, "casual"))).status).toBe(
            CommandStatus.Accepted,
        );
        expect((await lobby.playUntil(cancel(ada))).status).toBe(
            CommandStatus.Accepted,
        );
        await lobby.play(0.25);
        expect(readLeaves()).toEqual([[["Ada"], { joinRequest: 99 }]]);

        const reason =
            outcome === "refused"
                ? QueueJoinRefusal.AlreadyQueued
                : QueueJoinRefusal.Unavailable;
        await publish((step) =>
            emitEvent(step, QueueJoinedEvent, {
                request: 99,
                playerIds: [adaId],
                queueName: "casual",
                ticketId: null,
                reason,
                refused: [],
                retryAfterSeconds: null,
                isExisting: false,
                waitingPlayerIds: [],
                waitingRefusal: null,
            }),
        );
        //  An unavailable join made no ticket, so the stop is over.
        expect(searchOf(lobby.world)?.search).toBe(
            outcome === "refused" ? reason : SearchState.Idle,
        );
        expect(leaveQueue).toHaveBeenCalledTimes(1);
    },
);

it("offers one further Cancel on a live ticket after the wait", async () => {
    const { queue } = recordQueue();
    const { lobby, ada, publish } = await openStagedLobby(queue);
    await startSearch(lobby, ada, "casual");
    const ticket = await readOnlyTicket(lobby);
    vi.mocked(leaveQueue).mockReturnValueOnce(100).mockReturnValueOnce(101);

    expect((await lobby.playUntil(cancel(ada))).status).toBe(
        CommandStatus.Accepted,
    );
    await publish((step) => answerLeave(step, 100, null));
    expect(searchOf(lobby.world)?.search).toBe(SearchState.Cancelling);
    await lobby.playUntil(
        () => searchOf(lobby.world)?.search === SearchState.Searching,
        { maxSeconds: 11 },
    );
    expect(leaveQueue).toHaveBeenCalledTimes(1);
    expect((await lobby.playUntil(cancel(ada))).status).toBe(
        CommandStatus.Accepted,
    );
    await publish((step) =>
        answerLeave(step, 101, QueueLeaveOutcome.Ended, ticket.id),
    );
    expect(searchOf(lobby.world)?.search).toBe(SearchState.Idle);
    expect(readLeaves()).toEqual([
        [["Ada"], { ticketId: ticket.id }],
        [["Ada"], { ticketId: ticket.id }],
    ]);
});

it("ends a stop answered not-queued while the ticket still lists", async () => {
    const { queue } = recordQueue();
    const { lobby, ada, publish } = await openStagedLobby(queue);
    await startSearch(lobby, ada, "casual");
    const ticket = await readOnlyTicket(lobby);
    vi.mocked(readTickets).mockReturnValue([ticket]);
    vi.mocked(leaveQueue).mockReturnValue(100);

    expect((await lobby.playUntil(cancel(ada))).status).toBe(
        CommandStatus.Accepted,
    );
    await publish((step) =>
        answerLeave(step, 100, QueueLeaveOutcome.NotQueued, ticket.id),
    );
    expect(searchOf(lobby.world)?.search).toBe(SearchState.Idle);
    await lobby.play(0.25);
    expect(searchOf(lobby.world)?.search).toBe(SearchState.Idle);
    expect(leaveQueue).toHaveBeenCalledTimes(1);
});

it("keeps a search another room pressed when its stop answers not-owner", async () => {
    const { queue, joins } = recordQueue();
    const { lobby, ada, publish } = await openStagedLobby(queue);
    //  Another room pressed this ticket for the lobby's own player.
    const theirs: TicketRecord = {
        ...resultsTicket,
        id: "pressed-elsewhere" as TicketRecord["id"],
        queueName: "casual",
        playerIds: [adaId],
        waitingPlayerIds: [],
    };
    vi.mocked(readTickets).mockReturnValue([theirs]);
    vi.mocked(leaveQueue).mockReturnValue(100);
    await lobby.playUntil(
        () => searchOf(lobby.world)?.search === SearchState.Searching,
    );

    expect((await lobby.playUntil(cancel(ada))).status).toBe(
        CommandStatus.Accepted,
    );
    await lobby.play(0.25);
    expect(readLeaves()).toEqual([[["Ada"], { ticketId: theirs.id }]]);
    await publish((step) =>
        answerLeave(step, 100, QueueLeaveOutcome.NotOwner, theirs.id),
    );
    expect(searchOf(lobby.world)?.search).toBe(SearchState.Searching);
    await lobby.play(0.25);
    expect(searchOf(lobby.world)?.search).toBe(SearchState.Searching);
    expect(leaveQueue).toHaveBeenCalledTimes(1);
    expect(joins).toEqual([]);
});

it("opens Play after the Cancel bound when the ticket no longer lists", async () => {
    const { queue } = recordQueue();
    const { lobby, ada, publish } = await openStagedLobby(queue);
    await startSearch(lobby, ada, "casual");
    vi.mocked(leaveQueue).mockReturnValue(100);

    expect((await lobby.playUntil(cancel(ada))).status).toBe(
        CommandStatus.Accepted,
    );
    await publish((step) => answerLeave(step, 100, null));
    vi.mocked(readTickets).mockReturnValue([]);
    expect(await lobby.playUntil(play(ada, "ranked"))).toMatchObject({
        status: CommandStatus.Refused,
        reason: "busy",
    });
    await lobby.playUntil(
        () => searchOf(lobby.world)?.search === QueueJoinRefusal.Unavailable,
        { maxSeconds: 11 },
    );
    expect((await lobby.playUntil(play(ada, "ranked"))).status).toBe(
        CommandStatus.Accepted,
    );
    expect(leaveQueue).toHaveBeenCalledTimes(1);
});

it.for(["leaves", "reconnects"] as const)(
    "finishes one arrival Cancel if the new friend %s while it waits",
    async (next) => {
        const { queue, joins } = recordQueue();
        const { lobby, ada, publish } = await openStagedLobby(queue);
        const ticketId = await startSearch(lobby, ada, "casual");
        vi.mocked(leaveQueue).mockReturnValue(100);
        const bo = await lobby.joinPage({ name: "Bo", link });
        await lobby.play(0.25);
        expect(searchOf(lobby.world)).toMatchObject({
            search: SearchState.Cancelling,
            queuedFor: "Ada",
            leader: ada.player,
        });
        expect(leaveQueue).toHaveBeenCalledTimes(1);
        expect(await lobby.playUntil(play(ada, "ranked"))).toMatchObject({
            status: CommandStatus.Refused,
            reason: "busy",
        });
        if (next === "leaves") await bo.leave();
        else {
            await bo.drop();
            await bo.rejoin();
        }
        await lobby.play(0.25);
        expect(leaveQueue).toHaveBeenCalledTimes(1);
        await publish((step) =>
            answerLeave(step, 100, QueueLeaveOutcome.Ended, ticketId),
        );
        expect(searchOf(lobby.world)).toMatchObject({
            search: "group-changed",
            queuedFor: "",
            leader: ada.player,
        });
        expect(joins.map(({ playerIds }) => playerIds)).toEqual([["Ada"]]);
        expect(leaveQueue).toHaveBeenCalledTimes(1);
    },
);

it("stops a solo search when a friend already on the platform's list returns", async () => {
    const { queue } = recordQueue();
    const lobby = await openLobby(queue, undefined, [
        { playerId: adaId, isAway: false },
        { playerId: requirePlayerId("Bo"), isAway: true },
    ]);
    await lobby.joinPage({ name: "Ada", link });
    const ticket = {
        ...resultsTicket,
        joinRequest: 99,
        playerIds: [adaId],
        waitingPlayerIds: [],
    };
    vi.mocked(readTickets).mockReturnValue([ticket]);
    await lobby.play(0.25);
    expect(searchOf(lobby.world)).toMatchObject({
        search: SearchState.Searching,
        queuedFor: "Ada",
    });

    vi.mocked(leaveQueue).mockReturnValue(100);
    await lobby.joinPage({ name: "Bo", link });
    await lobby.play(0.25);
    expect(readLeaves()).toEqual([[["Ada"], { ticketId: ticket.id }]]);
});

it("does not stop because a member who already held a seat reconnects", async () => {
    const { queue } = recordQueue();
    const lobby = await openLobby(queue);
    const ada = await lobby.joinPage({ name: "Ada", link });
    const solo = await startSearch(lobby, ada, "ranked");
    await ada.drop();
    await ada.rejoin();
    await lobby.play(0.25);

    expect(searchOf(lobby.world)).toMatchObject({
        search: SearchState.Searching,
        queuedFor: "Ada",
    });
    expect((await readOnlyTicket(lobby)).id).toBe(solo);
    expect(leaveQueue).not.toHaveBeenCalled();
});

it("does not stop because a leader leaves and passes the lead", async () => {
    const { queue } = recordQueue();
    const lobby = await openLobby(queue);
    const ada = await lobby.joinPage({ name: "Ada", link });
    const bo = await lobby.joinPage({ name: "Bo", link });
    await startSearch(lobby, ada, "casual");
    await ada.leave();
    await lobby.play(0.25);

    expect(searchOf(lobby.world)?.leader).toBe(bo.player);
    expect(leaveQueue).not.toHaveBeenCalled();
});

async function openPractice(lobby: TestRoom, page: TestPage) {
    const result = await lobby.playUntil(
        sendCommand(page.world, lobbies.commands.practice, {}),
    );
    expect(result.status).toBe(CommandStatus.Accepted);
    expect(searchOf(lobby.world)?.view).toBe(LobbyView.Practice);
}

it("leaves a solo guest's Ranked refusal behind when they enter Practice", async () => {
    const lobby = await openLobby(
        createTestQueue({
            onJoinQueue: () => QueueJoinRefusal.SignInNeeded,
        }),
    );
    const page = await lobby.joinPage({ name: "Guest", link });
    await lobby.playUntil(play(page, "ranked"));
    await lobby.playUntil(
        () => searchOf(page.world)?.search === QueueJoinRefusal.SignInNeeded,
    );
    await openPractice(lobby, page);
    await lobby.playUntil(
        () => searchOf(page.world)?.view === LobbyView.Practice,
    );
    const restore = globalJsdom();
    try {
        const menu = renderHook(useLobbyMenu, {
            wrapper: ({ children }) =>
                createElement(WorldProvider, { world: page.world }, children),
        });
        expect(menu.result.current.screen).toBe(MenuScreen.Practice);
        expect(menu.result.current.notice).toBeNull();
    } finally {
        cleanup();
        restore();
    }
});

it("closes shared Practice when its last member leaves", async () => {
    const { queue } = recordQueue();
    const lobby = await openLobby(queue);
    const ada = await lobby.joinPage({ name: "Ada", link });
    await openPractice(lobby, ada);
    await ada.leave();
    await lobby.play(0.25);
    expect(ada.player.isAlive()).toBe(false);
    const returning = await lobby.joinPage({ name: "Ada", link });

    expect(searchOf(returning.world)?.view).toBe(LobbyView.Menu);
});

it.each(["connected", "held"] as const)(
    "keeps shared Practice for a %s member who stayed",
    async (connection) => {
        const { queue } = recordQueue();
        const { lobby, ada, publish } = await openStagedLobby(queue);
        await openPractice(lobby, ada);
        await startSearch(lobby, ada, "casual");
        const ticket = await readOnlyTicket(lobby);
        //  The claim comes first, so the friend's arrival stops nothing.
        await publish((step) => publishFound(step, ticket));
        const bo = await lobby.joinPage({ name: "Bo", link });
        expect(ada.player.get(MemberTrait)?.isMoving).toBe(true);
        if (connection === "held") await bo.drop();

        await ada.leave();
        await lobby.play(0.25);
        expect(ada.player.isAlive()).toBe(false);
        expect(bo.player.isAlive()).toBe(true);
        expect(searchOf(lobby.world)).toMatchObject({
            view: LobbyView.Practice,
            search: SearchState.Idle,
        });
        if (connection === "held") await bo.rejoin();
        await lobby.play(0.25);
        expect(searchOf(bo.world)?.view).toBe(LobbyView.Practice);
    },
);

engineIt.for([
    {
        label: "replaced",
        reason: LeaveReason.ConnectionReplaced,
        relocating: false,
    },
    { label: "signed-in", reason: LeaveReason.SignedIn, relocating: false },
    { label: "expired", reason: LeaveReason.HoldEnded, relocating: false },
    { label: "relocated", reason: LeaveReason.Moved, relocating: true },
])(
    "makes the lobby playable after its last seat is $label",
    async ({ reason, relocating }, { createTestWorld }) => {
        const made = createTestWorld({
            room,
            kind: "lobby",
            plugins: game.plugins,
        });
        const ada = addPlayer(made.world, { name: "Ada" });
        made.step(2);
        const practice = sendCommand(made.world, lobbies.commands.practice, {});
        made.step(2);
        expect((await practice).status).toBe(CommandStatus.Accepted);
        expect(searchOf(made.world)?.view).toBe(LobbyView.Practice);

        if (reason === LeaveReason.HoldEnded) {
            dropPlayer(made.world, ada);
            made.step(2);
            expect(searchOf(made.world)?.view).toBe(LobbyView.Practice);
        }
        if (relocating)
            vi.mocked(readScheduledMove).mockReturnValue({
                atSeconds: 0,
                reason: RoomMoveReason.Maintenance,
                version: null,
                effect: RoomMoveEffect.Move,
            });
        removePlayer(made.world, ada, { reason });
        made.step(2);
        expect(ada.isAlive()).toBe(false);
        if (!relocating)
            expect(searchOf(made.world)?.view).toBe(LobbyView.Menu);

        const returning = addPlayer(made.world, { name: "Ada" });
        made.step(2);
        const enter = sendCommand(made.world, lobbies.commands.practice, {});
        made.step(2);
        expect((await enter).status).toBe(CommandStatus.Accepted);
        expect(searchOf(made.world)?.view).toBe(LobbyView.Practice);
        expect(isInputIgnored(returning)).toBe(false);
        expect(readControlled(made.world, returning, CarTrait)).toHaveLength(1);
    },
);

it.for([
    { reason: null, foundAfterReturn: false },
    { reason: QueueJoinRefusal.Unavailable, foundAfterReturn: false },
    { reason: null, foundAfterReturn: true },
    { reason: QueueJoinRefusal.Unavailable, foundAfterReturn: true },
])(
    "settles the consumed ticket with Join result $reason and Found after return $foundAfterReturn",
    async ({ reason, foundAfterReturn }) => {
        const { queue, joins } = recordQueue();
        const { lobby, ada, publish } = await openStagedLobby(queue);
        vi.mocked(joinQueue).mockReturnValue(99);
        const ticket: TicketRecord = {
            ...resultsTicket,
            id: "consumed-local" as TicketRecord["id"],
            joinRequest: 99,
            queueName: "casual",
            playerIds: [adaId],
            waitingPlayerIds: [],
        };

        await openPractice(lobby, ada);
        expect((await lobby.playUntil(play(ada, "casual"))).status).toBe(
            CommandStatus.Accepted,
        );
        expect(searchOf(lobby.world)?.search).toBe(SearchState.Joining);

        // Stage the queue word and matching return independently of the seat.
        // The consumed ticket can publish Found without ever listing.
        await ada.leave();
        expect(ada.player.isAlive()).toBe(false);
        expect(await lobby.runAuthoritativeSystem(readTickets)).toEqual([]);
        if (!foundAfterReturn)
            await publish((step) => publishFound(step, ticket));
        vi.mocked(readArrival).mockReturnValue({
            by: ArrivalWay.Return,
            ticketId: ticket.id,
            matchId: localMatch,
            returnCause: ReturnCause.Returned,
        });
        const returning = await lobby.joinPage({ name: "Ada", link });
        await publish((step) => {
            if (foundAfterReturn) publishFound(step, ticket);
            emitEvent(step, QueueJoinedEvent, {
                request: 99,
                playerIds: [adaId],
                queueName: ticket.queueName,
                ticketId: reason === null ? ticket.id : null,
                reason,
                refused: [],
                retryAfterSeconds: null,
                isExisting: false,
                waitingPlayerIds: [],
                waitingRefusal: null,
            });
        });

        expect(searchOf(returning.world)).toMatchObject({
            view: LobbyView.Menu,
            search: SearchState.Idle,
            queuedFor: "",
        });
        expect(returning.player.get(MemberTrait)?.isMoving).toBe(false);
        expect(joins).toEqual([]);
        expect(leaveQueue).not.toHaveBeenCalled();
        expect(joinQueue).toHaveBeenCalledTimes(1);
    },
);

it("lets a player cancel a requeued Ranked ticket after their match is cancelled", async () => {
    const { queue, joins } = recordQueue();
    const { lobby, ada, publish } = await openStagedLobby(queue);
    vi.mocked(joinQueue).mockReturnValue(99);
    const ticket: TicketRecord = {
        ...resultsTicket,
        id: "short-ranked" as TicketRecord["id"],
        joinRequest: 99,
        playerIds: [adaId],
        waitingPlayerIds: [],
        claimCount: 1,
        matchId: null,
    };

    await openPractice(lobby, ada);
    expect((await lobby.playUntil(play(ada, "ranked"))).status).toBe(
        CommandStatus.Accepted,
    );
    await ada.leave();
    expect(ada.player.isAlive()).toBe(false);
    vi.mocked(readArrival).mockReturnValue({
        by: ArrivalWay.Return,
        ticketId: ticket.id,
        matchId: localMatch,
        returnCause: ReturnCause.Cancelled,
    });
    const returning = await lobby.joinPage({ name: "Ada", link });
    await publish((step) => publishFound(step, ticket));
    expect(searchOf(lobby.world)).toMatchObject({
        view: LobbyView.Menu,
        search: SearchState.Idle,
    });
    expect(returning.player.get(MemberTrait)?.isMoving).toBe(false);

    // The same ticket waits with the same age after its members return.
    vi.mocked(readTickets).mockReturnValue([ticket]);
    await lobby.play(0.25);
    expect(searchOf(lobby.world)).toMatchObject({
        view: LobbyView.Menu,
        search: SearchState.Searching,
        queuedFor: "Ada",
    });
    vi.mocked(leaveQueue).mockReturnValue(100);
    expect((await lobby.playUntil(cancel(returning))).status).toBe(
        CommandStatus.Accepted,
    );
    await lobby.play(0.25);
    expect(leaveQueue).toHaveBeenCalledTimes(1);
    expect(joins).toEqual([]);
});

it("opens the menu for a friend joining the vacant court just before two returns", async () => {
    const { queue } = recordQueue();
    const lobby = await openLobby(queue);
    const [ada, bo] = await lobby.joinPages([
        { name: "Ada", link },
        { name: "Bo", link },
    ]);
    await openPractice(lobby, ada);
    await ada.leave();
    await bo.leave();
    await lobby.play(0.25);
    const cy = await lobby.joinPage({ name: "Cy", link });
    const returning = await lobby.joinPages([
        { name: "Ada", link },
        { name: "Bo", link },
    ]);

    for (const page of [cy, ...returning]) {
        expect(searchOf(page.world)?.view).toBe(LobbyView.Menu);
        expect(isInputIgnored(page.player)).toBe(true);
        expect(readControlled(lobby.world, page.player, CarTrait)).toHaveLength(
            1,
        );
    }
});

it("preserves Practice entered by a new member when an old claim arrives", async () => {
    const { queue } = recordQueue();
    const { lobby, ada, publish } = await openStagedLobby(queue);
    const id = await startSearch(lobby, ada, "casual");
    const ticket = await readOnlyTicket(lobby);
    expect(ticket.id).toBe(id);
    await ada.leave();
    const bo = await lobby.joinPage({ name: "Bo", link });
    await openPractice(lobby, bo);

    await publish((step) => publishFound(step, ticket));

    expect(searchOf(bo.world)?.view).toBe(LobbyView.Practice);
});
