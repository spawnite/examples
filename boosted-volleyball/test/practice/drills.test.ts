// @vitest-environment node
import {
    addController,
    CommandStatus,
    control,
    createQuery,
    findEntity,
    FlightTrait,
    readControlled,
    readEach,
    readFlight,
    readGameSeconds,
    readPlayerId,
    readTeleportCount,
    readTickRate,
    readTrait,
    sendCommand,
    setTrait,
    Simulation,
    teleport,
    TransformTrait,
    type Entity,
    type World,
    writeInput,
} from "@spawnite/engine/core";
import {
    addPlayer,
    createDevtoolsActionContext,
    it,
    runAuthoritativeSystemForTest,
    setCreatorClaim,
    writePredictedForTest,
    type CreateTestWorld,
    type CreateTestWorldResult,
} from "@spawnite/engine/testing";
import { Vector3 } from "three";
import { describe, expect } from "vitest";
import { ArenaRefusal, arenas, readArena } from "../../src/arena/arena";
import { isInsideCourt, readArenaNumbers } from "../../src/arena/dimensions";
import {
    BallTrait,
    findBall,
    launchBall,
    RallyPhase,
    RallyTrait,
    readBallHold,
} from "../../src/ball/ball";
import { balls } from "../../src/ball/balls";
import { measureCarGap, readCarBox } from "../../src/ball/contact";
import { PlaceBallRefusal } from "../../src/ball/refusals";
import { readMachineSet } from "../../src/bots/machine";
import { CarTrait, noRoll, readCarStance, resetCar } from "../../src/car/car";
import { driving } from "../../src/car/inputs";
import { readDrillPanelActions } from "../../src/devtools/playtestActions";
import { game } from "../../src/game";
import { readPracticeActivity } from "../../src/practice/activity";
import {
    DrillKind,
    DrillPace,
    DrillRefusal,
    DrillTrait,
    drills,
    fitDigDrill,
    leastRunUp,
    readDrill,
    readDrillMachineFeed,
    readDrillReset,
    readDrillResets,
    readFloorEnd,
    readServeCarRefit,
    resetDrill,
} from "../../src/practice/drills";
import { room } from "../../src/room";
import { readActivityStamp } from "../../src/practice/activity";
import {
    MatchPhase,
    openServeOrder,
    readCountdownSeconds,
    readMatch,
    readSeatSpot,
} from "../../src/rules/match";
import { rallies } from "../../src/rules/rallies";
import { Side } from "../../src/rules/sides";
import {
    tuningDefaults,
    tuningKeys,
    TuningPreset,
    type TuningKey,
} from "../../src/tuning/defaults";
import {
    readAppliedTuning,
    readTuning,
    tuning,
    TuningRefusal,
} from "../../src/tuning/tuning";
import { measureClearance } from "./courtClearance";
import { startShot } from "./firstInput";

//  Practice in a world alone: free play holds the ball, the smash drill
//  sets it at the net from the ball machine, Backspace's resetDrill and a
//  landing put the car back on the drill's spawn and feed again, Set spawn
//  here moves the spawn, and a write to the arena or the ball's gravity
//  resets the drill as a rebuild does.

/** The default court's wall curve: the Serve drill's spots on a short
 *  court stand this much further in from its end wall than on a flat one. */
const curve = tuningDefaults.curveRadius;

/** The game's world with a player who holds the creator's claim, stepped
 *  until the arena, the ball and the player's car stand. */
function openPractice(createTestWorld: CreateTestWorld) {
    const made = createTestWorld({ plugins: game.plugins, room });
    const player = addPlayer(made.world, { name: "Ada" });
    setCreatorClaim(made.world, player, true);
    made.step(3);
    const [car] = readControlled(made.world, player, CarTrait);
    if (!car) throw new Error("The player has no car.");
    return { ...made, player, car };
}

/** Sends `command` and steps until it settles. */
async function settle<Result>(
    { step }: CreateTestWorldResult,
    sent: Promise<Result>,
) {
    step(2);
    return sent;
}

/** Starts `drill`. A Dig here plays its Match pace, the fast drive whose
 *  keys these rows tune, from a reset at that pace: the drill opens at
 *  Easy. */
async function startDrill(made: CreateTestWorldResult, drill: DrillKind) {
    const started = await settle(
        made,
        sendCommand(made.world, drills.commands.startDrill, {
            ...readActivityStamp(made.world),
            drill,
        }),
    );
    //  The Smash rows read its moving set, past the still first ball.
    if (drill === DrillKind.Smash && started.status === CommandStatus.Accepted)
        await settle(
            made,
            sendCommand(made.world, drills.commands.stepShot, {
                ...readActivityStamp(made.world),
                direction: "next",
                expectedEpoch: readPracticeActivity(made.world).repEpoch,
            }),
        );
    if (drill === DrillKind.Dig && started.status === CommandStatus.Accepted)
        runAuthoritativeSystemForTest(made, (step) => {
            const record = step.world.queryFirst(DrillTrait);
            if (!record) return;
            setTrait(step, record, DrillTrait, { pace: DrillPace.Match });
            resetDrill(step, record);
        });
    return started;
}

async function startServe(made: CreateTestWorldResult) {
    const action = readDrillPanelActions(made.world).find(
        ({ name }) => name === "Serve drill",
    );
    expect(action).toBeDefined();
    if (!action) throw new Error("Missing the Serve drill action.");
    await settle(
        made,
        Promise.resolve(
            action.run(
                createDevtoolsActionContext(made.world, {
                    send: (command, payload, ...options) =>
                        sendCommand(made.world, command, payload, ...options),
                }),
            ),
        ),
    );
}

async function tunePractice(
    made: CreateTestWorldResult,
    values: Partial<Record<TuningKey, number>>,
) {
    for (const key of tuningKeys) {
        const value = values[key];
        if (value === undefined) continue;
        const written = await settle(
            made,
            sendCommand(made.world, tuning.commands.setTuning, { key, value }),
        );
        expect(written.status, key).toBe(CommandStatus.Accepted);
    }
}

const seatedCars = createQuery(CarTrait, TransformTrait);

/** Every car's place on the floor. */
function readEachCar(world: World) {
    const seated: { x: number; z: number }[] = [];
    readEach(world, seatedCars, ([, { position }]) =>
        seated.push({ x: position.x, z: position.z }),
    );
    return seated;
}

function readCarAt(car: Entity) {
    const at = readTrait(car, TransformTrait)?.position;
    if (!at) throw new Error("A car with no pose.");
    return { x: at.x, z: at.z };
}

const defaultFootprint = readCarStance(tuningDefaults).footprintRadius;

/** `car` stands at `x`, `z`, at the stream's precision. */
function expectCarAt(car: Entity, x: number, z: number) {
    const at = readCarAt(car);
    expect(at.x).toBeCloseTo(x, 4);
    expect(at.z).toBeCloseTo(z, 4);
}

/** `car` stands at `x` on the line `z` off the centre, the centre line
 *  by default, at the stream's precision. */
function expectCarOnLine(car: Entity, x: number, z = 0) {
    const at = readCarAt(car);
    expect(at.x).toBeCloseTo(x, 4);
    expect(at.z).toBe(z);
}

//  Where the dig's fit puts its car and its drive on the default court.
const digFit = fitDigDrill({
    court: readArenaNumbers(tuningDefaults),
    tuning: tuningDefaults,
    footprintRadius: readCarStance(tuningDefaults).footprintRadius,
    tickSeconds: 1 / 60,
});

function readBall(world: World) {
    const ball = findBall(world);
    if (!ball) throw new Error("No ball.");
    const flown = readFlight(world, ball, {
        atSeconds: readGameSeconds(world),
    });
    if (!flown) throw new Error("A ball with no flight.");
    return { ball, flown };
}

/** The ball's flight, with how many times it was put somewhere else: once
 *  for each feed, which is two flights on one tick. */
function readLaunch(world: World) {
    const { ball } = readBall(world);
    const launch = readTrait(ball, FlightTrait);
    if (!launch) throw new Error("A ball with no launch.");
    return { ...launch, puts: readTeleportCount(ball) };
}

/** Moves `car` away from every spawn, as driving does. */
function driveAway(made: CreateTestWorldResult, car: Entity) {
    runAuthoritativeSystemForTest(made, (step) =>
        resetCar(step, car, { x: -25, z: 12, yaw: 0 }),
    );
}

describe("Serve car refits", () => {
    const order = openServeOrder(Side.Orange);
    const seat = {
        order,
        side: Side.Orange,
        seat: order.orangeServer,
        lastPointZ: 0,
    };
    const nearNet = { ...tuningDefaults, serverX: -2, ballRadius: 0.4 };
    const still = { velocity: new Vector3(), angularVelocity: new Vector3() };
    const moving = { ...still, velocity: new Vector3(-4, 0, 0) };

    it.each([
        ["server x", tuningDefaults, { ...tuningDefaults, serverX: -30 }],
        ["ball radius", nearNet, { ...nearNet, ballRadius: 1.5 }],
        [
            "floor length",
            tuningDefaults,
            { ...tuningDefaults, arenaLength: 32 },
        ],
    ] as const)(
        "moves only the parked car after changing %s",
        (_edit, before, after) => {
            const previous = readSeatSpot(before, seat);
            const fitted = readSeatSpot(after, seat);
            const { rideHeight } = readCarStance(tuningDefaults);
            const parked = { x: previous.x, y: rideHeight, z: previous.z };
            expect(fitted.x).not.toBe(previous.x);
            expect(
                readServeCarRefit(previous, fitted, parked, still, rideHeight),
            ).toEqual(fitted);
            expect(
                readServeCarRefit(
                    previous,
                    fitted,
                    { ...parked, z: parked.z + 4 },
                    still,
                    rideHeight,
                ),
            ).toBeNull();
            expect(
                readServeCarRefit(previous, fitted, parked, moving, rideHeight),
            ).toBeNull();
        },
    );
});

