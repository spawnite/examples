import { expect } from "vitest";
import {
    addOrSetTrait,
    readGameSeconds,
    readTickRate,
    removeTrait,
    requireAuthority,
    setTimeOfDay,
    setTrait,
    stepSeconds,
} from "@spawnite/engine/core";
import { addItem, countItem } from "@spawnite/engine/inventory";
import { endOrder, OrderEndReason, readOrder } from "@spawnite/engine/orders";
import {
    runAuthoritativeSystemForTest,
    type Scene,
} from "@spawnite/engine/testing";
import { WorkshopTrait } from "../../src/kits/diorama-village";
import { ArrivalReportTrait } from "../../src/farm/arrival";
import { jobRules } from "../../src/farm/farmJob";
import { FarmItem } from "../../src/farm/items";
import {
    JobCrateTrait,
    JobHeldTrait,
    readWage,
    VillagerJob,
} from "../../src/farm/jobs";
import { readKeptLand } from "../../src/farm/jobLand";
import { settleKeptMaps } from "../../src/farm/keptRun";
import { readKeptMap } from "../../src/farm/keptLand";
import { FarmMap } from "../../src/farm/maps";
import { PlotTrait } from "../../src/farm/plot";
import { bakery, mill } from "../../src/farm/workshops";
import {
    farmRoadPosition,
    findWorkshop,
    meadowPosition,
    travel,
    villageRoadPosition,
    writePatchOpen,
    type Farmyard,
} from "./farmyard";
import {
    BakeSource,
    countBaked as countHazelsBaked,
    findCrate,
    findHand,
    setFirstBake,
    setOven,
    setUnderWay,
    standHandAt,
} from "./farmJobYard";
import {
    afternoonTrip,
    passTo,
    past,
    openHiredFarm,
    readCart,
    readHoursSeconds,
    type Yard,
} from "./cartYard";

//  The farm as the cart's time-away tests leave it, shared by the standard
//  file, which reads what the time away does alone, and the extended file,
//  which also waits each farm out live to compare.

/** The loaves of one whole bake, her wage kept. */
export const bakeLoaves = bakery.most - readWage(bakery.most);

/** Two trips and a return before the crate fills. */
export const [firstTrip, secondTrip, homeBy] = [10, 11.5, 11.8];

/** The game seconds since the farm was left. */
export function readFarmAwaySeconds({ farm }: Yard) {
    const left = readKeptMap(farm.world, FarmMap.Farm)?.leftAtSeconds;
    if (left == null) throw new Error("the farm was never left");
    return readGameSeconds(farm.world) - left;
}

/** Walks home to the farm and settles what ran while away. */
export async function comeHome(scene: Scene, village: Farmyard) {
    const home = await travel(scene, village, villageRoadPosition);
    stepSeconds(home.farm, 0.5);
    return home;
}

/** Settles the farm the player left as a purchase there would. */
export function settleFarmNow({ farm }: Yard) {
    const { world } = farm;
    runAuthoritativeSystemForTest(
        {
            world,
            step: (steps = 1) => stepSeconds(farm, steps / readTickRate(world)),
        },
        settleKeptMaps,
    );
}

/** The loaves Hazel's kept bag holds, the player away from the farm. */
export const readKeptBread = ({ farm }: Yard) =>
    readKeptMap(farm.world, FarmMap.Farm)?.jobs[VillagerJob.Farm]?.carried[
        FarmItem.Bread
    ] ?? 0;

/** The loaves the farm's kept crate holds, the player away from it. */
export const readKeptCrate = ({ farm }: Yard) =>
    readKeptLand(farm.world, FarmMap.Farm).readCrateGoods(VillagerJob.Farm)?.[
        FarmItem.Bread
    ] ?? 0;

/** The flour her goods hold: what her bag and the mill's batch hold, a
 *  grind's flour for the wheat in her bag and her ripe plot, and a loaf's
 *  flour for each loaf in her bag, her crate, her oven and the cart. */
export function countFlourWorth(yard: Farmyard) {
    const hand = findHand(yard);
    const millBatch = findWorkshop(yard, mill.name).get(WorkshopTrait);
    const ovenBatch = findWorkshop(yard, bakery.name).get(WorkshopTrait);
    const plot = yard.plot.get(PlotTrait);
    const wheat =
        (hand ? countItem(hand, FarmItem.Wheat) : 0) +
        (plot?.state === "ripe" && yard.plot.has(JobHeldTrait)
            ? plot.planted
            : 0);
    const flour =
        (hand ? countItem(hand, FarmItem.Flour) : 0) +
        (wheat / mill.input.count) * mill.output.count +
        (millBatch?.state === "idle" ? 0 : (millBatch?.units ?? 0)) *
            mill.output.count;
    const loaves =
        countHazelsBaked(yard) +
        readCart(yard).load +
        (ovenBatch?.state === "idle" ? 0 : (ovenBatch?.units ?? 0)) *
            bakery.output.count;
    return flour + loaves * bakery.input.count;
}

