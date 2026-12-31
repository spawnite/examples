// @vitest-environment node
import {
    CommandStatus,
    ConnectionState,
    ConnectionTrait,
    definePlugin,
    defineSystem,
    destroy,
    FlightTrait,
    holdInput,
    Phase,
    readControlled,
    readEvents,
    readFlight,
    readGameSeconds,
    readSecondsSince,
    readTrait,
    sendCommand,
    setTrait,
    TransformTrait,
    type AuthoritativeStep,
    type Entity,
} from "@spawnite/engine/core";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test runs a room, as the room's testing entry serves it
import { type TestPage, type TestRoom } from "@spawnite/room/testing";
import { Vector3 } from "three";
import { afterEach, describe, expect, it } from "vitest";
import { readArena, rebuildArena } from "../../src/arena/arena";
import { addBot, BotRole } from "../../src/bots/botDrivers";
import { isInsideCourt } from "../../src/arena/dimensions";
import {
    BallTrait,
    findBall,
    launchBall,
    RallyPhase,
    RallyTrait,
} from "../../src/ball/ball";
import {
    carFootprintRadius,
    CarTrait,
    facingBlueYaw,
    resetCar,
} from "../../src/car/car";
import { driving } from "../../src/car/inputs";
import { game } from "../../src/game";
import { Court } from "../../src/scenes/Court";
import {
    findMatchEntity,
    MatchPhase,
    MatchTrait,
    PointScoredEvent,
    RefereeTrait,
    readCelebrationSpot,
    longestPagesWaitSeconds,
    readCountdownSeconds,
    readMatch,
    readSeatSpot,
} from "../../src/rules/match";
import { rallies } from "../../src/rules/rallies";
import { balls } from "../../src/ball/balls";
import { SetRefusal } from "../../src/ball/refusals";
import { isSideSetSpent } from "../../src/ball/set";
import { PointReason } from "../../src/rules/referee";
import { endMatch, readSeatedCars, startMatch } from "../../src/rules/rally";
import { readTopShown } from "../../src/hud/match/MatchHud";
import { readCarMatchName } from "../../src/hud/teams";
import { Side } from "../../src/rules/sides";
import { MatchStatsTrait, readRowPlayer } from "../../src/rules/stats";
import { tuningDefaults, type Tuning } from "../../src/tuning/defaults";
import {
    findTuningEntity,
    readTuning,
    TuningTrait,
} from "../../src/tuning/tuning";
import { advancePhase } from "../lobby/matchPoint";
import { setPracticeTuning, startPracticeRoom } from "../practice/practiceRoom";
/** A match's score before its first point: its countdown is the first
 *  serve's. */
const noPoints = { orange: 0, blue: 0 };

//  The match in a real room: a served ball that lands gives the point,
//  resets the cars and serves again, on the room and on a page; and the
//  timeout lob on the ball's real flight.

const timeout = 90_000;
const link = { latencyMilliseconds: 150, jitterMilliseconds: 20 };

let room: TestRoom | undefined;
afterEach(() => room?.close());

/** Each point event the room emitted, as the room's own step read it. */
const heardPoints: unknown[] = [];
const pointLog = definePlugin(() => ({
    name: "point-log",
    systems: [
        defineSystem({
            name: "logPoints",
            phase: Phase.Rules,
            run: (step: AuthoritativeStep) => {
                for (const { record } of readEvents(step, PointScoredEvent))
                    heardPoints.push(record);
            },
        }),
    ],
}));

/** The point event the room emitted last, as the match's record must
 *  match it. */
function expectEventLikeRecord(record: ReturnType<typeof readMatch>) {
    expect(heardPoints.at(-1)).toEqual({
        side: record?.pointSide,
        reason: record?.pointReason,
        x: record?.pointX,
        z: record?.pointZ,
        y: record?.pointY,
        speed: record?.pointSpeed,
        scorerPlayerId: record?.pointScorerPlayerId,
        effectKey: record?.pointEffectKey,
    });
}

