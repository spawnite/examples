//  The scenes, fixtures and cases of the generated same-tick matrix, which
//  sameTickMatrix.test.ts and sameTickMatrix.extended.test.ts run. Each
//  test file mocks the hosted queue's reads, as the scenes' Found and
//  play-in-place cases publish them.
import {
    CommandFieldKind,
    sendCommand,
    definePlugin,
    defineSystem,
    emitEvent,
    findCommandResult,
    FlightTrait,
    isTicketMatchFound,
    Phase,
    PlayerTrait,
    QueueJoinedEvent,
    QueueJoinRefusal,
    readControlled,
    readEvents,
    readGameSeconds,
    readPlayerId,
    readTickets,
    readTickIndex,
    readTrait,
    requirePlayerId,
    setTrait,
    writeCommand,
    type AnyCommandHandle,
    type AuthoritativeStep,
    type CommandField,
    type Entity,
    type PlayerEntity,
    type TicketRecord,
    type World,
} from "@spawnite/engine/core";
import {
    addPlayer,
    dropPlayer,
    rejoinPlayer,
    removePlayer,
    runAuthoritativeSystemForTest,
    setCreatorClaim,
    type CreateTestWorld,
    type CreateTestWorldResult,
} from "@spawnite/engine/testing";
import { expect, vi } from "vitest";
import {
    CourtSwitch,
    readEntityCourt,
    runInCourt,
    setCourtSwitch,
    sharedCourt,
} from "../../src/arena/courts";
import {
    BallTrait,
    findBall,
    launchBall,
    RallyPhase,
    RallyTrait,
} from "../../src/ball/ball";
import { BallHitEvent } from "../../src/ball/hits";
import { botDrivers } from "../../src/bots/botDrivers";
import { readCourt } from "../../src/bots/court";
import { CarTrait, facingBlueYaw, resetCar } from "../../src/car/car";
import { game } from "../../src/game";
import {
    CourseAction,
    CourseId,
    findPracticeActivity,
    FlightCourseTrait,
    LessonAction,
    LessonId,
    LessonTrait,
    PracticeActivityTrait,
    PracticeBallKind,
    PracticePhase,
    PracticeRepResolvedEvent,
} from "../../src/practice/activity";
import { driveRings } from "../../src/practice/lessonPose";
import { LitBallStrength } from "../../src/practice/litBall";
import { findCourse } from "../../src/practice/courses";
import { DrillKind, drills } from "../../src/practice/drills";
import { PracticeProgressTrait } from "../../src/practice/progress";
import { room } from "../../src/room";
import { tuning } from "../../src/tuning/tuning";
import {
    findLobby,
    lobbies,
    LobbyTrait,
    LobbyView,
} from "../../src/lobby/lobby";
import {
    findMatchEntity,
    MatchPhase,
    MatchTrait,
} from "../../src/rules/matchState";
import { startMatch } from "../../src/rules/rally";
import { practiceAtOnce } from "../practice/practiceRoom";

/** The scenes: what a referee records on the sender's court on the tick
 *  the command lands. */
export enum Outcome {
    /** A flight course's run lands on its end pad after its last ring. */
    CourseFinish = "course-finish",
    /** An open drill's ball comes down. */
    Landing = "landing",
    /** The last ring clears the drive lesson. */
    LessonClear = "lesson-clear",
    /** A car's hit on the shared court's ball, where bots tally touches. */
    Hit = "hit",
    /** The server's hit on the held serve of a match on the shared court. */
    Serve = "serve",
}

/** Where a scene's outcome is: on Bo's own court, or on the shared
 *  court, where Ada, the party's leader, practices alone. */
export enum Court {
    Private = "private",
    Shared = "shared",
}

/** The scenes the matrix runs: each outcome on each court, and the hit and
 *  the serve on the shared court, the court whose bots tally touches and
 *  whose match a referee keeps. */
export const scenes = [
    { outcome: Outcome.CourseFinish, court: Court.Private },
    { outcome: Outcome.CourseFinish, court: Court.Shared },
    { outcome: Outcome.Landing, court: Court.Private },
    { outcome: Outcome.Landing, court: Court.Shared },
    { outcome: Outcome.LessonClear, court: Court.Private },
    { outcome: Outcome.LessonClear, court: Court.Shared },
    { outcome: Outcome.Hit, court: Court.Shared },
    { outcome: Outcome.Serve, court: Court.Shared },
] as const;

export type SceneKind = (typeof scenes)[number];

/** A circuit beside First Flight, for a switch on a finish's tick. */
export const otherCourse = CourseId.BaySteps;

/** Who sends a case's command: the player on the scene's court, or the
 *  party's leader, who stands on the shared court in every scene. */
export enum Sender {
    Own = "own",
    Leader = "leader",
}

/** What a scene's world holds: the made world, its two players, and the
 *  records its test plugin keeps. */
