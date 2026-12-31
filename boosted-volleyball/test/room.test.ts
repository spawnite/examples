// @vitest-environment node
import {
    castRay,
    readControlled,
    readTrait,
    setTrait,
    TransformTrait,
    type Entity,
} from "@spawnite/engine/core";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test runs a room, as the room's testing entry serves it
import { type TestRoom } from "@spawnite/room/testing";
import { Vector3 } from "three";
import { afterEach, expect, it } from "vitest";
import {
    ArenaPieceTrait,
    ArenaTrait,
    readArena,
    rebuildArena,
} from "../src/arena/arena";
import {
    ArenaPart,
    buildArena,
    isInsideCourt,
    readArenaNumbers,
} from "../src/arena/dimensions";
import {
    CarTrait,
    carFootprintRadius,
    readCarStance,
    JumpPhase,
    noRoll,
    resetCar,
    spawnCar,
} from "../src/car/car";
import { sharedCourt } from "../src/arena/courts";
import { game } from "../src/game";
import { tuningDefaults } from "../src/tuning/defaults";
import {
    AppliedArenaTrait,
    findTuningEntity,
    readAppliedTuning,
    readTuning,
    TuningTrait,
} from "../src/tuning/tuning";
import { setPracticeTuning, startPracticeRoom } from "./practice/practiceRoom";

//  The scaffold in a real room: a page that joins lands on the court in
//  free practice, its own car standing at rest on the practice spawn, and
//  reads the room's tuning record and arena.

const timeout = 60_000;
/** Where a car's centre rests on the floor at the defaults. */
const restHeight = readCarStance(tuningDefaults).rideHeight;
const link = { latencyMilliseconds: 150, jitterMilliseconds: 20 };

let room: TestRoom | undefined;
afterEach(() => room?.close());

it(
    "stands the arena and gives each joining page its own car at rest on the practice spawn",
    async () => {
        room = await startPracticeRoom({ game, seed: 1 });
        const started = room;
        const ada = await started.joinPage({ name: "Ada", link, seed: 1 });
        const bea = await started.joinPage({ name: "Bea", link, seed: 2 });
        await started.play(1);

        //  The arena's colliders, one per collider box, at the defaults.
        const expected = buildArena(readArenaNumbers(tuningDefaults));
        expect(started.world.query(ArenaPieceTrait)).toHaveLength(
            expected.colliders.length,
        );
        expect(
            started.world.queryFirst(ArenaTrait)?.get(ArenaTrait)?.version,
        ).toBe(1);

        const positions = [ada, bea].map((page) => {
            const [car, ...others] = readControlled(
                started.world,
                page.player,
                CarTrait,
            );
            expect(others).toEqual([]);
            if (!car) throw new Error(`${page.player.id()} has no car.`);
            const position = readTrait(car, TransformTrait)?.position;
            if (!position) throw new Error("A car with no pose.");
            //  At rest on the floor, and the page holds it too.
            expect(position.y).toBeCloseTo(restHeight, 3);
            expect(readTrait(car, CarTrait)?.velocity.length()).toBe(0);
            expect(page.findPageEntity(car)?.has(CarTrait)).toBe(true);
            return position.clone();
        });
        const [adaAt, beaAt] = positions;
        expect(adaAt?.x).toBe(tuningDefaults.practiceSpawnX);
        expect(adaAt?.z).toBe(tuningDefaults.practiceSpawnZ);
        //  The next free spot, never on Ada's car.
        expect(adaAt && beaAt && adaAt.distanceTo(beaAt)).toBe(4);

        //  Every page reads the arena the room stood, and the room's change
        //  to the tuning record, though each page holds a copy of the record
        //  it read before.
        const warm = [ada, bea].map((page) => readTuning(page.world));
        for (const page of [ada, bea]) readAppliedTuning(page.world);
        await started.runAuthoritativeSystem((step) => {
            const record = findTuningEntity(step.world);
            if (!record) throw new Error("The room has no tuning record.");
            setTrait(step, record, TuningTrait, { ballGravity: 4.2 });
        });
        await started.play(1);
        for (const [index, page] of [ada, bea].entries()) {
            expect(readArena(page.world)).toEqual({
                ...readArenaNumbers(tuningDefaults),
                version: 1,
            });
            expect(readTuning(page.world)).not.toBe(warm[index]);
            expect(readTuning(page.world).ballGravity).toBe(4.2);
        }
        //  The applied arena alone changes: each page reads it too.
        const warmApplied = [ada, bea].map((page) =>
            readAppliedTuning(page.world),
        );
        for (const applied of warmApplied)
            expect(applied.ballGravity).toBe(4.2);
        await started.runAuthoritativeSystem((step) => {
            const record = findTuningEntity(step.world);
            if (!record) throw new Error("The room has no tuning record.");
            setTrait(step, record, AppliedArenaTrait, { arenaLength: 70 });
        });
        await started.play(1);
        for (const [index, page] of [ada, bea].entries()) {
            expect(readAppliedTuning(page.world)).not.toBe(warmApplied[index]);
            expect(readAppliedTuning(page.world).arenaLength).toBe(70);
        }
    },
    timeout,
);