it(
    "plays a point from the serve: the timeout lob lands on blue's floor, orange scores, the cars go back to their spots and orange serves again",
    async () => {
        heardPoints.length = 0;
        room = await startPracticeRoom({
            game,
            scene: Court,
            seed: 1,
            testPlugins: [pointLog()],
        });
        const started = room;
        const ada = await started.joinPage({ name: "Ada", link, seed: 1 });
        await started.play(1);
        await started.runAuthoritativeSystem((step) => {
            expect(startMatch(step, { first: Side.Orange })).toBe(true);
            //  A second start is refused while the match is on.
            expect(startMatch(step)).toBe(false);
        });

        //  Ada's car and three idle cars, Ada serving for orange.
        const seated = readSeatedCars(started.world);
        expect(seated).toHaveLength(4);
        const [adaCar] = readControlled(started.world, ada.player, CarTrait);
        if (!adaCar) throw new Error("Ada has no car.");
        expect(seated.find((each) => each.car === adaCar)).toMatchObject({
            side: Side.Orange,
            seat: 0,
            isFiller: false,
        });
        expect(seated.filter((each) => each.isFiller)).toHaveLength(3);
        const ball = findBall(started.world);
        if (!ball) throw new Error("No ball.");
        expect(readTrait(ball, RallyTrait)?.server).toBe(adaCar);
        expect(readMatch(started.world)?.phase).toBe(MatchPhase.Countdown);

        //  The countdown and the serve clock run out, and the room lobs.
        const { serveClockSeconds } = tuningDefaults;
        const firstCount = readCountdownSeconds(noPoints, tuningDefaults);
        await started.play(firstCount + serveClockSeconds + 0.5);
        expect(readTrait(ball, RallyTrait)?.phase).toBe(RallyPhase.Rally);
        //  The lob starts Ada's re-touch gap as the room's grant, which her
        //  page takes as the room's word and corrects nothing for.
        expect(
            ada.corrections.fields.filter((field) =>
                field.endsWith(".touchReadyAtSeconds"),
            ),
        ).toEqual([]);
        const landedAt = readLandingSeconds(started.world, ball);

        //  A blue idle car knocked off its spot mid-rally, away from the
        //  ball's path.
        const blueCar = seated.find(
            (each) => each.side === Side.Blue && each.seat === 0,
        )?.car;
        if (!blueCar) throw new Error("No blue car in seat 0.");
        await started.runAuthoritativeSystem((step) =>
            resetCar(step, blueCar, { x: 25, z: 14, yaw: 0 }),
        );

        await playUntil(
            started,
            () => readMatch(started.world)?.phase === MatchPhase.Point,
            6,
        );
        const scored = readMatch(started.world);
        expect(scored).toMatchObject({
            phase: MatchPhase.Point,
            orange: 1,
            blue: 0,
            pointSide: Side.Orange,
            servingSide: Side.Orange,
        });
        expect(scored?.pointX).toBeGreaterThan(0);
        //  The lob is the server's touch, as the referee counts it: Ada's
        //  point, and no ace, as the room struck it.
        const matchEntity = findMatchEntity(started.world);
        const stats = matchEntity && readTrait(matchEntity, MatchStatsTrait);
        const adaRow = stats?.names.indexOf("Ada") ?? -1;
        expect(stats?.points[adaRow]).toBe(1);
        expect(stats?.aces[adaRow]).toBe(0);
        expect(readTrait(ball, RallyTrait)?.phase).toBe(RallyPhase.Dead);
        //  Scored a tick after the landing's own: the Input of that next
        //  tick resolves the contacts of the interval the ball landed in,
        //  so a save before the floor could still have won.
        const tickSeconds = await readTickSeconds(started);
        expect(scored?.phaseAtSeconds).toBeGreaterThanOrEqual(
            landedAt + tickSeconds - 1e-9,
        );
        //  The point's mark: the ball's centre on the sand, and the speed it
        //  came down at, which a landed flight no longer keeps.
        const radius = readTrait(ball, BallTrait)?.radius ?? 0;
        expect(Math.abs((scored?.pointY ?? 0) - radius)).toBeLessThan(0.1);
        expect(scored?.pointSpeed).toBeGreaterThan(3);
        //  The dead ball hops off the sand rather than standing frozen, and
        //  rests before the serve holds it.
        const flownNow = () =>
            readFlight(started.world, ball, {
                atSeconds: readGameSeconds(started.world),
            });
        await playUntil(
            started,
            () => (flownNow()?.position.y ?? 0) > radius + 0.05,
            1,
        );
        const hopped = readTrait(ball, FlightTrait);
        expect(hopped?.held).toBe(false);
        expect(hopped?.velocity.y).toBeGreaterThan(0);
        await playUntil(
            started,
            () => flownNow()?.landedAtSeconds != null,
            tuningDefaults.betweenPointsSeconds - 1,
        );
        expect(flownNow()?.isHeld).toBe(false);
        expect(readMatch(started.world)?.phase).toBe(MatchPhase.Point);
        //  The page reads the same mark, as the stream rounds it.
        const pageScored = findMatchEntity(ada.world);
        const pageMark = pageScored && readTrait(pageScored, MatchTrait);
        expect(pageMark?.pointY).toBeCloseTo(scored?.pointY ?? -1, 3);
        expect(pageMark?.pointSpeed).toBeCloseTo(scored?.pointSpeed ?? -1, 3);
        expect(pageMark?.pointScorerPlayerId).toBe(scored?.pointScorerPlayerId);
        expect(pageMark?.pointScorerName).toBe("Ada");
        expect(pageMark?.pointEffectKey).toBe(scored?.pointEffectKey);
        //  The point credits Ada, who is still here, and plays the stock
        //  effect while none is sold.
        expect(scored).toMatchObject({
            pointScorerPlayerId: readRowPlayer(stats?.ids[adaRow] ?? ""),
            pointScorerName: "Ada",
            pointEffectKey: "",
        });
        expect(scored?.pointScorerPlayerId).not.toBe("");
        expectEventLikeRecord(scored);

        //  The flash, then every car on its spot and the ball held for
        //  orange's serve again.
        await playUntil(
            started,
            () => readMatch(started.world)?.phase !== MatchPhase.Point,
            tuningDefaults.betweenPointsSeconds + 0.5,
        );
        expect(readMatch(started.world)?.phase).toBe(MatchPhase.Countdown);
        const match = readMatch(started.world);
        if (!match) throw new Error("No match.");
        for (const { car, side, seat } of readSeatedCars(started.world)) {
            const spot = readSeatSpot(tuningDefaults, {
                order: match,
                side,
                seat,
                lastPointZ: match.pointZ,
            });
            const at = readTrait(car, TransformTrait)?.position;
            expect(at?.x).toBeCloseTo(spot.x, 3);
            expect(at?.z).toBeCloseTo(spot.z, 3);
            //  At rest along the floor: the ride settles a tick after the
            //  reset.
            const velocity = readTrait(car, CarTrait)?.velocity;
            expect(Math.abs(velocity?.x ?? 1)).toBeLessThan(0.01);
            expect(Math.abs(velocity?.z ?? 1)).toBeLessThan(0.01);
        }
        const held = readFlight(started.world, ball, {
            atSeconds: await readRoomSeconds(started),
        });
        expect(held?.isHeld).toBe(true);
        expect(held?.position.x).toBeCloseTo(tuningDefaults.serveBallX, 3);
        expect(held?.position.y).toBeCloseTo(
            Math.max(tuningDefaults.serveBallHeight, tuningDefaults.ballRadius),
            3,
        );

        await started.play(tuningDefaults.countdownSeconds + 0.5);
        expect(readTrait(ball, RallyTrait)?.phase).toBe(RallyPhase.Serving);
        //  The page reads the same score and the serve.
        const pageMatch = findMatchEntity(ada.world);
        expect(pageMatch && readTrait(pageMatch, MatchTrait)).toMatchObject({
            orange: 1,
            blue: 0,
            phase: MatchPhase.Playing,
        });
        const pageBall = findBall(ada.world);
        expect(pageBall && readTrait(pageBall, RallyTrait)?.phase).toBe(
            RallyPhase.Serving,
        );
    },
    timeout,
);

it(
    "names a bot's point by the bot's name alone and credits it to no player, even beside a player of the same name, and clears the name with the credit for the next match",
    async () => {
        room = await startPracticeRoom({ game, scene: Court, seed: 1 });
        const started = room;
        //  A player who typed the bot's own tag, beside the bot it copies.
        const kai = await started.joinPage({
            name: "Kai (bot)",
            link,
            seed: 1,
        });
        await started.play(0.5);
        await started.runAuthoritativeSystem((step) => {
            addBot(step, { role: BotRole.Partner, sign: 1 });
        });
        await started.play(0.5);
        await started.runAuthoritativeSystem((step) => {
            expect(startMatch(step, { first: Side.Blue })).toBe(true);
        });
        const cars = readSeatedCars(started.world);
        const [kaiCar] = readControlled(started.world, kai.player, CarTrait);
        const botCar = cars.find(
            (each) => !each.isFiller && each.car !== kaiCar,
        )?.car;
        if (!kaiCar || !botCar) throw new Error("A car is missing.");
        //  The match strips the tag from the bot's name, not the player's.
        expect(readCarMatchName(started.world, botCar)).toBe("Kai");
        expect(readCarMatchName(started.world, kaiCar)).toBe("Kai (bot)");

        //  The bot serves for blue and plays the point out.
        await playUntil(
            started,
            () => readMatch(started.world)?.phase === MatchPhase.Point,
            20,
        );
        //  Named as the match shows the bot, while the credit and the
        //  effect read the player id alone: a bot's, so no player's.
        expect(readMatch(started.world)).toMatchObject({
            pointSide: Side.Blue,
            pointReason: PointReason.BallDown,
            pointScorerPlayerId: "",
            pointScorerName: "Kai",
            pointEffectKey: "",
        });
        await playUntil(
            started,
            () => readMatch(kai.world)?.pointScorerName === "Kai",
            1,
        );
        //  A new match names no scorer.
        await started.runAuthoritativeSystem((step) => {
            endMatch(step);
            expect(startMatch(step, { first: Side.Blue })).toBe(true);
        });
        expect(readMatch(started.world)).toMatchObject({
            pointScorerPlayerId: "",
            pointScorerName: "",
        });
    },
    timeout,
);

