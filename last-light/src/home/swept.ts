import {
    createQuery,
    readEach,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import { HomeFadeTrait } from "./traits";

//  Whether a lantern's home is out for the night, in a module of its own
//  that the lantern's bench reads without the sweep's whole system. The
//  night's module reaches the bench's through its lamps, so this one does
//  not import it: the sweep's module, which does, hands it the night's
//  reader as it loads.

const fades = createQuery(HomeFadeTrait);

/** Whether a running night holds `lantern`'s home. Until the sweep's
 *  module hands over the night's own reader, it reads a standing sweep
 *  that has not started back. */
let readNightHolds = (world: World, lantern: Entity) => {
    let isHeld = false;
    readEach(world, fades, ([fade]) => {
        if (fade.lantern === lantern && fade.backAtSeconds < 0) isHeld = true;
    });
    return isHeld;
};

/** Sets how a running night is read for the bench, from the night itself,
 *  so the step that rings a bell or ends a night answers alike wherever
 *  its rules run beside the sweep's. */
export function setHomeNightReader(
    read: (world: World, lantern: Entity) => boolean,
) {
    readNightHolds = read;
}

/** Whether `lantern`'s home is out for its night, from its bell to the
 *  night's end: the home's bench, the lantern's own, makes nothing
 *  meanwhile. A craft reads only the bag, which is back at the night's
 *  end, so the bench opens then, while the edge still runs back. */
export function isHomeBenchClosedForNight(
    world: World,
    lantern: Entity,
): boolean {
    return readNightHolds(world, lantern);
}