/** How far a ray from mid-half towards the orange end wall travels before
 *  it meets an arena piece, passing through the test room's own ground. */
async function measureToEndWall(started: TestRoom) {
    let distance = Number.NaN;
    await started.runAuthoritativeSystem((step) => {
        const ignore: Entity[] = [];
        for (let tries = 0; tries < 8; tries++) {
            const hit = castRay(step, {
                from: new Vector3(-10, 5, 0),
                direction: new Vector3(-1, 0, 0),
                maxDistance: 100,
                ignore,
            });
            if (!hit) return;
            if (hit.entity.has(ArenaPieceTrait)) {
                distance = hit.distance;
                return;
            }
            ignore.push(hit.entity);
        }
    });
    return distance;
}

/** The x of each end wall the room stands, sorted. */
function readEndWalls(world: TestRoom["world"]) {
    return world
        .query(ArenaPieceTrait, TransformTrait)
        .filter((piece) => piece.get(ArenaPieceTrait)?.part === ArenaPart.Wall)
        .map((piece) => piece.get(TransformTrait)?.position)
        .filter((at) => at !== undefined && Math.abs(at.z) < 1e-6)
        .map((at) => at?.x ?? 0)
        .sort((a, b) => a - b);
}

it(
    "keeps the old arena until a rebuild, then stands the new one, sets every car down at rest inside it, and tells every page",
    async () => {
        room = await startPracticeRoom({ game, seed: 1 });
        const started = room;
        // The held ball sets the spawn positions. At 1.5 m the streamed
        // positions round the 4 m separation down by half a micrometre.
        await started.runAuthoritativeSystem((step) =>
            setPracticeTuning(step, { ballRadius: 1.15 }),
        );
        const ada = await started.joinPage({ name: "Ada", link, seed: 1 });
        const bea = await started.joinPage({ name: "Bea", link, seed: 2 });
        await started.play(1);
        expect(readEndWalls(started.world)).toEqual([-39, 39]);
        //  The inner face of the 76 m floor's end wall, 28 m on.
        expect(await measureToEndWall(started)).toBeCloseTo(28, 3);

        //  The smallest floor and the deepest corner cut the sliders allow,
        //  with a wall curve.
        //  The bars tuned beside them, which the reset fills to.
        const small = {
            arenaLength: 32,
            arenaWidth: 30,
            cornerCut: 14,
            curveRadius: 2.5,
            boostSeconds: 6,
            liftSeconds: 3,
        };
        await started.runAuthoritativeSystem((step) => {
            const record = findTuningEntity(step.world);
            if (!record) throw new Error("The room has no tuning record.");
            setTrait(step, record, TuningTrait, small);
        });
        await started.play(0.5);
        expect(readEndWalls(started.world)).toEqual([-39, 39]);
        expect(readArena(started.world)?.version).toBe(1);
        //  A staged radius waits for the rebuild too.
        expect(readArena(started.world)?.curveRadius).toBe(
            tuningDefaults.curveRadius,
        );

        //  Bea's car mid-roll in the air, which the rebuild must set down on
        //  its floor with its air state cleared.
        const [beaCar] = readControlled(started.world, bea.player, CarTrait);
        if (!beaCar) throw new Error("Bea has no car.");
        await started.runAuthoritativeSystem((step) =>
            setTrait(step, beaCar, CarTrait, {
                isGrounded: false,
                jumpPhase: JumpPhase.Airborne,
                hasRoll: false,
                rollStartSeconds: 1,
                isBoosting: true,
                isLifting: true,
                boostLeftSeconds: 1,
                liftLeftSeconds: 0.5,
            }),
        );
        //  Ada's car moving on the floor, which the rebuild must stop.
        const [adaCar] = readControlled(started.world, ada.player, CarTrait);
        if (!adaCar) throw new Error("Ada has no car.");
        await started.runAuthoritativeSystem((step) =>
            setTrait(step, adaCar, CarTrait, {
                velocity: new Vector3(3, 0, 2),
                steer: 0.5,
            }),
        );
        await started.runAuthoritativeSystem((step) => rebuildArena(step));
        expect(readTrait(adaCar, CarTrait)?.velocity.length()).toBe(0);
        expect(readTrait(adaCar, CarTrait)?.steer).toBe(0);
        const set = readTrait(beaCar, CarTrait);
        expect(set?.isGrounded).toBe(true);
        expect(set?.jumpPhase).toBe(JumpPhase.Ground);
        //  A rebuild is a reset: the roll cleared, both bars full.
        expect(set?.hasRoll).toBe(false);
        expect(set?.rollStartSeconds).toBe(noRoll);
        expect(set?.isBoosting).toBe(false);
        expect(set?.isLifting).toBe(false);
        expect(set?.liftLeftSeconds).toBe(small.liftSeconds);
        expect(set?.boostLeftSeconds).toBe(small.boostSeconds);
        await started.play(1);
        expect(readEndWalls(started.world)).toEqual([-17, 17]);
        //  The new wall blocks, at the 32 m floor's end, 6 m on.
        expect(await measureToEndWall(started)).toBeCloseTo(6, 3);
        const numbers = readArenaNumbers({ ...tuningDefaults, ...small });
        expect(started.world.query(ArenaPieceTrait)).toHaveLength(
            buildArena(numbers).colliders.length,
        );
        for (const page of [ada, bea])
            expect(readArena(page.world)).toEqual({ ...numbers, version: 2 });
        //  Each car stands inside the new court, apart from the other.
        const spots = [ada, bea].map((page) => {
            const [car] = readControlled(started.world, page.player, CarTrait);
            const at = car && readTrait(car, TransformTrait)?.position;
            if (!at) throw new Error("A player with no car.");
            expect(isInsideCourt(numbers, at.x, at.z, carFootprintRadius)).toBe(
                true,
            );
            return at.clone();
        });
        expect(
            spots[0]?.distanceTo(spots[1] ?? spots[0]),
        ).toBeGreaterThanOrEqual(4);
    },
    timeout,
);

