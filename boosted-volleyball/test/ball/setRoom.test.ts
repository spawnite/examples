// @vitest-environment node
import {
    CommandStatus,
    definePlugin,
    defineSystem,
    Phase,
    readControlled,
    readEvents,
    readFlight,
    readGameSeconds,
    readTickRate,
    readTrait,
    sendCommand,
    setTrait,
    teleport,
    TransformTrait,
    FlightTrait,
    type AuthoritativeStep,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import {
    addPlayer,
    it,
    setCreatorClaim,
    type CreateTestWorld,
    type CreateTestWorldResult,
} from "@spawnite/engine/testing";
import { Quaternion, Vector3 } from "three";
import { describe, expect, vi } from "vitest";
import {
    findBall,
    launchBall,
    RallyPhase,
    RallyTrait,
} from "../../src/ball/ball";
import { balls } from "../../src/ball/balls";
import { readCarBox } from "../../src/ball/contact";
import { placeSetBase } from "../../src/ball/setDome";
import { BallHitEvent } from "../../src/ball/hits";
import { SetPressedEvent } from "../../src/ball/setPresses";
import { HitGrade } from "../../src/ball/hitRule";
import { FeedBallRefusal } from "../../src/ball/refusals";
import { startMatch } from "../../src/rules/rally";
import { findMatchEntity, RefereeTrait } from "../../src/rules/matchState";
import { SideTrait } from "../../src/rules/sides";
import {
    isClearOfNet,
    isSideSetSpent,
    readSetCourt,
    readSetPress,
    readSetTier,
    SetRefusal,
    SetTier,
    solveSet,
    type SetShot,
} from "../../src/ball/set";
import { arenas } from "../../src/arena/arena";
import {
    isInsideCourtVolume,
    readArenaNumbers,
} from "../../src/arena/dimensions";
import { tuning as tuningPlugin } from "../../src/tuning/tuning";
import { CarTrait, facingBlueYaw, resetCar } from "../../src/car/car";
import { readRingTier } from "../../src/views/set/SetRing";
import { game } from "../../src/game";
import { room } from "../../src/room";
import { readCountdownSeconds } from "../../src/rules/match";
import { tuningDefaults, type Tuning } from "../../src/tuning/defaults";

//  The set's press in a world of its own: a set from close lifts the ball
//  straight up to the clean height and cools the set for 8 s, a press with
//  no ball in reach or on a fast ball costs the whiff's 2 s, a press while
//  cooling is refused, and the creator's slow feed drops a ball a press
//  can set.

const tuning = tuningDefaults;

//  A world steps a few hundred ticks a case, slow on a loaded machine.
vi.setConfig({ testTimeout: 30_000 });

/** Every launch the room told the pages of, in order. */
const heard: { grade: HitGrade; setTier: string }[] = [];
/** Every set press the room told the pages of, in order. */
const pressed: { car: Entity | null; isSet: boolean }[] = [];
const hitLog = definePlugin(() => ({
    name: "hit-log",
    systems: [
        defineSystem({
            name: "logHits",
            phase: Phase.Rules,
            run: (step) => {
                for (const { record } of readEvents(step, BallHitEvent))
                    heard.push({
                        grade: record.grade,
                        setTier: record.setTier,
                    });
                for (const { record, entity } of readEvents(
                    step,
                    SetPressedEvent,
                ))
                    pressed.push({ car: entity, isSet: record.isSet });
            },
        }),
    ],
}));

/** What the room does on its next tick for a case: a launch the sweep
 *  throws, or a car moved into place. */
let nextAct: ((step: AuthoritativeStep) => void) | null = null;
const testActs = definePlugin(() => ({
    name: "test-acts",
    systems: [
        defineSystem({
            name: "runTestAct",
            phase: Phase.Rules,
            run: (step) => {
                if (!step.authoritative || !nextAct) return;
                nextAct(step);
                nextAct = null;
            },
        }),
    ],
}));

function openPractice(createTestWorld: CreateTestWorld) {
    heard.length = 0;
    pressed.length = 0;
    const made = createTestWorld({
        plugins: [...game.plugins, hitLog(), testActs()],
        room,
    });
    const player = addPlayer(made.world, { name: "Ada" });
    setCreatorClaim(made.world, player, true);
    made.step(30);
    const [car] = readControlled(made.world, player, CarTrait);
    if (!car) throw new Error("Ada has no car.");
    return { made, car };
}

/** Sends `command` and steps a quarter second, so the next command clears
 *  the sender's rate. */
async function settle<Result>(
    { step }: CreateTestWorldResult,
    sent: Promise<Result>,
    ticks = 15,
) {
    step(ticks);
    return sent;
}

/** Throws a ball from `at` at `velocity`, from the creator's tool. */
function throwBall(
    made: CreateTestWorldResult,
    at: { x: number; y: number; z: number },
    velocity: { x: number; y: number; z: number },
) {
    return sendCommand(made.world, balls.commands.placeBall, {
        ...at,
        vx: velocity.x,
        vy: velocity.y,
        vz: velocity.z,
        atHold: false,
    });
}

function readCarAt(car: Entity) {
    const at = car.get(TransformTrait)?.position;
    if (!at) throw new Error("The car has no pose.");
    return at.clone();
}

function press(made: CreateTestWorldResult, car: Entity, ticks = 15) {
    const ball = findBall(made.world);
    if (!ball) throw new Error("No ball.");
    return settle(
        made,
        sendCommand(made.world, balls.commands.set, { ball }, { entity: car }),
        ticks,
    );
}

/** Metres across from the held serve's centre to a car's centre beside
 *  it: the ball clear of the car's side by about a third of a metre, and
 *  inside the clean reach. */
const besideHeldBall = 1.85;

/** A net a car on the sand reaches a ball over: the rows over the net's
 *  top read its thickness and the set's reach, not its height. */
const lowNet = 3;

/** Builds the arena with `lowNet`. */
async function buildLowNet(made: CreateTestWorldResult) {
    expect(
        await settle(
            made,
            sendCommand(made.world, tuningPlugin.commands.setTuning, {
                key: "netHeight",
                value: lowNet,
            }),
        ),
    ).toMatchObject({ status: CommandStatus.Accepted });
    expect(
        await settle(
            made,
            sendCommand(made.world, arenas.commands.rebuildArena, {}),
            30,
        ),
    ).toMatchObject({ status: CommandStatus.Accepted });
}

function readSetReady(world: World, car: Entity) {
    return (car.get(CarTrait)?.setReadyAtSeconds ?? 0) - readGameSeconds(world);
}

/** The highest the ball's centre climbs from now on its flight. */
function readApexAhead(world: World) {
    const ball = findBall(world);
    if (!ball) throw new Error("No ball.");
    let apex = -Infinity;
    const now = readGameSeconds(world);
    for (let ahead = 0; ahead < 4; ahead += 1 / 60) {
        const flown = readFlight(world, ball, { atSeconds: now + ahead });
        if (!flown) break;
        apex = Math.max(apex, flown.position.y);
    }
    return apex;
}

/** The presses the sweep draws for each court, beside its fixed rows. */
const sweptPresses = 100;

/** A seeded draw in [0, 1): mulberry32. */
function createRandom(seed: number) {
    let state = seed >>> 0;
    return () => {
        state = (state + 0x6d2b79f5) >>> 0;
        let mixed = state;
        mixed = Math.imul(mixed ^ (mixed >>> 15), mixed | 1);
        mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
        return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
    };
}

/** A press beside one face of a court, on either side, at a gap from it
 *  that is the clearance exactly one time in five, with a ball moving any
 *  way at up to the fastest a set takes. */
function drawPress(random: () => number, court: Tuning): SetShot {
    const halfLength = court.arenaLength / 2;
    const halfWidth = court.arenaWidth / 2;
    const radius = court.ballRadius;
    const roof = court.roofHeight;
    const numbers = readArenaNumbers(court);
    const sideSign = random() < 0.5 ? -1 : 1;
    const span = (from: number, to: number) => from + random() * (to - from);
    for (;;) {
        const gap = random() < 0.2 ? 0.05 : span(0, 2.5);
        const along = random() < 0.5 ? -1 : 1;
        //  x into the setter's half, from the net plane.
        let into = span(radius, halfLength);
        let y = span(radius + 0.3, roof - radius - 1);
        let z = span(-halfWidth, halfWidth);
        switch (Math.floor(random() * 6)) {
            case 0:
                into = halfLength - radius - gap;
                break;
            case 1:
                z = along * (halfWidth - radius - gap);
                break;
            case 2: {
                into = halfLength - radius - gap - span(0, court.cornerCut);
                const sum =
                    halfLength +
                    halfWidth -
                    court.cornerCut -
                    (radius + gap) * Math.SQRT2;
                z = along * (sum - into);
                break;
            }
            case 3: {
                y = roof - radius - 0.6 - span(0, 2);
                const sum =
                    halfLength +
                    roof -
                    court.topEdge * Math.SQRT1_2 -
                    (radius + gap) * Math.SQRT2;
                into = sum - y;
                break;
            }
            case 4:
                y = roof - radius - gap;
                break;
            default:
                into = radius + court.netThickness / 2 + 0.05 + gap;
        }
        const position = { x: sideSign * into, y, z };
        if (!isInsideCourtVolume(numbers, position, radius + 1e-3)) continue;
        //  A press finds no set for a ball not clear of the net.
        if (!isClearOfNet(position.x, sideSign, radius, court.netThickness))
            continue;
        const heading = new Vector3(
            span(-1, 1),
            span(-1, 1),
            span(-1, 1),
        ).normalize();
        const speed = span(0, 0.98 * court.setFastestBall);
        return {
            position,
            velocity: {
                x: heading.x * speed,
                y: heading.y * speed,
                z: heading.z * speed,
            },
            tier: random() < 0.5 ? SetTier.Clean : SetTier.Loose,
            sideSign,
        };
    }
}

/** What went wrong with the launch the room just made, stepped by the
 *  engine's own flight to its landing: a tick whose speed is not the
 *  air's alone, gravity then drag, so the ball met something, a landing
 *  off the line it flew, or the ball's centre past the net's line. Null
 *  where it flew clean. */
function readContactFault(
    world: World,
    ball: Entity,
    court: ReturnType<typeof readSetCourt>,
    sideSign: -1 | 1,
) {
    //  The launch's tick, as its stored seconds round to one.
    const launchTick = Math.round(
        (ball.get(RallyTrait)?.launchAtSeconds ?? 0) / court.tickSeconds,
    );
    const read = (tick: number) => {
        const flown = readFlight(world, ball, {
            atSeconds: (launchTick + tick) * court.tickSeconds,
        });
        if (!flown) return null;
        return {
            position: flown.position.clone(),
            velocity: flown.velocity.clone(),
            landed: flown.landedAtSeconds !== null,
        };
    };
    let last = read(0);
    if (!last || last.landed) return "no flight at the launch";
    const line = court.radius + court.netThickness / 2;
    for (let tick = 1; tick < 1500; tick++) {
        const now = read(tick);
        if (!now) return `no flight at tick ${tick}`;
        const expected = last.velocity.clone();
        expected.y -= court.gravity * court.tickSeconds;
        if (court.drag > 0)
            expected.multiplyScalar(
                1 / (1 + court.drag * expected.length() * court.tickSeconds),
            );
        //  The free path reaches the floor within this tick: the engine
        //  lands the ball there, on this tick or, from a contact at the
        //  tick's very end, the next, where the free path met the floor.
        const floored =
            last.position.y + expected.y * court.tickSeconds <=
            court.radius + 1e-9;
        if (now.landed || floored) {
            const share =
                (last.position.y - court.radius) /
                Math.max(-expected.y * court.tickSeconds, 1e-12);
            const met = last.position
                .clone()
                .addScaledVector(expected, share * court.tickSeconds);
            const end = now.landed ? now : read(tick + 1);
            if (!end?.landed) return `flew on past the floor at tick ${tick}`;
            if (end.position.distanceTo(met) > 1e-6)
                return `landed off its line at tick ${tick}`;
            return sideSign * met.x < line
                ? `crossed the net's line at tick ${tick}`
                : null;
        }
        if (now.velocity.distanceTo(expected) > 1e-6)
            return `met something at tick ${tick}, at ${now.position
                .toArray()
                .map((value) => value.toFixed(3))
                .join(", ")}`;
        if (sideSign * now.position.x < line)
            return `crossed the net's line at tick ${tick}`;
        last = now;
    }
    return "never landed";
}

/** The courts the sweep runs on, each with the rows earlier rounds found. */
const sweptCourts: {
    name: string;
    settings: [keyof Tuning, number][];
    fixed: SetShot[];
}[] = [
    { name: "the default court", settings: [], fixed: [] },
    {
        name: "a small court with deep corners and the whole speed kept",
        settings: [
            ["arenaLength", 32],
            ["arenaWidth", 30],
            ["cornerCut", 14],
            ["ballBounce", 0.35],
            ["setLooseKeep", 1],
        ],
        fixed: ([-1, 1] as const).flatMap((sideSign) => [
            {
                position: { x: sideSign * 15, y: 2, z: 0.7262 },
                velocity: { x: sideSign * 18, y: 0, z: 0 },
                tier: SetTier.Loose,
                sideSign,
            },
            {
                position: { x: sideSign * 4, y: 5, z: 13.5 },
                velocity: { x: 0, y: 0, z: 16 },
                tier: SetTier.Loose,
                sideSign,
            },
            //  Over the end wall's foot curve, under its top edge, where
            //  no apex leaves the top curve clear: the level launch still
            //  drifts in to the flat floor.
            {
                position: { x: sideSign * 13.4864, y: 20.6639, z: 0.0133 },
                velocity: { x: sideSign * 4.0692, y: -6.7183, z: 6.9709 },
                tier: SetTier.Loose,
                sideSign,
            },
            //  Under a corner wall's top edge, inside its true curve's
            //  clearance but clear of the facets the flight meets: the set
            //  keeps off those facets.
            {
                position: { x: sideSign * 6.4866, y: 21.6692, z: -9.1596 },
                velocity: { x: sideSign * 14.7781, y: -5.5234, z: -9.6165 },
                tier: SetTier.Loose,
                sideSign,
            },
        ]),
    },
    {
        //  A ball pressed high against a wall or low on its curve drifts
        //  in to come down on the flat floor.
        name: "the default court with its walls curved 2.5 m",
        settings: [["curveRadius", 2.5]],
        fixed: ([-1, 1] as const).flatMap((sideSign) => [
            {
                position: { x: sideSign * 14, y: 11, z: -17.05 },
                velocity: { x: 0, y: 0, z: 0 },
                tier: SetTier.Clean,
                sideSign,
            },
            {
                position: { x: sideSign * 30.2, y: 1.6, z: 4 },
                velocity: { x: sideSign * 3, y: 0, z: 1 },
                tier: SetTier.Loose,
                sideSign,
            },
        ]),
    },
    {
        name: "a tall court with top edges and a tall net",
        settings: [
            ["arenaLength", 32],
            ["roofHeight", 40],
            ["netHeight", 6],
            ["topEdge", 6],
            //  The loose rise first: it may never pass the clean one.
            ["setLooseRise", 6],
            ["setRise", 6],
        ],
        fixed: ([-1, 1] as const).flatMap((sideSign) =>
            [SetTier.Clean, SetTier.Loose].map((tier) => ({
                position: { x: sideSign * 15, y: 35.45, z: 0 },
                velocity: { x: 0, y: 0, z: 1 },
                tier,
                sideSign,
            })),
        ),
    },
];

describe("the set", () => {
    it("lifts a slow ball over the car straight up to the clean height, and cools for 8 s", async ({
        createTestWorld,
    }) => {
        const { made, car } = openPractice(createTestWorld);
        const at = readCarAt(car);
        //  A ball rising slowly 2.2 m over the car's centre: about a metre
        //  off its roof, inside the clean reach.
        await settle(
            made,
            throwBall(
                made,
                { x: at.x, y: at.y + 2.2, z: at.z },
                {
                    x: 1,
                    y: 3,
                    z: 0,
                },
            ),
            1,
        );
        expect(await press(made, car, 1)).toMatchObject({
            status: CommandStatus.Accepted,
        });
        expect(heard).toEqual([
            { grade: HitGrade.Set, setTier: SetTier.Clean },
        ]);
        expect(pressed).toEqual([{ car, isSet: true }]);
        const ball = findBall(made.world);
        const launched = ball && readTrait(ball, FlightTrait);
        expect(launched?.velocity.x).toBeCloseTo(0, 3);
        expect(launched?.velocity.z).toBeCloseTo(0, 3);
        expect(readApexAhead(made.world)).toBeCloseTo(
            at.y + 2.2 + tuning.setRise,
            0,
        );
        expect(readSetReady(made.world, car)).toBeGreaterThan(
            tuning.setCooldownSeconds - 0.2,
        );
        expect(await press(made, car)).toMatchObject({
            status: CommandStatus.Refused,
            reason: SetRefusal.SetCooling,
        });
        //  A press the set's cooldown refuses is no press.
        expect(pressed).toHaveLength(1);
    });

    it.for([1, 2])(
        "applies height factor %i to the next press without rebuilding the room",
        async (factor, { createTestWorld }) => {
            const { made, car } = openPractice(createTestWorld);
            expect(
                await settle(
                    made,
                    sendCommand(made.world, tuningPlugin.commands.setTuning, {
                        key: "setHeightFactor",
                        value: factor,
                    }),
                    1,
                ),
            ).toMatchObject({ status: CommandStatus.Accepted });
            const at = readCarAt(car);
            const height = factor === 1 ? 3.2 : 3.8;
            await settle(
                made,
                throwBall(
                    made,
                    { x: at.x, y: at.y + height, z: at.z },
                    { x: 0, y: 0.1, z: 0 },
                ),
                1,
            );
            const result = await press(made, car, 1);
            expect(pressed).toEqual([{ car, isSet: factor === 2 }]);
            if (factor === 1) {
                expect(result).toMatchObject({
                    status: CommandStatus.Refused,
                    reason: SetRefusal.OutOfReach,
                });
                expect(heard).toEqual([]);
            } else {
                expect(result).toMatchObject({
                    status: CommandStatus.Accepted,
                });
                expect(heard).toEqual([
                    { grade: HitGrade.Set, setTier: SetTier.Loose },
                ]);
            }
        },
    );

    /** Faces the car the net from `sign`'s half, `gap` metres behind a slow
     *  ball `fromNet` off the net's plane, just off the sand, and presses. */
    async function pressByNet(
        createTestWorld: CreateTestWorld,
        { sign, fromNet, gap }: { sign: -1 | 1; fromNet: number; gap: number },
    ) {
        const { made, car } = openPractice(createTestWorld);
        const yaw = sign < 0 ? -Math.PI / 2 : Math.PI / 2;
        const readBase = () => {
            const state = car.get(CarTrait);
            if (!state) throw new Error("No car.");
            return placeSetBase(readCarAt(car), state.rotation, new Vector3());
        };
        /** Sets the car down at `x` and lets its springs settle. */
        const stand = (x: number) => {
            nextAct = (step) => resetCar(step, car, { x, z: 0, yaw });
            made.step(30);
        };
        stand(sign * 8);
        const offset = readBase().x - readCarAt(car).x;
        stand(sign * (fromNet + gap) - offset);
        await settle(
            made,
            throwBall(
                made,
                { x: sign * fromNet, y: tuning.ballRadius + 0.05, z: 0 },
                { x: 0, y: 0.5, z: 0 },
            ),
            1,
        );
        return press(made, car, 1);
    }

    it.for([
        { half: "orange", sign: -1 },
        { half: "blue", sign: 1 },
    ] as const)(
        "reaches 2.55 m to a ball clear of the net on the $half half, and takes none nearer the net",
        async ({ sign }, { createTestWorld }) => {
            const clear = { sign, fromNet: 1.35, gap: 2.55 };
            expect(await pressByNet(createTestWorld, clear)).toMatchObject({
                status: CommandStatus.Accepted,
            });
            expect(heard).toEqual([
                { grade: HitGrade.Set, setTier: SetTier.Loose },
            ]);
            for (const refused of [
                { ...clear, gap: 2.7 },
                { ...clear, fromNet: 1.28 },
                //  Past the net's plane, which the dome of a car by the net
                //  reaches over.
                { sign, fromNet: -1.35, gap: 2.55 },
            ])
                expect(
                    await pressByNet(createTestWorld, refused),
                ).toMatchObject({
                    status: CommandStatus.Refused,
                    reason: SetRefusal.OutOfReach,
                });
        },
    );

    it("gives each tier the same pop from the sand, mid height and high in the air, and caps it under the roof", async ({
        createTestWorld,
    }) => {
        /** Sets a ball rising slowly `over` metres over the car's centre,
         *  the car set down `lift` metres over the sand, and answers the
         *  tier the room heard, the launch's speed up, where it left and
         *  the apex its flight reaches. */
        async function setOver(lift: number, over: number) {
            const { made, car } = openPractice(createTestWorld);
            const spawn = readCarAt(car);
            nextAct = (step) =>
                resetCar(step, car, {
                    x: spawn.x,
                    y: lift,
                    z: spawn.z,
                    yaw: 0,
                });
            made.step(1);
            const at = readCarAt(car);
            await settle(
                made,
                throwBall(
                    made,
                    { x: at.x, y: at.y + over, z: at.z },
                    { x: 1, y: 3, z: 0 },
                ),
                1,
            );
            expect(await press(made, car, 1)).toMatchObject({
                status: CommandStatus.Accepted,
            });
            const ball = findBall(made.world);
            const launched = ball && readTrait(ball, FlightTrait);
            if (!launched) throw new Error("The set made no launch.");
            return {
                carY: at.y,
                tier: heard[0]?.setTier,
                speedUp: launched.velocity.y,
                fromY: launched.position.y,
                apex: readApexAhead(made.world),
            };
        }
        //  2.2 m over the car's centre is about 0.65 m off its roof, a
        //  clean press, and 3.4 m is about 1.85 m off it, a loose one.
        for (const [tier, over, rise] of [
            [SetTier.Clean, 2.2, tuning.setRise],
            [SetTier.Loose, 3.4, tuning.setLooseRise],
        ] as const) {
            const [sand, ...air] = [
                await setOver(0, over),
                await setOver(4, over),
                await setOver(8, over),
            ];
            if (!sand) throw new Error("No press from the sand.");
            expect(air.map((set) => set.carY - sand.carY)).toEqual([
                expect.closeTo(4, 0),
                expect.closeTo(8, 0),
            ]);
            for (const set of [sand, ...air]) {
                expect(set.tier).toBe(tier);
                expect(set.speedUp).toBeCloseTo(sand.speedUp, 1);
                expect(set.apex - set.fromY).toBeCloseTo(rise, 1);
            }
        }
        //  From 17.2 m the clean rise would pass the roof's cap.
        const roofCap =
            tuning.roofHeight - tuning.ballRadius - tuning.setRoofMargin;
        const high = await setOver(15, 2.2);
        expect(high.tier).toBe(SetTier.Clean);
        expect(high.apex).toBeCloseTo(roofCap, 1);
        expect(high.apex - high.fromY).toBeLessThan(tuning.setRise - 1);
    });

    it("refuses as out of reach a ball under a car in the air, even clear of its nose", async ({
        createTestWorld,
    }) => {
        const box = readCarBox();
        /** Presses on a ball `below` metres under the belly of a car held
         *  8 m up, its centre `ahead` metres before the nose. */
        async function pressUnder(ahead: number, below: number) {
            const { made, car } = openPractice(createTestWorld);
            const spawn = readCarAt(car);
            nextAct = (step) =>
                resetCar(step, car, { x: spawn.x, y: 8, z: spawn.z, yaw: 0 });
            made.step(1);
            const at = readCarAt(car);
            const nose = -box.centre.z + box.halves[2];
            await settle(
                made,
                throwBall(
                    made,
                    {
                        x: at.x,
                        y:
                            at.y +
                            box.centre.y -
                            box.halves[1] -
                            tuning.ballRadius -
                            below,
                        z: at.z - (ahead === 0 ? 0 : nose + ahead),
                    },
                    { x: 0, y: 0.5, z: 0 },
                ),
                1,
            );
            const answer = await press(made, car, 1);
            return { answer, cooling: readSetReady(made.world, car) };
        }
        const under = await pressUnder(0, 1.5);
        expect(under.answer).toMatchObject({
            status: CommandStatus.Refused,
            reason: SetRefusal.OutOfReach,
        });
        expect(under.cooling).toBeGreaterThan(tuning.setWhiffSeconds - 0.2);
        expect(heard).toEqual([]);
        const ahead = await pressUnder(1.25, 0.1);
        expect(ahead.answer).toMatchObject({
            status: CommandStatus.Refused,
            reason: SetRefusal.OutOfReach,
        });
        expect(ahead.cooling).toBeGreaterThan(tuning.setWhiffSeconds - 0.2);
        expect(heard).toEqual([]);
    });

    it("hides the standing bands below the roof, even near the car", async ({
        createTestWorld,
    }) => {
        const box = readCarBox();
        /** The ring's tier for a slow ball `below` metres under the belly
         *  of a car held 8 m up, as the player's page draws it. */
        async function readUnder(below: number) {
            const { made, car } = openPractice(createTestWorld);
            const spawn = readCarAt(car);
            nextAct = (step) =>
                resetCar(step, car, { x: spawn.x, y: 8, z: spawn.z, yaw: 0 });
            made.step(1);
            const at = readCarAt(car);
            await settle(
                made,
                throwBall(
                    made,
                    {
                        x: at.x,
                        y:
                            at.y +
                            box.centre.y -
                            box.halves[1] -
                            tuning.ballRadius -
                            below,
                        z: at.z,
                    },
                    { x: 0, y: 0.5, z: 0 },
                ),
                1,
            );
            const ball = findBall(made.world);
            const state = car.get(CarTrait);
            const pose = car.get(TransformTrait);
            if (!ball || !state || !pose) throw new Error("No car or ball.");
            return readRingTier(made.world, {
                car,
                ball,
                position: pose.position,
                attitude: state.rotation,
                tuning,
                radius: tuning.ballRadius,
            });
        }
        expect(await readUnder(1.5)).toBeUndefined();
        expect(await readUnder(0.1)).toBeUndefined();
    });

    it("reads a fast car's set at the press as it enters the dome", async ({
        createTestWorld,
    }) => {
        const box = readCarBox();
        /** A car 8 m up flying forward at 20 m/s. Place the ball relative
         *  to the nose and roof where the press will read it. */
        async function pressFlying(ahead: number, above: number) {
            const { made, car } = openPractice(createTestWorld);
            const spawn = readCarAt(car);
            nextAct = (step) => {
                resetCar(step, car, { x: spawn.x, y: 8, z: spawn.z, yaw: 0 });
                setTrait(step, car, CarTrait, {
                    velocity: new Vector3(0, 0, -20),
                });
            };
            made.step(1);
            const at = readCarAt(car);
            const nose = -box.centre.z + box.halves[2];
            //  The press reads the car one tick ahead of this pose.
            const lead = 20 / readTickRate(made.world);
            await settle(
                made,
                throwBall(
                    made,
                    {
                        x: at.x,
                        y: at.y + box.centre.y + box.halves[1] + above,
                        z: at.z - lead - nose - ahead,
                    },
                    { x: 0, y: 0.5, z: 0 },
                ),
                1,
            );
            const answer = await press(made, car, 1);
            made.step(60);
            return { answer, heard: [...heard] };
        }
        //  Refused, though the car leaves the ball's column in under 0.1 s
        //  and the set would have risen clear behind it.
        const under = await pressFlying(-box.halves[2], -2);
        expect(under.answer).toMatchObject({
            status: CommandStatus.Refused,
            reason: SetRefusal.OutOfReach,
        });
        expect(under.heard).toEqual([]);
        //  Out of reach at the start, in the outer dome one tick later.
        const ahead = await pressFlying(1.4, 1.4);
        expect(ahead.answer).toMatchObject({ status: CommandStatus.Accepted });
        expect(ahead.heard[0]).toEqual({
            grade: HitGrade.Set,
            setTier: SetTier.Loose,
        });
    });

    it("charges the whiff for a press with no ball in reach, and for one on a fast ball", async ({
        createTestWorld,
    }) => {
        const { made, car } = openPractice(createTestWorld);
        const at = readCarAt(car);
        await settle(
            made,
            throwBall(
                made,
                { x: at.x - 8, y: 6, z: at.z },
                { x: 0, y: 2, z: 0 },
            ),
            1,
        );
        expect(await press(made, car, 2)).toMatchObject({
            status: CommandStatus.Refused,
            reason: SetRefusal.OutOfReach,
        });
        expect(readSetReady(made.world, car)).toBeGreaterThan(
            tuning.setWhiffSeconds - 0.1,
        );
        //  Past the whiff, a fast ball by the car.
        made.step(Math.ceil(tuning.setWhiffSeconds * 60));
        const near = readCarAt(car);
        await settle(
            made,
            throwBall(
                made,
                { x: near.x, y: near.y + 2, z: near.z },
                {
                    x: 0,
                    y: 25,
                    z: 0,
                },
            ),
            1,
        );
        expect(await press(made, car, 1)).toMatchObject({
            status: CommandStatus.Refused,
            reason: SetRefusal.BallTooFast,
        });
        expect(readSetReady(made.world, car)).toBeGreaterThan(
            tuning.setWhiffSeconds - 0.1,
        );
        expect(pressed).toEqual([
            { car, isSet: false },
            { car, isSet: false },
        ]);
    });

    it("tells one whiff of two a car sends on one tick, with no whiff cooldown", async ({
        createTestWorld,
    }) => {
        const { made, car } = openPractice(createTestWorld);
        expect(
            await settle(
                made,
                sendCommand(made.world, tuningPlugin.commands.setTuning, {
                    key: "setWhiffSeconds",
                    value: 0,
                }),
            ),
        ).toMatchObject({ status: CommandStatus.Accepted });
        const at = readCarAt(car);
        await settle(
            made,
            throwBall(
                made,
                { x: at.x - 8, y: 6, z: at.z },
                { x: 0, y: 2, z: 0 },
            ),
            1,
        );
        const ball = findBall(made.world);
        if (!ball) throw new Error("No ball.");
        const send = () =>
            sendCommand(
                made.world,
                balls.commands.set,
                { ball },
                { entity: car },
            );
        const [first, second] = [send(), send()];
        made.step(2);
        expect(await first).toMatchObject({
            status: CommandStatus.Refused,
            reason: SetRefusal.OutOfReach,
        });
        expect(await second).toMatchObject({
            status: CommandStatus.Refused,
            reason: SetRefusal.SetCooling,
        });
        expect(pressed).toEqual([{ car, isSet: false }]);
    });

    it("tells one press of two a car sends on one tick", async ({
        createTestWorld,
    }) => {
        const { made, car } = openPractice(createTestWorld);
        const at = readCarAt(car);
        await settle(
            made,
            throwBall(
                made,
                { x: at.x, y: at.y + 2.2, z: at.z },
                { x: 1, y: 3, z: 0 },
            ),
            1,
        );
        const ball = findBall(made.world);
        if (!ball) throw new Error("No ball.");
        const send = () =>
            sendCommand(
                made.world,
                balls.commands.set,
                { ball },
                { entity: car },
            );
        const [first, second] = [send(), send()];
        made.step(2);
        expect(await first).toMatchObject({ status: CommandStatus.Accepted });
        expect(await second).toMatchObject({
            status: CommandStatus.Refused,
            reason: SetRefusal.SetCooling,
        });
        expect(pressed).toEqual([{ car, isSet: true }]);
    });

    it("lets the server set its own held serve: the ball rises, the serve stays the server's on the same clock, and the room's lob still serves on time", async ({
        createTestWorld,
    }) => {
        const { made, car } = openPractice(createTestWorld);
        nextAct = (step) => {
            expect(startMatch(step)).toBe(true);
        };
        made.step(
            Math.ceil(
                readCountdownSeconds({ orange: 0, blue: 0 }, tuning) * 60,
            ) + 3,
        );
        const ball = findBall(made.world);
        const match = findMatchEntity(made.world);
        if (!ball || !match) throw new Error("No ball or match.");
        const serving = readTrait(ball, RallyTrait);
        expect(serving?.phase).toBe(RallyPhase.Serving);
        expect(serving?.server).toBe(car);
        const side = car.get(SideTrait)?.side;
        if (!side) throw new Error("The server has no side.");

        //  From the server's spot behind the ball, a press is a whiff, as
        //  anywhere the ball is out of reach.
        const unpressed = readTrait(car, CarTrait)?.setReadyAtSeconds ?? 0;
        expect(await press(made, car)).toMatchObject({
            status: CommandStatus.Refused,
            reason: SetRefusal.OutOfReach,
        });
        expect(pressed).toEqual([{ car, isSet: false }]);
        expect(readTrait(car, CarTrait)?.setReadyAtSeconds).toBeGreaterThan(
            unpressed,
        );

        //  Beside the held ball once the whiff's cooldown has run: a set.
        const hold = readFlight(made.world, ball, {
            atSeconds: readGameSeconds(made.world),
        })?.position.clone();
        if (!hold) throw new Error("No held ball.");
        nextAct = (step) =>
            resetCar(step, car, {
                x: hold.x,
                z: hold.z + besideHeldBall,
                yaw: facingBlueYaw,
            });
        made.step(Math.ceil(tuning.setWhiffSeconds * 60) + 2);
        const launches = readTrait(ball, FlightTrait)?.launches ?? 0;
        const referee = { ...readTrait(match, RefereeTrait) };
        const pressedAt = readGameSeconds(made.world);
        expect(await press(made, car, 3)).toMatchObject({
            status: CommandStatus.Accepted,
        });
        expect(pressed.at(-1)).toEqual({ car, isSet: true });
        expect(heard.at(-1)?.grade).toBe(HitGrade.Set);
        const tossed = readFlight(made.world, ball, {
            atSeconds: readGameSeconds(made.world),
        });
        expect(tossed?.isHeld).toBe(false);
        expect(tossed?.velocity.y).toBeGreaterThan(0);
        expect(readTrait(ball, FlightTrait)?.launches).toBe(launches + 1);
        //  The serve is still the server's, on the clock it started.
        const after = readTrait(ball, RallyTrait);
        expect(after?.phase).toBe(RallyPhase.Serving);
        expect(after?.server).toBe(car);
        expect(after?.phaseAtSeconds).toBe(serving?.phaseAtSeconds);
        //  The set is no touch the referee counts, so the server's own
        //  hit is still the serve and its side's first touch.
        expect(readTrait(match, RefereeTrait)).toEqual(referee);
        //  It charges the set's cooldown and spends the side's set.
        expect(
            readTrait(car, CarTrait)?.setReadyAtSeconds,
        ).toBeGreaterThanOrEqual(pressedAt + tuning.setCooldownSeconds - 1e-6);
        expect(isSideSetSpent(ball, side)).toBe(true);

        //  The server drives off and lets the ball fall: the room's lob
        //  serves when the serve's clock runs out, as the server's touch,
        //  and the side's set stays spent until the serve crosses.
        nextAct = (step) =>
            resetCar(step, car, { x: hold.x - 8, z: 12, yaw: 0 });
        const servedBy =
            (serving?.phaseAtSeconds ?? 0) + tuning.serveClockSeconds;
        for (let tick = 0; tick < 12 * 60; tick++) {
            if (readTrait(ball, RallyTrait)?.phase !== RallyPhase.Serving)
                break;
            made.step(1);
        }
        expect(readTrait(ball, RallyTrait)?.phase).toBe(RallyPhase.Rally);
        expect(readGameSeconds(made.world)).toBeCloseTo(servedBy, 1);
        expect(readTrait(match, RefereeTrait)).toMatchObject({
            touches: 1,
            toucher: car,
            isServe: true,
        });
        expect(isSideSetSpent(ball, side)).toBe(true);
    });

    it("charges the whiff for a ball over the net's top that the reach takes", async ({
        createTestWorld,
    }) => {
        const { made, car } = openPractice(createTestWorld);
        await buildLowNet(made);
        expect(
            await settle(
                made,
                sendCommand(made.world, tuningPlugin.commands.setTuning, {
                    key: "setReach",
                    value: 3.5,
                }),
            ),
        ).toMatchObject({ status: CommandStatus.Accepted });
        //  The car against the net, facing it, and a slow ball just over
        //  the net's top above the car's nose.
        const at = readCarAt(car);
        const facingBlue = new Quaternion().setFromAxisAngle(
            new Vector3(0, 1, 0),
            -Math.PI / 2,
        );
        //  The car's box follows its record's centre, so both move.
        nextAct = (step) => {
            const position = new Vector3(-1.2, at.y, 0);
            teleport(step, car, { position, rotation: facingBlue });
            setTrait(step, car, CarTrait, {
                rotation: facingBlue,
                centre: position,
            });
        };
        made.step(1);
        const over = {
            x: -0.5,
            y: lowNet + tuning.ballRadius + 0.05,
            z: 0,
        };
        await settle(made, throwBall(made, over, { x: 0, y: 0.5, z: 0 }), 1);
        const ball = findBall(made.world);
        const flown =
            ball &&
            readFlight(made.world, ball, {
                atSeconds: readGameSeconds(made.world),
            });
        const state = car.get(CarTrait);
        if (!flown || !state) throw new Error("No ball or car.");
        const base = placeSetBase(
            readCarAt(car),
            state.rotation,
            new Vector3(),
        );
        expect(
            readSetTier(
                Math.hypot(
                    flown.position.x - base.x,
                    flown.position.z - base.z,
                ),
                flown.position.y - base.y,
                { ...tuning, setReach: 3.5 },
            ),
        ).not.toBeNull();
        expect(await press(made, car, 1)).toMatchObject({
            status: CommandStatus.Refused,
            reason: SetRefusal.OutOfReach,
        });
        expect(heard).toEqual([]);
        expect(readSetReady(made.world, car)).toBeGreaterThan(
            tuning.setWhiffSeconds - 0.1,
        );
    });

    it.for([
        {
            name: "a thick net built and a thin one staged refuses",
            built: 1,
            staged: 0.1,
            sets: false,
        },
        {
            name: "a thin net built and a thick one staged sets",
            built: tuning.netThickness,
            staged: 1,
            sets: true,
        },
    ])(
        "reads the built net for a ball over its top: $name",
        async ({ built, staged, sets }, { createTestWorld }) => {
            const { made, car } = openPractice(createTestWorld);
            const stage = async (value: number) =>
                expect(
                    await settle(
                        made,
                        sendCommand(
                            made.world,
                            tuningPlugin.commands.setTuning,
                            { key: "netThickness", value },
                        ),
                    ),
                ).toMatchObject({ status: CommandStatus.Accepted });
            await buildLowNet(made);
            //  Both nets place the test ball above the default dome.
            expect(
                await settle(
                    made,
                    sendCommand(made.world, tuningPlugin.commands.setTuning, {
                        key: "setReach",
                        value: 2,
                    }),
                    1,
                ),
            ).toMatchObject({ status: CommandStatus.Accepted });
            await stage(built);
            expect(
                await settle(
                    made,
                    sendCommand(made.world, arenas.commands.rebuildArena, {}),
                    30,
                ),
            ).toMatchObject({ status: CommandStatus.Accepted });
            await stage(staged);
            //  The radius and 0.3 m from the plane: clear of a 0.2 m net by
            //  the set's 5 cm and 0.15 m more, not of a 1 m one. The car
            //  0.4 m behind it, facing the net.
            const fromPlane = tuning.ballRadius + 0.3;
            const at = readCarAt(car);
            const facingBlue = new Quaternion().setFromAxisAngle(
                new Vector3(0, 1, 0),
                -Math.PI / 2,
            );
            //  The car's box follows its record's centre, so both move.
            nextAct = (step) => {
                const position = new Vector3(-fromPlane - 0.4, at.y, 0);
                teleport(step, car, { position, rotation: facingBlue });
                setTrait(step, car, CarTrait, {
                    rotation: facingBlue,
                    centre: position,
                });
            };
            made.step(1);
            const over = {
                x: -fromPlane,
                y: lowNet + tuning.ballRadius + 0.05,
                z: 0,
            };
            await settle(
                made,
                throwBall(made, over, { x: 0, y: 0.5, z: 0 }),
                1,
            );
            expect(await press(made, car, 1)).toMatchObject(
                sets
                    ? { status: CommandStatus.Accepted }
                    : {
                          status: CommandStatus.Refused,
                          reason: SetRefusal.OutOfReach,
                      },
            );
            expect(heard.map(({ grade }) => grade)).toEqual(
                sets ? [HitGrade.Set] : [],
            );
        },
    );

    it("feeds no ball while a match plays it: at the held serve and in a live rally", async ({
        createTestWorld,
    }) => {
        const { made } = openPractice(createTestWorld);
        nextAct = (step) => {
            expect(startMatch(step)).toBe(true);
        };
        made.step(1);
        const ball = findBall(made.world);
        if (!ball) throw new Error("No ball.");
        const feed = async () => {
            const before = readTrait(ball, FlightTrait)?.launches;
            const answer = await settle(
                made,
                sendCommand(made.world, balls.commands.feedSlowBall, {}),
                1,
            );
            expect(readTrait(ball, FlightTrait)?.launches).toBe(before);
            return answer;
        };
        const refused = {
            status: CommandStatus.Refused,
            reason: FeedBallRefusal.InMatch,
        };
        //  The countdown, then the serve held for its server.
        made.step(
            Math.ceil(
                readCountdownSeconds({ orange: 0, blue: 0 }, tuning) * 60,
            ) + 2,
        );
        expect(readTrait(ball, RallyTrait)?.phase).toBe(RallyPhase.Serving);
        expect(await feed()).toMatchObject(refused);
        nextAct = (step) => {
            setTrait(step, ball, RallyTrait, { phase: RallyPhase.Rally });
        };
        made.step(1);
        expect(await feed()).toMatchObject(refused);
    });

    it("feeds a slow ball that passes inside the clean reach of the car", async ({
        createTestWorld,
    }) => {
        const { made, car } = openPractice(createTestWorld);
        expect(
            await settle(
                made,
                sendCommand(made.world, balls.commands.feedSlowBall, {}),
                1,
            ),
        ).toMatchObject({ status: CommandStatus.Accepted });
        const ball = findBall(made.world);
        const state = car.get(CarTrait);
        if (!ball || !state) throw new Error("No ball or car.");
        let isClean = false;
        let fastest = 0;
        for (let tick = 0; tick < 90; tick++) {
            made.step(1);
            const flown = readFlight(made.world, ball, {
                atSeconds: readGameSeconds(made.world),
            });
            if (!flown || flown.landedAtSeconds !== null) break;
            fastest = Math.max(fastest, flown.velocity.length());
            const result = readSetPress(made.world, car, ball, {
                toSeconds: readGameSeconds(made.world),
                tuning,
            });
            if ("tier" in result && result.tier === SetTier.Clean)
                isClean = true;
        }
        expect(isClean).toBe(true);
        expect(fastest).toBeLessThan(tuning.setFastestBall);
    });

    it.for(sweptCourts)(
        "launches every set on $name that the engine's own flight carries to the floor touching nothing, on the setter's side",
        async ({ settings, fixed }, { createTestWorld }) => {
            const { made } = openPractice(createTestWorld);
            for (const [key, value] of settings)
                expect(
                    await settle(
                        made,
                        sendCommand(
                            made.world,
                            tuningPlugin.commands.setTuning,
                            { key, value },
                        ),
                    ),
                ).toMatchObject({ status: CommandStatus.Accepted });
            expect(
                await settle(
                    made,
                    sendCommand(made.world, arenas.commands.rebuildArena, {}),
                    30,
                ),
            ).toMatchObject({ status: CommandStatus.Accepted });
            const ball = findBall(made.world);
            if (!ball) throw new Error("No ball.");
            const courtTuning: Tuning = {
                ...tuning,
                ...Object.fromEntries(settings),
            };
            const tickSeconds = 1 / readTickRate(made.world);
            const court = readSetCourt(made.world, ball, tickSeconds);
            const seed = Number(
                process.env.SET_SWEEP_SEED ?? settings.length + 1,
            );
            const random = createRandom(seed);
            const presses = [
                ...fixed,
                ...Array.from({ length: sweptPresses }, () =>
                    drawPress(random, courtTuning),
                ),
            ];
            const failures: string[] = [];
            for (const [index, press] of presses.entries()) {
                const set = solveSet(press, court, courtTuning);
                nextAct = (step) =>
                    launchBall(step, {
                        position: press.position,
                        velocity: set.velocity,
                    });
                made.step(1);
                const fault = readContactFault(
                    made.world,
                    ball,
                    court,
                    press.sideSign,
                );
                if (fault)
                    failures.push(
                        `press ${index} ${JSON.stringify(press)}: ${fault}`,
                    );
            }
            expect(failures, `seed ${seed}`).toEqual([]);
        },
    );
});
