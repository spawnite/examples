import {
    defineTrait,
    findGroundHeight,
    findGroundUnder,
    findNavMeshPoint,
    findPath,
    measureLength,
    NavMeshTrait,
    readTrait,
    TransformTrait,
    type Entity,
    type Position,
    type ReadonlyVector3,
    type World,
} from "@spawnite/engine";
import { Quaternion, Vector3 } from "three";

//  Villagers and the arrow read one navmesh, and a collider cuts it only
//  where it stops the villagers. So a gate they walk through leaves the
//  floor whole, and this says where the player's own way ends.
/** On a shut gate that stops the players' characters and lets villagers
 *  through: its line runs along the entity's own x. Its collider's mask
 *  leaves out `characters.collisionLayers.npcs`, and a `NavMeshModifier`
 *  along its line keeps a route to a goal before it from dipping behind.
 *  It is for a gate no walk goes round: its reach ends at walls, water,
 *  a fence that stops villagers too, or the map's edge. */
export const PlayerGateTrait = defineTrait("playerGate", {
    /** Metres along its line, either side of its middle, that it stops a
     *  player's character. */
    reach: 1,
});

/** Metres short of a shut gate's line the arrow's route ends: a step in
 *  from it, clear of the gate's `NavMeshModifier`, whose cost a route into
 *  it could cross from behind. */
const gateStandOff = 1;

//  A shut gate's line as it stands in the world, and its turn, written in
//  place.
const gateAlong = new Vector3();
const gateTurn = new Quaternion();

//  The route's ends, on the ground, and the near side's point, written in
//  place.
const routeFrom = new Vector3();
const routeTo = new Vector3();
const nearSide = new Vector3();

/** Metres a route's end may lie from its goal and still be the goal
 *  itself: a goal on the walkable floor. */
const snapTolerance = 0.05;

/** Metres apart the near side's search tries points, and how far each
 *  may snap: a little over the navmesh's cell. */
const searchSpacing = 0.3;

/** Metres from its goal the near side's search goes at most: past a
 *  stump's or a rock's width, and short of a house's. */
const approachReach = 3;

/** What `findGoalRoute` takes: the character's feet and its goal. */
export interface GoalRouteOptions {
    feet: ReadonlyVector3;
    goal: Position;
}

//  A goal standing in something the navmesh cuts out, such as the stump
//  an axe is sunk in, snaps to the floor nearest it, and recast takes
//  whichever side of the hole it meets first, its far side as often as
//  its near. Unity's SamplePosition and Unreal's projection answer the
//  same nearest point. The arrow tries the side facing the character
//  too, the first floor out from the goal toward the feet at the height of
//  the floor the route found, and takes whichever is the shorter walk.
//
//  A walk that arrives past no gate is the route, though a gate in a bent
//  fence has its feet and goal on two sides of the gate's straight line.
//  One that crosses a gate crosses where the navmesh is cheapest, metres
//  down the line from its road, and one from floor that never joins the
//  road can end past the line. Both lead toward the gate itself instead.
/** The navmesh's route the guide's arrow follows from a character's
 *  `feet` to `goal`, or undefined where the map has no navmesh. A goal
 *  off the walkable floor is reached at the floor beside it on the side
 *  facing the feet, where that floor lies within `approachReach` and the
 *  walk there is the shorter. A goal past a shut gate, as
 *  `PlayerGateTrait` marks one, is reached as far as the gate. */
export function findGoalRoute(world: World, options: GoalRouteOptions) {
    const route = findWholeRoute(world, options);
    if (!route?.corners) return route;
    const cut = cutAtGate(world, route.corners);
    if (!cut && !route.partial) return route;
    const stop = findGateStop(world, options);
    const toStop =
        stop && findWholeRoute(world, { feet: options.feet, goal: stop });
    const corners = toStop?.corners
        ? (cutAtGate(world, toStop.corners) ?? toStop.corners)
        : (cut ?? route.corners);
    return { ...route, corners, partial: true };
}

/** The route's corners as far as `gateStandOff` before the first shut gate
 *  they cross, or undefined where they cross none. */
function cutAtGate(
    world: World,
    corners: readonly Vector3[],
): Vector3[] | undefined {
    for (let index = 1; index < corners.length; index++) {
        const from = corners[index - 1];
        const to = corners[index];
        let nearest = Infinity;
        for (const gate of world.query(PlayerGateTrait, TransformTrait)) {
            const line = readGateLine(gate);
            if (!line) continue;
            const fromOff = readOff(line, from.x, from.z);
            const toOff = readOff(line, to.x, to.z);
            //  A corner on the line itself counts as across it.
            if (fromOff === 0 || fromOff * toOff > 0) continue;
            const share = fromOff / (fromOff - toOff);
            const along = readAlong(
                line,
                from.x + (to.x - from.x) * share,
                from.z + (to.z - from.z) * share,
            );
            if (Math.abs(along) <= line.reach)
                nearest = Math.min(nearest, share);
        }
        if (nearest === Infinity) continue;
        return stepBack([
            ...corners.slice(0, index),
            new Vector3().lerpVectors(from, to, nearest),
        ]);
    }
    return undefined;
}