describe("the Serve drill", () => {
    it("places all four cars clear of a short court's held ball", async ({
        createTestWorld,
    }) => {
        const made = openPractice(createTestWorld);
        const { world, step, car } = made;
        await tunePractice(made, { arenaLength: 32, serveBallX: -18 });
        await settle(
            made,
            sendCommand(world, arenas.commands.rebuildArena, {}),
        );
        const players = ["Ben", "Cleo"].map((name) =>
            addPlayer(world, { name }),
        );
        step(2);
        await startServe(made);
        players.push(addPlayer(world, { name: "Dia" }));
        step(2);
        const cars = [
            car,
            ...players.flatMap((player) =>
                readControlled(world, player, CarTrait),
            ),
        ];
        expect(cars).toHaveLength(4);
        const expectClearSpots = () => {
            const { flown } = readBall(world);
            expect(flown.isHeld).toBe(true);
            expect(flown.position.x).toBeCloseTo(-10.64 + curve, 2);
            expect(readCarAt(car).x).toBeCloseTo(-14.64 + curve, 2);
            for (const placed of cars) {
                const pose = readTrait(placed, TransformTrait);
                if (!pose) throw new Error("A car with no pose.");
                expect(
                    measureCarGap(
                        pose.position,
                        pose.rotation,
                        flown.position,
                        0.9,
                    ),
                ).toBeGreaterThan(0);
            }
        };
        expectClearSpots();

        const reset = await settle(
            made,
            sendCommand(
                world,
                drills.commands.resetDrill,
                readActivityStamp(world),
            ),
        );
        expect(reset.status).toBe(CommandStatus.Accepted);
        expectClearSpots();
    });

    it("keeps a moving car in motion through a radius refit at the old spawn", async ({
        createTestWorld,
    }) => {
        const made = openPractice(createTestWorld);
        const { world, car } = made;
        await tunePractice(made, { serverX: -2, ballRadius: 0.4 });
        await settle(
            made,
            sendCommand(world, arenas.commands.rebuildArena, {}),
        );
        await startServe(made);
        expect(readCarAt(car).x).toBeCloseTo(-2.76, 2);
        writePredictedForTest(car, CarTrait, {
            velocity: new Vector3(-8, 0, 0),
        });

        await tunePractice(made, { ballRadius: 1.5 });

        expect(readDrill(world).spawnX).toBeCloseTo(-4.96, 2);
        //  Rolled on from the old spot, not set down on the new one.
        expect(readCarAt(car).x).toBeGreaterThan(-3.3);
        expect(readTrait(car, CarTrait)?.velocity.x).toBeLessThan(0);
    });

    it("refits a parked server clear of a larger replacement ball", async ({
        createTestWorld,
    }) => {
        const made = openPractice(createTestWorld);
        const { world, car } = made;
        await tunePractice(made, { serverX: -2, ballRadius: 0.4 });
        await settle(
            made,
            sendCommand(world, arenas.commands.rebuildArena, {}),
        );
        await startServe(made);
        const before = readBall(world);
        expect(readCarAt(car).x).toBeCloseTo(-2.76, 2);

        await tunePractice(made, { ballRadius: 1.5 });

        const { ball, flown } = readBall(world);
        const pose = readTrait(car, TransformTrait);
        if (!pose) throw new Error("A car with no pose.");
        expect(ball).not.toBe(before.ball);
        expect(flown.isHeld).toBe(true);
        expect(flown.position.x).toBeCloseTo(-2.1, 2);
        expect(
            measureCarGap(pose.position, pose.rotation, flown.position, 1.5),
        ).toBeGreaterThan(0);
        expect(pose.position.x).toBeCloseTo(-4.96, 2);
    });

    for (const springStiffness of [500, 2000])
        it(`refits a parked server clear of a larger replacement ball by Octane's box, springs at ${springStiffness}`, async ({
            createTestWorld,
        }) => {
            const made = openPractice(createTestWorld);
            const { world, car } = made;
            await tunePractice(made, {
                springStiffness,
                serverX: -2,
                ballRadius: 0.4,
            });
            await settle(
                made,
                sendCommand(world, arenas.commands.rebuildArena, {}),
            );
            await startServe(made);
            const parkedAt = readCarAt(car).x;

            await tunePractice(made, { ballRadius: 1.5 });

            const { flown } = readBall(world);
            const pose = readTrait(car, TransformTrait);
            const state = readTrait(car, CarTrait);
            if (!pose || !state) throw new Error("A car with no pose.");
            //  Parked at its springs' own rest, which the refit knows.
            const { rideHeight } = readCarStance(readAppliedTuning(world));
            expect(rideHeight).toBeCloseTo(
                springStiffness === 500 ? 0.17 : 0.185,
                3,
            );
            expect(Math.abs(pose.position.y - rideHeight)).toBeLessThan(2e-4);
            expect(flown.isHeld).toBe(true);
            //  Moved back with the larger ball, clear of it by the box it
            //  strikes with.
            expect(pose.position.x).toBeLessThan(parkedAt - 1);
            expect(
                measureCarGap(
                    pose.position,
                    state.rotation,
                    flown.position,
                    1.5,
                    readCarBox(),
                ),
            ).toBeGreaterThan(0);
        });

    it("keeps a car that drove away at its legal spot on an arena refit", async ({
        createTestWorld,
    }) => {
        const made = openPractice(createTestWorld);
        const { world, car } = made;
        await startServe(made);
        await tunePractice(made, { arenaLength: 32 });
        runAuthoritativeSystemForTest(made, (step) =>
            resetCar(step, car, { x: -9, z: 10, yaw: 0 }),
        );

        const rebuilt = await settle(
            made,
            sendCommand(world, arenas.commands.rebuildArena, {}),
        );

        expect(rebuilt.status).toBe(CommandStatus.Accepted);
        expect(readCarAt(car)).toEqual({ x: -9, z: 10 });
        const { flown } = readBall(world);
        expect(flown.isHeld).toBe(true);
        expect(flown.position.x).toBeCloseTo(-8.64 + curve, 2);
    });

    it("checks for a parked server before an arena rebuild sets cars down", async ({
        createTestWorld,
    }) => {
        const made = openPractice(createTestWorld);
        const { world, car } = made;
        await startServe(made);
        await tunePractice(made, { serverX: -30 });
        //  The car's box follows its record's centre, so both move.
        runAuthoritativeSystemForTest(made, (step) => {
            const position = new Vector3(-22, 2, 0);
            teleport(step, car, { position });
            setTrait(step, car, CarTrait, { centre: position });
        });

        const rebuilt = await settle(
            made,
            sendCommand(world, arenas.commands.rebuildArena, {}),
        );

        expect(rebuilt.status).toBe(CommandStatus.Accepted);
        expect(readDrill(world).spawnX).toBe(-30);
        expect(readCarAt(car)).toEqual({ x: -22, z: 0 });
    });

    for (const { key, value } of [
        { key: "ballDrag", value: 0.002 },
        { key: "ballBounce", value: 0.8 },
    ] as const) {
        it(`preserves a landed Serve after editing ${key}`, async ({
            createTestWorld,
        }) => {
            const made = openPractice(createTestWorld);
            const { world, step, car } = made;
            await startServe(made);
            driveAway(made, car);
            runAuthoritativeSystemForTest(made, (authority) =>
                launchBall(authority, {
                    position: { x: -16, y: 1.4, z: 0 },
                    velocity: { x: 8, y: 0, z: 0 },
                }),
            );
            //  Edited within the landing's result beat, before the pack
            //  places its next attempt.
            for (
                let tick = 0;
                tick < 120 && readBall(world).flown.landedAtSeconds === null;
                tick++
            )
                step();
            step(10);
            const { ball, flown } = readBall(world);
            expect(flown.landedAtSeconds).not.toBeNull();
            const landing = flown.position.clone();
            expect(landing.x).toBeGreaterThan(-15);
            const epoch = readPracticeActivity(world).repEpoch;

            await tunePractice(made, { [key]: value });

            const held = readBall(world);
            expect(readPracticeActivity(world).repEpoch).toBe(epoch + 1);
            expect(held.ball).toBe(ball);
            expect(held.flown.isHeld).toBe(true);
            expect(held.flown.position.x).toBeCloseTo(landing.x, 3);
            expect(held.flown.position.y).toBeCloseTo(landing.y, 3);
            expect(held.flown.position.z).toBeCloseTo(landing.z, 3);
            expect(readCarAt(car)).toEqual({ x: -25, z: 12 });

            await tunePractice(made, { ballRadius: 1.2 });

            const replacement = readBall(world);
            expect(replacement.ball).not.toBe(ball);
            expect(replacement.flown.isHeld).toBe(true);
            expect(replacement.flown.position.toArray()).toEqual([-16, 1.4, 0]);
        });

        it(`continues the same live Serve rep after editing ${key}`, async ({
            createTestWorld,
        }) => {
            const made = openPractice(createTestWorld);
            const { world, car } = made;
            await startServe(made);
            driveAway(made, car);
            runAuthoritativeSystemForTest(made, (authority) =>
                launchBall(authority, {
                    position: { x: -16, y: 6, z: 0 },
                    velocity: { x: 8, y: 0, z: 0 },
                }),
            );
            const { ball, flown } = readBall(world);
            expect(flown.isHeld).toBe(false);
            expect(flown.landedAtSeconds).toBeNull();
            const epoch = readPracticeActivity(world).repEpoch;

            await tunePractice(made, { [key]: value });

            const continued = readBall(world);
            const motionKey = key === "ballDrag" ? "drag" : "bounce";
            expect(continued.ball).toBe(ball);
            expect(readTrait(continued.ball, BallTrait)?.[motionKey]).toBe(
                value,
            );
            expect(continued.flown.isHeld).toBe(false);
            expect(continued.flown.landedAtSeconds).toBeNull();
            expect(readPracticeActivity(world).repEpoch).toBe(epoch);
        });
    }

    it("resolves a symbolic hold at the fitted Serve position", async ({
        createTestWorld,
    }) => {
        const made = openPractice(createTestWorld);
        const { world } = made;
        await tunePractice(made, {
            arenaLength: 32,
            roofHeight: 10,
            serveBallHeight: 10,
        });
        await settle(
            made,
            sendCommand(world, arenas.commands.rebuildArena, {}),
        );
        await startServe(made);
        runAuthoritativeSystemForTest(made, (authority) =>
            launchBall(authority, {
                position: { x: -7, y: 4, z: 3 },
                velocity: { x: 2, y: 0, z: 0 },
            }),
        );
        expect(readBall(world).flown.isHeld).toBe(false);
        const requested = {
            x: -16,
            y: 10,
            z: 0,
            vx: 0,
            vy: 0,
            vz: 0,
        };
        const symbolic = await settle(
            made,
            sendCommand(world, balls.commands.placeBall, {
                ...requested,
                atHold: true,
            }),
        );
        expect(symbolic.status).toBe(CommandStatus.Accepted);
        const { flown } = readBall(world);
        expect(flown.isHeld).toBe(true);
        expect(flown.position.x).toBeCloseTo(-8.64 + curve, 2);
        //  Under a 9.5 m hold ceiling, by the ball's radius.
        expect(flown.position.y).toBeCloseTo(
            9.5 - tuningDefaults.ballRadius,
            9,
        );
        expect(flown.position.z).toBe(0);

        const explicit = await settle(
            made,
            sendCommand(world, balls.commands.placeBall, {
                ...requested,
                atHold: false,
            }),
        );
        expect(explicit).toMatchObject({
            status: CommandStatus.Refused,
            reason: PlaceBallRefusal.DrillHolds,
        });
    });

    it("keeps the ball held at the shared serve position until a player acts", async ({
        createTestWorld,
    }) => {
        const made = openPractice(createTestWorld);
        const { world, step, car } = made;
        driveAway(made, car);
        await settle(
            made,
            sendCommand(
                world,
                drills.commands.setDrillSpawn,
                readActivityStamp(world),
            ),
        );
        await startServe(made);
        expect(readDrill(world)).toMatchObject({
            drill: "serve",
            spawnX: -22,
            spawnZ: 0,
        });
        expect(readCarAt(car)).toEqual({ x: -22, z: 0 });
        expect(readTrait(car, CarTrait)?.velocity.length()).toBe(0);
        expect(readMatch(world)?.phase).toBe(MatchPhase.Off);
        const { launches } = readLaunch(world);
        const edited = await settle(
            made,
            sendCommand(
                world,
                drills.commands.setDrillSpawn,
                readActivityStamp(world),
            ),
        );
        expect(edited).toMatchObject({
            status: CommandStatus.Refused,
            reason: DrillRefusal.FixedSpawn,
        });

        step(360);
        const { flown } = readBall(world);
        expect(flown.isHeld).toBe(true);
        expect(flown.position.toArray()).toEqual([-16, 1.4, 0]);
        expect(readLaunch(world).launches).toBe(launches);
    });

    it("reads the applied serve height and fits the server and ball on a rebuilt court", async ({
        createTestWorld,
    }) => {
        const made = openPractice(createTestWorld);
        const { world, car } = made;
        await tunePractice(made, { arenaLength: 32, serveBallHeight: 2.5 });
        await startServe(made);
        expect(readCarAt(car)).toEqual({ x: -22, z: 0 });
        expect(readBall(world).flown.position.toArray()).toEqual([-16, 1.4, 0]);

        const rebuilt = await settle(
            made,
            sendCommand(world, arenas.commands.rebuildArena, {}),
        );
        expect(rebuilt.status).toBe(CommandStatus.Accepted);
        const { flown } = readBall(world);
        expect(flown.isHeld).toBe(true);
        expect(flown.position.x).toBeCloseTo(-8.64 + curve, 2);
        expect(flown.position.y).toBe(2.5);
        expect(readCarAt(car).x).toBeCloseTo(-14.64 + curve, 2);
    });

    it("restores the server and held ball after the car strikes the serve", async ({
        createTestWorld,
    }) => {
        const made = openPractice(createTestWorld);
        const { world, step, car } = made;
        await startServe(made);
        await tunePractice(made, { ballRadius: 1.2 });
        const { ball } = readBall(world);
        const driver = runAuthoritativeSystemForTest(made, (authority) => {
            const controller = addController(authority, {
                name: "Serve driver",
            });
            control(authority, controller, car, {
                simulation: Simulation.Server,
                context: driving.contexts.car,
            });
            return controller;
        });
        for (let tick = 0; tick < 180 && readBall(world).flown.isHeld; tick++)
            runAuthoritativeSystemForTest(made, (authority) =>
                writeInput(authority, driver, {
                    handle: driving.inputs.throttle,
                    value: 1,
                }),
            );
        expect(readBall(world).flown.isHeld).toBe(false);
        expect(readTrait(ball, RallyTrait)?.lastToucher).toBe(car);
        driveAway(made, car);
        for (
            let tick = 0;
            tick < 360 && readBall(world).flown.landedAtSeconds === null;
            tick++
        )
            step();
        expect(readBall(world).flown.landedAtSeconds).not.toBeNull();
        expect(readCarAt(car).x).toBeCloseTo(-25, 1);
        expect(readCarAt(car).z).toBeCloseTo(12, 1);
        //  The serve's pack places its next attempt by itself after the
        //  result beat, the server and the ball back where they start.
        step(Math.ceil(tuningDefaults.drillResetAfterLanding * 60) + 2);
        expect(readBall(world).flown.isHeld).toBe(true);
        expect(readCarAt(car)).toEqual({ x: -22, z: 0 });
        driveAway(made, car);

        const reset = await settle(
            made,
            sendCommand(
                world,
                drills.commands.resetDrill,
                readActivityStamp(world),
            ),
        );
        expect(reset.status).toBe(CommandStatus.Accepted);
        expect(readCarAt(car)).toEqual({ x: -22, z: 0 });
        expect(readTrait(car, CarTrait)?.velocity.length()).toBe(0);
        const { flown } = readBall(world);
        expect(flown.isHeld).toBe(true);
        expect(flown.position.toArray()).toEqual([-16, 1.4, 0]);
    });
});

