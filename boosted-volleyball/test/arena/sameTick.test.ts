// @vitest-environment node
import {
    CommandStatus,
    createQuery,
    definePlugin,
    defineSystem,
    destroy,
    emitEvent,
    FlightTrait,
    isPlayer,
    Phase,
    PlayerTrait,
    readControlled,
    readEach,
    readEvents,
    readGameSeconds,
    readPlayerId,
    readTickIndex,
    readTrait,
    sendCommand,
    setTrait,
    type AuthoritativeStep,
    type Entity,
    type PlayerEntity,
    type World,
} from "@spawnite/engine/core";
import { afterEach, expect, it } from "vitest";
import { courts as courtKeeper } from "../../src/arena/courtKeeper";
import { flightCourses } from "../../src/practice/flightCourses";
import {
    CourtSwitch,
    readEntityCourt,
    runInCourt,
    setCourtSwitch,
    sharedCourt,
} from "../../src/arena/courts";
import {
    findBall,
    findCourtBall,
    launchBall,
    RallyTrait,
} from "../../src/ball/ball";
import { rememberTouchPlace } from "../../src/ball/accepted";
import { BallHitEvent } from "../../src/ball/hits";
import { readTickHits } from "../../src/ball/liveHits";
import { botDrivers, readBots, removeBot } from "../../src/bots/botDrivers";
import { readCourt } from "../../src/bots/court";
import { CarTrait, resetCar } from "../../src/car/car";
import { game } from "../../src/game";
import {
    findLobby,
    lobbies,
    LobbyTrait,
    SearchState,
} from "../../src/lobby/lobby";
import {
    ActivityEndReason,
    CourseId,
    findPracticeActivity,
    FlightCourseTrait,
    PracticePhase,
    PrivateCourtLeftEvent,
} from "../../src/practice/activity";
import {
    endPracticeCourts,
    leaveActivity,
    returnToSharedCourt,
} from "../../src/practice/activityRoom";
import {
    sendCourtCommand,
    sendLeavePrivateCourt,
} from "../../src/practice/courtSender";
import { findCourse } from "../../src/practice/courses";
import { DrillKind, DrillRefusal, drills } from "../../src/practice/drills";
import { PracticeProgressTrait } from "../../src/practice/progress";
import { startMatch } from "../../src/rules/rally";
import { findSideAt, SideTrait } from "../../src/rules/sides";
import { startPracticeRoom } from "../practice/practiceRoom";

//  The events a court can meet on one tick, and each pair's outcome. Every
//  pair of two of them is a row below, or a line in `apart` naming which
//  row covers them, that they land on two courts, or why they cannot meet
//  on one tick. The order within a tick these rows read is written at the
//  head of src/arena/courts.ts.

enum TickEvent {
    /** A flight course's run lands on its end pad after its last ring. */
    Finish = "finish",
    /** A found match names the private court's player. */
    FoundClose = "found-close",
    /** The party's leader opens a private match setup. */
    SetupClose = "setup-close",
    /** The private court's player presses Leave. */
    LeaveClose = "leave-close",
    /** A car comes back to the shared court. */
    Return = "return",
    /** The shared court's match fills a seat. */
    Refill = "refill",
    /** A car hits a court's ball. */
    Hit = "hit",
    /** A car changes court by an entry. */
    CourtMove = "court-move",
    /** A Start drill press. */
    DrillEntry = "drill-entry",
}

function readPairKey(first: TickEvent, second: TickEvent) {
    return [first, second].sort().join(" x ");
}

const timeout = 120_000;
let close: (() => Promise<void>) | undefined;
afterEach(async () => {
    await close?.();
    close = undefined;
});

/** What the table's test plugin runs and records on the room. A page's
 *  command lands on the room's first or second tick after the play that
 *  sends it, by the page's frame against the room's clock, so a row pairs
 *  an event with a command through the command's own effect: a found match
 *  held while it lands, or a run on the tick a player's court changes. */
interface Ticks {
    /** Run once each on the room's next tick, before the lobby and the
     *  drills. */
    armed: ((step: AuthoritativeStep) => void)[];
    /** Run each tick before the lobby and the drills until one answers
     *  false. */
    each: ((step: AuthoritativeStep) => boolean)[];
    /** Run once each after the drills and before the bots, on the tick the
     *  named player's court changes. */
    onMove: { name: string; run: (step: AuthoritativeStep) => void }[];
    /** Each player's court as the tick began, by name, for `onMove`. */
    courtsAtStart: Map<string, number>;
    /** The tick `armed` or `onMove` last ran on. */
    firedTick: number;
    /** The search the lobby shows, held between its pass and the drills'. */
    held: { search: string | null; queuedFor: string };
    /** Each tick a player left a private court on, by name. */
    left: { name: string; tick: number; reason: string }[];
    /** Run once each after the bots' pass on the tick `firedTick` names. */
    afterBots: ((step: AuthoritativeStep) => void)[];
}

