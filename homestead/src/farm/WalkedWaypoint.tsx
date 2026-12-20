import {
    findGroundHeight,
    findNavMeshPoint,
    NavMeshTrait,
    readTrait,
    setWaypoint,
    TransformTrait,
    useCharacter,
    useViewWriter,
    useWaypoint,
    useWorld,
    useWorldRead,
    type ReadonlyVector3,
    type Waypoint,
    type World,
} from "@spawnite/engine";
import { useEffect } from "react";
import { MathUtils } from "three";
import { findGoalRoute } from "../kits/diorama-village/goalRoute";
import { mineInsideFloorHeight } from "../maps/mineInsidePlaces";
import { FarmMap, walkedReaches } from "./maps";

//  Google Maps drops a pin in a lake and leads to its shore (from
//  memory), and a click on rock in Diablo walks the character to its foot.
//  A press on the world map works the same way: it always answers, and the
//  arrow always ends where the player can stand, so the pin clears as they
//  arrive.

/** Metres from a press the walked floor is looked for: past the widest
 *  water and rock on any map. */
const floorReach = 80;

/** Metres a pin may stand from where a route stops short of it and stay:
 *  a little over the navmesh's cell, so a pin already moved there rests. */
const stopReach = 0.5;

/** What `findWalkedGround` takes: the map the player stands on, the
 *  character's feet there and the waypoint. */
interface WalkedGroundOptions {
    map: FarmMap;
    feet: ReadonlyVector3;
    waypoint: Waypoint;
}

/** The nearest ground of `map` to `waypoint` the character walks to from
 *  `feet`, or null where the waypoint stands: no floor is known yet, or
 *  its own floor is reached and lies within its radius. */
function findWalkedGround(
    world: World,
    { map, feet, waypoint: { x, y, z, arrivalRadius } }: WalkedGroundOptions,
) {
    //  The floor past a ring joins the walked one through the road's mouth,
    //  so the press comes inside the ring before the floor is read.
    const reach = walkedReaches[map] ?? { x: Infinity, z: Infinity };
    const inside = {
        x: MathUtils.clamp(x, -reach.x, reach.x),
        z: MathUtils.clamp(z, -reach.z, reach.z),
    };
    //  The top of the mine's rock is floor to the navmesh, so inside it the
    //  search starts at the rooms' floor.
    const isInMine = map === FarmMap.MineInside;
    const ground = isInMine
        ? mineInsideFloorHeight
        : findGroundHeight(world, inside);
    const height = y ?? ground ?? feet.y;
    const { point } = findNavMeshPoint(
        world,
        { ...inside, y: height },
        { maxDistance: floorReach },
    );
    if (!point) return null;
    const route = findGoalRoute(world, {
        feet,
        goal: [point.x, point.y, point.z],
    });
    //  The mine's rooms join only by the mountainside, so another room's
    //  floor is reached though no route inside leads to it.
    const isOtherRoom = isInMine && !!route?.partial;
    const end = isOtherRoom ? point : route?.corners?.at(-1);
    if (!end) return null;
    //  A route stopped short, such as by a shut gate, ends on this side of
    //  what stops it, so the radius does not reach past it.
    const near = route?.partial && !isOtherRoom ? stopReach : arrivalRadius;
    return Math.hypot(end.x - x, end.z - z) <= near ? null : end;
}

/** Moves the waypoint on `map`, the one the player stands on, to the
 *  nearest ground a walk reaches, where it was set on the sea, on rock, in
 *  a house or in the woods past the map's ring. One on another map moves
 *  once the player stands there, since a map's floor loads with it. */
export function WalkedWaypoint({ map }: { map: FarmMap }) {
    const world = useWorld();
    const writer = useViewWriter();
    const character = useCharacter();
    const waypoint = useWaypoint();
    const isFloorLoaded = useWorldRead(() => {
        const ground = world.queryFirst(NavMeshTrait);
        return !!ground && !!readTrait(ground, NavMeshTrait)?.handle;
    });
    useEffect(() => {
        if (!isFloorLoaded) return;
        const feet =
            character && readTrait(character, TransformTrait)?.position;
        if (!feet || waypoint?.area !== map) return;
        const end = findWalkedGround(world, { map, feet, waypoint });
        if (!end) return;
        const { x, y, z } = end;
        setWaypoint(writer, {
            ...waypoint,
            x,
            z,
            ...(waypoint.y !== undefined && { y }),
        });
    }, [world, writer, character, waypoint, isFloorLoaded, map]);
    return null;
}