it("refuses a radius-only preset during a practice-court countdown", async ({
    createTestWorld,
}) => {
    const made = openPractice(createTestWorld);
    const { world } = made;
    await tunePractice(made, { ballRadius: 1.2 });
    const arena = readArena(world);
    expect(arena?.length).toBe(tuningDefaults.arenaLength);
    const { ball } = readBall(world);
    const started = await settle(
        made,
        sendCommand(world, rallies.commands.startMatch, {}),
    );
    expect(started.status).toBe(CommandStatus.Accepted);
    expect(readMatch(world)?.phase).toBe(MatchPhase.Countdown);

    const preset = await settle(
        made,
        sendCommand(world, tuning.commands.applyTuningPreset, {
            preset: TuningPreset.Default,
        }),
    );

    expect(preset).toMatchObject({
        status: CommandStatus.Refused,
        reason: TuningRefusal.InMatch,
    });
    expect(findBall(world)).toBe(ball);
    expect(readTrait(ball, BallTrait)?.radius).toBe(1.2);
    expect(readTuning(world).ballRadius).toBe(1.2);
    expect(readArena(world)?.version).toBe(arena?.version);
});

it("keeps the match's serve intact on a practice court", async ({
    createTestWorld,
}) => {
    const made = openPractice(createTestWorld);
    const { world, step } = made;
    await tunePractice(made, { arenaLength: 60, drillDigInterval: 1 });
    await settle(made, sendCommand(world, arenas.commands.rebuildArena, {}));
    expect((await startDrill(made, DrillKind.Dig)).status).toBe(
        CommandStatus.Accepted,
    );
    startShot(made, made.car);
    expect(readBall(world).flown.isHeld).toBe(false);
    const started = await settle(
        made,
        sendCommand(world, rallies.commands.startMatch, {}),
    );
    expect(started.status).toBe(CommandStatus.Accepted);
    expect(readMatch(world)?.phase).toBe(MatchPhase.Countdown);
    const tickRate = readTickRate(world);
    step(
        Math.ceil(
            readCountdownSeconds({ orange: 0, blue: 0 }, tuningDefaults) *
                tickRate,
        ),
    );
    expect(readMatch(world)?.phase).toBe(MatchPhase.Playing);
    const { ball, flown } = readBall(world);
    expect(flown.isHeld).toBe(true);
    expect(readTrait(ball, RallyTrait)?.phase).toBe(RallyPhase.Serving);
    const arenaVersion = readArena(world)?.version;

    const resize = await settle(
        made,
        sendCommand(world, tuning.commands.setTuning, {
            key: "ballRadius",
            value: 1.5,
        }),
    );
    expect(resize).toMatchObject({
        status: CommandStatus.Refused,
        reason: TuningRefusal.InMatch,
    });
    const rebuild = await settle(
        made,
        sendCommand(world, arenas.commands.rebuildArena, {}),
    );
    expect(rebuild).toMatchObject({
        status: CommandStatus.Refused,
        reason: ArenaRefusal.InMatch,
    });
    const preset = await settle(
        made,
        sendCommand(world, tuning.commands.applyTuningPreset, {
            preset: TuningPreset.Default,
        }),
    );
    expect(preset).toMatchObject({
        status: CommandStatus.Refused,
        reason: TuningRefusal.InMatch,
    });
    await tunePractice(made, { rollPower: 12 });
    expect(readTuning(world).rollPower).toBe(12);
    const start = await startDrill(made, DrillKind.Dig);
    const reset = await settle(
        made,
        sendCommand(
            world,
            drills.commands.resetDrill,
            readActivityStamp(world),
        ),
    );
    for (const refused of [start, reset])
        expect(refused).toMatchObject({
            status: CommandStatus.Refused,
            reason: DrillRefusal.InMatch,
        });
    expect(readArena(world)?.version).toBe(arenaVersion);
    expect(findBall(world)).toBe(ball);
    expect(readTrait(ball, BallTrait)?.radius).toBe(tuningDefaults.ballRadius);
    expect(readBall(world).flown.isHeld).toBe(true);

    step(Math.ceil(tuningDefaults.serveClockSeconds * tickRate));
    expect(findBall(world)).toBe(ball);
    expect(readTrait(ball, RallyTrait)?.phase).toBe(RallyPhase.Rally);
    expect(readBall(world).flown.isHeld).toBe(false);
    //  About 13 s of ticks, the first serve's count and the serve clock,
    //  which a loaded machine steps past the default 5 s.
}, 20_000);