/** The farm with Hazel's work under way at 13:00. */
export async function openUnderWay(scene: Scene, isMeadowOpen = false) {
    const farm = await openHiredFarm(scene);
    if (isMeadowOpen) await writePatchOpen(farm, meadowPosition);
    setUnderWay(farm);
    return farm;
}

/** The hour the cases of her first bake from the mill leave at: her
 *  morning's work, since the walks of that bake take from her break's end
 *  to the afternoon's trip. */
export const millLeaving = 11;

/** What `openFirstBake` takes: where her first bake comes from, whether
 *  the meadow is open, and the hour the farm stands at. */
export interface FirstBakeOptions {
    source: BakeSource;
    isMeadowOpen?: boolean;
    /** @defaultValue 13, as her afternoon's work starts */
    hour?: number;
}

/** The farm at `hour`, her first bake to come from `source`. */
export async function openFirstBake(
    scene: Scene,
    { source, isMeadowOpen = false, hour = 13 }: FirstBakeOptions,
) {
    const farm = await openHiredFarm(scene);
    if (isMeadowOpen) await writePatchOpen(farm, meadowPosition);
    setFirstBake(farm, source);
    if (hour !== 13) {
        setTimeOfDay(requireAuthority(farm.farm.world), hour);
        stepSeconds(farm.farm, 0.05);
    }
    return farm;
}

/** The farm at 13:00, a bake's flour in her bag and the player's grind
 *  ready in the mill. */
export async function openPlayersGrind(scene: Scene) {
    const yard = await openHiredFarm(scene);
    setFirstBake(yard, BakeSource.Bag);
    setTrait(
        requireAuthority(yard.farm.world),
        findWorkshop(yard, mill.name),
        WorkshopTrait,
        { state: "ready", units: 3 },
    );
    stepSeconds(yard.farm, 0.05);
    return yard;
}

/** The farm at 13:00, a bake's flour in her bag, her grind 19 seconds
 *  from ready, Hazel at the oven and her only plot the player's. */
export async function openMillDue(scene: Scene) {
    const yard = await openHiredFarm(scene);
    setFirstBake(yard, BakeSource.Bag);
    const authority = requireAuthority(yard.farm.world);
    const theMill = findWorkshop(yard, mill.name);
    setTrait(authority, theMill, WorkshopTrait, {
        state: "working",
        units: mill.most,
        waitStartAtSeconds:
            readGameSeconds(yard.farm.world) - (mill.seconds - 19),
        waitHeldAtSeconds: null,
    });
    addOrSetTrait(authority, theMill, JobHeldTrait, {
        job: VillagerJob.Farm,
    });
    setTrait(authority, yard.plot, PlotTrait, {
        state: "growing",
        waitStartAtSeconds: readGameSeconds(yard.farm.world),
    });
    removeTrait(authority, yard.plot, JobHeldTrait);
    standHandAt(yard, bakery.name);
    stepSeconds(yard.farm, 0.05);
    return yard;
}

/** The farm 8 seconds before the afternoon's trip, the oven ready and
 *  Hazel at the mill. */
export async function openReadyOvenAtMill(scene: Scene) {
    const yard = await openHiredFarm(scene);
    setTimeOfDay(
        requireAuthority(yard.farm.world),
        afternoonTrip - 8 / readHoursSeconds(yard, 1),
    );
    setOven(yard, { state: "ready" });
    standHandAt(yard, mill.name);
    return yard;
}

/** The farm at 13:00 with Hazel's bake a second from done. */
export async function openBaking(scene: Scene) {
    const yard = await openHiredFarm(scene);
    setTimeOfDay(requireAuthority(yard.farm.world), 13);
    setOven(yard, {
        state: "working",
        waitedSeconds: bakery.seconds - 1,
    });
    return yard;
}

/** The farm at 13:00, the crate with room for the oven's loaves alone,
 *  the oven ready and a bake's flour and more in her bag. */
export async function openRoomForOven(scene: Scene) {
    const yard = await openHiredFarm(scene);
    const authority = requireAuthority(yard.farm.world);
    setTimeOfDay(authority, 13);
    setTrait(authority, findCrate(yard), JobCrateTrait, {
        goods: { [FarmItem.Bread]: jobRules.crateLoaves - bakeLoaves },
    });
    setOven(yard, { state: "ready" });
    const hand = findHand(yard);
    if (!hand) throw new Error("no hand on the farm");
    addItem(authority, hand, { item: FarmItem.Flour, count: 18 });
    return yard;
}

