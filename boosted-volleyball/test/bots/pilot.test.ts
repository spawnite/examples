import { measureLength, type Entity } from "@spawnite/engine/core";
import { Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { isInsideCourt, readArenaNumbers } from "../../src/arena/dimensions";
import { buildArenaSurface } from "../../src/arena/surface";
import { RallyPhase } from "../../src/ball/ball";
import { createCarState, facingBlueYaw, JumpPhase } from "../../src/car/car";
import { sprungSpawnHeight } from "../../src/car/rideHeight";
import { restingControls } from "../../src/car/inputs";
import { stepSprungCar } from "../../src/car/sprung";
import type { CourtRead } from "../../src/bots/court";
import type { BotDecision } from "../../src/bots/decide";
import type { BallPath } from "../../src/bots/path";
import { rollToward } from "../../src/bots/driving";
import {
    createMind,
    dropStale,
    readAirDodge,
    readClearSpot,
} from "../../src/bots/pilot";
import { Aim, type TouchPlan } from "../../src/bots/plan";
import { startPlanTick } from "../../src/bots/share";
import { Side } from "../../src/rules/sides";
import { tuningDefaults, type Tuning } from "../../src/tuning/defaults";

//  A bot that may not touch the ball gets out from under it: away from a
//  ball beside it, toward the middle of its half from a ball straight
//  above it, and off a wall it is pinned against.

const arena = readArenaNumbers(tuningDefaults);
const court = { surface: buildArenaSurface(arena), side: Side.Blue };
/** A car standing level on its wheels. */
const still = { velocity: new Vector3(), isGrounded: true };

/** A ball dropping straight down at `x`, `z` from 6 m to the floor. */
function readDropPath(x: number, z: number): BallPath {
    const tickSeconds = 1 / 60;
    const count = 120;
    const positions = new Float64Array(count * 3);
    let landIndex = -1;
    let y = 6;
    let vy = 0;
    for (let index = 0; index < count; index++) {
        positions.set([x, y, z], index * 3);
        if (y <= tuningDefaults.ballRadius) {
            landIndex = index;
            break;
        }
        vy -= tuningDefaults.ballGravity * tickSeconds;
        y = Math.max(tuningDefaults.ballRadius, y + vy * tickSeconds);
    }
    return {
        startSeconds: 0,
        tickSeconds,
        count: landIndex + 1,
        positions,
        velocities: new Float64Array(count * 3),
        landIndex,
        isHeld: false,
        launchAtSeconds: 0,
        launches: 0,
        gravityY: -tuningDefaults.ballGravity,
        drag: 0,
        version: 1,
        isWhole: true,
    };
}

/** A ball passing a metre over the floor along x, from 10 m to 22 m in
 *  1.5 s. */
function readLowPass(): BallPath {
    const count = 91;
    const positions = new Float64Array(count * 3);
    for (let index = 0; index < count; index++)
        positions.set([10 + (12 * index) / (count - 1), 1, 0], index * 3);
    return {
        ...readDropPath(0, 0),
        count,
        positions,
        velocities: new Float64Array(count * 3),
        landIndex: -1,
    };
}

function readCourtOver(path: BallPath): CourtRead {
    return {
        nowSeconds: 0,
        ball: null,
        path,
        nowIndex: 0,
        phase: RallyPhase.Free,
        server: null,
        drop: new Vector3(),
        dropIndex: path.landIndex,
        dropSign: 1,
        touches: 3,
        touchSign: 1,
        lastToucher: null as Entity | null,
        heldSinceSeconds: null,
        crossings: 0,
        reserved: null,
        serveSpots: { partnerX: 8, partnerZ: 10, receiverX: 22, receiverZ: 8 },
        halfLength: 38,
        cars: [],
    };
}

describe("a bot keeping clear of the ball", () => {
    const home = { x: 16, z: 0 };

    it.each([
        ["straight above it", 12, 0, 12, 0],
        ["beside it", 12, 0, 13, 0.5],
        ["above it in a corner", 29, 12, 29, 12],
        ["above it against the side wall", 10, 16.5, 10, 16.5],
    ])("leaves a ball %s", (_name, carX, carZ, ballX, ballZ) => {
        const position = new Vector3(carX, sprungSpawnHeight, carZ);
        const spot = readClearSpot(
            readCourtOver(readDropPath(ballX, ballZ)),
            position,
            still,
            1,
            arena,
            home,
            tuningDefaults,
        );
        expect(measureLength(spot.x - ballX, spot.z - ballZ)).toBeGreaterThan(
            2.6,
        );
        expect(spot.x).toBeGreaterThan(0);
        expect(isInsideCourt(arena, spot.x, spot.z, 1)).toBe(true);
    });

    it("leaves the drive to its spot when the ball comes down across it", () => {
        const spot = readClearSpot(
            readCourtOver(readDropPath(12, 0)),
            new Vector3(8, sprungSpawnHeight, 0),
            still,
            1,
            arena,
            { x: 18, z: 0 },
            tuningDefaults,
        );
        expect(measureLength(spot.x - 12, spot.z)).toBeGreaterThan(2.6);
        expect(spot.x).toBeLessThan(12);
    });

    it("escapes inside a cut corner", () => {
        const spot = readClearSpot(
            readCourtOver(readDropPath(27, 11)),
            new Vector3(28.6, sprungSpawnHeight, 12.1),
            still,
            1,
            arena,
            home,
            tuningDefaults,
        );
        expect(isInsideCourt(arena, spot.x, spot.z, 1.5)).toBe(true);
        expect(measureLength(spot.x - 27, spot.z - 11)).toBeGreaterThan(2.6);
    });

    it("leaves a ball it is driving into, though its spot is behind it", () => {
        const spot = readClearSpot(
            readCourtOver(readDropPath(12, 0)),
            new Vector3(6, sprungSpawnHeight, 0),
            { velocity: new Vector3(20, 0, 0), isGrounded: true },
            1,
            arena,
            { x: 4, z: 0 },
            tuningDefaults,
        );
        expect(measureLength(spot.x - 12, spot.z)).toBeGreaterThan(2.6);
        expect(spot).not.toEqual({ x: 4, z: 0 });
    });

    it("leaves a ball it will come down beside from the air", () => {
        const spot = readClearSpot(
            readCourtOver(readDropPath(12.5, 0)),
            new Vector3(8, 2.5, 0),
            { velocity: new Vector3(8, 3, 0), isGrounded: false },
            1,
            arena,
            { x: 4, z: 0 },
            tuningDefaults,
        );
        expect(measureLength(spot.x - 12.5, spot.z)).toBeGreaterThan(2.6);
        expect(spot).not.toEqual({ x: 4, z: 0 });
    });

    it("escapes clear of the whole low flight, not only its nearest point", () => {
        const spot = readClearSpot(
            readCourtOver(readLowPass()),
            new Vector3(13, sprungSpawnHeight, 0),
            still,
            1,
            arena,
            { x: 13, z: 0 },
            tuningDefaults,
        );
        expect(Math.abs(spot.z)).toBeGreaterThan(2.6);
    });

    it("keeps its spot when the ball comes down elsewhere", () => {
        const spot = readClearSpot(
            readCourtOver(readDropPath(4, -10)),
            new Vector3(20, sprungSpawnHeight, 8),
            still,
            1,
            arena,
            home,
            tuningDefaults,
        );
        expect(spot).toBe(home);
    });
});

describe("a bot in the air rolling off its arc", () => {
    /** A car 2.5 m up at x 8, nose on +x and flying on at 8 m/s, its roll
     *  unspent, toward a low ball at x 15. */
    function readFlyingCar(isJumpDown = false) {
        const at = new Vector3(8, 2.5, 0);
        const car = createCarState(facingBlueYaw, { at, isSprung: true });
        car.velocity.set(8, 0, 0);
        car.isGrounded = false;
        car.jumpPhase = JumpPhase.Airborne;
        car.hasRoll = true;
        car.hasSecondJump = true;
        car.isJumpDown = isJumpDown;
        return { at, car };
    }

    /** A ball 1 m up at x 15, barely moving, for 1.5 s. */
    function readLowBall(): BallPath {
        const count = 91;
        const positions = new Float64Array(count * 3);
        for (let index = 0; index < count; index++)
            positions.set([15, 1, 0], index * 3);
        return { ...readLowPass(), positions };
    }

    function readDodge(tuning = tuningDefaults, isJumpDown = false) {
        const { at, car } = readFlyingCar(isJumpDown);
        startPlanTick();
        const dodge = readAirDodge(
            readCourtOver(readLowBall()),
            at,
            car,
            tuning,
            1,
            arena,
            court,
        );
        return { car, dodge };
    }

    it("rolls a way whose real kick moves it", () => {
        const tuning = tuningDefaults;
        const { car, dodge } = readDodge(tuning);
        expect(dodge).not.toBeNull();
        const before = car.velocity.clone();
        const controls = { ...restingControls };
        rollToward(car, dodge ?? { x: 0, z: 0 }, tuning, controls);
        stepSprungCar(car, controls, court, tuning, 0, 1 / 60);
        const kick = measureLength(
            car.velocity.x - before.x,
            car.velocity.z - before.z,
        );
        expect(kick).toBeGreaterThan(1);
    });

    it("keeps its arc where no roll kicks it", () => {
        const tuning = { ...tuningDefaults, rollKick: 0 };
        expect(readDodge(tuning).dodge).toBeNull();
    });

    it("lets go of a held jump before it rolls", () => {
        expect(readDodge().dodge).not.toBeNull();
        expect(readDodge(tuningDefaults, true).dodge).toBeNull();
    });
});

describe("what a bot looked up", () => {
    const stand = { slack: 1, x: 8, z: 0, index: 170, atSeconds: 3 };
    /** A touch placed to start on sample 180. */
    const placed = {
        isPlaced: true,
        startIndex: 180,
        move: { leadTicks: 0 },
    } as unknown as TouchPlan;
    const path = readDropPath(12, 0);
    const dig = {
        kind: "touch",
        aim: Aim.Pass,
        mate: { x: 20, z: 0 },
    } as BotDecision;
    const alone = { kind: "touch", aim: Aim.Over, mate: null } as BotDecision;

    /** A bot that made its dig's plan and its set's stand, then one more
     *  tick at sample `nowIndex`. */
    function readKept(part: {
        nowIndex?: number;
        path?: BallPath;
        tuning?: Tuning;
        decision?: BotDecision;
        hasPressedSet?: boolean;
        hasFoundStand?: boolean;
    }) {
        const mind = createMind();
        dropStale(mind, dig, { path, nowIndex: 100 }, tuningDefaults);
        Object.assign(mind, {
            plan: placed,
            setStand: part.hasFoundStand === false ? null : stand,
            setReadAtSeconds: Infinity,
            hasPressedSet: part.hasPressedSet ?? false,
        });
        dropStale(
            mind,
            part.decision ?? dig,
            { path: part.path ?? path, nowIndex: part.nowIndex ?? 101 },
            part.tuning ?? tuningDefaults,
        );
        return {
            plan: mind.plan !== null,
            stand: mind.setStand !== null,
            //  Read, and not to be read again on this launch.
            isSetRead: mind.setReadAtSeconds === Infinity,
        };
    }

    it.each([
        {
            name: "holds while nothing changes",
            part: {},
            plan: true,
            stand: true,
            isSetRead: true,
        },
        {
            name: "goes with a number it was weighed under",
            part: { tuning: { ...tuningDefaults, setFastestBall: 12 } },
            plan: false,
            stand: false,
            isSetRead: false,
        },
        {
            name: "looks for a set again where it found none",
            part: {
                tuning: { ...tuningDefaults, setFastestBall: 12 },
                hasFoundStand: false,
            },
            plan: false,
            stand: false,
            isSetRead: false,
        },
        {
            name: "goes with a flight read again",
            part: { path: { ...path, startSeconds: 1 } },
            plan: false,
            stand: false,
            isSetRead: false,
        },
        {
            name: "keeps a set already pressed",
            part: {
                tuning: { ...tuningDefaults, setFastestBall: 12 },
                hasPressedSet: true,
            },
            plan: false,
            stand: true,
            isSetRead: true,
        },
        {
            name: "goes on the tick its first input would be sent, the person away",
            part: { decision: alone, nowIndex: 179 },
            plan: false,
            stand: true,
            isSetRead: true,
        },
        {
            name: "is played out once its first input was sent",
            part: { decision: alone, nowIndex: 180 },
            plan: true,
            stand: true,
            isSetRead: true,
        },
    ])("$name", ({ part, ...kept }) => {
        const { name: _name, ...expected } = kept;
        expect(readKept(part)).toEqual(expected);
    });
});
