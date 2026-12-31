// @vitest-environment node
import {
    CommandStatus,
    createQuery,
    createGameWorld,
    readControlled,
    readAudienceMembers,
    readEach,
    readFlight,
    readGameSeconds,
    definePlugin,
    defineSystem,
    Phase,
    readEvents,
    readPlayerId,
    setTrait,
    type AuthoritativeStep,
    readTriggerOccupants,
    TransformTrait,
    sendCommand,
    spawn,
    type AudienceEntity,
    type Entity,
    type PlayerEntity,
    type Query,
    type World,
} from "@spawnite/engine/core";
import { afterEach, expect, it, onTestFinished } from "vitest";
import { holdControls } from "../car/driving";
import {
    findTuningEntity,
    isArenaRebuildPending,
    TuningRevisionTrait,
} from "../../src/tuning/tuning";
import { game } from "../../src/game";
import { BallTrait, findBall } from "../../src/ball/ball";
import { MatchTrait } from "../../src/rules/matchState";
import { readSeatedCars, startMatch } from "../../src/rules/rally";
import { Side, SideTrait } from "../../src/rules/sides";
import { Court } from "../../src/scenes/Court";
import { CarTrait, resetCar } from "../../src/car/car";
import {
    CourtAudienceTrait,
    CourtKind,
    CourtSwitch,
    readEntityCourt,
    readPlayerCourt,
    runInCourt,
    setCourtKind,
    setCourtSwitch,
    sharedCourt,
} from "../../src/arena/courts";
import {
    CourseId,
    LessonAction,
    LessonId,
    LessonTrait,
    findPracticeActivity,
    PracticeActivity,
    PracticeActivityTrait,
    PracticeRepResolvedEvent,
    readActivityStamp,
    readPracticeActivity,
} from "../../src/practice/activity";
import { findLobby, LobbyTrait, SearchState } from "../../src/lobby/lobby";
import {
    DrillKind,
    DrillTrait,
    DrillRefusal,
    drills,
    isKickoffHeld,
    practiceDrills,
    readDrill,
} from "../../src/practice/drills";
import { lobbies } from "../../src/lobby/lobby";
import {
    sendCourtCommand,
    sendLeavePrivateCourt,
} from "../../src/practice/courtSender";
import { advanceActivityId } from "../../src/practice/activityRoom";
import {
    addBot,
    BotRole,
    BotTrait,
    botDrivers,
} from "../../src/bots/botDrivers";
import { standDrillCourt, startPracticeRoom } from "../practice/practiceRoom";

//  Each player's own practice court in the lobby room: a drill opens a
//  court of the sender's own at the same place as the shared court, kept
//  apart by who sees it, while the party stays in one room.

const timeout = 120_000;
const balls = createQuery(BallTrait);
const cars = createQuery(CarTrait);
const bots = createQuery(BotTrait);

/** Every entity `query` holds on `world`, room or page, with its court. */
function readCourts(world: World, query: Query) {
    const found: { entity: Entity; court: number }[] = [];
    readEach(world, query, (_traits, entity) =>
        found.push({ entity, court: readEntityCourt(entity) }),
    );
    return found;
}

/** A lobby room with `names` joined, drills opening a court of their own
 *  unless `isDrillOn` is false. */
async function openLobby(
    names: string[],
    {
        isDrillOn = true,
        testPlugins = [],
    }: {
        isDrillOn?: boolean;
        testPlugins?: Parameters<typeof startPracticeRoom>[0]["testPlugins"];
    } = {},
) {
    const room = await startPracticeRoom({
        game,
        scene: () => null,
        seed: 1,
        testPlugins,
    });
    await room.runAuthoritativeSystem((step) =>
        setCourtSwitch(step, { which: CourtSwitch.Drill, isOn: isDrillOn }),
    );
    const pages = [];
    for (const [index, name] of names.entries())
        pages.push(await joinPlayer(room, name, index + 1));
    await room.play(1);
    return { room, pages };
}

function joinPlayer(
    room: Awaited<ReturnType<typeof startPracticeRoom>>,
    name: string,
    seed: number,
) {
    return room.joinPage({
        name,
        seed,
        link: { latencyMilliseconds: 0, jitterMilliseconds: 0 },
    });
}

function readCar(world: World, player: Entity) {
    const [car] = readControlled(world, player, CarTrait);
    if (!car) throw new Error("The player drives no car.");
    return car;
}

let close: (() => Promise<void>) | undefined;
afterEach(async () => {
    await close?.();
    close = undefined;
});

it(
    "opens a drill on a court of the sender's own, hidden from the shared court",
    async () => {
        const {
            room,
            pages: [ada],
        } = await openLobby(["Ada"]);
        close = () => room.close();
        const start = sendCommand(ada.world, drills.commands.startDrill, {
            ...readActivityStamp(ada.world),
            drill: DrillKind.Smash,
        });
        await room.play(0.3);
        expect((await start).status).toBe(CommandStatus.Accepted);
        const court = readEntityCourt(ada.player);
        expect(court).not.toBe(sharedCourt);
        expect(readEntityCourt(readCar(room.world, ada.player))).toBe(court);
        //  The room holds both courts' balls; Ada's page holds Ada's own.
        expect(
            readCourts(room.world, balls)
                .map((ball) => ball.court)
                .sort((left, right) => left - right),
        ).toEqual([sharedCourt, court]);
        expect(readCourts(ada.world, balls).map((ball) => ball.court)).toEqual([
            court,
        ]);

        //  A friend arrives on the shared court and sees only it.
        const bo = await joinPlayer(room, "Bo", 2);
        close = () => room.close();
        await room.play(0.5);
        expect(readEntityCourt(bo.player)).toBe(sharedCourt);
        expect(readCourts(bo.world, balls).map((ball) => ball.court)).toEqual([
            sharedCourt,
        ]);
        expect(readCourts(bo.world, cars).map((car) => car.court)).toEqual([
            sharedCourt,
        ]);
        expect(readCourts(ada.world, cars).map((car) => car.court)).toEqual([
            court,
        ]);
        expect(readEntityCourt(ada.player)).toBe(court);

        //  Ada's reset moves Ada's court's ball alone.
        const shared = readCourts(room.world, balls).find(
            (ball) => ball.court === sharedCourt,
        )?.entity;
        if (!shared) throw new Error("No shared ball.");
        const before = readFlight(room.world, shared, {
            atSeconds: readGameSeconds(room.world),
        })?.position.clone();
        const readRecords = () =>
            [sharedCourt, court].map((each) =>
                runInCourt(room.world, each, () => {
                    const record = findPracticeActivity(room.world);
                    const held = record?.get(DrillTrait);
                    return {
                        drill: held?.drill,
                        resets: held?.resets,
                        resetBy: held?.resetBy,
                        activityId: record?.get(PracticeActivityTrait)
                            ?.activityId,
                    };
                }),
            );
        const [sharedBefore, ownBefore] = readRecords();
        const reset = sendCommand(
            ada.world,
            drills.commands.resetDrill,
            readActivityStamp(ada.world),
        );
        await room.play(0.3);
        expect((await reset).status).toBe(CommandStatus.Accepted);
        const after = readFlight(room.world, shared, {
            atSeconds: readGameSeconds(room.world),
        })?.position;
        expect(after?.distanceTo(before ?? after)).toBeLessThan(1e-6);
        //  Ada's record took the reset, and the shared record kept its drill,
        //  its resets and its identity.
        const [sharedAfter, ownAfter] = readRecords();
        expect(sharedAfter).toEqual(sharedBefore);
        expect(ownAfter).toEqual({
            ...ownBefore,
            drill: DrillKind.Smash,
            resets: (ownBefore?.resets ?? 0) + 1,
            resetBy: readPlayerId(ada.player),
        });

        //  Free play is the shared court's: Ada comes back to it.
        const back = sendCommand(
            ada.world,
            drills.commands.freePlay,
            readActivityStamp(ada.world),
        );
        await room.play(0.5);
        expect((await back).status).toBe(CommandStatus.Accepted);
        expect(readEntityCourt(ada.player)).toBe(sharedCourt);
        expect(readCourts(room.world, balls).map((ball) => ball.court)).toEqual(
            [sharedCourt],
        );
        for (const page of [ada, bo]) {
            expect(
                readCourts(page.world, balls).map((ball) => ball.court),
            ).toEqual([sharedCourt]);
            expect(readCourts(page.world, cars)).toHaveLength(2);
        }
    },
    timeout,
);

