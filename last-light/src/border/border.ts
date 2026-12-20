import {
    ControlledTrait,
    cosine,
    createQuery,
    isEvery,
    measureLength,
    isCharacterClearAt,
    overlapShape,
    readEach,
    sine,
    sphere,
    teleport,
    TransformTrait,
    type AuthoritativeStep,
    type Entity,
} from "@spawnite/engine/core";
import {
    borderStopInset,
    gameValley,
    isOnValleyMap,
    readStopRadius,
    valleySpawn,
    type Valley,
} from "../lantern/valley";
import type { PlacedSolid } from "../landmarks/yardFit";
import { settleQueuedCoverAt } from "../gathering/nodeEntities";
import { isUnderWaterAt, readGroundHeight } from "../night/ground";

//  The world's edge on a round map: the character stops at the stop's
//  radius, inside the circle, held by a ring of walls no one sees, which
//  its controller slides along as it slides along any wall. Valheim pushes
//  a player back at its world's edge and Minecraft stands a visible border
//  (from memory). Here the dark closes before it (`BorderDark.tsx`).
//  ponytail: a game-side ring of walls, because the engine's map stands
//  its edge walls along a square alone. An engine option for a round edge
//  would serve every game whose world is a circle.

/** Walls the ring stands of: 256, so the stop's circle lies at most 0.1 m
 *  from the walls' faces at the valley's radius. */
export const borderWallCount = 256;

/** Metres thick, each wall, standing outside the stop's circle. */
const wallThickness = 2;

/** Metres a wall reaches below the lowest ground under it, and above the
 *  highest, so no slope walks under or over it. */
const wallBelow = 10;
const wallAbove = 30;

/** Metres a character found past the stop stands inside it. */
export const borderStandBack = 2;

/** The walls round `valley`'s stop, each its inner face on a tangent to
 *  the stop's circle, standing on the ground `readHeight` reads: none
 *  where the valley's map is a square, whose edge walls the engine
 *  stands. */
export function listBorderWalls(
    valley: Valley,
    readHeight: (x: number, z: number) => number,
): PlacedSolid[] {
    const { pine } = valley;
    const radius = readStopRadius(valley);
    if (radius === undefined) return [];
    const half = Math.PI / borderWallCount;
    //  A tangent's length between its neighbours' tangents, and a metre
    //  more, so the corners between two walls meet.
    const length = (2 * radius * sine(half)) / cosine(half) + 1;
    const walls: PlacedSolid[] = [];
    for (let index = 0; index < borderWallCount; index++) {
        const bearing = index * 2 * half;
        const heights = [-half, 0, half].map((offset) =>
            readHeight(
                pine.x + cosine(bearing + offset) * radius,
                pine.z + sine(bearing + offset) * radius,
            ),
        );
        const low = Math.min(...heights) - wallBelow;
        const high = Math.max(...heights) + wallAbove;
        const out = radius + wallThickness / 2;
        walls.push({
            position: [
                pine.x + cosine(bearing) * out,
                (low + high) / 2,
                pine.z + sine(bearing) * out,
            ],
            //  Its thickness along the bearing: three's yaw turns the box's
            //  z toward the bearing from +x toward +z at a quarter turn less
            //  it.
            rotation: [0, Math.PI / 2 - bearing, 0],
            size: [length, high - low, wallThickness],
        });
    }
    return walls;
}

/** The nearest place inside `valley`'s stop for a body found at `x`, `z`
 *  past it, the first the stand-back tries: on its bearing from the Pine,
 *  `borderStandBack` metres inside the stop. Null where it stands
 *  inside, and on a square map. */
export function readPlaceInside(
    valley: Valley,
    x: number,
    z: number,
): { x: number; z: number } | null {
    const { pine } = valley;
    const radius = readStopRadius(valley);
    if (radius === undefined) return null;
    const dx = x - pine.x;
    const dz = z - pine.z;
    const out = measureLength(dx, dz);
    if (out <= radius) return null;
    const share = (radius - borderStandBack) / out;
    return { x: pine.x + dx * share, z: pine.z + dz * share };
}

const players = createQuery(ControlledTrait, TransformTrait);

/** Metres round the nearest place inside that the stand-back searches
 *  for clear floor. */
export const borderLandingReach = 6;
/** Metres round the spawn it searches last: the engine's spawn radius,
 *  `defaultSpawnRadius`, over which a joining character finds room. */
export const borderSpawnReach = 12;

/** Offsets on a 0.5 m lattice within `reach`, each `[inward, along]` in
 *  metres, nearest first. */
function listLandingOffsets(reach: number) {
    const offsets: [number, number][] = [];
    for (let inward = -reach; inward <= reach; inward += 0.5)
        for (let along = -reach; along <= reach; along += 0.5)
            if (measureLength(inward, along) <= reach)
                offsets.push([inward, along]);
    return offsets.sort(
        (a, b) => measureLength(a[0], a[1]) - measureLength(b[0], b[1]),
    );
}

