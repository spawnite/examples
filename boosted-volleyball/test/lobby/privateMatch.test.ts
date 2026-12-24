// @vitest-environment node
import {
    CommandStatus,
    isInputIgnored,
    readControlled,
    readGameSeconds,
    readPlayerId,
    readPrivateRoom,
    readRoomId,
    readTickets,
    requirePlayerId,
    requireRoomId,
    sendCommand,
    setTrait,
    type MatchStanding,
} from "@spawnite/engine/core";
import { CustomMatch } from "@spawnite/engine/matches";
import {
    addPlayer,
    runAuthoritativeSystemForTest,
    setCreatorClaim,
    test as engineIt,
} from "@spawnite/engine/testing";
import { room as roomDescriptor } from "../../src/room";
import { readActivityStamp } from "../../src/practice/activity";
// eslint-disable-next-line @nx/enforce-module-boundaries -- the game's four-page proof uses the room's hosted queue fixture
import {
    createTestQueue,
    startTestRoom,
    StallDirection,
    type TestRoom,
    type TestQueue,
    type TestPage,
} from "@spawnite/room/testing";
import { createElement } from "react";
import { afterEach, expect, it } from "vitest";
import { arenas } from "../../src/arena/arena";
import { balls } from "../../src/ball/balls";
import { botDrivers, BotTrait, readBots } from "../../src/bots/botDrivers";
import { BotRole } from "../../src/bots/roles";
import { CarTrait } from "../../src/car/car";
import { game } from "../../src/game";
import { startFirstBotMatch } from "../../src/hud/lesson/LessonFinish";
import {
    findLobby,
    LobbyTrait,
    LobbyView,
    lobbies,
    SearchState,
} from "../../src/lobby/lobby";
import { isCourtResultOpen } from "../../src/lobby/matchRoom";
import {
    findMatchRoom,
    MatchRoomTrait,
    MatchRoomPhase,
    MatchMode,
    PrivateMatchTrait,
    PrivateBotSkill,
    PrivateMatchRefusal,
    newMatchRoom,
} from "../../src/lobby/matchRoomRecord";
import { RankTrait } from "../../src/lobby/rank";
import {
    isTutorialContest,
    noteTutorialRematch,
} from "../../src/lobby/tutorialContest";
import { readLobbyParty } from "../../src/lobby/party";
import {
    LessonAction,
    LessonId,
    PracticeActivity,
    readPracticeActivity,
} from "../../src/practice/activity";
import { DrillRefusal, drills } from "../../src/practice/drills";
import { readEndSeconds } from "../../src/rules/celebration";
import {
    findMatchEntity,
    MatchPhase,
    MatchTrait,
    readMatch,
} from "../../src/rules/match";
import { MatchResultTrait } from "../../src/rules/result";
import { rallies } from "../../src/rules/rallies";
import { startMatch, readSeatedCars } from "../../src/rules/rally";
import { Side, SideTrait } from "../../src/rules/sides";
import { TuningPreset, tuningDefaults } from "../../src/tuning/defaults";
import {
    findTuningEntity,
    readTuning,
    tuning,
    TuningTrait,
} from "../../src/tuning/tuning";
import { holdControls } from "../car/driving";
import { playShortMatchPoint, shortEnd } from "./matchPoint";

const rooms: TestRoom[] = [];
afterEach(async () => {
    for (const room of rooms.splice(0).reverse()) await room.close();
});

async function openLobby(queue: TestQueue, owner: string) {
    const room = await startTestRoom({
        game,
        scene: () => null,
        queue,
        kind: "lobby",
        seed: 1,
        roomId: requireRoomId(`private-${owner}`),
        privateRoom: { leaderPlayerId: requirePlayerId(owner) },
    });
    rooms.push(room);
    return room;
}

function readPrivate(room: TestRoom) {
    return findLobby(room.world)?.get(PrivateMatchTrait);
}

function matchRoom(room: TestRoom) {
    return findMatchRoom(room.world)?.get(MatchRoomTrait);
}

function readSeat(room: TestRoom, page: TestPage) {
    return readControlled(room.world, page.player, CarTrait)[0]?.get(SideTrait);
}

async function expectNoPublicSearch(room: TestRoom, leader: TestPage) {
    for (const action of [
        lobbies.commands.playCasual,
        lobbies.commands.playRanked,
    ])
        expect(
            await room.playUntil(sendCommand(leader.world, action, {})),
        ).toMatchObject({
            status: CommandStatus.Refused,
            reason: "busy",
        });
    expect(findLobby(room.world)?.get(LobbyTrait)?.search).toBe(
        SearchState.Idle,
    );
    expect(await room.runAuthoritativeSystem(readTickets)).toEqual([]);
}

async function winningPoint(room: TestRoom) {
    await playShortMatchPoint(room);
    await room.playUntil(
        () => readMatch(room.world)?.phase === MatchPhase.Over,
    );
}

async function queueTicket(
    room: TestRoom,
    page: TestPage,
    mode: MatchMode.Casual | MatchMode.Ranked,
) {
    expect(
        (
            await room.playUntil(
                sendCommand(
                    page.world,
                    mode === MatchMode.Ranked
                        ? lobbies.commands.playRanked
                        : lobbies.commands.playCasual,
                    {},
                ),
            )
        ).status,
    ).toBe(CommandStatus.Accepted);
    await room.playUntil(
        () =>
            findLobby(room.world)?.get(LobbyTrait)?.search ===
            SearchState.Searching,
    );
    const [ticket] = await room.runAuthoritativeSystem(readTickets);
    if (!ticket) throw new Error("No queue ticket.");
    return ticket.id;
}

async function finishContest(lobby: TestRoom, winner = Side.Orange) {
    // The other private tests play the winning point. Set the referee's
    // finished state here to isolate what changes across a rematch.
    await lobby.runAuthoritativeSystem((step) => {
        const match = findMatchEntity(step.world);
        if (!match) throw new Error("No match.");
        setTrait(step, match, MatchTrait, {
            phase: MatchPhase.Over,
            phaseAtSeconds: readGameSeconds(step),
            winner,
            orange: winner === Side.Orange ? 9 : 8,
            blue: winner === Side.Orange ? 8 : 9,
        });
    });
    await lobby.playUntil(() => matchRoom(lobby)?.hasResult === true);
}