it(
    "closes a dropped player's court, who comes back on the shared court",
    async () => {
        const {
            room,
            pages: [ada],
        } = await openLobby(["Ada"]);
        close = () => room.close();
        const start = sendCommand(ada.world, drills.commands.startDrill, {
            ...readActivityStamp(ada.world),
            drill: DrillKind.Smash,
        });
        await room.play(0.3);
        expect((await start).status).toBe(CommandStatus.Accepted);
        expect(readEntityCourt(ada.player)).not.toBe(sharedCourt);
        await ada.drop();
        await room.play(0.3);
        expect(readEntityCourt(ada.player)).toBe(sharedCourt);
        expect(readCourts(room.world, balls).map((ball) => ball.court)).toEqual(
            [sharedCourt],
        );
        await ada.rejoin();
        await room.play(0.5);
        expect(readCourts(ada.world, balls).map((ball) => ball.court)).toEqual([
            sharedCourt,
        ]);
    },
    timeout,
);

it(
    "leaves the own court by its exit, and refuses the exit on the shared court",
    async () => {
        const {
            room,
            pages: [ada],
        } = await openLobby(["Ada"]);
        close = () => room.close();
        const early = sendCommand(
            ada.world,
            drills.commands.leavePrivateCourt,
            readActivityStamp(ada.world),
        );
        await room.play(0.2);
        expect(await early).toMatchObject({
            status: CommandStatus.Refused,
            reason: DrillRefusal.NoPrivateCourt,
        });
        //  The drill after Free play in the picker's order.
        const first = practiceDrills[1];
        if (!first) throw new Error("No drill after Free play.");
        const start = sendCommand(ada.world, drills.commands.startDrill, {
            ...readActivityStamp(ada.world),
            drill: first,
        });
        await room.play(0.3);
        expect((await start).status).toBe(CommandStatus.Accepted);
        //  Stepping through the drills on the own court passes over Free
        //  play rather than leaving.
        const previous = sendCommand(
            ada.world,
            drills.commands.previousDrill,
            readActivityStamp(ada.world),
        );
        await room.play(0.3);
        expect((await previous).status).toBe(CommandStatus.Accepted);
        expect(readEntityCourt(ada.player)).not.toBe(sharedCourt);
        const leave = sendCommand(
            ada.world,
            drills.commands.leavePrivateCourt,
            readActivityStamp(ada.world),
        );
        await room.play(0.3);
        expect((await leave).status).toBe(CommandStatus.Accepted);
        expect(readEntityCourt(ada.player)).toBe(sharedCourt);
    },
    timeout,
);

it(
    "keeps a drill on the shared court while drills open no court of their own",
    async () => {
        const {
            room,
            pages: [ada],
        } = await openLobby(["Ada"], { isDrillOn: false });
        close = () => room.close();
        const start = sendCommand(ada.world, drills.commands.startDrill, {
            ...readActivityStamp(ada.world),
            drill: DrillKind.Smash,
        });
        await room.play(0.3);
        expect((await start).status).toBe(CommandStatus.Accepted);
        expect(readEntityCourt(ada.player)).toBe(sharedCourt);
        expect(readCourts(room.world, balls).map((ball) => ball.court)).toEqual(
            [sharedCourt],
        );
    },
    timeout,
);

it(
    "opens a member's own court for a drill, and keeps the member's drill the leader's while drills open none",
    async () => {
        const {
            room,
            pages: [ada, bo],
        } = await openLobby(["Ada", "Bo"]);
        close = () => room.close();
        const start = sendCommand(bo.world, drills.commands.startDrill, {
            ...readActivityStamp(bo.world),
            drill: DrillKind.Smash,
        });
        await room.play(0.3);
        expect((await start).status).toBe(CommandStatus.Accepted);
        expect(readEntityCourt(bo.player)).not.toBe(sharedCourt);
        expect(readEntityCourt(ada.player)).toBe(sharedCourt);
        const leaderLeave = sendCommand(
            ada.world,
            drills.commands.leavePrivateCourt,
            readActivityStamp(ada.world),
        );
        const back = sendCommand(
            bo.world,
            drills.commands.leavePrivateCourt,
            readActivityStamp(bo.world),
        );
        await room.play(0.3);
        expect(await leaderLeave).toMatchObject({
            reason: DrillRefusal.NoPrivateCourt,
        });
        expect((await back).status).toBe(CommandStatus.Accepted);
        await room.runAuthoritativeSystem((step) =>
            setCourtSwitch(step, { which: CourtSwitch.Drill, isOn: false }),
        );
        const refused = sendCommand(bo.world, drills.commands.startDrill, {
            ...readActivityStamp(bo.world),
            drill: DrillKind.Smash,
        });
        await room.play(0.3);
        expect(await refused).toMatchObject({
            status: CommandStatus.Refused,
            reason: DrillRefusal.NotLeader,
        });
        expect(readEntityCourt(bo.player)).toBe(sharedCourt);
    },
    timeout,
);