it(
    "names no scorer where the winning side's drivers never touched the ball",
    async () => {
        room = await startPracticeRoom({ game, scene: Court, seed: 1 });
        const started = room;
        const ada = await started.joinPage({ name: "Ada", link, seed: 1 });
        await started.play(1);
        await started.runAuthoritativeSystem((step) => {
            expect(startMatch(step, { first: Side.Blue })).toBe(true);
        });
        //  Ada's car off the lob's path: a blue idle car serves, and its
        //  lob lands on orange's floor untouched.
        const [adaCar] = readControlled(started.world, ada.player, CarTrait);
        if (!adaCar) throw new Error("Ada has no car.");
        await started.runAuthoritativeSystem((step) =>
            resetCar(step, adaCar, { x: -25, z: 14, yaw: 0 }),
        );
        await advancePhase(started, MatchPhase.Countdown);
        await playUntil(
            started,
            () => readMatch(started.world)?.phase === MatchPhase.Point,
            8,
        );
        expect(readMatch(started.world)).toMatchObject({
            pointSide: Side.Blue,
            pointReason: PointReason.BallDown,
            pointScorerPlayerId: "",
            pointScorerName: "",
        });
    },
    timeout,
);

/** A match on the court with three people, Ada and Cy orange and Bo
 *  blue, orange serving and the ball held, with `tuning` written first.
 *  Answers the ball, the server's and the partner's pages, and a drive
 *  that jumps a page's car into the held ball as a serve is struck. */
async function openServe(tuning: Partial<Tuning> = {}) {
    room = await startPracticeRoom({ game, scene: Court, seed: 1 });
    const started = room;
    //  Seats alternate by join order: Ada and Cy orange, Bo blue.
    const pages = [];
    for (const [index, name] of ["Ada", "Bo", "Cy"].entries()) {
        pages.push(await started.joinPage({ name, link, seed: index + 1 }));
        await started.play(0.5);
    }
    await started.runAuthoritativeSystem((step) => {
        const record = findTuningEntity(step.world);
        if (!record) throw new Error("No tuning record.");
        setTrait(step, record, TuningTrait, tuning);
        expect(startMatch(step, { first: Side.Orange })).toBe(true);
    });
    await playUntil(
        started,
        () => readMatch(started.world)?.phase === MatchPhase.Playing,
        readCountdownSeconds(noPoints, tuningDefaults) + 1,
    );
    const ball = findBall(started.world);
    if (!ball) throw new Error("No ball.");
    const server = readTrait(ball, RallyTrait)?.server;
    const carOf = (page: TestPage) =>
        readControlled(started.world, page.player, CarTrait)[0];
    const serverPage = pages.find((page) => carOf(page) === server);
    const partnerPage = pages.find(
        (page) =>
            page !== serverPage &&
            readSeatedCars(started.world).find(
                (each) => each.car === carOf(page),
            )?.side === Side.Orange,
    );
    if (!serverPage || !partnerPage) throw new Error("No orange pair.");

    //  A player's car driven at the held ball from 10 m short of it and
    //  jumped into it 3 m short, as a serve is struck.
    const jumpIntoBall = async (page: TestPage) => {
        const car = carOf(page);
        if (!car) throw new Error("No car.");
        const ballX = tuningDefaults.serveBallX;
        await started.runAuthoritativeSystem((step) =>
            resetCar(step, car, {
                x: ballX - 10,
                z: 0,
                yaw: facingBlueYaw,
            }),
        );
        holdInput(page, driving.inputs.throttle, 1);
        let jumpedAt = -1;
        for (let tick = 0; tick < 180; tick++) {
            const x = readTrait(car, TransformTrait)?.position.x ?? 0;
            if (jumpedAt < 0 && x >= ballX - 3) jumpedAt = tick;
            holdInput(
                page,
                driving.inputs.jump,
                jumpedAt >= 0 && tick - jumpedAt < 18,
            );
            await started.play(1 / 60);
            if (x > ballX + 3) break;
        }
        holdInput(page, driving.inputs.throttle, 0);
        holdInput(page, driving.inputs.jump, false);
        await started.runAuthoritativeSystem((step) =>
            resetCar(step, car, { x: -8, z: 10, yaw: 0 }),
        );
    };

    return { started, ball, serverPage, partnerPage, jumpIntoBall };
}

it(
    "lets only the server release the held serve, and raises the server's weak touch over the net wall",
    async () => {
        const { started, ball, serverPage, partnerPage, jumpIntoBall } =
            await openServe();
        //  The partner passes through the held ball: it stays held and
        //  never launches. The server's same drive below releases it, so
        //  this path reaches the ball.
        const launches = readTrait(ball, FlightTrait)?.launches;
        await jumpIntoBall(partnerPage);
        expect(readTrait(ball, RallyTrait)?.phase).toBe(RallyPhase.Serving);
        expect(readTrait(ball, FlightTrait)?.launches).toBe(launches);

        //  The server's drive releases it, and its weak touch is raised to
        //  land past the net wall.
        await jumpIntoBall(serverPage);
        expect(readTrait(ball, RallyTrait)?.phase).not.toBe(RallyPhase.Serving);
        await playUntil(
            started,
            () => readMatch(started.world)?.phase === MatchPhase.Point,
            8,
        );
        const scored = readMatch(started.world);
        expect(scored).toMatchObject({ orange: 1, pointSide: Side.Orange });
        expect(scored?.pointX).toBeGreaterThan(0);
    },
    timeout,
);

/** Metres across from the held serve's centre to a car's centre beside
 *  it: clear of the car's side, inside the clean reach. */
const besideHeldBall = tuningDefaults.ballRadius + 0.7;
const toss = { setCleanReach: 1, setReach: 1.5 };

/** The room's referee record. */
function readReferee(started: TestRoom) {
    const match = findMatchEntity(started.world);
    const record = match && readTrait(match, RefereeTrait);
    if (!record) throw new Error("No referee.");
    return record;
}

/** `page` presses the set on the ball it sees, and the room plays on
 *  until the answer is back. */
function pressSetOn(started: TestRoom, page: TestPage) {
    const pageBall = findBall(page.world);
    const [car] = readControlled(started.world, page.player, CarTrait);
    const pageCar = car && page.findPageEntity(car);
    if (!pageBall || !pageCar) throw new Error("No page ball or car.");
    return started.playUntil(
        sendCommand(
            page.world,
            balls.commands.set,
            { ball: pageBall },
            { entity: pageCar },
        ),
        { maxSeconds: 2 },
    );
}

