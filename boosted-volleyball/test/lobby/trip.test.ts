// @vitest-environment node
import {
    act,
    cleanup,
    fireEvent,
    render,
    renderHook,
} from "@testing-library/react/pure";
import { WorldProvider } from "@spawnite/engine";
import {
    matches,
    MatchReturnState,
    MatchSearchState,
    readMatchResultsState,
    useMatchResultsActions,
    type MatchResultsActions,
} from "@spawnite/engine/matches";
import globalJsdom from "global-jsdom";
import { createElement } from "react";
import {
    CommandStatus,
    definePlugin,
    defineSystem,
    Phase,
    PlayersReturnedEvent,
    type PlayersReturnedRecord,
    readEvents,
    readPlayers,
    type AuthoritativeStep,
    type Plugin,
    isInputIgnored,
    MatchResultRefusal,
    type MatchStanding,
    readControlled,
    readGameSeconds,
    readGameSecondsAfter,
    readLocalPlayer,
    readPlayerId,
    readSecondsUntil,
    readTickets,
    readTrait,
    requirePlayerId,
    requireRoomId,
    ReturnRefusal,
    sendCommand,
    setTrait,
    TransformTrait,
} from "@spawnite/engine/core";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test runs a room, as the room's testing entry serves it
import {
    createTestQueue,
    startTestRoom,
    type TestQueue,
    type TestRoom,
    type TestPage,
} from "@spawnite/room/testing";
import { afterEach, expect, it } from "vitest";
import { BotRole, readBots } from "../../src/bots/botDrivers";
import { CarTrait } from "../../src/car/car";
import { game } from "../../src/game";
import {
    findLobby,
    lobbies,
    LobbySearchTrait,
    LobbyTrait,
    LobbyView,
    SearchState,
} from "../../src/lobby/lobby";
import {
    ArrivalTrait,
    findMatchRoom,
    isCourtResultOpen,
    MatchRoomPhase,
    MatchRoomTrait,
} from "../../src/lobby/matchRoom";
import {
    findMatchEntity,
    MatchPhase,
    MatchTrait,
    readCelebrationSpot,
} from "../../src/rules/match";
import {
    useEndBeat,
    useIsEndShown,
    useResultsFooter,
} from "../../src/hud/MatchEnd";
import { EndActions } from "../../src/hud/results/EndActions";
import { MatchStatsTrait, readBestSeat } from "../../src/rules/stats";
import { endMatch, readSeatedCars } from "../../src/rules/rally";
import { MatchResultTrait, ReportState } from "../../src/rules/result";
import { Side } from "../../src/rules/sides";
import { Court } from "../../src/scenes/Court";
import { tuningDefaults } from "../../src/tuning/defaults";
import { findTuningEntity, TuningTrait } from "../../src/tuning/tuning";

//  The trip through the queue: a party in its lobby presses Play Casual,
//  the queue moves it to a match room, the room plays the match with each
//  party on one side and fillers in the empty seats, writes the result
//  and sends every player back to the lobby the player came from. The
//  lobby's own match, where no queue answers, is `lobbyRoom.test.ts`. The
//  test rooms seat any page in a private room, so the invite's own entry
//  is not exercised here.

const timeout = 240_000;
//  The two-lobby case took 97 s alone and passed 240 s in a loaded suite.
const twoLobbyTimeout = 480_000;
const link = { latencyMilliseconds: 60, jitterMilliseconds: 10 };
const { countdownSeconds, serveClockSeconds, betweenPointsSeconds } =
    tuningDefaults;
/** Room seconds for the match point to play out, the bots' rally of it
 *  included, its result to show and the room to send everyone home. */
const toTheEnd = {
    maxSeconds:
        countdownSeconds +
        serveClockSeconds +
        betweenPointsSeconds +
        tuningDefaults.celebrationSeconds +
        tuningDefaults.resultSeconds +
        50,
};

const rooms: TestRoom[] = [];
afterEach(async () => {
    for (const room of rooms.splice(0).reverse()) await room.close();
});

/** A lobby owned by `owner`, on the trip's queue. */
async function openLobby(queue: TestQueue, owner: string, seed: number) {
    const room = await startTestRoom({
        game,
        scene: Court,
        queue,
        kind: "lobby",
        roomId: requireRoomId(`lobby-${owner}`),
        privateRoom: { leaderPlayerId: requirePlayerId(owner) },
        seed,
    });
    rooms.push(room);
    return room;
}

/** The match room the queue sends groups to. */
async function openMatch(
    queue: TestQueue,
    testPlugins: readonly Plugin[] = [],
) {
    const room = await startTestRoom({
        game,
        scene: Court,
        queue,
        kind: "match",
        matchRoom: true,
        testPlugins,
        roomId: requireRoomId("match"),
        seed: 9,
    });
    rooms.push(room);
    return room;
}

/** The lobby's record on `room`. */
function readLobby(room: TestRoom) {
    const entity = findLobby(room.world);
    return entity && readTrait(entity, LobbyTrait);
}

/** The match room's record on `room`. */
function readRoom(room: TestRoom) {
    const entity = findMatchRoom(room.world);
    return entity && readTrait(entity, MatchRoomTrait);
}

/** Presses Play Casual, or Play Ranked where `isRanked`, for `room`'s
 *  party from `leader`'s page, and answers the ticket's id once the lobby
 *  reads it searching. */
async function searchFrom(
    room: TestRoom,
    leader: { world: TestRoom["world"] },
    { isRanked = false } = {},
) {
    const { playCasual, playRanked } = lobbies.commands;
    const played = await room.playUntil(
        sendCommand(leader.world, isRanked ? playRanked : playCasual, {}),
    );
    expect(played.status).toBe(CommandStatus.Accepted);
    await room.playUntil(
        () => readLobby(room)?.search === SearchState.Searching,
    );
    const [ticket] = await room.runAuthoritativeSystem(readTickets);
    if (!ticket) throw new Error("The queue showed no ticket.");
    return ticket.id;
}

/** Reads or presses the real page hook, keeping the DOM mounted until
 *  the room answers the command. */
async function withResultActions(
    page: TestPage,
    read: (actions: MatchResultsActions) => void,
    settle: () => Promise<void>,
) {
    const restore = globalJsdom();
    try {
        const hook = renderHook(useMatchResultsActions, {
            wrapper: ({ children }) =>
                createElement(WorldProvider, { world: page.world }, children),
        });
        act(() => read(hook.result.current));
        // The command is answered while the page still has its DOM. Do
        // not wrap the room clock in act: its own scene flushes React.
        await settle();
    } finally {
        try {
            cleanup();
        } finally {
            restore();
        }
    }
}

/** Presses Back to lobby on the actual player's page. */
async function pressResultHome(room: TestRoom, page: TestPage) {
    await room.play(0.5);
    await withResultActions(
        page,
        ({ backToLobby }) => {
            expect(backToLobby?.isEnabled).toBe(true);
            backToLobby?.press();
        },
        () => room.play(0.75),
    );
}

/** The result countdown on the player's actual page. */
function readPageResultsSeconds(page: TestPage) {
    const restore = globalJsdom();
    try {
        const hook = renderHook(useEndBeat, {
            wrapper: ({ children }) =>
                createElement(WorldProvider, { world: page.world }, children),
        });
        return hook.result.current.secondsLeft;
    } finally {
        try {
            cleanup();
        } finally {
            restore();
        }
    }
}

/** The results as the player's actual page draws them: whether the match
 *  end shows at all, by the gate MatchEnd itself reads, then the top
 *  status's line and Cancel, the countdown and the footer's buttons. The
 *  HUD's layer needs the screen only `<Game>` mounts, so the footer draws
 *  here in place. */