export interface Scene {
    made: CreateTestWorldResult;
    ada: PlayerEntity;
    bo: PlayerEntity;
    outcome: Outcome;
    court: Court;
    /** The player whose court the outcome is on. */
    owner: PlayerEntity;
    /** Each rep result emitted, with its epoch. */
    resolved: number[];
    /** The shared court's tally of touches after each tick's bots. */
    tallies: { tick: number; touches: number; launches: number }[];
    /** Each hit on the shared court's ball, by the launch it made. */
    hits: { launch: number }[];
    /** The owner's progress as the owner left the room. */
    progressOnLeave: KeptProgress | null;
}

/** What a case reads of a player's progress. */
export interface KeptProgress {
    isCourseCleared: boolean;
    bestTicks: number | null;
    clearedLessons: readonly LessonId[];
}

/** `player`'s progress as a case reads it. */
export function readKeptProgress(player: Entity): KeptProgress | null {
    const progress = player.get(PracticeProgressTrait);
    if (!progress) return null;
    const course = progress.courses[CourseId.BayFirstFlight];
    return {
        isCourseCleared: course?.isCleared ?? false,
        bestTicks: course?.bestTicks ?? null,
        clearedLessons: [...progress.clearedLessons],
    };
}

export const records = new WeakMap<
    World,
    Pick<Scene, "resolved" | "tallies" | "hits" | "owner" | "progressOnLeave">
>();

export const listen = definePlugin(() => ({
    name: "test-same-tick-matrix",
    //  After the game's own, so the owner's progress holds what its leave
    //  settled.
    onPlayerLeave: ({ step, player }) => {
        const kept = records.get(step.world);
        if (kept && player === kept.owner)
            kept.progressOnLeave = readKeptProgress(player);
    },
    systems: [
        defineSystem({
            name: "listen",
            phase: Phase.Rules,
            after: [botDrivers.systems.bots],
            run: (step: AuthoritativeStep) => {
                const kept = records.get(step.world);
                if (!kept) return;
                for (const { record } of readEvents(
                    step,
                    PracticeRepResolvedEvent,
                ))
                    if (record.isTerminal) kept.resolved.push(record.repEpoch);
                runInCourt(step.world, sharedCourt, () => {
                    const ball = findBall(step.world);
                    for (const { record } of readEvents(step, BallHitEvent, {
                        entity: ball,
                    }))
                        kept.hits.push({ launch: record.launch });
                    kept.tallies.push({
                        tick: readTickIndex(step.tick),
                        touches: readCourt(step, readGameSeconds(step)).touches,
                        launches: ball
                            ? (readTrait(ball, FlightTrait)?.launches ?? 0)
                            : 0,
                    });
                });
            },
        }),
    ],
}));

/** Writes `handle` for `player`, landing on the next tick. */
export function send(
    made: CreateTestWorldResult,
    player: Entity,
    handle: AnyCommandHandle,
    payload: Record<string, unknown>,
) {
    return runAuthoritativeSystemForTest(made, (step) =>
        writeCommand(step, player, {
            command: handle,
            //  The matrix builds each payload from the handle's own fields,
            //  so no one type names it.
            payload: payload as never,
        }),
    );
}

/** Steps until `player`'s command `requestId` settles, and answers it. */
export function settle(
    made: CreateTestWorldResult,
    player: Entity,
    requestId: number,
) {
    for (let tick = 0; tick < 4; tick++) {
        const result = findCommandResult(made.world, player, requestId);
        if (result) return result;
        made.step(1);
    }
    throw new Error(`Command ${requestId} never settled.`);
}

/** The game's world with Ada, the party's leader, and Bo, both creators.
 *  A private scene turns every switch on. A shared one turns on the drills'
 *  alone, which takes Bo to a court of Bo's own, so Ada's course and lesson
 *  run on the shared court, as a party of one's do. */
export function openWorld(
    createTestWorld: CreateTestWorld,
    { outcome, court }: SceneKind,
) {
    const made = createTestWorld({
        //  The listener first, since a leave runs the plugins' hooks last
        //  to first, so its own runs after the game's.
        plugins: [listen(), ...game.plugins, practiceAtOnce()],
        room,
        kind: "lobby",
    });
    const ada = addPlayer(made.world, { name: "Ada" });
    const bo = addPlayer(made.world, { name: "Bo" });
    setCreatorClaim(made.world, ada, true);
    setCreatorClaim(made.world, bo, true);
    made.step(3);
    runAuthoritativeSystemForTest(made, (step) => {
        for (const which of Object.values(CourtSwitch))
            setCourtSwitch(step, {
                which,
                isOn: court === Court.Private || which === CourtSwitch.Drill,
            });
    });
    made.step(5);
    const scene: Scene = {
        made,
        ada,
        bo,
        outcome,
        court,
        owner: court === Court.Shared ? ada : bo,
        resolved: [],
        tallies: [],
        hits: [],
        progressOnLeave: null,
    };
    records.set(made.world, scene);
    return scene;
}

/** The record of `player`'s court. */
export function findCourtRecord(world: World, player: Entity) {
    let found: Entity | undefined;
    runInCourt(world, readEntityCourt(player), () => {
        found = findPracticeActivity(world);
    });
    if (!found) throw new Error("The court holds no practice record.");
    return found;
}

