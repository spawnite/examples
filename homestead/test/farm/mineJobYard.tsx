import { requireAuthority, type Entity } from "@spawnite/engine/core";
import { GatherableTrait } from "../../src/kits/diorama-village";
import { FarmItem } from "../../src/farm/items";
import { JobCrateTrait, JobHeldTrait, VillagerJob } from "../../src/farm/jobs";
import { findNodeSpot, workingsNodes } from "../../src/farm/mineInside";
import { findJobCrate } from "./farmyard";
import { type MineYard } from "./mineYard";
import { setTrait } from "../writes";

//  Isla's job in the copper workings, as the mine inside's design hires
//  her.

/** Every good in her crate, together. */
export const countCrate = (yard: Parameters<typeof findJobCrate>[0]) => {
    let units = 0;
    for (const count of Object.values(
        findJobCrate(yard, VillagerJob.Mine).get(JobCrateTrait)?.goods ?? {},
    ))
        units += count ?? 0;
    return units;
};

/** Sets her crate's goods. */
export const fillCrate = (
    yard: MineYard,
    goods: Partial<Record<FarmItem, number>>,
) =>
    setTrait(
        requireAuthority(yard.farm.world),
        findJobCrate(yard, VillagerJob.Mine),
        JobCrateTrait,
        { goods },
    );

const workingsSpotIds = new Set(workingsNodes.map(({ spot }) => spot.id));

/** The workings' seams and boulders where the yard stands. */
export const findWorkingsNodes = ({ farm }: MineYard) =>
    farm.world
        .query(GatherableTrait)
        .filter((node: Entity) =>
            workingsSpotIds.has(findNodeSpot(farm.world, node) ?? ""),
        );

/** The sources she holds a swing at. */
export const findHeld = (yard: MineYard) =>
    findWorkingsNodes(yard).filter(
        (node) => node.get(JobHeldTrait)?.job === VillagerJob.Mine,
    );