/** `corners` less their last `gateStandOff` metres of walk, or their start
 *  twice where the walk is shorter. */
function stepBack(corners: readonly Vector3[]): Vector3[] {
    let left = gateStandOff;
    for (let index = corners.length - 1; index > 0; index--) {
        const end = corners[index];
        const before = corners[index - 1];
        const length = end.distanceTo(before);
        if (length > left)
            return [
                ...corners.slice(0, index),
                new Vector3().lerpVectors(end, before, left / length),
            ];
        left -= length;
    }
    return [corners[0], corners[0].clone()];
}

/** A shut gate's line on the ground: its middle, the unit way along it,
 *  and how far either side of its middle it stops a character. */
interface GateLine {
    position: ReadonlyVector3;
    alongX: number;
    alongZ: number;
    reach: number;
}

/** `gate`'s line as it stands in the world. */
function readGateLine(gate: Entity): GateLine | undefined {
    const transform = readTrait(gate, TransformTrait);
    if (!transform) return undefined;
    gateAlong.set(1, 0, 0).applyQuaternion(gateTurn.copy(transform.rotation));
    return {
        position: transform.position,
        alongX: gateAlong.x,
        alongZ: gateAlong.z,
        reach: readTrait(gate, PlayerGateTrait)?.reach ?? 0,
    };
}

/** Metres a point stands off the gate's line, below 0 behind it. */
const readOff = (
    { position, alongX, alongZ }: GateLine,
    x: number,
    z: number,
) => (z - position.z) * alongX - (x - position.x) * alongZ;

/** Metres a point stands along the gate's line from its middle. */
const readAlong = (
    { position, alongX, alongZ }: GateLine,
    x: number,
    z: number,
) => (x - position.x) * alongX + (z - position.z) * alongZ;

/** The point before the shut gate that stands between the feet and the
 *  goal, straight across the gate from the goal, or undefined where none
 *  does. */
function findGateStop(
    world: World,
    { feet, goal }: GoalRouteOptions,
): Position | undefined {
    for (const gate of world.query(PlayerGateTrait, TransformTrait)) {
        const line = readGateLine(gate);
        if (!line) continue;
        const { position, alongX, alongZ } = line;
        const side = Math.sign(readOff(line, feet.x, feet.z));
        if (side * readOff(line, goal[0], goal[2]) >= 0) continue;
        const along = readAlong(line, goal[0], goal[2]);
        if (Math.abs(along) > line.reach) continue;
        const off = side * gateStandOff;
        return [
            position.x + alongX * along - alongZ * off,
            position.y,
            position.z + alongZ * along + alongX * off,
        ];
    }
    return undefined;
}

/** The navmesh's route from `feet` to `goal`, whatever gate stands shut, as
 *  `findGoalRoute` describes the rest. */
function findWholeRoute(world: World, { feet, goal }: GoalRouteOptions) {
    const navMesh = world.queryFirst(NavMeshTrait);
    const handle = navMesh && readTrait(navMesh, NavMeshTrait)?.handle;
    if (!handle) return undefined;
    //  On the ground at both ends: the character's transform stands at its
    //  body's middle, which the search would snap elsewhere.
    const ground = findGroundUnder(world, feet);
    const y = findGroundHeight(world, feet, { ground }) ?? feet.y;
    routeFrom.set(feet.x, y, feet.z);
    routeTo.set(...goal);
    const route = findPath(handle, { from: routeFrom, to: routeTo });
    //  A partial route already ends on the feet's side of what parts them.
    const end = !route.partial && route.corners?.at(-1);
    if (!end) return route;
    const toFeetX = routeFrom.x - routeTo.x;
    const toFeetZ = routeFrom.z - routeTo.z;
    if (measureLength(end.x - routeTo.x, end.z - routeTo.z) <= snapTolerance)
        return route;
    const away = measureLength(toFeetX, toFeetZ);
    const reach = Math.min(approachReach, away);
    for (let out = searchSpacing; out <= reach; out += searchSpacing) {
        nearSide.set(
            routeTo.x + (toFeetX * out) / away,
            end.y,
            routeTo.z + (toFeetZ * out) / away,
        );
        const { point } = findNavMeshPoint(world, nearSide, {
            maxDistance: searchSpacing,
            into: nearSide,
        });
        if (!point) continue;
        const near = findPath(handle, { from: routeFrom, to: point });
        const isShorter =
            near.corners &&
            !near.partial &&
            measureWalk(near.corners) < measureWalk(route.corners ?? []);
        return isShorter ? near : route;
    }
    return route;
}

/** Metres along a route's corners, across the ground. */
function measureWalk(corners: readonly ReadonlyVector3[]) {
    let metres = 0;
    for (let index = 1; index < corners.length; index++) {
        const from = corners[index - 1];
        const to = corners[index];
        metres += measureLength(to.x - from.x, to.z - from.z);
    }
    return metres;
}
