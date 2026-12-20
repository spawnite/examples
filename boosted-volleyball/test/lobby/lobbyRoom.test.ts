// @vitest-environment node
import { readActivityStamp } from "../../src/practice/activity";
import {
    CommandStatus,
    findController,
    findParty,
    readPartyLeader,
    readPartyMembers,
    isInputIgnored,
    isPlayer,
    QueueJoinRefusal,
    readControlled,
    readPlayerId,
    readTrait,
    sendCommand,
    setTrait,
    TransformTrait,
    type Entity,
} from "@spawnite/engine/core";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test runs a room, as the room's testing entry serves it
import {
    createTestQueue,
    startTestRoom,
    type TestRoom,
} from "@spawnite/room/testing";
import { afterEach, expect, it } from "vitest";
import {
    findBall,
    RallyPhase,
    RallyTrait,
    readBallHold,
} from "../../src/ball/ball";
import { readCountdownSeconds, readServeSpot } from "../../src/rules/match";
import { BotRole, BotTrait, readBots } from "../../src/bots/botDrivers";
import { CarTrait } from "../../src/car/car";
import { game } from "../../src/game";
import { Court } from "../../src/scenes/Court";
import {
    findLobby,
    lobbies,
    LobbyRefusal,
    LobbyTrait,
    LobbyView,
    readMenuSpot,
    readPrivateSeatSpot,
    readQueuedPlayers,
    readSetupBallSpot,
    SearchState,
} from "../../src/lobby/lobby";
import { findMatchRoom, MatchRoomTrait } from "../../src/lobby/matchRoom";
import { partySidePaints } from "../../src/lobby/menuContent";
import { readSlots } from "../../src/lobby/useLobbyMenu";
import {
    DrillKind,
    DrillRefusal,
    drills,
    readDrillKind,
    readDrillResets,
} from "../../src/practice/drills";
import { LitBallStrength } from "../../src/practice/litBall";
import {
    findMatchEntity,
    MatchPhase,
    MatchTrait,
    readMatch,
} from "../../src/rules/match";
import { endMatch, readSeatedCars } from "../../src/rules/rally";
import { MatchResultTrait } from "../../src/rules/result";
import { Side, SideTrait, TeamColorTrait } from "../../src/rules/sides";
import {
    PrivateBotSkill,
    PrivateMatchRefusal,
    PrivateMatchTrait,
} from "../../src/lobby/matchRoomRecord";
import { tuningDefaults } from "../../src/tuning/defaults";
import { findTuningEntity, TuningTrait } from "../../src/tuning/tuning";

/** A match's score before its first point: its countdown is the first
 *  serve's. */
const noPoints = { orange: 0, blue: 0 };

//  The lobby in one real room. A test room runs one room of the first
//  kind, the lobby, with no platform behind it, so it answers a queue's
//  join unavailable, as `spawnite dev` does, and Play Casual plays the
//  party's match on the lobby's own court. The trip through the queue to a
//  match room and back is `trip.test.ts`.

/** A case steps up to about three minutes of game time. */
const timeout = 240_000;
/** Seconds the bots may keep a point alive: a rally of theirs runs past
 *  the serve clock, 79 s in the friend's case on seed 1. */
const rallySeconds = 120;
/** The friend's case waits out a whole point of the bots' as well: it ran
 *  186 to 239 s at loads of 40 to 58, so a loaded machine gets twice the
 *  common bound. */
const friendTimeout = 480_000;
const link = { latencyMilliseconds: 60, jitterMilliseconds: 10 };

let room: TestRoom | undefined;
afterEach(() => room?.close());

/** Steps `started` until `isDone`, at most `maxSeconds` of game time. */
async function stepUntil(
    started: TestRoom,
    isDone: () => boolean,
    maxSeconds: number,
) {
    for (let waited = 0; waited < maxSeconds && !isDone(); waited += 0.25)
        await started.play(0.25);
    expect(isDone()).toBe(true);
}

/** The lobby's record on the room. */
function readLobby(started: TestRoom) {
    const lobby = findLobby(started.world);
    return lobby ? readTrait(lobby, LobbyTrait) : undefined;
}

/** A lobby with Ada, its first player, and Bo, a friend who came by the
 *  invite's link into the same room. */
async function openLobbyWithFriend() {
    room = await startTestRoom({ game, scene: Court, seed: 1 });
    const started = room;
    const ada = await started.joinPage({ name: "Ada", link, seed: 1 });
    await started.play(0.5);
    const bo = await started.joinPage({ name: "Bo", link, seed: 2 });
    await started.play(0.5);
    return { started, ada, bo };
}

/** Sets the match's score to 8 all, so the next point wins it at the cap
 *  of 9, whichever side serves. */
async function setMatchPoint(started: TestRoom) {
    await started.runAuthoritativeSystem((step) => {
        const match = findMatchEntity(step.world);
        if (!match) throw new Error("No match.");
        setTrait(step, match, MatchTrait, { orange: 8, blue: 8 });
    });
}

