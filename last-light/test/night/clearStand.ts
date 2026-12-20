//  Where the first session's scripted player steps when cover stands on its
//  line to a creature: a stand beside its own, as a player sidesteps a trunk
//  rather than firing into it. Read by test/night/firstSession.page.ts.
import { Ray, Vector3 } from "three";
import { dumpKey, findRayHit, type Entity, type World } from "@spawnite/engine";

type Spot = { x: number; z: number };

/** What `findClearStand` takes. */
export interface ClearStandOptions {
    /** Where the player stands now. */
    from: Spot;
    /** The creature to reach, and the point on it the player aims at. */
    target: Entity;
    aimAt: { x: number; y: number; z: number };
    /** Metres over its feet the player's eye stands. */
    eyeRise: number;
    readHeight: (x: number, z: number) => number;
    /** The circle the stand keeps inside, such as the lantern's ward. */
    keep: Spot & { radius: number };
}

/** Metres beside the line to the creature a stand is tried at, nearest
 *  first, as a player clears a trunk: up to 6 m, since a creature biting
 *  the Pine's 4.3 m trunk on its far side shows past it only from about
 *  5 m aside of a stand a metre behind it. */
const sideSteps = [1, -1, 2, -2, 3, -3, 4, -4, 5, -5, 6, -6];

/** Whether a line from `eye` to the aim point meets the creature before
 *  any cover, by the crosshair's own read of targets and cover. */
export function isLineClear(
    world: World,
    eye: Vector3,
    { target, aimAt }: Pick<ClearStandOptions, "target" | "aimAt">,
) {
    const direction = new Vector3(aimAt.x, aimAt.y, aimAt.z)
        .sub(eye)
        .normalize();
    const hit = findRayHit(world, new Ray(eye.clone(), direction));
    return hit?.key === dumpKey(world, target);
}

/** The nearest stand beside `from`, inside `keep`, whose line to the
 *  creature is clear; null where none is. */
export function findClearStand(
    world: World,
    search: ClearStandOptions,
): Spot | null {
    const { from, aimAt, eyeRise, readHeight, keep } = search;
    const toward = new Vector3(aimAt.x - from.x, 0, aimAt.z - from.z);
    if (toward.lengthSq() === 0) return null;
    toward.normalize();
    //  Square to the line, on the ground.
    const side = { x: -toward.z, z: toward.x };
    for (const step of sideSteps) {
        const x = from.x + side.x * step;
        const z = from.z + side.z * step;
        if (Math.hypot(x - keep.x, z - keep.z) > keep.radius) continue;
        const eye = new Vector3(x, readHeight(x, z) + eyeRise, z);
        if (isLineClear(world, eye, search)) return { x, z };
    }
    return null;
}
