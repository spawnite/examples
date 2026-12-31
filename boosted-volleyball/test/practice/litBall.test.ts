// @vitest-environment node
import { readActivityStamp } from "../../src/practice/activity";
import {
    CommandStatus,
    defineSystem,
    definePlugin,
    FlightTrait,
    Phase,
    readControlled,
    readEvents,
    readTrait,
    sendCommand,
    TransformTrait,
    type AuthoritativeStep,
    type Entity,
} from "@spawnite/engine/core";
import {
    addPlayer,
    it,
    runAuthoritativeSystemForTest,
    setCreatorClaim,
} from "@spawnite/engine/testing";
import { Quaternion, Vector3 } from "three";
import { describe, expect, vi } from "vitest";
import { findBall } from "../../src/ball/ball";
import { BallHitEvent } from "../../src/ball/hits";
import { HitTier, readHitTier } from "../../src/ball/hitTier";
import { readArenaNumbers } from "../../src/arena/dimensions";
import { carForward, CarTrait, resetCar } from "../../src/car/car";
import { readDrillPanelActions } from "../../src/devtools/playtestActions";
import { game } from "../../src/game";
import { DrillRefusal, drills } from "../../src/practice/drills";
import {
    LitBallMiss,
    LitBallStrength,
    planLitBall,
    readLitBallSpeed,
} from "../../src/practice/litBall";
import { room } from "../../src/room";
import { tuningDefaults } from "../../src/tuning/defaults";
import { drillCourt, standDrillCourt } from "./practiceRoom";
import { readHitLook, type FlashedHit } from "../../src/views/ball/hitWatch";

//  A lit ball on demand in practice: the room launches the ball past the
//  sender's car along its heading and tells every page it was that car's
//  hit, at a strength the look reads as medium or heavy, so the hit's
//  burst, rim and tail play as they would for a real one.

//  A world steps a few ticks a case, slow on a loaded machine.
vi.setConfig({ testTimeout: 30_000 });

/** Every hit the room told the pages of, with its ball. */
const heard: { record: Readonly<FlashedHit>; ball: Entity | null }[] = [];
const hitLog = definePlugin(() => ({
    name: "hit-log",
    systems: [
        defineSystem({
            name: "logHits",
            phase: Phase.Rules,
            run: (step) => {
                for (const { record, entity } of readEvents(step, BallHitEvent))
                    heard.push({ record, ball: entity ?? null });
            },
        }),
    ],
}));

describe("a lit ball", () => {
    for (const [strength, tier] of [
        [LitBallStrength.Medium, HitTier.Medium],
        [LitBallStrength.Heavy, HitTier.Heavy],
    ] as const)
        it(`launches past the car as its own ${tier} hit`, async ({
            createTestWorld,
        }) => {
            heard.length = 0;
            const made = createTestWorld({
                plugins: [...game.plugins, hitLog()],
                room,
            });
            const player = addPlayer(made.world, { name: "Ada" });
            setCreatorClaim(made.world, player, true);
            made.step(3);
            const [car] = readControlled(made.world, player, CarTrait);
            const ball = findBall(made.world);
            if (!car || !ball) throw new Error("No car or no ball stood.");
            const launches = readTrait(ball, FlightTrait)?.launches ?? 0;
            const sent = sendCommand(
                made.world,
                drills.commands.launchLitBall,
                {
                    ...readActivityStamp(made.world),
                    strength,
                },
            );
            made.step(2);
            expect(await sent).toMatchObject({
                status: CommandStatus.Accepted,
            });
            const [hit] = heard;
            expect(heard).toHaveLength(1);
            expect(hit?.ball).toBe(ball);
            expect(hit?.record.car).toBe(car);
            //  The launch it made is the one the ball flies.
            expect(hit?.record.launch).toBe(
                readTrait(ball, FlightTrait)?.launches,
            );
            expect(hit?.record.fromLaunch).toBeGreaterThanOrEqual(launches);
            expect(hit?.record.launch).toBeGreaterThan(
                hit?.record.fromLaunch ?? Infinity,
            );
            if (!hit) throw new Error("No hit was heard.");
            const look = readHitLook(hit.record, tuningDefaults);
            expect(look.tier).toBe(tier);
            if (strength === LitBallStrength.Heavy) expect(look.heat).toBe(1);
            //  Flying away along the car's heading, faster than the trail
            //  shows from.
            const flight = readTrait(ball, FlightTrait);
            const rotation = car.get(TransformTrait)?.rotation;
            const heading = carForward.clone();
            if (rotation) heading.applyQuaternion(rotation);
            const velocity = new Vector3().copy(
                flight?.velocity ?? new Vector3(),
            );
            expect(velocity.dot(heading)).toBeGreaterThan(
                tuningDefaults.ballTrailSpeed,
            );
        });

    it("is a Drills panel button in the Practice group, medium and heavy", ({
        createTestWorld,
    }) => {
        const { world } = createTestWorld({ plugins: game.plugins, room });
        const names = readDrillPanelActions(world).map(({ name }) => name);
        expect(names).toContain("Lit ball, medium");
        expect(names).toContain("Lit ball, heavy");
    });
});

