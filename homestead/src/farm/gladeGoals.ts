import {
    defineTrait,
    readEvents,
    setTrait,
    type AuthoritativeStep,
    type World,
} from "@spawnite/engine";
import {
    GatherableDepletedEvent,
    GatherableKind,
    GatherableTrait,
} from "../kits/diorama-village";
import { FarmMap, FarmMapTrait } from "./maps";

//  The facts the glade's goals read, the axe's and the oaks', apart from
//  the views that draw them, so the guide reads them with no cycle back
//  through its own looks. The sword's lives in benchWeapons.ts.

/** The glade's stump, which a press pulls the axe out of. */
export const AxeStumpTrait = defineTrait("axeStump");

/** Whether the player has pulled the glade's axe out of its stump. On the
 *  world rather than the stump, so the stump stays bare when its scene
 *  mounts again, and a new farm sets it back. */
export const AxePulledTrait = defineTrait("axePulled", { isPulled: false });

/** The glade's oaks the player fells before the workbench's goal. */
export const gladeOaksToFell = 2;

/** On the world: the oaks felled on the glade so far, counted at each
 *  last swing, so an oak that regrows keeps its count. */
export const FelledOaksTrait = defineTrait("felledOaks", { count: 0 });

/** Whether the player stands on the glade. */
export const isOnGlade = (world: World) =>
    world.get(FarmMapTrait)?.map === FarmMap.Glade;

/** The glade's oaks felled so far. */
export const readFelledOaks = (world: World) =>
    world.get(FelledOaksTrait)?.count ?? 0;

/** Counts each glade oak the last swing fells. */
export function countGladeFells(step: AuthoritativeStep) {
    const { world } = step;
    //  Read on every map, so a new farm's glade starts from its own events.
    const depleted = readEvents(step, GatherableDepletedEvent);
    if (!isOnGlade(world)) return;
    for (const { entity } of depleted) {
        if (entity?.get(GatherableTrait)?.kind !== GatherableKind.Tree)
            continue;
        setTrait(step, world, FelledOaksTrait, {
            count: readFelledOaks(world) + 1,
        });
    }
}