function readPageFooter(page: TestPage) {
    const restore = globalJsdom();
    try {
        let isShown = false;
        const { container } = render(
            createElement(
                WorldProvider,
                { world: page.world },
                createElement(() => {
                    isShown = useIsEndShown();
                    return createElement(EndActions, useResultsFooter());
                }),
            ),
        );
        const search = container.querySelector(".ss-strip");
        const cancel = search?.querySelector("button");
        return {
            isShown,
            searchLine:
                search?.querySelector(".ss-strip-head")?.textContent ?? null,
            canCancel: cancel ? !cancel.disabled : null,
            countdown:
                container.querySelector(".ss-res-countdown")?.textContent ||
                null,
            buttons: Array.from(
                container.querySelectorAll<HTMLButtonElement>(
                    ".ss-res-buttons button",
                ),
                (button) =>
                    [
                        button.querySelector(".ss-k-label, .ss-k-main-label")
                            ?.textContent,
                        !button.disabled,
                    ] as const,
            ),
        };
    } finally {
        try {
            cleanup();
        } finally {
            restore();
        }
    }
}

/** Presses the top Cancel the player's actual page draws, keeping the
 *  DOM mounted until the room answers it. */
async function pressPageCancel(page: TestPage, settle: () => Promise<void>) {
    const restore = globalJsdom();
    try {
        const { container } = render(
            createElement(
                WorldProvider,
                { world: page.world },
                createElement(() =>
                    createElement(EndActions, useResultsFooter()),
                ),
            ),
        );
        const cancel =
            container.querySelector<HTMLButtonElement>(".ss-strip button");
        if (!cancel) throw new Error("The results drew no Cancel.");
        expect(cancel.disabled).toBe(false);
        act(() => {
            fireEvent.click(cancel);
        });
        await settle();
    } finally {
        try {
            cleanup();
        } finally {
            restore();
        }
    }
}

/** The seat of the car `room`'s page named `name` drives. */
function readSeatOf(room: TestRoom, name: string) {
    const page = room.pages.find((each) => each.name === name);
    const [car] = page ? readControlled(room.world, page.player, CarTrait) : [];
    return readSeatedCars(room.world).find((each) => each.car === car);
}

/** Sets the match's score to 8 all, so the next point wins it. */
async function setMatchPoint(room: TestRoom) {
    await room.runAuthoritativeSystem((step) => {
        const entity = findMatchEntity(step.world);
        if (!entity) throw new Error("No match.");
        setTrait(step, entity, MatchTrait, { orange: 8, blue: 8 });
    });
}

/** The names of `room`'s last `count` pages, sorted. */
function readLastNames(room: TestRoom, count: number) {
    return room.pages
        .slice(-count)
        .map((page) => page.name)
        .sort();
}

it(
    "queues a party of two from its lobby, plays the match in a match room, and brings both back to the menu",
    async () => {
        const queue = createTestQueue();
        const lobby = await openLobby(queue, "Ada", 1);
        const match = await openMatch(queue);
        const ada = await lobby.joinPage({ name: "Ada", link, seed: 1 });
        await lobby.play(0.5);
        await lobby.joinPage({ name: "Bo", link, seed: 2 });
        await lobby.play(0.5);
        const ticketId = await searchFrom(lobby, ada);

        queue.assignMatch({ room: match, ticketIds: [ticketId] });
        await lobby.playUntil(() => match.pages.length === 2);
        await match.playUntil(
            () => readRoom(match)?.phase === MatchRoomPhase.Playing,
        );
        //  The party on one side, the returning pair's bots across.
        const seated = readSeatedCars(match.world);
        expect(seated).toHaveLength(4);
        const adaSeat = readSeatOf(match, "Ada");
        expect(adaSeat?.isFiller).toBe(false);
        expect(readSeatOf(match, "Bo")?.side).toBe(adaSeat?.side);
        expect(
            readBots(match.world)
                .map((each) => each.role)
                .sort(),
        ).toEqual([BotRole.Back, BotRole.Front]);
        expect(seated.some((each) => each.isFiller)).toBe(false);

        await setMatchPoint(match);
        await match.playUntil(
            () =>
                readRoom(match)?.phase === MatchRoomPhase.Home &&
                lobby.pages.length === 4,
            toTheEnd,
        );
        const holder = match.world.queryFirst(MatchResultTrait);
        const result = holder && readTrait(holder, MatchResultTrait);
        expect(
            [result?.orange, result?.blue].sort((a, b) => (a ?? 0) - (b ?? 0)),
        ).toEqual([8, 9]);
        expect(result?.leftEarlyNames).toEqual([]);
        //  Casual rates nobody.
        expect(readRoom(match)?.resultRequest).toBe(0);

        //  Back in the lobby: both players, the menu, no search, the cars
        //  parked for the two of them.
        expect(readLastNames(lobby, 2)).toEqual(["Ada", "Bo"]);
        await lobby.play(0.5);
        expect(readLobby(lobby)).toMatchObject({
            view: LobbyView.Menu,
            search: SearchState.Idle,
        });
        expect(readLobby(lobby)?.parkedFor.split("\n").sort()).toEqual([
            "Ada",
            "Bo",
        ]);
    },
    timeout,
);

it(
    "ends a Casual match with the winners' celebration and the scoreboard: the winning pair on its mark, every player held, a row a driver, and Back to lobby taking its presser home before the timer takes the rest",
    async () => {
        const queue = createTestQueue();
        const lobby = await openLobby(queue, "Ada", 1);
        const match = await openMatch(queue);
        const ada = await lobby.joinPage({ name: "Ada", link, seed: 1 });
        await lobby.play(0.5);
        await lobby.joinPage({ name: "Bo", link, seed: 2 });
        await lobby.play(0.5);
        const ticketId = await searchFrom(lobby, ada);
        queue.assignMatch({ room: match, ticketIds: [ticketId] });
        await lobby.playUntil(() => match.pages.length === 2);
        await match.playUntil(
            () => readRoom(match)?.phase === MatchRoomPhase.Playing,
        );

        await setMatchPoint(match);
        const readRecord = () => {
            const entity = findMatchEntity(match.world);
            return entity && readTrait(entity, MatchTrait);
        };
        await match.playUntil(
            () => readRecord()?.phase === MatchPhase.Over,
            toTheEnd,
        );
        expect(readRecord()?.lineUpAtSeconds).toBe(
            readRecord()?.phaseAtSeconds,
        );
        const winner = readRecord()?.winner;
        if (!winner) throw new Error("The match has no winner.");
        //  The winners on their mark facing their own end, the best player
        //  the near car, and every player and losing bot held.
        const nearSeat = readBestSeat(match.world, winner);
        for (const { car, side, seat } of readSeatedCars(match.world)) {
            if (side !== winner) continue;
            const spot = readCelebrationSpot(
                tuningDefaults,
                side,
                seat,
                undefined,
                nearSeat,
            );
            const at = readTrait(car, TransformTrait)?.position;
            expect(
                Math.hypot((at?.x ?? 0) - spot.x, (at?.z ?? 0) - spot.z),
            ).toBeLessThan(1.5);
        }
        for (const { car, side } of readSeatedCars(match.world)) {
            const driver = match.pages.find((page) =>
                readControlled(match.world, page.player, CarTrait).includes(
                    car,
                ),
            )?.player;
            const bot = readBots(match.world).find((each) =>
                readControlled(match.world, each.bot, CarTrait).includes(car),
            )?.bot;
            const player = driver ?? bot;
            if (!player) continue;
            expect(isInputIgnored(player)).toBe(
                driver !== undefined || side !== winner,
            );
        }
        //  A row for each driver who took a seat: the pair and two bots.
        const statsHolder = findMatchEntity(match.world);
        const stats = statsHolder && readTrait(statsHolder, MatchStatsTrait);
        expect(
            stats?.names.filter((_, at) => !stats.isBots[at]).sort(),
        ).toEqual(["Ada", "Bo"]);
        expect(stats?.ids).toHaveLength(4);
        //  A bot's row is its seat's, since the room gives bots their ids
        //  by seat.
        const botIds = stats?.ids.filter((_, at) => stats.isBots[at]) ?? [];
        expect(botIds).toHaveLength(2);
        for (const id of botIds) expect(id).toMatch(/^bot:(orange|blue):[01]$/);

        //  Ada leaves the result at once; Bo stays for the timer.
        const adaHere = match.pages.find((page) => page.name === "Ada");
        if (!adaHere) throw new Error("Ada is not in the match.");
        //  The answer can be lost as Ada moves, so only a refusal fails.
        await pressResultHome(match, adaHere);
        await match.playUntil(() => lobby.pages.length === 3);
        expect(readLastNames(lobby, 1)).toEqual(["Ada"]);
        expect(readRecord()?.phase).toBe(MatchPhase.Over);
        await match.playUntil(
            () =>
                readRoom(match)?.phase === MatchRoomPhase.Home &&
                lobby.pages.length === 4,
            toTheEnd,
        );
        expect(readLastNames(lobby, 1)).toEqual(["Bo"]);
    },
    timeout,
);

