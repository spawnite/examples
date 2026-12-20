import {
    measureLength,
    TransformTrait,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import { homeEdgeOffsetMetres } from "../../src/deep/homeRing";
import { readLanternLights } from "../../src/lantern/lantern";

/** Whether `character` stands on the strips a home respawn picks from, at
 *  the edge of the light of the lantern at `x`, `z` in `world`. */
export function isOnHomeStrip(
    world: World,
    character: Entity | null | undefined,
    x: number,
    z: number,
): boolean {
    const feet = character?.get(TransformTrait)?.position;
    const light = readLanternLights(world).find(
        ({ position }) => measureLength(position.x - x, position.z - z) < 0.01,
    );
    if (!feet || !light) return false;
    const away = measureLength(feet.x - x, feet.z - z);
    return Math.abs(away - light.radius) <= homeEdgeOffsetMetres + 0.05;
}
