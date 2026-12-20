import {
    castRay,
    findGroundHeight,
    QueryCharacters,
    RigidBodyType,
    type GroundHeightOptions,
    type World,
} from "@spawnite/engine";
import { Vector3 } from "three";
import type { GroundPoint } from "../combat/swordplay";

//  ponytail: the engine reads only the terrain's height, under a bridge's
//  deck too, so a drawn walker such as the guide dog or the called horse
//  finds the deck here. Gone once the engine has a read of the floor a
//  foot stands on, beside its terrain height.

/** Metres above a floor the floor ray starts from, the most the next
 *  floor may rise or drop from the one before and still be walked onto,
 *  a stair's or a deck's rise and never a fence rail's or a bank's, and
 *  the metres below it the ray reads down to. */
export const floorReach = { above: 1.2, rise: 0.6, drop: 6 };

/** The fixed bodies the rays meet: the terrain, a deck, a stair, a rail. */
export const floorBodies = [RigidBodyType.Fixed];

//  Scratch the ray starts from, so a frame makes nothing.
const from = new Vector3();
const down = Object.freeze({ x: 0, y: -1, z: 0 });

/** Metres above the origin of the floor a foot finds at `point`'s x and
 *  z, within a stair's rise of a floor at `near`: a bridge's deck or a
 *  stair before the terrain under it, and the terrain, `options`' ground
 *  where two stand, then `near` where no floor stands. */
export function findFloorHeight(
    world: World,
    point: GroundPoint,
    near: number,
    options?: GroundHeightOptions,
) {
    from.set(point.x, near + floorReach.above, point.z);
    const hit = castRay(world, {
        from,
        direction: down,
        maxDistance: floorReach.above + floorReach.drop,
        characters: QueryCharacters.Exclude,
        bodyTypes: floorBodies,
        asEntity: null,
    });
    if (hit && hit.point.y <= near + floorReach.rise) return hit.point.y;
    return findGroundHeight(world, point, options) ?? near;
}