/** Metres `page`'s car drives along the ground in the room in `seconds` of
 *  W and boost. A winner's own celebration moves it straight up alone. */
async function driveFor(room: TestRoom, page: TestPage, seconds: number) {
    const readPlace = () =>
        readControlled(room.world, page.player, CarTrait)[0]
            ?.get(CarTrait)
            ?.centre.clone();
    const from = readPlace();
    const stop = page.onStep(() =>
        holdControls(page, { throttle: 1, boost: true }),
    );
    await room.play(seconds);
    stop();
    holdControls(page, {});
    const to = readPlace();
    if (!from || !to) throw new Error("No car.");
    return Math.hypot(to.x - from.x, to.z - from.z);
}

it.each([
    { match: "first match", partner: 0.6 },
    { match: "rematch", partner: 0.25 },
    { match: "new setup", partner: 0.25 },
])(
    "seats a solo tutorial finisher's Rookie bots in a $match",
    async ({ match, partner }) => {
        const lobby = await openLobby(createTestQueue(), "Ada");
        const ada = await lobby.joinPage({ name: "Ada", seed: 1 });
        await lobby.play(0.5);
        expect(
            (
                await lobby.playUntil(
                    sendCommand(ada.world, drills.commands.startLesson, {
                        ...readActivityStamp(ada.world),
                        lessonId: LessonId.Smash,
                    }),
                )
            ).status,
        ).toBe(CommandStatus.Accepted);
        await lobby.play(0.2);
        expect(
            (
                await lobby.playUntil(
                    sendCommand(ada.world, drills.commands.lessonAction, {
                        ...readActivityStamp(ada.world),
                        action: LessonAction.Skip,
                        expectedEpoch: readPracticeActivity(ada.world).repEpoch,
                    }),
                )
            ).status,
        ).toBe(CommandStatus.Accepted);
        async function playFromCard() {
            expect(
                await lobby.playUntil(startFirstBotMatch(ada.world)),
            ).toBeNull();
            await lobby.playUntil(
                () => matchRoom(lobby)?.phase === MatchRoomPhase.Playing,
            );
        }
        async function openSetup() {
            expect(
                await lobby.playUntil(
                    sendCommand(
                        ada.world,
                        lobbies.commands.openPrivateMatchSetup,
                        {},
                    ),
                ),
            ).toMatchObject({ status: CommandStatus.Accepted });
        }
        /** Whether the results would offer the first match's two buttons. */
        const isFirstMatchShown = () =>
            isTutorialContest(
                ada.world,
                readPrivate(lobby)?.contestEpoch ?? -1,
            );
        if (match === "new setup") {
            await openSetup();
            // Abandon the setup from the card, then start from Home instead.
            expect(
                await lobby.playUntil(
                    sendCommand(ada.world, lobbies.commands.backToMenu, {}),
                ),
            ).toMatchObject({ status: CommandStatus.Accepted });
            await openSetup();
        } else {
            await playFromCard();
            expect(isFirstMatchShown()).toBe(true);
            if (match === "rematch") {
                //  The player wins: held through the board, whatever is
                //  pressed, then free again once the rematch serves.
                await finishContest(lobby, readSeat(lobby, ada)?.side);
                expect(isInputIgnored(ada.player)).toBe(true);
                expect(await driveFor(lobby, ada, 0.5)).toBeLessThan(0.1);
                expect(isFirstMatchShown()).toBe(true);
            }
        }
        if (match !== "first match") {
            const expectedEpoch = readPrivate(lobby)?.contestEpoch ?? -1;
            const command = sendCommand(
                ada.world,
                lobbies.commands.startPrivateMatch,
                { botSkill: PrivateBotSkill.Rookie, expectedEpoch },
            );
            expect((await lobby.playUntil(command)).status).toBe(
                CommandStatus.Accepted,
            );
            //  As the results' Rematch does on the room's yes.
            if (match === "rematch")
                noteTutorialRematch(ada.world, expectedEpoch);
            await lobby.playUntil(
                () => matchRoom(lobby)?.phase === MatchRoomPhase.Playing,
            );
            expect(isFirstMatchShown()).toBe(match === "rematch");
        }
        if (match === "rematch") {
            expect(isInputIgnored(ada.player)).toBe(false);
            //  Past the serve's count, which stands every car still.
            await lobby.playUntil(
                () => readMatch(lobby.world)?.phase === MatchPhase.Playing,
                { maxSeconds: 10 },
            );
            expect(await driveFor(lobby, ada, 0.5)).toBeGreaterThan(1);
        }
        expect(
            Object.fromEntries(
                readBots(lobby.world).map(({ role, bot }) => [
                    role,
                    bot.get(BotTrait)?.skill,
                ]),
            ),
        ).toEqual({
            [BotRole.Partner]: partner,
            [BotRole.Front]: 0.25,
            [BotRole.Back]: 0.25,
        });
    },
    120_000,
);