/** The stamps a court command carries for `player`'s court. */
export function readStamps(world: World, player: Entity) {
    const activity = findCourtRecord(world, player).get(PracticeActivityTrait);
    return {
        expectedActivityId: activity?.activityId ?? 0,
        expectedEpoch: activity?.repEpoch ?? 0,
    };
}

/** Sends `player` a command and requires it accepted. */
export async function sendAccepted(
    scene: Scene,
    player: Entity,
    handle: AnyCommandHandle,
    payload: Record<string, unknown>,
) {
    const stamps: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(
        readStamps(scene.made.world, player),
    ))
        if (key in (handle.fields ?? {})) stamps[key] = value;
    if (isCreatorCommand(handle)) {
        const sent = sendAsLocal(scene, handle, { ...stamps, ...payload });
        scene.made.step(2);
        const result = await sent;
        expect(result.status, JSON.stringify(result)).toBe("accepted");
        return;
    }
    const id = send(scene.made, player, handle, { ...stamps, ...payload });
    const result = settle(scene.made, player, id);
    expect(result.status, JSON.stringify(result)).toBe("accepted");
}

/** Whether `handle` is a creator's tool, which the room admits from the
 *  creator's own page alone, never from a bot's write. */
export function isCreatorCommand(handle: AnyCommandHandle) {
    return "creator" in handle && handle.creator === true;
}

/** Sends `handle` as the world's local player, Ada, the creator, landing on
 *  the next tick as a page's command does between two ticks. */
export function sendAsLocal(
    scene: Scene,
    handle: AnyCommandHandle,
    payload: Record<string, unknown>,
) {
    const [car] = readControlled(scene.made.world, scene.ada, CarTrait);
    return sendCommand(
        scene.made.world,
        handle,
        //  Built from the handle's own fields, so no one type names it.
        payload as never,
        ...((isActingThrough(handle) && car ? [{ entity: car }] : []) as []),
    );
}

/** Primes each scene's court before its outcome's tick. */
export async function primeScene(
    createTestWorld: CreateTestWorld,
    kind: SceneKind,
) {
    const scene = openWorld(createTestWorld, kind);
    const { made, ada, bo, owner } = scene;
    //  On a shared scene, Bo practices a drill alone, the other court.
    if (kind.court === Court.Shared || kind.outcome === Outcome.Landing)
        await sendAccepted(scene, bo, drills.commands.startDrill, {
            drill: DrillKind.Smash,
        });
    switch (kind.outcome) {
        case Outcome.CourseFinish:
            await sendAccepted(
                scene,
                owner,
                drills.commands.startFlightCourse,
                {
                    courseId: CourseId.BayFirstFlight,
                },
            );
            break;
        case Outcome.LessonClear:
            await sendAccepted(scene, owner, drills.commands.startLesson, {
                lessonId: LessonId.Drive,
            });
            break;
        case Outcome.Hit:
            await sendAccepted(
                scene,
                ada,
                botDrivers.commands.playWithBots,
                {},
            );
            break;
        case Outcome.Serve:
            //  The serve waits for the case's hit, not for the room's lob.
            await sendAccepted(scene, ada, tuning.commands.setTuning, {
                key: "serveClockSeconds",
                value: 20,
            });
            await sendAccepted(
                scene,
                ada,
                botDrivers.commands.playWithBots,
                {},
            );
            runAuthoritativeSystemForTest(made, (step) =>
                runInCourt(step.world, sharedCourt, () => {
                    if (!startMatch(step)) throw new Error("No match starts.");
                }),
            );
            //  Through the countdown to the held serve.
            for (let tick = 0; tick < 900 && !isServing(made.world); tick++)
                made.step(1);
            if (!isServing(made.world)) throw new Error("No serve is held.");
            break;
        case Outcome.Landing:
            break;
    }
    made.step(5);
    return scene;
}

/** Lands the owner's car on First Flight's end pad after its last ring,
 *  running, so a referee calls the finish on the next tick. */
export function arrangeFinish(step: AuthoritativeStep, scene: Scene) {
    runInCourt(step.world, readEntityCourt(scene.owner), () => {
        const record = findPracticeActivity(step.world);
        const course = record?.get(FlightCourseTrait);
        const layout = course ? findCourse(course.courseId) : null;
        if (!record || !layout) throw new Error("No course runs.");
        setTrait(step, record, FlightCourseTrait, {
            phase: PracticePhase.Running,
            startTick: readTickIndex(step.tick) - 300,
            gateIndex: layout.gates.length,
        });
        const [car] = readControlled(step.world, scene.owner, CarTrait);
        if (!car) throw new Error("The owner drives no car.");
        const [x, y, z] = layout.endPad.center;
        //  On the end deck, which stands outdoors over the beach or the bay.
        resetCar(step, car, { x, y, z, yaw: 0 });
    });
}

/** Launches the owner's ball to come down on the sand on the next tick. */
export function arrangeLanding(step: AuthoritativeStep, scene: Scene) {
    runInCourt(step.world, readEntityCourt(scene.owner), () => {
        const radius = findBall(step.world)?.get(BallTrait)?.radius ?? 1;
        launchBall(step, {
            position: { x: 4, y: radius + 0.02, z: 0 },
            velocity: { x: 0, y: -3, z: 0 },
        });
    });
}