it(
    "opens the menu over the court: the first player leads the party, a friend joins it, and both cars wait parked with their input held",
    async () => {
        const { started, ada, bo } = await openLobbyWithFriend();
        expect(readLobby(started)).toMatchObject({
            view: LobbyView.Menu,
            leader: ada.player,
        });
        const party = findParty(started.world, ada.player);
        expect(party).not.toBeNull();
        if (!party) throw new Error("The room did not form its party.");
        expect(findParty(started.world, bo.player)).toBe(party);
        expect(readPartyLeader(started.world, party)).toBe(ada.player);
        expect(readPartyMembers(started.world, party)).toEqual([
            ada.player,
            bo.player,
        ]);
        expect(isInputIgnored(ada.player)).toBe(true);
        expect(isInputIgnored(bo.player)).toBe(true);
        //  Both cars parked side by side on the menu's spots.
        for (const [index, player] of [ada.player, bo.player].entries()) {
            const [car] = readControlled(started.world, player, CarTrait);
            const at = car && readTrait(car, TransformTrait)?.position;
            const spot = readMenuSpot(tuningDefaults, index, 2);
            expect(at?.x).toBeCloseTo(spot.x, 3);
            expect(at?.z).toBeCloseTo(spot.z, 3);
        }
        //  Each party dot takes its member's car colour: both cars wear the
        //  practice side's orange under the menu.
        const people = [ada.player, bo.player];
        expect(
            readSlots(started.world, people, ada.player, ada.player, new Set())
                .slice(0, 2)
                .map((slot) => slot.paint),
        ).toEqual([partySidePaints[Side.Orange], partySidePaints[Side.Orange]]);
        //  The page reads the same party and the same leader's record.
        const pageLobby = findLobby(bo.world);
        expect(pageLobby && readTrait(pageLobby, LobbyTrait)?.view).toBe(
            LobbyView.Menu,
        );
        //  Only the leader starts anything for the party.
        const refused = await started.playUntil(
            sendCommand(bo.world, lobbies.commands.practice, {}),
        );
        expect(refused).toMatchObject({
            status: CommandStatus.Refused,
            reason: LobbyRefusal.NotLeader,
        });
    },
    timeout,
);

/** Where `player`'s car stands on the room, x and z. */
function readCarAt(started: TestRoom, player: Entity) {
    const [car] = readControlled(started.world, player, CarTrait);
    const at = car && readTrait(car, TransformTrait)?.position;
    return at ? { x: at.x, z: at.z } : null;
}

/** The side `player`'s car is coloured for outside a seat, or null. */
function readCarColor(started: TestRoom, player: Entity) {
    const [car] = readControlled(started.world, player, CarTrait);
    return (car && readTrait(car, TeamColorTrait)?.side) ?? null;
}

function expectOnSeat(
    started: TestRoom,
    player: Entity,
    side: Side,
    seat: number,
) {
    const at = readCarAt(started, player);
    const spot = readPrivateSeatSpot(side, seat);
    expect(at?.x).toBeCloseTo(spot.x, 3);
    expect(at?.z).toBeCloseTo(spot.z, 3);
    expect(readCarColor(started, player)).toBe(side);
}

/** Where the ball stands on the room. */
function readBallAt(started: TestRoom) {
    const ball = findBall(started.world);
    return ball ? readTrait(ball, TransformTrait)?.position : undefined;
}

function expectBallAt(
    started: TestRoom,
    spot: { x: number; y: number; z: number },
) {
    const at = readBallAt(started);
    expect(at?.x).toBeCloseTo(spot.x, 2);
    expect(at?.y).toBeCloseTo(spot.y, 2);
    expect(at?.z).toBeCloseTo(spot.z, 2);
}

/** Opens the private setup from Ada's menu and lets the room park it. */
async function openSetup(
    started: TestRoom,
    leader: { world: TestRoom["world"] },
) {
    const opened = await started.playUntil(
        sendCommand(leader.world, lobbies.commands.openPrivateMatchSetup, {}),
    );
    expect(opened.status).toBe(CommandStatus.Accepted);
    await started.play(0.5);
    expect(readLobby(started)?.view).toBe(LobbyView.PrivateSetup);
}

it(
    "stages the private setup by side: each car on its side's seat in its side's colour, a switch moving that car alone, and Back parking the menu's line again",
    async () => {
        const { started, ada, bo } = await openLobbyWithFriend();
        await openSetup(started, ada);
        //  Join order settles the sides: Ada Orange, Bo Blue, each up front.
        expectOnSeat(started, ada.player, Side.Orange, 0);
        expectOnSeat(started, bo.player, Side.Blue, 0);
        expect(isInputIgnored(ada.player)).toBe(true);
        //  The ball waits over the net's centre.
        expectBallAt(started, readSetupBallSpot(tuningDefaults));

        //  A friend arriving mid-setup takes Orange's back seat, and nobody
        //  else moves.
        const cy = await started.joinPage({ name: "Cy", link, seed: 3 });
        await started.play(1);
        expectOnSeat(started, cy.player, Side.Orange, 1);
        expectOnSeat(started, ada.player, Side.Orange, 0);
        expectOnSeat(started, bo.player, Side.Blue, 0);

        //  A full side refuses, and nothing moves.
        const full = await started.playUntil(
            sendCommand(bo.world, lobbies.commands.choosePrivateSide, {
                side: Side.Orange,
            }),
        );
        expect(full).toMatchObject({
            status: CommandStatus.Refused,
            reason: PrivateMatchRefusal.SideFull,
        });
        expectOnSeat(started, bo.player, Side.Blue, 0);

        //  Ada switches to Blue: her car alone moves, to Blue's free seat.
        const cyBefore = readCarAt(started, cy.player);
        const boBefore = readCarAt(started, bo.player);
        const switched = await started.playUntil(
            sendCommand(ada.world, lobbies.commands.choosePrivateSide, {
                side: Side.Blue,
            }),
        );
        expect(switched.status).toBe(CommandStatus.Accepted);
        await started.play(0.5);
        expectOnSeat(started, ada.player, Side.Blue, 1);
        expect(readCarAt(started, cy.player)).toEqual(cyBefore);
        expect(readCarAt(started, bo.player)).toEqual(boBefore);

        //  Cy leaving moves nobody.
        await cy.leave();
        await started.play(1);
        expect(readCarAt(started, bo.player)).toEqual(boBefore);
        expectOnSeat(started, ada.player, Side.Blue, 1);

        //  Back parks the menu's line again, in the cars' own colour.
        const back = await started.playUntil(
            sendCommand(ada.world, lobbies.commands.backToMenu, {}),
        );
        expect(back.status).toBe(CommandStatus.Accepted);
        await started.play(0.5);
        expect(readLobby(started)?.view).toBe(LobbyView.Menu);
        for (const [index, player] of [ada.player, bo.player].entries()) {
            const spot = readMenuSpot(tuningDefaults, index, 2);
            expect(readCarAt(started, player)?.x).toBeCloseTo(spot.x, 3);
            expect(readCarAt(started, player)?.z).toBeCloseTo(spot.z, 3);
            expect(readCarColor(started, player)).toBeNull();
        }
        //  The ball is back on its Free play spot.
        expectBallAt(started, readBallHold(tuningDefaults));
    },
    friendTimeout,
);