//  The fence's third ordering case: another step of the room's moves the
//  sender back between an entry and a press stamped before it. The shared
//  court's identity did not move, so the press lands there, on the court
//  the sender is on. Raising the shared court's identity for a returning
//  player would refuse it, behind the same field.
it(
    "applies on the shared court a reset stamped before an entry that a private setup has since undone",
    async () => {
        const {
            room,
            pages: [ada],
        } = await openLobby(["Ada"]);
        close = () => room.close();
        const beforeEntry = readActivityStamp(ada.world);
        const start = sendCommand(ada.world, drills.commands.startDrill, {
            ...beforeEntry,
            drill: DrillKind.Smash,
        });
        await room.play(0.3);
        expect((await start).status).toBe(CommandStatus.Accepted);
        expect(readEntityCourt(ada.player)).not.toBe(sharedCourt);
        const setup = sendCommand(
            ada.world,
            lobbies.commands.openPrivateMatchSetup,
            {},
        );
        await room.play(0.3);
        expect((await setup).status).toBe(CommandStatus.Accepted);
        expect(readEntityCourt(ada.player)).toBe(sharedCourt);
        //  Back out of the setup, and into Practice again.
        const menu = sendCommand(ada.world, lobbies.commands.backToMenu, {});
        await room.play(0.3);
        expect((await menu).status).toBe(CommandStatus.Accepted);
        const practice = sendCommand(ada.world, lobbies.commands.practice, {});
        await room.play(0.3);
        expect((await practice).status).toBe(CommandStatus.Accepted);
        const late = sendCommand(
            ada.world,
            drills.commands.resetDrill,
            beforeEntry,
        );
        await room.play(0.3);
        expect((await late).status).toBe(CommandStatus.Accepted);
        expect(readEntityCourt(ada.player)).toBe(sharedCourt);
    },
    timeout,
);

it(
    "holds a second next press made while the page's own entry is in flight, then sends it with the new identity",
    async () => {
        const {
            room,
            pages: [ada],
        } = await openLobby(["Ada"]);
        close = () => room.close();
        const presses = [
            sendCourtCommand(ada.world, drills.commands.nextDrill, {}),
            sendCourtCommand(ada.world, drills.commands.nextDrill, {}),
        ];
        await room.play(0.6);
        expect(await Promise.all(presses)).toMatchObject([
            { status: CommandStatus.Accepted },
            { status: CommandStatus.Accepted },
        ]);
        const court = readEntityCourt(ada.player);
        expect(court).not.toBe(sharedCourt);
        expect(
            runInCourt(room.world, court, () => readDrill(room.world).drill),
        ).toBe(practiceDrills[2]);
    },
    timeout,
);

it(
    "stamps a reset pressed while the page's own entry is in flight at the press, so the room refuses it for the court it left",
    async () => {
        const {
            room,
            pages: [ada],
        } = await openLobby(["Ada"]);
        close = () => room.close();
        const presses = [
            sendCourtCommand(ada.world, drills.commands.nextDrill, {}),
            sendCourtCommand(ada.world, drills.commands.resetDrill, {}),
        ];
        await room.play(0.6);
        expect(await Promise.all(presses)).toMatchObject([
            { status: CommandStatus.Accepted },
            {
                status: CommandStatus.Refused,
                reason: DrillRefusal.StaleActivity,
            },
        ]);
        expect(readEntityCourt(ada.player)).not.toBe(sharedCourt);
    },
    timeout,
);

it(
    "sends a picker press held behind a refused entry with the stamp it was pressed under",
    async () => {
        const {
            room,
            pages: [ada],
        } = await openLobby(["Ada"]);
        close = () => room.close();
        //  The shared court moves on before Ada's page hears of it, so both
        //  presses are made for an activity that is gone.
        await room.runAuthoritativeSystem((step) =>
            runInCourt(step.world, sharedCourt, () => {
                const record = findPracticeActivity(step.world);
                if (!record) throw new Error("No practice record.");
                advanceActivityId(step, record);
            }),
        );
        const presses = [
            sendCourtCommand(ada.world, drills.commands.startDrill, {
                drill: DrillKind.Smash,
            }),
            sendCourtCommand(ada.world, drills.commands.nextDrill, {}),
        ];
        await room.play(0.6);
        expect(await Promise.all(presses)).toMatchObject([
            {
                status: CommandStatus.Refused,
                reason: DrillRefusal.StaleActivity,
            },
            {
                status: CommandStatus.Refused,
                reason: DrillRefusal.StaleActivity,
            },
        ]);
        expect(readEntityCourt(ada.player)).toBe(sharedCourt);
    },
    timeout,
);

it(
    "sends no picker press held behind an entry whose answer the page lost to its leaving",
    async () => {
        const {
            room,
            pages: [ada],
        } = await openLobby(["Ada"]);
        close = () => room.close();
        const entry = sendCourtCommand(ada.world, drills.commands.startDrill, {
            drill: DrillKind.Smash,
        });
        const held = sendCourtCommand(ada.world, drills.commands.nextDrill, {});
        await ada.leave();
        expect(await entry).toMatchObject({ status: CommandStatus.Unknown });
        expect(await held).toMatchObject({
            status: CommandStatus.Unknown,
            requestId: 0,
        });
    },
    timeout,
);

it("sends no court command from a page that holds no practice record", async () => {
    const world = createGameWorld(game);
    onTestFinished(() => world.destroy());
    const answer = await sendCourtCommand(
        world,
        drills.commands.resetDrill,
        {},
    );
    expect(answer).toMatchObject({
        status: CommandStatus.Refused,
        reason: DrillRefusal.NoRecord,
    });
});

it(
    "sends a leave refused stale-activity once more only while the court's kind is unchanged",
    async () => {
        const {
            room,
            pages: [ada],
        } = await openLobby(["Ada"]);
        close = () => room.close();
        const start = sendCourtCommand(ada.world, drills.commands.startDrill, {
            drill: DrillKind.Smash,
        });
        await room.play(0.3);
        expect((await start).status).toBe(CommandStatus.Accepted);
        const court = readEntityCourt(ada.player);
        /** Moves `on`'s identity on, as a step of the room's would, and
         *  names `kind` as the court's. */
        const moveOn = (on: number, kind: CourtKind) =>
            room.runAuthoritativeSystem((step) =>
                runInCourt(step.world, on, () => {
                    const record = findPracticeActivity(step.world);
                    if (!record) throw new Error("No practice record.");
                    advanceActivityId(step, record);
                    setCourtKind(step, kind);
                }),
            );
        //  The kind is unchanged, so the refused leave goes once more.
        await moveOn(court, CourtKind.Drill);
        const retried = sendLeavePrivateCourt(ada.world);
        await room.play(0.6);
        expect((await retried).status).toBe(CommandStatus.Accepted);
        expect(readEntityCourt(ada.player)).toBe(sharedCourt);

        const again = sendCourtCommand(ada.world, drills.commands.startDrill, {
            drill: DrillKind.Smash,
        });
        await room.play(0.3);
        expect((await again).status).toBe(CommandStatus.Accepted);
        const next = readEntityCourt(ada.player);
        expect(next).not.toBe(sharedCourt);
        //  A lesson begun since the press is not left by the retry.
        await moveOn(next, CourtKind.Lesson);
        const kept = sendLeavePrivateCourt(ada.world);
        await room.play(0.6);
        expect(await kept).toMatchObject({
            status: CommandStatus.Refused,
            reason: DrillRefusal.StaleActivity,
        });
        expect(readEntityCourt(ada.player)).toBe(next);
    },
    timeout,
);