/** Puts the owner's car in the drive's last ring, the others taken, which
 *  clears the drive lesson on the next tick. */
export function arrangeLessonClear(step: AuthoritativeStep, scene: Scene) {
    runInCourt(step.world, readEntityCourt(scene.owner), () => {
        const [car] = readControlled(step.world, scene.owner, CarTrait);
        const record = findPracticeActivity(step.world);
        const ring = driveRings.at(-1);
        if (!car || !record || !ring) throw new Error("No ring to take.");
        setTrait(step, record, LessonTrait, { beat: driveRings.length - 1 });
        resetCar(step, car, { x: ring.x, z: ring.z, yaw: facingBlueYaw });
    });
}

/** Launches the shared court's ball onto the owner's roof, so the room's
 *  own hit test finds the contact on the next tick. */
export function arrangeHit(step: AuthoritativeStep, scene: Scene) {
    runInCourt(step.world, sharedCourt, () => {
        const [car] = readControlled(step.world, scene.owner, CarTrait);
        const centre = car?.get(CarTrait)?.centre;
        if (!centre) throw new Error("The owner drives no car.");
        launchBall(step, {
            position: { x: centre.x, y: centre.y + 3, z: centre.z },
            velocity: { x: 0, y: -120, z: 0 },
        });
    });
}

/** Whether the shared court's match holds its serve, unstruck. */
export function isServing(world: World) {
    return runInCourt(world, sharedCourt, () => {
        const record = findMatchEntity(world)?.get(MatchTrait);
        const ball = findBall(world);
        return (
            record?.phase === MatchPhase.Playing &&
            ball?.get(RallyTrait)?.phase === RallyPhase.Serving
        );
    });
}

/** Drops the held serve onto its server's car, which hits it on the next
 *  tick as a player's serve does. */
export function arrangeServe(step: AuthoritativeStep) {
    runInCourt(step.world, sharedCourt, () => {
        const server = findBall(step.world)?.get(RallyTrait)?.server;
        const centre = server?.get(CarTrait)?.centre;
        if (!centre) throw new Error("No server stands at the serve.");
        launchBall(step, {
            position: { x: centre.x, y: centre.y + 3, z: centre.z },
            velocity: { x: 0, y: -120, z: 0 },
        });
    });
}

/** How a case sends its command: who, and the fields set beside the
 *  stamps and each field's first value. */
export interface CommandFixture {
    sender: Sender;
    /** A reset of the player's progress, which the player asked for, so it
     *  clears whatever the tick's referee saved before it. */
    isProgressReset?: true;
    /** A placement of the ball the sender asked for, a fresh flight, so a
     *  hit before it on the tick is the old flight's. */
    isRelaunch?: true;
    /** Why no scene accepts the command, where none can. */
    neverAccepted?: string;
    /** One case each. Leave it out for one case with the first values. */
    payloads?: (scene: Scene) => Record<string, unknown>[];
}

/** A command no case sends, with why. */
export interface NoFixture {
    reason: string;
}

export const own = { sender: Sender.Own } satisfies CommandFixture;
export const leader = { sender: Sender.Leader } satisfies CommandFixture;

/** Each value of `values` as `field`, one case each. */
export function each(field: string, values: readonly unknown[]) {
    return () => values.map((value) => ({ [field]: value }));
}

/** Why no practice scene accepts one of the engine's match commands. */
const engineMatchOnly =
    "The engine's match commands act on a match its queue made, which no practice scene holds: Sandshot's own match runs under its rallies.";

/** Why no practice scene accepts a party's command. */
const partyRoomOnly =
    "A party's commands run in a hosted room's party mode, which a test world's lobby is not in.";

