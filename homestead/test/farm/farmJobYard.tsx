import { act } from "react";
import { setTimeOfDay } from "@spawnite/engine";
import {
    addOrSetTrait,
    DayClockTrait,
    readGameSeconds,
    requireAuthority,
    stepSeconds,
    stepUntil,
    teleport,
    type Entity,
} from "@spawnite/engine/core";
import { addItem, countItem } from "@spawnite/engine/inventory";
import { readHeldEvents, type Scene } from "@spawnite/engine/testing";
import {
    maxLateHours,
    NightSleptEvent,
    RequestBoardTrait,
    WorkshopMachine,
    WorkshopTrait,
} from "../../src/kits/diorama-village";
import { jobRules } from "../../src/farm/farmJob";
import { FarmCrop } from "../../src/farm/crops";
import { jobHours } from "../../src/farm/days";
import { FarmItem } from "../../src/farm/items";
import {
    findStationPlace,
    JobCrateTrait,
    JobHeldTrait,
    readWage,
    VillagerJob,
    VillagerJobTrait,
} from "../../src/farm/jobs";
import { FarmMap } from "../../src/farm/maps";
import { PlotTrait } from "../../src/farm/plot";
import { wakeHour } from "../../src/farm/sleep";
import { NightReportTrait } from "../../src/farm/tally";
import { bakery, mill } from "../../src/farm/workshops";
import { cottageSidePosition, spawnPosition } from "../../src/scenes/Farm";
import {
    findBoard,
    findDoor,
    findJobCrate,
    findWorkshop,
    harvestCount,
    openFarm,
    press,
    shakeWith as shakeWithVillager,
    standAt,
    standAtDoorAt,
    standWorkshopBuilt,
    type Farmyard,
    standAtPost,
} from "./farmyard";
import { removeTrait, setTrait } from "../writes";

//  The farm with Hazel's job as her tests stand it, shared by the job's
//  standard file and the extended sweep.

/** The hand who moved in, or undefined while the cottage stands empty. */
export const findHand = ({ farm }: Farmyard): Entity | undefined =>
    farm.world.query(VillagerJobTrait)[0];

/** The bread crate. */
export const findCrate = (yard: Farmyard) =>
    findJobCrate(yard, VillagerJob.Farm);

export const readLoaves = (yard: Farmyard) =>
    findCrate(yard).get(JobCrateTrait)?.goods[FarmItem.Bread] ?? 0;

/** Hazel's loaves in her crate and her bag. */
export function readHazelsLoaves(yard: Farmyard) {
    const hand = findHand(yard);
    return {
        crate: readLoaves(yard),
        carried: hand ? countItem(hand, FarmItem.Bread) : 0,
    };
}

/** Sets the board's reputation, as filled requests would have earned
 *  it, and lets the scene answer. */
export async function setReputation(yard: Farmyard, reputation: number) {
    setTrait(
        requireAuthority(yard.farm.world),
        findBoard(yard),
        RequestBoardTrait,
        { reputation },
    );
    stepSeconds(yard.farm, 0.05);
    await act(async () => undefined);
}

/** Stands the mill and the bakery built and idle, as their last delivery
 *  leaves them. */
export function buildWorkshops(yard: Farmyard) {
    for (const recipe of [mill, bakery]) standWorkshopBuilt(yard, recipe.name);
}

/** Moves the hand in, with the farmer beside her at the cottage, and
 *  returns her once she has come out of its door and reached her post
 *  by the fields, where her job's rounds start. */
export async function bringHand(yard: Farmyard) {
    await standAt(yard, cottageSidePosition);
    await setReputation(yard, jobRules.reputationMark);
    const hand = findHand(yard);
    if (!hand) throw new Error("no hand moved in");
    standAtPost(yard.farm, hand);
    await act(async () => undefined);
    return hand;
}

/** Presses the hand through the handshake and walks the farmer back
 *  to the path's foot. */
export const shakeWith = (yard: Farmyard, hand: Entity) =>
    shakeWithVillager(yard, hand, spawnPosition);

/** A farm with the mill and the bakery built and the hand moved in, her
 *  afternoon's work begun however late she is for it, so she is stood at
 *  the fields rather than at her noon, and a test's minutes of her job
 *  fall inside her hours. */
export async function openJobFarm(yard: Farmyard) {
    setTimeOfDay(
        requireAuthority(yard.farm.world),
        jobHours.afterNoon + maxLateHours,
    );
    buildWorkshops(yard);
    return bringHand(yard);
}