it(
    "hands the staged cars to the private match as before: each seated on its chosen side, with no setup colour left on it",
    async () => {
        const { started, ada, bo } = await openLobbyWithFriend();
        await openSetup(started, ada);
        const epoch =
            findLobby(started.world)?.get(PrivateMatchTrait)?.contestEpoch ?? 0;
        const startedMatch = await started.playUntil(
            sendCommand(ada.world, lobbies.commands.startPrivateMatch, {
                botSkill: PrivateBotSkill.Standard,
                expectedEpoch: epoch,
            }),
        );
        expect(startedMatch.status).toBe(CommandStatus.Accepted);
        await started.play(1);
        expect(readLobby(started)?.view).toBe(LobbyView.Match);
        for (const [player, side] of [
            [ada.player, Side.Orange],
            [bo.player, Side.Blue],
        ] as const) {
            const [car] = readControlled(started.world, player, CarTrait);
            expect(car && readTrait(car, SideTrait)?.side).toBe(side);
            expect(readCarColor(started, player)).toBeNull();
        }
        //  The first serve holds the ball on its server's spot, whatever
        //  the setup held.
        const serve = readServeSpot(tuningDefaults, Side.Orange);
        const at = readBallAt(started);
        expect(Math.abs(at?.x ?? 0)).toBeCloseTo(Math.abs(serve.x), 2);
        expect(at?.y).toBeCloseTo(serve.y, 2);
        expect(at?.z).toBeCloseTo(serve.z, 2);
    },
    timeout,
);

it(
    "holds a dropped member's seat in the private setup: the car stays parked, Start waits for them, and the rejoin takes the same seat",
    async () => {
        const { started, ada, bo } = await openLobbyWithFriend();
        await openSetup(started, ada);
        expectOnSeat(started, bo.player, Side.Blue, 0);
        const startWith = () =>
            sendCommand(ada.world, lobbies.commands.startPrivateMatch, {
                botSkill: PrivateBotSkill.Standard,
                expectedEpoch:
                    findLobby(started.world)?.get(PrivateMatchTrait)
                        ?.contestEpoch ?? 0,
            });

        await bo.drop();
        await started.play(1);
        expectOnSeat(started, bo.player, Side.Blue, 0);
        expect(await started.playUntil(startWith())).toMatchObject({
            status: CommandStatus.Refused,
            reason: PrivateMatchRefusal.MemberAway,
        });
        expect(readLobby(started)?.view).toBe(LobbyView.PrivateSetup);

        await bo.rejoin();
        await started.play(1);
        expectOnSeat(started, bo.player, Side.Blue, 0);
        expectOnSeat(started, ada.player, Side.Orange, 0);
        expect((await started.playUntil(startWith())).status).toBe(
            CommandStatus.Accepted,
        );
    },
    timeout,
);

it(
    "parks a dropped member's car on the menu's line when Back closes the private setup, so the home frames the party and not a seat",
    async () => {
        const { started, ada, bo } = await openLobbyWithFriend();
        await openSetup(started, ada);
        await bo.drop();
        await started.play(1);
        expectOnSeat(started, bo.player, Side.Blue, 0);

        const back = await started.playUntil(
            sendCommand(ada.world, lobbies.commands.backToMenu, {}),
        );
        expect(back.status).toBe(CommandStatus.Accepted);
        await started.play(0.5);
        expect(readLobby(started)?.view).toBe(LobbyView.Menu);
        const spots = [0, 1].map((index) =>
            readMenuSpot(tuningDefaults, index, 2),
        );
        for (const [index, player] of [ada.player, bo.player].entries()) {
            const at = readCarAt(started, player);
            expect(at?.x).toBeCloseTo(spots[index]?.x ?? Number.NaN, 3);
            expect(at?.z).toBeCloseTo(spots[index]?.z ?? Number.NaN, 3);
        }

        await bo.rejoin();
        await started.play(1);
        const at = readCarAt(started, bo.player);
        expect(at?.z).toBeCloseTo(spots[1]?.z ?? Number.NaN, 3);
    },
    timeout,
);