/** Runs `run` on the room's next tick, before the lobby and the drills. */
function arm(ticks: Ticks, run: (step: AuthoritativeStep) => void) {
    ticks.armed.push(run);
}

function readName(entity: Entity) {
    return readTrait(entity, PlayerTrait)?.name ?? "";
}

function createTicksPlugin(ticks: Ticks) {
    return definePlugin(() => ({
        name: "test-same-tick",
        systems: [
            defineSystem({
                name: "armed",
                phase: Phase.Rules,
                before: [
                    flightCourses.systems.refereeFlightCourse,
                    lobbies.systems.lobby,
                    lobbies.systems.privateMatchCommands,
                    drills.systems.drills,
                ],
                run: (step: AuthoritativeStep) => {
                    readEach(step.world, players, (_traits, player) => {
                        ticks.courtsAtStart.set(
                            readName(player),
                            readEntityCourt(player),
                        );
                    });
                    ticks.each = ticks.each.filter((run) => run(step));
                    if (ticks.armed.length === 0) return;
                    ticks.firedTick = readTickIndex(step.tick);
                    for (const run of ticks.armed.splice(0)) run(step);
                },
            }),
            defineSystem({
                name: "moved",
                phase: Phase.Rules,
                after: [drills.systems.drills],
                before: [botDrivers.systems.bots],
                run: (step: AuthoritativeStep) => {
                    ticks.onMove = ticks.onMove.filter(({ name, run }) => {
                        const was = ticks.courtsAtStart.get(name);
                        if (readCourtOf(step.world, name) === was) return true;
                        ticks.firedTick = readTickIndex(step.tick);
                        run(step);
                        return false;
                    });
                },
            }),
            defineSystem({
                name: "holdSearch",
                phase: Phase.Rules,
                after: [lobbies.systems.lobby],
                before: [
                    lobbies.systems.privateMatchCommands,
                    drills.systems.drills,
                ],
                run: (step: AuthoritativeStep) => {
                    const lobby = findLobby(step.world);
                    if (ticks.held.search !== null && lobby)
                        setTrait(step, lobby, LobbyTrait, {
                            search: ticks.held.search,
                            queuedFor: ticks.held.queuedFor,
                        });
                },
            }),
            defineSystem({
                name: "afterBots",
                phase: Phase.Rules,
                after: [botDrivers.systems.bots],
                run: (step: AuthoritativeStep) => {
                    if (readTickIndex(step.tick) !== ticks.firedTick) return;
                    for (const run of ticks.afterBots.splice(0)) run(step);
                },
            }),
            defineSystem({
                name: "listenLeft",
                phase: Phase.Rules,
                after: [courtKeeper.systems.keepCourtsApart],
                run: (step: AuthoritativeStep) => {
                    for (const { record, entity } of readEvents(
                        step,
                        PrivateCourtLeftEvent,
                    ))
                        if (entity)
                            ticks.left.push({
                                name: readName(entity),
                                tick: readTickIndex(step.tick),
                                reason: record.reason,
                            });
                },
            }),
        ],
    }));
}

const players = createQuery(PlayerTrait);
const cars = createQuery(CarTrait);

/** The player named `name` on `world`, room or page. */
function findPlayer(world: World, name: string): PlayerEntity {
    let found: PlayerEntity | null = null;
    readEach(world, players, (_traits, player) => {
        if (isPlayer(player) && readName(player) === name) found = player;
    });
    if (!found) throw new Error(`${name} is on no player of this world.`);
    return found;
}

/** Bo's car, as `world` holds it. */
function readBoCar(world: World) {
    const [car] = readControlled(world, findPlayer(world, "Bo"), CarTrait);
    if (!car) throw new Error("Bo drives no car.");
    return car;
}

/** The court `name` stands on, as `world` holds it. */
function readCourtOf(world: World, name: string) {
    return readEntityCourt(findPlayer(world, name));
}

/** The cars `world` holds on `court`. */
function countCars(world: World, court: number) {
    let count = 0;
    readEach(world, cars, (_traits, car) => {
        if (readEntityCourt(car) === court) count++;
    });
    return count;
}