it(
    "lets only the server set the held serve, keeps the serve its own on its clock, and counts its next hit as the serve and the side's first touch",
    async () => {
        const { started, ball, serverPage, partnerPage } =
            await openServe(toss);
        const carOf = (page: TestPage) => {
            const [car] = readControlled(started.world, page.player, CarTrait);
            if (!car) throw new Error("No car.");
            return car;
        };
        const [server, partner] = [carOf(serverPage), carOf(partnerPage)];
        const hold = readFlight(started.world, ball, {
            atSeconds: readGameSeconds(started.world),
        })?.position.clone();
        if (!hold) throw new Error("No held ball.");
        const besideHold = (car: Entity) =>
            started.runAuthoritativeSystem((step) =>
                resetCar(step, car, {
                    x: hold.x,
                    z: hold.z + besideHeldBall,
                    yaw: facingBlueYaw,
                }),
            );
        const moveAway = (car: Entity) =>
            started.runAuthoritativeSystem((step) =>
                resetCar(step, car, { x: hold.x - 8, z: -12, yaw: 0 }),
            );
        const readyOf = (car: Entity) =>
            readTrait(car, CarTrait)?.setReadyAtSeconds;

        //  The partner beside the held ball: refused, at no cost, and the
        //  ball stays held.
        await besideHold(partner);
        await started.play(0.3);
        const partnerReady = readyOf(partner);
        const launches = readTrait(ball, FlightTrait)?.launches ?? 0;
        expect(await pressSetOn(started, partnerPage)).toMatchObject({
            status: CommandStatus.Refused,
            reason: SetRefusal.HeldServe,
        });
        expect(readyOf(partner)).toBe(partnerReady);
        expect(readTrait(ball, FlightTrait)?.launches).toBe(launches);
        await moveAway(partner);

        //  The server beside it sets it: the ball rises, and the serve
        //  stays the server's on the clock it started.
        await besideHold(server);
        await started.play(0.3);
        const serving = { ...readTrait(ball, RallyTrait) };
        const referee = { ...readReferee(started) };
        expect(await pressSetOn(started, serverPage)).toMatchObject({
            status: CommandStatus.Accepted,
        });
        expect(readTrait(ball, FlightTrait)?.launches).toBe(launches + 1);
        expect(
            readFlight(started.world, ball, {
                atSeconds: readGameSeconds(started.world),
            })?.isHeld,
        ).toBe(false);
        expect(readTrait(ball, RallyTrait)).toMatchObject({
            phase: RallyPhase.Serving,
            phaseAtSeconds: serving.phaseAtSeconds,
            server,
        });
        expect(readReferee(started)).toEqual(referee);
        expect(isSideSetSpent(ball, Side.Orange)).toBe(true);
        //  The server's page guessed the same set.
        await started.play(0.3);
        const pageBall = findBall(serverPage.world);
        if (!pageBall) throw new Error("No page ball.");
        expect(readTrait(pageBall, FlightTrait)?.launches).toBe(
            readTrait(ball, FlightTrait)?.launches,
        );
        expect(
            readFlight(serverPage.world, pageBall, {
                atSeconds: readGameSeconds(serverPage.world),
            })?.isHeld,
        ).toBe(false);

        //  The partner may not take the set ball either, at no cost.
        await started.runAuthoritativeSystem((step) => {
            const at = readFlight(step, ball)?.position;
            if (at)
                resetCar(step, partner, {
                    x: at.x,
                    z: at.z - besideHeldBall,
                    yaw: facingBlueYaw,
                });
        });
        await started.play(0.1);
        const partnerAgain = readyOf(partner);
        expect(await pressSetOn(started, partnerPage)).toMatchObject({
            status: CommandStatus.Refused,
            reason: SetRefusal.HeldServe,
        });
        expect(readyOf(partner)).toBe(partnerAgain);
        await moveAway(partner);

        //  The server meets the ball as it falls: its serve, counted as
        //  the side's first touch, with the side's set still spent until
        //  the serve crosses.
        await started.runAuthoritativeSystem((step) =>
            resetCar(step, server, { x: hold.x - 8, z: 12, yaw: 0 }),
        );
        await playUntil(
            started,
            () => {
                const flown = readFlight(started.world, ball, {
                    atSeconds: readGameSeconds(started.world),
                });
                return (
                    flown !== null &&
                    flown.velocity.y < 0 &&
                    flown.position.y < 4.5
                );
            },
            5,
        );
        await started.runAuthoritativeSystem((step) => {
            const at = readFlight(step, ball)?.position;
            if (at)
                resetCar(step, server, {
                    x: at.x,
                    z: at.z,
                    yaw: facingBlueYaw,
                });
        });
        await playUntil(
            started,
            () => readTrait(ball, RallyTrait)?.phase !== RallyPhase.Serving,
            2,
        );
        expect(readTrait(ball, RallyTrait)?.phase).toBe(RallyPhase.Rally);
        expect(readReferee(started)).toMatchObject({
            touches: 1,
            countSide: Side.Orange,
            toucher: server,
            isServe: true,
        });
        expect(isSideSetSpent(ball, Side.Orange)).toBe(true);
        await playUntil(
            started,
            () => (readTrait(ball, RallyTrait)?.crossings ?? 0) > 0,
            4,
        );
        expect(isSideSetSpent(ball, Side.Orange)).toBe(false);
    },
    timeout,
);