it(
    "opens the private setup again once the last human leaves a private match, with each car back on its seat",
    async () => {
        const { started, ada, bo } = await openLobbyWithFriend();
        await openSetup(started, ada);
        const startedMatch = await started.playUntil(
            sendCommand(ada.world, lobbies.commands.startPrivateMatch, {
                botSkill: PrivateBotSkill.Standard,
                expectedEpoch:
                    findLobby(started.world)?.get(PrivateMatchTrait)
                        ?.contestEpoch ?? 0,
            }),
        );
        expect(startedMatch.status).toBe(CommandStatus.Accepted);
        await started.play(2);
        //  A private Leave takes out its sender alone, so the setup opens
        //  again once the last human has left.
        for (const page of [ada, bo])
            expect(
                (
                    await started.playUntil(
                        sendCommand(
                            page.world,
                            lobbies.commands.leaveMatch,
                            {},
                        ),
                    )
                ).status,
            ).toBe(CommandStatus.Accepted);
        await started.playUntil(() => !findMatchRoom(started.world));
        await started.play(1);
        expect(readLobby(started)?.view).toBe(LobbyView.Menu);

        await openSetup(started, ada);
        expectOnSeat(started, ada.player, Side.Orange, 0);
        expectOnSeat(started, bo.player, Side.Blue, 0);
    },
    timeout,
);

it(
    "puts the party's cars on the court for Practice, and Back parks them under the menu again",
    async () => {
        const { started, ada, bo } = await openLobbyWithFriend();
        const practiced = await started.playUntil(
            sendCommand(ada.world, lobbies.commands.practice, {}),
        );
        expect(practiced.status).toBe(CommandStatus.Accepted);
        await started.play(0.25);
        expect(readLobby(started)?.view).toBe(LobbyView.Practice);
        expect(isInputIgnored(ada.player)).toBe(false);
        expect(isInputIgnored(bo.player)).toBe(false);

        const back = await started.playUntil(
            sendCommand(ada.world, lobbies.commands.backToMenu, {}),
        );
        expect(back.status).toBe(CommandStatus.Accepted);
        await started.play(0.25);
        expect(readLobby(started)?.view).toBe(LobbyView.Menu);
        expect(isInputIgnored(bo.player)).toBe(true);
        const [car] = readControlled(started.world, ada.player, CarTrait);
        const at = car && readTrait(car, TransformTrait)?.position;
        expect(at?.z).toBeCloseTo(readMenuSpot(tuningDefaults, 0, 2).z, 3);
    },
    timeout,
);

it(
    "plays nothing on the lobby's court where a queue reaches the room and did not answer, with no private room either",
    async () => {
        room = await startTestRoom({
            game,
            scene: Court,
            seed: 1,
            queue: createTestQueue({
                onJoinQueue: () => QueueJoinRefusal.Unavailable,
            }),
        });
        const started = room;
        const ada = await started.joinPage({ name: "Ada", link, seed: 1 });
        await started.play(0.5);
        const played = await started.playUntil(
            sendCommand(ada.world, lobbies.commands.playCasual, {}),
        );
        expect(played.status).toBe(CommandStatus.Accepted);
        await stepUntil(
            started,
            () => readLobby(started)?.search === "unavailable",
            70,
        );
        expect(readLobby(started)?.view).toBe(LobbyView.Menu);
    },
    timeout,
);