it(
    "seats two parties from two lobbies on their own sides, writes one result, and sends each party back to its own lobby's menu",
    async () => {
        const queue = createTestQueue();
        const first = await openLobby(queue, "Ada", 1);
        const second = await openLobby(queue, "Cy", 2);
        const match = await openMatch(queue);
        const ada = await first.joinPage({ name: "Ada", link, seed: 1 });
        await first.play(0.5);
        await first.joinPage({ name: "Bo", link, seed: 2 });
        await first.play(0.5);
        const cy = await second.joinPage({ name: "Cy", link, seed: 3 });
        await second.play(0.5);

        const pair = await searchFrom(first, ada);
        //  Dee comes into the first lobby after its search began, holds no
        //  place on its ticket, and stays when the match takes the pair.
        await first.joinPage({ name: "Dee", link, seed: 4 });
        await first.play(0.5);
        //  Every page reads whom the search holds, so Dee's menu shows the
        //  search as the pair's.
        expect(readLobby(first)?.queuedFor.split("\n").sort()).toEqual([
            "Ada",
            "Bo",
        ]);
        //  The second party searches, then drives in practice.
        const solo = await searchFrom(second, cy);
        await second.playUntil(
            sendCommand(cy.world, lobbies.commands.practice, {}),
        );
        await second.play(0.25);
        expect(readLobby(second)?.view).toBe(LobbyView.Practice);

        queue.assignMatch({ room: match, ticketIds: [pair, solo] });
        await first.playUntil(() => match.pages.length === 2);
        await second.playUntil(() => match.pages.length === 3);
        //  The pair gone, the lobby Dee waits in reads its menu again.
        await first.play(1);
        expect(readLobby(first)).toMatchObject({
            view: LobbyView.Menu,
            search: SearchState.Idle,
        });

        await match.playUntil(
            () => readRoom(match)?.phase === MatchRoomPhase.Playing,
        );
        const adaSeat = readSeatOf(match, "Ada");
        const cySeat = readSeatOf(match, "Cy");
        expect(readSeatOf(match, "Bo")?.side).toBe(adaSeat?.side);
        expect(cySeat?.side).not.toBe(adaSeat?.side);
        //  Cy's seat beside a bot partner, and no idle car on the court.
        expect(
            readSeatedCars(match.world).filter(
                (each) => each.side === cySeat?.side,
            ),
        ).toHaveLength(2);
        expect(readSeatedCars(match.world).some((each) => each.isFiller)).toBe(
            false,
        );
        expect(readBots(match.world)).toMatchObject([
            {
                role: BotRole.Partner,
                sign: cySeat?.side === Side.Orange ? -1 : 1,
            },
        ]);

        await setMatchPoint(match);
        await match.playUntil(
            () =>
                readRoom(match)?.phase === MatchRoomPhase.Home &&
                first.pages.length === 5 &&
                second.pages.length === 2,
            toTheEnd,
        );
        expect(readBots(match.world)).toEqual([]);
        //  One result, its winner the side with nine.
        const results = match.world.query(MatchResultTrait);
        expect(results).toHaveLength(1);
        const result = results[0] && readTrait(results[0], MatchResultTrait);
        expect(result?.winner).toBe(
            (result?.orange ?? 0) > (result?.blue ?? 0)
                ? Side.Orange
                : Side.Blue,
        );
        //  Each party in its own lobby, on the menu. The two returns
        //  from one batch need not reach the lobby in seat order.
        expect(readLastNames(first, 2)).toEqual(["Ada", "Bo"]);
        expect(readLastNames(second, 1)).toEqual(["Cy"]);
        await first.play(0.5);
        await second.play(0.5);
        for (const lobby of [first, second])
            expect(readLobby(lobby)).toMatchObject({
                view: LobbyView.Menu,
                search: SearchState.Idle,
            });
    },
    twoLobbyTimeout,
);

