import { jobHours } from "../../src/farm/days";
import { houseRules, VillageHouse } from "../../src/farm/houses";
import { VillagerJob } from "../../src/farm/jobs";
import { FarmMap } from "../../src/farm/maps";
import { createEmptySavedJob } from "../../src/farm/save";
import { readPlaceKey } from "../../src/farm/villagePatches";
import { breadPudding, villageBakery } from "../../src/farm/workshops";
import { villagePlaces } from "../../src/maps/villagePlaces";
import { createEmptySavedMap, readFreshRecord, readLand } from "./landYard";

/** A village save made just after Elsie puts her last batch in the oven. */
export function writeBakeInProgress() {
    const record = readFreshRecord();
    const land = readLand(record);
    const {
        position: [homeX, , homeZ],
        buildStages,
    } = houseRules[VillageHouse.Baker];
    const home = readPlaceKey(homeX, homeZ);
    const [ovenX, , ovenZ] = villagePlaces.bakery;
    const oven = readPlaceKey(ovenX, ovenZ);
    //  A farm of no step keeps no moment, and this one was played.
    land.savedAtSeconds = 1_800_000_000;
    land.map = FarmMap.Village;
    land.opened = [FarmMap.Village];
    land.hour = jobHours.afterNoon + 0.5;
    land.maps[FarmMap.Village] = {
        ...createEmptySavedMap(),
        houses: [{ at: home, stage: buildStages }],
        residents: [home],
        workshops: [
            {
                at: oven,
                stage: villageBakery.buildStages,
                state: "working",
                units: villageBakery.most,
                waitedSeconds: 0.5,
                good: breadPudding.name,
            },
        ],
        jobs: {
            [VillagerJob.Bakery]: {
                ...createEmptySavedJob(),
                working: true,
                held: [oven],
            },
        },
    };
    return record;
}