it(
    "holds a dropped toss again at the serve spot at once, on the same serve clock and spend, with no point, and the room's lob still serves on time",
    async () => {
        const { started, ball, serverPage } = await openServe(toss);
        const [server] = readControlled(
            started.world,
            serverPage.player,
            CarTrait,
        );
        if (!server) throw new Error("No car.");
        const hold = readFlight(started.world, ball, {
            atSeconds: readGameSeconds(started.world),
        })?.position.clone();
        if (!hold) throw new Error("No held ball.");
        await started.runAuthoritativeSystem((step) =>
            resetCar(step, server, {
                x: hold.x,
                z: hold.z + besideHeldBall,
                yaw: facingBlueYaw,
            }),
        );
        await started.play(0.3);
        const serving = { ...readTrait(ball, RallyTrait) };
        const referee = { ...readReferee(started) };
        const scored = readMatch(started.world);
        expect(await pressSetOn(started, serverPage)).toMatchObject({
            status: CommandStatus.Accepted,
        });
        //  The server drives off and lets the toss fall to the sand. The
        //  test's reset gives the car a fresh record, so its cooldown is
        //  read after it.
        await started.runAuthoritativeSystem((step) =>
            resetCar(step, server, { x: hold.x - 8, z: -12, yaw: 0 }),
        );
        const setReady = readTrait(server, CarTrait)?.setReadyAtSeconds;
        await playUntil(
            started,
            () => {
                const flown = readFlight(started.world, ball, {
                    atSeconds: readGameSeconds(started.world),
                });
                return (
                    flown !== null &&
                    (flown.isHeld || flown.landedAtSeconds !== null)
                );
            },
            4,
        );
        await started.play(2 / 60);
        const servedBy =
            (serving.phaseAtSeconds ?? 0) + tuningDefaults.serveClockSeconds;
        expect(await readRoomSeconds(started)).toBeLessThan(servedBy - 1);

        //  Held again where the serve waits, with nothing else moved.
        const held = readFlight(started.world, ball, {
            atSeconds: readGameSeconds(started.world),
        });
        expect(held?.isHeld).toBe(true);
        expect(held?.position.distanceTo(hold)).toBeLessThan(0.01);
        expect(readTrait(ball, RallyTrait)).toMatchObject({
            phase: RallyPhase.Serving,
            phaseAtSeconds: serving.phaseAtSeconds,
            server,
        });
        expect(readReferee(started)).toEqual(referee);
        expect(readMatch(started.world)).toMatchObject({
            phase: MatchPhase.Playing,
            orange: scored?.orange,
            blue: scored?.blue,
        });
        expect(readTrait(server, CarTrait)?.setReadyAtSeconds).toBe(setReady);
        expect(isSideSetSpent(ball, Side.Orange)).toBe(true);
        //  The server's page sees the same held ball, not its own fall.
        await started.play(0.5);
        const pageBall = findBall(serverPage.world);
        if (!pageBall) throw new Error("No page ball.");
        const pageHeld = readFlight(serverPage.world, pageBall, {
            atSeconds: readGameSeconds(serverPage.world),
        });
        expect(pageHeld?.isHeld).toBe(true);
        expect(pageHeld?.position.distanceTo(hold)).toBeLessThan(0.01);

        //  The serve clock it started with still runs out into the room's
        //  lob, the server's serve.
        await playUntil(
            started,
            () => readTrait(ball, RallyTrait)?.phase !== RallyPhase.Serving,
            tuningDefaults.serveClockSeconds,
        );
        expect(readTrait(ball, RallyTrait)?.phase).toBe(RallyPhase.Rally);
        expect(await readRoomSeconds(started)).toBeCloseTo(servedBy, 0);
        expect(readReferee(started)).toMatchObject({
            touches: 1,
            toucher: server,
            isServe: true,
        });
        expect(isSideSetSpent(ball, Side.Orange)).toBe(true);
    },
    timeout,
);

it(
    "refuses the match commands from a page the platform has not confirmed as the game's creator",
    async () => {
        //  A test room's page holds no creator claim, as a player's page
        //  in a hosted room holds none. A development room trusts its
        //  pages as the creator's, which the engine's own room tests show.
        room = await startPracticeRoom({ game, scene: Court, seed: 1 });
        const started = room;
        const ada = await started.joinPage({ name: "Ada", link, seed: 1 });
        await started.play(0.5);
        for (const command of [
            rallies.commands.startMatch,
            rallies.commands.endMatch,
        ])
            expect(
                await started.playUntil(sendCommand(ada.world, command, {})),
            ).toMatchObject({ status: "refused", reason: "not-creator" });
        expect(readMatch(started.world)?.phase).toBe(MatchPhase.Off);
    },
    timeout,
);

it(
    "seats a second player on the side with fewer players, and gives a vacated server's seat the serve",
    async () => {
        room = await startPracticeRoom({ game, scene: Court, seed: 1 });
        const started = room;
        const ada = await started.joinPage({ name: "Ada", link, seed: 1 });
        await started.play(0.5);
        await started.runAuthoritativeSystem((step) => {
            expect(startMatch(step, { first: Side.Orange })).toBe(true);
        });
        const bob = await started.joinPage({ name: "Bob", link, seed: 2 });
        await started.play(0.5);
        const [bobCar] = readControlled(started.world, bob.player, CarTrait);
        expect(
            readSeatedCars(started.world).find((each) => each.car === bobCar),
        ).toMatchObject({ side: Side.Blue, isFiller: false });
        expect(readSeatedCars(started.world)).toHaveLength(4);

        //  Ada, orange's server, leaves before the serve: an idle car
        //  takes her seat and the serve.
        await ada.leave();
        await started.play(0.5);
        const ball = findBall(started.world);
        if (!ball) throw new Error("No ball.");
        const seat = readSeatedCars(started.world).find(
            (each) => each.side === Side.Orange && each.seat === 0,
        );
        expect(seat?.isFiller).toBe(true);
        expect(readTrait(ball, RallyTrait)?.server).toBe(seat?.car);
    },
    timeout,
);

it(
    "serves the timeout lob for the car that took the server's seat when the server's car leaves on the tick before",
    async () => {
        room = await startPracticeRoom({ game, scene: Court, seed: 1 });
        const started = room;
        await started.play(0.5);
        await started.runAuthoritativeSystem((step) => {
            expect(startMatch(step, { first: Side.Orange })).toBe(true);
        });
        const ball = findBall(started.world);
        if (!ball) throw new Error("No ball.");
        await playUntil(
            started,
            () => readTrait(ball, RallyTrait)?.phase === RallyPhase.Serving,
            readCountdownSeconds(noPoints, tuningDefaults) + 1,
        );
        //  Each tick, after its rules: on the last tick before the serve
        //  clock runs out, the server's car goes.
        let gone: Entity | null = null;
        while (!gone)
            gone = await started.runAuthoritativeSystem((step) => {
                const rally = readTrait(ball, RallyTrait);
                if (rally?.phase !== RallyPhase.Serving)
                    throw new Error("The serve went before the server left.");
                const next =
                    readSecondsSince(step, rally.phaseAtSeconds) +
                    step.deltaSeconds;
                if (next < tuningDefaults.serveClockSeconds - 1e-6) return null;
                const server = rally.server;
                if (!server) throw new Error("No server.");
                destroy(step, server);
                return server;
            });
        await started.play(0.2);
        const rally = readTrait(ball, RallyTrait);
        const seat = readSeatedCars(started.world).find(
            (each) => each.side === Side.Orange && each.seat === 0,
        );
        expect(rally?.phase).toBe(RallyPhase.Rally);
        expect(seat?.car).not.toBe(gone);
        expect(rally?.lastToucher).toBe(seat?.car);
    },
    timeout,
);

/** The game seconds the ball's flight lands at, read ahead on its rails. */
function readLandingSeconds(world: TestRoom["world"], ball: Entity) {
    const launch = readTrait(ball, FlightTrait);
    if (!launch) throw new Error("The ball has no flight.");
    for (let tick = 0; tick < 60 * 20; tick++) {
        const flown = readFlight(world, ball, {
            atSeconds: launch.atSeconds + tick / 60,
        });
        if (flown?.landedAtSeconds != null) return flown.landedAtSeconds;
    }
    throw new Error("The ball never lands.");
}

/** The room's tick, in seconds. */
async function readTickSeconds(started: TestRoom) {
    return started.runAuthoritativeSystem((step) => step.deltaSeconds);
}

/** Plays a tenth of a second at a time until `isDone` holds, failing after
 *  `mostSeconds`. */