describe("free play", () => {
    it("starts the room in free play, the ball held and left to return to its hold", ({
        createTestWorld,
    }) => {
        const { world } = openPractice(createTestWorld);
        expect(readDrill(world).drill).toBe(DrillKind.FreePlay);
        const { ball, flown } = readBall(world);
        expect(flown.isHeld).toBe(true);
        expect(flown.position.toArray()).toEqual(
            readBallHold(tuningDefaults).toArray(),
        );
        expect(ball.get(BallTrait)?.returnsToHold).toBe(true);
    });

    it("seats a party, a late joiner and the party's reset clear of the held ball, the first car on its run-up", async ({
        createTestWorld,
    }) => {
        const made = openPractice(createTestWorld);
        const { world, car } = made;
        //  A wall-side spawn near the net, where the grid of seats reaches
        //  the ball.
        await tunePractice(made, {
            curveRadius: 0,
            practiceSpawnX: -5,
            practiceSpawnZ: 40,
            ballRadius: 1.5,
        });
        for (const name of ["Bea", "Cal"]) addPlayer(world, { name });
        made.step(3);
        const reset = async () =>
            settle(
                made,
                sendCommand(
                    world,
                    drills.commands.resetDrill,
                    readActivityStamp(world),
                ),
            );
        await settle(
            made,
            sendCommand(world, arenas.commands.rebuildArena, {}),
        );
        await reset();
        const tuned = readAppliedTuning(world);
        const { footprintRadius } = readCarStance(tuned);
        //  No car's footprint reaches the ball's widest slice.
        const expectClear = (count: number) => {
            const { flown } = readBall(world);
            expect(flown.isHeld).toBe(true);
            const seated = readEachCar(world);
            expect(seated).toHaveLength(count);
            for (const at of seated)
                expect(
                    Math.hypot(
                        flown.position.x - at.x,
                        flown.position.z - at.z,
                    ),
                ).toBeGreaterThan(footprintRadius + tuned.ballRadius);
            return flown;
        };
        expectClear(3);
        //  The fourth joins late, then the party of four resets.
        addPlayer(world, { name: "Dee" });
        made.step(3);
        expectClear(4);
        await reset();
        const flown = expectClear(4);
        //  The first car keeps the fitted spot, the ball ahead on its line.
        const first = readCarAt(car);
        expect(flown.position.z).toBeCloseTo(first.z, 3);
        expect(flown.position.x - first.x).toBeGreaterThan(
            footprintRadius + tuned.ballRadius,
        );
    });

    it.for([
        {
            name: "a spawn past the side wall on a flat court",
            keys: { curveRadius: 0, practiceSpawnZ: 40 },
        },
        {
            name: "a spawn by a thick net under the largest ball",
            keys: { practiceSpawnX: -2, netThickness: 1, ballRadius: 1.5 },
        },
    ])(
        "resets the car and its ball onto the court together for $name, the ball straight ahead",
        async ({ keys }, { createTestWorld }) => {
            const made = openPractice(createTestWorld);
            const { world, car } = made;
            await tunePractice(made, keys);
            await settle(
                made,
                sendCommand(world, arenas.commands.rebuildArena, {}),
            );
            await settle(
                made,
                sendCommand(
                    world,
                    drills.commands.resetDrill,
                    readActivityStamp(world),
                ),
            );
            const court = readArena(world);
            const tuned = readAppliedTuning(world);
            if (!court) throw new Error("No arena.");
            const at = readCarAt(car);
            const { flown } = readBall(world);
            expect(flown.isHeld).toBe(true);
            const { footprintRadius } = readCarStance(tuned);
            expect(isInsideCourt(court, at.x, at.z, footprintRadius)).toBe(
                true,
            );
            expect(
                measureClearance(court, flown.position),
            ).toBeGreaterThanOrEqual(tuned.ballRadius);
            //  Ahead of the car towards the net, on its line, clear of it.
            expect(flown.position.z).toBeCloseTo(at.z, 3);
            expect(flown.position.x - at.x).toBeGreaterThanOrEqual(
                footprintRadius + tuned.ballRadius - 1e-3,
            );
            expect(flown.position.x).toBeLessThan(0);
        },
    );
});

it("moves the blocked ball from the free-play hold to the launcher", async ({
    createTestWorld,
}) => {
    const made = openPractice(createTestWorld);
    const { world } = made;
    expect(readBall(world).flown.position.toArray()).toEqual(
        readBallHold(tuningDefaults).toArray(),
    );
    await settle(
        made,
        sendCommand(world, drills.commands.startDrill, {
            ...readActivityStamp(world),
            drill: DrillKind.Dig,
        }),
    );
    await tunePractice(made, { drillEasyLobHeight: 4.2 });
    const before = readLaunch(world).launches;
    //  The reset feeds the Easy lob its height blocks.
    await settle(
        made,
        sendCommand(
            world,
            drills.commands.resetDrill,
            readActivityStamp(world),
        ),
    );

    expect(readBall(world).flown.isHeld).toBe(true);
    expect(readBall(world).flown.position.toArray()).toEqual([2.5, 4.2, 0]);
    expect(readLaunch(world).launches).toBe(before + 1);
});

it("retries a blocked feed on schedule without resetting the car", async ({
    createTestWorld,
}) => {
    const made = openPractice(createTestWorld);
    const { world, step, car } = made;
    await tunePractice(made, { drillDigHeight: 4.2, drillDigInterval: 1 });
    await startDrill(made, DrillKind.Dig);
    const { atSeconds, launches } = readLaunch(world);
    const resets = readDrillResets(world);
    driveAway(made, car);

    step(55);
    expect(readLaunch(world).launches).toBe(launches);
    step(6);
    expect(readLaunch(world)).toMatchObject({
        held: true,
        launches: launches + 1,
    });
    expect(readLaunch(world).atSeconds - atSeconds).toBeCloseTo(1, 2);
    expect(readDrillResets(world)).toBe(resets);
    expect(readCarAt(car)).toEqual({ x: -25, z: 12 });
});