it("plays an in-place private contest, retains the board and individual departures, then reports exactly one Ranked result", async () => {
    const reports: Array<readonly MatchStanding[]> = [];
    const queue = createTestQueue({
        onReportMatchResult: ({ standings, presentPlayerIds }) => {
            reports.push(structuredClone(standings));
            return {
                ratings: presentPlayerIds.map((playerId) => ({
                    playerId,
                    value: 25,
                })),
            };
        },
    });
    const lobby = await openLobby(queue, "Ada");
    const ada = await lobby.joinPage({ name: "Ada", seed: 1 });
    await lobby.play(0.5);
    setCreatorClaim(lobby.world, ada.player, true);
    const roomId = readRoomId(lobby.world);
    const ownerId = readPrivateRoom(lobby.world)?.leaderPlayerId;
    const rankBefore = { ...ada.player.get(RankTrait) };
    const expectSamePrivateRoom = () => {
        expect(readRoomId(lobby.world)).toBe(roomId);
        expect(readPrivateRoom(lobby.world)?.leaderPlayerId).toBe(ownerId);
        expect(ada.player.get(RankTrait)).toEqual(rankBefore);
    };
    // Stand a creator's non-stock trial without relying on the hosted
    // fixture's periodic creator-claim refresh. The separate authority
    // test exercises the actual creator command refusals.
    await lobby.runAuthoritativeSystem((step) => {
        const record = findTuningEntity(step.world);
        if (!record) throw new Error("No tuning.");
        setTrait(step, record, TuningTrait, { boostUnlimited: 1 });
    });
    expect(readTuning(lobby.world).boostUnlimited).toBe(1);
    expect(
        (
            await lobby.playUntil(
                sendCommand(
                    ada.world,
                    lobbies.commands.openPrivateMatchSetup,
                    {},
                ),
            )
        ).status,
    ).toBe(CommandStatus.Accepted);
    expect(findLobby(lobby.world)?.get(LobbyTrait)?.view).toBe(
        LobbyView.PrivateSetup,
    );
    await expectNoPublicSearch(lobby, ada);
    expect(readPrivate(lobby)?.botSkill).toBe(PrivateBotSkill.Standard);
    expect(readPrivate(lobby)?.sideByPlayerId[readPlayerId(ada.player)]).toBe(
        Side.Orange,
    );
    expect(
        (
            await lobby.playUntil(
                sendCommand(ada.world, lobbies.commands.choosePrivateSide, {
                    side: Side.Blue,
                }),
            )
        ).status,
    ).toBe(CommandStatus.Accepted);
    const epoch = readPrivate(lobby)?.contestEpoch ?? -1;
    const start = { botSkill: PrivateBotSkill.Rookie, expectedEpoch: epoch };
    const beforeStart = readActivityStamp(ada.world);
    expect(
        (
            await lobby.playUntil(
                sendCommand(
                    ada.world,
                    lobbies.commands.startPrivateMatch,
                    start,
                ),
            )
        ).status,
    ).toBe(CommandStatus.Accepted);
    await lobby.playUntil(
        () => matchRoom(lobby)?.phase === MatchRoomPhase.Playing,
    );
    expect(matchRoom(lobby)?.mode).toBe(MatchMode.Private);
    await expectNoPublicSearch(lobby, ada);
    expect(readPrivateRoom(lobby.world)?.leaderPlayerId).toBe(
        readPlayerId(ada.player),
    );
    expect(readPracticeActivity(lobby.world).activity).toBe(
        PracticeActivity.PrivateMatch,
    );
    expectSamePrivateRoom();
    expect(readSeat(lobby, ada)?.side).toBe(Side.Blue);
    expect(readSeatedCars(lobby.world)).toHaveLength(4);
    expect(readBots(lobby.world)).toHaveLength(3);
    expect(
        readBots(lobby.world).every(
            ({ bot }) => bot.get(BotTrait)?.skill === 0.25,
        ),
    ).toBe(true);
    expect(readTuning(lobby.world).boostUnlimited).toBe(
        tuningDefaults.boostUnlimited,
    );
    expect(
        await lobby.playUntil(
            sendCommand(ada.world, lobbies.commands.startPrivateMatch, start),
        ),
    ).toMatchObject({ status: CommandStatus.Refused, reason: "stale-epoch" });
    setCreatorClaim(lobby.world, ada.player, true);
    const refused = [
        sendCommand(ada.world, tuning.commands.setTuning, {
            key: "boostUnlimited",
            value: 1,
        }),
        sendCommand(ada.world, tuning.commands.applyTuningPreset, {
            preset: TuningPreset.EasyFlight,
        }),
        sendCommand(ada.world, arenas.commands.rebuildArena, {}),
        sendCommand(ada.world, balls.commands.placeBall, {
            x: -5,
            y: 2,
            z: 0,
            vx: 0,
            vy: 0,
            vz: 0,
            atHold: true,
        }),
        sendCommand(ada.world, balls.commands.feedSlowBall, {}),
        sendCommand(ada.world, rallies.commands.startMatch, {}),
        sendCommand(ada.world, rallies.commands.endMatch, {}),
        sendCommand(ada.world, botDrivers.commands.clearBots, {}),
    ];
    //  The match's start moved the practice identity on, so a press stamped
    //  before it reads as stale, and a fresh one as the match's.
    const resets = [
        sendCommand(ada.world, drills.commands.resetDrill, beforeStart),
        sendCommand(
            ada.world,
            drills.commands.resetDrill,
            readActivityStamp(ada.world),
        ),
    ];
    await lobby.play(0.5);
    for (const result of await Promise.all(refused))
        expect(result.status).toBe(CommandStatus.Refused);
    expect(await Promise.all(resets)).toMatchObject([
        { status: CommandStatus.Refused, reason: DrillRefusal.StaleActivity },
        { status: CommandStatus.Refused, reason: DrillRefusal.InMatch },
    ]);
    const [car] = readControlled(lobby.world, ada.player, CarTrait);
    if (!car) throw new Error("Ada has no car.");
    //  The count holds every car until GO!: the contest's car drives from
    //  there.
    await lobby.playUntil(
        () => readMatch(lobby.world)?.phase === MatchPhase.Playing,
        { maxSeconds: 20 },
    );
    holdControls(ada, { throttle: 1, boost: true });
    await lobby.play(0.5);
    expect(car.get(CarTrait)?.boostLeftSeconds).toBeLessThan(
        tuningDefaults.boostSeconds,
    );
    holdControls(ada, {});
    const bo = await lobby.joinPage({ name: "Bo", seed: 2 });
    await lobby.playUntil(() => !!readSeat(lobby, bo), { maxSeconds: 60 });
    expect(readSeat(lobby, bo)?.side).toBe(Side.Orange);
    const boCar = readControlled(lobby.world, bo.player, CarTrait)[0];
    await bo.drop();
    await lobby.play(0.5);
    expect(readControlled(lobby.world, bo.player, CarTrait)[0]).toBe(boCar);
    expect(readBots(lobby.world)).toHaveLength(2);
    await bo.rejoin();
    expect(readControlled(lobby.world, bo.player, CarTrait)[0]).toBe(boCar);
    expect(
        await lobby.playUntil(
            sendCommand(bo.world, lobbies.commands.endPrivateMatch, {
                expectedEpoch: readPrivate(lobby)?.contestEpoch ?? -1,
            }),
        ),
    ).toMatchObject({ status: CommandStatus.Refused, reason: "not-leader" });
    expect(
        await lobby.playUntil(
            sendCommand(bo.world, lobbies.commands.choosePrivateSide, {
                side: Side.Blue,
            }),
        ),
    ).toMatchObject({ status: CommandStatus.Refused, reason: "not-setup" });
    const cy = await lobby.joinPage({ name: "Cy", seed: 3 });
    await lobby.playUntil(() => !!readSeat(lobby, cy), { maxSeconds: 60 });
    expect(
        (
            await lobby.playUntil(
                sendCommand(cy.world, lobbies.commands.leaveMatch, {}),
            )
        ).status,
    ).toBe(CommandStatus.Accepted);
    await lobby.playUntil(() => readBots(lobby.world).length === 2, {
        maxSeconds: 60,
    });
    expect(
        readBots(lobby.world).every(
            ({ bot }) => bot.get(BotTrait)?.skill === 0.25,
        ),
    ).toBe(true);
    await cy.leave();
    await lobby.play(0.5);
    await winningPoint(lobby);
    //  Past the end's own time: a private result closes on no timer.
    await lobby.play(readEndSeconds(shortEnd) + 1);
    expect(readMatch(lobby.world)?.phase).toBe(MatchPhase.Over);
    expect(matchRoom(lobby)?.hasResult).toBe(true);
    await expectNoPublicSearch(lobby, ada);
    expectSamePrivateRoom();
    expect(reports).toHaveLength(0);
    expect(await lobby.runAuthoritativeSystem(readTickets)).toEqual([]);
    expect(
        (
            await lobby.playUntil(
                sendCommand(bo.world, lobbies.commands.leaveResult, {}),
            )
        ).status,
    ).toBe(CommandStatus.Accepted);
    expect(readPrivate(lobby)?.leftPlayerIds).toContain(
        readPlayerId(bo.player),
    );
    expect(matchRoom(lobby)?.hasResult).toBe(true);
    const lastResult = {
        ...lobby.world.queryFirst(MatchResultTrait)?.get(MatchResultTrait),
    };
    const rematchEpoch = readPrivate(lobby)?.contestEpoch ?? -1;
    expect(
        (
            await lobby.playUntil(
                sendCommand(ada.world, lobbies.commands.startPrivateMatch, {
                    botSkill: PrivateBotSkill.Pro,
                    expectedEpoch: rematchEpoch,
                }),
            )
        ).status,
    ).toBe(CommandStatus.Accepted);
    await lobby.playUntil(
        () => matchRoom(lobby)?.phase === MatchRoomPhase.Playing,
    );
    expectSamePrivateRoom();
    expect(readSeat(lobby, bo)).toBeUndefined();
    expect(readBots(lobby.world)).toHaveLength(3);
    expect(
        readBots(lobby.world).every(
            ({ bot }) => bot.get(BotTrait)?.skill === 1,
        ),
    ).toBe(true);
    expect(
        (
            await lobby.playUntil(
                sendCommand(ada.world, lobbies.commands.endPrivateMatch, {
                    expectedEpoch: rematchEpoch,
                }),
            )
        ).status,
    ).toBe(CommandStatus.Refused);
    expect(
        (
            await lobby.playUntil(
                sendCommand(ada.world, lobbies.commands.endPrivateMatch, {
                    expectedEpoch: readPrivate(lobby)?.contestEpoch ?? -1,
                }),
            )
        ).status,
    ).toBe(CommandStatus.Accepted);
    await lobby.play(0.5);
    //  End is the board's Back to lobby: the whole party is back in the
    //  setup, Bo who sat out included, with the bots' skill kept.
    expect(findLobby(lobby.world)?.get(LobbyTrait)?.view).toBe(
        LobbyView.PrivateSetup,
    );
    expect(findMatchRoom(lobby.world)).toBeFalsy();
    expect(readPrivate(lobby)?.leftPlayerIds).toEqual([]);
    expect(readPrivate(lobby)?.botSkill).toBe(PrivateBotSkill.Pro);
    expect(readTuning(lobby.world).boostUnlimited).toBe(1);
    expect(
        lobby.world.queryFirst(MatchResultTrait)?.get(MatchResultTrait),
    ).toEqual(lastResult);
    expectSamePrivateRoom();
    expect(readLobbyParty(lobby.world).members).toEqual(
        expect.arrayContaining([ada.player, bo.player]),
    );
    expect(readControlled(lobby.world, bo.player, CarTrait)).toHaveLength(1);
    expect(reports).toHaveLength(0);
    expect(await lobby.runAuthoritativeSystem(readTickets)).toEqual([]);
    expect(
        (
            await lobby.playUntil(
                sendCommand(ada.world, lobbies.commands.backToMenu, {}),
            )
        ).status,
    ).toBe(CommandStatus.Accepted);

    // The next public match is Casual, and its real result still rates nobody.
    const casual = await startTestRoom({
        game,
        // Timed lobby return reads the same end rule the court mounts.
        scene: () =>
            createElement(CustomMatch, { isEndedFor: isCourtResultOpen }),
        queue,
        kind: "match",
        matchRoom: true,
        roomId: requireRoomId("private-proof-casual"),
        seed: 8,
    });
    rooms.push(casual);
    const casualTicket = await queueTicket(lobby, ada, MatchMode.Casual);
    const oldPageCount = lobby.pages.length;
    queue.assignMatch({ room: casual, ticketIds: [casualTicket] });
    await lobby.playUntil(() => casual.pages.length === 2);
    await casual.playUntil(
        () => matchRoom(casual)?.phase === MatchRoomPhase.Playing,
    );
    expect(matchRoom(casual)?.mode).toBe(MatchMode.Casual);
    await winningPoint(casual);
    expect(reports).toHaveLength(0);
    await casual.playUntil(() => lobby.pages.length === oldPageCount + 2, {
        maxSeconds: 60,
    });
    // A fixture keeps every page world, including pages that moved. Release the completed Casual room before opening Ranked.
    await casual.close();
    rooms.splice(rooms.indexOf(casual), 1);
    await lobby.play(0.5);
    const leader = readLobbyParty(lobby.world).leader;
    const leaderPage = lobby.pages
        .slice(-2)
        .find((page) => page.player === leader);
    if (!leaderPage) throw new Error("The returning party has no leader.");

    const other = await openLobby(queue, "Cy");
    const cyAgain = await other.joinPage({ name: "Cy", seed: 3 });
    await other.joinPage({ name: "Dee", seed: 4 });
    await other.play(0.5);
    const match = await startTestRoom({
        game,
        scene: () => null,
        queue,
        kind: "match",
        matchRoom: true,
        roomId: requireRoomId("private-proof-ranked"),
        seed: 9,
    });
    rooms.push(match);
    const firstTicket = await queueTicket(lobby, leaderPage, MatchMode.Ranked);
    const secondTicket = await queueTicket(other, cyAgain, MatchMode.Ranked);
    queue.assignMatch({
        room: match,
        ticketIds: [firstTicket, secondTicket],
        teams: [
            { declaredTeam: "orange", ticketIds: [firstTicket] },
            { declaredTeam: "blue", ticketIds: [secondTicket] },
        ],
    });
    await lobby.playUntil(() => match.pages.length === 2);
    await other.playUntil(() => match.pages.length === 4);
    await match.playUntil(
        () => matchRoom(match)?.phase === MatchRoomPhase.Playing,
    );
    expect(matchRoom(match)?.mode).toBe(MatchMode.Ranked);
    expect(readBots(match.world)).toEqual([]);
    await winningPoint(match);
    await match.playUntil(() => reports.length === 1, { maxSeconds: 30 });
    expect(reports).toHaveLength(1);
    expect(reports[0]).toHaveLength(2);
}, 600_000);