async function playUntil(
    started: TestRoom,
    isDone: () => boolean,
    mostSeconds: number,
) {
    for (let played = 0; played < mostSeconds; played += 0.1) {
        if (isDone()) return;
        await started.play(0.1);
    }
    expect(isDone()).toBe(true);
}

/** The room's game seconds now. */
async function readRoomSeconds(started: TestRoom) {
    let seconds = 0;
    await started.runAuthoritativeSystem((step) => {
        seconds = readGameSeconds(step);
    });
    return seconds;
}

it(
    "launches a capped serve once while the server drives on through it",
    async () => {
        //  A serve cap under the car's speed, and no raise: the launch
        //  leaves slower than the car that struck it.
        const { ball, serverPage, jumpIntoBall } = await openServe({
            // At 1.25 m this slow serve is dead by the end of the drive.
            ballRadius: 1.15,
            serveSpeedCap: 1,
            serveRaise: 0,
        });
        const launches = readTrait(ball, FlightTrait)?.launches ?? 0;
        await jumpIntoBall(serverPage);
        //  One launch, still at the cap, though the car drove on through.
        expect(readTrait(ball, RallyTrait)?.phase).toBe(RallyPhase.Rally);
        expect(readTrait(ball, FlightTrait)?.launches).toBe(launches + 1);
        const launch = readTrait(ball, FlightTrait);
        expect(launch?.velocity.length()).toBeLessThanOrEqual(1 + 1e-3);
    },
    timeout,
);

it(
    "calls a point in the air and leaves the ball flying dead, its mark where the ball stood and at the speed it flew",
    async () => {
        heardPoints.length = 0;
        room = await startPracticeRoom({
            game,
            scene: Court,
            seed: 1,
            testPlugins: [pointLog()],
        });
        const started = room;
        await started.joinPage({ name: "Ada", link, seed: 1 });
        await started.play(1);
        //  A one-second side clock, so a ball kept high over blue's half
        //  runs it out before it comes down.
        await started.runAuthoritativeSystem((step) => {
            const record = findTuningEntity(step.world);
            if (!record) throw new Error("No tuning record.");
            setTrait(step, record, TuningTrait, { sideClockSeconds: 1 });
            expect(startMatch(step, { first: Side.Orange })).toBe(true);
        });
        await advancePhase(started, MatchPhase.Countdown);
        const ball = findBall(started.world);
        if (!ball) throw new Error("No ball.");
        expect(readTrait(ball, RallyTrait)?.phase).toBe(RallyPhase.Rally);
        //  Straight up over blue's half, about 3.3 s in the air.
        await started.runAuthoritativeSystem((step) =>
            launchBall(step, {
                position: { x: 6, y: 3, z: 0 },
                velocity: { x: 0, y: 16, z: 0 },
            }),
        );
        await playUntil(
            started,
            () => readMatch(started.world)?.phase === MatchPhase.Point,
            2.5,
        );
        const scored = readMatch(started.world);
        expect(scored).toMatchObject({
            phase: MatchPhase.Point,
            pointSide: Side.Orange,
            pointReason: PointReason.OutOfTime,
        });
        //  Called with the ball high in the air, rising or falling slower
        //  than it left: the mark is where it stood and how fast it flew.
        const radius = readTrait(ball, BallTrait)?.radius ?? 0;
        expect(scored?.pointY).toBeGreaterThan(radius + 3);
        expect(scored?.pointSpeed).toBeGreaterThan(0);
        expect(scored?.pointSpeed).toBeLessThan(16);
        //  The dead ball flies on, never held where the point was called.
        const flown = readFlight(started.world, ball, {
            atSeconds: readGameSeconds(started.world),
        });
        expect(flown?.isHeld).toBe(false);
        expect(flown?.landedAtSeconds).toBeNull();
        expect(Math.abs(flown?.velocity.y ?? 0)).toBeGreaterThan(0);
        expect(readTrait(ball, RallyTrait)?.phase).toBe(RallyPhase.Dead);
        //  The serve's lob counts as Ada's touch, so the point credits her,
        //  and the stock effect plays.
        const matchEntity = findMatchEntity(started.world);
        const stats = matchEntity && readTrait(matchEntity, MatchStatsTrait);
        const adaRow = stats?.names.indexOf("Ada") ?? -1;
        expect(scored).toMatchObject({
            pointScorerPlayerId: readRowPlayer(stats?.ids[adaRow] ?? ""),
            pointEffectKey: "",
        });
        expect(scored?.pointScorerPlayerId).not.toBe("");
        expectEventLikeRecord(scored);
    },
    timeout,
);

it(
    "holds the serve where the court stands, not where a staged arena edit would put it",
    async () => {
        room = await startPracticeRoom({ game, scene: Court, seed: 1 });
        const started = room;
        await started.play(0.5);
        //  A creator's edit to an arena key waits for Rebuild arena.
        await started.runAuthoritativeSystem((step) => {
            const record = findTuningEntity(step.world);
            if (!record) throw new Error("No tuning record.");
            setTrait(step, record, TuningTrait, {
                serveBallHeight: tuningDefaults.serveBallHeight + 1,
            });
        });
        await started.runAuthoritativeSystem((step) => {
            expect(startMatch(step, { first: Side.Orange })).toBe(true);
        });
        await started.play(0.5);
        const ball = findBall(started.world);
        if (!ball) throw new Error("No ball.");
        const held = readFlight(started.world, ball, {
            atSeconds: readGameSeconds(started.world),
        });
        expect(held?.isHeld).toBe(true);
        expect(held?.position.y).toBeCloseTo(
            Math.max(tuningDefaults.serveBallHeight, tuningDefaults.ballRadius),
            3,
        );
    },
    timeout,
);

it(
    "plays on short where the match fills no empty seats: no idle car, the side's one car serves, and a side left with no car loses at once",
    async () => {
        room = await startPracticeRoom({ game, scene: Court, seed: 1 });
        const started = room;
        const ada = await started.joinPage({ name: "Ada", link, seed: 1 });
        const bo = await started.joinPage({ name: "Bo", link, seed: 2 });
        await started.joinPage({ name: "Cy", link, seed: 3 });
        await started.play(1);
        await started.runAuthoritativeSystem((step) => {
            expect(
                startMatch(step, { first: Side.Blue, fillsEmptySeats: false }),
            ).toBe(true);
        });

        //  Ada and Cy on orange, Bo alone on blue, and no idle car.
        const seated = readSeatedCars(started.world);
        expect(seated).toHaveLength(3);
        expect(seated.some((each) => each.isFiller)).toBe(false);
        const [adaCar] = readControlled(started.world, ada.player, CarTrait);
        const [boCar] = readControlled(started.world, bo.player, CarTrait);
        if (!adaCar || !boCar) throw new Error("A car is missing.");
        expect(seated.find((each) => each.car === boCar)?.side).toBe(Side.Blue);
        //  Blue's first server sits in its empty seat, so Bo serves.
        const ball = findBall(started.world);
        if (!ball) throw new Error("No ball.");
        expect(readTrait(ball, RallyTrait)?.server).toBe(boCar);

        //  Blue's one car gone: orange wins, with the score as it stood.
        await started.runAuthoritativeSystem((step) => destroy(step, boCar));
        await started.play(0.25);
        expect(readMatch(started.world)).toMatchObject({
            phase: MatchPhase.Over,
            winner: Side.Orange,
            isForfeit: true,
            orange: 0,
            blue: 0,
        });
        expect(readSeatedCars(started.world)).toHaveLength(2);
        expect(readTrait(ball, RallyTrait)?.phase).toBe(RallyPhase.Dead);
        expect(seated.find((each) => each.car === adaCar)?.side).toBe(
            Side.Orange,
        );
    },
    timeout,
);