it(
    "plays Ranked: two parties on the teams the queue named, no bots, a player's Leave match sending the player home and the side on short, one rated result naming the leaver, and each party back on its menu",
    async () => {
        const reports: Array<readonly MatchStanding[]> = [];
        const queue = createTestQueue({
            onReportMatchResult: ({ standings }) => {
                reports.push(structuredClone(standings));
                return MatchResultRefusal.Unavailable;
            },
        });
        const first = await openLobby(queue, "Ada", 1);
        const second = await openLobby(queue, "Cy", 2);
        const match = await openMatch(queue);
        const ada = await first.joinPage({ name: "Ada", link, seed: 1 });
        await first.play(0.5);
        await first.joinPage({ name: "Bo", link, seed: 2 });
        await first.play(0.5);
        const cy = await second.joinPage({ name: "Cy", link, seed: 3 });
        await second.play(0.5);
        await second.joinPage({ name: "Dee", link, seed: 4 });
        await second.play(0.5);

        const pair = await searchFrom(first, ada, { isRanked: true });
        const other = await searchFrom(second, cy, { isRanked: true });
        expect(readLobby(first)?.queueName).toBe("ranked");
        const [ticket] = await first.runAuthoritativeSystem(readTickets);
        expect(ticket?.queueName).toBe("ranked");

        //  The queue puts Ada's party on blue, so the side follows the
        //  team and not the order the parties came in.
        queue.assignMatch({
            room: match,
            ticketIds: [pair, other],
            teams: [
                { declaredTeam: "blue", ticketIds: [pair] },
                { declaredTeam: "orange", ticketIds: [other] },
            ],
        });
        await first.playUntil(() => match.pages.length === 2);
        await second.playUntil(() => match.pages.length === 4);
        await match.playUntil(
            () => readRoom(match)?.phase === MatchRoomPhase.Playing,
        );
        expect(readSeatOf(match, "Ada")?.side).toBe(Side.Blue);
        expect(readSeatOf(match, "Bo")?.side).toBe(Side.Blue);
        expect(readSeatOf(match, "Cy")?.side).toBe(Side.Orange);
        expect(readSeatOf(match, "Dee")?.side).toBe(Side.Orange);
        expect(readBots(match.world)).toEqual([]);
        expect(readRoom(match)?.resultRequest).toBe(0);

        //  Dee presses Leave match: Dee goes home, and orange plays on
        //  short, with no bot in Dee's seat.
        const dee = match.pages.find((page) => page.name === "Dee");
        if (!dee) throw new Error("Dee is not in the match.");
        const left = await match.playUntil(
            sendCommand(dee.world, lobbies.commands.leaveMatch, {}),
        );
        expect(left.status).not.toBe(CommandStatus.Refused);
        await match.playUntil(() => second.pages.length === 3);
        expect(readLastNames(second, 1)).toEqual(["Dee"]);
        await match.play(1);
        expect(readSeatedCars(match.world)).toHaveLength(3);
        expect(readBots(match.world)).toEqual([]);

        await setMatchPoint(match);
        //  Ada leaves the scoreboard: home once the rated report settles,
        //  while the match still shows its end to the rest.
        await match.playUntil(() => {
            const entity = findMatchEntity(match.world);
            return (
                (entity && readTrait(entity, MatchTrait)?.phase) ===
                MatchPhase.Over
            );
        }, toTheEnd);
        const adaHere = match.pages.find((page) => page.name === "Ada");
        if (!adaHere) throw new Error("Ada is not in the match.");
        //  The answer can be lost as Ada moves, so only a refusal fails.
        await pressResultHome(match, adaHere);
        await match.playUntil(() => first.pages.length === 3, toTheEnd);
        expect(readLastNames(first, 1)).toEqual(["Ada"]);
        expect(readRoom(match)?.resultState).not.toBe(ReportState.Pending);
        await match.playUntil(
            () =>
                readRoom(match)?.phase === MatchRoomPhase.Home &&
                first.pages.length === 4 &&
                second.pages.length === 4,
            toTheEnd,
        );
        expect(readRoom(match)?.resultRequest).toBeGreaterThan(0);
        //  The room service owns retries of the same request. A final
        //  unavailable answer permits one new request with frozen standings.
        expect(reports).toHaveLength(2);
        expect(reports[1]).toEqual(reports[0]);
        expect(readRoom(match)?.resultState).toBe(ReportState.Failed);
        const holder = match.world.queryFirst(MatchResultTrait);
        expect(
            holder && readTrait(holder, MatchResultTrait)?.leftEarlyNames,
        ).toEqual(["Dee"]);
        expect(readLastNames(first, 2)).toEqual(["Ada", "Bo"]);
        expect(readLastNames(second, 1)).toEqual(["Cy"]);
        await first.play(0.5);
        expect(readLobby(first)).toMatchObject({
            view: LobbyView.Menu,
            search: SearchState.Idle,
        });
    },
    timeout,
);

it(
    "takes a Ranked search to Casual in two presses of the leader's: Cancel ends the Ranked ticket, then Play Casual searches",
    async () => {
        const queue = createTestQueue();
        const lobby = await openLobby(queue, "Ada", 1);
        const ada = await lobby.joinPage({ name: "Ada", link, seed: 1 });
        await lobby.play(0.5);
        const ranked = await searchFrom(lobby, ada, { isRanked: true });

        const cancelled = await lobby.playUntil(
            sendCommand(ada.world, lobbies.commands.cancelSearch, {}),
        );
        expect(cancelled.status).toBe(CommandStatus.Accepted);
        await lobby.playUntil(
            () => readLobby(lobby)?.search === SearchState.Idle,
        );
        expect(await lobby.runAuthoritativeSystem(readTickets)).toEqual([]);
        const pressed = await lobby.playUntil(
            sendCommand(ada.world, lobbies.commands.playCasual, {}),
        );
        expect(pressed.status).toBe(CommandStatus.Accepted);
        await lobby.playUntil(
            () =>
                readLobby(lobby)?.queueName === "casual" &&
                readLobby(lobby)?.search === SearchState.Searching,
        );
        const tickets = await lobby.runAuthoritativeSystem(readTickets);
        expect(tickets.map((ticket) => ticket.queueName)).toEqual(["casual"]);
        expect(tickets[0]?.id).not.toBe(ranked);
    },
    timeout,
);

it(
    "finds a live Ranked search again in a lobby whose last press was Casual, and learns its queue and age from the ticket",
    async () => {
        const queue = createTestQueue();
        const lobby = await openLobby(queue, "Ada", 1);
        const ada = await lobby.joinPage({ name: "Ada", link, seed: 1 });
        await lobby.play(0.5);
        const ranked = await searchFrom(lobby, ada, { isRanked: true });
        const [ticket] = await lobby.runAuthoritativeSystem(readTickets);

        //  The lobby loses the search, as when a lagging list dropped the
        //  Ranked ticket and a press of Casual was refused
        //  `already-queued`, while the ticket still lives.
        await lobby.runAuthoritativeSystem((step) => {
            const entity = findLobby(step.world);
            if (!entity) throw new Error("No lobby.");
            setTrait(step, entity, LobbyTrait, {
                queueName: "casual",
                search: "already-queued",
                searchSince: 0,
            });
            setTrait(step, entity, LobbySearchTrait, {
                search: "already-queued",
                ticketId: "",
                wasListed: false,
                queuedFor: "",
            });
        });
        await lobby.play(1);
        expect(readLobby(lobby)).toMatchObject({
            search: SearchState.Searching,
            queueName: "ranked",
            searchSince: ticket?.joinedAtSeconds,
        });
        const entity = findLobby(lobby.world);
        expect(entity && readTrait(entity, LobbySearchTrait)?.ticketId).toBe(
            ranked,
        );
    },
    timeout,
);

it(
    "returns a held player on their first timed request after rejoining",
    async () => {
        let boReturns = 0;
        const queue = createTestQueue({
            onReturnPlayers: ({ playerId }) => {
                if (playerId === "Bo") boReturns++;
                return undefined;
            },
        });
        const lobby = await openLobby(queue, "Ada", 1);
        const timer = resultsDeadline(() => false);
        const match = await openMatch(queue, [timer.plugin]);
        const ada = await lobby.joinPage({ name: "Ada", link, seed: 1 });
        await lobby.play(0.5);
        await lobby.joinPage({ name: "Bo", link, seed: 2 });
        await lobby.play(0.5);
        const ticketId = await searchFrom(lobby, ada);
        queue.assignMatch({ room: match, ticketIds: [ticketId] });
        await lobby.playUntil(() => match.pages.length === 2);
        await match.playUntil(
            () => readRoom(match)?.phase === MatchRoomPhase.Playing,
        );

        //  A short end, so Bo's seat is still held when the room goes home.
        await match.runAuthoritativeSystem((step) => {
            const record = findTuningEntity(step.world);
            if (!record) throw new Error("No tuning.");
            setTrait(step, record, TuningTrait, {
                celebrationSeconds: 1,
                resultSeconds: 3,
            });
        });
        const bo = match.pages.find((page) => page.name === "Bo");
        if (!bo) throw new Error("Bo is not in the match.");
        await bo.drop();
        await setMatchPoint(match);
        await match.playUntil(
            () =>
                readRoom(match)?.phase === MatchRoomPhase.Home &&
                lobby.pages.length === 3,
            toTheEnd,
        );
        const holder = match.world.queryFirst(MatchResultTrait);
        expect(
            holder && readTrait(holder, MatchResultTrait)?.leftEarlyNames,
        ).toEqual([]);
        expect(readLastNames(lobby, 1)).toEqual(["Ada"]);

        await bo.rejoin();
        await match.play(2.5);
        expect(boReturns).toBe(0);
        expect(readMatchResultsState(bo.player).backToLobby.state).toBe(
            MatchReturnState.Idle,
        );
        expect(isCourtResultOpen(match.world, bo.player)).toBe(true);
        await match.playUntil(() => lobby.pages.length === 4, {
            maxSeconds: 2,
        });
        expect(timer.refusals).toEqual([]);
        expect(boReturns).toBe(1);
        expect(readLastNames(lobby, 1)).toEqual(["Bo"]);
    },
    timeout,
);