/** Every command the game registers, by its handle's name. */
export const fixtures: Record<string, CommandFixture | NoFixture> = {
    //  A creator's tools come from the creator, Ada, the world's local
    //  player, as a creator's page sends them.
    "tuning.setTuning": {
        sender: Sender.Leader,
        //  A radius respawns the ball, a drag relaunches it, and the sand's
        //  restart decides a course's run.
        payloads: () => [
            { key: "ballRadius", value: 1 },
            { key: "ballDrag", value: 0.003 },
            { key: "courseSandRestarts", value: 0 },
        ],
    },
    "tuning.applyTuningPreset": leader,
    "arenas.rebuildArena": leader,
    "car-look.setPaint": own,
    "car-look.setNumber": own,
    "car-look.setLivery": {
        sender: Sender.Own,
        neverAccepted:
            "A livery is offered only where the game turns its choice on, which no scene does.",
    },
    "balls.hit": {
        reason: "A page's hit only confirms a contact the room's own hit test makes on every car each tick, which the hit scene arranges.",
    },
    "balls.set": {
        neverAccepted:
            "A set needs the ball slow and in the setter's reach, which no scene's outcome tick holds.",
        sender: Sender.Own,
        payloads: (scene) => [
            {
                ball: findInOwnCourt(scene, () => findBall(scene.made.world)),
            },
        ],
    },
    "balls.placeBall": {
        sender: Sender.Leader,
        isRelaunch: true,
        payloads: () => [
            { x: 2, y: 3, z: 0, vx: 0, vy: 2, vz: 0, atHold: false },
            { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, atHold: true },
        ],
    },
    "balls.feedSlowBall": leader,
    "matches.start": { sender: Sender.Leader, neverAccepted: engineMatchOnly },
    "matches.restart": {
        sender: Sender.Leader,
        neverAccepted: engineMatchOnly,
    },
    "matches.reset": { sender: Sender.Leader, neverAccepted: engineMatchOnly },
    "matches.join": { sender: Sender.Leader, neverAccepted: engineMatchOnly },
    "matches.leave": { sender: Sender.Leader, neverAccepted: engineMatchOnly },
    "matches.spectate": {
        sender: Sender.Leader,
        neverAccepted: engineMatchOnly,
    },
    "matches.ready": { sender: Sender.Leader, neverAccepted: engineMatchOnly },
    "matches.forfeit": {
        sender: Sender.Leader,
        neverAccepted: engineMatchOnly,
    },
    "matches.returnPlayer": {
        sender: Sender.Leader,
        neverAccepted: engineMatchOnly,
    },
    "matches.playAgain": {
        sender: Sender.Leader,
        neverAccepted: engineMatchOnly,
    },
    "matches.cancelSearch": {
        sender: Sender.Leader,
        neverAccepted: engineMatchOnly,
    },
    "rallies.startMatch": leader,
    "rallies.endMatch": leader,
    "rallies.tryPointEffect": {
        sender: Sender.Leader,
        neverAccepted:
            "The trial takes a creator's point effect, which the first values leave empty, and it moves no court's attempt.",
    },
    "drills.stepShot": {
        sender: Sender.Own,
        payloads: each("direction", ["next", "previous"]),
    },
    "drills.practiceBall": {
        sender: Sender.Own,
        payloads: each("kind", Object.values(PracticeBallKind)),
    },
    "drills.resetOwnCar": own,
    "drills.startLesson": {
        sender: Sender.Own,
        payloads: each("lessonId", [LessonId.Drive]),
    },
    "drills.lessonAction": {
        sender: Sender.Own,
        payloads: each("action", Object.values(LessonAction)),
    },
    "drills.startFlightCourse": {
        sender: Sender.Own,
        //  The same circuit again, a switch to another, and the reserved
        //  circuit, not built, which the room refuses.
        payloads: each("courseId", [
            CourseId.BayFirstFlight,
            otherCourse,
            CourseId.FullFlight,
        ]),
    },
    "drills.courseAction": {
        sender: Sender.Own,
        payloads: each("action", Object.values(CourseAction)),
    },
    "drills.startDrill": {
        sender: Sender.Own,
        payloads: each("drill", [DrillKind.Smash, DrillKind.Hang]),
    },
    "drills.resetDrill": own,
    "drills.setDrillSpawn": own,
    "drills.launchLitBall": {
        sender: Sender.Own,
        payloads: each("strength", Object.values(LitBallStrength)),
    },
    "drills.nextDrill": own,
    "drills.previousDrill": own,
    "drills.freePlay": own,
    "drills.leavePrivateCourt": own,
    "parties.invite": {
        neverAccepted: partyRoomOnly,
        sender: Sender.Leader,
        payloads: (scene) => [{ player: scene.bo }],
    },
    "parties.accept": { sender: Sender.Leader, neverAccepted: partyRoomOnly },
    "parties.leave": { sender: Sender.Own, neverAccepted: partyRoomOnly },
    "parties.kick": {
        neverAccepted: partyRoomOnly,
        sender: Sender.Leader,
        payloads: (scene) => [{ player: scene.bo }],
    },
    "parties.setInvitePermission": {
        sender: Sender.Leader,
        neverAccepted: partyRoomOnly,
    },
    "parties.setLeader": {
        neverAccepted: partyRoomOnly,
        sender: Sender.Leader,
        payloads: (scene) => [{ player: scene.bo }],
    },
    "lobbies.openPrivateMatchSetup": leader,
    "lobbies.choosePrivateSide": {
        sender: Sender.Leader,
        neverAccepted:
            "It acts on an open private setup, which no scene holds: the setup's own command is the one a scene sends.",
    },
    "lobbies.choosePrivateBotSkill": {
        sender: Sender.Leader,
        neverAccepted:
            "It acts on an open private setup, which no scene holds: the setup's own command is the one a scene sends.",
    },
    "lobbies.startPrivateMatch": {
        sender: Sender.Leader,
        neverAccepted:
            "It acts on an open private setup, which no scene holds: the setup's own command is the one a scene sends.",
    },
    "lobbies.endPrivateMatch": {
        sender: Sender.Leader,
        neverAccepted:
            "It acts on a private match under way, which no practice scene holds.",
    },
    "lobbies.playCasual": leader,
    "lobbies.cancelSearch": {
        sender: Sender.Leader,
        neverAccepted:
            "It acts on a pending search, which no scene holds: the play-in-place transition runs a search's answer.",
    },
    "lobbies.playRanked": {
        sender: Sender.Leader,
        neverAccepted:
            "Ranked needs the platform's sign-in, which a test world lacks: Casual's case runs the same search.",
    },
    "lobbies.practice": leader,
    "lobbies.backToMenu": leader,
    "lobbies.goHome": {
        sender: Sender.Leader,
        neverAccepted:
            "It acts on a match room's trip home, which no practice scene holds.",
    },
    "lobbies.leaveMatch": {
        sender: Sender.Leader,
        neverAccepted:
            "It acts on a match room's match, which no practice scene holds.",
    },
    "lobbies.leaveResult": {
        sender: Sender.Leader,
        neverAccepted:
            "It acts on a match room's result, which no practice scene holds.",
    },
    "lobbies.removePartyMember": {
        sender: Sender.Leader,
        payloads: (scene) => [{ player: scene.bo }],
    },
    "bot-drivers.playWithBots": leader,
    "bot-drivers.clearBots": leader,
    "player-settings.keepSettings": own,
    "practice-progress.dismissOnboarding": own,
    "practice-progress.resetPracticeProgress": {
        sender: Sender.Own,
        isProgressReset: true,
    },
};

