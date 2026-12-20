// @vitest-environment node
import {
    CommandStatus,
    defineGame,
    defineSave,
    findController,
    MatchCancelReason,
    LeaveReason,
    readControlled,
    readPlayerId,
    readTickRate,
    readMatch as readQueueMatch,
    saveNotLoadedCloseCode,
    sendCommand,
    setQueueEligibility,
    setTrait,
    requirePlayerId,
    type MatchRecord,
    type PlayerEntity,
    type World,
} from "@spawnite/engine/core";
import {
    addPlayer,
    removePlayer,
    runAuthoritativeSystemForTest,
    test as engineIt,
    type CreateTestWorld,
} from "@spawnite/engine/testing";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test plays its room
import { startTestRoom, type TestRoom } from "@spawnite/room/testing";
import { z } from "@spawnite/schema";
import { afterEach, expect, it, vi } from "vitest";
import {
    findBall,
    launchBall,
    RallyPhase,
    RallyTrait,
} from "../../src/ball/ball";
import {
    CarLookTrait,
    PaintKey,
    readCarNumber,
    readCarPaint,
} from "../../src/car/carLook";
import { CarTrait, readLocalCar } from "../../src/car/car";
import { cars } from "../../src/car/cars";
import { game } from "../../src/game";
import { room as roomSettings } from "../../src/room";
import { lobbies } from "../../src/lobby/lobby";
import {
    ArrivalTrait,
    findMatchRoom,
    MatchRoomPhase,
} from "../../src/lobby/matchRoom";
import { readBlockedRankedLeavers } from "../../src/lobby/rankedAbandon";
import { readSeatedCars } from "../../src/rules/rally";
import {
    MatchRoomTrait,
    MatchMode,
    PrivateBotSkill,
    readPrivateMatch,
} from "../../src/lobby/matchRoomRecord";
import {
    MatchPhase,
    readMatch,
    findMatchEntity,
    MatchTrait,
} from "../../src/rules/match";
import {
    readColorSide,
    Side,
    SideTrait,
    TeamColorTrait,
} from "../../src/rules/sides";
import { holdControls } from "../car/driving";

//  The engine holds assembly for counted joins. Control that signal
//  separately from pages reporting that they have drawn the court.
vi.mock("@spawnite/engine/core", async (importOriginal) => {
    const core = await importOriginal<typeof import("@spawnite/engine/core")>();
    return {
        ...core,
        readMatch: vi.fn(() => null),
        setQueueEligibility: vi.fn(core.setQueueEligibility),
    };
});

vi.setConfig({ testTimeout: 30_000 });

const link = { latencyMilliseconds: 0, jitterMilliseconds: 0 };
const rooms: TestRoom[] = [];

afterEach(async () => {
    for (const each of rooms.splice(0)) await each.close();
    vi.mocked(readQueueMatch).mockReset();
    vi.mocked(setQueueEligibility).mockReset();
});

/** A match of `queueName` the platform calls assembled with Ada and Bo,
 *  each a group of their own. The branded ids are fixtures. */
function assembledMatch(queueName: "casual" | "ranked"): MatchRecord {
    const playerIds = ["Ada", "Bo"].map(requirePlayerId);
    const isRanked = queueName === "ranked";
    return {
        id: "assembled-fixture" as MatchRecord["id"],
        queueName,
        assemblesAtSeconds: 0,
        assembled: {
            arrivedPlayerIds: playerIds,
            missingPlayerIds: [],
            leftPlayerIds: [],
            isComplete: true,
        },
        groups: playerIds.map((playerId, index) => {
            const team = isRanked ? (index === 0 ? "orange" : "blue") : null;
            return {
                ticketId:
                    `ticket-${index}` as MatchRecord["groups"][number]["ticketId"],
                pool: null,
                attributes: null,
                members: [
                    {
                        playerId,
                        origin: null,
                        team,
                        declaredTeam: team,
                        role: null,
                        isBackfill: false,
                    },
                ],
            };
        }),
        teams: isRanked
            ? ["orange", "blue"].map((name) => ({
                  name,
                  declaredTeam: name,
                  number: 1,
                  minPlayers: 2,
                  maxPlayers: 2,
              }))
            : null,
        cancelled: null,
    };
}