const landingOffsets = listLandingOffsets(borderLandingReach);
const spawnOffsets = listLandingOffsets(borderSpawnReach);

/** Metres inside the map's edge every candidate stands, less the metres
 *  one may stand past that line by rounding. */
const landingMargin = borderStopInset + borderStandBack - 1e-6;

/** Where a body found at `x`, `z` past `valley`'s stop lands, nearest
 *  first, on a spot inside the stand-back line that `isClear` lets it land
 *  on: within `borderLandingReach` of its nearest place inside, then
 *  within `borderSpawnReach` of `fallback`. Null where none clears, where
 *  it stands inside, and on a square map. Each try is one clear test,
 *  about 2,000 at most, and only for a body past the stop. */
export function findBorderLanding(
    valley: Valley,
    x: number,
    z: number,
    isClear: (x: number, z: number) => boolean,
    fallback: { x: number; z: number },
): { x: number; z: number } | null {
    const nearest = readPlaceInside(valley, x, z);
    if (!nearest) return null;
    const out = measureLength(
        nearest.x - valley.pine.x,
        nearest.z - valley.pine.z,
    );
    const inX = (valley.pine.x - nearest.x) / out;
    const inZ = (valley.pine.z - nearest.z) / out;
    for (const [inward, along] of landingOffsets) {
        if (inward < 0) continue;
        const atX = nearest.x + inX * inward - inZ * along;
        const atZ = nearest.z + inZ * inward + inX * along;
        if (isOnValleyMap(valley, atX, atZ, landingMargin) && isClear(atX, atZ))
            return { x: atX, z: atZ };
    }
    for (const [east, south] of spawnOffsets) {
        const atX = fallback.x + east;
        const atZ = fallback.z + south;
        if (isOnValleyMap(valley, atX, atZ, landingMargin) && isClear(atX, atZ))
            return { x: atX, z: atZ };
    }
    return null;
}

/** Where the stand-back searches last, where no floor near the edge is
 *  clear: round the valley's spawn. */
const landingFallback = {
    x: valleySpawn.position[0],
    z: valleySpawn.position[2],
};

//  Written in place for each clear test.
const landingAt = { x: 0, y: 0, z: 0 };
const landingRefreshProbe = {
    shape: sphere({ radius: 0.01 }),
    position: landingAt,
};

/** Whether `character` may land at `x`, `z`: dry ground, and its own
 *  capsule clear of the fixed and kinematic bodies it collides with where
 *  a teleport would stand its feet on the ground, as the engine's
 *  `isCharacterClearAt` reads it. */
function isClearStandBack(
    step: AuthoritativeStep,
    character: Entity,
    x: number,
    z: number,
) {
    if (isUnderWaterAt(step.world, x, z)) return false;
    landingAt.x = x;
    landingAt.y = readGroundHeight(step.world, x, z);
    landingAt.z = z;
    if (settleQueuedCoverAt(step, { at: landingAt, character })) {
        // A step query refreshes the colliders before the capsule test.
        overlapShape(step, landingRefreshProbe);
    }
    return isCharacterClearAt(step.world, character, landingAt);
}

//  Scratch, written in place each step: each character to stand back.
const outside: { character: Entity; x: number; z: number }[] = [];

/** Seconds between the reads for a character past the stop: once a
 *  second, since only a load, a spawn or a revive stands one there.
 *  The interval avoids scanning every player on each tick. */
export const keepInsideSeconds = 1;

/** Stands each player's character found past the stop back inside it,
 *  once every `keepInsideSeconds`: one a save, a spawn or a revive placed
 *  there, since the walls hold a character from inside alone. It lands on
 *  the nearest clear dry floor, or by the spawn where none near the edge
 *  clears.
 *  Where neither clears it stays past the stop, and the next read tries
 *  again. */
export function keepInsideBorder(step: AuthoritativeStep) {
    if (gameValley.radius === undefined) return;
    if (!isEvery(step, keepInsideSeconds)) return;
    outside.length = 0;
    readEach(step.world, players, ([, transform], character) => {
        const { x, z } = transform.position;
        if (!isOnValleyMap(gameValley, x, z, borderStopInset))
            outside.push({ character, x, z });
    });
    for (const { character, x, z } of outside) {
        const point = findBorderLanding(
            gameValley,
            x,
            z,
            (atX, atZ) => isClearStandBack(step, character, atX, atZ),
            landingFallback,
        );
        if (point)
            teleport(step, character, {
                position: {
                    x: point.x,
                    y: readGroundHeight(step.world, point.x, point.z),
                    z: point.z,
                },
                keepVelocity: false,
            });
    }
}
