import type { World } from "@spawnite/engine/core";
import { FarmMapTrait, mapFiles } from "../../farm/maps";
import type { GroundPoint } from "../swordplay";
import { findMarkedMap, readGround } from "../worldDamage";

/** What the ground at a point is made of, from above, on a map that keeps
 *  marks or one that does not: null off the map. */
export function findGroundMaterial(world: World, { x, z }: GroundPoint) {
    const farmMap = world.get(FarmMapTrait)?.map;
    const map = findMarkedMap(world) ?? (farmMap && mapFiles[farmMap]);
    return (map && readGround(world, map, x, z)?.material) || null;
}