/** The room's own transitions beside the commands: each runs between the
 *  arranged tick and the next, as a room runs a join, a drop and a leave
 *  between two steps, or inside the step, as the lobby publishes a found
 *  match. Each makes its scene again, since a checkpoint holds no player
 *  a later join or leave changes. */
export enum Transition {
    FoundMatch = "found-match",
    Disconnect = "disconnect",
    Leave = "leave",
    PartyGrows = "party-grows",
    /** A queueless room answers the leader's Casual, so the party plays
     *  in place. */
    PlayInPlace = "play-in-place",
}

/** Whether `handle` acts through the sender's controlled entity, its car. */
export function isActingThrough(handle: AnyCommandHandle) {
    return "entity" in handle && handle.entity === true;
}

/** Every registered command's handle, by name. */
export function readHandles() {
    const handles = new Map<string, AnyCommandHandle>();
    for (const plugin of game.plugins)
        for (const handle of Object.values(plugin.commands ?? {}))
            handles.set(handle.name, handle);
    return handles;
}

/** A field's first value, as a fixture leaves it. */
export function readFirstValue(
    scene: Scene,
    sender: PlayerEntity,
    field: CommandField,
): unknown {
    switch (field.kind) {
        case CommandFieldKind.Number:
        case CommandFieldKind.Integer:
            return Math.max(field.min, Math.min(0, field.max));
        case CommandFieldKind.OneOf:
            return field.values?.[0] ?? "";
        case CommandFieldKind.Boolean:
            return false;
        case CommandFieldKind.Entity:
            return sender;
        case CommandFieldKind.Target:
            return findInOwnCourt(scene, () => findBall(scene.made.world));
        case CommandFieldKind.Vector3:
            return { x: 0, y: 0, z: 0 };
        case CommandFieldKind.Entities:
        case CommandFieldKind.Controlled:
        case CommandFieldKind.List:
            return [];
        case CommandFieldKind.PlayerText:
        case CommandFieldKind.WorldId:
            return "";
    }
}

/** What `read` answers on the court of the scene's owner. */
export function findInOwnCourt<Value>(scene: Scene, read: () => Value): Value {
    let value!: Value;
    runInCourt(scene.made.world, readEntityCourt(scene.owner), () => {
        value = read();
    });
    return value;
}

/** One case: a command and its payload, or a transition. */
export interface Case {
    name: string;
    sender?: Sender;
    isProgressReset?: true;
    isRelaunch?: true;
    handle?: AnyCommandHandle;
    payload?: Record<string, unknown>;
    transition?: Transition;
}

/** Every case of the command table, payloads built against `scene`. */
export function listCommandCases(scene: Scene): Case[] {
    const cases: Case[] = [];
    for (const [name, handle] of readHandles()) {
        const fixture = fixtures[name];
        if (!fixture || "reason" in fixture) continue;
        const sender = fixture.sender === Sender.Own ? scene.owner : scene.ada;
        const firsts: Record<string, unknown> = {};
        for (const [key, field] of Object.entries(handle.fields ?? {}))
            firsts[key] = readFirstValue(scene, sender, field);
        const stamps = readStamps(scene.made.world, sender);
        for (const payload of fixture.payloads?.(scene) ?? [{}]) {
            const sent = { ...firsts, ...payload };
            for (const key of Object.keys(stamps) as (keyof typeof stamps)[])
                if (key in firsts) sent[key] = stamps[key];
            cases.push({
                name: `${name} ${JSON.stringify(payload, readName)}`,
                sender: fixture.sender,
                handle,
                payload: sent,
                ...(fixture.isProgressReset && { isProgressReset: true }),
                ...(fixture.isRelaunch && { isRelaunch: true }),
            });
        }
    }
    return cases;
}

/** Names a player in a case's title rather than its entity. */
export function readName(_key: string, value: unknown) {
    return isEntityValue(value)
        ? (readTrait(value, PlayerTrait)?.name ?? "entity")
        : value;
}

export function isEntityValue(value: unknown): value is Entity {
    return (
        typeof value === "object" &&
        value !== null &&
        "id" in value &&
        typeof value.id === "function"
    );
}