it(
    "keeps the result open for a refused timed return until the player presses Back to lobby",
    async () => {
        let isRefusing = true;
        const queue = createTestQueue({
            onReturnPlayers: ({ playerId }) =>
                playerId === "Bo" && isRefusing
                    ? ReturnRefusal.StartRefused
                    : undefined,
        });
        const lobby = await openLobby(queue, "Ada", 1);
        const match = await openMatch(queue);
        const ada = await lobby.joinPage({ name: "Ada", link, seed: 1 });
        await lobby.play(0.5);
        await lobby.joinPage({ name: "Bo", link, seed: 2 });
        await lobby.play(0.5);
        const ticketId = await searchFrom(lobby, ada);
        queue.assignMatch({ room: match, ticketIds: [ticketId] });
        await lobby.playUntil(() => match.pages.length === 2);
        await match.playUntil(
            () => readRoom(match)?.phase === MatchRoomPhase.Playing,
        );
        await setMatchPoint(match);
        await match.playUntil(
            () =>
                readRoom(match)?.phase === MatchRoomPhase.Home &&
                lobby.pages.length === 3,
            toTheEnd,
        );
        expect(readLastNames(lobby, 1)).toEqual(["Ada"]);

        const bo = match.pages.find((page) => page.name === "Bo");
        if (!bo) throw new Error("Bo is not in the match.");
        await match.play(0.5);
        expect(readMatchResultsState(bo.player).backToLobby.state).toBe(
            MatchReturnState.Refused,
        );
        expect(isCourtResultOpen(match.world, bo.player)).toBe(true);
        isRefusing = false;
        await pressResultHome(match, bo);
        await match.playUntil(() => lobby.pages.length === 4);
        expect(readLastNames(lobby, 1)).toEqual(["Bo"]);
    },
    timeout,
);

it.each([
    [ReturnRefusal.AlreadyMoving, MatchReturnState.Refused],
    [ReturnRefusal.Unavailable, MatchReturnState.Unconfirmed],
] as const)(
    "does not repeat a timed return answered %s until Back to lobby",
    async (refusal, state) => {
        let boReturns = 0;
        const queue = createTestQueue({
            onReturnPlayers: ({ playerId }) =>
                playerId === "Bo" && ++boReturns === 1 ? refusal : undefined,
        });
        const lobby = await openLobby(queue, "Ada", 1);
        const match = await openMatch(queue);
        const ada = await lobby.joinPage({ name: "Ada", link, seed: 1 });
        await lobby.play(0.5);
        await lobby.joinPage({ name: "Bo", link, seed: 2 });
        await lobby.play(0.5);
        const ticketId = await searchFrom(lobby, ada);
        queue.assignMatch({ room: match, ticketIds: [ticketId] });
        await lobby.playUntil(() => match.pages.length === 2);
        await match.playUntil(
            () => readRoom(match)?.phase === MatchRoomPhase.Playing,
        );
        await setMatchPoint(match);
        await match.playUntil(
            () =>
                readRoom(match)?.phase === MatchRoomPhase.Home &&
                lobby.pages.length === 3,
            toTheEnd,
        );
        const bo = match.pages.find((page) => page.name === "Bo");
        if (!bo) throw new Error("Bo is not in the match.");
        await match.play(0.5);
        expect(readMatchResultsState(bo.player).backToLobby.state).toBe(state);
        await match.play(31);
        expect(boReturns).toBe(1);
        expect(lobby.pages).toHaveLength(3);
        await pressResultHome(match, bo);
        await match.playUntil(() => lobby.pages.length === 4, {
            maxSeconds: 10,
        });
        expect(boReturns).toBe(2);
        expect(readLastNames(lobby, 1)).toEqual(["Bo"]);
    },
    timeout,
);

it(
    "keeps a group searching past the deadline and a refused player at the results until their respective Cancel and Back to lobby",
    async () => {
        let cyReturns = 0;
        const queue = createTestQueue({
            onReturnPlayers: ({ playerId }) => {
                if (playerId === "Cy" && ++cyReturns === 1)
                    return ReturnRefusal.NotInRoom;
                return undefined;
            },
        });
        const first = await openLobby(queue, "Ada", 1);
        const second = await openLobby(queue, "Cy", 2);
        const match = await openMatch(queue);
        const ada = await first.joinPage({ name: "Ada", link, seed: 1 });
        await first.play(0.5);
        await first.joinPage({ name: "Bo", link, seed: 2 });
        await first.play(0.5);
        const cy = await second.joinPage({ name: "Cy", link, seed: 3 });
        await second.play(0.5);
        const pair = await searchFrom(first, ada);
        const other = await searchFrom(second, cy);
        queue.assignMatch({ room: match, ticketIds: [pair, other] });
        await first.playUntil(() => match.pages.length === 2);
        await second.playUntil(() => match.pages.length === 3);
        await match.playUntil(
            () => readRoom(match)?.phase === MatchRoomPhase.Playing,
        );

        // This case exercises results, not the rally that produces them.
        await match.runAuthoritativeSystem((step) => {
            const record = findTuningEntity(step.world);
            const entity = findMatchEntity(step.world);
            if (!record || !entity) throw new Error("No match or tuning.");
            setTrait(step, record, TuningTrait, {
                celebrationSeconds: 1,
                resultSeconds: 3,
            });
            setTrait(step, entity, MatchTrait, {
                phase: MatchPhase.Over,
                winner: Side.Orange,
                orange: 9,
                blue: 8,
                phaseAtSeconds: readGameSeconds(step),
            });
        });
        await match.play(0.5);

        const bo = match.pages.find((page) => page.name === "Bo");
        const cyHere = match.pages.find((page) => page.name === "Cy");
        if (!bo || !cyHere) throw new Error("Bo or Cy is not in the match.");
        expect(isCourtResultOpen(match.world, cyHere.player)).toBe(true);
        await withResultActions(
            bo,
            ({ playAgain }) => {
                expect(playAgain?.isEnabled).toBe(true);
                playAgain?.start();
            },
            () => match.play(0.75),
        );
        const tickets = await match.runAuthoritativeSystem(readTickets);
        expect(tickets.map((ticket) => [...ticket.playerIds].sort())).toEqual([
            ["Ada", "Bo"],
        ]);
        await match.playUntil(
            () =>
                readRoom(match)?.phase === MatchRoomPhase.Home &&
                readMatchResultsState(cyHere.player).backToLobby.state ===
                    MatchReturnState.Refused,
            { maxSeconds: 10 },
        );
        expect(first.pages).toHaveLength(2);
        expect(cyReturns).toBe(1);
        expect(isCourtResultOpen(match.world, cyHere.player)).toBe(true);
        expect(isCourtResultOpen(match.world, bo.player)).toBe(true);
        expect(findMatchEntity(match.world)?.get(MatchTrait)?.phase).toBe(
            MatchPhase.Over,
        );
        await withResultActions(
            bo,
            ({ playAgain }) => {
                expect(playAgain?.state).toBe(MatchSearchState.Searching);
                expect(playAgain?.isEnabled).toBe(true);
                playAgain?.cancel();
            },
            () => match.play(0.75),
        );
        await match.playUntil(() => first.pages.length === 4, {
            maxSeconds: 10,
        });
        expect(readLastNames(first, 2)).toEqual(["Ada", "Bo"]);
        expect(findMatchEntity(match.world)?.get(MatchTrait)?.phase).toBe(
            MatchPhase.Over,
        );
        expect(isCourtResultOpen(match.world, cyHere.player)).toBe(true);
        await match.play(17);
        expect(cyReturns).toBe(1);
        await pressResultHome(match, cyHere);
        await match.playUntil(() => second.pages.length === 2, {
            maxSeconds: 10,
        });
        expect(cyReturns).toBe(2);
        await match.playUntil(
            () =>
                findMatchEntity(match.world)?.get(MatchTrait)?.phase ===
                MatchPhase.Off,
        );
    },
    timeout,
);