it(
    "plays Play Casual's match on the lobby's own court where no platform runs match rooms: the party on one side, bots on the other, then the result and the menu again",
    async () => {
        const { started, ada, bo } = await openLobbyWithFriend();
        const played = await started.playUntil(
            sendCommand(ada.world, lobbies.commands.playCasual, {}),
        );
        expect(played.status).toBe(CommandStatus.Accepted);
        await stepUntil(
            started,
            () => readLobby(started)?.view === LobbyView.Match,
            2,
        );
        await stepUntil(
            started,
            () =>
                readMatch(started.world) !== undefined &&
                readMatch(started.world)?.phase !== MatchPhase.Off,
            5,
        );

        //  One party, one side: Ada and Bo together, two bots across.
        const seated = readSeatedCars(started.world);
        expect(seated).toHaveLength(4);
        const sideOf = (player: typeof ada.player) => {
            const [car] = readControlled(started.world, player, CarTrait);
            return seated.find((each) => each.car === car);
        };
        const adaSeat = sideOf(ada.player);
        const boSeat = sideOf(bo.player);
        expect(adaSeat?.isFiller).toBe(false);
        expect(boSeat?.side).toBe(adaSeat?.side);
        //  The party's dots take the side the match seated them on.
        expect(
            readSlots(
                started.world,
                [ada.player, bo.player],
                ada.player,
                ada.player,
                new Set(),
            )
                .slice(0, 2)
                .map((slot) => slot.paint),
        ).toEqual([
            partySidePaints[adaSeat?.side ?? Side.Orange],
            partySidePaints[adaSeat?.side ?? Side.Orange],
        ]);
        const across = seated.filter((each) => each.side !== adaSeat?.side);
        //  A car across takes the other side's colour, so a dot follows its
        //  car's seat and not one colour for everyone.
        const acrossDriver =
            across[0] && findController(started.world, across[0].car);
        expect(acrossDriver && isPlayer(acrossDriver)).toBe(true);
        if (across[0] && acrossDriver && isPlayer(acrossDriver))
            expect(
                readSlots(
                    started.world,
                    [acrossDriver],
                    ada.player,
                    ada.player,
                    new Set(),
                )[0]?.paint,
            ).toBe(partySidePaints[across[0].side]);
        expect(across.some((each) => each.isFiller)).toBe(false);
        expect(isInputIgnored(ada.player)).toBe(false);
        //  The returning pair's bots, each driving its seat's car from the
        //  spot the match gave it.
        expect(readBots(started.world).map((each) => each.role)).toEqual(
            across.map((each) =>
                each.seat === 0 ? BotRole.Front : BotRole.Back,
            ),
        );
        const placed = across.map(
            (each) => readTrait(each.car, TransformTrait)?.position.x,
        );
        for (const each of across)
            expect(findController(started.world, each.car)?.has(BotTrait)).toBe(
                true,
            );
        await started.play(0.25);
        expect(
            across.map(
                (each) => readTrait(each.car, TransformTrait)?.position.x,
            ),
        ).toEqual(placed);

        //  The next point wins it, served by the bots or by the room's
        //  timeout lob, and the bots may rally it a while.
        await setMatchPoint(started);
        const { countdownSeconds, serveClockSeconds } = tuningDefaults;
        await stepUntil(
            started,
            () => readMatch(started.world)?.phase === MatchPhase.Over,
            countdownSeconds +
                serveClockSeconds +
                tuningDefaults.betweenPointsSeconds +
                rallySeconds,
        );
        //  On the lobby's own court the leader takes the party back from
        //  the scoreboard, for everyone.
        expect(
            await started.playUntil(
                sendCommand(bo.world, lobbies.commands.leaveResult, {}),
            ),
        ).toMatchObject({
            status: CommandStatus.Refused,
            reason: LobbyRefusal.NotLeader,
        });
        expect(
            (
                await started.playUntil(
                    sendCommand(ada.world, lobbies.commands.leaveResult, {}),
                )
            ).status,
        ).toBe(CommandStatus.Accepted);
        await stepUntil(
            started,
            () => readLobby(started)?.view === LobbyView.Menu,
            2,
        );
        const holder = started.world.queryFirst(MatchResultTrait);
        const result = holder && readTrait(holder, MatchResultTrait);
        expect(result?.winner).not.toBeNull();
        expect(
            [result?.orange, result?.blue].sort((a, b) => (a ?? 0) - (b ?? 0)),
        ).toEqual([8, 9]);
        expect(result?.leftEarlyNames).toEqual([]);
        //  The match's room record and its bots are gone, the cars
        //  parked on the menu's spots again, and the input held.
        expect(findMatchRoom(started.world)).toBeUndefined();
        expect(readSeatedCars(started.world)).toHaveLength(0);
        expect(readBots(started.world)).toEqual([]);
        expect(isInputIgnored(ada.player)).toBe(true);
        for (const [index, player] of [ada.player, bo.player].entries()) {
            const [car] = readControlled(started.world, player, CarTrait);
            const at = car && readTrait(car, TransformTrait)?.position;
            const spot = readMenuSpot(tuningDefaults, index, 2);
            expect(at?.x).toBeCloseTo(spot.x, 3);
            expect(at?.z).toBeCloseTo(spot.z, 3);
        }
        //  Every page reads the result, once the stream brings it.
        await started.play(0.25);
        const pageHolder = bo.world.queryFirst(MatchResultTrait);
        expect(
            pageHolder && readTrait(pageHolder, MatchResultTrait)?.winner,
        ).toBe(result?.winner);
    },
    timeout,
);

it(
    "gives a seat left mid-rally to a bot at the next point, and the result names who left early",
    async () => {
        const { started, ada, bo } = await openLobbyWithFriend();
        await started.playUntil(
            sendCommand(ada.world, lobbies.commands.playCasual, {}),
        );
        await stepUntil(
            started,
            () =>
                readMatch(started.world)?.phase !== undefined &&
                readMatch(started.world)?.phase !== MatchPhase.Off,
            5,
        );
        const side = readSeatedCars(started.world).find(
            (each) =>
                each.car ===
                readControlled(started.world, bo.player, CarTrait)[0],
        );
        //  Bo leaves once the serve is struck, with the ball in play.
        const readRally = () => {
            const ball = findBall(started.world);
            return ball && readTrait(ball, RallyTrait)?.phase;
        };
        await stepUntil(
            started,
            () => readRally() === RallyPhase.Rally,
            readCountdownSeconds(noPoints, tuningDefaults) +
                tuningDefaults.serveClockSeconds +
                2,
        );
        await bo.leave();
        await started.play(0.5);
        const readBoSeat = () =>
            readSeatedCars(started.world).filter(
                (each) => each.side === side?.side && each.seat === side?.seat,
            );
        //  The seat stays empty while the point plays.
        expect(readRally()).toBe(RallyPhase.Rally);
        expect(readBoSeat()).toHaveLength(0);
        //  A bot takes it for the next point, as Ada's partner.
        await stepUntil(
            started,
            () => readMatch(started.world)?.phase === MatchPhase.Countdown,
            20 + rallySeconds,
        );
        await stepUntil(started, () => readBoSeat()[0]?.isFiller === false, 1);
        const [boSeat] = readBoSeat();
        const driver = boSeat && findController(started.world, boSeat.car);
        expect(
            driver &&
                readBots(started.world).find((each) => each.bot === driver)
                    ?.role,
        ).toBe(BotRole.Partner);

        //  A partner of no skill beside an idle Ada loses the last point
        //  soon, where three able bots could rally it past any bound.
        await started.runAuthoritativeSystem((step) => {
            const record = findTuningEntity(step.world);
            if (!record) throw new Error("No tuning.");
            //  A short end, so the menu comes back inside the bound.
            setTrait(step, record, TuningTrait, {
                botPartnerSkill: 0,
                celebrationSeconds: 1,
                resultSeconds: 3,
            });
        });
        await setMatchPoint(started);
        await stepUntil(
            started,
            () => readLobby(started)?.view === LobbyView.Menu,
            40,
        );
        const holder = started.world.queryFirst(MatchResultTrait);
        expect(holder && readTrait(holder, MatchResultTrait)).toMatchObject({
            leftEarlyNames: ["Bo"],
        });
        expect(Object.values(Side)).toContain(
            holder && readTrait(holder, MatchResultTrait)?.winner,
        );
    },
    timeout,
);