it(
    "throws in development on a court's read outside any court's pass while a private court is open",
    async () => {
        const {
            room,
            pages: [ada],
        } = await openLobby(["Ada"]);
        close = () => room.close();
        //  With only the shared court in use, a read outside a pass is fine.
        await room.runAuthoritativeSystem((step) => {
            expect(findBall(step.world)).toBeDefined();
        });
        const start = sendCourtCommand(ada.world, drills.commands.startDrill, {
            drill: DrillKind.Smash,
        });
        await room.play(0.3);
        expect((await start).status).toBe(CommandStatus.Accepted);
        await expect(
            room.runAuthoritativeSystem((step) => {
                findBall(step.world);
            }),
        ).rejects.toThrow(/outside runInCourt/);
    },
    timeout,
);

/** Each court's audience on `world`, by court. */
function readAudiences(world: World) {
    const byCourt = new Map<number, AudienceEntity>();
    readEach(world, createQuery(CourtAudienceTrait), ([{ court }], audience) =>
        byCourt.set(court, audience as AudienceEntity),
    );
    return byCourt;
}

/** The courts whose audience holds `player`. */
function readMemberships(world: World, player: PlayerEntity) {
    return [...readAudiences(world)]
        .filter(([, audience]) =>
            readAudienceMembers(world, audience).includes(player),
        )
        .map(([court]) => court);
}

it(
    "stands every court's audience on a fresh room, and keeps each person in one at every send",
    async () => {
        const room = await startPracticeRoom({
            game,
            scene: () => null,
            seed: 1,
        });
        close = () => room.close();
        await room.play(0.2);
        expect(
            [...readAudiences(room.world).keys()].sort(
                (left, right) => left - right,
            ),
        ).toEqual([0, 1, 2, 3, 4]);
        await room.runAuthoritativeSystem((step) =>
            setCourtSwitch(step, { which: CourtSwitch.Drill, isOn: true }),
        );
        const ada = await joinPlayer(room, "Ada", 1);
        const bo = await joinPlayer(room, "Bo", 2);
        await room.play(0.5);
        expect(readMemberships(room.world, ada.player)).toEqual([sharedCourt]);
        const start = sendCourtCommand(ada.world, drills.commands.startDrill, {
            drill: DrillKind.Smash,
        });
        //  Each tick's send finds each person in one audience alone.
        for (let tick = 0; tick < 20; tick++) {
            await room.play(1 / 60);
            for (const page of [ada, bo])
                expect(readMemberships(room.world, page.player)).toEqual([
                    readEntityCourt(page.player),
                ]);
        }
        expect((await start).status).toBe(CommandStatus.Accepted);
        expect(readEntityCourt(ada.player)).not.toBe(sharedCourt);
        const leave = sendLeavePrivateCourt(ada.world);
        for (let tick = 0; tick < 20; tick++) {
            await room.play(1 / 60);
            expect(readMemberships(room.world, ada.player)).toEqual([
                readEntityCourt(ada.player),
            ]);
        }
        expect((await leave).status).toBe(CommandStatus.Accepted);
        expect(readEntityCourt(ada.player)).toBe(sharedCourt);
    },
    timeout,
);

it(
    "throws in development on an untagged court entity while a private court is open",
    async () => {
        const {
            room,
            pages: [ada],
        } = await openLobby(["Ada"]);
        close = () => room.close();
        const start = sendCourtCommand(ada.world, drills.commands.startDrill, {
            drill: DrillKind.Smash,
        });
        await room.play(0.3);
        expect((await start).status).toBe(CommandStatus.Accepted);
        await room.runAuthoritativeSystem((step) => {
            spawn(step, { traits: [MatchTrait] });
        });
        await expect(room.play(0.2)).rejects.toThrow(/with no court/);
    },
    timeout,
);

it(
    "assigns a bot the activity of the player on its court",
    async () => {
        const {
            room,
            pages: [ada],
        } = await openLobby(["Ada"]);
        close = () => room.close();
        const start = sendCourtCommand(ada.world, drills.commands.startDrill, {
            drill: DrillKind.Smash,
        });
        await room.play(0.3);
        expect((await start).status).toBe(CommandStatus.Accepted);
        const court = readEntityCourt(ada.player);
        expect(court).not.toBe(sharedCourt);
        const bot = await room.runAuthoritativeSystem((step) =>
            runInCourt(step.world, court, () =>
                addBot(step, { role: BotRole.Partner, sign: 1 }),
            ),
        );
        if (!bot) throw new Error("No partner.");
        expect(readPlayerCourt(bot)).toMatchObject({
            court,
            kind: CourtKind.Drill,
        });
    },
    timeout,
);

it(
    "refuses bots from a private court, which seat on the shared court only",
    async () => {
        const {
            room,
            pages: [ada],
        } = await openLobby(["Ada"]);
        close = () => room.close();
        const start = sendCourtCommand(ada.world, drills.commands.startDrill, {
            drill: DrillKind.Smash,
        });
        await room.play(0.3);
        expect((await start).status).toBe(CommandStatus.Accepted);
        expect(readEntityCourt(ada.player)).not.toBe(sharedCourt);
        for (const command of [
            botDrivers.commands.playWithBots,
            botDrivers.commands.clearBots,
        ]) {
            const sent = sendCommand(ada.world, command, {});
            await room.play(0.3);
            expect(await sent).toMatchObject({
                status: CommandStatus.Refused,
                reason: "not-open",
            });
        }
        expect(readCourts(room.world, bots)).toEqual([]);
    },
    timeout,
);

it(
    "sends the shared court's bots home when its last person enters a court of their own",
    async () => {
        const {
            room,
            pages: [ada],
        } = await openLobby(["Ada"]);
        close = () => room.close();
        const play = sendCommand(
            ada.world,
            botDrivers.commands.playWithBots,
            {},
        );
        await room.play(0.5);
        expect((await play).status).toBe(CommandStatus.Accepted);
        expect(readCourts(room.world, bots)).toHaveLength(3);
        const start = sendCourtCommand(ada.world, drills.commands.startDrill, {
            drill: DrillKind.Smash,
        });
        await room.play(1);
        expect((await start).status).toBe(CommandStatus.Accepted);
        expect(readCourts(room.world, bots)).toEqual([]);
    },
    timeout,
);

