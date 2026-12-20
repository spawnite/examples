import { readGroundHeight } from "../night/ground";
import type { World } from "@spawnite/engine/core";

/** A snapped stub beside a Depth 2 spruce, low enough to see over while
 *  crouching: scenery a swing refuses as too small to fell, as
 *  `src/gathering/smallGrowth.ts` reads it. */
export const scenicStub = {
    x: -860.5,
    z: -85.4,
    scale: 0.85,
    radius: 0.48,
    height: 0.55,
};

/** The stub as an aim target. Its render placement and swing reach share the ground height. */
export function readScenicStub(world: World) {
    const { x, z } = scenicStub;
    return { ...scenicStub, y: readGroundHeight(world, x, z) };
}