/** Moves the deadline to the step on which a real results action reaches
 *  the room. Records the return answers and state after the game's timer. */
function resultsDeadline(shouldExpire: (step: AuthoritativeStep) => boolean) {
    let expired = false;
    const requests: number[] = [];
    let firstReturnAt: number | undefined;
    const refusals: PlayersReturnedRecord["refused"] = [];
    const cancelledReturns: MatchReturnState[] = [];
    const plugin = definePlugin(() => ({
        name: "test-results-deadline",
        systems: [
            defineSystem({
                name: "expire",
                phase: Phase.Rules,
                after: [matches.systems.advance],
                before: [lobbies.systems.matchRoom],
                run: (step: AuthoritativeStep) => {
                    if (expired || !shouldExpire(step)) return;
                    const entity = findMatchEntity(step.world);
                    if (!entity) throw new Error("No match.");
                    setTrait(step, entity, MatchTrait, {
                        phaseAtSeconds: readGameSeconds(step) - 60,
                    });
                    expired = true;
                },
            }),
            defineSystem({
                name: "observe",
                phase: Phase.Rules,
                after: [lobbies.systems.matchRoom],
                run: (step: AuthoritativeStep) => {
                    for (const { record } of readEvents(
                        step,
                        PlayersReturnedEvent,
                    )) {
                        refusals.push(...record.refused);
                        if (record.playerIds.includes(requirePlayerId("Ada")))
                            requests.push(record.request);
                    }
                    for (const player of readPlayers(step.world)) {
                        const state = readMatchResultsState(player);
                        if (
                            firstReturnAt === undefined &&
                            state.backToLobby.isPending &&
                            readPlayerId(player) === requirePlayerId("Ada")
                        )
                            firstReturnAt = readGameSeconds(step);
                        if (
                            state.playAgain.state === MatchSearchState.Cancelled
                        )
                            cancelledReturns.push(state.backToLobby.state);
                    }
                },
            }),
        ],
    }))();
    return {
        plugin,
        requests,
        readFirstReturnAt: () => firstReturnAt,
        refusals,
        cancelledReturns,
        readExpired: () => expired,
    };
}

/** One Casual arrival in a queue match. */
async function openSoloMatch(queue: TestQueue, plugin: Plugin) {
    const lobby = await openLobby(queue, "Ada", 1);
    const match = await openMatch(queue, [plugin]);
    const ada = await lobby.joinPage({ name: "Ada", link, seed: 1 });
    await lobby.play(0.5);
    const ticket = await searchFrom(lobby, ada);
    queue.assignMatch({ room: match, ticketIds: [ticket] });
    await lobby.playUntil(() => match.pages.length === 1);
    await match.playUntil(
        () => readRoom(match)?.phase === MatchRoomPhase.Playing,
    );
    return { lobby, match, page: match.pages[0] };
}

/** Places the match at the results without simulating the deciding rally. */
async function showResults(
    match: TestRoom,
    { resultSeconds = 30, celebrationSeconds = 1 } = {},
) {
    await match.runAuthoritativeSystem((step) => {
        const tuning = findTuningEntity(step.world);
        const entity = findMatchEntity(step.world);
        if (!tuning || !entity) throw new Error("No match or tuning.");
        setTrait(step, tuning, TuningTrait, {
            celebrationSeconds,
            resultSeconds,
        });
        setTrait(step, entity, MatchTrait, {
            phase: MatchPhase.Over,
            winner: Side.Orange,
            orange: 9,
            blue: 8,
            phaseAtSeconds: readGameSeconds(step),
        });
    });
    await match.play(0.5);
}

/** One Casual arrival at the results, with the deadline placed by the test. */
async function openSoloResults(
    queue: TestQueue,
    plugin: Plugin,
    times?: Parameters<typeof showResults>[1],
) {
    const { lobby, match, page } = await openSoloMatch(queue, plugin);
    await showResults(match, times);
    expect(isCourtResultOpen(match.world, page.player)).toBe(true);
    return { lobby, match, page };
}

it.each(["join", "cancel"] as const)(
    "returns the idle player while the other player's %s is pending at the results deadline",
    async (pending) => {
        const returns: string[] = [];
        const queue = createTestQueue({
            onReturnPlayers: ({ playerId }) => {
                returns.push(playerId);
                return undefined;
            },
        });
        const timer = resultsDeadline((step) =>
            readPlayers(step.world).some((player) => {
                const { playAgain } = readMatchResultsState(player);
                return (
                    playAgain.isPending &&
                    playAgain.isCancelling === (pending === "cancel")
                );
            }),
        );
        const first = await openLobby(queue, "Ada", 1);
        const second = await openLobby(queue, "Bo", 2);
        const match = await openMatch(queue, [timer.plugin]);
        const ada = await first.joinPage({ name: "Ada", link });
        const bo = await second.joinPage({ name: "Bo", link });
        const adaTicket = await searchFrom(first, ada);
        const boTicket = await searchFrom(second, bo);
        queue.assignMatch({ room: match, ticketIds: [adaTicket, boTicket] });
        await first.playUntil(() => match.pages.length === 1);
        await second.playUntil(() => match.pages.length === 2);
        await match.playUntil(
            () => readRoom(match)?.phase === MatchRoomPhase.Playing,
        );
        await showResults(match);
        const adaHere = match.pages.find((each) => each.name === "Ada");
        if (!adaHere) throw new Error("Ada did not reach the match.");

        await withResultActions(
            adaHere,
            ({ playAgain }) => {
                expect(playAgain?.isEnabled).toBe(true);
                playAgain?.start();
            },
            () => match.play(0.75),
        );
        if (pending === "cancel") {
            expect(timer.readExpired()).toBe(false);
            await withResultActions(
                adaHere,
                ({ playAgain }) => {
                    expect(playAgain?.state).toBe(MatchSearchState.Searching);
                    playAgain?.cancel();
                },
                () => match.play(0.75),
            );
        }
        expect(timer.readExpired()).toBe(true);
        await match.playUntil(() => second.pages.length === 2);
        expect(returns[0]).toBe("Bo");

        if (pending === "join") {
            expect(first.pages).toHaveLength(1);
            expect(returns).toEqual(["Bo"]);
            await withResultActions(
                adaHere,
                ({ playAgain }) => {
                    expect(playAgain?.state).toBe(MatchSearchState.Searching);
                    expect(playAgain?.isEnabled).toBe(true);
                },
                () => match.play(0),
            );
            //  Past the deadline the searching player keeps the results,
            //  the top status and its Cancel, with no countdown.
            expect(readPageFooter(adaHere)).toEqual({
                isShown: true,
                searchLine: expect.stringMatching(
                    /^Searching · Quick Play \d:\d\d$/,
                ),
                canCancel: true,
                countdown: null,
                buttons: [
                    ["Play again", false],
                    ["Back to lobby", true],
                ],
            });
        } else {
            await match.playUntil(() => first.pages.length === 2);
            expect(returns).toEqual(["Bo", "Ada"]);
            expect(timer.cancelledReturns[0]).toBe(MatchReturnState.Returning);
        }
    },
    timeout,
);