/** The match in its first countdown, its count not started. */
const waitingForPages = {
    phase: MatchPhase.Countdown,
    isWaitingForPages: true,
};

function phaseOf(world: World) {
    return findMatchRoom(world)?.get(MatchRoomTrait)?.phase;
}

function hasSeat(world: World, player: PlayerEntity) {
    return readControlled(world, player, CarTrait)[0]?.has(SideTrait) ?? false;
}

async function openMatch(queueName: "casual" | "ranked") {
    vi.mocked(readQueueMatch).mockReturnValue({
        ...assembledMatch(queueName),
        assembled: null,
    });
    const room = await startTestRoom({
        game,
        scene: () => null,
        kind: "match",
    });
    rooms.push(room);
    return room;
}

it.each(["casual", "ranked"] as const)(
    "seats both players once the engine releases a %s match",
    async (queueName) => {
        const room = await openMatch(queueName);
        await room.joinPage({ name: "Ada", link });
        await room.play(1);
        expect(phaseOf(room.world)).toBe(MatchRoomPhase.Assembling);

        await room.joinPage({ name: "Bo", link });
        await room.play(0.25);
        expect(phaseOf(room.world)).toBe(MatchRoomPhase.Assembling);
        vi.mocked(readQueueMatch).mockReturnValue(assembledMatch(queueName));
        await room.playUntil(
            () => phaseOf(room.world) === MatchRoomPhase.Playing,
        );
        expect(
            findMatchRoom(room.world)?.get(MatchRoomTrait)?.startedIds,
        ).toEqual(["Ada", "Bo"]);
        for (const { player } of room.pages)
            expect(hasSeat(room.world, player)).toBe(true);
    },
);

it("waits for the missing join first, then for the pages of the players seated", async () => {
    const room = await openMatch("casual");
    //  Ada's page shows the court, so the pages alone would let the count
    //  start without Bo, who has no player in the room yet.
    await room.joinPage({ name: "Ada", link });
    await room.play(1);
    expect(readMatch(room.world)?.phase).toBe(MatchPhase.Off);

    const bo = await room.joinPage({ name: "Bo", link, loaded: false });
    vi.mocked(readQueueMatch).mockReturnValue(assembledMatch("casual"));
    await room.play(1);
    expect(readMatch(room.world)).toMatchObject(waitingForPages);
    bo.sendLoaded();
    await room.playUntil(
        () => readMatch(room.world)?.isWaitingForPages === false,
    );
    expect(readMatch(room.world)?.phase).toBe(MatchPhase.Countdown);
});

it("adds no second wait when the engine releases a missing join, but still waits for the seated page", async () => {
    const room = await openMatch("casual");
    const ada = await room.joinPage({ name: "Ada", link, loaded: false });
    vi.mocked(readQueueMatch).mockReturnValue(assembledMatch("casual"));
    await room.play(0.25);
    expect(phaseOf(room.world)).toBe(MatchRoomPhase.Playing);
    expect(readMatch(room.world)).toMatchObject(waitingForPages);
    ada.sendLoaded();
    await room.playUntil(
        () => readMatch(room.world)?.isWaitingForPages === false,
    );
});

it("holds the driver on the page and in the room while a player is missing", async () => {
    const room = await openMatch("ranked");
    const ada = await room.joinPage({ name: "Ada", link });
    await room.play(0.25);
    const cars = [
        readLocalCar(ada.world),
        readControlled(room.world, ada.player, CarTrait)[0],
    ];
    const starts = cars.map((car) => car?.get(CarTrait)?.centre.clone());
    ada.onStep(() =>
        holdControls(ada, { throttle: 1, boost: true, jump: true, lift: true }),
    );
    await room.play(0.75);
    expect(phaseOf(room.world)).toBe(MatchRoomPhase.Assembling);
    cars.forEach((car, index) => {
        const start = starts[index];
        if (!start) throw new Error("Missing arrival car");
        expect(car?.get(CarTrait)?.centre.distanceTo(start)).toBeLessThan(0.05);
    });
});