it("keeps the last attempt result when a tuning edit changes the forecast", async ({
    createTestWorld,
}) => {
    const made = openPractice(createTestWorld);
    const { world, step } = made;
    await tunePractice(made, { drillDigHeight: 4.2, drillDigInterval: 1 });
    await startDrill(made, DrillKind.Dig);

    expect(readDrill(world)).toMatchObject({ lastFeedBlock: "net" });
    await tunePractice(made, {
        drillDigHeight: tuningDefaults.drillDigHeight,
    });
    expect(readDrillMachineFeed(world)).toMatchObject({ blockedBy: null });
    expect(readDrill(world)).toMatchObject({ lastFeedBlock: "net" });

    step(60);
    startShot(made, made.car);
    expect(readLaunch(world).held).toBe(false);
    expect(readDrill(world)).toMatchObject({ lastFeedBlock: null });
    await tunePractice(made, { drillDigHeight: 4.2 });
    expect(readDrillMachineFeed(world)).toMatchObject({ blockedBy: "net" });
    expect(readDrill(world)).toMatchObject({ lastFeedBlock: null });
});

for (const drill of [DrillKind.FreePlay, DrillKind.Smash])
    it(`clears the last feed obstruction when starting ${drill}`, async ({
        createTestWorld,
    }) => {
        const made = openPractice(createTestWorld);
        await tunePractice(made, { drillDigHeight: 4.2 });
        await startDrill(made, DrillKind.Dig);
        await startDrill(made, drill);

        expect(readDrill(made.world)).toMatchObject({
            drill,
            lastFeedBlock: null,
        });
    });

it("moves a resized held ball to a safe launcher without moving the retry", async ({
    createTestWorld,
}) => {
    const made = openPractice(createTestWorld);
    const { world, step } = made;
    await tunePractice(made, {
        drillDigHeight: 1,
        drillDigAngle: -35,
        drillDigInterval: 1,
    });
    await startDrill(made, DrillKind.Dig);
    const { atSeconds } = readLaunch(world);
    await tunePractice(made, { ballRadius: 1.5 });

    const { ball, flown } = readBall(world);
    expect(readTrait(ball, BallTrait)?.radius).toBe(1.5);
    expect(flown.isHeld).toBe(true);
    expect(flown.position.y).toBeCloseTo(1.531, 3);
    expect(readDrill(world)).toMatchObject({ lastFeedBlock: "floor" });
    const resizedCount = readLaunch(world).launches;

    step(53);
    expect(readLaunch(world).launches).toBe(resizedCount);
    step(7);
    expect(readLaunch(world).launches).toBe(resizedCount + 1);
    expect(readLaunch(world).atSeconds - atSeconds).toBeCloseTo(1, 2);
});

it("relaunches from the machine when an in-flight ball is resized", async ({
    createTestWorld,
}) => {
    const made = openPractice(createTestWorld);
    const { world, step } = made;
    await startDrill(made, DrillKind.Dig);
    startShot(made, made.car);
    step(30);
    const { ball: oldBall, flown: flight } = readBall(world);
    expect(flight.isHeld).toBe(false);
    expect(flight.position.x).toBeLessThan(-2.5);

    await tunePractice(made, { ballRadius: 1.5 });
    //  The new ball waits at the machine for the next first input.
    expect(readBall(world).flown.isHeld).toBe(true);
    startShot(made, made.car);

    const { ball } = readBall(world);
    expect(ball).not.toBe(oldBall);
    expect(readTrait(ball, BallTrait)?.radius).toBe(1.5);
    const launch = readLaunch(world);
    expect(launch.held).toBe(false);
    expect(launch.position.toArray()).toEqual([
        2.5,
        tuningDefaults.drillDigHeight,
        0,
    ]);
});

it("relaunches a resized creator flight after a blocked attempt", async ({
    createTestWorld,
}) => {
    const made = openPractice(createTestWorld);
    const { world } = made;
    await tunePractice(made, { drillDigHeight: 4.2 });
    await startDrill(made, DrillKind.Dig);
    await tunePractice(made, {
        drillDigHeight: tuningDefaults.drillDigHeight,
    });
    const placed = await settle(
        made,
        sendCommand(world, balls.commands.placeBall, {
            x: 4,
            y: 8,
            z: 0,
            vx: -15,
            vy: 0,
            vz: 0,
            atHold: false,
        }),
    );
    expect(placed.status).toBe(CommandStatus.Accepted);
    expect(readBall(world).flown.isHeld).toBe(false);
    expect(readDrill(world).lastFeedBlock).toBe("net");

    await tunePractice(made, { ballRadius: 1.5 });
    startShot(made, made.car);

    const launch = readLaunch(world);
    expect(launch.held).toBe(false);
    expect(launch.position.toArray()).toEqual([
        2.5,
        tuningDefaults.drillDigHeight,
        0,
    ]);
    expect(readDrill(world).lastFeedBlock).toBeNull();
});

it("clears the net lip on a Dig just beyond the clearance margin", async ({
    createTestWorld,
}) => {
    const made = openPractice(createTestWorld);
    const { world, step } = made;
    //  Worked for a 0.9 m ball at 5 m/s² over a 3.5 m net wall, so the
    //  launch rises by what the default net and ball add.
    await tunePractice(made, {
        ballRadius: 0.9,
        ballGravity: 5,
        drillDigSpeed: 10.5,
        drillDigAngle: -19,
        drillDigHeight: 5.62 + tuningDefaults.netHeight - 3.5,
        ballDrag: 0.001551,
    });
    await startDrill(made, DrillKind.Dig);
    startShot(made, made.car);
    const initial = readBall(world).flown;
    let previousX = initial.position.x;
    let previousRise = initial.velocity.y;
    for (let tick = 0; tick < 90; tick++) {
        step();
        const { flown } = readBall(world);
        if (flown.landedAtSeconds !== null) {
            expect(flown.position.x).toBeLessThan(-5);
            return;
        }
        expect(flown.position.x).toBeLessThan(previousX);
        expect(flown.velocity.y).toBeLessThan(previousRise);
        previousX = flown.position.x;
        previousRise = flown.velocity.y;
    }
    throw new Error("The Dig did not land on the receiving half.");
});

it("banks a clamped Wall read to its sideways aim on the spawn line", async ({
    createTestWorld,
}) => {
    const made = openPractice(createTestWorld);
    const { world, step, car } = made;
    await tunePractice(made, {
        drillWallReadTargetZ: -4,
        drillWallReadHeight: 12,
    });
    await startDrill(made, DrillKind.WallRead);
    startShot(made, car);
    driveAway(made, car);
    //  The machine clamps the aim it cannot bank to into its range.
    const aim = readDrillMachineFeed(world)?.targetZ;
    if (aim === null || aim === undefined) throw new Error("No bank aim.");
    expect(aim).toBeGreaterThan(0);
    const sideWall =
        readArenaNumbers(tuningDefaults).width / 2 - tuningDefaults.ballRadius;
    const initial = readBall(world).flown.position;
    let previousX = initial.x;
    let previousZ = initial.z;
    let banked = false;
    for (let tick = 0; tick < 480; tick++) {
        step();
        const { flown } = readBall(world);
        if (!banked && flown.velocity.z < 0) {
            expect(flown.position.z).toBeGreaterThan(sideWall - 0.2);
            banked = true;
        }
        if (flown.position.x <= -20) {
            expect(banked).toBe(true);
            const end = flown.position;
            const part = (-20 - previousX) / (end.x - previousX);
            expect(previousZ + part * (end.z - previousZ)).toBeCloseTo(aim, 1);
            return;
        }
        previousX = flown.position.x;
        previousZ = flown.position.z;
    }
    throw new Error("The bank did not reach the spawn line.");
});

it("stands the wall read's car at a short flat floor's end, its aim line the least run-up ahead, and a late join beside it", async ({
    createTestWorld,
}) => {
    const made = openPractice(createTestWorld);
    const { world, step, car } = made;
    //  A flat court whose floor ends short of the wall read's run-up.
    await tunePractice(made, {
        arenaLength: 42,
        ballRadius: 1.5,
        curveRadius: 0,
    });
    await settle(made, sendCommand(world, arenas.commands.rebuildArena, {}));
    await startDrill(made, DrillKind.WallRead);
    const lane = tuningDefaults.drillWallReadLaneZ;
    const end = -readFloorEnd(readArena(world)!, defaultFootprint);
    expect(readDrill(world)).toMatchObject({ spawnX: end, spawnZ: lane });
    expectCarAt(car, end, lane);
    expect(readDrillMachineFeed(world)).toMatchObject({
        targetX: end + leastRunUp,
        blockedBy: null,
        targetZ: lane,
    });
    expect(readBall(world).flown.isHeld).toBe(true);
    startShot(made, car);
    expect(readBall(world).flown.isHeld).toBe(false);

    const joined = addPlayer(world, { name: "Ben" });
    step(2);
    const [other] = readControlled(world, joined, CarTrait);
    if (!other) throw new Error("The second player has no car.");
    expectCarAt(other, end, lane - 4);
});

