// @vitest-environment node
import { expect, it } from "vitest";
import { FarmItem } from "../../src/farm/items";
import { VillagerJob } from "../../src/farm/jobs";
import { FarmMap } from "../../src/farm/maps";
import { createEmptySavedJob } from "../../src/farm/save";
import { heldVisitsLandVersion } from "../../src/farm/saves/migrations";
import { findLandOwner, loadFarmWorld, readRecord } from "./farmyard";
import { createEmptySavedMap, readFreshRecord, readLand } from "./landYard";

it("loads a land saved with visits a settle held and weed holes with each visit paid and no hole kept", () => {
    const record = readFreshRecord();
    const owner = findLandOwner(record) ?? expect.unreachable("no land");
    owner.version = heldVisitsLandVersion - 1;
    const land = owner.state as Record<string, unknown> & {
        maps: Record<string, unknown>;
    };
    land.maps[FarmMap.Village] = {
        ...createEmptySavedMap(),
        jobs: {
            [VillagerJob.Bakery]: {
                ...createEmptySavedJob(),
                working: true,
                crate: { [FarmItem.CornMuffin]: 1 },
            },
        },
    };
    land.maps[FarmMap.Farm] = { ...createEmptySavedMap(), holes: ["1,2"] };
    land.heldVisits = [
        {
            job: VillagerJob.Fields,
            item: FarmItem.CornMuffin,
            countedSeconds: 1_000_000,
            day: 0,
            isCurrent: true,
        },
        {
            job: VillagerJob.Woodlot,
            item: null,
            countedSeconds: 1_000_000,
            day: 0,
            isCurrent: true,
        },
    ];

    const { world, session } = loadFarmWorld(record);
    const loaded = readLand(readRecord(session));
    world.destroy();

    expect(loaded).not.toHaveProperty("heldVisits");
    //  The muffin a visit took goes back to the crate, for live play or
    //  the next settle to sell, and the empty crate's miss settles its
    //  customer's visit.
    expect(
        loaded.maps[FarmMap.Village]?.jobs[VillagerJob.Bakery]?.crate,
    ).toEqual({ [FarmItem.CornMuffin]: 2 });
    expect(loaded.customers[VillagerJob.Woodlot]).toMatchObject({ day: 0 });
    expect(loaded.customers[VillagerJob.Fields]).toBeUndefined();
    expect(loaded.maps[FarmMap.Farm]).not.toHaveProperty("holes");
});