it(
    "keeps a search whose join is pending on the results deadline",
    async () => {
        const returns: string[] = [];
        const queue = createTestQueue({
            onReturnPlayers: ({ playerId }) => {
                returns.push(playerId);
                return undefined;
            },
        });
        const timer = resultsDeadline((step) =>
            readPlayers(step.world).some((player) => {
                const { playAgain } = readMatchResultsState(player);
                return playAgain.isPending && !playAgain.isCancelling;
            }),
        );
        const { lobby, match, page } = await openSoloResults(
            queue,
            timer.plugin,
        );
        await withResultActions(
            page,
            ({ playAgain }) => {
                expect(playAgain?.isEnabled).toBe(true);
                playAgain?.start();
            },
            () => match.play(0.75),
        );
        expect(timer.readExpired()).toBe(true);
        expect(readRoom(match)?.phase).toBe(MatchRoomPhase.Home);
        expect(returns).toEqual([]);
        expect(lobby.pages).toHaveLength(1);
        expect(isCourtResultOpen(match.world, page.player)).toBe(true);
        expect(readMatchResultsState(page.player).playAgain.state).toBe(
            MatchSearchState.Searching,
        );
    },
    timeout,
);

it(
    "starts the platform return on the step a search is cancelled after the deadline",
    async () => {
        const queue = createTestQueue();
        const timer = resultsDeadline((step) =>
            readPlayers(step.world).some((player) => {
                const { playAgain } = readMatchResultsState(player);
                return (
                    playAgain.state === MatchSearchState.Searching &&
                    !playAgain.isPending
                );
            }),
        );
        const { lobby, match, page } = await openSoloResults(
            queue,
            timer.plugin,
        );
        await withResultActions(
            page,
            ({ playAgain }) => {
                expect(playAgain?.isEnabled).toBe(true);
                playAgain?.start();
            },
            () => match.play(0.75),
        );
        expect(timer.readExpired()).toBe(true);
        expect(readRoom(match)?.phase).toBe(MatchRoomPhase.Home);
        expect(lobby.pages).toHaveLength(1);
        await pressPageCancel(page, () => match.play(0.75));
        await match.playUntil(() => lobby.pages.length === 2, {
            maxSeconds: 10,
        });
        expect(timer.cancelledReturns[0]).toBe(MatchReturnState.Returning);
        expect(readLastNames(lobby, 1)).toEqual(["Ada"]);
    },
    timeout,
);

it(
    "does not send a second return when Back to lobby is pending on the deadline",
    async () => {
        const queue = createTestQueue({
            onReturnPlayers: () => ReturnRefusal.StartRefused,
        });
        const timer = resultsDeadline((step) =>
            readPlayers(step.world).some(
                (player) => readMatchResultsState(player).backToLobby.isPending,
            ),
        );
        const { match, page } = await openSoloResults(queue, timer.plugin);
        await pressResultHome(match, page);
        expect(timer.readExpired()).toBe(true);
        expect(readRoom(match)?.phase).toBe(MatchRoomPhase.Home);
        await match.play(1);
        expect(timer.requests).toHaveLength(1);
        expect(readMatchResultsState(page.player).backToLobby.state).toBe(
            MatchReturnState.Refused,
        );
        expect(isCourtResultOpen(match.world, page.player)).toBe(true);
    },
    timeout,
);

it.each([false, true])(
    "closes refused results when the last player leaves or their hold expires (held: %s)",
    async (isHeld) => {
        const queue = createTestQueue({
            onReturnPlayers: () => ReturnRefusal.StartRefused,
        });
        let expire = false;
        const timer = resultsDeadline(() => expire);
        const { match, page } = await openSoloResults(queue, timer.plugin);
        expire = true;
        await match.playUntil(
            () =>
                readMatchResultsState(page.player).backToLobby.state ===
                MatchReturnState.Refused,
            { maxSeconds: 2 },
        );
        expect(isCourtResultOpen(match.world, page.player)).toBe(true);
        if (isHeld) await page.drop();
        else await page.leave();
        const leftAt = readGameSeconds(match.world);
        if (isHeld) {
            expect(page.player.isAlive()).toBe(true);
            expect(findMatchEntity(match.world)?.get(MatchTrait)?.phase).toBe(
                MatchPhase.Over,
            );
        }
        await match.playUntil(
            () =>
                findMatchEntity(match.world)?.get(MatchTrait)?.phase ===
                MatchPhase.Off,
            { maxSeconds: isHeld ? 31 : 1 },
        );
        expect(page.player.isAlive()).toBe(false);
        if (isHeld)
            expect(
                readGameSeconds(match.world) - leftAt,
            ).toBeGreaterThanOrEqual(29);
        expect(timer.requests).toHaveLength(1);
    },
    timeout,
);

it(
    "gives a player rejoining after the results deadline the full results time before one return",
    async () => {
        const queue = createTestQueue();
        let expire = false;
        const timer = resultsDeadline(() => expire);
        const { lobby, match, page } = await openSoloResults(
            queue,
            timer.plugin,
        );
        await page.drop();
        expire = true;
        await match.playUntil(
            () => readRoom(match)?.phase === MatchRoomPhase.Home,
        );
        await page.rejoin();
        const returnedAt = readGameSeconds(match.world);
        await match.play(0.75);
        expect(readPageResultsSeconds(page)).toBeGreaterThan(28);
        expect(readPageResultsSeconds(page)).toBeLessThanOrEqual(30);
        expect(readMatchResultsState(page.player).backToLobby.state).toBe(
            MatchReturnState.Idle,
        );
        expect(isCourtResultOpen(match.world, page.player)).toBe(true);
        await match.play(28);
        expect(timer.requests).toEqual([]);
        expect(lobby.pages).toHaveLength(1);
        await match.playUntil(() => lobby.pages.length === 2, {
            maxSeconds: 3,
        });
        expect(
            readGameSeconds(match.world) - returnedAt,
        ).toBeGreaterThanOrEqual(29);
        expect(readGameSeconds(match.world) - returnedAt).toBeLessThanOrEqual(
            31,
        );
        expect(timer.requests).toHaveLength(1);
    },
    timeout,
);

it(
    "keeps the match deadline when a player rejoins early enough to see the full results time",
    async () => {
        const queue = createTestQueue();
        const timer = resultsDeadline(() => false);
        const { lobby, match, page } = await openSoloResults(
            queue,
            timer.plugin,
            {
                resultSeconds: 3,
                celebrationSeconds: 2,
            },
        );
        const deadline =
            (findMatchEntity(match.world)?.get(MatchTrait)?.phaseAtSeconds ??
                0) + 5;
        await page.drop();
        await page.rejoin();
        expect(readGameSeconds(match.world) + 3).toBeLessThan(deadline);
        await match.play(deadline - readGameSeconds(match.world) - 0.2);
        expect(timer.requests).toEqual([]);
        await match.playUntil(() => timer.requests.length === 1, {
            maxSeconds: 1,
        });
        expect(readGameSeconds(match.world)).toBeGreaterThanOrEqual(deadline);
        expect(readGameSeconds(match.world)).toBeLessThan(deadline + 0.5);
        await match.playUntil(() => lobby.pages.length === 2, {
            maxSeconds: 2,
        });
    },
    timeout,
);