it.each(["casual", "ranked"] as const)(
    "parks the two %s opponents on their own halves before assembly",
    async (queueName) => {
        const room = await openMatch(queueName);
        const bo = await room.joinPage({ name: "Bo", link });
        const ada = await room.joinPage({ name: "Ada", link });
        await room.play(0.25);
        expect(phaseOf(room.world)).toBe(MatchRoomPhase.Assembling);
        for (const [page, side] of [
            [ada, Side.Orange],
            [bo, Side.Blue],
        ] as const) {
            const car = readLocalCar(page.world);
            expect(car?.has(SideTrait)).toBe(false);
            expect(readColorSide(undefined, car?.get(TeamColorTrait))).toBe(
                side,
            );
            expect(Math.sign(car?.get(CarTrait)?.centre.x ?? 0)).toBe(
                side === Side.Orange ? -1 : 1,
            );
        }
        vi.mocked(readQueueMatch).mockReturnValue(assembledMatch(queueName));
        await room.playUntil(
            () => phaseOf(room.world) === MatchRoomPhase.Playing,
        );
        expect(
            readControlled(room.world, bo.player, CarTrait)[0]?.get(SideTrait)
                ?.side,
        ).toBe(Side.Blue);
    },
);

it("takes a Quick Play player who leaves while the room assembles home, and a bot plays the seat", async () => {
    const room = await openMatch("casual");
    await room.joinPage({ name: "Ada", link });
    const bo = await room.joinPage({ name: "Bo", link });
    await room.play(0.25);
    expect(readControlled(room.world, bo.player, CarTrait)).toHaveLength(1);
    expect(
        await room.playUntil(
            sendCommand(bo.world, lobbies.commands.leaveMatch, {}),
        ),
    ).toMatchObject({ status: CommandStatus.Accepted });
    //  The parked car goes at once, and the leaver is on the way home.
    expect(readControlled(room.world, bo.player, CarTrait)).toEqual([]);
    expect(bo.player.get(ArrivalTrait)?.isLeaving).toBe(true);
    vi.mocked(readQueueMatch).mockReturnValue(assembledMatch("casual"));
    await room.playUntil(() => phaseOf(room.world) === MatchRoomPhase.Playing);
    expect(findMatchRoom(room.world)?.get(MatchRoomTrait)?.startedIds).toEqual([
        "Ada",
    ]);
    const blue = readSeatedCars(room.world).filter(
        ({ side }) => side === Side.Blue,
    );
    expect(blue.length).toBeGreaterThan(0);
    for (const { car } of blue)
        expect(
            room.pages.some(({ player }) =>
                readControlled(room.world, player, CarTrait).includes(car),
            ),
        ).toBe(false);
    expect(readControlled(room.world, bo.player, CarTrait)).toEqual([]);
});

it("books the Ranked block for a player who leaves while the rated room assembles", async () => {
    const room = await openMatch("ranked");
    await room.joinPage({ name: "Ada", link });
    const bo = await room.joinPage({ name: "Bo", link });
    await room.play(0.25);
    expect(
        await room.playUntil(
            sendCommand(bo.world, lobbies.commands.leaveMatch, {}),
        ),
    ).toMatchObject({ status: CommandStatus.Accepted });
    const record = findMatchRoom(room.world);
    if (!record) throw new Error("No match room");
    expect(readBlockedRankedLeavers(record)).toEqual(["Bo"]);
    expect(readControlled(room.world, bo.player, CarTrait)).toEqual([]);
    //  A second press finds nothing left to leave.
    expect(
        await room.playUntil(
            sendCommand(bo.world, lobbies.commands.leaveMatch, {}),
        ),
    ).toMatchObject({ status: CommandStatus.Refused });
});

/** `queueName`'s match for Ada and Bo, one party whose ticket names Ada
 *  first, on one team where the queue has teams, against Cy alone. */