it("keeps the wall read's car in its lane where a deep corner cut ends the floor short of its run-up there", async ({
    createTestWorld,
}) => {
    const made = openPractice(createTestWorld);
    //  A narrow court whose corner wall reaches the lane well before the
    //  floor's end on the centre line.
    await tunePractice(made, { arenaWidth: 40, cornerCut: 11 });
    await settle(
        made,
        sendCommand(made.world, arenas.commands.rebuildArena, {}),
    );
    await startDrill(made, DrillKind.WallRead);
    const lane = tuningDefaults.drillWallReadLaneZ;
    const court = readArena(made.world)!;
    const { spawnX, spawnZ } = readDrill(made.world);
    expect(spawnZ).toBe(lane);
    expect(isInsideCourt(court, spawnX, spawnZ, defaultFootprint)).toBe(true);
    expect(-spawnX).toBeCloseTo(readFloorEnd(court, defaultFootprint, lane), 9);
    expectCarAt(made.car, spawnX, lane);
    expect(readDrillMachineFeed(made.world)?.blockedBy).toBeNull();
});

it("swings the dig's drive aside on the shortest court, whose end wall the straight drive comes down past, and lands it ahead of the car", async ({
    createTestWorld,
}) => {
    const made = openPractice(createTestWorld);
    const { world, step } = made;
    await tunePractice(made, { arenaLength: 32 });
    await settle(made, sendCommand(world, arenas.commands.rebuildArena, {}));
    await startDrill(made, DrillKind.Dig);
    const { spawnX } = readDrill(world);
    const { footprintRadius } = readCarStance(tuningDefaults);
    expect(isInsideCourt(readArena(world)!, spawnX, 0, footprintRadius)).toBe(
        true,
    );
    expectCarOnLine(made.car, spawnX);
    const feed = readDrillMachineFeed(world);
    expect(feed?.blockedBy).toBeNull();
    expect(feed?.limits).toContain("end-wall");
    expect(Math.abs(feed?.targetZ ?? 0)).toBeGreaterThan(1);
    startShot(made, made.car);
    expect(readBall(world).flown.isHeld).toBe(false);
    for (let tick = 0; tick < 240; tick++) {
        step();
        const { flown } = readBall(world);
        if (flown.landedAtSeconds === null) continue;
        expect(flown.position.x).toBeGreaterThan(
            spawnX + footprintRadius + tuningDefaults.ballRadius,
        );
        expect(flown.position.x).toBeLessThan(0);
        return;
    }
    throw new Error("The dig's drive did not land.");
});

it("names what moved the dig's side target in its preview: the widest angle, or the side wall where it binds first", async ({
    createTestWorld,
}) => {
    const made = openPractice(createTestWorld);
    const { world } = made;
    await tunePractice(made, { drillDigTargetZ: 20 });
    await startDrill(made, DrillKind.Dig);
    expect(readDrillMachineFeed(world)).toMatchObject({
        blockedBy: null,
        isWidestDrive: true,
        limits: [],
    });
    await tunePractice(made, { arenaWidth: 30, drillDigTargetZ: 45 });
    await settle(made, sendCommand(world, arenas.commands.rebuildArena, {}));
    const walled = readDrillMachineFeed(world);
    expect(walled).toMatchObject({ blockedBy: null, isWidestDrive: false });
    expect(walled?.limits).toContain("side-wall");
});

for (const drill of [DrillKind.WallRead])
    it(`uses the short court's ${drill} spawn for the aim, a reset, and a late join`, async ({
        createTestWorld,
    }) => {
        const made = openPractice(createTestWorld);
        await tunePractice(made, { arenaLength: 32 });
        await settle(
            made,
            sendCommand(made.world, arenas.commands.rebuildArena, {}),
        );
        await startDrill(made, drill);
        //  The car stands at the floor's end in its lane, and the short
        //  bank, 3 m past the net, comes down on the aim line the least
        //  run-up ahead of it, 9.3 m from the net.
        const lane = tuningDefaults.drillWallReadLaneZ;
        const end = -readFloorEnd(readArena(made.world)!, defaultFootprint);
        expectCarAt(made.car, end, lane);
        expect(readDrill(made.world)).toMatchObject({
            spawnX: end,
            spawnZ: lane,
            lastFeedBlock: null,
        });
        expect(readDrillMachineFeed(made.world)).toMatchObject({
            targetX: end + leastRunUp,
            blockedBy: null,
            targetZ: lane,
        });
        const joined = addPlayer(made.world, { name: "Ben" });
        made.step(2);
        const [car] = readControlled(made.world, joined, CarTrait);
        if (!car) throw new Error("The second player has no car.");
        expectCarAt(car, end, lane - 4);
    });

it("uses the edited practice spawn for a late join", async ({
    createTestWorld,
}) => {
    const made = openPractice(createTestWorld);
    await startDrill(made, DrillKind.Smash);
    driveAway(made, made.car);
    await settle(
        made,
        sendCommand(
            made.world,
            drills.commands.setDrillSpawn,
            readActivityStamp(made.world),
        ),
    );
    const joined = addPlayer(made.world, { name: "Ben" });
    made.step(2);
    const [car] = readControlled(made.world, joined, CarTrait);
    if (!car) throw new Error("The second player has no car.");
    //  The first of the spots 4 m from the edited spawn, from orange's end.
    expect(readCarAt(car)).toEqual({ x: -29, z: 12 });
});

describe.each([
    {
        drill: DrillKind.Dig,
        spawnX: digFit.car.x,
        spawnZ: 0,
        //  The engine's own flight comes down where the fit stepped it.
        landsAt: digFit.aimX,
        landsWithin: 0.05,
        speed: 24,
        interval: 4,
        heightKey: "drillDigHeight",
        banks: false,
    },
    {
        drill: DrillKind.WallRead,
        //  The car's run-up behind the line its ball comes down on, in
        //  its lane by the bank wall.
        spawnX: -31,
        spawnZ: tuningDefaults.drillWallReadLaneZ,
        landsAt: -20,
        landsWithin: 3,
        //  The machine solves the bank's speed for its aim line.
        speed: null,
        interval: 5,
        heightKey: "drillWallReadHeight",
        banks: true,
    },
] as const)(
    "the $drill drill",
    ({
        drill,
        spawnX,
        spawnZ,
        landsAt,
        landsWithin,
        speed,
        interval,
        heightKey,
        banks,
    }) => {
        //  How far the ball's centre reaches on the default court: each
        //  wall, the roof and the corner walls, less its radius, with 1 cm
        //  for the stream's rounding.
        const court = readArenaNumbers(tuningDefaults);
        const inset = tuningDefaults.ballRadius - 0.01;
        const reach = {
            x: court.length / 2 - inset,
            y: court.roofHeight - inset,
            z: court.width / 2 - inset,
            corner:
                court.length / 2 +
                court.width / 2 -
                court.cornerCut -
                tuningDefaults.ballRadius * Math.SQRT2 +
                0.01,
        };
        it("starts with its own spawn at rest after a custom practice spawn", async ({
            createTestWorld,
        }) => {
            const made = openPractice(createTestWorld);
            driveAway(made, made.car);
            await settle(
                made,
                sendCommand(
                    made.world,
                    drills.commands.setDrillSpawn,
                    readActivityStamp(made.world),
                ),
            );

            const started = await startDrill(made, drill);

            expect(started.status).toBe(CommandStatus.Accepted);
            expect(readDrill(made.world).drill).toBe(drill);
            expectCarOnLine(made.car, spawnX, spawnZ);
            expect(readTrait(made.car, CarTrait)?.velocity.length()).toBe(0);
            expect(readLaunch(made.world).held).toBe(true);
            const planned = readDrillMachineFeed(made.world);
            if (planned?.blockedBy !== null)
                throw new Error(`The feed is held by ${planned?.blockedBy}.`);
            const launched = speed ?? planned.speed;
            startShot(made, made.car);
            const launch = readLaunch(made.world);
            expect(launch.held).toBe(false);
            expect(launch.position.x).toBeGreaterThan(0);
            expect(launch.position.y).toBeCloseTo(tuningDefaults[heightKey], 1);
            expect(launch.velocity.length()).toBeCloseTo(launched, 2);
            if (banks) expect(launch.velocity.z).toBeGreaterThan(0);
            else {
                expect(launch.velocity.z).toBe(0);
                expect(launch.velocity.y).toBeCloseTo(
                    launched *
                        Math.sin(
                            (tuningDefaults.drillDigAngle * Math.PI) / 180,
                        ),
                    2,
                );
            }
        });

        it("places the car and the same shot again after a miss, the ball held for the next first input", async ({
            createTestWorld,
        }) => {
            const made = openPractice(createTestWorld);
            const { world, step, car } = made;
            await startDrill(made, drill);
            startShot(made, car);
            const first = readLaunch(world);
            expect(first.held).toBe(false);
            const resetCount = readDrillResets(world);
            const epoch = readPracticeActivity(world).repEpoch;
            driveAway(made, car);

            let landed: { x: number; z: number } | undefined;
            let banked = false;
            for (
                let tick = 0;
                tick <= 600 && readPracticeActivity(world).repEpoch === epoch;
                tick++
            ) {
                const { flown } = readBall(world);
                const { x, y, z } = flown.position;
                expect(Math.abs(x)).toBeLessThanOrEqual(reach.x);
                expect(y).toBeGreaterThanOrEqual(0.89);
                expect(y).toBeLessThanOrEqual(reach.y);
                expect(Math.abs(z)).toBeLessThanOrEqual(reach.z);
                expect(Math.abs(x) + Math.abs(z)).toBeLessThanOrEqual(
                    reach.corner,
                );
                if (flown.velocity.z < 0) banked = true;
                if (flown.landedAtSeconds !== null) landed = { x, z };
                step();
            }

            expect(banked).toBe(banks);
            expect(Math.abs((landed?.x ?? Infinity) - landsAt)).toBeLessThan(
                landsWithin,
            );
            expect(Math.abs((landed?.z ?? Infinity) - spawnZ)).toBeLessThan(3);
            //  The result beat over, the room placed the same shot again.
            expect(readDrillResets(world)).toBe(resetCount + 1);
            expectCarOnLine(car, spawnX, spawnZ);
            const next = readBall(world).flown;
            expect(next.isHeld).toBe(true);
            expect(next.position.toArray()).toEqual(first.position.toArray());
            //  It waits for the first input, past any interval.
            step(interval * 60 + 2);
            expect(readBall(world).flown.isHeld).toBe(true);
            startShot(made, car);
            const again = readLaunch(world);
            expect(again.held).toBe(false);
            expect(again.position.toArray()).toEqual(first.position.toArray());
            expect(again.velocity.toArray()).toEqual(first.velocity.toArray());
        });

        it("places the shot again and clears the car's roll on resetDrill", async ({
            createTestWorld,
        }) => {
            const made = openPractice(createTestWorld);
            const { world, step, car } = made;
            await startDrill(made, drill);
            startShot(made, car);
            const first = readLaunch(world);
            const firstCount = first.puts;
            driveAway(made, car);
            step(60);
            writePredictedForTest(car, CarTrait, {
                rollStartSeconds: readGameSeconds(world),
                setReadyAtSeconds: readGameSeconds(world) + 10,
            });

            const reset = await settle(
                made,
                sendCommand(
                    world,
                    drills.commands.resetDrill,
                    readActivityStamp(world),
                ),
            );

            expect(reset.status).toBe(CommandStatus.Accepted);
            expectCarOnLine(car, spawnX, spawnZ);
            expect(readTrait(car, CarTrait)?.velocity.length()).toBe(0);
            expect(readTrait(car, CarTrait)?.rollStartSeconds).toBe(noRoll);
            expect(readTrait(car, CarTrait)?.setReadyAtSeconds).toBe(0);
            const restarted = readLaunch(world);
            expect(restarted.held).toBe(true);
            expect(restarted.puts).toBe(firstCount + 1);
            expect(restarted.position.toArray()).toEqual(
                first.position.toArray(),
            );
            startShot(made, car);
            const again = readLaunch(world);
            expect(again.held).toBe(false);
            expect(again.velocity.toArray()).toEqual(first.velocity.toArray());
        });

        it("refuses to move its fixed spawn", async ({ createTestWorld }) => {
            const made = openPractice(createTestWorld);
            const { world, car } = made;
            await startDrill(made, drill);
            driveAway(made, car);

            const changed = await settle(
                made,
                sendCommand(
                    world,
                    drills.commands.setDrillSpawn,
                    readActivityStamp(world),
                ),
            );

            expect(changed).toMatchObject({
                status: CommandStatus.Refused,
                reason: DrillRefusal.FixedSpawn,
            });
        });

        it("refuses a hold that would interrupt the feeds", async ({
            createTestWorld,
        }) => {
            const made = openPractice(createTestWorld);
            const { world } = made;
            await startDrill(made, drill);
            const launches = readLaunch(world).launches;

            const held = await settle(
                made,
                sendCommand(world, balls.commands.placeBall, {
                    x: 0,
                    y: 0,
                    z: 0,
                    vx: 0,
                    vy: 0,
                    vz: 0,
                    atHold: true,
                }),
            );

            expect(held).toMatchObject({
                status: CommandStatus.Refused,
                reason: PlaceBallRefusal.DrillHolds,
            });
            expect(readLaunch(world).launches).toBe(launches);
        });
    },
);