/** What a case left: the owner's epoch before, each check's failure. */
export interface CaseResult {
    failures: string[];
    /** The command's answer, or null for a transition. */
    answer: string | null;
    /** The reason a refused command gave. */
    refusal: string | null;
    /** The other court as the case left it. */
    other: string;
}

/** The court a command from the owner must leave alone, as a line. */
export function readOtherCourt(scene: Scene) {
    const other = scene.owner === scene.ada ? scene.bo : scene.ada;
    const world = scene.made.world;
    const record = findCourtRecord(world, other);
    const activity = record.get(PracticeActivityTrait);
    let launches = -1;
    runInCourt(world, readEntityCourt(other), () => {
        const ball = findBall(world);
        launches = ball ? (readTrait(ball, FlightTrait)?.launches ?? 0) : -1;
    });
    return JSON.stringify({
        court: readEntityCourt(other),
        activity: activity?.activity,
        activityId: activity?.activityId,
        repEpoch: activity?.repEpoch,
        launches,
    });
}

/** The arrangement of the scene's outcome, in the tick before it. */
export function arrange(step: AuthoritativeStep, scene: Scene) {
    switch (scene.outcome) {
        case Outcome.CourseFinish:
            return arrangeFinish(step, scene);
        case Outcome.Landing:
            return arrangeLanding(step, scene);
        case Outcome.LessonClear:
            return arrangeLessonClear(step, scene);
        case Outcome.Hit:
            return arrangeHit(step, scene);
        case Outcome.Serve:
            return arrangeServe(step);
    }
}

/** A found match that names `player`, as the hosted queue publishes one
 *  for a ticket another room made. */
export function publishFound(player: PlayerEntity) {
    const ticket: TicketRecord = {
        id: "matrix-found" as TicketRecord["id"],
        queueName: "ranked",
        playerIds: [requirePlayerId("Cy")],
        waitingPlayerIds: [readPlayerId(player)],
        pool: null,
        joinRequest: null,
        joinedAtSeconds: 0,
        matchId: "matrix-match" as NonNullable<TicketRecord["matchId"]>,
        claimCount: 1,
    };
    vi.mocked(readTickets).mockReturnValue([ticket]);
    vi.mocked(isTicketMatchFound).mockReturnValue(true);
}

/** Runs `testCase` on `scene`, freshly primed, and checks the scene's
 *  invariants. A checkpoint cannot stand in for the priming: a restore
 *  moves a flying ball under its flight, and a case can remove a player
 *  the checkpoint holds. */