it("seats four humans by their own choices, replaces a leaver and keeps completed history after End", async () => {
    const queue = createTestQueue();
    const lobby = await openLobby(queue, "Ada");
    const [ada, bo, cy] = await (async () => {
        const pages: TestPage[] = [];
        for (const [index, name] of ["Ada", "Bo", "Cy"].entries()) {
            pages.push(await lobby.joinPage({ name, seed: index + 1 }));
            await lobby.play(0.2);
        }
        return pages;
    })();
    const open = () =>
        lobby.playUntil(
            sendCommand(ada.world, lobbies.commands.openPrivateMatchSetup, {}),
        );
    const choose = (page: TestPage, side: Side) =>
        lobby.playUntil(
            sendCommand(page.world, lobbies.commands.choosePrivateSide, {
                side,
            }),
        );
    const start = () =>
        lobby.playUntil(
            sendCommand(ada.world, lobbies.commands.startPrivateMatch, {
                botSkill: PrivateBotSkill.Rookie,
                expectedEpoch: readPrivate(lobby)?.contestEpoch ?? -1,
            }),
        );
    expect((await open()).status).toBe(CommandStatus.Accepted);
    expect((await choose(ada, Side.Blue)).status).toBe(CommandStatus.Accepted);
    const dee = await lobby.joinPage({ name: "Dee", seed: 4 });
    await lobby.play(0.3);
    for (const page of [ada, bo])
        expect((await choose(page, Side.Blue)).status).toBe(
            CommandStatus.Accepted,
        );
    for (const page of [cy, dee])
        expect((await choose(page, Side.Orange)).status).toBe(
            CommandStatus.Accepted,
        );
    const original = { ...readPrivate(lobby)?.sideByPlayerId };
    expect(await choose(bo, Side.Orange)).toMatchObject({
        status: CommandStatus.Refused,
        reason: "side-full",
    });
    expect(readPrivate(lobby)?.sideByPlayerId).toEqual(original);
    expect((await start()).status).toBe(CommandStatus.Accepted);
    await lobby.playUntil(
        () => matchRoom(lobby)?.phase === MatchRoomPhase.Playing,
    );
    expect([cy, dee].map((page) => readSeat(lobby, page)?.side)).toEqual([
        Side.Orange,
        Side.Orange,
    ]);
    expect([ada, bo].map((page) => readSeat(lobby, page)?.side)).toEqual([
        Side.Blue,
        Side.Blue,
    ]);
    expect(readBots(lobby.world)).toEqual([]);
    expect(
        (
            await lobby.playUntil(
                sendCommand(bo.world, lobbies.commands.leaveMatch, {}),
            )
        ).status,
    ).toBe(CommandStatus.Accepted);
    await lobby.playUntil(() => readBots(lobby.world).length === 1, {
        maxSeconds: 60,
    });
    expect(readBots(lobby.world)[0]?.bot.get(BotTrait)?.skill).toBe(0.25);
    await winningPoint(lobby);
    const result = {
        ...lobby.world.queryFirst(MatchResultTrait)?.get(MatchResultTrait),
    };
    expect(
        (
            await lobby.playUntil(
                sendCommand(ada.world, lobbies.commands.endPrivateMatch, {
                    expectedEpoch: readPrivate(lobby)?.contestEpoch ?? -1,
                }),
            )
        ).status,
    ).toBe(CommandStatus.Accepted);
    expect(
        lobby.world.queryFirst(MatchResultTrait)?.get(MatchResultTrait),
    ).toEqual(result);
    //  End takes the four back to the setup, each on the side they chose.
    expect(findLobby(lobby.world)?.get(LobbyTrait)?.view).toBe(
        LobbyView.PrivateSetup,
    );
    expect(readPrivate(lobby)?.sideByPlayerId).toEqual(
        expect.objectContaining(original),
    );
    expect((await start()).status).toBe(CommandStatus.Accepted);
    await lobby.playUntil(
        () => matchRoom(lobby)?.phase === MatchRoomPhase.Playing,
    );
    for (const page of [bo, cy, dee, ada])
        expect(
            (
                await lobby.playUntil(
                    sendCommand(page.world, lobbies.commands.leaveMatch, {}),
                )
            ).status,
        ).toBe(CommandStatus.Accepted);
    await lobby.playUntil(() => !findMatchRoom(lobby.world));
    expect(
        lobby.world.queryFirst(MatchResultTrait)?.get(MatchResultTrait),
    ).toEqual(result);
    expect(findLobby(lobby.world)?.get(LobbyTrait)?.view).toBe(LobbyView.Menu);
}, 480_000);