it(
    "forms no trigger pair between a court's ball and another court's car at one point",
    async () => {
        const {
            room,
            pages: [ada],
        } = await openLobby(["Ada"]);
        close = () => room.close();
        const start = sendCourtCommand(ada.world, drills.commands.startDrill, {
            drill: DrillKind.Smash,
        });
        await room.play(0.3);
        expect((await start).status).toBe(CommandStatus.Accepted);
        const both = readCourts(room.world, balls).map(({ entity }) => entity);
        expect(both).toHaveLength(2);
        //  Ada's car, on Ada's own court, stands under the shared court's
        //  ball. Rapier pairs no two triggers, so a car is what a ball
        //  could meet across courts.
        const shared = readCourts(room.world, balls).find(
            ({ court }) => court === sharedCourt,
        )?.entity;
        const at = shared?.get(TransformTrait)?.position.clone();
        if (!at) throw new Error("The shared court has no ball.");
        const car = readCar(room.world, ada.player);
        await room.runAuthoritativeSystem((step) =>
            resetCar(step, car, { x: at.x, z: at.z, yaw: 0 }),
        );
        for (let tick = 0; tick < 20; tick++) {
            await room.play(0.05);
            const place = car.get(TransformTrait)?.position;
            expect(place?.distanceTo(at)).toBeLessThan(1.4);
            for (const ball of both)
                expect(readTriggerOccupants(room.world, ball)).toEqual([]);
        }
    },
    timeout,
);

it(
    "hands a seat's car to a late joiner after the keeper gave that car its court",
    async () => {
        const room = await startPracticeRoom({ game, scene: Court, seed: 1 });
        close = () => room.close();
        await joinPlayer(room, "Ada", 1);
        await room.play(0.5);
        await room.runAuthoritativeSystem((step) => {
            expect(startMatch(step, { first: Side.Orange })).toBe(true);
        });
        await room.play(0.2);
        //  Bo's join runs the keeper's pass, which gives the idle seats'
        //  cars the shared court's audience, so Cy takes a scoped car.
        await joinPlayer(room, "Bo", 2);
        await room.play(0.5);
        const cy = await joinPlayer(room, "Cy", 3);
        await room.play(0.5);
        const [car] = readControlled(room.world, cy.player, CarTrait);
        expect(car?.get(SideTrait)?.isFiller).toBe(false);
        expect(
            readSeatedCars(room.world).filter((seat) => !seat.isFiller),
        ).toHaveLength(3);
    },
    timeout,
);

it.each(["startDrill", "nextDrill", "previousDrill"] as const)(
    "lets a private match setup beat a member's drill entry by %s in the same tick",
    async (key) => {
        const {
            room,
            pages: [ada, bo],
        } = await openLobby(["Ada", "Bo"]);
        close = () => room.close();
        if (!ada || !bo) throw new Error("Two pages joined.");
        //  Both reach the room before its next tick. Each picker step from
        //  Free play lands on a drill, which opens Bo's own court.
        const entry =
            key === "startDrill"
                ? sendCourtCommand(bo.world, drills.commands.startDrill, {
                      drill: DrillKind.Smash,
                  })
                : sendCourtCommand(bo.world, drills.commands[key], {});
        const setup = sendCommand(
            ada.world,
            lobbies.commands.openPrivateMatchSetup,
            {},
        );
        await room.play(0.5);
        expect((await setup).status).toBe(CommandStatus.Accepted);
        expect(await entry).toMatchObject({
            status: CommandStatus.Refused,
            reason: DrillRefusal.Busy,
        });
        expect(readEntityCourt(bo.player)).toBe(sharedCourt);
        expect(readCourts(room.world, balls).map((ball) => ball.court)).toEqual(
            [sharedCourt],
        );
    },
    timeout,
);

it(
    "answers a reset sent behind a leave in the same tick on the court its sender reached",
    async () => {
        const {
            room,
            pages: [ada],
        } = await openLobby(["Ada"]);
        close = () => room.close();
        if (!ada) throw new Error("Ada joined.");
        const start = sendCourtCommand(ada.world, drills.commands.startDrill, {
            drill: DrillKind.Smash,
        });
        await room.play(0.5);
        expect((await start).status).toBe(CommandStatus.Accepted);
        const stamp = readActivityStamp(ada.world);
        const leave = sendCommand(
            ada.world,
            drills.commands.leavePrivateCourt,
            stamp,
        );
        const reset = sendCommand(ada.world, drills.commands.resetDrill, stamp);
        await room.play(0.5);
        expect((await leave).status).toBe(CommandStatus.Accepted);
        expect(await reset).toMatchObject({
            status: CommandStatus.Refused,
            reason: DrillRefusal.StaleActivity,
        });
        expect(readEntityCourt(ada.player)).toBe(sharedCourt);
    },
    timeout,
);

it(
    "refuses a reset sent behind a leave in the same tick while a match holds the court its sender reached",
    async () => {
        const {
            room,
            pages: [ada],
        } = await openLobby(["Ada"]);
        close = () => room.close();
        const start = sendCourtCommand(ada.world, drills.commands.startDrill, {
            drill: DrillKind.Smash,
        });
        await room.play(0.5);
        expect((await start).status).toBe(CommandStatus.Accepted);
        await room.runAuthoritativeSystem((step) =>
            runInCourt(step.world, sharedCourt, () => {
                expect(startMatch(step)).toBe(true);
            }),
        );
        await room.play(0.2);
        const shared = runInCourt(room.world, sharedCourt, () =>
            readActivityStamp(room.world),
        );
        const leave = sendCommand(
            ada.world,
            drills.commands.leavePrivateCourt,
            readActivityStamp(ada.world),
        );
        const reset = sendCommand(
            ada.world,
            drills.commands.resetDrill,
            shared,
        );
        await room.play(0.5);
        expect((await leave).status).toBe(CommandStatus.Accepted);
        expect(await reset).toMatchObject({
            status: CommandStatus.Refused,
            reason: DrillRefusal.InMatch,
        });
    },
    timeout,
);

it(
    "keeps the shared court's cars to its seats when a player returns into a match its fillers fill",
    async () => {
        const {
            room,
            pages: [, bo],
        } = await openLobby(["Ada", "Bo"]);
        close = () => room.close();
        if (!bo) throw new Error("Bo joined.");
        const start = sendCourtCommand(bo.world, drills.commands.startDrill, {
            drill: DrillKind.Smash,
        });
        await room.play(0.5);
        expect((await start).status).toBe(CommandStatus.Accepted);
        await room.runAuthoritativeSystem((step) =>
            runInCourt(step.world, sharedCourt, () => {
                expect(startMatch(step)).toBe(true);
            }),
        );
        await room.play(0.5);
        const readSharedCars = () =>
            readCourts(room.world, cars).filter(
                (car) => car.court === sharedCourt,
            ).length;
        expect(readSharedCars()).toBe(4);
        const leave = sendLeavePrivateCourt(bo.world);
        for (let tick = 0; tick < 30; tick += 1) {
            await room.play(1 / 60);
            expect(readSharedCars()).toBeLessThanOrEqual(4);
        }
        expect((await leave).status).toBe(CommandStatus.Accepted);
        expect(readEntityCourt(bo.player)).toBe(sharedCourt);
    },
    timeout,
);