/** A lobby room with Ada and Bo on two pages, Drill and Flight Course on. */
async function openCourts() {
    const ticks: Ticks = {
        armed: [],
        each: [],
        onMove: [],
        courtsAtStart: new Map(),
        firedTick: -1,
        held: { search: null, queuedFor: "" },
        left: [],
        afterBots: [],
    };
    const room = await startPracticeRoom({
        game,
        scene: () => null,
        seed: 1,
        testPlugins: [createTicksPlugin(ticks)()],
    });
    close = () => room.close();
    await room.runAuthoritativeSystem((step) => {
        setCourtSwitch(step, { which: CourtSwitch.Drill, isOn: true });
        setCourtSwitch(step, { which: CourtSwitch.FlightCourse, isOn: true });
    });
    const link = { latencyMilliseconds: 0, jitterMilliseconds: 0 };
    const ada = await room.joinPage({ name: "Ada", seed: 1, link });
    const bo = await room.joinPage({ name: "Bo", seed: 2, link });
    await room.play(1);
    /** Each world's read of who stands where: the room's and both pages',
     *  each page the other player's too, since the court number is
     *  public. */
    const expectCourts = (expected: { Ada: number; Bo: number }) => {
        for (const world of [room.world, ada.world, bo.world])
            for (const name of ["Ada", "Bo"] as const)
                expect(readCourtOf(world, name)).toBe(expected[name]);
    };
    return { room, ada, bo, ticks, expectCourts };
}

type Courts = Awaited<ReturnType<typeof openCourts>>;

/** Sends `page` to a private court on `drill`. */
async function enterDrill(courts: Courts, page: Courts["bo"]) {
    const start = sendCourtCommand(page.world, drills.commands.startDrill, {
        drill: DrillKind.Smash,
    });
    await courts.room.play(0.5);
    expect((await start).status).toBe(CommandStatus.Accepted);
    return readCourtOf(courts.room.world, readName(page.player));
}

/** Starts Bo on First Flight on a court of Bo's own. */
async function enterCourse(courts: Courts) {
    const start = sendCourtCommand(
        courts.bo.world,
        drills.commands.startFlightCourse,
        { courseId: CourseId.BayFirstFlight },
    );
    await courts.room.play(0.5);
    expect((await start).status).toBe(CommandStatus.Accepted);
    return readCourtOf(courts.room.world, "Bo");
}

/** Lands Bo's car on First Flight's end pad after its last ring, running,
 *  so the course's referee calls the finish on this tick. */
function landOnEndPad(step: AuthoritativeStep, court: number) {
    runInCourt(step.world, court, () => {
        const record = findPracticeActivity(step.world);
        const course = record?.get(FlightCourseTrait);
        const layout = course ? findCourse(course.courseId) : null;
        if (!record || !layout) throw new Error("Bo runs no course.");
        setTrait(step, record, FlightCourseTrait, {
            phase: PracticePhase.Running,
            startTick: readTickIndex(step.tick) - 300,
            gateIndex: layout.gates.length,
        });
        const [car] = readControlled(
            step.world,
            findPlayer(step.world, "Bo"),
            CarTrait,
        );
        if (!car) throw new Error("Bo drives no car.");
        const [x, y, z] = layout.endPad.center;
        //  On the end deck, which stands outdoors over the beach or the bay.
        resetCar(step, car, { x, y, z, yaw: 0 });
    });
}

function readCleared(world: World) {
    return (
        findPlayer(world, "Bo").get(PracticeProgressTrait)?.courses[
            CourseId.BayFirstFlight
        ]?.isCleared ?? false
    );
}

/** Shows a found match that names Bo from the room's next tick. */
function holdFound({ room, ticks }: Courts) {
    const id = readPlayerId(findPlayer(room.world, "Bo"));
    arm(ticks, () => {
        ticks.held.search = SearchState.Found;
        ticks.held.queuedFor = id;
    });
}

/** Ends Bo's course by `closing` on the tick its run lands. A setup and a
 *  leave close it through the one function their commands run, on the
 *  room's next tick, since a page's command lands on its first or second
 *  tick: the setup's `endPracticeCourts` from the lobby, the leave's
 *  `leaveActivity` and return from the drills. Both run before the
 *  course's referee, as the commands' systems do. */