it.each([
    ["member", "Leave", "after"],
    ["party leader", "Leave", "after"],
    ["member", "Leave", "before"],
    ["member", "Back", "before"],
    ["member", "Back", "after"],
    ["party leader", "Back", "after"],
] as const)(
    "honors a private %s's %s %s Rematch",
    async (leavingRole, action, delivery) => {
        const lobby = await openLobby(createTestQueue(), "Ada");
        const ada = await lobby.joinPage({
            name: "Ada",
            link: { latencyMilliseconds: 0 },
        });
        const bo = await lobby.joinPage({
            name: "Bo",
            link: { latencyMilliseconds: 0 },
        });
        await lobby.play(0.5);
        const roomId = readRoomId(lobby.world);
        expect(
            await lobby.playUntil(
                sendCommand(
                    ada.world,
                    lobbies.commands.openPrivateMatchSetup,
                    {},
                ),
            ),
        ).toMatchObject({ status: CommandStatus.Accepted });

        const start = async (afterAccepted?: () => void) => {
            const expectedEpoch = readPrivate(lobby)?.contestEpoch ?? -1;
            expect(
                await lobby.playUntil(
                    sendCommand(ada.world, lobbies.commands.startPrivateMatch, {
                        botSkill: PrivateBotSkill.Standard,
                        expectedEpoch,
                    }),
                ),
            ).toMatchObject({ status: CommandStatus.Accepted });
            afterAccepted?.();
            await lobby.playUntil(
                () => matchRoom(lobby)?.phase === MatchRoomPhase.Playing,
            );
            expect(readPrivate(lobby)?.contestEpoch).toBe(expectedEpoch + 1);
        };
        await start();
        await finishContest(lobby);
        await lobby.play(0.5);
        const isLeaderLeaving = leavingRole === "party leader";
        const leaver = isLeaderLeaving ? ada : bo;
        const stayer = isLeaderLeaving ? bo : ada;
        const departure =
            action === "Back"
                ? lobbies.commands.leaveResult
                : lobbies.commands.leaveMatch;
        const sendDeparture = () => sendCommand(leaver.world, departure, {});
        const delayDeparture = () => {
            leaver.stallLink(0.25, { direction: StallDirection.ToRoom });
            return sendDeparture();
        };
        let sent: ReturnType<typeof sendDeparture> | undefined;
        if (delivery === "before") sent = sendDeparture();
        else {
            // Ada sends Rematch first if she's also the leaver. A member's
            // departure can wait on their own connection.
            if (!isLeaderLeaving) sent = delayDeparture();
            await start(() => {
                if (isLeaderLeaving) sent = delayDeparture();
            });
        }
        if (!sent) throw new Error("No departure command.");
        expect(readSeat(lobby, leaver)).toBeDefined();
        const stayingCar = readControlled(
            lobby.world,
            stayer.player,
            CarTrait,
        )[0];
        expect(readPrivate(lobby)?.leftPlayerIds).toEqual([]);

        expect(await lobby.playUntil(sent)).toMatchObject({
            status: CommandStatus.Accepted,
        });
        const left = [readPlayerId(leaver.player)];
        expect(readPrivate(lobby)?.leftPlayerIds).toEqual(left);
        expect(readSeat(lobby, leaver)).toBeUndefined();
        expect(readControlled(lobby.world, stayer.player, CarTrait)[0]).toBe(
            stayingCar,
        );
        expect(readRoomId(lobby.world)).toBe(roomId);
        expect(readLobbyParty(lobby.world).members).toEqual(
            expect.arrayContaining([ada.player, bo.player]),
        );
        if (delivery === "before")
            expect(readMatch(lobby.world)?.phase).toBe(MatchPhase.Over);
        else {
            await lobby.playUntil(() => readBots(lobby.world).length === 3, {
                maxSeconds: 60,
            });
            expect(
                readBots(lobby.world).every(
                    ({ bot }) => bot.get(BotTrait)?.skill === 0.5,
                ),
            ).toBe(true);
            await finishContest(lobby);
        }
        if (isLeaderLeaving) {
            expect(
                await lobby.playUntil(
                    sendCommand(bo.world, lobbies.commands.startPrivateMatch, {
                        botSkill: PrivateBotSkill.Standard,
                        expectedEpoch: readPrivate(lobby)?.contestEpoch ?? -1,
                    }),
                ),
            ).toMatchObject({
                status: CommandStatus.Refused,
                reason: "not-leader",
            });
        }
        await start();
        expect(readPrivate(lobby)?.leftPlayerIds).toEqual(left);
        expect(readSeat(lobby, leaver)).toBeUndefined();
        expect(readSeat(lobby, stayer)).toBeDefined();
        expect(readBots(lobby.world)).toHaveLength(3);
        expect(
            readBots(lobby.world).every(
                ({ bot }) => bot.get(BotTrait)?.skill === 0.5,
            ),
        ).toBe(true);
    },
    120_000,
);