it(
    "refuses a reset sent behind an entry in the same tick with the shared court's stamp",
    async () => {
        const {
            room,
            pages: [ada],
        } = await openLobby(["Ada"]);
        close = () => room.close();
        if (!ada) throw new Error("Ada joined.");
        const stamp = readActivityStamp(ada.world);
        const start = sendCommand(ada.world, drills.commands.startDrill, {
            ...stamp,
            drill: DrillKind.Smash,
        });
        const reset = sendCommand(ada.world, drills.commands.resetDrill, stamp);
        await room.play(0.5);
        expect((await start).status).toBe(CommandStatus.Accepted);
        expect(await reset).toMatchObject({
            status: CommandStatus.Refused,
            reason: DrillRefusal.StaleActivity,
        });
        expect(readEntityCourt(ada.player)).not.toBe(sharedCourt);
    },
    timeout,
);

/** A route by which a court could come to run a kind of activity. */
enum KindRoute {
    EntryFromShared = "an entry from the shared court",
    StartOnPrivate = "a start on a private court",
    LessonStep = "a lesson's Skip to the next lesson",
}

/** Each route's switch and its press. */
const kindRoutes: Record<
    KindRoute,
    {
        which: CourtSwitch;
        press: (world: World) => ReturnType<typeof sendCourtCommand>;
        /** The lesson the court runs once the press is accepted. */
        runs: LessonId;
    }
> = {
    [KindRoute.EntryFromShared]: {
        which: CourtSwitch.Lesson,
        press: (world) =>
            sendCourtCommand(world, drills.commands.startLesson, {
                lessonId: LessonId.Drive,
            }),
        runs: LessonId.Drive,
    },
    [KindRoute.StartOnPrivate]: {
        which: CourtSwitch.Lesson,
        press: (world) =>
            sendCourtCommand(world, drills.commands.startLesson, {
                lessonId: LessonId.Drive,
            }),
        runs: LessonId.Drive,
    },
    [KindRoute.LessonStep]: {
        which: CourtSwitch.Lesson,
        press: (world) =>
            sendCourtCommand(world, drills.commands.lessonAction, {
                action: LessonAction.Skip,
                expectedEpoch: readPracticeActivity(world).repEpoch,
            }),
        runs: LessonId.Boost,
    },
};

/** The court state a refused press must leave as it was. */
function readCourtState(world: World, player: Entity) {
    const court = readEntityCourt(player);
    return runInCourt(world, court, () => {
        const record = findPracticeActivity(world);
        const activity = record?.get(PracticeActivityTrait);
        const lesson = record?.get(LessonTrait);
        return {
            court,
            activity: activity?.activity,
            activityId: activity?.activityId,
            repEpoch: activity?.repEpoch,
            lessonId: lesson?.lessonId,
            phase: lesson?.phase,
        };
    });
}

it.each(
    Object.values(KindRoute).flatMap((route) =>
        [true, false].map((isOn) => [route, isOn] as const),
    ),
)(
    "runs a kind on a private court only with its switch on: %s with the switch on %s",
    async (route, isOn) => {
        const {
            room,
            pages: [ada],
        } = await openLobby(["Ada"], { isDrillOn: true });
        close = () => room.close();
        const setSwitch = (which: CourtSwitch, on: boolean) =>
            room.runAuthoritativeSystem((step) =>
                setCourtSwitch(step, { which, isOn: on }),
            );
        const send = async (
            press: () => ReturnType<typeof sendCourtCommand>,
        ) => {
            const answer = press();
            await room.play(0.4);
            return answer;
        };
        //  Every route but the entry starts on a court of Ada's own: a
        //  drill's, or a lesson's for the Skip.
        if (route !== KindRoute.EntryFromShared) {
            const lessonId =
                route === KindRoute.LessonStep ? LessonId.Drive : null;
            if (lessonId) {
                await setSwitch(CourtSwitch.Lesson, true);
                expect(
                    await send(() =>
                        sendCourtCommand(
                            ada.world,
                            drills.commands.startLesson,
                            { lessonId },
                        ),
                    ),
                ).toMatchObject({ status: CommandStatus.Accepted });
            } else {
                expect(
                    await send(() =>
                        sendCourtCommand(
                            ada.world,
                            drills.commands.startDrill,
                            { drill: DrillKind.Smash },
                        ),
                    ),
                ).toMatchObject({ status: CommandStatus.Accepted });
            }
            expect(readEntityCourt(ada.player)).not.toBe(sharedCourt);
        }
        const { which, press, runs } = kindRoutes[route];
        await setSwitch(which, isOn);
        const before = readCourtState(room.world, ada.player);
        const answer = await send(() => press(ada.world));
        const after = readCourtState(room.world, ada.player);
        if (route === KindRoute.EntryFromShared) {
            //  The shared court runs every kind: the switch decides only
            //  whether the entry opens a court of Ada's own.
            expect(answer).toMatchObject({ status: CommandStatus.Accepted });
            expect(after.lessonId).toBe(runs);
            if (isOn) expect(after.court).not.toBe(sharedCourt);
            else expect(after.court).toBe(sharedCourt);
            return;
        }
        if (isOn) {
            //  The press runs its lesson on the same court of Ada's own.
            expect(answer).toMatchObject({ status: CommandStatus.Accepted });
            expect(after).toMatchObject({
                court: before.court,
                activity: PracticeActivity.Lesson,
                lessonId: runs,
            });
            return;
        }
        expect(answer).toMatchObject({
            status: CommandStatus.Refused,
            reason: DrillRefusal.NotOpen,
        });
        expect(after).toEqual(before);
    },
    timeout,
);

it(
    "lets a member switch circuits on a flight course of their own, with no leader",
    async () => {
        const {
            room,
            pages: [, bo],
        } = await openLobby(["Ada", "Bo"], { isDrillOn: false });
        close = () => room.close();
        if (!bo) throw new Error("Bo joined.");
        await room.runAuthoritativeSystem((step) =>
            setCourtSwitch(step, {
                which: CourtSwitch.FlightCourse,
                isOn: true,
            }),
        );
        for (const courseId of [CourseId.BayFirstFlight, CourseId.BaySteps]) {
            const sent = sendCourtCommand(
                bo.world,
                drills.commands.startFlightCourse,
                { courseId },
            );
            await room.play(0.5);
            expect((await sent).status).toBe(CommandStatus.Accepted);
            expect(readEntityCourt(bo.player)).not.toBe(sharedCourt);
        }
    },
    timeout,
);

const drillRecords = createQuery(DrillTrait);