describe("a lit ball's speed", () => {
    const tiers = (tuning: typeof tuningDefaults) =>
        [LitBallStrength.Medium, LitBallStrength.Heavy].map((strength) => {
            const speed = readLitBallSpeed(strength, tuning);
            return typeof speed === "number"
                ? readHitTier(speed, tuning)
                : speed;
        });

    it("is medium and heavy at the defaults, each fast enough to light", () => {
        expect(tiers(tuningDefaults)).toEqual([HitTier.Medium, HitTier.Heavy]);
        for (const strength of Object.values(LitBallStrength))
            expect(readLitBallSpeed(strength, tuningDefaults)).toBeGreaterThan(
                tuningDefaults.ballTrailSpeed,
            );
    });

    it("stays heavy where the flame is whole under the heavy cut", () => {
        expect(
            tiers({
                ...tuningDefaults,
                hitMediumStrength: 7.5,
                hitHeavyStrength: 15,
                hitFlameStrength: 12,
            }),
        ).toEqual([HitTier.Medium, HitTier.Heavy]);
    });

    it("rises to light the flight where the trail shows from higher up", () => {
        const tuning = { ...tuningDefaults, ballTrailSpeed: 25 };
        const heavy = readLitBallSpeed(LitBallStrength.Heavy, tuning);
        expect(heavy).toBeGreaterThan(25);
        expect(tiers(tuning)[1]).toBe(HitTier.Heavy);
    });

    it("stays medium and lights where the trail shows from just under the heavy cut", () => {
        const tuning = { ...tuningDefaults, ballTrailSpeed: 10.5 };
        const medium = readLitBallSpeed(LitBallStrength.Medium, tuning);
        if (typeof medium !== "number") throw new Error(medium);
        expect(medium).toBeGreaterThan(10.5);
        expect(readHitTier(medium, tuning)).toBe(HitTier.Medium);
    });

    it("stays medium over a narrow medium tier above the trail's speed", () => {
        const tuning = {
            ...tuningDefaults,
            hitMediumStrength: 10.9,
            hitHeavyStrength: 11,
            ballTrailSpeed: 10.1,
        };
        const medium = readLitBallSpeed(LitBallStrength.Medium, tuning);
        if (typeof medium !== "number") throw new Error(medium);
        expect(medium).toBeGreaterThan(10.1);
        expect(readHitTier(medium, tuning)).toBe(HitTier.Medium);
    });

    it("is refused where a medium hit cannot fly fast enough to light", () => {
        const tuning = {
            ...tuningDefaults,
            ballTrailSpeed: tuningDefaults.hitHeavyStrength,
        };
        expect(readLitBallSpeed(LitBallStrength.Medium, tuning)).toBe(
            LitBallMiss.TooSlowToLight,
        );
    });
});

