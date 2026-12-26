// @vitest-environment node
import { expect } from "vitest";
import type { Scene } from "@spawnite/engine/testing";
import {
    addOrSetTrait,
    DayClockTrait,
    readGameSeconds,
    requireAuthority,
    setTimeOfDay,
    stepSeconds,
} from "@spawnite/engine/core";
import { GatherableTrait, TreeGrowth } from "../../src/kits/diorama-village";
import { jobHours } from "../../src/farm/days";
import { VillageHouse } from "../../src/farm/houses";
import { FarmItem } from "../../src/farm/items";
import { JobHeldTrait, VillagerJob } from "../../src/farm/jobs";
import { FarmMap } from "../../src/farm/maps";
import { ArrivalReportTrait } from "../../src/farm/arrival";
import { woodlotPosition, woodlotTree } from "../../src/farm/woodlot";
import { woodlotRules } from "../../src/farm/woodlotJob";
import { Village } from "../../src/scenes/Village";
import {
    farmRoadPosition,
    it,
    leaveEarlier,
    openSavedFarm,
    spendAwayFrom,
    repairHouse,
    shakeWith,
    travel,
    villageRoadPosition,
    writePatchOpen,
} from "./farmyard";
import {
    awayPosition,
    findSpots,
    isHis,
    openWoodlotVillage,
    plantEverySpot,
    readCrate,
} from "./woodlotYard";
import { setTrait } from "../writes";

it("runs the woodlot on while the player is on the farm, within the crate's room, the card counting it by his job", async ({
    scene,
}) => {
    const first = await openSavedFarm(scene, null, Village);
    await openWoodlotVillage(first);
    plantEverySpot(first);
    const farm = await travel(scene, first, villageRoadPosition);
    const day = farm.farm.world.queryFirst(DayClockTrait)?.get(DayClockTrait);
    if (!day) throw new Error("no day clock");
    //  Two days away hold more of his hours than the crate's room takes,
    //  whatever the hour the player comes back at.
    leaveEarlier(farm, FarmMap.Village, 2 * day.dayLengthSeconds);

    const back = await travel(scene, farm, farmRoadPosition);
    stepSeconds(back.farm, 0.5);

    const goods = readCrate(back);
    expect((goods[FarmItem.Wood] ?? 0) + (goods[FarmItem.TreeSeed] ?? 0)).toBe(
        woodlotRules.crateRoom,
    );
    expect(goods[FarmItem.TreeSeed]).toBeGreaterThan(0);
    expect(
        back.farm.world.get(ArrivalReportTrait)?.run.stacked[
            VillagerJob.Woodlot
        ],
    ).toEqual(goods);
}, 180_000);

it("stacks each fell's wood and seed together through a long time away", async ({
    scene,
}) => {
    const first = await openSavedFarm(scene, null, Village);
    await openWoodlotVillage(first);
    plantEverySpot(first);
    const farm = await travel(scene, first, villageRoadPosition);
    //  Far past the crate's filling: the run counts no fell beyond it.
    leaveEarlier(farm, FarmMap.Village, 1e12);

    const back = await travel(scene, farm, farmRoadPosition);
    stepSeconds(back.farm, 0.5);

    const goods = readCrate(back);
    expect((goods[FarmItem.Wood] ?? 0) + (goods[FarmItem.TreeSeed] ?? 0)).toBe(
        woodlotRules.crateRoom,
    );
    //  Three wood to each seed, as a fell gives 1.5 and drops one half
    //  the time.
    expect(goods[FarmItem.TreeSeed]).toBe(woodlotRules.crateRoom / 4);
}, 180_000);

it("stacks a seed in four of his goods through a long time away though he works one spot alone", async ({
    scene,
}) => {
    const first = await openSavedFarm(scene, null, Village);
    await writePatchOpen(first, woodlotPosition);
    const authority = requireAuthority(first.farm.world);
    //  Five trees of the player's standing grown, which he leaves alone.
    for (const spot of findSpots(first).slice(1))
        setTrait(authority, spot, GatherableTrait, {
            state: "whole",
            waitStartAtSeconds: null,
            waitHeldAtSeconds: null,
        });
    const woodcutter = await repairHouse(first, VillageHouse.Woodcutter);
    if (!woodcutter) throw new Error("the woodcutter did not move in");
    await shakeWith(first, woodcutter, awayPosition);

    const back = await spendAwayFrom(scene, first, {
        map: FarmMap.Village,
        seconds: 1e12,
    });

    //  A fell's 1.5 wood and half a seed, summed over the rounds: each
    //  round's own sums, rounded down, would give no seed at all.
    expect(readCrate(back)[FarmItem.TreeSeed]).toBe(woodlotRules.crateRoom / 4);
}, 180_000);