engineIt(
    "refuses the creator's court writers in a private contest even with a creator claim",
    async ({ createTestWorld }) => {
        const made = createTestWorld({
            plugins: game.plugins,
            room: roomDescriptor,
        });
        const player = addPlayer(made.world, { name: "Ada" });
        setCreatorClaim(made.world, player, true);
        made.step(3);
        expect(
            runAuthoritativeSystemForTest(made, (step) => startMatch(step)),
        ).toBe(true);
        made.world.spawn(
            MatchRoomTrait({
                ...newMatchRoom(),
                mode: MatchMode.Private,
                isInPlace: true,
                phase: MatchRoomPhase.Playing,
            }),
            PrivateMatchTrait,
        );
        const refused = [
            sendCommand(made.world, tuning.commands.setTuning, {
                key: "boostUnlimited",
                value: 1,
            }),
            sendCommand(made.world, tuning.commands.applyTuningPreset, {
                preset: TuningPreset.EasyFlight,
            }),
            sendCommand(made.world, arenas.commands.rebuildArena, {}),
            sendCommand(made.world, balls.commands.placeBall, {
                x: 0,
                y: 0,
                z: 0,
                vx: 0,
                vy: 0,
                vz: 0,
                atHold: true,
            }),
            sendCommand(made.world, balls.commands.feedSlowBall, {}),
            sendCommand(made.world, rallies.commands.startMatch, {}),
            sendCommand(made.world, rallies.commands.endMatch, {}),
            sendCommand(
                made.world,
                drills.commands.resetDrill,
                readActivityStamp(made.world),
            ),
        ];
        made.step(2);
        for (const result of await Promise.all(refused))
            expect(result).toMatchObject({
                status: CommandStatus.Refused,
                reason: "in-match",
            });
    },
);

