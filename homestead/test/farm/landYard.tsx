import type { SavedLand, SavedMapLand } from "../../src/farm/save";
import { findLandOwner, loadFarmWorld, readRecord } from "./farmyard";

//  Land records for tests that write a farm's record by hand: the land a
//  record holds, an empty map's part and a new farm's record.

/** The land a record holds. */
export function readLand(record: unknown) {
    const land = findLandOwner(record)?.state;
    if (!land) throw new Error("the record keeps no land");
    return land as SavedLand;
}

/** A saved map with no work, construction or progress on it. */
export function createEmptySavedMap(): SavedMapLand {
    return {
        cleared: [],
        open: [],
        plots: [],
        workshops: [],
        boards: [],
        residents: [],
        gatherables: [],
        barns: [],
        orchards: [],
        larders: [],
        houses: [],
        jobs: {},
        awaySeconds: 0,
        leftOnDay: 0,
        settledSeconds: 0,
        report: { stacked: {}, earned: {}, coins: 0 },
        pinned: {},
    };
}

/** The record a new farm writes before its first step. */
export function readFreshRecord() {
    const { world, session } = loadFarmWorld(null);
    const record = readRecord(session);
    world.destroy();
    return record;
}