function pairMatch(queueName: "casual" | "ranked"): MatchRecord {
    const solo = assembledMatch(queueName);
    const [ada, bo] = solo.groups.map((group) => group.members[0]);
    const cy = { ...bo, playerId: requirePlayerId("Cy") };
    return {
        ...solo,
        assembled: solo.assembled && {
            ...solo.assembled,
            arrivedPlayerIds: [...solo.assembled.arrivedPlayerIds, cy.playerId],
        },
        groups: [
            {
                ...solo.groups[0],
                members: [
                    ada,
                    { ...bo, team: ada.team, declaredTeam: ada.declaredTeam },
                ],
            },
            { ...solo.groups[1], members: [cy] },
        ],
    };
}

it.each(["casual", "ranked"] as const)(
    "keeps two %s teammates in their parked spots when they load in the reverse of the queue's order",
    async (queueName) => {
        vi.mocked(readQueueMatch).mockReturnValue({
            ...pairMatch(queueName),
            assembled: null,
        });
        const room = await startTestRoom({
            game,
            scene: () => null,
            kind: "match",
        });
        rooms.push(room);
        const bo = await room.joinPage({ name: "Bo", link });
        await room.joinPage({ name: "Cy", link });
        const ada = await room.joinPage({ name: "Ada", link });
        await room.play(0.25);
        //  The parked lineup gives Ada, first in the ticket, seat 0.
        const parked = [ada, bo].map(
            ({ player }) =>
                readControlled(room.world, player, CarTrait)[0]?.get(
                    TeamColorTrait,
                )?.side,
        );
        expect(parked[0]).toBe(parked[1]);
        vi.mocked(readQueueMatch).mockReturnValue(pairMatch(queueName));
        await room.playUntil(
            () => phaseOf(room.world) === MatchRoomPhase.Playing,
        );
        const seats = readSeatedCars(room.world);
        [ada, bo].forEach(({ player }, index) => {
            const car = readControlled(room.world, player, CarTrait)[0];
            expect(seats.find((each) => each.car === car)).toMatchObject({
                side: parked[0],
                seat: index,
            });
        });
    },
);

it("refuses Leave match and books no Ranked block once the platform cancelled the match", async () => {
    const room = await openMatch("ranked");
    await room.joinPage({ name: "Ada", link });
    const bo = await room.joinPage({ name: "Bo", link });
    await room.play(0.25);
    vi.mocked(readQueueMatch).mockReturnValue({
        ...assembledMatch("ranked"),
        assembled: null,
        cancelled: {
            reason: MatchCancelReason.TooFewPlayers,
            arrivedPlayerIds: [],
            missingPlayerIds: [],
            leftPlayerIds: [],
        },
    });
    expect(
        await room.playUntil(
            sendCommand(bo.world, lobbies.commands.leaveMatch, {}),
        ),
    ).toMatchObject({ status: CommandStatus.Refused });
    const record = findMatchRoom(room.world);
    if (!record) throw new Error("No match room");
    expect(readBlockedRankedLeavers(record)).toEqual([]);
});

// Two parties, each led by its first ticket member.
function fullMatch(queueName: "casual" | "ranked"): MatchRecord {
    const pair = pairMatch(queueName);
    const [first, second] = pair.groups;
    const fourth = { ...second.members[0], playerId: requirePlayerId("Dee") };
    return {
        ...pair,
        assembled: pair.assembled && {
            ...pair.assembled,
            arrivedPlayerIds: [
                ...pair.assembled.arrivedPlayerIds,
                fourth.playerId,
            ],
        },
        groups: [first, { ...second, members: [...second.members, fourth] }],
    };
}