it(
    "takes the drills' commands from the party's leader alone, and only in Practice",
    async () => {
        const { started, ada, bo } = await openLobbyWithFriend();
        const start = (page: typeof ada) =>
            started.playUntil(
                sendCommand(page.world, drills.commands.startDrill, {
                    ...readActivityStamp(page.world),
                    drill: DrillKind.Smash,
                }),
            );
        const reset = (page: typeof ada) =>
            started.playUntil(
                sendCommand(
                    page.world,
                    drills.commands.resetDrill,
                    readActivityStamp(page.world),
                ),
            );
        const pickerCommands = [
            drills.commands.nextDrill,
            drills.commands.previousDrill,
            drills.commands.freePlay,
        ];
        // A picker step cannot start a drill from Home.
        expect(readLobby(started)?.view).toBe(LobbyView.Menu);
        for (const command of pickerCommands)
            expect(
                await started.playUntil(
                    sendCommand(
                        ada.world,
                        command,
                        readActivityStamp(ada.world),
                    ),
                ),
            ).toMatchObject({
                status: CommandStatus.Refused,
                reason: DrillRefusal.NotPractice,
            });
        await started.playUntil(
            sendCommand(ada.world, lobbies.commands.practice, {}),
        );
        expect(readLobby(started)?.view).toBe(LobbyView.Practice);
        //  In Practice, a member who does not lead resets nothing.
        expect(await reset(bo)).toMatchObject({
            status: CommandStatus.Refused,
            reason: DrillRefusal.NotLeader,
        });
        //  Nor steps the picker, which leaves the drill and its resets.
        const kept = {
            drill: readDrillKind(started.world),
            resets: readDrillResets(started.world),
        };
        for (const command of pickerCommands)
            expect(
                await started.playUntil(
                    sendCommand(bo.world, command, readActivityStamp(bo.world)),
                ),
            ).toMatchObject({
                status: CommandStatus.Refused,
                reason: DrillRefusal.NotLeader,
            });
        //  Nor launches a lit ball: it is the leader's practice action.
        expect(
            await started.playUntil(
                sendCommand(bo.world, drills.commands.launchLitBall, {
                    ...readActivityStamp(bo.world),
                    strength: LitBallStrength.Heavy,
                }),
            ),
        ).toMatchObject({
            status: CommandStatus.Refused,
            reason: DrillRefusal.NotLeader,
        });
        expect({
            drill: readDrillKind(started.world),
            resets: readDrillResets(started.world),
        }).toEqual(kept);
        expect(await start(ada)).toMatchObject({
            status: CommandStatus.Refused,
            reason: DrillRefusal.NotAlone,
        });
        expect(await reset(ada)).toMatchObject({
            status: CommandStatus.Accepted,
        });
        //  Back on the menu, the drill under way moves no parked car.
        await started.playUntil(
            sendCommand(ada.world, lobbies.commands.backToMenu, {}),
        );
        await started.play(10);
        for (const [index, player] of [ada.player, bo.player].entries()) {
            const [car] = readControlled(started.world, player, CarTrait);
            const at = car && readTrait(car, TransformTrait)?.position;
            const spot = readMenuSpot(tuningDefaults, index, 2);
            expect(at?.x).toBeCloseTo(spot.x, 3);
            expect(at?.z).toBeCloseTo(spot.z, 3);
        }
    },
    timeout,
);

it(
    "gives a seat its server left while the serve is held to a bot, which serves",
    async () => {
        const { started, ada, bo } = await openLobbyWithFriend();
        await started.playUntil(
            sendCommand(ada.world, lobbies.commands.playCasual, {}),
        );
        await stepUntil(
            started,
            () => readMatch(started.world)?.phase === MatchPhase.Countdown,
            5,
        );
        //  Bo serves the first point.
        const boSeat = readSeatedCars(started.world).find(
            (each) =>
                each.car ===
                readControlled(started.world, bo.player, CarTrait)[0],
        );
        if (!boSeat) throw new Error("Bo has no seat.");
        await started.runAuthoritativeSystem((step) => {
            const match = findMatchEntity(step.world);
            if (!match) throw new Error("No match.");
            setTrait(step, match, MatchTrait, {
                servingSide: boSeat.side,
                orangeServer: boSeat.seat,
                blueServer: boSeat.seat,
            });
        });
        const readRally = () => {
            const ball = findBall(started.world);
            return ball && readTrait(ball, RallyTrait)?.phase;
        };
        await stepUntil(
            started,
            () => readRally() === RallyPhase.Serving,
            readCountdownSeconds(noPoints, tuningDefaults) + 1,
        );
        await bo.leave();
        //  A bot takes the seat and serves well before the serve clock,
        //  where an idle car would leave the serve to it.
        await stepUntil(
            started,
            () => readRally() === RallyPhase.Rally,
            tuningDefaults.serveClockSeconds / 2,
        );
        const [seat] = readSeatedCars(started.world).filter(
            (each) => each.side === boSeat.side && each.seat === boSeat.seat,
        );
        const driver = seat && findController(started.world, seat.car);
        expect(driver?.has(BotTrait)).toBe(true);
    },
    timeout,
);