async function closeOnFinish(
    courts: Courts,
    closing: "found" | "setup" | "leave",
) {
    const { room, bo, ticks } = courts;
    const court = await enterCourse(courts);
    arm(ticks, (step) => landOnEndPad(step, court));
    if (closing === "found") holdFound(courts);
    else
        arm(ticks, (step) => {
            if (closing === "setup")
                endPracticeCourts(step, ActivityEndReason.PrivateMatch);
            else
                runInCourt(step.world, court, () => {
                    const record = findPracticeActivity(step.world);
                    if (record)
                        leaveActivity(step, {
                            record,
                            reason: ActivityEndReason.Exit,
                        });
                    returnToSharedCourt(step);
                });
        });
    await room.play(0.5);
    ticks.held.search = null;
    expect(ticks.left.map(({ name, tick }) => [name, tick])).toEqual([
        ["Bo", ticks.firedTick],
    ]);
    expect(readCleared(room.world)).toBe(true);
    expect(readCleared(bo.world)).toBe(true);
    courts.expectCourts({ Ada: sharedCourt, Bo: sharedCourt });
}

/** Ada alone on the shared court with three bots, Bo on a drill court. */
async function fillWithBots(courts: Courts) {
    const court = await enterDrill(courts, courts.bo);
    const play = sendCommand(
        courts.ada.world,
        botDrivers.commands.playWithBots,
        {},
    );
    await courts.room.play(0.5);
    expect((await play).status).toBe(CommandStatus.Accepted);
    return court;
}

/** Records a hit by `car` on the active court's ball at `x`, as the room's
 *  hit rule records an accepted one, for a pair that needs a hit on one
 *  exact tick. */
function recordHit(step: AuthoritativeStep, car: Entity, x: number) {
    //  The hit sends the ball up from where it met the car.
    const ball = launchBall(step, {
        position: { x, y: 2, z: 0 },
        velocity: { x: 0, y: 6, z: 0 },
    });
    if (!ball) throw new Error("The court has no ball.");
    //  The launch the hit made is the one now in the air.
    const launch = readTrait(ball, FlightTrait)?.launches ?? 0;
    rememberTouchPlace(step, ball, { launch, x });
    setTrait(step, ball, RallyTrait, {
        lastToucher: car,
        touchSide: findSideAt(x),
        launchAtSeconds: readGameSeconds(step),
    });
    emitEvent(
        step,
        BallHitEvent,
        { car, launch, fromLaunch: launch - 1 },
        { entity: ball },
    );
}

interface Row {
    pair: [TickEvent, TickEvent];
    outcome: string;
    run: (courts: Courts) => Promise<void>;
    /** Whether the two events land on two courts, the row that stands for
     *  every pair `apart` names as on other courts. */
    isOnOtherCourts?: boolean;
}