it("leaves every spot he worked felled after a time away, none of his trees standing for a second fell", async ({
    scene,
}) => {
    const first = await openSavedFarm(scene, null, Village);
    await openWoodlotVillage(first);
    plantEverySpot(first);
    const back = await spendAwayFrom(scene, first, {
        map: FarmMap.Village,
        seconds: 1e12,
    });

    const spots = findSpots(back);
    expect(spots.length).toBeGreaterThan(0);
    for (const spot of spots) {
        expect(isHis(spot)).toBe(false);
        expect(["empty", "felled"]).toContain(spot.get(GatherableTrait)?.state);
    }
}, 180_000);

/** What `leaveTreesFor` takes: the spots that stand empty rather than
 *  grow, the seconds each tree has left to grow as the player leaves, the
 *  seconds after his shift opens the player leaves at, before it where
 *  negative, and the seconds away. */
interface TreesAwayOptions {
    emptySpots: number;
    growLeftSeconds: number;
    leftAtSeconds: number;
    seconds: number;
}

/** Every spot of the lot but the first `emptySpots` grows his young tree
 *  with `growLeftSeconds` to go, or stands whole with none, then the
 *  player spends `seconds` away from the village. */
async function leaveTreesFor(
    scene: Scene,
    { emptySpots, growLeftSeconds, leftAtSeconds, seconds }: TreesAwayOptions,
) {
    const first = await openSavedFarm(scene, null, Village);
    await openWoodlotVillage(first);
    const { world } = first.farm;
    const authority = requireAuthority(world);
    const { growSeconds } = woodlotTree.plant;
    const young = growSeconds[TreeGrowth.Young];
    //  A sapling where its growth left runs past the young stage.
    const isSapling = growLeftSeconds > young;
    const stage = isSapling ? growSeconds[TreeGrowth.Sapling] + young : young;
    for (const spot of findSpots(first).slice(emptySpots)) {
        setTrait(authority, spot, GatherableTrait, {
            state:
                growLeftSeconds <= 0
                    ? "whole"
                    : isSapling
                      ? "sapling"
                      : "young",
            waitStartAtSeconds:
                readGameSeconds(world) - (stage - growLeftSeconds),
            waitHeldAtSeconds: null,
        });
        addOrSetTrait(authority, spot, JobHeldTrait, {
            job: VillagerJob.Woodlot,
        });
    }
    const day = world.queryFirst(DayClockTrait)?.get(DayClockTrait);
    if (!day) throw new Error("no day clock");
    setTimeOfDay(
        authority,
        jobHours.start +
            ((leftAtSeconds + seconds) * 24) / day.dayLengthSeconds,
    );
    return await spendAwayFrom(scene, first, {
        map: FarmMap.Village,
        seconds,
    });
}

it("fells a tree of his nearly grown at the leaving within its growth left and his round of fells, after a short time away", async ({
    scene,
}) => {
    //  Inside his hours, and short of one tree's growth from a seed.
    const back = await leaveTreesFor(scene, {
        emptySpots: 0,
        growLeftSeconds: 2,
        leftAtSeconds: 60,
        seconds: 120,
    });

    expect(readCrate(back)[FarmItem.Wood] ?? 0).toBeGreaterThan(0);
    for (const spot of findSpots(back)) expect(isHis(spot)).toBe(false);
}, 180_000);

it("fells his nearly grown trees after a short time away though a spot of the lot stands empty", async ({
    scene,
}) => {
    const back = await leaveTreesFor(scene, {
        emptySpots: 1,
        growLeftSeconds: 2,
        leftAtSeconds: 60,
        seconds: 120,
    });

    expect(readCrate(back)[FarmItem.Wood] ?? 0).toBeGreaterThan(0);
    const [empty, ...grown] = findSpots(back);
    for (const spot of grown) expect(isHis(spot)).toBe(false);
    expect(empty?.get(GatherableTrait)?.state).toBe("empty");
}, 180_000);

it("fells trees of his that grew before his shift opened as soon as trees that stood grown", async ({
    scene,
}) => {
    //  Left 200 s before his shift opens, back 120 s into it: the trees
    //  growing finish 130 s after the leaving, before he starts, so the
    //  growth counts none of his shift.
    const away = { emptySpots: 0, leftAtSeconds: -200, seconds: 320 };
    const stood = await leaveTreesFor(scene, { ...away, growLeftSeconds: 0 });
    const stoodWood = readCrate(stood)[FarmItem.Wood] ?? 0;
    await stood.farm.unmount();
    const grew = await leaveTreesFor(scene, { ...away, growLeftSeconds: 130 });

    expect(stoodWood).toBeGreaterThan(0);
    expect(readCrate(grew)[FarmItem.Wood] ?? 0).toBe(stoodWood);
}, 300_000);
