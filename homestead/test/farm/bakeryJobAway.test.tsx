// @vitest-environment node
import { expect } from "vitest";
import { readStandingLand } from "../../src/farm/jobLand";
import {
    addTrait,
    findTimeOfDay,
    readGameSeconds,
    requireAuthority,
    setTrait,
    setTimeOfDay,
    stepSeconds,
    stepUntil,
    type AuthoritativeStep,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import { readKeptMap, writeKeptMap } from "../../src/farm/keptLand";
import { addItem, countItem } from "@spawnite/engine/inventory";
import type { Scene } from "@spawnite/engine/testing";
import {
    FieldAct,
    measureFieldAct,
    sleepBeats,
    WorkshopMachine,
    WorkshopTrait,
} from "../../src/kits/diorama-village";
import { ArrivalReportTrait } from "../../src/farm/arrival";
import { readLeavingCursor } from "../../src/farm/keptRun";
import { readFarmHours } from "../../src/farm/farmHours";
import { wakeHour } from "../../src/farm/sleep";
import {
    createEmptyNightRun,
    NightReportTrait,
    type NightRun,
} from "../../src/farm/tally";
import {
    advanceJob,
    createJobStepper,
    readJobWalks,
    runTimeline,
} from "../../src/farm/villagerJobs";
import { readDaySeconds } from "../../src/farm/workHours";
import { readBothLands, runInStep } from "./jobLandYard";
import { bakeryJob, bakeryRules } from "../../src/farm/bakeryJob";
import { jobHours } from "../../src/farm/days";
import { FarmItem } from "../../src/farm/items";
import { LarderKind } from "../../src/farm/larder";
import {
    JobHeldTrait,
    measureWalkWays,
    readWage,
    VillagerJob,
} from "../../src/farm/jobs";
import { FarmMap } from "../../src/farm/maps";
import { breadPudding, villageBakery } from "../../src/farm/workshops";
import { openVillageAsking } from "./fieldsYard";
import {
    closeSaveFor,
    compareFirstLanding,
    compareWaitedAndAway,
    findDoor,
    findWorkshop,
    give,
    it,
    standAtDoorAt,
    type Farmyard,
    leaveEarlier,
    openVillage,
    press,
    spendAwayFrom,
    standAt,
    standWorkshopBuilt,
    openResumedFarm,
    readRecord,
    travel,
    farmRoadPosition,
    villageRoadPosition,
} from "./farmyard";
import {
    bakerySide,
    bakeryPace,
    countBaked,
    crossBake,
    findBaker,
    openWorkingBakery,
    openBakeryVillage,
    puddingLarder,
    readBakerCrate,
    readLarder,
    stockCrate,
    stockLarder,
    stepUntilBaking,
} from "./bakeryYard";

//  The bakery through time the player spends away from it: on the road, at
//  the inn, or with the game closed. bakeryJob.test has her work as the
//  player watches.

//  From a batch nearly done, so waiting lands two in 70 s and the away
//  count must hold one. The extended file compares 240 s from no batch.
it("bakes about as much away from the village as waiting on it, within one batch, over 70 s", async ({
    scene,
}) => {
    const { waited, away } = await compareWaitedAndAway(scene, {
        ...bakeryPace,
        open: (each) => openAfternoonBakery(each, true),
        seconds: 70,
    });
    expect(waited).toBeGreaterThan(villageBakery.most);
    expect(away).toBeLessThanOrEqual(waited + villageBakery.most);
    expect(away).toBeGreaterThanOrEqual(waited - villageBakery.most);
}, 300_000);

/** The working bakery at the start of her afternoon, as she stands idle
 *  by her house; `isBaking`, once her first batch is in the oven, 2 s of
 *  its bake left, so the wait and the time away both start with it near
 *  done. */
async function openAfternoonBakery(scene: Scene, isBaking: boolean) {
    const yard = await openWorkingBakery(scene);
    const authority = requireAuthority(yard.farm.world);
    setTimeOfDay(authority, jobHours.afterNoon);
    if (isBaking) {
        const { oven } = stepUntilBaking(yard);
        setTrait(authority, oven, WorkshopTrait, {
            waitStartAtSeconds:
                readGameSeconds(yard.farm.world) - villageBakery.seconds + 2,
        });
    }
    return yard;
}

it.for([false, true])(
    "lands her first batch through the time away no sooner than waiting does, her batch in the oven at the start: %s",
    { timeout: 300_000 },
    async (isBaking, { scene }) => {
        //  Waiting, she walks to the larder, and home while her batch bakes
        //  and back to take it out, which the time away counts too.
        const { held, away } = await compareFirstLanding(scene, {
            map: FarmMap.Village,
            open: (each) => openAfternoonBakery(each, isBaking),
            job: VillagerJob.Bakery,
        });

        expect(away).toBe(held);
    },
);

/** The working bakery with her first batch of puddings in the oven,
 *  `leftSeconds` of its bake left, the larder holding two more batches. */
async function openOvenPartBaked(scene: Scene, leftSeconds: number) {
    const yard = await openWorkingBakery(scene);
    const { oven } = stepUntilBaking(yard);
    leaveBakeLeft(yard, oven, leftSeconds);
    return { yard, oven };
}

/** Sets her batch in `oven` to `leftSeconds` of its bake left. */
function leaveBakeLeft(yard: Farmyard, oven: Entity, leftSeconds: number) {
    setTrait(requireAuthority(yard.farm.world), oven, WorkshopTrait, {
        waitStartAtSeconds:
            readGameSeconds(yard.farm.world) -
            breadPudding.seconds +
            leftSeconds,
    });
}

/** The puddings `run` stacked for the baker. */
const readStackedPuddings = (run: NightRun | undefined) =>
    run?.stacked[VillagerJob.Bakery]?.[FarmItem.BreadPudding] ?? 0;

it.for(["stocked", "larder empty", "crate full"] as const)(
    "keeps her oven held for the bake she left in it, as the player leaves it, %s",
    { timeout: 180_000 },
    async (stand, { scene }) => {
        const leftSeconds = 12;
        const { yard } = await openOvenPartBaked(scene, leftSeconds);
        //  With the larder empty or her crate full she has no next batch
        //  yet, and the oven's batch still holds it.
        if (stand === "larder empty") stockLarder(yard, {});
        if (stand === "crate full")
            stockCrate(yard, VillagerJob.Bakery, {
                [FarmItem.BreadPudding]: bakeryRules.crateRoom - 5,
            });
        const { world } = yard.farm;

        const leaving = readLeavingCursor(world, VillagerJob.Bakery);
        const { returnSeconds } = readJobWalks(readStandingLand(world), {
            job: VillagerJob.Bakery,
        });

        expect(leaving?.stationFreeSeconds).toBeCloseTo(
            leftSeconds + returnSeconds,
            3,
        );
    },
);

//  A minute and a half away, with two batches' goods in her larder: the
//  bake she left comes out, and both new batches go in. The second comes
//  ready by the return where the bake she left was nearly done, and still
//  bakes where it was fresh.
const awayCases = [
    { bake: "nearly done", leftSeconds: 2, oven: "ready" },
    { bake: "fresh", leftSeconds: breadPudding.seconds, oven: "working" },
] as const;
const awaySeconds = 90;

//  A night ends at the wake hour, as her shift starts.
it.for(awayCases)(
    "stacks nothing through a night at the inn, outside her hours, $bake",
    { timeout: 180_000 },
    async ({ leftSeconds }, { scene }) => {
        const { yard, oven } = await openOvenPartBaked(scene, leftSeconds);
        const daySeconds = readDaySeconds(yard.farm.world) ?? 0;
        const hour = wakeHour - (awaySeconds * 24) / daySeconds;
        give(yard, {}, 20);
        await standAtDoorAt(yard, hour);
        leaveBakeLeft(yard, oven, leftSeconds);
        press(yard, findDoor(yard));
        stepSeconds(yard.farm, sleepBeats.fallSeconds + sleepBeats.darkSeconds);
        //  The report the opening's night filed stays on the world, so
        //  the morning's clock proves this night ran.
        expect(findTimeOfDay(yard.farm.world)).toBeGreaterThanOrEqual(wakeHour);
        expect(
            readStackedPuddings(yard.farm.world.get(NightReportTrait)?.night),
        ).toBe(0);
        //  The batch she left waits in the oven for her through the night.
        expect(oven.get(JobHeldTrait)?.job).toBe(VillagerJob.Bakery);
    },
);

it.for(awayCases)(
    "stacks through a road trip the bake she left and her first new batch, and leaves her second in the oven, $bake",
    { timeout: 180_000 },
    async ({ leftSeconds, oven }, { scene }) => {
        const { yard } = await openOvenPartBaked(scene, leftSeconds);
        const back = await spendAwayFrom(scene, yard, {
            map: FarmMap.Village,
            seconds: awaySeconds,
        });

        const run = back.farm.world.get(ArrivalReportTrait)?.run;
        const stacked = 2 * (breadPudding.most - readWage(breadPudding.most));
        expect(readStackedPuddings(run)).toBe(stacked);
        expect(readBakerCrate(back)[FarmItem.BreadPudding]).toBe(stacked);
        const backOven = findWorkshop(back, villageBakery.name);
        expect({
            state: WorkshopMachine.read(backOven).value,
            heldBy: backOven.get(JobHeldTrait)?.job,
        }).toEqual({ state: oven, heldBy: VillagerJob.Bakery });
        //  The larder's two batches: one made and stacked, one in the oven.
        expect(readLarder(back)).toEqual({});
        expect(
            (run?.made[FarmItem.BreadPudding] ?? 0) +
                (backOven.get(WorkshopTrait)?.units ?? 0),
        ).toBe(2 * breadPudding.most);
    },
);

it.for(["a delivery to the larder", "a sale from her crate"] as const)(
    "starts no batch in her oven before the bake she left in it is out, after %s in the wait",
    { timeout: 180_000 },
    async (freed, { scene }) => {
        const { yard } = await openOvenPartBaked(scene, breadPudding.seconds);
        //  The larder holds one batch's goods at most, so one batch lands.
        if (freed === "a delivery to the larder") stockLarder(yard, {});
        else {
            stockLarder(yard, puddingBatch);
            stockCrate(yard, VillagerJob.Bakery, {
                [FarmItem.BreadPudding]: bakeryRules.crateRoom - 5,
            });
        }
        const { world } = yard.farm;
        const settled = runInStep(yard, (step) => {
            const { kept } = readBothLands(step, FarmMap.Village);
            const leaving = readLeavingCursor(world, VillagerJob.Bakery);
            //  A second into the time away, the larder takes a batch's
            //  goods, or a customer empties her crate.
            if (freed === "a delivery to the larder")
                writeKeptLarder(step, world, puddingBatch);
            else
                kept.takeCrateGoods(step, VillagerJob.Bakery, {
                    item: FarmItem.BreadPudding,
                    count: bakeryRules.crateRoom,
                });
            const daySeconds = readDaySeconds(world) ?? 0;
            kept.startClock({
                seconds: readGameSeconds(world),
                hours: readFarmHours(world),
                daySeconds,
            });
            kept.moveClock(1);
            const seconds = daySeconds;
            const stepper = createJobStepper(step, kept, {
                job: VillagerJob.Bakery,
                seconds,
                fromSeconds: 1,
                fromHour: null,
                fromDay: 0,
                isMapStood: false,
                inParts: true,
                run: createEmptyNightRun(),
                cursor: leaving,
            });
            runTimeline(step, [stepper], {
                seconds,
                visits: undefined,
                land: kept,
            });
            kept.moveClock(seconds);
            const end = stepper.finish({ isEnd: false });
            kept.startClock(null);
            const { returnSeconds } = readJobWalks(kept, {
                job: VillagerJob.Bakery,
            });
            return { end, returnSeconds };
        });

        //  Her one batch lands, its bake after the oven's batch is out and
        //  her walk back.
        expect(settled.end.stationFreeSeconds).toBeGreaterThanOrEqual(
            2 * breadPudding.seconds + settled.returnSeconds,
        );
    },
);

/** One batch of puddings' goods. */
const puddingBatch: Partial<Record<FarmItem, number>> = {
    [FarmItem.Bread]: breadPudding.most,
    [FarmItem.Milk]: breadPudding.most,
    [FarmItem.Egg]: breadPudding.most,
};

/** Stands the kept village's bakery larder holding `goods`. */
function writeKeptLarder(
    step: AuthoritativeStep,
    world: World,
    goods: Partial<Record<FarmItem, number>>,
) {
    const part = readKeptMap(world, FarmMap.Village);
    if (!part) throw new Error("the village keeps no land");
    writeKeptMap(step, world, {
        map: FarmMap.Village,
        part: {
            ...part,
            larders: part.larders.map((larder) => ({ ...larder, goods })),
        },
    });
}

it("bakes no more through a long absence than the larder holds", async ({
    scene,
}) => {
    const back = await spendAwayFrom(scene, await openWorkingBakery(scene), {
        map: FarmMap.Village,
        seconds: 1e12,
    });
    //  Three full batches of puddings, five each after her wage, and the
    //  larder spent.
    expect(countBaked(back)).toBe(15);
    expect(readLarder(back)).toEqual({});
}, 120_000);

it("bakes through time closed on the village what the requests pinned at the save ask for, over the dearest pastry", async ({
    scene,
}) => {
    const first = await openVillageAsking(scene, "inn-cakes");
    //  The eggs make one batch: of cakes, or of the dearer puddings.
    stockLarder(first, {
        [FarmItem.Bread]: 6,
        [FarmItem.Milk]: 6,
        [FarmItem.Flour]: 6,
        [FarmItem.Egg]: 6,
    });
    stockCrate(first, VillagerJob.Fields, { [FarmItem.Carrot]: 12 });
    await openBakeryVillage(first);
    setTimeOfDay(requireAuthority(first.farm.world), jobHours.start);
    const record = readRecord(first.session);
    expect(readBakerCrate(first)).toEqual({});
    await first.farm.unmount();
    closeSaveFor(record, 300);

    const back = await openResumedFarm(scene, record);

    expect(readBakerCrate(back)).toEqual({ [FarmItem.CarrotCake]: 5 });
}, 120_000);

it("keeps the pastries her crate has no room for in her bag through the time away, as live play does", async ({
    scene,
}) => {
    const first = await openVillage(scene);
    stockLarder(first, puddingLarder);
    stockCrate(first, VillagerJob.Bakery, {
        [FarmItem.BreadPudding]: bakeryRules.crateRoom - 1,
    });
    await openBakeryVillage(first);
    const back = await spendAwayFrom(scene, first, {
        map: FarmMap.Village,
        seconds: 1e12,
    });
    //  One batch of six, one kept as her wage: one fills the crate and
    //  four stay in her bag, and the run stops at the full crate.
    expect(readBakerCrate(back)[FarmItem.BreadPudding]).toBe(
        bakeryRules.crateRoom,
    );
    const baker = findBaker(back);
    expect(baker && countItem(baker, FarmItem.BreadPudding)).toBe(4);
    expect(readLarder(back)[FarmItem.Bread]).toBe(
        (puddingLarder[FarmItem.Bread] ?? 0) - villageBakery.most,
    );
}, 120_000);

/** The village with the baker at work and three puddings in her bag as
 *  the player leaves for the farm; the farm. */
async function leaveCarrying(scene: Scene) {
    const village = await openVillage(scene);
    const baker = await openBakeryVillage(village);
    addItem(requireAuthority(village.farm.world), baker, {
        item: FarmItem.BreadPudding,
        count: 3,
    });
    const farm = await travel(scene, village, villageRoadPosition);
    const kept = readKeptMap(farm.farm.world, FarmMap.Village)?.jobs[
        VillagerJob.Bakery
    ];
    expect(kept?.carried[FarmItem.BreadPudding]).toBe(3);
    return farm;
}

//  She keeps hours, so the run starts her at her work, her crate by it,
//  with no walk from where she stood.
it("stacks the pastries she carries through the time away", async ({
    scene,
}) => {
    const farm = await leaveCarrying(scene);
    leaveEarlier(farm, FarmMap.Village, 1);
    const back = await travel(scene, farm, farmRoadPosition);
    expect(readBakerCrate(back)[FarmItem.BreadPudding]).toBe(3);
}, 120_000);

/** A village whose bakery holds a ready batch of six carrot cakes of
 *  the baker's, the larder stocked for puddings and her crate holding
 *  `stacked` puddings, with the baker at work. */
async function openOvenAhead(scene: Scene, stacked: number) {
    const first = await openVillage(scene);
    standWorkshopBuilt(first, villageBakery.name);
    const authority = requireAuthority(first.farm.world);
    for (const [item, count] of [
        [FarmItem.Flour, 6],
        [FarmItem.Carrot, 12],
        [FarmItem.Egg, 6],
    ] as const)
        addItem(authority, first.character, { item, count });
    await standAt(first, [...bakerySide]);
    const oven = findWorkshop(first, villageBakery.name);
    const pressedAt = readGameSeconds(first.farm.world);
    press(first, oven);
    //  Her batch, as she would have put it in.
    addTrait(authority, oven, JobHeldTrait, { job: VillagerJob.Bakery });
    crossBake(first, pressedAt);
    stockLarder(first, puddingLarder);
    stockCrate(first, VillagerJob.Bakery, {
        [FarmItem.BreadPudding]: stacked,
    });
    await openBakeryVillage(first);
    return first;
}

it("keeps the crate's room for her batch in the oven through the time away, before a new one", async ({
    scene,
}) => {
    const first = await openOvenAhead(scene, bakeryRules.crateRoom - 1);
    const back = await spendAwayFrom(scene, first, {
        map: FarmMap.Village,
        seconds: 1e12,
    });
    //  The cakes' five need the room, so no pudding is baked.
    expect(readLarder(back)).toEqual(puddingLarder);
    expect(readBakerCrate(back)[FarmItem.BreadPudding]).toBe(
        bakeryRules.crateRoom - 1,
    );
}, 180_000);

it("stacks her cakes in the room the time away kept for them once play resumes", async ({
    scene,
}) => {
    const stacked = bakeryRules.crateRoom - 6;
    const first = await openOvenAhead(scene, stacked);
    const back = await spendAwayFrom(scene, first, {
        map: FarmMap.Village,
        seconds: 1e12,
    });
    //  Walked live: the village she walks has just mounted again.
    stepUntil(
        back.farm,
        () => (readBakerCrate(back)[FarmItem.CarrotCake] ?? 0) > 0,
        { maxSeconds: 120 },
    );
    //  Her six cakes keep one for her wage and fill five of the six left.
    expect(readBakerCrate(back)[FarmItem.CarrotCake]).toBe(5);
}, 240_000);

it.for([
    { trip: "Rowan's crate alone", isFromLarder: false },
    { trip: "the larder and Rowan's crate", isFromLarder: true },
])(
    "puts a batch from idle in her oven no sooner than her walk out to $trip and back allows",
    { timeout: 180_000 },
    async ({ isFromLarder }, { scene }) => {
        const yard = await openWorkingBakery(scene);
        //  Corn muffins, whose corn only Rowan's crate holds: her flour and
        //  milk in her bag, or on the larder's shelf.
        const muffinGoods = {
            [FarmItem.Flour]: villageBakery.most,
            [FarmItem.Milk]: villageBakery.most,
        };
        stockLarder(yard, isFromLarder ? muffinGoods : {});
        stockCrate(yard, VillagerJob.Fields, {
            [FarmItem.Corn]: 2 * villageBakery.most,
        });
        const read = runInStep(yard, (step) => {
            const land = readStandingLand(step.world);
            //  What she gathered as the village opened goes.
            for (const item of Object.values(FarmItem)) {
                const count = land.countBag(VillagerJob.Bakery, item);
                if (count > 0)
                    land.removeBagGoods(step, VillagerJob.Bakery, {
                        item,
                        count,
                    });
            }
            if (!isFromLarder)
                for (const item of [FarmItem.Flour, FarmItem.Milk])
                    land.addBagGoods(step, VillagerJob.Bakery, {
                        item,
                        count: villageBakery.most,
                    });
            const speed = land.readVillager(VillagerJob.Bakery)?.speed ?? 0;
            const oven = land.readWorkshop(villageBakery.name)?.place;
            const fields = land.findCratePlace(VillagerJob.Fields);
            const larder = land.findLarderPlace(LarderKind.Bakery);
            if (!oven || !fields || !larder) throw new Error("no bakery");
            return {
                fill: bakeryJob.readRate(land)?.fillSeconds,
                fields: measureWalkWays({ speed, from: oven, to: fields }),
                larder: measureWalkWays({ speed, from: oven, to: larder }),
            };
        });
        const handOver = measureFieldAct(FieldAct.HandOver).seconds;
        const walk = ([there, back]: readonly [number, number]) =>
            handOver + there + back;

        expect(read.fill).toBeGreaterThanOrEqual(
            walk(read.fields) + (isFromLarder ? walk(read.larder) : 0),
        );
    },
);

it("lands her batch from idle at one second whether a settle cuts it in its bake or its carry to the crate or not", async ({
    scene,
}) => {
    const yard = await openWorkingBakery(scene);
    const { world } = yard.farm;
    setTimeOfDay(requireAuthority(world), jobHours.start + 1);
    const fromHour = findTimeOfDay(world) ?? null;
    //  Past her first batch's landing and short of her second's.
    const endSeconds = 60;
    const settled = runInStep(yard, (step) => {
        const { kept } = readBothLands(step, FarmMap.Village);
        const start = structuredClone(readKeptMap(world, FarmMap.Village));
        if (!start) throw new Error("the village keeps no land");
        /** Settles the kept village from its leaving, cut at each of
         *  `cuts`. */
        const settle = (cuts: readonly number[]) => {
            writeKeptMap(step, world, { map: FarmMap.Village, part: start });
            const run = createEmptyNightRun();
            let cursor = start.jobs[VillagerJob.Bakery]?.run;
            let fromSeconds = 0;
            for (const end of [...cuts, endSeconds]) {
                cursor = advanceJob(step, kept, {
                    job: VillagerJob.Bakery,
                    seconds: end,
                    fromSeconds,
                    fromHour,
                    fromDay: 0,
                    isMapStood: false,
                    visits: undefined,
                    inParts: true,
                    run,
                    cursor,
                });
                fromSeconds = end;
            }
            return {
                cursor,
                crate: { ...kept.readCrateGoods(VillagerJob.Bakery) },
            };
        };
        const whole = settle([]);
        //  Her first batch frees the oven as it lands.
        const landSeconds = whole.cursor?.stationFreeSeconds ?? 0;
        return {
            whole,
            landSeconds,
            inBake: settle([landSeconds - 15]),
            inCarry: settle([landSeconds - 2]),
        };
    });

    expect(settled.landSeconds).toBeGreaterThan(breadPudding.seconds);
    expect(settled.landSeconds).toBeLessThan(endSeconds);
    expect(settled.inBake).toEqual(settled.whole);
    expect(settled.inCarry).toEqual(settled.whole);
});