it(
    "refuses Play Ranked where no queue service runs, since no match there can be rated, and a Cancel with no search",
    async () => {
        room = await startTestRoom({ game, scene: Court, seed: 1 });
        const started = room;
        const ada = await started.joinPage({ name: "Ada", link, seed: 1 });
        await started.play(0.5);
        expect(
            await started.playUntil(
                sendCommand(ada.world, lobbies.commands.playRanked, {}),
            ),
        ).toMatchObject({
            status: CommandStatus.Refused,
            reason: LobbyRefusal.NeedsPlatform,
        });
        expect(
            await started.playUntil(
                sendCommand(ada.world, lobbies.commands.cancelSearch, {}),
            ),
        ).toMatchObject({
            status: CommandStatus.Refused,
            reason: LobbyRefusal.NotSearching,
        });
    },
    timeout,
);

it(
    "writes the result at the winning point: a player who leaves on the result screen did not leave early",
    async () => {
        const { started, ada, bo } = await openLobbyWithFriend();
        await started.playUntil(
            sendCommand(ada.world, lobbies.commands.playCasual, {}),
        );
        await stepUntil(
            started,
            () =>
                readMatch(started.world)?.phase !== undefined &&
                readMatch(started.world)?.phase !== MatchPhase.Off,
            5,
        );
        await setMatchPoint(started);
        await stepUntil(
            started,
            () => readMatch(started.world)?.winner != null,
            tuningDefaults.countdownSeconds +
                tuningDefaults.serveClockSeconds +
                rallySeconds,
        );
        await bo.leave();
        await stepUntil(
            started,
            () => readLobby(started)?.view === LobbyView.Menu,
            tuningDefaults.celebrationSeconds +
                tuningDefaults.resultSeconds +
                10,
        );
        const holders = started.world.query(MatchResultTrait);
        expect(holders).toHaveLength(1);
        expect(
            holders[0] && readTrait(holders[0], MatchResultTrait),
        ).toMatchObject({ leftEarlyNames: [] });
    },
    timeout,
);

it(
    "queues once for two presses of one step, and a Cancel before the join's answer starts no match",
    async () => {
        const { started, ada } = await openLobbyWithFriend();
        const twice = await started.playUntil(
            Promise.all([
                sendCommand(ada.world, lobbies.commands.playCasual, {}),
                sendCommand(ada.world, lobbies.commands.playCasual, {}),
            ]),
        );
        expect(twice.map((result) => result.status).sort()).toEqual([
            CommandStatus.Accepted,
            CommandStatus.Refused,
        ]);
        //  The first press opened the lobby's own match: end it, and press
        //  again with a Cancel behind it.
        await stepUntil(
            started,
            () => readLobby(started)?.view === LobbyView.Match,
            2,
        );
        await started.runAuthoritativeSystem((step) => endMatch(step));
        await stepUntil(
            started,
            () => readLobby(started)?.view === LobbyView.Menu,
            2,
        );
        const pressed = await started.playUntil(
            Promise.all([
                sendCommand(ada.world, lobbies.commands.playCasual, {}),
                sendCommand(ada.world, lobbies.commands.cancelSearch, {}),
            ]),
        );
        expect(pressed.map((result) => result.status)).toEqual([
            CommandStatus.Accepted,
            CommandStatus.Accepted,
        ]);
        await started.play(1);
        expect(readLobby(started)).toMatchObject({
            view: LobbyView.Menu,
            search: SearchState.Idle,
        });
        expect(findMatchRoom(started.world)).toBeUndefined();
    },
    timeout,
);

it(
    "refuses Play Casual for a party of three, which Casual does not take",
    async () => {
        const { started, ada } = await openLobbyWithFriend();
        await started.joinPage({ name: "Cy", link, seed: 3 });
        await started.play(0.5);
        expect(
            await started.playUntil(
                sendCommand(ada.world, lobbies.commands.playCasual, {}),
            ),
        ).toMatchObject({
            status: CommandStatus.Refused,
            reason: LobbyRefusal.PartyTooLarge,
        });
        expect(readLobby(started)?.view).toBe(LobbyView.Menu);
    },
    timeout,
);

it(
    "refuses Play Casual while a member's seat waits for a reconnect, which would queue the party without them",
    async () => {
        const { started, ada, bo } = await openLobbyWithFriend();
        await bo.drop();
        await started.play(0.5);
        expect(
            await started.playUntil(
                sendCommand(ada.world, lobbies.commands.playCasual, {}),
            ),
        ).toMatchObject({
            status: CommandStatus.Refused,
            reason: LobbyRefusal.MemberAway,
        });
        expect(readLobby(started)).toMatchObject({
            view: LobbyView.Menu,
            search: SearchState.Idle,
        });
    },
    timeout,
);

