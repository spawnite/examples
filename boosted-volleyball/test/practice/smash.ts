import {
    createQuery,
    definePlugin,
    defineSystem,
    Phase,
    readControlled,
    readEach,
    readEvents,
    readFlight,
    readGameSeconds,
    TransformTrait,
    type Entity,
    type World,
} from "@spawnite/engine/core";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test runs a room, as the room's testing entry serves it
import { type TestPage } from "@spawnite/room/testing";
import { Quaternion, Vector3 } from "three";
import { findBall, holdBall, readBallHold } from "../../src/ball/ball";
import { BallHitEvent, type BallHitRecord } from "../../src/ball/hits";
import { CarTrait, noRoll, resetCar } from "../../src/car/car";
import { game } from "../../src/game";
import { Court } from "../../src/scenes/Court";
import { tuningDefaults } from "../../src/tuning/defaults";
import { holdControls } from "../car/driving";
import type { CarControls } from "../../src/car/inputs";
import { drillsOff } from "../ball/hitRoom";
import { startPracticeRoom } from "./practiceRoom";

//  The first build's smash as a player meets it, in a real room on the
//  court with the real car, ball, hit and drills: a page drives at a ball
//  held at the serve's height over free play's spot, jumps, and rolls
//  into it. Each run
//  logs the room's accepted hits and both worlds' car poses by tick, so a
//  test reads the launch, the corrections and the car's prediction error.

/** The smash's held ball: free play's on the default court, at the
 *  serve's height, where the scripted approach was measured. */
export const smashHold = readBallHold(tuningDefaults);

/** Holds the ball at `smashHold` on a room opened with the drills off. */
export function holdSmashBall(
    room: Awaited<ReturnType<typeof openCourt>>["room"],
) {
    return room.runAuthoritativeSystem((step) => holdBall(step, smashHold));
}

/** The scripted approach: the car stands `distance` metres short of the
 *  hold, facing it, drives at full throttle, holds jump for 12 ticks from
 *  `jumpTick`, and presses jump again for 3 ticks from `rollTick` with W
 *  held: the forward roll. The roll's tick is the middle of the band, 52
 *  to 54 on the default ball, whose strike carries the roll's spin, the
 *  nose coming down on the ball, for a clean hit. */
export const approach = {
    distance: 9,
    jumpTick: 39,
    rollTick: 53,
};

/** What the scripted driver holds on its `tick`-th tick of the run. */
export function readApproachControls(tick: number): Partial<CarControls> {
    const { jumpTick, rollTick } = approach;
    if (tick >= jumpTick && tick < jumpTick + 12)
        return { throttle: 1, jump: true };
    if (tick >= rollTick && tick < rollTick + 3)
        return { throttle: 1, jump: true };
    return { throttle: 1 };
}

/** A car's pose as one world held it after a tick. */
export interface LoggedPose {
    position: Vector3;
    rotation: Quaternion;
}

/** Each world's car poses, by the tick's game seconds in microseconds, the
 *  first a world stepped: a page's prediction before any correction. */
const poses = new WeakMap<World, Map<number, Map<Entity, LoggedPose>>>();
/** Every hit the room accepted, in order, with the hitting car's flips
 *  at that tick: how many it had started in the air, the running roll's
 *  start, `noRoll` for none, and its latched direction in world space. */
export const heard: (Omit<BallHitRecord, "car"> & {
    car: Entity | null;
    flipsSpent: number;
    rollStartSeconds: number;
    rollWorldDirection: Vector3;
})[] = [];

const loggedCars = createQuery(CarTrait, TransformTrait);