it(
    "places the winners on their marks at the verdict after a forfeit",
    async () => {
        room = await startPracticeRoom({ game, scene: Court, seed: 1 });
        const started = room;
        const ada = await started.joinPage({ name: "Ada", link, seed: 1 });
        const bo = await started.joinPage({ name: "Bo", link, seed: 2 });
        await started.play(1);
        await started.runAuthoritativeSystem((step) => {
            expect(
                startMatch(step, { first: Side.Blue, fillsEmptySeats: false }),
            ).toBe(true);
        });
        const [adaCar] = readControlled(started.world, ada.player, CarTrait);
        const [boCar] = readControlled(started.world, bo.player, CarTrait);
        if (!adaCar || !boCar) throw new Error("A car is missing.");
        const seat = readSeatedCars(started.world).find(
            (each) => each.car === adaCar,
        )?.seat;
        //  Ada is Orange's one car, so its best player's: the near car.
        const spot = readCelebrationSpot(
            tuningDefaults,
            Side.Orange,
            seat ?? 0,
            undefined,
            seat ?? 0,
        );
        const fromSpot = () => {
            const at = readTrait(adaCar, TransformTrait)?.position;
            return Math.hypot((at?.x ?? 0) - spot.x, (at?.z ?? 0) - spot.z);
        };
        const before = fromSpot();
        expect(before).toBeGreaterThan(1);

        //  Blue's one car gone, Ada takes her mark at the verdict.
        await started.runAuthoritativeSystem((step) => destroy(step, boCar));
        await started.play(0.25);
        expect(readMatch(started.world)?.phase).toBe(MatchPhase.Over);
        expect(readMatch(started.world)?.lineUpAtSeconds).toBe(
            readMatch(started.world)?.phaseAtSeconds,
        );
        expect(fromSpot()).toBeLessThan(0.3);
    },
    timeout,
);

it(
    "lets the teammate serve where a short match's server waits in the rejoin hold",
    async () => {
        room = await startPracticeRoom({ game, scene: Court, seed: 1 });
        const started = room;
        const pages = [
            await started.joinPage({ name: "Ada", link, seed: 1 }),
            await started.joinPage({ name: "Bo", link, seed: 2 }),
            await started.joinPage({ name: "Cy", link, seed: 3 }),
            await started.joinPage({ name: "Dee", link, seed: 4 }),
        ];
        await started.play(1);
        await started.runAuthoritativeSystem((step) => {
            expect(
                startMatch(step, { first: Side.Blue, fillsEmptySeats: false }),
            ).toBe(true);
        });
        const ball = findBall(started.world);
        if (!ball) throw new Error("No ball.");
        //  Blue's first server, and the teammate beside it.
        const server = readTrait(ball, RallyTrait)?.server;
        const blue = readSeatedCars(started.world).filter(
            (each) => each.side === Side.Blue,
        );
        const mate = blue.find((each) => each.car !== server)?.car;
        const held = pages.find((page) =>
            readControlled(started.world, page.player, CarTrait).includes(
                server as Entity,
            ),
        );
        if (!server || !mate || !held) throw new Error("A car is missing.");
        expect(blue).toHaveLength(2);

        //  The server's car keeps its seat through the hold, and the
        //  teammate serves.
        await held.drop();
        await started.playUntil(
            () =>
                readTrait(held.player, ConnectionTrait)?.state ===
                ConnectionState.Held,
        );
        await started.play(0.25);
        expect(
            readSeatedCars(started.world).some((each) => each.car === server),
        ).toBe(true);
        expect(readTrait(ball, RallyTrait)?.server).toBe(mate);
    },
    timeout,
);

it(
    "ends a short match with no winner where both sides lose their last car at once",
    async () => {
        room = await startPracticeRoom({ game, scene: Court, seed: 1 });
        const started = room;
        const ada = await started.joinPage({ name: "Ada", link, seed: 1 });
        const bo = await started.joinPage({ name: "Bo", link, seed: 2 });
        await started.play(1);
        await started.runAuthoritativeSystem((step) => {
            expect(startMatch(step, { fillsEmptySeats: false })).toBe(true);
        });
        const [adaCar] = readControlled(started.world, ada.player, CarTrait);
        const [boCar] = readControlled(started.world, bo.player, CarTrait);
        if (!adaCar || !boCar) throw new Error("A car is missing.");
        await started.runAuthoritativeSystem((step) => {
            destroy(step, adaCar);
            destroy(step, boCar);
        });
        await started.play(0.25);
        expect(readMatch(started.world)).toMatchObject({
            phase: MatchPhase.Off,
            winner: null,
        });
    },
    timeout,
);

