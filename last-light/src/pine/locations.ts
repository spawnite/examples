import {
    arcCosine,
    cosine,
    createQuery,
    measureLength,
    sine,
    TransformTrait,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import { pineTrunk } from "../forest/pineShape";
import { gameMap, gameValley } from "../lantern/valley";
import { readGroundHeight } from "../night/ground";
import { SiegeTrait } from "../night/siege";
import { PineEventTrait } from "./eventTrait";
import { pineBossTree } from "./bossRules";
import { pineFortSides } from "./fortLayout";
import { pineRoadsMost, readOpenRoads } from "./rules";

/** Where a defender rises on a road before there is a fort. */
const openPlazaRiseDistance = 20;

/** The ground at `x`, `z`. */
const onGround = (world: World, { x, z }: { x: number; z: number }) => ({
    x,
    y: readGroundHeight(world, x, z),
    z,
});

/** A point `distance` metres from the Pine down the road at `bearing`. */
function onRoad(bearing: number, distance: number) {
    const { pine } = gameValley;
    return {
        x: pine.x + cosine(bearing) * distance,
        z: pine.z + sine(bearing) * distance,
    };
}

/** The fort's side on the valley's road `road`, none on a map with no
 *  fort. */
const readFortSide = (road: number) =>
    gameMap === "valley" ? pineFortSides[road] : undefined;

/** The Warden's arrival, on the first road. A defender's rise on any road
 *  stands well beyond its reach. */
export function readPineFightPlaces(world: World) {
    const road = readFortSide(0)?.roadBearing ?? gameValley.roadBearings[0];
    return {
        boss: onGround(
            world,
            onRoad(road, pineTrunk.solidRadius + pineBossTree.footing),
        ),
    };
}

/** The road, by its index in the valley's road bearings, of the `lanes`
 *  open whose bearing from the Pine lies nearest `x`, `z`'s; the lower
 *  index on a tie. */
export function readNearestOpenRoad(x: number, z: number, lanes: number) {
    const { pine, roadBearings } = gameValley;
    const dx = x - pine.x;
    const dz = z - pine.z;
    let best = -1;
    let bestAlong = -Infinity;
    for (const open of readOpenRoads(lanes)) {
        //  Wrapped as `readRoadBearing` wraps a lane, so the stream and the
        //  rise agree on a map with fewer roads.
        const road = open % roadBearings.length;
        //  The nearest bearing runs most along the point's direction.
        const along =
            dx * cosine(roadBearings[road]) + dz * sine(roadBearings[road]);
        if (along > bestAlong || (along === bestAlong && road < best)) {
            best = road;
            bestAlong = along;
        }
    }
    return Math.max(best, 0);
}

/** Where a defender who fell at `x`, `z` in the Pine's fight rises, with
 *  `lanes` roads open: the gateway of the open road nearest, as far from
 *  the trunk as the first one, facing outward down that road, so a crowd
 *  spread over the roads comes back where it fought. */
export function readPineRise(
    world: World,
    x: number,
    z: number,
    lanes: number,
) {
    const road = readNearestOpenRoad(x, z, lanes);
    const side = readFortSide(road);
    const bearing = side?.roadBearing ?? gameValley.roadBearings[road];
    return {
        position: onGround(
            world,
            side?.gateway ?? onRoad(bearing, openPlazaRiseDistance),
        ),
        //  The engine's forward is -z: this yaw faces along the road's
        //  outward bearing.
        facing: readOutwardYaw(bearing),
    };
}

/** The yaw that faces the engine's forward, -z, along `bearing`, radians
 *  from +x toward +z. */
export function readOutwardYaw(bearing: number) {
    const x = -cosine(bearing);
    const z = -sine(bearing);
    const angle = arcCosine(z / measureLength(x, z));
    return x < 0 ? -angle : angle;
}

const pineSieges = createQuery(PineEventTrait, SiegeTrait);

/** Where `character`, fallen in the Pine's fight, rises: `readPineRise`
 *  from where it lies, with the roads the event has open now, or
 *  any of them once it has gone. */
export function readPineRiseFor(world: World, character: Entity) {
    const at = character.get(TransformTrait)?.position;
    const lanes =
        world.queryFirst(pineSieges)?.get(SiegeTrait)?.lanes ?? pineRoadsMost;
    const { pine } = gameValley;
    return readPineRise(world, at?.x ?? pine.x, at?.z ?? pine.z, lanes);
}
