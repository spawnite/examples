import type { JobOutlet, VillagerJob } from "./jobs";
import type { JobLand } from "./jobs/land";
import { countStacked } from "./tally";
import { readCrateRules } from "./upgrades";

//  The job's port is a type alone here: the farm's job loads this
//  outlet, and the port's backings load the maps' layouts, which load
//  the houses and the hill back.

/** The units `job`'s crate on `land` has room for under `room`, its
 *  first room as the cooper's crates raise it: none where it is full or
 *  none stands. */
export function readLandCrateRoom(
    land: JobLand,
    job: VillagerJob,
    room: number,
) {
    const goods = land.readCrateGoods(job);
    if (!goods) return 0;
    let units = 0;
    for (const count of Object.values(goods)) units += count ?? 0;
    return Math.max(0, readCrateRules(land.world, room) - units);
}

/** `job`'s crate as its outlet, holding `crateRoom` units. */
export function defineCrateOutlet(
    job: VillagerJob,
    crateRoom: number,
): JobOutlet {
    return {
        crateRoom,
        readRoom: (land) => readLandCrateRoom(land, job, crateRoom),
        land: (step, land, { item, count, run }) => {
            if (!land.readCrateGoods(job)) return 0;
            land.addCrateGoods(step, job, { [item]: count });
            countStacked(run, { job, item, count });
            return count;
        },
    };
}