it(
    "clears the last occupant's reset note before another player takes the court",
    async () => {
        const {
            room,
            pages: [ada, bo],
        } = await openLobby(["Ada", "Bo"]);
        close = () => room.close();
        if (!ada || !bo) throw new Error("Two pages joined.");
        await room.runAuthoritativeSystem((step) =>
            setCourtSwitch(step, {
                which: CourtSwitch.FlightCourse,
                isOn: true,
            }),
        );
        for (const send of [
            () =>
                sendCourtCommand(ada.world, drills.commands.startDrill, {
                    drill: DrillKind.Smash,
                }),
            () => sendCourtCommand(ada.world, drills.commands.resetDrill, {}),
        ]) {
            const sent = send();
            await room.play(0.5);
            expect((await sent).status).toBe(CommandStatus.Accepted);
        }
        const court = readEntityCourt(ada.player);
        const leave = sendLeavePrivateCourt(ada.world);
        await room.play(0.5);
        expect((await leave).status).toBe(CommandStatus.Accepted);
        const course = sendCourtCommand(
            bo.world,
            drills.commands.startFlightCourse,
            { courseId: CourseId.BayFirstFlight },
        );
        await room.play(0.5);
        expect((await course).status).toBe(CommandStatus.Accepted);
        expect(readEntityCourt(bo.player)).toBe(court);
        const record = runInCourt(room.world, court, () =>
            readCourts(room.world, drillRecords).find(
                (each) => each.court === court,
            ),
        )?.entity;
        expect(record?.get(DrillTrait)).toMatchObject({
            resetBy: "",
            resetByName: "",
            resets: 0,
        });
    },
    timeout,
);

/** Holds the lobby's search at `held.search` for `held.queuedFor` between
 *  the lobby's pass and the drills', as a live ticket would. */
function holdSearch(held: { search: string | null; queuedFor: string }) {
    return definePlugin(() => ({
        name: "test-hold-search",
        systems: [
            defineSystem({
                name: "holdSearch",
                phase: Phase.Rules,
                after: [lobbies.systems.lobby],
                before: [drills.systems.drills],
                run: (step: AuthoritativeStep) => {
                    const lobby = findLobby(step.world);
                    if (held.search !== null && lobby)
                        setTrait(step, lobby, LobbyTrait, {
                            search: held.search,
                            queuedFor: held.queuedFor,
                        });
                },
            }),
        ],
    }));
}

it(
    "keeps a member's flight course through a pending search, and ends it at Found for the claim's roster",
    async () => {
        const held: { search: string | null; queuedFor: string } = {
            search: null,
            queuedFor: "",
        };
        const {
            room,
            pages: [, bo],
        } = await openLobby(["Ada", "Bo"], {
            testPlugins: [holdSearch(held)()],
        });
        close = () => room.close();
        if (!bo) throw new Error("Bo joined.");
        await room.runAuthoritativeSystem((step) =>
            setCourtSwitch(step, {
                which: CourtSwitch.FlightCourse,
                isOn: true,
            }),
        );
        const course = sendCourtCommand(
            bo.world,
            drills.commands.startFlightCourse,
            { courseId: CourseId.BayFirstFlight },
        );
        await room.play(0.5);
        expect((await course).status).toBe(CommandStatus.Accepted);
        const court = readEntityCourt(bo.player);
        const readCourtActivity = () =>
            runInCourt(room.world, court, () =>
                readPracticeActivity(room.world),
            ).activity;
        held.queuedFor = readPlayerId(bo.player);
        for (const search of [SearchState.Joining, SearchState.Searching]) {
            held.search = search;
            await room.play(0.3);
            expect(readCourtActivity()).toBe(PracticeActivity.FlightCourse);
        }
        held.search = SearchState.Found;
        await room.play(0.3);
        held.search = null;
        expect(readEntityCourt(bo.player)).toBe(sharedCourt);
    },
    timeout,
);

it(
    "names a private drill's occupant, not the party's leader, in an untouched rep's result",
    async () => {
        const results: string[] = [];
        const listen = definePlugin(() => ({
            name: "test-rep-results",
            systems: [
                defineSystem({
                    name: "listen",
                    phase: Phase.Rules,
                    run: (step: AuthoritativeStep) => {
                        for (const { record } of readEvents(
                            step,
                            PracticeRepResolvedEvent,
                        ))
                            results.push(record.playerId);
                    },
                }),
            ],
        }));
        const {
            room,
            pages: [, bo],
        } = await openLobby(["Ada", "Bo"], { testPlugins: [listen()] });
        close = () => room.close();
        if (!bo) throw new Error("Bo joined.");
        await room.runAuthoritativeSystem(standDrillCourt);
        await room.play(0.2);
        const start = sendCourtCommand(bo.world, drills.commands.startDrill, {
            drill: DrillKind.Dig,
        });
        await room.play(0.5);
        expect((await start).status).toBe(CommandStatus.Accepted);
        //  Dig's feeds land untouched, where Smash opens on a ball that
        //  hangs until a car touches it. Past the shot's kickoff hold, a
        //  steer at rest is the first input that starts the shot.
        await room.playUntil(() => !isKickoffHeld(bo.world), {
            maxSeconds: 3,
        });
        holdControls(bo, { steer: 1 });
        await room.play(0.1);
        holdControls(bo, {});
        await room.playUntil(() => results.length > 0, { maxSeconds: 20 });
        expect(results[0]).toBe(readPlayerId(bo.player));
    },
    timeout,
);

it(
    "rebuilds the arena with a private court open, setting each court's cars down against its own",
    async () => {
        const {
            room,
            pages: [ada, bo],
        } = await openLobby(["Ada", "Bo"]);
        close = () => room.close();
        if (!ada || !bo) throw new Error("Two pages joined.");
        const start = sendCourtCommand(ada.world, drills.commands.startDrill, {
            drill: DrillKind.Smash,
        });
        await room.play(0.5);
        expect((await start).status).toBe(CommandStatus.Accepted);
        //  Ada's car, on Ada's own court, stands where Bo's does on the
        //  shared court.
        const adaCar = readCar(room.world, ada.player);
        const boCar = readCar(room.world, bo.player);
        const at = boCar.get(TransformTrait)?.position.clone();
        if (!at) throw new Error("Bo's car has no place.");
        await room.runAuthoritativeSystem((step) =>
            resetCar(step, adaCar, { x: at.x, z: at.z, yaw: 0 }),
        );
        await room.play(0.2);
        //  Each court's drill sets its cars at its spawn on the new arena,
        //  and Ada's car and Bo's, on two courts, take no spot from each
        //  other: both stand at the spawn. A preset that changed an arena
        //  key asks for the rebuild.
        await room.runAuthoritativeSystem((step) => {
            const record = findTuningEntity(step.world);
            if (!record) throw new Error("No tuning record.");
            setTrait(step, record, TuningRevisionTrait, {
                isRebuildPending: true,
            });
        });
        await room.play(0.5);
        expect(isArenaRebuildPending(room.world)).toBe(false);
        const adaAt = adaCar.get(TransformTrait)?.position;
        const boAt = boCar.get(TransformTrait)?.position;
        expect(adaAt?.x).toBeCloseTo(boAt?.x ?? NaN, 1);
        expect(adaAt?.z).toBeCloseTo(boAt?.z ?? NaN, 1);
    },
    timeout,
);