describe("the smash drill", () => {
    it("puts the car on the drill's spawn at rest and sets the ball at the net on the first input", async ({
        createTestWorld,
    }) => {
        const made = openPractice(createTestWorld);
        driveAway(made, made.car);
        const started = await startDrill(made, DrillKind.Smash);
        expect(started.status).toBe(CommandStatus.Accepted);
        expect(readDrill(made.world).drill).toBe(DrillKind.Smash);
        expect(readCarAt(made.car)).toEqual({
            x: tuningDefaults.practiceSpawnX,
            z: tuningDefaults.practiceSpawnZ,
        });
        expect(readTrait(made.car, CarTrait)?.velocity.length()).toBe(0);
        const set = readMachineSet(
            tuningDefaults,
            -1,
            readArenaNumbers(tuningDefaults),
        );
        const waiting = readBall(made.world).flown;
        expect(waiting.isHeld).toBe(true);
        expect(waiting.position.toArray()).toEqual([
            set.position.x,
            set.position.y,
            set.position.z,
        ]);
        startShot(made, made.car);
        const { ball, flown } = readBall(made.world);
        expect(flown.isHeld).toBe(false);
        expect(flown.position.x).toBeCloseTo(set.position.x, 6);
        expect(flown.velocity.x).toBe(0);
        expect(flown.velocity.y).toBeGreaterThan(0);
        //  The drill owns the reset now.
        expect(ball.get(BallTrait)?.returnsToHold).toBe(false);
    });

    it("resets the car and feeds again once the ball has lain its reset time", async ({
        createTestWorld,
    }) => {
        const made = openPractice(createTestWorld);
        await startDrill(made, DrillKind.Smash);
        startShot(made, made.car);
        driveAway(made, made.car);
        //  Up to the set height and down: well under ten seconds.
        let landedAt: number | null = null;
        for (let tick = 0; tick < 600 && landedAt === null; tick++) {
            made.step();
            landedAt = readBall(made.world).flown.landedAtSeconds;
        }
        if (landedAt === null) throw new Error("The set never landed.");
        //  Still lying there, the car where it was driven.
        expect(readCarAt(made.car)).toEqual({ x: -25, z: 12 });
        made.step(Math.ceil(tuningDefaults.drillResetAfterLanding * 60) + 2);
        expect(readCarAt(made.car)).toEqual({
            x: tuningDefaults.practiceSpawnX,
            z: tuningDefaults.practiceSpawnZ,
        });
        expect(readBall(made.world).flown.isHeld).toBe(true);
        startShot(made, made.car);
        const { flown } = readBall(made.world);
        expect(flown.landedAtSeconds).toBeNull();
        expect(flown.velocity.y).toBeGreaterThan(0);
    });

    it("names the player who starts or resets the drill and when, which the drill's own resets keep", async ({
        createTestWorld,
    }) => {
        const made = openPractice(createTestWorld);
        const ada = readPlayerId(made.player);
        await startDrill(made, DrillKind.Smash);
        const started = readDrillReset(made.world);
        //  The name is kept with the press, so the note outlives the
        //  presser's leaving.
        expect(started).toMatchObject({ playerId: ada, name: "Ada" });
        made.step(30);
        await settle(
            made,
            sendCommand(
                made.world,
                drills.commands.resetDrill,
                readActivityStamp(made.world),
            ),
        );
        const pressed = readDrillReset(made.world);
        expect(pressed?.playerId).toBe(ada);
        expect(pressed?.atSeconds).toBeGreaterThan(started?.atSeconds ?? 0);
        //  A reset the room makes, here on a write to the ball's gravity,
        //  names nobody new.
        const resets = readDrillResets(made.world);
        await settle(
            made,
            sendCommand(made.world, tuning.commands.setTuning, {
                key: "ballGravity",
                value: 6,
            }),
        );
        made.step();
        expect(readDrillResets(made.world)).toBeGreaterThan(resets);
        expect(readDrillReset(made.world)).toEqual(pressed);
    });

    it("resets on resetDrill, at the spawn Set spawn here took", async ({
        createTestWorld,
    }) => {
        const made = openPractice(createTestWorld);
        await startDrill(made, DrillKind.Smash);
        runAuthoritativeSystemForTest(made, (step) =>
            resetCar(step, made.car, { x: -20, z: 5, yaw: 0.3 }),
        );
        const spawned = await settle(
            made,
            sendCommand(
                made.world,
                drills.commands.setDrillSpawn,
                readActivityStamp(made.world),
            ),
        );
        expect(spawned.status).toBe(CommandStatus.Accepted);
        expect(readDrill(made.world)).toMatchObject({
            spawnX: -20,
            spawnZ: 5,
        });
        //  The car's attitude on the record's 0.0001 grid.
        expect(readDrill(made.world).spawnYaw).toBeCloseTo(0.3, 3);
        driveAway(made, made.car);
        const reset = await settle(
            made,
            sendCommand(
                made.world,
                drills.commands.resetDrill,
                readActivityStamp(made.world),
            ),
        );
        expect(reset.status).toBe(CommandStatus.Accepted);
        expect(readCarAt(made.car)).toEqual({ x: -20, z: 5 });
        expect(readBall(made.world).flown.isHeld).toBe(true);
        startShot(made, made.car);
        expect(readBall(made.world).flown.velocity.y).toBeGreaterThan(0);
    });

    it("resets on a write to the ball's gravity and on a rebuild, but not on an arena key or another key", async ({
        createTestWorld,
    }) => {
        const made = openPractice(createTestWorld);
        await startDrill(made, DrillKind.Smash);
        const resets: [string, () => Promise<{ status: string }>, boolean][] = [
            [
                "ballGravity",
                () =>
                    sendCommand(made.world, tuning.commands.setTuning, {
                        key: "ballGravity",
                        value: 6,
                    }),
                true,
            ],
            [
                "netHeight, staged",
                () =>
                    sendCommand(made.world, tuning.commands.setTuning, {
                        key: "netHeight",
                        value: 4,
                    }),
                false,
            ],
            [
                "rebuild",
                () => sendCommand(made.world, arenas.commands.rebuildArena, {}),
                true,
            ],
            [
                "rollPower",
                () =>
                    sendCommand(made.world, tuning.commands.setTuning, {
                        key: "rollPower",
                        value: 12,
                    }),
                false,
            ],
        ];
        for (const [name, write, isReset] of resets) {
            driveAway(made, made.car);
            expect((await settle(made, write())).status, name).toBe(
                CommandStatus.Accepted,
            );
            made.step();
            expect(readCarAt(made.car), name).toEqual(
                isReset
                    ? {
                          x: tuningDefaults.practiceSpawnX,
                          z: tuningDefaults.practiceSpawnZ,
                      }
                    : { x: -25, z: 12 },
            );
        }
    });

    it("keeps the spawn of the court as it stands until Rebuild arena applies a new one", async ({
        createTestWorld,
    }) => {
        const made = openPractice(createTestWorld);
        await settle(
            made,
            sendCommand(made.world, tuning.commands.setTuning, {
                key: "practiceSpawnX",
                value: -20,
            }),
        );
        driveAway(made, made.car);
        await settle(
            made,
            sendCommand(
                made.world,
                drills.commands.resetDrill,
                readActivityStamp(made.world),
            ),
        );
        expect(readCarAt(made.car).x).toBe(tuningDefaults.practiceSpawnX);
        await settle(
            made,
            sendCommand(made.world, arenas.commands.rebuildArena, {}),
        );
        made.step();
        expect(readCarAt(made.car).x).toBe(-20);
    });

    it("feeds the set again when a write to the ball replaces it mid-flight", async ({
        createTestWorld,
    }) => {
        const made = openPractice(createTestWorld);
        await startDrill(made, DrillKind.Smash);
        startShot(made, made.car);
        made.step(10);
        await settle(
            made,
            sendCommand(made.world, tuning.commands.setTuning, {
                key: "ballRadius",
                value: 1,
            }),
        );
        made.step(3);
        //  The new ball waits at the set's start for the next first input.
        expect(readBall(made.world).flown.isHeld).toBe(true);
        startShot(made, made.car);
        const { ball, flown } = readBall(made.world);
        expect(flown.isHeld).toBe(false);
        expect(flown.velocity.y).not.toBe(0);
        expect(ball.get(BallTrait)?.returnsToHold).toBe(false);
    });

    for (const [name, topEdge, ballRadius] of [
        ["a 6 m top edge", 6, 0.9],
        ["a 4 m top edge and a 0.8 m ball", 4, 0.8],
    ] as const)
        it(`sets a vertical ball on a short, low court with ${name}, untouched to its landing`, async ({
            createTestWorld,
        }) => {
            const made = openPractice(createTestWorld);
            const writes: [string, number][] = [
                ["arenaLength", 32],
                ["roofHeight", 10],
                ["topEdge", topEdge],
                ["ballRadius", ballRadius],
                ["drillSetFromNet", 20],
            ];
            for (const [key, value] of writes)
                await settle(
                    made,
                    sendCommand(made.world, tuning.commands.setTuning, {
                        key: key as "arenaLength",
                        value,
                    }),
                );
            await settle(
                made,
                sendCommand(made.world, arenas.commands.rebuildArena, {}),
            );
            await startDrill(made, DrillKind.Smash);
            startShot(made, made.car);
            //  The set lands by the spawn: the car makes way.
            driveAway(made, made.car);
            let top = -Infinity;
            let hasLanded = false;
            for (let tick = 0; tick < 600 && !hasLanded; tick++) {
                made.step();
                const { flown } = readBall(made.world);
                hasLanded = flown.landedAtSeconds !== null;
                if (hasLanded) break;
                top = Math.max(top, flown.position.y);
                //  Straight up and straight down: no face turned it.
                expect(flown.velocity.x, `tick ${tick}`).toBe(0);
                expect(flown.velocity.z, `tick ${tick}`).toBe(0);
            }
            expect(hasLanded).toBe(true);
            expect(top).toBeGreaterThan(8);
        });
});