/** The farm 8 seconds before the afternoon's trip, Hazel by the oven a
 *  second from done with a grind's wheat for the mill. */
export async function openOnOrder(scene: Scene) {
    const yard = await openHiredFarm(scene);
    const authority = requireAuthority(yard.farm.world);
    setTimeOfDay(authority, afternoonTrip - 8 / readHoursSeconds(yard, 1));
    setOven(yard, {
        state: "working",
        waitedSeconds: bakery.seconds - 1,
    });
    const hand = findHand(yard);
    if (!hand) throw new Error("no hand on the farm");
    addItem(authority, hand, {
        item: FarmItem.Wheat,
        count: mill.input.count * mill.most,
    });
    standHandAt(yard, bakery.name);
    const { world } = yard.farm;
    if (readOrder(hand))
        runAuthoritativeSystemForTest(
            {
                world,
                step: (steps = 1) =>
                    stepSeconds(yard.farm, steps / readTickRate(world)),
            },
            (step) =>
                endOrder(step, hand, { reason: OrderEndReason.Cancelled }),
        );
    stepSeconds(yard.farm, 0.1);
    expect(readOrder(hand)?.station).toBe(findWorkshop(yard, mill.name));
    return yard;
}

/** The crate's room for loaves in `openShortCrate`. */
export const shortRoom = 4;

/** The farm at 13:00, the crate with room for 4, the oven ready. */
export async function openShortCrate(scene: Scene) {
    const yard = await openHiredFarm(scene);
    const authority = requireAuthority(yard.farm.world);
    setTimeOfDay(authority, 13);
    setTrait(authority, findCrate(yard), JobCrateTrait, {
        goods: { [FarmItem.Bread]: jobRules.crateLoaves - shortRoom },
    });
    setOven(yard, { state: "ready" });
    return yard;
}

/** The farm at 13:00, the crate full, the oven ready. */
export async function openFullCrate(scene: Scene) {
    const yard = await openHiredFarm(scene, jobRules.crateLoaves);
    setTimeOfDay(requireAuthority(yard.farm.world), 13);
    setOven(yard, { state: "ready" });
    return yard;
}

/** The loaves the trip due at `hour` left with, the player off the farm. */
export function loadTrip(yard: Yard, hour: number) {
    passTo(yard, hour + past);
    const { load, missed } = readCart(yard);
    expect(missed).toBeNull();
    return load;
}

/** The loaves the arrival's card counts Hazel stacked. */
export const readCardLoaves = ({ farm }: Yard) =>
    farm.world.get(ArrivalReportTrait)?.run.stacked[VillagerJob.Farm]?.[
        FarmItem.Bread
    ] ?? 0;

/** The hours from a leaving at 13:00 by which the first bake from `source`
 *  is in the crate and her next round has put no bake in. */
const readLandedHours = (source: BakeSource) =>
    //  A first bake from her mill or her plot lands by 16:00, and her next
    //  round puts its bake in by 16:36.
    source === BakeSource.ShortGrind ? 4 : 3;

/** What `expectFirstBakeKeepsGrain` takes: where her first bake comes
 *  from, and the hours after a leaving at 13:00 it returns at before the
 *  one that finds the bake landed. */
interface FirstBakeGrainOptions {
    source: BakeSource;
    earlierHours: readonly number[];
}

/** Checks Hazel's grain at each return before, during and after the first
 *  bake from `source`. */
export async function expectFirstBakeKeepsGrain(
    scene: Scene,
    { source, earlierHours }: FirstBakeGrainOptions,
) {
    //  The wage is a loaf's two sacks, kept once the first bake lands.
    const wageFlour = readWage(bakery.most) * bakery.input.count;
    let isLanded = false;
    for (const hours of [...earlierHours, readLandedHours(source)]) {
        const farm = await openFirstBake(scene, { source });
        const left = countFlourWorth(farm);
        const village = await travel(scene, farm, farmRoadPosition);
        passTo(village, 13 + hours);
        settleFarmNow(village);
        const home = await comeHome(scene, village);

        isLanded = countHazelsBaked(home) >= bakeLoaves;
        expect(
            countFlourWorth(home),
            `returned ${hours} h after a leaving at 13:00`,
        ).toBe(isLanded ? left - wageFlour : left);
        await home.farm.unmount();
    }
    expect(isLanded).toBe(true);
}