// Skip idle clock time. The room still serves, awards the point and sets up the next serve.
async function advancePhase(room: TestRoom, phase: MatchPhase) {
    const match = findMatchEntity(room.world);
    const ball = findBall(room.world);
    if (!match || !ball) throw new Error("Missing match or ball");
    if (phase === MatchPhase.Playing) {
        await room.runAuthoritativeSystem((step) =>
            launchBall(step, {
                position: { x: 8, y: 1.2, z: 2 },
                velocity: { x: 0, y: -8, z: 0 },
            }),
        );
        await room.playUntil(
            () => readMatch(room.world)?.phase === MatchPhase.Point,
        );
        return;
    }
    await room.runAuthoritativeSystem((step) =>
        setTrait(step, match, MatchTrait, { phaseAtSeconds: -10 }),
    );
    if (phase === MatchPhase.Point) {
        await room.playUntil(
            () => readMatch(room.world)?.phase === MatchPhase.Countdown,
        );
        return;
    }
    await room.playUntil(
        () => ball.get(RallyTrait)?.phase === RallyPhase.Serving,
    );
    await room.runAuthoritativeSystem((step) =>
        setTrait(step, ball, RallyTrait, { phaseAtSeconds: -10 }),
    );
    await room.playUntil(
        () => ball.get(RallyTrait)?.phase === RallyPhase.Rally,
    );
}

const drivers = ["Ada", "Bo", "Cy", "Dee"];
const returns = [
    MatchPhase.Countdown,
    MatchPhase.Playing,
    MatchPhase.Point,
].flatMap((phase) => [
    ...[MatchMode.Ranked, MatchMode.Casual, MatchMode.Private].flatMap((mode) =>
        drivers.map((name, index) => ({
            mode,
            phase,
            name,
            index,
            bots: false,
        })),
    ),
    { mode: MatchMode.Private, phase, name: "Ada", index: 0, bots: true },
    { mode: MatchMode.Casual, phase, name: "Bo", index: 1, bots: true },
]);

it.each(returns)(
    "keeps $name in the same seat through reload and replacement during $mode $phase (bots $bots)",
    async ({ mode, phase, name, index, bots }) => {
        const match =
            mode === MatchMode.Private
                ? null
                : bots
                  ? assembledMatch(mode)
                  : fullMatch(mode);
        if (match)
            vi.mocked(readQueueMatch).mockReturnValue({
                ...match,
                assembled: null,
            });
        const room = await startTestRoom({
            // A development room checks capacity before the save key. Admit
            // the new socket while all four seats still count.
            game,
            scene: () => null,
            kind: match ? "match" : "lobby",
            saves: true,
            seed: 1,
            maxPlayers: 5,
        });
        rooms.push(room);
        const pages = await room.joinPages(
            drivers.slice(0, bots ? 2 : 4).map((name) => ({ name, link })),
        );
        const page = pages[index];
        await room.play(0.1);
        await room.runAuthoritativeSystem((step) => {
            setTrait(step, page.player, CarLookTrait, {
                paint: PaintKey.Teal,
                number: 82,
            });
        });
        if (match) vi.mocked(readQueueMatch).mockReturnValue(match);
        else {
            const leader = pages[0].world;
            await room.playUntil(
                sendCommand(leader, lobbies.commands.openPrivateMatchSetup, {}),
            );
            if (bots)
                expect(
                    await room.playUntil(
                        sendCommand(
                            leader,
                            lobbies.commands.choosePrivateSide,
                            { side: Side.Blue },
                        ),
                    ),
                ).toMatchObject({ status: CommandStatus.Accepted });
            const expectedEpoch =
                readPrivateMatch(room.world)?.contestEpoch ?? 0;
            expect(
                await room.playUntil(
                    sendCommand(leader, lobbies.commands.startPrivateMatch, {
                        botSkill: PrivateBotSkill.Standard,
                        expectedEpoch,
                    }),
                ),
            ).toMatchObject({ status: CommandStatus.Accepted });
        }
        await room.playUntil(
            () =>
                readMatch(room.world)?.phase === MatchPhase.Countdown &&
                !readMatch(room.world)?.isWaitingForPages,
        );
        if (phase !== MatchPhase.Countdown)
            await advancePhase(room, MatchPhase.Countdown);
        if (phase === MatchPhase.Point)
            await advancePhase(room, MatchPhase.Playing);
        const [original] = readControlled(room.world, page.player, CarTrait);
        const seat = original.get(SideTrait);
        expect(seat).toBeDefined();
        if (bots) expect(seat?.side).toBe(Side.Blue);
        const expectReturn = (player: PlayerEntity) => {
            const cars = readControlled(room.world, player, CarTrait);
            expect(cars).toHaveLength(1);
            expect(readCarNumber(room.world, cars[0])).toBe(82);
            expect(readCarPaint(room.world, cars[0])).toBe(PaintKey.Teal);
            expect(cars[0].get(SideTrait)).toEqual(seat);
            expect(readSeatedCars(room.world)).toHaveLength(4);
        };
        await page.rejoin();
        expectReturn(page.player);
        // A fresh page has no rejoin key. The test room uses the name as the save key.
        const oldPlayer = page.player;
        await page.drop();
        await room.play(0.05);
        const replacement = await room.joinPage({ name, link });
        expect(replacement.player).not.toBe(oldPlayer);
        expect(oldPlayer.isAlive()).toBe(false);
        await room.play(0.1);
        expectReturn(replacement.player);
        expect(readLocalCar(replacement.world)?.get(SideTrait)).toEqual(seat);
        expect(
            readControlled(room.world, replacement.player, CarTrait),
        ).toEqual([original]);
        expect(readMatch(room.world)?.phase).toBe(phase);
        await advancePhase(room, phase);
        expect(readMatch(room.world)?.winner).toBeNull();
    },
    90_000,
);