const rows: Row[] = [
    {
        pair: [TickEvent.Finish, TickEvent.FoundClose],
        outcome: "the finish is saved, then Found closes the court",
        run: (courts) => closeOnFinish(courts, "found"),
    },
    {
        pair: [TickEvent.Finish, TickEvent.SetupClose],
        outcome: "the finish is saved, then the setup closes the court",
        run: (courts) => closeOnFinish(courts, "setup"),
    },
    {
        pair: [TickEvent.Finish, TickEvent.LeaveClose],
        outcome: "the finish is saved, then the leave closes the court",
        run: (courts) => closeOnFinish(courts, "leave"),
    },
    {
        pair: [TickEvent.Finish, TickEvent.DrillEntry],
        outcome: "the entry is refused not-open, and the finish is saved",
        run: async (courts) => {
            const court = await enterCourse(courts);
            arm(courts.ticks, (step) => landOnEndPad(step, court));
            const entry = sendCourtCommand(
                courts.bo.world,
                drills.commands.startDrill,
                { drill: DrillKind.Smash },
            );
            await courts.room.play(0.5);
            expect(await entry).toMatchObject({
                status: CommandStatus.Refused,
                reason: DrillRefusal.NotOpen,
            });
            expect(readCleared(courts.room.world)).toBe(true);
            expect(readCleared(courts.bo.world)).toBe(true);
            courts.expectCourts({ Ada: sharedCourt, Bo: court });
        },
    },
    {
        pair: [TickEvent.FoundClose, TickEvent.SetupClose],
        outcome: "the court closes once, at Found",
        run: async (courts) => {
            const { ticks, bo, ada } = courts;
            await enterDrill(courts, bo);
            holdFound(courts);
            const setup = sendCommand(
                ada.world,
                lobbies.commands.openPrivateMatchSetup,
                {},
            );
            await courts.room.play(0.5);
            ticks.held.search = null;
            expect((await setup).status).not.toBe(CommandStatus.Unknown);
            expect(ticks.left.map(({ name, tick }) => [name, tick])).toEqual([
                ["Bo", ticks.firedTick],
            ]);
            courts.expectCourts({ Ada: sharedCourt, Bo: sharedCourt });
        },
    },
    {
        pair: [TickEvent.FoundClose, TickEvent.LeaveClose],
        outcome: "the court closes once, and the leave is answered",
        run: async (courts) => {
            const { ticks, bo } = courts;
            await enterDrill(courts, bo);
            holdFound(courts);
            const leave = sendLeavePrivateCourt(bo.world);
            await courts.room.play(0.5);
            ticks.held.search = null;
            expect((await leave).status).not.toBe(CommandStatus.Unknown);
            expect(ticks.left.map(({ name, tick }) => [name, tick])).toEqual([
                ["Bo", ticks.firedTick],
            ]);
            courts.expectCourts({ Ada: sharedCourt, Bo: sharedCourt });
        },
    },
    {
        pair: [TickEvent.FoundClose, TickEvent.DrillEntry],
        outcome: "the entry of a player Found names is refused busy",
        run: async (courts) => {
            const { ticks, bo } = courts;
            holdFound(courts);
            const entry = sendCourtCommand(
                bo.world,
                drills.commands.startDrill,
                { drill: DrillKind.Smash },
            );
            await courts.room.play(0.5);
            ticks.held.search = null;
            expect(await entry).toMatchObject({
                status: CommandStatus.Refused,
                reason: DrillRefusal.Busy,
            });
            courts.expectCourts({ Ada: sharedCourt, Bo: sharedCourt });
        },
    },
    {
        pair: [TickEvent.SetupClose, TickEvent.LeaveClose],
        outcome: "the court closes once, at the setup",
        run: async (courts) => {
            const { ticks, bo, ada } = courts;
            await enterDrill(courts, bo);
            const setup = sendCommand(
                ada.world,
                lobbies.commands.openPrivateMatchSetup,
                {},
            );
            const leave = sendLeavePrivateCourt(bo.world);
            await courts.room.play(0.5);
            expect((await setup).status).toBe(CommandStatus.Accepted);
            expect((await leave).status).not.toBe(CommandStatus.Unknown);
            expect(ticks.left.map(({ name }) => name)).toEqual(["Bo"]);
            courts.expectCourts({ Ada: sharedCourt, Bo: sharedCourt });
        },
    },
    {
        pair: [TickEvent.SetupClose, TickEvent.DrillEntry],
        outcome: "the entry loses to the setup, refused busy",
        run: async (courts) => {
            const { bo, ada } = courts;
            const entry = sendCourtCommand(
                bo.world,
                drills.commands.startDrill,
                { drill: DrillKind.Smash },
            );
            const setup = sendCommand(
                ada.world,
                lobbies.commands.openPrivateMatchSetup,
                {},
            );
            await courts.room.play(0.5);
            expect((await setup).status).toBe(CommandStatus.Accepted);
            expect(await entry).toMatchObject({
                status: CommandStatus.Refused,
                reason: DrillRefusal.Busy,
            });
            courts.expectCourts({ Ada: sharedCourt, Bo: sharedCourt });
        },
    },
    {
        pair: [TickEvent.Return, TickEvent.Refill],
        outcome:
            "a return into a match whose seats bots hold takes a leaving bot's seat, so no refill after it makes a fifth car",
        run: async (courts) => {
            const { room, ada, bo } = courts;
            await fillWithBots(courts);
            await room.runAuthoritativeSystem((step) =>
                runInCourt(step.world, sharedCourt, () => {
                    expect(startMatch(step)).toBe(true);
                }),
            );
            await room.play(0.2);
            expect(countCars(room.world, sharedCourt)).toBe(4);
            const leave = sendLeavePrivateCourt(bo.world);
            //  Through the countdown, whose refill would seat a filler.
            for (let tick = 0; tick < 120; tick++) {
                await room.play(1 / 60);
                for (const world of [room.world, ada.world, bo.world])
                    expect(countCars(world, sharedCourt)).toBeLessThanOrEqual(
                        4,
                    );
            }
            expect((await leave).status).toBe(CommandStatus.Accepted);
            const [car] = readControlled(
                room.world,
                findPlayer(room.world, "Bo"),
                CarTrait,
            );
            expect(car?.get(SideTrait)?.isFiller).toBe(false);
            courts.expectCourts({ Ada: sharedCourt, Bo: sharedCourt });
        },
    },
    {
        pair: [TickEvent.Refill, TickEvent.Hit],
        outcome:
            "a refill on the shared court and a hit on a private court's ball on one tick each stay on their own court",
        isOnOtherCourts: true,
        run: async (courts) => {
            const { room, ticks, ada, bo } = courts;
            const court = await fillWithBots(courts);
            await room.runAuthoritativeSystem((step) =>
                runInCourt(step.world, sharedCourt, () => {
                    expect(startMatch(step)).toBe(true);
                }),
            );
            await room.play(0.2);
            expect(countCars(room.world, sharedCourt)).toBe(4);
            //  A bot sent home leaves as its step ends, and the match fills
            //  its seat before the serve on the next.
            arm(ticks, (step) =>
                runInCourt(step.world, sharedCourt, () => {
                    const [first] = readBots(step.world);
                    if (!first) throw new Error("No bot plays.");
                    removeBot(step, first.bot);
                }),
            );
            //  Bo's hit lands on the tick the shared court holds three
            //  cars, the tick its match refills the seat.
            const seen: { shared: number; sign: number; hits: string }[] = [];
            ticks.each.push((step) => {
                if (countCars(step.world, sharedCourt) !== 3) return true;
                ticks.firedTick = readTickIndex(step.tick);
                const boBall = runInCourt(step.world, court, () => {
                    recordHit(step, readBoCar(step.world), 3);
                    return findCourtBall(step.world, court);
                });
                ticks.afterBots.push((after) => {
                    const sharedBall = findCourtBall(after.world, sharedCourt);
                    const boCar = readBoCar(after.world);
                    //  Each ball's hits of the tick, by whose car made them.
                    const readHits = (ball: Entity | undefined) =>
                        ball
                            ? readTickHits(after, ball)
                                  .map(({ car }) =>
                                      car === boCar ? "Bo" : "?",
                                  )
                                  .join()
                            : "";
                    seen.push({
                        shared: countCars(after.world, sharedCourt),
                        sign: runInCourt(
                            after.world,
                            sharedCourt,
                            () =>
                                readCourt(after, readGameSeconds(after))
                                    .touchSign,
                        ),
                        hits: `${readHits(boBall)}|${readHits(sharedBall)}`,
                    });
                });
                return false;
            });
            await room.play(0.5);
            //  The refill seated a car on its own court, and the shared
            //  court's bots read no touch from Bo's hit.
            expect(seen).toEqual([{ shared: 4, sign: 0, hits: "Bo|" }]);
            expect(countCars(room.world, court)).toBe(1);
            //  Each page holds its own court's ball and cars alone.
            expect(findCourtBall(ada.world, court)).toBeUndefined();
            expect(countCars(ada.world, court)).toBe(0);
            expect(countCars(bo.world, sharedCourt)).toBe(0);
            courts.expectCourts({ Ada: sharedCourt, Bo: court });
        },
    },
    {
        pair: [TickEvent.Hit, TickEvent.LeaveClose],
        outcome:
            "a hit on the private court's ball as it closes never reaches the shared court's bots",
        run: async (courts) => {
            const { room, ticks, bo } = courts;
            const court = await fillWithBots(courts);
            //  A hit on Bo's ball each tick until Bo's court closes, so one
            //  lands on the tick Bo's leave does.
            ticks.each.push((step) => {
                const bo = findPlayer(step.world, "Bo");
                if (readEntityCourt(bo) !== court) return false;
                runInCourt(step.world, court, () => {
                    const [car] = readControlled(step.world, bo, CarTrait);
                    if (car && findBall(step.world)) recordHit(step, car, 5);
                });
                return true;
            });
            ticks.onMove.push({ name: "Bo", run: () => undefined });
            const sides: number[] = [];
            ticks.afterBots.push((step) =>
                runInCourt(step.world, sharedCourt, () => {
                    sides.push(
                        readCourt(step, readGameSeconds(step)).touchSign,
                    );
                }),
            );
            const leave = sendLeavePrivateCourt(bo.world);
            await room.play(0.5);
            expect((await leave).status).toBe(CommandStatus.Accepted);
            expect(sides).toEqual([0]);
            courts.expectCourts({ Ada: sharedCourt, Bo: sharedCourt });
        },
    },
    ...(["moves", "is gone"] as const).map((after): Row => ({
        pair: [TickEvent.Hit, TickEvent.CourtMove],
        outcome: `a shared hit counts for the side it was made on, when its car ${after} on the same tick`,
        run: async (courts) => {
            const { room, ticks, ada, bo } = courts;
            await fillWithBots(courts);
            //  Bo back on the shared court keeps two bots there once
            //  Ada leaves it.
            const back = sendLeavePrivateCourt(bo.world);
            await room.play(0.5);
            expect((await back).status).toBe(CommandStatus.Accepted);
            expect(countCars(room.world, sharedCourt)).toBe(4);
            const readAdaCar = (world: World) => {
                const [car] = readControlled(
                    world,
                    findPlayer(world, "Ada"),
                    CarTrait,
                );
                if (!car) throw new Error("Ada drives no car.");
                return car;
            };
            //  Ada stands on the positive half, where Ada's hit lands.
            await room.runAuthoritativeSystem((step) =>
                resetCar(step, readAdaCar(step.world), { x: 6, z: 0, yaw: 0 }),
            );
            await room.play(0.2);
            //  The hit is recorded as the room's hit rule records it, at
            //  the place it was made: before Ada's entry's move on the tick
            //  the entry lands, or before Ada's car is gone.
            const hit = (step: AuthoritativeStep) =>
                runInCourt(step.world, sharedCourt, () => {
                    const car = readAdaCar(step.world);
                    recordHit(step, car, 6);
                    if (after === "is gone") destroy(step, car);
                });
            if (after === "moves") ticks.onMove.push({ name: "Ada", run: hit });
            else arm(ticks, hit);
            const sides: number[] = [];
            ticks.afterBots.push((step) =>
                runInCourt(step.world, sharedCourt, () => {
                    sides.push(
                        readCourt(step, readGameSeconds(step)).touchSign,
                    );
                }),
            );
            const entry =
                after === "moves"
                    ? sendCourtCommand(ada.world, drills.commands.startDrill, {
                          drill: DrillKind.Smash,
                      })
                    : null;
            await room.play(0.5);
            if (entry)
                expect((await entry).status).toBe(CommandStatus.Accepted);
            expect(sides).toEqual([1]);
            if (after === "moves")
                courts.expectCourts({
                    Ada: readCourtOf(room.world, "Ada"),
                    Bo: sharedCourt,
                });
            expect(readCourtOf(room.world, "Ada") === sharedCourt).toBe(
                after !== "moves",
            );
        },
    })),
    {
        pair: [TickEvent.LeaveClose, TickEvent.DrillEntry],
        outcome:
            "an entry pressed behind a leave on the same tick is answered on the shared court, stale",
        run: async (courts) => {
            const { bo } = courts;
            await enterDrill(courts, bo);
            const leave = sendLeavePrivateCourt(bo.world);
            const entry = sendCourtCommand(
                bo.world,
                drills.commands.startDrill,
                { drill: DrillKind.Hang },
            );
            await courts.room.play(0.5);
            expect((await leave).status).toBe(CommandStatus.Accepted);
            expect(await entry).toMatchObject({
                status: CommandStatus.Refused,
                reason: DrillRefusal.StaleActivity,
            });
            courts.expectCourts({ Ada: sharedCourt, Bo: sharedCourt });
        },
    },
];

