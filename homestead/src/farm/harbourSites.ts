import type { World } from "@spawnite/engine/core";
import { BuildStageTrait, ResidenceTrait } from "../kits/diorama-village";
import { findCraftStreet } from "./craftStreet";
import { findHillHouse, findHillSite, HillHouse, hillHouseRules } from "./hill";
import { readKeptMap } from "./keptLand";
import { FarmMap, FarmMapTrait } from "./maps";
import { findQuay } from "./quay";
import { readPlaceKey } from "./villagePatches";

//  The harbour's sites as the guide and its lessons read them from any
//  map: the quay, the hill's bridge, each hill house and the craft
//  street, each by its own entity where the harbour stands, and else by
//  the harbour's kept land.

/** Whether the player stands on the harbour. */
export const isOnHarbour = (world: World) =>
    world.get(FarmMapTrait)?.map === FarmMap.Harbour;

/** The harbour's land as the world keeps it while the player is away. */
const readKeptHarbour = (world: World) => readKeptMap(world, FarmMap.Harbour);

/** The stages the quay's site stands raised by. */
export const readQuayStage = (world: World) =>
    isOnHarbour(world)
        ? (findQuay(world)?.get(BuildStageTrait)?.stage ?? 0)
        : (readKeptHarbour(world)?.quay?.stage ?? 0);

/** The stages the hill's site stands raised by. */
export const readHillStage = (world: World) =>
    isOnHarbour(world)
        ? (findHillSite(world)?.get(BuildStageTrait)?.stage ?? 0)
        : (readKeptHarbour(world)?.hill?.stage ?? 0);

/** The stages the craft street's site stands raised by. */
export const readCraftStreetStage = (world: World) =>
    isOnHarbour(world)
        ? (findCraftStreet(world)?.get(BuildStageTrait)?.stage ?? 0)
        : (readKeptHarbour(world)?.craftStreet?.stage ?? 0);

/** The place a hill house keeps in the harbour's land. */
const readHillPlace = (house: HillHouse) => {
    const [x, , z] = hillHouseRules[house].position;
    return readPlaceKey(x, z);
};

/** The stages `house`'s repair stands raised by. */
export function readHillHouseStage(world: World, house: HillHouse) {
    if (isOnHarbour(world))
        return findHillHouse(world, house)?.get(BuildStageTrait)?.stage ?? 0;
    const at = readHillPlace(house);
    return (
        readKeptHarbour(world)?.houses.find((saved) => saved.at === at)
            ?.stage ?? 0
    );
}

/** Whether `house`'s villager lives in it. */
export function isHillHouseLivedIn(world: World, house: HillHouse) {
    if (isOnHarbour(world))
        return !!findHillHouse(world, house)?.get(ResidenceTrait)?.occupied;
    return !!readKeptHarbour(world)?.residents.includes(readHillPlace(house));
}

/** The first hill house in the guide's order whose repair waits, with
 *  the stage it stands at: where the harbour stands, its house; from
 *  another map, as the harbour's kept land holds its repair. None once
 *  all three stand whole. */
export function findNextHillRepair(world: World) {
    for (const house of Object.values(HillHouse)) {
        const stage = readHillHouseStage(world, house);
        if (stage < hillHouseRules[house].buildStages)
            return { house, home: findHillHouse(world, house), stage };
    }
    return undefined;
}