function openRankedCourt(createTestWorld: CreateTestWorld) {
    const made = createTestWorld({
        room: roomSettings,
        kind: "match",
        plugins: game.plugins,
    });
    const match = fullMatch("ranked");
    vi.mocked(readQueueMatch).mockReturnValue({
        ...match,
        assembled: null,
    });
    const [ada, , cy] = drivers.map((name) => addPlayer(made.world, { name }));
    made.step(2);
    vi.mocked(readQueueMatch).mockReturnValue(match);
    made.step(3);
    expect(readSeatedCars(made.world)).toHaveLength(4);
    const [car] = readControlled(made.world, ada, CarTrait);
    const seat = car.get(SideTrait);
    expect(seat).toBeDefined();
    return { made, ada, cy, car, seat };
}

const replacement = { reason: LeaveReason.ConnectionReplaced };

engineIt.for([2, 20])(
    "returns the original Ranked car after a delay of %i ticks",
    (ticks, { createTestWorld }) => {
        const { made, ada, car, seat } = openRankedCourt(createTestWorld);
        removePlayer(made.world, ada, replacement);
        made.step(ticks);
        const driver = addPlayer(made.world, { name: "Ada" });
        made.step();
        expect(readControlled(made.world, driver, CarTrait)).toEqual([car]);
        expect(car.get(SideTrait)).toEqual(seat);
        expect(made.world.query(CarTrait)).toHaveLength(4);
    },
);

engineIt(
    "releases the Ranked cars at 15 game seconds when nobody arrives",
    ({ createTestWorld }) => {
        const { made, ada, cy, car, seat } = openRankedCourt(createTestWorld);
        const [other] = readControlled(made.world, cy, CarTrait);
        removePlayer(made.world, ada, replacement);
        // Keep the other departing driver listed beyond the room's usual retry tick.
        runAuthoritativeSystemForTest(made, (step) =>
            cars().onPlayerLeave?.({ step, player: cy, ...replacement }),
        );
        // The leave hook and the first Input step share a timestamp.
        made.step(15 * readTickRate(made.world) - 1);
        expect(car.isAlive()).toBe(true);
        expect(car.get(SideTrait)).toEqual(seat);
        expect(findController(made.world, car)).toBeNull();
        expect(cy.isAlive()).toBe(true);
        expect(other.isAlive()).toBe(true);
        expect(findController(made.world, other)).toBeNull();
        expect(readSeatedCars(made.world)).toHaveLength(4);
        made.step();
        expect(car.isAlive()).toBe(false);
        expect(other.isAlive()).toBe(false);
        expect(readSeatedCars(made.world)).toHaveLength(2);
    },
);