/** Why a pair has no row of its own. */
enum Apart {
    /** Another row runs the two on one tick. */
    Covered = "covered",
    /** The two land on two courts, and each court's pass reads its own
     *  entities alone: the row marked `isOnOtherCourts` stands for them. */
    OtherCourts = "other-courts",
    /** The two cannot land on one tick. */
    CannotMeet = "cannot-meet",
}

/** Each pair no row runs, with why. */
const apart: [TickEvent, TickEvent, Apart, string][] = [
    [
        TickEvent.Finish,
        TickEvent.Return,
        Apart.Covered,
        "A course's player returns only through a close: the three Finish rows.",
    ],
    [
        TickEvent.Finish,
        TickEvent.Refill,
        Apart.OtherCourts,
        "A course runs on a private court and a refill on the shared court's match.",
    ],
    [
        TickEvent.Finish,
        TickEvent.Hit,
        Apart.OtherCourts,
        "A flight course takes its court's ball away, so a hit on its tick is on another court.",
    ],
    [
        TickEvent.Finish,
        TickEvent.CourtMove,
        Apart.OtherCourts,
        "The runner's own move is a close, the Finish rows, and another player's move is on another court.",
    ],
    [
        TickEvent.FoundClose,
        TickEvent.Return,
        Apart.Covered,
        "Found's close is the return: the Found rows.",
    ],
    [
        TickEvent.FoundClose,
        TickEvent.Refill,
        Apart.Covered,
        "Found's return reaches the seating as any return does: the Return x Refill row.",
    ],
    [
        TickEvent.FoundClose,
        TickEvent.Hit,
        Apart.Covered,
        "Every close takes its court's ball through the one return path: the Hit x Leave row.",
    ],
    [
        TickEvent.FoundClose,
        TickEvent.CourtMove,
        Apart.Covered,
        "A move by entry is a drill entry: the Found x Drill entry row.",
    ],
    [
        TickEvent.SetupClose,
        TickEvent.Return,
        Apart.Covered,
        "The setup's close is the return: the Setup rows.",
    ],
    [
        TickEvent.SetupClose,
        TickEvent.Refill,
        Apart.CannotMeet,
        "A private setup is refused while a match runs on the shared court, and a refill needs one.",
    ],
    [
        TickEvent.SetupClose,
        TickEvent.Hit,
        Apart.Covered,
        "Every close takes its court's ball through the one return path: the Hit x Leave row.",
    ],
    [
        TickEvent.SetupClose,
        TickEvent.CourtMove,
        Apart.Covered,
        "A move by entry is a drill entry: the Setup x Drill entry row.",
    ],
    [
        TickEvent.LeaveClose,
        TickEvent.Return,
        Apart.Covered,
        "The leave's close is the return.",
    ],
    [
        TickEvent.LeaveClose,
        TickEvent.Refill,
        Apart.Covered,
        "A leave's return reaches the seating as any return does: the Return x Refill row.",
    ],
    [
        TickEvent.LeaveClose,
        TickEvent.CourtMove,
        Apart.Covered,
        "A move by entry is a drill entry: the Leave x Drill entry row.",
    ],
    [
        TickEvent.Return,
        TickEvent.Hit,
        Apart.Covered,
        "A return's hit on its own court's ball is the Hit x Leave row, and a hit after the return is the shared court's own.",
    ],
    [
        TickEvent.Return,
        TickEvent.CourtMove,
        Apart.Covered,
        "A return is a court move: the Leave x Drill entry row.",
    ],
    [
        TickEvent.Return,
        TickEvent.DrillEntry,
        Apart.Covered,
        "An entry behind a return: the Leave x Drill entry row.",
    ],
    [
        TickEvent.Refill,
        TickEvent.CourtMove,
        Apart.OtherCourts,
        "A match on the shared court refuses every drill entry from it, so a move on a refill's tick is between private courts, and a return is the Return x Refill row.",
    ],
    [
        TickEvent.Refill,
        TickEvent.DrillEntry,
        Apart.OtherCourts,
        "A match on the shared court refuses every drill entry from it, so an entry on a refill's tick comes from a private court.",
    ],
    [
        TickEvent.Hit,
        TickEvent.DrillEntry,
        Apart.Covered,
        "A drill entry is the hitter's court move: the Hit x Court move rows.",
    ],
    [
        TickEvent.CourtMove,
        TickEvent.DrillEntry,
        Apart.Covered,
        "A drill entry is a court move.",
    ],
];