describe("a lit ball's start", () => {
    /** The car at `x`, `z`, its nose along `yaw`. */
    const carAt = (x: number, z: number, yaw: number) => ({
        position: new Vector3(x, 0.5, z),
        rotation: new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), yaw),
    });
    const plan = (
        car: ReturnType<typeof carAt>,
        tuning: typeof tuningDefaults = tuningDefaults,
    ) =>
        planLitBall({
            pose: car,
            strength: LitBallStrength.Heavy,
            tuning,
            arena: readArenaNumbers(tuning),
            radius: tuning.ballRadius,
        });
    const towardNet = -Math.PI / 2;
    // The close starts assume a 5 m net and a 1.15 m ball. A 0.4 m ball
    // fits at x = -3.65, and the largest ball can clear a 1 m net.
    const nearNet = { ...tuningDefaults, ...drillCourt };

    it("launches from in front of a car in the open court", () => {
        const planned = plan(carAt(-15, 0, towardNet));
        if (typeof planned === "string") throw new Error(planned);
        expect(planned.position.x).toBeGreaterThan(-15);
    });

    it.each([
        { where: "facing the net, close", car: carAt(-3.65, 0, towardNet) },
        {
            where: "at the end wall, facing out",
            car: carAt(-36, 0, Math.PI / 2),
        },
        { where: "at a side wall, facing out", car: carAt(-15, 23, Math.PI) },
        {
            where: "in a cut corner, facing into it",
            car: carAt(-33.2, 21.2, (3 * Math.PI) / 4),
        },
    ])("is refused $where", ({ car }) => {
        expect(plan(car, nearNet)).toBe(LitBallMiss.NoClearStart);
    });

    it("is refused where the largest ball would meet the net", () => {
        const car = carAt(-5.15, 0, towardNet);
        expect(typeof plan(car, nearNet)).not.toBe("string");
        expect(plan(car, { ...nearNet, ballRadius: 1.5 })).toBe(
            LitBallMiss.NoClearStart,
        );
    });

    it("is refused facing the net close on a court with square edges", () => {
        const flat = { ...nearNet, curveRadius: 0 };
        expect(plan(carAt(-3.65, 0, towardNet), flat)).toBe(
            LitBallMiss.NoClearStart,
        );
        expect(typeof plan(carAt(-15, 0, towardNet), flat)).not.toBe("string");
    });

    it("refuses the command with no flight changed and no hit heard", async ({
        createTestWorld,
    }) => {
        heard.length = 0;
        const placed: {
            car: Entity | null;
            at: { x: number; z: number; yaw: number };
        } = { car: null, at: { x: -3.65, z: 0, yaw: towardNet } };
        const mover = definePlugin(() => ({
            name: "car-mover",
            systems: [
                defineSystem({
                    name: "moveCar",
                    phase: Phase.Rules,
                    run: (step: AuthoritativeStep) => {
                        if (!placed.car) return;
                        resetCar(step, placed.car, placed.at);
                        placed.car = null;
                    },
                }),
            ],
        }));
        const made = createTestWorld({
            plugins: [...game.plugins, hitLog(), mover()],
            room,
        });
        const player = addPlayer(made.world, { name: "Ada" });
        setCreatorClaim(made.world, player, true);
        made.step(3);
        runAuthoritativeSystemForTest(made, standDrillCourt);
        placed.car = readControlled(made.world, player, CarTrait)[0] ?? null;
        made.step(2);
        const ball = findBall(made.world);
        if (!ball) throw new Error("No ball stood.");
        const before = readTrait(ball, FlightTrait);
        const sent = sendCommand(made.world, drills.commands.launchLitBall, {
            ...readActivityStamp(made.world),
            strength: LitBallStrength.Heavy,
        });
        made.step(2);
        expect(await sent).toMatchObject({
            status: CommandStatus.Refused,
            reason: DrillRefusal.NoClearStart,
        });
        expect(heard).toEqual([]);
        expect(readTrait(ball, FlightTrait)?.launches).toBe(before?.launches);
    });
});
