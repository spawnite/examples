import {
    FlightTrait,
    readFlight,
    readTrait,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import { createCourtCache } from "../arena/courts";
import { BallTrait, RallyTrait } from "../ball/ball";

//  The ball's path as every bot reads it: the flight's own states from now
//  to its landing, read once a launch and shared, the way the landing ring
//  steps the same flight forward. Exact, since the flight is the room's.

/** The most a path reads ahead, seconds. */
const pathSeconds = 6;
/** The most samples a path reads in one tick. ponytail: each read of
 *  the flight inside a system costs about 5 to 60 µs in checked trait reads,
 *  so a lob's 228 reads in one tick can cost the room several milliseconds.
 *  The path fills over a few ticks, within the fastest bot's reaction time.
 *  Cheaper trait reads would let it fill in one tick. */
export const fillSamples = 60;

/** Every flight sample a path has read since the module loaded. */
let samplesRead = 0;

/** The flight samples every path has read so far. */
export function readPathSamples() {
    return samplesRead;
}

/** The ball's flight sampled at every tick from `startSeconds`. */
export interface BallPath {
    /** The game seconds of sample 0. */
    startSeconds: number;
    tickSeconds: number;
    /** How many samples hold. */
    count: number;
    /** x, y and z of each sample, in turn. */
    positions: Float64Array;
    /** The velocity of each sample, in turn. */
    velocities: Float64Array;
    /** The sample the ball has landed by, or -1 where it lands later than
     *  the path reads or not at all. */
    landIndex: number;
    /** Whether the ball is held still: the serve's wait. */
    isHeld: boolean;
    /** The launch the path was read for, `RallyTrait.launchAtSeconds`. */
    launchAtSeconds: number;
    /** The flight's launch count it was read at: every launch, hold and
     *  rebuilt flight moves it. */
    launches: number;
    /** The pull along y and the drag of the flight the path was read
     *  from, which the landing's share of its tick is read by. */
    gravityY: number;
    drag: number;
    /** Moves on a new ball to play: a launch, a hold, a held ball held
     *  again, where it was or elsewhere, or a new ball. A rebuilt flight of
     *  the same launch keeps it and moves `startSeconds`, which a plan's
     *  ticks count from. */
    version: number;
    /** Whether the path is read to its end: the landing, a held ball's
     *  one sample, or the most it reads ahead. A path still filling holds
     *  its first samples, and a bot plans on it once it is whole. */
    isWhole: boolean;
}

interface PathCache {
    ball: Entity;
    path: BallPath;
}

const caches = createCourtCache<PathCache>();

/** The ball's path from `nowSeconds`, read again only when the flight
 *  changed: a launch, a hold, or a rebuilt flight that moved the ball off
 *  the path. Null where the ball has no flight. */
export function readBallPath(
    world: World,
    ball: Entity,
    nowSeconds: number,
    tickSeconds: number,
): BallPath | null {
    const now = readFlight(world, ball, { atSeconds: nowSeconds });
    samplesRead++;
    if (!now) return null;
    const launchAtSeconds = ball.get(RallyTrait)?.launchAtSeconds ?? 0;
    const launches = readTrait(ball, FlightTrait)?.launches ?? 0;
    const cache = caches.get(world);
    let isChanged = true;
    if (cache?.ball === ball) {
        const { path } = cache;
        const index = readPathIndex(path, nowSeconds);
        const isSameLaunch =
            path.launchAtSeconds === launchAtSeconds &&
            path.isHeld === now.isHeld;
        if (
            isSameLaunch &&
            path.launches === launches &&
            index < path.count &&
            isSamePoint(path, index, now.position)
        ) {
            if (!path.isWhole) fillPath(world, ball, path);
            return path;
        }
        //  The same launch read again, a rebuilt flight's included: the
        //  same ball to play, though a plan's ticks moved. A held ball
        //  held again is a new serve.
        if (isSameLaunch) isChanged = now.isHeld;
    }
    const version = cache?.path.version ?? 0;
    const path = cache?.ball === ball ? cache.path : createPath(tickSeconds);
    path.startSeconds = nowSeconds;
    path.tickSeconds = tickSeconds;
    path.launchAtSeconds = launchAtSeconds;
    path.landIndex = -1;
    path.count = 0;
    path.isWhole = false;
    fillPath(world, ball, path);
    path.launches = launches;
    path.gravityY = readTrait(ball, FlightTrait)?.gravity.y ?? 0;
    path.drag = ball.get(BallTrait)?.drag ?? 0;
    path.version = isChanged ? version + 1 : version;
    caches.set(world, { ball, path });
    return path;
}

function createPath(tickSeconds: number): BallPath {
    const capacity = Math.ceil(pathSeconds / tickSeconds) + 1;
    return {
        startSeconds: 0,
        tickSeconds,
        count: 0,
        positions: new Float64Array(capacity * 3),
        velocities: new Float64Array(capacity * 3),
        landIndex: -1,
        isHeld: false,
        launchAtSeconds: 0,
        launches: 0,
        gravityY: 0,
        drag: 0,
        version: 0,
        isWhole: false,
    };
}

/** Reads the next samples of the path's flight, at most `fillSamples`
 *  with the read of now that checked the path, and marks it whole once
 *  it reaches its end. */
function fillPath(world: World, ball: Entity, path: BallPath) {
    const capacity = path.positions.length / 3;
    const end = Math.min(capacity, path.count + fillSamples - 1);
    for (let index = path.count; index < end; index++) {
        const state = readFlight(world, ball, {
            atSeconds: path.startSeconds + index * path.tickSeconds,
        });
        samplesRead++;
        if (!state) {
            path.isWhole = true;
            return;
        }
        const at = index * 3;
        path.positions[at] = state.position.x;
        path.positions[at + 1] = state.position.y;
        path.positions[at + 2] = state.position.z;
        path.velocities[at] = state.velocity.x;
        path.velocities[at + 1] = state.velocity.y;
        path.velocities[at + 2] = state.velocity.z;
        path.count = index + 1;
        if (index === 0) path.isHeld = state.isHeld;
        //  A held ball stands still: one sample says where.
        if (state.isHeld) {
            path.isWhole = true;
            return;
        }
        if (state.landedAtSeconds !== null) {
            path.landIndex = index;
            path.isWhole = true;
            return;
        }
    }
    if (path.count >= capacity) path.isWhole = true;
}

function isSamePoint(
    path: BallPath,
    index: number,
    position: { x: number; y: number; z: number },
) {
    const at = index * 3;
    return (
        Math.abs((path.positions[at] ?? 0) - position.x) < 1e-6 &&
        Math.abs((path.positions[at + 1] ?? 0) - position.y) < 1e-6 &&
        Math.abs((path.positions[at + 2] ?? 0) - position.z) < 1e-6
    );
}

/** The sample at `seconds`, rounded to the nearest tick: a held path's
 *  one sample at any time. */
export function readPathIndex(path: BallPath, seconds: number) {
    if (path.isHeld) return 0;
    return Math.max(
        0,
        Math.round((seconds - path.startSeconds) / path.tickSeconds),
    );
}

/** Writes sample `index`'s position into `into`: the last sample past the
 *  path's end, the held point for a held ball. */
export function readPathPoint(
    path: BallPath,
    index: number,
    into: { x: number; y: number; z: number },
) {
    const at = Math.min(path.isHeld ? 0 : index, path.count - 1) * 3;
    into.x = path.positions[at] ?? 0;
    into.y = path.positions[at + 1] ?? 0;
    into.z = path.positions[at + 2] ?? 0;
    return into;
}

/** Writes sample `index`'s velocity into `into`: none for a held ball. */
export function readPathVelocity(
    path: BallPath,
    index: number,
    into: { x: number; y: number; z: number },
) {
    const at = Math.min(path.isHeld ? 0 : index, path.count - 1) * 3;
    into.x = path.velocities[at] ?? 0;
    into.y = path.velocities[at + 1] ?? 0;
    into.z = path.velocities[at + 2] ?? 0;
    return into;
}

/** Whether a path's sample `index` is past its end: landed, or read no
 *  further. */
export function isPastPath(path: BallPath, index: number) {
    if (path.isHeld) return false;
    return (
        index >= path.count || (path.landIndex >= 0 && index > path.landIndex)
    );
}