it("keeps the leader's bot skill in the setup for every page, through a new leader, with Start's own value winning", async () => {
    const queue = createTestQueue();
    const lobby = await openLobby(queue, "Ada");
    const pages: TestPage[] = [];
    for (const [index, name] of ["Ada", "Bo", "Cy"].entries()) {
        pages.push(await lobby.joinPage({ name, seed: index + 1 }));
        await lobby.play(0.2);
    }
    const [ada, bo, cy] = pages as [TestPage, TestPage, TestPage];
    const pick = (page: TestPage, botSkill: PrivateBotSkill) =>
        lobby.playUntil(
            sendCommand(page.world, lobbies.commands.choosePrivateBotSkill, {
                botSkill,
            }),
        );
    const pageSkill = (page: TestPage) =>
        findLobby(page.world)?.get(PrivateMatchTrait)?.botSkill;
    expect(await pick(ada, PrivateBotSkill.Pro)).toMatchObject({
        status: CommandStatus.Refused,
        reason: PrivateMatchRefusal.NotSetup,
    });
    expect(
        (
            await lobby.playUntil(
                sendCommand(
                    ada.world,
                    lobbies.commands.openPrivateMatchSetup,
                    {},
                ),
            )
        ).status,
    ).toBe(CommandStatus.Accepted);
    expect(await pick(bo, PrivateBotSkill.Pro)).toMatchObject({
        status: CommandStatus.Refused,
        reason: PrivateMatchRefusal.NotLeader,
    });
    expect((await pick(ada, PrivateBotSkill.Pro)).status).toBe(
        CommandStatus.Accepted,
    );
    await lobby.play(0.2);
    expect(readPrivate(lobby)?.botSkill).toBe(PrivateBotSkill.Pro);
    for (const page of [bo, cy])
        expect(pageSkill(page)).toBe(PrivateBotSkill.Pro);

    // The leader leaves: the next leader finds the room's pick and changes
    // it, and the member left sees the change.
    await ada.leave();
    await lobby.playUntil(
        () => readLobbyParty(lobby.world).leader === bo.player,
    );
    expect(findLobby(lobby.world)?.get(LobbyTrait)?.view).toBe(
        LobbyView.PrivateSetup,
    );
    expect(pageSkill(bo)).toBe(PrivateBotSkill.Pro);
    expect((await pick(bo, PrivateBotSkill.Rookie)).status).toBe(
        CommandStatus.Accepted,
    );
    await lobby.play(0.2);
    expect(pageSkill(cy)).toBe(PrivateBotSkill.Rookie);

    // Start carries its own value, which wins over the pick where the two
    // differ, and a pick that lands after Start finds the setup closed.
    expect(
        (
            await lobby.playUntil(
                sendCommand(bo.world, lobbies.commands.startPrivateMatch, {
                    botSkill: PrivateBotSkill.Standard,
                    expectedEpoch: readPrivate(lobby)?.contestEpoch ?? -1,
                }),
            )
        ).status,
    ).toBe(CommandStatus.Accepted);
    expect(readPrivate(lobby)?.botSkill).toBe(PrivateBotSkill.Standard);
    expect(await pick(bo, PrivateBotSkill.Pro)).toMatchObject({
        status: CommandStatus.Refused,
        reason: PrivateMatchRefusal.NotSetup,
    });
    expect(readPrivate(lobby)?.botSkill).toBe(PrivateBotSkill.Standard);
}, 300_000);