const smashLog = definePlugin(() => ({
    name: "smash-log",
    systems: [
        defineSystem({
            name: "logHits",
            phase: Phase.Rules,
            run: (step) => {
                if (!step.authoritative) return;
                for (const { record } of readEvents(step, BallHitEvent)) {
                    const state = record.car?.get(CarTrait);
                    heard.push({
                        ...record,
                        flipsSpent: state?.flipsSpent ?? 0,
                        rollStartSeconds: state?.rollStartSeconds ?? noRoll,
                        rollWorldDirection: new Vector3().copy(
                            state?.rollWorldDirection ?? new Vector3(),
                        ),
                    });
                }
            },
        }),
        defineSystem({
            name: "logPoses",
            phase: Phase.Rules,
            //  Predicted, so a page runs it on its own ticks too; a re-run
            //  over a correction finds its tick logged and keeps the first.
            predicted: true,
            run: (step) => {
                let byTick = poses.get(step.world);
                if (!byTick) {
                    byTick = new Map();
                    poses.set(step.world, byTick);
                }
                const key = Math.round(readGameSeconds(step) * 1e6);
                if (byTick.has(key)) return;
                const now = new Map<Entity, LoggedPose>();
                readEach(step.world, loggedCars, ([state, transform], car) => {
                    now.set(car, {
                        position: new Vector3().copy(transform.position),
                        //  Unit length: the sprung car's record holds its
                        //  attitude on the stream's grid, a little off it.
                        rotation: new Quaternion()
                            .copy(state.rotation)
                            .normalize(),
                    });
                });
                byTick.set(key, now);
            },
        }),
    ],
}));

interface CourtOptions {
    /** Turns the drills off, so free play leaves a ball held off its spot. */
    isDrillsOff?: boolean;
}

/** A room on the court with `names` joined at `latencyMilliseconds` round
 *  trip, and each page's car. */
export async function openCourt(
    names: string[],
    latencyMilliseconds: number,
    { isDrillsOff = false }: CourtOptions = {},
) {
    heard.length = 0;
    const room = await startPracticeRoom({
        game,
        scene: Court,
        seed: 1,
        testPlugins: [smashLog(), ...(isDrillsOff ? [drillsOff()] : [])],
    });
    const link = {
        latencyMilliseconds,
        jitterMilliseconds: latencyMilliseconds > 0 ? 20 : 0,
    };
    const pages: TestPage[] = [];
    for (const [index, name] of names.entries())
        pages.push(await room.joinPage({ name, link, seed: index + 1 }));
    await room.play(1);
    const cars = pages.map((page) => {
        const [car] = readControlled(room.world, page.player, CarTrait);
        if (!car) throw new Error(`${page.player.id()} has no car.`);
        return car;
    });
    return { room, pages, cars };
}

/** The yaw, about +y from -z, that faces -x. */
export const facingOrangeEnd = Math.PI / 2;

/** Drives `page` on `controls` from its next tick on, and answers what
 *  stops it. */
export function script(
    page: TestPage,
    controls: (tick: number) => Partial<CarControls>,
) {
    let ticks = 0;
    return page.onStep(() => {
        holdControls(page, controls(ticks));
        ticks++;
    });
}

/** Places `car` at rest at `x`, `z`, facing `yaw`, as a drill's reset
 *  does. */
export function placeCar(
    room: Awaited<ReturnType<typeof openCourt>>["room"],
    car: Entity,
    at: { x: number; z: number; yaw: number },
) {
    return room.runAuthoritativeSystem((step) => resetCar(step, car, at));
}

/** Where the ball's flight stands on `world` at `atSeconds`. */
export function readBallAt(world: World, atSeconds: number) {
    const ball = findBall(world);
    const flown = ball && readFlight(world, ball, { atSeconds });
    if (!flown) throw new Error("No ball in flight.");
    return { position: flown.position.clone(), isHeld: flown.isHeld };
}

/** The largest gap between `page`'s prediction of its car and the room's
 *  car over the ticks both logged from `fromSeconds`: metres of position
 *  and radians of attitude. */
export function measurePoseError(
    roomWorld: World,
    page: TestPage,
    car: Entity,
    fromSeconds: number,
) {
    const pageCar = page.findPageEntity(car);
    const roomPoses = poses.get(roomWorld);
    const pagePoses = poses.get(page.world);
    let position = 0;
    let rotation = 0;
    let ticks = 0;
    if (!pageCar || !roomPoses || !pagePoses)
        return { position, rotation, ticks };
    for (const [key, roomNow] of roomPoses) {
        if (key < fromSeconds * 1e6) continue;
        const roomPose = roomNow.get(car);
        const pagePose = pagePoses.get(key)?.get(pageCar);
        if (!roomPose || !pagePose) continue;
        ticks++;
        position = Math.max(
            position,
            roomPose.position.distanceTo(pagePose.position),
        );
        rotation = Math.max(
            rotation,
            roomPose.rotation.angleTo(pagePose.rotation),
        );
    }
    return { position, rotation, ticks };
}