describe("free play", () => {
    it("brings a ball a write replaced mid-flight back to the court's hold", async ({
        createTestWorld,
    }) => {
        const made = openPractice(createTestWorld);
        runAuthoritativeSystemForTest(made, (step) =>
            launchBall(step, {
                position: { x: -6, y: 3, z: 0 },
                velocity: { x: 0, y: 10, z: 4 },
            }),
        );
        made.step(10);
        await settle(
            made,
            sendCommand(made.world, tuning.commands.setTuning, {
                key: "ballRadius",
                value: 1,
            }),
        );
        made.step(3);
        const { flown } = readBall(made.world);
        expect(flown.isHeld).toBe(true);
        //  The hold fits the new, larger ball.
        expect(flown.position.toArray()).toEqual(
            readBallHold({ ...tuningDefaults, ballRadius: 1 }).toArray(),
        );
    });
});

describe("a ball in play", () => {
    //  Every drill puts the next ball in play once the last is dead: the
    //  attempt placed again, the car on its spawn and the ball held for the
    //  first input.
    const kinds = [
        DrillKind.FreePlay,
        DrillKind.Smash,
        DrillKind.Dig,
        DrillKind.WallRead,
        DrillKind.Serve,
    ] as const;

    /** Past every drill's feed interval and reset time, by a second: the
     *  proof needs only the longest clock passed, and each tick costs. */
    const keptSeconds =
        Math.max(
            tuningDefaults.drillDigInterval,
            tuningDefaults.drillWallReadInterval,
            tuningDefaults.serveClockSeconds,
            tuningDefaults.drillResetAfterLanding,
            tuningDefaults.ballReturnSeconds,
        ) + 1;
    const records = createQuery(DrillTrait);

    function readFedAt(world: World) {
        const record = findEntity(world, records);
        return record ? readTrait(record, DrillTrait)?.fedAtSeconds : undefined;
    }

    /** Keeps the ball up over the player's half for `seconds`, a touch a
     *  second as a player's sets and taps would: each launch climbs and
     *  comes back to 5 m in one second under the ball's gravity. */
    function keepUp(made: CreateTestWorldResult, seconds: number) {
        const climb = tuningDefaults.ballGravity / 2;
        for (let tick = 0; tick < seconds * 60; tick++) {
            if (tick % 60 === 0)
                runAuthoritativeSystemForTest(made, (step) =>
                    launchBall(step, {
                        position: { x: -8, y: 5, z: 0 },
                        velocity: { x: 0, y: climb, z: 0 },
                    }),
                );
            else made.step();
            const { flown } = readBall(made.world);
            expect(flown.isHeld).toBe(false);
            expect(flown.landedAtSeconds).toBeNull();
        }
    }

    /** Steps until the ball lands, within `seconds`. */
    function stepToLanding(made: CreateTestWorldResult, seconds: number) {
        for (let tick = 0; tick < seconds * 60; tick++) {
            if (readBall(made.world).flown.landedAtSeconds !== null) return;
            made.step();
        }
        throw new Error("The ball never landed.");
    }

    for (const drill of kinds)
        it(`keeps the ${drill} drill's ball in play past every clock, and places the next attempt once it is dead`, async ({
            createTestWorld,
        }) => {
            const made = openPractice(createTestWorld);
            const { world, car } = made;
            if (drill === DrillKind.Serve) await startServe(made);
            else await startDrill(made, drill);
            startShot(made, car);
            driveAway(made, car);
            const fedAt = readFedAt(world);
            const resets = readDrillResets(world);

            keepUp(made, keptSeconds);

            expect(readFedAt(world)).toBe(fedAt);
            expect(readDrillResets(world)).toBe(resets);
            expect(readCarAt(car)).toEqual({ x: -25, z: 12 });

            stepToLanding(made, 5);
            const lain = tuningDefaults.drillResetAfterLanding;
            //  Lying there, just short of its delay, nothing has moved.
            made.step(Math.floor(lain * 60) - 2);
            expect(readFedAt(world)).toBe(fedAt);
            expect(readDrillResets(world)).toBe(resets);
            expect(readBall(world).flown.landedAtSeconds).not.toBeNull();
            made.step(4);
            const { flown } = readBall(world);
            //  A launched shot's next placement starts its kickoff hold.
            if (drill === DrillKind.FreePlay || drill === DrillKind.Serve)
                expect(readFedAt(world)).toBe(fedAt);
            else expect(readFedAt(world)).toBeGreaterThan(fedAt ?? Infinity);
            expect(readDrillResets(world)).toBe(resets + 1);
            expect(flown.isHeld).toBe(true);
        }, 20_000);
});