export async function runCase(
    scene: Scene,
    testCase: Case,
): Promise<CaseResult> {
    const { made, owner } = scene;
    scene.resolved.length = 0;
    scene.tallies.length = 0;
    scene.hits.length = 0;
    scene.progressOnLeave = null;
    const epoch = readStamps(made.world, owner).expectedEpoch;
    const sender = testCase.sender === Sender.Leader ? scene.ada : owner;
    //  The leader's Casual asks the queue, whose answer lands on the tick.
    if (testCase.transition === Transition.PlayInPlace) {
        const id = send(made, scene.ada, lobbies.commands.playCasual, {});
        const answer = settle(made, scene.ada, id);
        if (answer.status !== "accepted")
            throw new Error(`Casual was refused: ${JSON.stringify(answer)}`);
    }
    let requestId: number | null = null;
    runAuthoritativeSystemForTest(made, (step) => {
        arrange(step, scene);
        if (testCase.transition === Transition.PlayInPlace)
            emitEvent(step, QueueJoinedEvent, {
                request: 1,
                playerIds: [readPlayerId(scene.ada)],
                queueName: "casual",
                ticketId: null,
                isExisting: false,
                reason: QueueJoinRefusal.Unavailable,
                refused: [],
                retryAfterSeconds: null,
                waitingPlayerIds: [],
                waitingRefusal: null,
            });
        const { handle } = testCase;
        if (handle && !isCreatorCommand(handle)) {
            const [car] = readControlled(step.world, sender, CarTrait);
            requestId = writeCommand(step, sender, {
                command: handle,
                //  Built from the handle's own fields, so no one type
                //  names it.
                payload: testCase.payload as never,
                ...(isActingThrough(handle) && car ? { entity: car } : {}),
            } as never);
        }
        if (testCase.transition === Transition.FoundMatch) publishFound(owner);
    });
    let sentAsLocal: ReturnType<typeof sendAsLocal> | null = null;
    if (testCase.handle && isCreatorCommand(testCase.handle)) {
        if (sender !== scene.ada)
            throw new Error(
                `${testCase.name} is a creator's tool, which the creator, Ada, sends.`,
            );
        sentAsLocal = sendAsLocal(
            scene,
            testCase.handle,
            testCase.payload ?? {},
        );
    }
    switch (testCase.transition) {
        case Transition.Disconnect:
            dropPlayer(made.world, owner);
            break;
        case Transition.Leave:
            removePlayer(made.world, owner);
            break;
        case Transition.PartyGrows:
            addPlayer(made.world, { name: "Cy" });
            break;
        //  Found's tickets and the queue's answer stand before the tick,
        //  above.
        case Transition.FoundMatch:
        case Transition.PlayInPlace:
        case undefined:
            break;
    }
    made.step(3);
    if (testCase.transition === Transition.Disconnect) {
        rejoinPlayer(made.world, owner);
        made.step(2);
    }
    vi.mocked(readTickets).mockRestore();
    vi.mocked(isTicketMatchFound).mockRestore();
    const failures: string[] = [];
    //  The command's answer, which the census and the checks read.
    const settled = sentAsLocal
        ? await sentAsLocal
        : requestId === null
          ? null
          : (findCommandResult(made.world, sender, requestId) ?? null);
    const answer =
        sentAsLocal || requestId !== null
            ? (settled?.status ?? "unsettled")
            : null;
    const refusal =
        settled && "reason" in settled ? String(settled.reason) : null;
    if (answer === "unsettled") failures.push("the command never settled");
    //  The queue's answer opened the match in place for the party.
    if (
        testCase.transition === Transition.PlayInPlace &&
        findLobby(made.world)?.get(LobbyTrait)?.view !== LobbyView.Match
    )
        failures.push("the match in place never stood");
    switch (testCase.isProgressReset ? null : scene.outcome) {
        case Outcome.CourseFinish: {
            const progress =
                //  A leave, or a kick, settles the owner's progress as it
                //  goes.
                owner.isAlive()
                    ? readKeptProgress(owner)
                    : scene.progressOnLeave;
            if (!progress?.isCourseCleared)
                failures.push("the finish on the tick was not saved");
            else if ((progress.bestTicks ?? 0) > 302)
                failures.push(`the finish saved ${progress.bestTicks} ticks`);
            //  A switch to another circuit on the finish's tick runs it.
            if (
                testCase.handle === drills.commands.startFlightCourse &&
                testCase.payload?.courseId === otherCourse &&
                (answer !== "accepted" ||
                    readRun(scene)?.courseId !== otherCourse)
            )
                failures.push(
                    `the switch to ${otherCourse} answered ${answer} and runs ${readRun(scene)?.courseId}`,
                );
            break;
        }
        case Outcome.LessonClear: {
            const progress =
                //  A leave, or a kick, settles the owner's progress as it
                //  goes.
                owner.isAlive()
                    ? readKeptProgress(owner)
                    : scene.progressOnLeave;
            if (!progress?.clearedLessons.includes(LessonId.Drive))
                failures.push("the lesson's clear on the tick was not saved");
            break;
        }
        case Outcome.Landing: {
            const times = scene.resolved.filter((each) => each === epoch);
            if (times.length !== 1)
                failures.push(
                    `the landing's rep resolved ${times.length} times`,
                );
            break;
        }
        case Outcome.Hit:
            for (const tally of scene.tallies)
                if (
                    tally.touches > 0 &&
                    !scene.hits.some((hit) => hit.launch === tally.launches)
                )
                    failures.push(
                        `tick ${tally.tick} tallies ${tally.touches} touches on launch ${tally.launches}, which no hit made`,
                    );
            break;
        case Outcome.Serve:
            //  A serve its server struck on the tick opens the rally.
            if (
                !testCase.isRelaunch &&
                scene.hits.length > 0 &&
                isServing(made.world)
            )
                failures.push("the serve struck on the tick was never counted");
            break;
        //  A reset of progress saves nothing to check.
        case null:
            break;
    }
    return { failures, other: readOtherCourt(scene), answer, refusal };
}

/** Each pair of an outcome and a transition the matrix runs no case of,
 *  with why the two cannot meet on one tick, on every court or on the one
 *  named. */
export const apart: Partial<
    Record<
        | `${Outcome} x ${Transition}`
        | `${Outcome} on the ${Court} court x ${Transition}`,
        string
    >
> = {
    "lesson-clear x disconnect":
        "A dropped player sends no set press, and a press already sent lands on the tick after the drop, on the shared court.",
    "lesson-clear x leave":
        "A player who left sends no set press, and a press already sent is refused, its sender gone.",
    "serve x disconnect":
        "The drop lands before the tick's input, and a driver in the rejoin hold cannot serve, by the rally's rule, so the server's car is another's by the hit.",
    "course-finish on the shared court x play-in-place":
        "The leader's Casual ends a course on the shared court as its search starts, so no run stands when the queue answers.",
    "lesson-clear on the shared court x play-in-place":
        "The leader's Casual ends a lesson on the shared court as its search starts, so no lesson stands when the queue answers.",
    "serve x play-in-place":
        "A Casual press is refused while a match plays on the shared court, so no queue answer is owed.",
};

/** Why `kind`'s outcome and `transition` cannot meet, or undefined. */
export function readApart(kind: SceneKind, transition: Transition) {
    return (
        apart[`${kind.outcome} x ${transition}`] ??
        apart[`${kind.outcome} on the ${kind.court} court x ${transition}`]
    );
}

/** The private course scene's run, as the room holds it. */
export function readRun(scene: Scene) {
    return findCourtRecord(scene.made.world, scene.owner).get(
        FlightCourseTrait,
    );
}
