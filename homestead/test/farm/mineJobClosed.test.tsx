// @vitest-environment node
import {
    readGameSeconds,
    removeTrait,
    requireAuthority,
    setTrait,
    stepSeconds,
    findTimeOfDay,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import { describe, expect } from "vitest";
import { GatherableTrait } from "../../src/kits/diorama-village";
import { farmDaySeconds } from "../../src/farm/closedTime";
import { readKeptMap } from "../../src/farm/keptLand";
import { mineInsidePlaces } from "../../src/maps/mineInsidePlaces";
import { FarmMap } from "../../src/farm/maps";
import { JobHeldTrait, VillagerJob } from "../../src/farm/jobs";
import {
    findNodeSpot,
    findSpotNode,
    MineNode,
    mineNodeRules,
} from "../../src/farm/mineInside";
import { setClock } from "./harbourYard";
import { weatherRules } from "../../src/farm/weather";
import { MineRoom } from "../../src/farm/mineRooms";
import {
    closeSaveFor,
    it,
    standAt,
    openResumedFarm,
    readRecord,
} from "./farmyard";
import { followSwitch, standing } from "./mineYard";
import { openPreparedMiner } from "./minerYard";
import { findWorkingsNodes } from "./mineJobYard";

/** Seconds of a farm hour. */
const hourSeconds = farmDaySeconds / 24;

/** The workings left for the mountainside half an hour before her
 *  shift ends, every source spent as she was left, so the first is back
 *  in the night and her labour starts with her next shift; the save
 *  read there, and its hour. Past the first rain's day, whose spell would
 *  end a closed time at the wake. */
async function leaveSpentWorkings(
    scene: Parameters<typeof openPreparedMiner>[0],
) {
    const yard = await openPreparedMiner(scene, 20.5);
    setClock(yard, weatherRules.firstRainDay + 1, 20.5);
    const { world } = yard.farm;
    const authority = requireAuthority(world);
    const now = readGameSeconds(world);
    for (const node of findWorkingsNodes(yard)) {
        if (node.has(JobHeldTrait)) removeTrait(authority, node, JobHeldTrait);
        setTrait(authority, node, GatherableTrait, {
            state: "depleted",
            hits: 0,
            waitStartAtSeconds: now,
            waitHeldAtSeconds: null,
        });
    }
    await standAt(
        yard,
        standing(mineInsidePlaces.rooms[MineRoom.Workings].door),
    );
    const outside = await followSwitch(scene, yard);
    const hour = findTimeOfDay(outside.farm.world) ?? 0;
    const record = readRecord(outside.session);
    await outside.farm.unmount();
    return { record, hour };
}

/** Every good her kept crate holds on `world`. */
function countKeptCrate(world: World) {
    let units = 0;
    for (const count of Object.values(
        readKeptMap(world, FarmMap.MineInside)?.jobs[VillagerJob.Mine]?.crate ??
            {},
    ))
        units += count ?? 0;
    return units;
}

describe("Isla's cart through a run", () => {
    it("starts her labour as her first source is back, overnight, and lands a load by mid-morning", async ({
        scene,
    }) => {
        const { record, hour } = await leaveSpentWorkings(scene);
        //  Closed to ten the next morning: a load's labour from half past
        //  six, about 141 s, lands by then, where labour or a wait placed
        //  from her leaving lands later.
        closeSaveFor(record, (24 - hour + 10) * hourSeconds);
        const loaded = await openResumedFarm(scene, record);
        stepSeconds(loaded.farm, 0.5);
        expect(countKeptCrate(loaded.farm.world)).toBeGreaterThan(0);
        await loaded.farm.unmount();
    }, 60_000);

    it("keeps her labour's start through a save made while her load waits on it", async ({
        scene,
    }) => {
        const { record, hour } = await leaveSpentWorkings(scene);
        //  Closed into the night: the load settles to the wake and leaves
        //  her load waiting for her shift at half past six.
        closeSaveFor(record, (24 - hour + 1) * hourSeconds);
        const night = await openResumedFarm(scene, record);
        stepSeconds(night.farm, 0.5);
        expect(
            readKeptMap(night.farm.world, FarmMap.MineInside)?.jobs[
                VillagerJob.Mine
            ]?.run?.batch,
        ).toBeTruthy();
        const morning = readRecord(night.session);
        const wake = findTimeOfDay(night.farm.world) ?? 0;
        await night.farm.unmount();
        //  Closed again to nine: her load, its labour from half past six,
        //  lands near twenty past nine; one placed from her leaving lands
        //  before nine.
        closeSaveFor(morning, (9 - wake) * hourSeconds);
        const loaded = await openResumedFarm(scene, morning);
        stepSeconds(loaded.farm, 0.5);
        expect(countKeptCrate(loaded.farm.world)).toBe(0);
        await loaded.farm.unmount();
    }, 60_000);

    it("does no work before her one source is back, when it comes back past her shift's end", async ({
        scene,
    }) => {
        const yard = await openPreparedMiner(scene, 19.5);
        setClock(yard, weatherRules.firstRainDay + 1, 19.5);
        const { world } = yard.farm;
        const authority = requireAuthority(world);
        const now = readGameSeconds(world);
        let boulder: Entity | undefined;
        for (const node of findWorkingsNodes(yard)) {
            if (node.has(JobHeldTrait))
                removeTrait(authority, node, JobHeldTrait);
            const kind = findSpotNode(findNodeSpot(world, node) ?? "");
            if (!boulder && kind === MineNode.Boulder) {
                boulder = node;
                //  Her shift ends in 75 seconds. A newly depleted boulder
                //  needs both timers before she can work it.
                const { depletedSeconds, regrowSeconds } = mineNodeRules[kind];
                expect(depletedSeconds + regrowSeconds).toBeGreaterThan(75);
                setTrait(authority, node, GatherableTrait, {
                    state: "depleted",
                    hits: 0,
                    waitStartAtSeconds: now,
                    waitHeldAtSeconds: null,
                });
                continue;
            }
            //  Every other source the player's.
            setTrait(authority, node, GatherableTrait, {
                state: "whole",
                hits: 1,
                waitStartAtSeconds: null,
                waitHeldAtSeconds: null,
            });
        }
        expect(boulder).toBeDefined();
        //  Left for the mountainside, the game closed to half past seven
        //  the next morning, an hour of her shift that holds one source,
        //  short of a load: the load settles the workings over their kept
        //  record.
        await standAt(
            yard,
            standing(mineInsidePlaces.rooms[MineRoom.Workings].door),
        );
        const outside = await followSwitch(scene, yard);
        const record = readRecord(outside.session);
        await outside.farm.unmount();
        closeSaveFor(record, 12 * hourSeconds);
        const loaded = await openResumedFarm(scene, record);
        stepSeconds(loaded.farm, 0.5);
        const workings = readKeptMap(loaded.farm.world, FarmMap.MineInside);
        expect(workings?.jobs[VillagerJob.Mine]?.crate).toEqual({});
        const hour = findTimeOfDay(loaded.farm.world);
        expect(hour).toBeGreaterThanOrEqual(7.5);
        expect(hour).toBeLessThan(8);
        await loaded.farm.unmount();
    }, 60_000);
});