it(
    "fills a joining car's bars at the record's sizes, and resets a car no player drives",
    async () => {
        room = await startPracticeRoom({ game, seed: 1 });
        const started = room;
        const bars = { boostSeconds: 8, liftSeconds: 3 };
        await started.runAuthoritativeSystem((step) => {
            const record = findTuningEntity(step.world);
            if (!record) throw new Error("The room has no tuning record.");
            setTrait(step, record, TuningTrait, bars);
        });
        const ada = await started.joinPage({ name: "Ada", link, seed: 1 });
        await started.play(0.5);
        const [car] = readControlled(started.world, ada.player, CarTrait);
        expect(car && readTrait(car, CarTrait)).toMatchObject({
            boostLeftSeconds: bars.boostSeconds,
            liftLeftSeconds: bars.liftSeconds,
        });

        //  A car with no driver, spun and moving, set down by a reset.
        let loose: Entity | undefined;
        await started.runAuthoritativeSystem((step) => {
            loose = spawnCar(
                step,
                { x: 10, z: 10, yaw: 0, court: sharedCourt },
                tuningDefaults,
            );
            setTrait(step, loose, CarTrait, {
                velocity: new Vector3(4, 2, 0),
                boostLeftSeconds: 0,
            });
        });
        await started.runAuthoritativeSystem((step) => {
            if (loose) resetCar(step, loose, { x: -10, z: 5, yaw: 1 });
        });
        if (!loose) throw new Error("The loose car was not spawned.");
        expect(readTrait(loose, CarTrait)).toMatchObject({
            boostLeftSeconds: bars.boostSeconds,
            isGrounded: true,
        });
        expect(readTrait(loose, CarTrait)?.velocity.length()).toBe(0);
        const at = readTrait(loose, TransformTrait)?.position;
        expect(at?.x).toBeCloseTo(-10, 3);
        expect(at?.z).toBeCloseTo(5, 3);
        expect(at?.y).toBeCloseTo(restHeight, 3);
    },
    timeout,
);
