import { useAuthorityEffect, useWorld } from "@spawnite/engine";
import { putKeptHourBack } from "./save";

//  The Landscape opens its clock on the map file's hour, which beats the
//  scene's own, and each villager stands at its stop by the clock as it
//  mounts. So the hour a load or the road kept goes on the clock first,
//  in this effect, which runs before every later sibling's: no villager
//  stands at the map's hour and then walks a live change of stop.
/** Puts the hour a load or the road kept on the map's clock as the scene
 *  mounts, before its villagers. Stands first among the Landscape's
 *  children. */
export function KeptHour() {
    const world = useWorld();
    useAuthorityEffect(
        (authority) => putKeptHourBack(authority, world),
        [world],
    );
    return null;
}
