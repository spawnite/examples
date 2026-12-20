import { MathUtils } from "three";
import { hashNumbers, measureLength } from "@spawnite/engine/core";
import { designMapValley, gameValley, type Valley } from "../lantern/valley";
import { readSeatHeight } from "./standTrees";
import models from "../models.json";
import trunk from "./pineTrunk.json";

//  The Pine as a tree: the hero pine standing at the trunk the line and
//  the bands are measured from, its size, its solid and the clearing the
//  stand leaves round it. Its view is `PineTree.tsx`.

/** The model the Pine stands as: the giant of the fort's concept panels,
 *  built by `scripts/trees/build-spruces.mjs` from `pineTrunk.json`, which
 *  holds its scale, its girth at the wall's height and its roots' width
 *  across at the ground. */
export const pineModel = "landmark-pine";

/** The Pine rises to 70.5 m, visible across the lake and below the
 *  Pine's dark at 80 m. */
export const pineScale = trunk.scale;

/** The Pine's trunk on `valley`'s ground: its axis, its solid's radius,
 *  the manifest's cylinder at `pineScale`, and its drawn foot's, to its
 *  longest root's tip, which nothing a player presses may stand inside. */
export function readPineTrunk(valley: Valley = gameValley) {
    return {
        x: valley.pine.x,
        z: valley.pine.z,
        solidRadius: models[pineModel].collider.shape.radius * pineScale,
        footRadius: trunk.flare / 2,
        height: models[pineModel].capsule.height * pineScale,
    };
}
/** The Pine's trunk on the map the rules read. */
export const pineTrunk = readPineTrunk();

/** Where the Pine's tree stands on ground that reads `readHeight`: at its
 *  trunk, seated as the stand's trees are, on the lowest ground under its
 *  drawn foot, at `pineScale`. */
export function readPineSeat(readHeight: (x: number, z: number) => number) {
    const { x, z } = pineTrunk;
    const y = readSeatHeight({ x, z }, pineTrunk.footRadius, readHeight);
    return {
        position: [x, y, z] as [number, number, number],
        scale: pineScale,
    };
}

/** The Pine's crown as the canopy reads it, its capsule's radius at its
 *  scale, so the floor under it is the stand's needle duff and its shade,
 *  as under any crown of the stand, and its cone's height. */
export const pineCrown = {
    x: pineTrunk.x,
    z: pineTrunk.z,
    radius: models[pineModel].capsule.radius * pineScale,
    height: pineTrunk.height,
};

/** The ground the stand leaves open round the Pine, its plaza, in metres
 *  from the trunk's axis: no tree, log or stone inside `clear`, and the
 *  stand returning over `thin`, each kept by its own draw. */
export interface PineClearing {
    x: number;
    z: number;
    clear: number;
    thin: number;
    /** Single trees past the plaza the stand leaves out, by their place. */
    opened: readonly { x: number; z: number }[];
}

/** Leave the line of sight from the valley spawn to the Pine clear. */
const valleySpawnView = [{ x: 11.5, z: 88.9 }];

/** `valley`'s clearing: the plaza clear to its radius and the stand back
 *  over the next 10 m, so the Pine stands alone in open grass, as the gun
 *  stages face it. */
export function readPineClearing(valley: Valley): PineClearing {
    return {
        x: valley.pine.x,
        z: valley.pine.z,
        clear: valley.plazaRadius,
        thin: valley.plazaRadius + 10,
        opened: valley === designMapValley ? valleySpawnView : [],
    };
}

/** The clearing on the map the rules read. */
export const pineClearing = readPineClearing(gameValley);

/** Whether the stand leaves the point at `x`, `z` open round the Pine:
 *  inside the plaza, or in its thinning ring where the point's own draw
 *  falls under the share cleared there, which eases from all at `clear`
 *  to none at `thin`. */
export function isInPineClearing(
    x: number,
    z: number,
    clearing: PineClearing = pineClearing,
): boolean {
    const away = measureLength(x - clearing.x, z - clearing.z);
    if (away < clearing.clear) return true;
    for (const tree of clearing.opened)
        if (measureLength(x - tree.x, z - tree.z) < 0.5) return true;
    if (away >= clearing.thin) return false;
    const kept = MathUtils.smoothstep(away, clearing.clear, clearing.thin);
    return hashNumbers(Math.round(x * 100), Math.round(z * 100), 7) >= kept;
}