engineIt(
    "releases a waiting Ranked car when the match ends",
    ({ createTestWorld }) => {
        const { made, ada, car } = openRankedCourt(createTestWorld);
        removePlayer(made.world, ada, replacement);
        made.step(2);
        expect(car.isAlive()).toBe(true);
        const match = findMatchEntity(made.world);
        if (!match) throw new Error("Missing match");
        // The test world has no queue service to take a result.
        vi.mocked(readQueueMatch).mockReturnValue(null);
        runAuthoritativeSystemForTest(made, (step) => {
            setTrait(step, match, MatchTrait, {
                phase: MatchPhase.Over,
                winner: Side.Blue,
            });
        });
        made.step();
        expect(car.isAlive()).toBe(false);
    },
);

engineIt(
    "gives an unrelated joiner their own car during the Ranked hold",
    ({ createTestWorld }) => {
        const { made, ada, car, seat } = openRankedCourt(createTestWorld);
        removePlayer(made.world, ada, replacement);
        made.step(2);
        const newcomer = addPlayer(made.world, { name: "Eve" });
        made.step(3);
        expect(car.isAlive()).toBe(true);
        expect(car.get(SideTrait)).toEqual(seat);
        expect(findController(made.world, car)).toBeNull();
        expect(readControlled(made.world, newcomer, CarTrait)).toHaveLength(1);
        expect(hasSeat(made.world, newcomer)).toBe(false);
        expect(readSeatedCars(made.world)).toHaveLength(4);
        const holder = findMatchRoom(made.world);
        if (!holder) throw new Error("Missing match room");
        expect(readBlockedRankedLeavers(holder)).toEqual([]);
    },
);

it("returns the Ranked car when the page retries a refused save capture", async () => {
    let refuseNextRead = false;
    const playerState = defineSave({
        scopes: ["player"],
        version: 1,
        schema: z.object({}),
        read: ({ player }) => {
            if (refuseNextRead && readPlayerId(player) === "Ada") {
                refuseNextRead = false;
                throw new Error("Refuse the first leave capture");
            }
            return {};
        },
        restore: () => undefined,
    });
    const match = fullMatch("ranked");
    vi.mocked(readQueueMatch).mockReturnValue({ ...match, assembled: null });
    const room = await startTestRoom({
        game: defineGame({
            name: game.name,
            start: "court",
            room: roomSettings,
            plugins: game.plugins,
            playerState,
        }),
        scene: () => null,
        kind: "match",
        saves: true,
        maxPlayers: 5,
    });
    rooms.push(room);
    const [ada] = await room.joinPages(drivers.map((name) => ({ name, link })));
    vi.mocked(readQueueMatch).mockReturnValue(match);
    await room.playUntil(() => phaseOf(room.world) === MatchRoomPhase.Playing);
    const [car] = readControlled(room.world, ada.player, CarTrait);
    const seat = car.get(SideTrait);
    expect(seat).toBeDefined();
    await ada.drop();
    await room.play(0.05);
    refuseNextRead = true;
    await expect(room.joinPage({ name: "Ada", link })).rejects.toThrow(
        `refused Ada with close ${saveNotLoadedCloseCode}`,
    );
    await room.play(0.1);
    expect(ada.player.isAlive()).toBe(false);
    expect(car.isAlive()).toBe(true);
    expect(findController(room.world, car)).toBeNull();
    const retry = await room.joinPage({ name: "Ada", link });
    await room.play(0.1);
    expect(readControlled(room.world, retry.player, CarTrait)).toEqual([car]);
    expect(car.get(SideTrait)).toEqual(seat);
});

engineIt.for([LeaveReason.HoldEnded, LeaveReason.Left])(
    "leaves Ranked short after %s even when the player returns",
    (reason, { createTestWorld }) => {
        const { made, ada, car } = openRankedCourt(createTestWorld);
        // Only the test world lacks a queue service for the abandon block.
        vi.mocked(setQueueEligibility).mockReturnValueOnce(1);
        removePlayer(made.world, ada, { reason });
        expect(car.isAlive()).toBe(false);
        const newcomer = addPlayer(made.world, { name: "Ada" });
        made.step(3);
        expect(hasSeat(made.world, newcomer)).toBe(false);
        expect(readSeatedCars(made.world)).toHaveLength(3);
        const holder = findMatchRoom(made.world);
        if (!holder) throw new Error("Missing match room");
        expect(readBlockedRankedLeavers(holder)).toHaveLength(1);
    },
);