it.each(["pending return", "live search"] as const)(
    "keeps completed queue results open when the creator tries to end a %s",
    async (action) => {
        let ended: boolean | undefined;
        const timer = resultsDeadline((step) => {
            const [player] = readPlayers(step.world);
            if (!player || ended !== undefined) return false;
            const state = readMatchResultsState(player);
            if (
                action === "pending return"
                    ? state.backToLobby.isPending
                    : state.playAgain.state === MatchSearchState.Searching &&
                      !state.playAgain.isPending
            )
                ended = endMatch(step);
            return false;
        });
        const queue = createTestQueue({
            onReturnPlayers: () => ReturnRefusal.StartRefused,
        });
        const { lobby, match, page } = await openSoloResults(
            queue,
            timer.plugin,
        );
        if (action === "pending return") await pressResultHome(match, page);
        else
            await withResultActions(
                page,
                ({ playAgain }) => {
                    expect(playAgain?.isEnabled).toBe(true);
                    playAgain?.start();
                },
                () => match.play(0.75),
            );
        expect(ended).toBe(false);
        expect(isCourtResultOpen(match.world, page.player)).toBe(true);
        expect(lobby.pages).toHaveLength(1);
        expect(timer.requests).toHaveLength(
            action === "pending return" ? 1 : 0,
        );
    },
    timeout,
);

it(
    "keeps the winning point when the creator tries to end a completed queue contest",
    async () => {
        const timer = resultsDeadline(() => false);
        const { match } = await openSoloMatch(createTestQueue(), timer.plugin);
        const ended = await match.runAuthoritativeSystem((step) => {
            const entity = findMatchEntity(step.world);
            if (!entity) throw new Error("No match.");
            setTrait(step, entity, MatchTrait, {
                phase: MatchPhase.Point,
                phaseAtSeconds: readGameSeconds(step),
                winner: Side.Orange,
                orange: 9,
                blue: 8,
            });
            return endMatch(step);
        });
        expect(ended).toBe(false);
        expect(findMatchEntity(match.world)?.get(MatchTrait)?.winner).toBe(
            Side.Orange,
        );
        expect(timer.requests).toEqual([]);
    },
    timeout,
);

it(
    "sends arrivals home when the creator ends a queue contest before a result",
    async () => {
        const timer = resultsDeadline(() => false);
        const { lobby, match } = await openSoloMatch(
            createTestQueue(),
            timer.plugin,
        );
        expect(await match.runAuthoritativeSystem(endMatch)).toBe(true);
        await match.playUntil(() => lobby.pages.length === 2, {
            maxSeconds: 2,
        });
        expect(readLastNames(lobby, 1)).toEqual(["Ada"]);
        expect(timer.requests).toHaveLength(1);
    },
    timeout,
);

it(
    "waits for Try again after a direct return is refused because the player is not in the room",
    async () => {
        let returns = 0;
        const queue = createTestQueue({
            onReturnPlayers: () =>
                ++returns === 1 ? ReturnRefusal.NotInRoom : undefined,
        });
        const timer = resultsDeadline(() => false);
        const { lobby, match, page } = await openSoloMatch(queue, timer.plugin);
        expect(await match.runAuthoritativeSystem(endMatch)).toBe(true);
        await match.play(1);
        expect(timer.refusals).toEqual([
            {
                playerId: requirePlayerId("Ada"),
                reason: ReturnRefusal.NotInRoom,
            },
        ]);
        expect(page.player.get(ArrivalTrait)?.homeRefusal).toBe(
            ReturnRefusal.NotInRoom,
        );
        await match.play(17);
        expect(returns).toBe(1);
        expect(lobby.pages).toHaveLength(1);

        const retry = await match.playUntil(
            sendCommand(page.world, lobbies.commands.goHome, {}),
        );
        expect(retry.status).not.toBe(CommandStatus.Refused);
        await match.playUntil(() => lobby.pages.length === 2, {
            maxSeconds: 2,
        });
        expect(returns).toBe(2);
        expect(readLastNames(lobby, 1)).toEqual(["Ada"]);
    },
    timeout,
);

it(
    "keeps the countdown on the room's clock for a personal deadline after the match deadline",
    async () => {
        const queue = createTestQueue({
            onReturnPlayers: () => ReturnRefusal.StartRefused,
        });
        const timer = resultsDeadline(() => false);
        const { match, page } = await openSoloResults(queue, timer.plugin, {
            resultSeconds: 3,
        });
        await match.play(2);
        await page.drop();
        await page.rejoin();
        const record = findMatchEntity(match.world)?.get(MatchTrait);
        const arrival = page.player.get(ArrivalTrait);
        if (!record || !arrival) throw new Error("No match or arrival.");
        expect(readGameSeconds(match.world)).toBeLessThan(
            record.phaseAtSeconds + 4,
        );
        const deadline = arrival.resultsReturnAtSeconds;
        expect(deadline).toBeGreaterThan(record.phaseAtSeconds + 4);
        await match.playUntil(
            () => {
                const local = findMatchEntity(page.world);
                return (
                    local !== undefined &&
                    readGameSeconds(page.world) >= deadline + 0.1 &&
                    readSecondsUntil(local, MatchTrait, deadline) > 0
                );
            },
            { maxSeconds: 4 },
        );
        expect(Math.ceil(readPageResultsSeconds(page))).toBe(1);
        await match.playUntil(
            () => {
                const local = findMatchEntity(page.world);
                return (
                    local !== undefined &&
                    readSecondsUntil(local, MatchTrait, deadline) === 0
                );
            },
            { maxSeconds: 1 },
        );
        expect(readPageResultsSeconds(page)).toBe(0);
        await match.playUntil(
            () => {
                const player = readLocalPlayer(page.world);
                return (
                    player !== undefined &&
                    readMatchResultsState(player).backToLobby.state ===
                        MatchReturnState.Refused
                );
            },
            { maxSeconds: 2 },
        );
        expect(timer.requests).toHaveLength(1);
    },
    timeout,
);

it.each(["match", "personal"] as const)(
    "starts the return on the exact %s deadline step despite timestamp rounding",
    async (kind) => {
        const timer = resultsDeadline(() => false);
        const { match, page } = await openSoloResults(
            createTestQueue({
                onReturnPlayers: () => ReturnRefusal.StartRefused,
            }),
            timer.plugin,
            { resultSeconds: 3 },
        );
        const deadline = await match.runAuthoritativeSystem((step) => {
            const entity = findMatchEntity(step.world);
            if (!entity) throw new Error("No match.");
            const exactTick = readGameSecondsAfter(step, 0.5);
            //  Adding a duration to a game timestamp can leave its deadline
            //  a few representable values above the tick it falls on.
            const rounded = exactTick * (1 + Number.EPSILON);
            expect(rounded).toBeGreaterThan(exactTick);
            const phaseAtSeconds =
                kind === "match" ? rounded - 4 : exactTick - 5;
            setTrait(step, entity, MatchTrait, { phaseAtSeconds });
            if (kind === "personal")
                setTrait(step, page.player, ArrivalTrait, {
                    resultsReturnAtSeconds: rounded,
                });
            return exactTick;
        });
        await match.playUntil(() => timer.requests.length === 1, {
            maxSeconds: 2,
        });
        expect(timer.readFirstReturnAt()).toBe(deadline);
    },
    timeout,
);