it("names every pair of the courts' same-tick events, as a row or a reason", () => {
    const named = new Map<string, number>();
    const keys = [
        ...rows.map(({ pair: [first, second] }) => readPairKey(first, second)),
        ...apart.map(([first, second]) => readPairKey(first, second)),
    ];
    for (const key of new Set(keys)) named.set(key, 0);
    const events = Object.values(TickEvent);
    const missing: string[] = [];
    for (const [index, first] of events.entries())
        for (const second of events.slice(index + 1))
            if (!named.has(readPairKey(first, second)))
                missing.push(readPairKey(first, second));
    expect(missing).toEqual([]);
    const rowKeys = new Set(
        rows.map(({ pair: [first, second] }) => readPairKey(first, second)),
    );
    expect(
        apart
            .map(([first, second]) => readPairKey(first, second))
            .filter((key) => rowKeys.has(key)),
    ).toEqual([]);
    //  A pair on two courts stands on a row that runs two courts at once.
    if (apart.some(([, , kind]) => kind === Apart.OtherCourts))
        expect(rows.some(({ isOnOtherCourts }) => isOnOtherCourts)).toBe(true);
});

it.each(rows.map((row) => [`${row.pair.join(" x ")}: ${row.outcome}`, row]))(
    "%s",
    async (_name, row) => {
        await row.run(await openCourts());
    },
    timeout,
);

it(
    "saves no course finish that lands a tick after its court closed",
    async () => {
        const courts = await openCourts();
        const { room, bo, ticks } = courts;
        const court = await enterCourse(courts);
        holdFound(courts);
        await room.play(0.2);
        ticks.held.search = null;
        expect(readCourtOf(room.world, "Bo")).toBe(sharedCourt);
        arm(ticks, (step) => landOnEndPad(step, court));
        await room.play(0.5);
        expect(readCleared(room.world)).toBe(false);
        expect(readCleared(bo.world)).toBe(false);
    },
    timeout,
);
