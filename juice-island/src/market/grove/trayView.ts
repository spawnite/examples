import type { GroundSurface, InstancePlacement } from "@spawnite/engine";
import { addPlacement, type Scatter } from "../../views/scatter";
import { plateau } from "../../land/layout";
import { trees } from "../goods";
import { findTrayMiddle, trayReach } from "./trayModel";

const middles = trees.map(({ site }) => findTrayMiddle(site));

// The market camera looks down at 40 degrees, so a metre of height covers
// this much ground behind it.
const coverPerMetre = 1 / Math.tan((40 * Math.PI) / 180);
// A plant or a stone a metre across: how far it spreads, and the height
// that covers as much as its back leaves do, which lean away.
const spread = 0.6;
const solidHeight = 0.95;

/** Whether a plant or a stone on the shore stands between the market
 * camera and a tray. */
export function hidesTray(
    model: string,
    { position: [x, y, z], scale = 1 }: InstancePlacement,
) {
    // A palm is bare below its crown.
    if (model.startsWith("palm")) return false;
    const [across, up] = typeof scale === "number" ? [scale, scale] : scale;
    const covered = z - (y + up * solidHeight - plateau) * coverPerMetre;
    return middles.some(
        ([middleX, middleZ]) =>
            Math.abs(x - middleX) < trayReach + across * spread &&
            covered < middleZ + trayReach &&
            z > middleZ - trayReach,
    );
}

const step = 0.1;
const furthest = 2.6;
// Nothing grows on the wet sand.
const dry = 0.12;

/** The shore's dressing with whatever hid a tray moved down the beach
 * until the tray shows, or left out where the beach ends first. */
export function clearTrayView(
    scatter: Scatter,
    ground: Pick<GroundSurface, "readHeightAt">,
): Scatter {
    const cleared: Scatter = new Map();
    for (const [model, placements] of scatter)
        for (const placement of placements) {
            const [x, y, z] = placement.position;
            const sunk = y - ground.readHeightAt({ x, z });
            let moved = placement;
            for (
                let along = step;
                hidesTray(model, moved) && along < furthest;
                along += step
            ) {
                const height = ground.readHeightAt({ x, z: z + along });
                if (height < dry) break;
                moved = {
                    ...placement,
                    position: [x, height + sunk, z + along],
                };
            }
            if (!hidesTray(model, moved)) addPlacement(cleared, model, moved);
        }
    return cleared;
}