it(
    "names a queued player the rejoin hold keeps in a leave, so a new leader's Cancel reaches the whole ticket",
    async () => {
        const { started, bo } = await openLobbyWithFriend();
        await bo.drop();
        await started.play(0.5);
        const named = (queuedFor: string) =>
            readQueuedPlayers(
                started.world,
                new Set(queuedFor === "" ? [] : queuedFor.split("\n")),
            )
                .map((player) => readPlayerId(player))
                .sort();
        expect(named("Ada\nBo")).toEqual(["Ada", "Bo"]);
        expect(named("Bo")).toEqual(["Bo"]);
        expect(named("")).toEqual([]);
    },
    timeout,
);

it(
    "ends the lobby's own match at the leader's Leave match, for the party, and takes no one else's",
    async () => {
        const { started, ada, bo } = await openLobbyWithFriend();
        await started.playUntil(
            sendCommand(ada.world, lobbies.commands.playCasual, {}),
        );
        await stepUntil(
            started,
            () =>
                readMatch(started.world) !== undefined &&
                readMatch(started.world)?.phase !== MatchPhase.Off,
            5,
        );
        expect(
            await started.playUntil(
                sendCommand(bo.world, lobbies.commands.leaveMatch, {}),
            ),
        ).toMatchObject({
            status: CommandStatus.Refused,
            reason: LobbyRefusal.NotLeader,
        });
        //  Once the result is written, the match is over: nobody leaves.
        await started.runAuthoritativeSystem((step) => {
            const entity = findMatchRoom(step.world);
            const record = entity?.get(MatchRoomTrait);
            if (!entity || !record) throw new Error("No match room.");
            setTrait(step, entity, MatchRoomTrait, {
                ...record,
                startedIds: [...record.startedIds],
                startedNames: [...record.startedNames],
                hasResult: true,
            });
        });
        expect(
            await started.playUntil(
                sendCommand(ada.world, lobbies.commands.leaveMatch, {}),
            ),
        ).toMatchObject({
            status: CommandStatus.Refused,
            reason: LobbyRefusal.NotPlaying,
        });
        await started.runAuthoritativeSystem((step) => {
            const entity = findMatchRoom(step.world);
            const record = entity?.get(MatchRoomTrait);
            if (!entity || !record) throw new Error("No match room.");
            setTrait(step, entity, MatchRoomTrait, {
                ...record,
                startedIds: [...record.startedIds],
                startedNames: [...record.startedNames],
                hasResult: false,
            });
        });
        const left = await started.playUntil(
            sendCommand(ada.world, lobbies.commands.leaveMatch, {}),
        );
        expect(left.status).toBe(CommandStatus.Accepted);
        await stepUntil(
            started,
            () => readLobby(started)?.view === LobbyView.Menu,
            2,
        );
        expect(readMatch(started.world)?.phase).toBe(MatchPhase.Off);
        //  The menu's refusal, once no match plays, past the room's limit
        //  on presses.
        await started.play(1);
        expect(
            await started.playUntil(
                sendCommand(ada.world, lobbies.commands.leaveMatch, {}),
            ),
        ).toMatchObject({
            status: CommandStatus.Refused,
            reason: LobbyRefusal.NotPlaying,
        });
    },
    timeout,
);

it(
    "keeps the bots through the point a friend arrives in, then seats the friend in a bot's seat beside a bot partner",
    async () => {
        room = await startTestRoom({ game, scene: Court, seed: 1 });
        const started = room;
        const ada = await started.joinPage({ name: "Ada", link, seed: 1 });
        await started.play(0.5);
        await started.playUntil(
            sendCommand(ada.world, lobbies.commands.playCasual, {}),
        );
        await stepUntil(
            started,
            () =>
                readMatch(started.world)?.phase !== undefined &&
                readMatch(started.world)?.phase !== MatchPhase.Off,
            5,
        );
        const readRoles = () =>
            readBots(started.world)
                .map((each) => each.role)
                .sort();
        //  Ada alone: a partner beside her and the returning pair across.
        expect(readRoles()).toEqual([
            BotRole.Back,
            BotRole.Front,
            BotRole.Partner,
        ]);
        const readRally = () => {
            const ball = findBall(started.world);
            return ball && readTrait(ball, RallyTrait)?.phase;
        };
        await stepUntil(
            started,
            () => readRally() === RallyPhase.Rally,
            readCountdownSeconds(noPoints, tuningDefaults) +
                tuningDefaults.serveClockSeconds +
                2,
        );

        //  Bo arrives mid-rally: the point plays out with its bots.
        const bo = await started.joinPage({ name: "Bo", link, seed: 2 });
        await started.play(0.5);
        const readBoSeat = () => {
            const [car] = readControlled(started.world, bo.player, CarTrait);
            return readSeatedCars(started.world).find(
                (each) => each.car === car,
            );
        };
        if (readRally() === RallyPhase.Rally) {
            expect(readBots(started.world)).toHaveLength(3);
            expect(readBoSeat()).toBeUndefined();
        }
        //  At the next point a bot across gives Bo its seat, and the one
        //  left beside Bo plays as Bo's partner.
        await stepUntil(
            started,
            () =>
                readBoSeat() !== undefined &&
                readRoles().join() ===
                    [BotRole.Partner, BotRole.Partner].join(),
            tuningDefaults.betweenPointsSeconds +
                tuningDefaults.countdownSeconds +
                rallySeconds,
        );
        expect(readBoSeat()?.isFiller).toBe(false);
        expect(readSeatedCars(started.world)).toHaveLength(4);
    },
    friendTimeout,
);
