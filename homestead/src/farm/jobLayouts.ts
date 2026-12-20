import type { Position } from "@spawnite/engine";
import {
    bakeryPosition,
    cratePosition,
    millPosition,
} from "../maps/farmPlaces";
import { harbourPlaces } from "../maps/harbourPlaces";
import { workingsCratePlace } from "../maps/mineInsidePlaces";
import { villagePlaces } from "../maps/villagePlaces";
import { jobPlaces } from "./days";
import { handName } from "./farmJob";
import { HillHouse, hillHouseRules } from "./hill";
import { mineInsideStand } from "./mineInside";
import { houseRules, placeHouseDoorStep, type HouseRules } from "./houses";
import { minBagSlots, VillagerJob, type PlotSize } from "./jobs";
import { LarderKind } from "./larder";
import { FarmMap } from "./maps";
import { foundryStallGoods, plotColumns, plotRows } from "./plot";
import { readPlaceKey } from "./villagePatches";
import { woodlotPosition, woodlotSpots } from "./woodlot";
import { bakery, mill, villageBakery } from "./workshops";

//  Anno keeps a building's site in the island's layout and its stock in
//  its record. A kept map's record keeps what play changes, the goods,
//  the stages and the marks, and this table what the map fixes: where
//  each station stands, each plot's size, which gatherables are woodlot
//  spots and each job's villager. It reads the same places the scenes
//  stand their pieces at, and a test compares it with a mounted scene.

/** A job's villager as the map fixes them: the key that seeds their
 *  hours, their name, and their home's door step, or null for a villager
 *  with a day, whose post is their job's place. */
export interface JobVillagerLayout {
    key: string;
    home: Position | null;
    /** The place key of the house the villager lives in, which the
     *  record's residents name once they move in, or null for one whose
     *  record says only whether they hold the job. */
    residence: string | null;
    /** The slots of the villager's bag, which `readJobBagSlots` reads
     *  from the job's goods, where a kept run asks its room: the
     *  harbour's, whose goods are the stall's. Null elsewhere. */
    bagSlots: number | null;
}

/** What one map fixes that a kept map's run reads and its record does
 *  not keep. */
export interface JobLayout {
    crates: Partial<Record<VillagerJob, Position>>;
    larders: Partial<Record<LarderKind, Position>>;
    /** Each workshop's place, by the recipe it makes. */
    workshops: Readonly<Record<string, Position>>;
    /** Every plot's size on the map. */
    plotSize: PlotSize;
    /** The place keys of the gatherables that are woodlot spots. */
    spotKeys: ReadonlySet<string>;
    /** The place key of each node of the mine's inside, by its spot's
     *  id, which the record keeps its job's mark under. */
    sources: ReadonlyMap<string, string>;
    villagers: Partial<Record<VillagerJob, JobVillagerLayout>>;
    /** The produce stall's till and the pier's berth, on the harbour. */
    till: Position | null;
    berth: Position | null;
}

/** The job villagers of the houses `rules` names, each in their house. */
function readHouseVillagers(
    rules: Readonly<Record<string, HouseRules>>,
    bagSlots: number | null,
) {
    const villagers: Partial<Record<VillagerJob, JobVillagerLayout>> = {};
    for (const house of Object.values(rules))
        if (house.job)
            villagers[house.job] = {
                key: house.villager,
                home: jobPlaces[house.job] ? null : placeHouseDoorStep(house),
                residence: readPlaceKey(house.position[0], house.position[2]),
                bagSlots,
            };
    return villagers;
}

let layouts: Partial<Record<FarmMap, JobLayout>> | undefined;

/** `map`'s layout, or undefined for a map with no job. Made at the
 *  first read, since the houses' and the woodlot's rules import what
 *  imports the job's port. */
export function readJobLayout(map: FarmMap): JobLayout | undefined {
    const plotSize: PlotSize = { columns: plotColumns, rows: plotRows };
    layouts ??= {
        [FarmMap.Farm]: {
            crates: { [VillagerJob.Farm]: cratePosition },
            larders: {},
            workshops: {
                [mill.name]: millPosition,
                [bakery.name]: bakeryPosition,
            },
            plotSize,
            spotKeys: new Set(),
            sources: new Map(),
            villagers: {
                [VillagerJob.Farm]: {
                    key: handName,
                    home: null,
                    residence: null,
                    bagSlots: null,
                },
            },
            till: null,
            berth: null,
        },
        [FarmMap.Village]: {
            crates: villagePlaces.crates,
            larders: { [LarderKind.Bakery]: villagePlaces.larder },
            workshops: { [villageBakery.name]: villagePlaces.bakery },
            plotSize,
            spotKeys: new Set(
                woodlotSpots.map(({ x, z }) =>
                    readPlaceKey(
                        woodlotPosition[0] + x,
                        woodlotPosition[2] + z,
                    ),
                ),
            ),
            sources: new Map(),
            villagers: readHouseVillagers(houseRules, null),
            till: null,
            berth: null,
        },
        [FarmMap.Harbour]: {
            crates: {},
            larders: { [LarderKind.Store]: harbourPlaces.store },
            workshops: {},
            plotSize,
            spotKeys: new Set(),
            sources: new Map(),
            villagers: readHouseVillagers(
                hillHouseRules,
                //  Both harbour jobs carry the stall's goods and no other,
                //  the ores among them once the foundry opens.
                Math.max(minBagSlots, foundryStallGoods.length),
            ),
            till: harbourPlaces.produceTill,
            berth: harbourPlaces.berth,
        },
        [FarmMap.MineInside]: {
            crates: {
                [VillagerJob.Mine]: workingsCratePlace,
            },
            larders: {},
            workshops: {},
            plotSize,
            spotKeys: new Set(),
            sources: new Map(
                mineInsideStand.flatMap(({ id, position: [x, , z] }) =>
                    id ? [[id, readPlaceKey(x, z)] as const] : [],
                ),
            ),
            villagers: {
                [VillagerJob.Mine]: {
                    key: hillHouseRules[HillHouse.Carter].villager,
                    home: null,
                    //  Her house stands on the harbour, whose record
                    //  keeps its residents, so the inside's keeps only
                    //  whether she holds the job.
                    residence: null,
                    //  Her three goods, a slot each.
                    bagSlots: minBagSlots,
                },
            },
            till: null,
            berth: null,
        },
    };
    return layouts[map];
}