it("closes the board into the setup with its sides and bot skill on End, once, and takes the party home on the leader's Leave, once", async () => {
    const lobby = await openLobby(createTestQueue(), "Ada");
    const ada = await lobby.joinPage({ name: "Ada", seed: 1 });
    await lobby.play(0.2);
    const bo = await lobby.joinPage({ name: "Bo", seed: 2 });
    await lobby.play(0.2);
    const view = () => findLobby(lobby.world)?.get(LobbyTrait)?.view;
    const startPro = () =>
        lobby.playUntil(
            sendCommand(ada.world, lobbies.commands.startPrivateMatch, {
                botSkill: PrivateBotSkill.Pro,
                expectedEpoch: readPrivate(lobby)?.contestEpoch ?? -1,
            }),
        );
    const toBoard = async () => {
        expect((await startPro()).status).toBe(CommandStatus.Accepted);
        await lobby.playUntil(
            () => matchRoom(lobby)?.phase === MatchRoomPhase.Playing,
        );
        await playShortMatchPoint(lobby);
        await lobby.playUntil(
            () => readMatch(lobby.world)?.phase === MatchPhase.Over,
        );
    };
    expect(
        (
            await lobby.playUntil(
                sendCommand(
                    ada.world,
                    lobbies.commands.openPrivateMatchSetup,
                    {},
                ),
            )
        ).status,
    ).toBe(CommandStatus.Accepted);
    for (const page of [ada, bo])
        expect(
            (
                await lobby.playUntil(
                    sendCommand(
                        page.world,
                        lobbies.commands.choosePrivateSide,
                        {
                            side: Side.Blue,
                        },
                    ),
                )
            ).status,
        ).toBe(CommandStatus.Accepted);
    await toBoard();

    // Back to lobby, pressed twice: the first closes the board into the
    // setup, and the copy finds the contest moved on.
    const epoch = readPrivate(lobby)?.contestEpoch ?? -1;
    const ends = [
        sendCommand(ada.world, lobbies.commands.endPrivateMatch, {
            expectedEpoch: epoch,
        }),
        sendCommand(ada.world, lobbies.commands.endPrivateMatch, {
            expectedEpoch: epoch,
        }),
    ];
    await lobby.play(0.5);
    expect(await Promise.all(ends)).toMatchObject([
        { status: CommandStatus.Accepted },
        {
            status: CommandStatus.Refused,
            reason: PrivateMatchRefusal.StaleEpoch,
        },
    ]);
    expect(view()).toBe(LobbyView.PrivateSetup);
    expect(findMatchRoom(lobby.world)).toBeFalsy();
    expect(readPrivate(lobby)).toMatchObject({
        sideByPlayerId: {
            [readPlayerId(ada.player)]: Side.Blue,
            [readPlayerId(bo.player)]: Side.Blue,
        },
        botSkill: PrivateBotSkill.Pro,
        leftPlayerIds: [],
    });
    for (const page of [ada, bo])
        expect(readControlled(lobby.world, page.player, CarTrait)).toHaveLength(
            1,
        );
    // A late End of the closed board finds no contest to end.
    expect(
        await lobby.playUntil(
            sendCommand(ada.world, lobbies.commands.endPrivateMatch, {
                expectedEpoch: readPrivate(lobby)?.contestEpoch ?? -1,
            }),
        ),
    ).toMatchObject({
        status: CommandStatus.Refused,
        reason: PrivateMatchRefusal.NoContest,
    });

    // The setup starts again with its sides, and the board's Leave is the
    // leader's alone: pressed twice, it takes the party home once.
    await toBoard();
    expect(
        await lobby.playUntil(
            sendCommand(bo.world, lobbies.commands.backToMenu, {}),
        ),
    ).toMatchObject({ status: CommandStatus.Refused, reason: "not-leader" });
    const leaves = [
        sendCommand(ada.world, lobbies.commands.backToMenu, {}),
        sendCommand(ada.world, lobbies.commands.backToMenu, {}),
    ];
    await lobby.play(0.5);
    expect(await Promise.all(leaves)).toMatchObject([
        { status: CommandStatus.Accepted },
        { status: CommandStatus.Refused, reason: "busy" },
    ]);
    expect(view()).toBe(LobbyView.Menu);
    expect(findMatchRoom(lobby.world)).toBeFalsy();
    expect(readPrivate(lobby)).toMatchObject({
        sideByPlayerId: {},
        botSkill: PrivateBotSkill.Standard,
    });
    // A late Leave on the home parks the party again, harmlessly.
    expect(
        (
            await lobby.playUntil(
                sendCommand(ada.world, lobbies.commands.backToMenu, {}),
            )
        ).status,
    ).toBe(CommandStatus.Accepted);
    expect(view()).toBe(LobbyView.Menu);
}, 240_000);

it("lets a member who left from the board or the setup hold no side and no Start, so the lobby never waits on them", async () => {
    const lobby = await openLobby(createTestQueue(), "Ada");
    const ada = await lobby.joinPage({ name: "Ada", seed: 1 });
    await lobby.play(0.2);
    const bo = await lobby.joinPage({ name: "Bo", seed: 2 });
    await lobby.play(0.2);
    const cy = await lobby.joinPage({ name: "Cy", seed: 3 });
    await lobby.play(0.2);
    const start = () =>
        lobby.playUntil(
            sendCommand(ada.world, lobbies.commands.startPrivateMatch, {
                botSkill: PrivateBotSkill.Standard,
                expectedEpoch: readPrivate(lobby)?.contestEpoch ?? -1,
            }),
        );
    expect(
        (
            await lobby.playUntil(
                sendCommand(
                    ada.world,
                    lobbies.commands.openPrivateMatchSetup,
                    {},
                ),
            )
        ).status,
    ).toBe(CommandStatus.Accepted);
    expect((await start()).status).toBe(CommandStatus.Accepted);
    await lobby.playUntil(
        () => matchRoom(lobby)?.phase === MatchRoomPhase.Playing,
    );
    await playShortMatchPoint(lobby);
    await lobby.playUntil(
        () => readMatch(lobby.world)?.phase === MatchPhase.Over,
    );

    // Cy leaves the game from the board, as Leave party does.
    await cy.leave();
    await lobby.play(0.5);
    expect(
        (
            await lobby.playUntil(
                sendCommand(ada.world, lobbies.commands.endPrivateMatch, {
                    expectedEpoch: readPrivate(lobby)?.contestEpoch ?? -1,
                }),
            )
        ).status,
    ).toBe(CommandStatus.Accepted);
    await lobby.play(0.5);
    expect(findLobby(lobby.world)?.get(LobbyTrait)?.view).toBe(
        LobbyView.PrivateSetup,
    );
    expect(
        Object.keys(readPrivate(lobby)?.sideByPlayerId ?? {}).sort(),
    ).toEqual([readPlayerId(ada.player), readPlayerId(bo.player)].sort());

    // Bo leaves from the setup: Ada alone keeps a side, and Start goes.
    await bo.leave();
    await lobby.play(0.5);
    expect(Object.keys(readPrivate(lobby)?.sideByPlayerId ?? {})).toEqual([
        readPlayerId(ada.player),
    ]);
    expect((await start()).status).toBe(CommandStatus.Accepted);
}, 240_000);