it(
    "closes a private court when its player leaves the room",
    async () => {
        const {
            room,
            pages: [ada, bo],
        } = await openLobby(["Ada", "Bo"]);
        close = () => room.close();
        if (!ada || !bo) throw new Error("Two pages joined.");
        const start = sendCourtCommand(ada.world, drills.commands.startDrill, {
            drill: DrillKind.Smash,
        });
        await room.play(0.5);
        expect((await start).status).toBe(CommandStatus.Accepted);
        expect(readCourts(room.world, balls)).toHaveLength(2);
        await ada.leave();
        await room.play(0.5);
        expect(readCourts(room.world, balls).map((ball) => ball.court)).toEqual(
            [sharedCourt],
        );
        expect(readCourts(room.world, cars).map((car) => car.court)).toEqual([
            sharedCourt,
        ]);
    },
    timeout,
);

it.each(["leave", "setup"] as const)(
    "keeps the shared court at four cars when a player returns to its bots, by %s",
    async (way) => {
        const {
            room,
            pages: [ada, bo],
        } = await openLobby(["Ada", "Bo"]);
        close = () => room.close();
        if (!ada || !bo) throw new Error("Two pages joined.");
        const start = sendCourtCommand(bo.world, drills.commands.startDrill, {
            drill: DrillKind.Smash,
        });
        await room.play(0.5);
        expect((await start).status).toBe(CommandStatus.Accepted);
        const play = sendCommand(
            ada.world,
            botDrivers.commands.playWithBots,
            {},
        );
        await room.play(0.5);
        expect((await play).status).toBe(CommandStatus.Accepted);
        const sharedCars = (world: World) =>
            readCourts(world, cars).filter((car) => car.court === sharedCourt);
        expect(sharedCars(room.world)).toHaveLength(4);
        const back =
            way === "leave"
                ? sendLeavePrivateCourt(bo.world)
                : sendCommand(
                      ada.world,
                      lobbies.commands.openPrivateMatchSetup,
                      {},
                  );
        await room.play(0.5);
        expect((await back).status).toBe(CommandStatus.Accepted);
        expect(readEntityCourt(bo.player)).toBe(sharedCourt);
        expect(sharedCars(room.world).length).toBeLessThanOrEqual(4);
        expect(sharedCars(ada.world).length).toBeLessThanOrEqual(4);
        expect(readControlled(room.world, bo.player, CarTrait)).toHaveLength(1);
    },
    timeout,
);

it(
    "keeps a shared match's fillers off the page of a player on a private court",
    async () => {
        const {
            room,
            pages: [, bo],
        } = await openLobby(["Ada", "Bo"]);
        close = () => room.close();
        if (!bo) throw new Error("Bo joined.");
        const start = sendCourtCommand(bo.world, drills.commands.startDrill, {
            drill: DrillKind.Smash,
        });
        await room.play(0.5);
        expect((await start).status).toBe(CommandStatus.Accepted);
        const court = readEntityCourt(bo.player);
        expect(court).not.toBe(sharedCourt);
        await room.runAuthoritativeSystem((step) =>
            runInCourt(step.world, sharedCourt, () => {
                expect(startMatch(step)).toBe(true);
            }),
        );
        for (let tick = 0; tick < 20; tick += 1) {
            await room.play(1 / 30);
            expect(readCourts(bo.world, cars).map((car) => car.court)).toEqual([
                court,
            ]);
        }
        const fillers = readCourts(room.world, cars).filter(
            (car) => car.court === sharedCourt,
        );
        expect(fillers).toHaveLength(4);
    },
    timeout,
);

it.each(["named", "unclaimed"] as const)(
    "ends a private drill at Found only for a player the claim names, here %s",
    async (claim) => {
        const held: { search: string | null; queuedFor: string } = {
            search: null,
            queuedFor: "",
        };
        const {
            room,
            pages: [ada, bo],
        } = await openLobby(["Ada", "Bo"], {
            testPlugins: [holdSearch(held)()],
        });
        close = () => room.close();
        if (!ada || !bo) throw new Error("Two pages joined.");
        const start = sendCourtCommand(bo.world, drills.commands.startDrill, {
            drill: DrillKind.Smash,
        });
        await room.play(0.5);
        expect((await start).status).toBe(CommandStatus.Accepted);
        const court = readEntityCourt(bo.player);
        expect(court).not.toBe(sharedCourt);
        held.queuedFor = readPlayerId(
            claim === "named" ? bo.player : ada.player,
        );
        held.search = SearchState.Found;
        await room.play(0.3);
        held.search = null;
        expect(readEntityCourt(bo.player)).toBe(
            claim === "named" ? sharedCourt : court,
        );
    },
    timeout,
);

it.each(["named", "unclaimed"] as const)(
    "refuses a Start drill that loses to a Found naming its sender busy, here %s",
    async (claim) => {
        const held: { search: string | null; queuedFor: string } = {
            search: null,
            queuedFor: "",
        };
        const {
            room,
            pages: [ada, bo],
        } = await openLobby(["Ada", "Bo"], {
            testPlugins: [holdSearch(held)()],
        });
        close = () => room.close();
        if (!ada || !bo) throw new Error("Two pages joined.");
        held.queuedFor = readPlayerId(
            claim === "named" ? bo.player : ada.player,
        );
        held.search = SearchState.Found;
        const start = sendCourtCommand(bo.world, drills.commands.startDrill, {
            drill: DrillKind.Smash,
        });
        await room.play(0.5);
        held.search = null;
        if (claim === "named") {
            expect(await start).toMatchObject({
                status: CommandStatus.Refused,
                reason: DrillRefusal.Busy,
            });
            expect(readEntityCourt(bo.player)).toBe(sharedCourt);
        } else {
            expect((await start).status).toBe(CommandStatus.Accepted);
            expect(readEntityCourt(bo.player)).not.toBe(sharedCourt);
        }
    },
    timeout,
);

it(
    "switches a private flight course's circuit during a pending search",
    async () => {
        const held: { search: string | null; queuedFor: string } = {
            search: null,
            queuedFor: "",
        };
        const {
            room,
            pages: [, bo],
        } = await openLobby(["Ada", "Bo"], {
            testPlugins: [holdSearch(held)()],
        });
        close = () => room.close();
        if (!bo) throw new Error("Bo joined.");
        await room.runAuthoritativeSystem((step) =>
            setCourtSwitch(step, {
                which: CourtSwitch.FlightCourse,
                isOn: true,
            }),
        );
        const course = sendCourtCommand(
            bo.world,
            drills.commands.startFlightCourse,
            { courseId: CourseId.BayFirstFlight },
        );
        await room.play(0.5);
        expect((await course).status).toBe(CommandStatus.Accepted);
        held.queuedFor = readPlayerId(bo.player);
        held.search = SearchState.Searching;
        await room.play(0.3);
        const next = sendCourtCommand(
            bo.world,
            drills.commands.startFlightCourse,
            { courseId: CourseId.BaySteps },
        );
        await room.play(0.5);
        held.search = null;
        expect((await next).status).toBe(CommandStatus.Accepted);
    },
    timeout,
);