/** A farm whose hand holds the job, from a fresh save. */
export async function openWorkingFarm(scene: Scene) {
    const yard = await openFarm(scene);
    const hand = await openJobFarm(yard);
    await shakeWith(yard, hand);
    return yard;
}

/** Every loaf her crate and her sack hold. */
export function countBaked(yard: Farmyard) {
    const hand = findHand(yard);
    return readLoaves(yard) + (hand ? countItem(hand, FarmItem.Bread) : 0);
}

/** The state a full batch of Hazel's stands in, or none of hers. */
export type BatchState = "ready" | "working" | "idle";

/** What `setOven` takes: its batch's state, and the seconds it has baked
 *  while it bakes. */
export interface OvenOptions {
    state: BatchState;
    /** @defaultValue 0 */
    waitedSeconds?: number;
}

/** Puts a full batch of Hazel's in the oven, ready or baking for
 *  `waitedSeconds`, or empties it. */
export function setOven(
    yard: Farmyard,
    { state, waitedSeconds = 0 }: OvenOptions,
) {
    const { world } = yard.farm;
    const authority = requireAuthority(world);
    const oven = findWorkshop(yard, bakery.name);
    setTrait(authority, oven, WorkshopTrait, {
        state,
        units: state === "idle" ? 0 : bakery.most,
        waitStartAtSeconds:
            state === "working" ? readGameSeconds(world) - waitedSeconds : null,
        waitHeldAtSeconds: null,
    });
    if (state === "idle") removeTrait(authority, oven, JobHeldTrait);
    else
        addOrSetTrait(authority, oven, JobHeldTrait, { job: VillagerJob.Farm });
}

/** Stands Hazel at `recipe`'s workshop, her walk there done. */
export function standHandAt(yard: Farmyard, recipe: string) {
    const hand = findHand(yard);
    const door = findStationPlace(findWorkshop(yard, recipe));
    if (!hand || !door) throw new Error(`no hand or ${recipe} on the farm`);
    teleport(requireAuthority(yard.farm.world), hand, {
        position: { x: door[0], y: door[1], z: door[2] },
        keepVelocity: false,
    });
}

/** Her loaves, `countBaked`'s, and those of her batch in the oven after
 *  her wage, which she collects next. */
export function countBakedAndOven(yard: Farmyard) {
    const oven = findWorkshop(yard, bakery.name);
    const units =
        oven.has(JobHeldTrait) && !oven.has(WorkshopMachine.is.idle)
            ? (oven.get(WorkshopTrait)?.units ?? 0)
            : 0;
    return countBaked(yard) + units - readWage(units);
}

/** What `setUnderWay` takes: the oven's batch.
 *  @defaultValue its batch ready */
export type UnderWayOptions = OvenOptions;

/** Hazel's stations as half a day of her work leaves them at 13:00, back
 *  from her noon: her plot ripe, the mill's flour ready and the oven as
 *  `oven` says, and wheat and flour in her bag, the crate just emptied. */
export function setUnderWay(
    yard: Farmyard,
    oven: UnderWayOptions = { state: "ready" },
) {
    const { world } = yard.farm;
    const authority = requireAuthority(world);
    const hand = findHand(yard);
    if (!hand) throw new Error("no hand on the farm");
    setTimeOfDay(authority, 13);
    setTrait(authority, yard.plot, PlotTrait, {
        state: "ripe",
        planted: harvestCount,
        crop: FarmCrop.Wheat,
        waitStartAtSeconds: null,
    });
    addOrSetTrait(authority, yard.plot, JobHeldTrait, {
        job: VillagerJob.Farm,
    });
    const millWorkshop = findWorkshop(yard, mill.name);
    setTrait(authority, millWorkshop, WorkshopTrait, {
        state: "ready",
        units: mill.most,
    });
    addOrSetTrait(authority, millWorkshop, JobHeldTrait, {
        job: VillagerJob.Farm,
    });
    setOven(yard, oven);
    addItem(authority, hand, { item: FarmItem.Wheat, count: 5 });
    addItem(authority, hand, { item: FarmItem.Flour, count: 2 });
    setTrait(authority, findCrate(yard), JobCrateTrait, { goods: {} });
    stepSeconds(yard.farm, 0.05);
}

/** What Hazel's first bake after 13:00 is made from, her oven idle: a
 *  bake's flour in her bag, a grind's flour ready at the mill, a loaf's
 *  sack of flour and a grind's wheat for the other in her bag, or her plot
 *  ripe. */
export enum BakeSource {
    Bag = "bag",
    Mill = "mill",
    Wheat = "wheat",
    /** A sack of flour ready at the mill and a grind's wheat in her bag. */
    ShortGrind = "short grind",
    Plot = "plot",
}