describe("the timeout lob on the real flight", () => {
    //  Each court, the side that serves first, and whether an arc under
    //  the roof lands on the 8 m mark: on the tallest net wall under the
    //  lowest roof only an arc that lands past it clears the wall.
    const courts: [string, Partial<Tuning>, Side, boolean][] = [
        ["the default court", {}, Side.Orange, true],
        [
            "the tallest, thickest net wall under the lowest roof",
            { ballRadius: 1.15, netHeight: 6, netThickness: 1, roofHeight: 10 },
            Side.Blue,
            false,
        ],
        [
            "the shortest floor and the heaviest ball",
            { arenaLength: 32, ballGravity: 15, ballDrag: 0.01 },
            Side.Orange,
            true,
        ],
        [
            "the shortest, narrowest floor with the deepest corners",
            { arenaLength: 32, arenaWidth: 30, cornerCut: 14 },
            Side.Blue,
            true,
        ],
    ];
    it.each(courts)(
        "serves the timeout lob over the net wall to land 8 m past it, or past that where no arc under the roof reaches it, on %s, after a rebuild",
        async (_name, change, first, isMarkReached) => {
            room = await startPracticeRoom({ game, scene: Court, seed: 1 });
            const started = room;
            await started.play(0.5);
            await started.runAuthoritativeSystem((step) => {
                const record = findTuningEntity(step.world);
                if (!record) throw new Error("No tuning record.");
                setTrait(step, record, TuningTrait, change);
            });
            await started.runAuthoritativeSystem((step) => rebuildArena(step));
            await started.play(0.5);
            await started.runAuthoritativeSystem((step) => {
                expect(startMatch(step, { first })).toBe(true);
            });
            const tuning = readTuning(started.world);
            const arena = readArena(started.world);
            if (!arena) throw new Error("No arena.");
            //  Every car stands inside the court for the serve.
            await started.play(0.5);
            for (const { car } of readSeatedCars(started.world)) {
                const at = readTrait(car, TransformTrait)?.position;
                expect(
                    at && isInsideCourt(arena, at.x, at.z, carFootprintRadius),
                ).toBe(true);
            }
            const ball = findBall(started.world);
            if (!ball) throw new Error("No ball.");
            await playUntil(
                started,
                () => readTrait(ball, RallyTrait)?.phase === RallyPhase.Rally,
                readCountdownSeconds(noPoints, tuning) +
                    tuning.serveClockSeconds +
                    1,
            );
            const launch = readTrait(ball, FlightTrait);
            if (!launch) throw new Error("The ball has no flight.");
            expect(
                isInsideCourt(
                    arena,
                    launch.position.x,
                    launch.position.z,
                    tuning.ballRadius,
                ),
            ).toBe(true);
            const sign = first === Side.Orange ? 1 : -1;
            const band = arena.netThickness / 2 + tuning.ballRadius;
            let lowestOver = Infinity;
            let landing: Vector3 | null = null;
            let highest = -Infinity;
            for (let tick = 0; tick < 60 * 20 && !landing; tick++) {
                const flown = readFlight(started.world, ball, {
                    atSeconds: launch.atSeconds + tick / 60,
                });
                if (!flown) throw new Error("The ball has no flight.");
                highest = Math.max(highest, flown.position.y);
                if (Math.abs(flown.position.x) <= band)
                    lowestOver = Math.min(lowestOver, flown.position.y);
                if (flown.landedAtSeconds !== null)
                    landing = flown.position.clone();
            }
            //  The ball crossed the net wall's band, high enough over it.
            expect(lowestOver).toBeLessThan(Infinity);
            expect(lowestOver).toBeGreaterThanOrEqual(
                arena.netHeight +
                    tuning.ballRadius +
                    tuning.serveNetMargin -
                    1e-6,
            );
            expect(highest).toBeLessThanOrEqual(
                arena.roofHeight - tuning.ballRadius,
            );
            if (!landing) throw new Error("The lob never landed.");
            if (isMarkReached)
                expect(landing.x * sign).toBeCloseTo(
                    tuning.serveRaiseLanding,
                    0,
                );
            else {
                expect(landing.x * sign).toBeGreaterThan(
                    tuning.serveRaiseLanding,
                );
                expect(
                    isInsideCourt(
                        arena,
                        landing.x,
                        landing.z,
                        tuning.ballRadius,
                    ),
                ).toBe(true);
            }
        },
        timeout,
    );
});

it(
    "counts the first serve's three beats at once where every page shows the court, and the tuned countdown is shorter",
    async () => {
        room = await startPracticeRoom({ game, scene: Court, seed: 1 });
        const started = room;
        await started.joinPage({ name: "Ada", link, seed: 1 });
        await started.play(0.5);
        await started.runAuthoritativeSystem((step) => {
            setPracticeTuning(step, { countdownSeconds: 1 });
            expect(startMatch(step, { first: Side.Orange })).toBe(true);
        });
        expect(readMatch(started.world)?.isWaitingForPages).toBe(false);
        expect(readTuning(started.world).countdownSeconds).toBeLessThan(3);
        await started.play(2.8);
        expect(readMatch(started.world)?.phase).toBe(MatchPhase.Countdown);
        await started.play(0.4);
        expect(readMatch(started.world)?.phase).toBe(MatchPhase.Playing);
    },
    timeout,
);

describe("the first count's wait for the pages", () => {
    const waitingMoment = { kind: "waiting" };

    /** A match just started for Ada, whose page shows the court, and Kai,
     *  whose page is still loading. */
    async function startWithKaiLoading() {
        room = await startPracticeRoom({ game, scene: Court, seed: 1 });
        const started = room;
        const ada = await started.joinPage({ name: "Ada", link, seed: 1 });
        const kai = await started.joinPage({
            name: "Kai",
            link,
            seed: 2,
            loaded: false,
        });
        await started.play(0.5);
        await started.runAuthoritativeSystem((step) => {
            setPracticeTuning(step, { countdownSeconds: 1 });
            expect(startMatch(step, { first: Side.Orange })).toBe(true);
        });
        return { started, ada, kai };
    }

    it(
        "holds every car with no count until the last page shows the court, then counts 3, 2, 1 once",
        async () => {
            const { started, ada, kai } = await startWithKaiLoading();
            const [car] = readControlled(started.world, ada.player, CarTrait);
            if (!car) throw new Error("Ada has no car.");
            holdInput(ada, driving.inputs.throttle, 1);
            //  Past the count, were it running.
            await started.play(5);
            expect(readMatch(started.world)).toMatchObject({
                phase: MatchPhase.Countdown,
                isWaitingForPages: true,
            });
            expect(readTopShown(ada.world)?.moment).toEqual(waitingMoment);
            const at = car.get(TransformTrait)?.position.clone();
            expect(at).toBeDefined();
            await started.play(1);
            const now = car.get(TransformTrait)?.position;
            expect(now && at?.distanceTo(now)).toBeLessThan(0.01);

            kai.sendLoaded();
            await started.playUntil(
                () => readMatch(started.world)?.isWaitingForPages === false,
            );
            const countAtSeconds = readMatch(started.world)?.phaseAtSeconds;
            await started.play(0.5);
            expect(readTopShown(ada.world)?.moment).toMatchObject({
                kind: "count",
                beat: "3",
            });
            //  A page that joins now is too late to hold the count.
            await started.joinPage({
                name: "Lin",
                link,
                seed: 3,
                loaded: false,
            });
            await started.play(1);
            expect(readMatch(started.world)).toMatchObject({
                isWaitingForPages: false,
                phaseAtSeconds: countAtSeconds,
            });
            await started.play(2);
            expect(readMatch(started.world)?.phase).toBe(MatchPhase.Playing);
        },
        timeout,
    );

    it(
        "counts without a page that never shows the court, 30 s into the match, however late its player joined",
        async () => {
            const { started } = await startWithKaiLoading();
            //  The match as it stands 2 s before the wait ends, Kai's own
            //  join a moment ago.
            await started.runAuthoritativeSystem((step) => {
                const match = findMatchEntity(step.world);
                if (!match) throw new Error("No match.");
                setTrait(step, match, MatchTrait, {
                    phaseAtSeconds:
                        readGameSeconds(step) - longestPagesWaitSeconds + 2,
                });
            });
            await started.play(1.5);
            expect(readMatch(started.world)?.isWaitingForPages).toBe(true);
            await started.play(1);
            expect(readMatch(started.world)).toMatchObject({
                phase: MatchPhase.Countdown,
                isWaitingForPages: false,
            });
            await started.play(3);
            expect(readMatch(started.world)?.phase).toBe(MatchPhase.Playing);
        },
        timeout,
    );
});