/** Hazel's stations at 13:00 with her oven idle and the crate just
 *  emptied, her first bake to come from `source` alone. */
export function setFirstBake(yard: Farmyard, source: BakeSource) {
    const { world } = yard.farm;
    const authority = requireAuthority(world);
    const hand = findHand(yard);
    if (!hand) throw new Error("no hand on the farm");
    setTimeOfDay(authority, 13);
    setOven(yard, { state: "idle" });
    if (source === BakeSource.Plot) {
        setTrait(authority, yard.plot, PlotTrait, {
            state: "ripe",
            planted: harvestCount,
            crop: FarmCrop.Wheat,
            waitStartAtSeconds: null,
        });
        addOrSetTrait(authority, yard.plot, JobHeldTrait, {
            job: VillagerJob.Farm,
        });
    }
    if (source === BakeSource.Mill || source === BakeSource.ShortGrind) {
        const millWorkshop = findWorkshop(yard, mill.name);
        setTrait(authority, millWorkshop, WorkshopTrait, {
            state: "ready",
            units: source === BakeSource.Mill ? mill.most : 1,
        });
        addOrSetTrait(authority, millWorkshop, JobHeldTrait, {
            job: VillagerJob.Farm,
        });
    }
    if (source === BakeSource.Bag)
        addItem(authority, hand, {
            item: FarmItem.Flour,
            count: bakery.most * bakery.input.count,
        });
    //  A bake from her bag's wheat or a short grind has no plot of hers
    //  beside it, so a round from empty stations makes nothing.
    if (source === BakeSource.Wheat || source === BakeSource.ShortGrind) {
        setTrait(authority, yard.plot, PlotTrait, {
            state: "growing",
            planted: harvestCount,
            crop: FarmCrop.Wheat,
            waitStartAtSeconds: readGameSeconds(world),
        });
        removeTrait(authority, yard.plot, JobHeldTrait);
    }
    if (source === BakeSource.ShortGrind)
        addItem(authority, hand, {
            item: FarmItem.Wheat,
            count: (bakery.most - 0.5) * bakery.input.count * mill.input.count,
        });
    if (source === BakeSource.Wheat) {
        addItem(authority, hand, { item: FarmItem.Flour, count: 1 });
        addItem(authority, hand, {
            item: FarmItem.Wheat,
            count: mill.input.count,
        });
    }
    setTrait(authority, findCrate(yard), JobCrateTrait, { goods: {} });
    stepSeconds(yard.farm, 0.05);
}

/** Her job's waited-against-away comparison: the farm, opened working,
 *  its loaves counted. */
export const farmPace = {
    map: FarmMap.Farm,
    open: openWorkingFarm,
    count: countBaked,
} as const;

/** As `farmPace`, with her work under way as `setUnderWay` leaves it,
 *  her oven as `oven` says. */
export const readFarmUnderWayPace = (oven: UnderWayOptions) =>
    ({
        ...farmPace,
        open: async (scene: Scene) => {
            const yard = await openWorkingFarm(scene);
            setUnderWay(yard, oven);
            return yard;
        },
    }) as const;

/** As `farmPace`, with her first bake to come from `source`, as
 *  `setFirstBake` leaves it. */
export const readFirstBakePace = (source: BakeSource) =>
    ({
        ...farmPace,
        open: async (scene: Scene) => {
            const yard = await openWorkingFarm(scene);
            setFirstBake(yard, source);
            return yard;
        },
    }) as const;

/** Sleeps by the farmhouse door through the last `seconds` of the night
 *  before the wake, and returns the seconds the night skipped and the
 *  loaves the night's report says her job stacked. */
export async function sleepFor(yard: Farmyard, seconds: number) {
    const { world } = yard.farm;
    const day = world.queryFirst(DayClockTrait)?.get(DayClockTrait);
    if (!day) throw new Error("no day clock on the farm");
    await standAtDoorAt(yard, wakeHour - (seconds * 24) / day.dayLengthSeconds);
    stepSeconds(yard.farm, 0.05);
    press(yard, findDoor(yard));
    let skippedSeconds = 0;
    stepUntil(
        yard.farm,
        () => {
            const [slept] = readHeldEvents(world, NightSleptEvent);
            if (slept) skippedSeconds = slept.skippedSeconds;
            return !!slept;
        },
        { maxSeconds: 10 },
    );
    stepSeconds(yard.farm, 1);
    const stacked =
        world.get(NightReportTrait)?.night.stacked[VillagerJob.Farm]?.[
            FarmItem.Bread
        ] ?? 0;
    return { skippedSeconds, stacked };
}
