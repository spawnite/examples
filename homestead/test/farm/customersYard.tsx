import { act } from "react";
import { expect } from "vitest";
import { setTimeOfDay } from "@spawnite/engine";
import {
    DayClockTrait,
    readGameSeconds,
    requireAuthority,
    setTrait,
    stepSeconds,
    stepUntil,
    teleport,
    TransformTrait,
    type Entity,
} from "@spawnite/engine/core";
import {
    maxLateHours,
    readVillagerDay,
    sleepBeats,
    VillagerTrait,
} from "../../src/kits/diorama-village";
import { VillageHouse } from "../../src/farm/houses";
import { FarmItem } from "../../src/farm/items";
import { VillagerJob, VillagerJobTrait } from "../../src/farm/jobs";
import { NightReportTrait, DayTallyTrait } from "../../src/farm/tally";
import { reportSeconds } from "../../src/farm/sleep";
import { Village } from "../../src/scenes/Village";
import {
    awayPosition,
    findBaker,
    openBakeryVillage,
    stockCrate,
} from "./bakeryYard";
import {
    findDoor,
    give,
    openSavedFarm,
    press,
    repairHouse,
    standAt,
    standAtDoorAt,
    stepStanding,
    type Farmyard,
} from "./farmyard";

//  The village bakery's customers as their tests open them, shared by the
//  standard file and the extended file, which waits a visit out live
//  beside the time away or a night slept.

/** The seconds a day of the clock lasts. */
export const readDaySeconds = ({ farm }: Pick<Farmyard, "farm">) =>
    farm.world.queryFirst(DayClockTrait)?.get(DayClockTrait)
        ?.dayLengthSeconds ?? expect.unreachable("no day clock");

/** What `openCustomers` takes beside the crate: the village's scene. */
export interface CustomersOptions {
    Scene?: () => React.ReactNode;
}

/** The village from a fresh save with the bakery working, Rowan and
 *  Alder moved in, and the crate holding `crate`. */
export async function openCustomers(
    scene: Parameters<typeof openSavedFarm>[0],
    crate: Partial<Record<FarmItem, number>>,
    { Scene = Village }: CustomersOptions = {},
) {
    const yard = await openSavedFarm(scene, null, Scene);
    await openBakeryVillage(yard);
    const rowan = await repairHouse(yard, VillageHouse.Farmhand);
    const alder = await repairHouse(yard, VillageHouse.Woodcutter);
    if (!rowan || !alder) throw new Error("the customers did not move in");
    stockCrate(yard, VillagerJob.Bakery, crate);
    await standAt(yard, awayPosition);
    return { yard, rowan, alder };
}

/** The day's tally of `job`'s customer's visits. */
export const readVisits = (
    { farm }: Pick<Farmyard, "farm">,
    job: VillagerJob,
) => farm.world.get(DayTallyTrait)?.bakery[job];

/** Sets the hour to `hour`, the clock running on. */
export function setHour({ farm }: Pick<Farmyard, "farm">, hour: number) {
    setTimeOfDay(requireAuthority(farm.world), hour);
    stepSeconds(farm, 0.1);
}

/** Sets the hour to a second before `villager` sets out for the stop that
 *  begins at `hour`, however late they are for it. */
export function setHourBeforeStop(
    yard: Pick<Farmyard, "farm">,
    villager: Entity,
    hour: number,
) {
    setHour(yard, hour - 0.1);
    const setOutHour = readVillagerDay(villager)?.nextStopAtHour ?? NaN;
    expect(setOutHour).toBeGreaterThanOrEqual(hour);
    expect(setOutHour).toBeLessThanOrEqual(hour + maxLateHours);
    setHour(yard, setOutHour - 24 / readDaySeconds(yard));
}

/** Open grass south of Elsie's lane, nearly 4 m from every point of
 *  Rowan's noon walk from the fields to the crate. */
export const bakerAsideAt = { x: 12, z: -3 };

/** Stands Elsie at `bakerAsideAt` and holds her there for a day, so the
 *  waited visit's crate holds what the test stocked. Her oven, larder
 *  and crate, her house door and her post all lie on Rowan's way, and a
 *  villager standing on another's way holds his walk until his stop
 *  ends, so where she happens to stand would decide the visit. Held,
 *  her first pudding still lands after the visit, as in live play. */
export function standBakerOffRowansWay(yard: Farmyard) {
    const world = yard.farm.world;
    const baker = findBaker(yard) ?? expect.unreachable("no baker");
    const y = baker.get(TransformTrait)?.position.y ?? 0;
    teleport(requireAuthority(world), baker, {
        position: { x: bakerAsideAt.x, y, z: bakerAsideAt.z },
        keepVelocity: false,
    });
    setTrait(requireAuthority(world), baker, VillagerTrait, {
        resumeAtSeconds: readGameSeconds(world) + readDaySeconds(yard),
    });
}

/** How far Elsie stands from `bakerAsideAt`. */
export function readBakerSpot(yard: Farmyard) {
    const at = findBaker(yard)?.get(TransformTrait)?.position;
    return at
        ? Math.hypot(at.x - bakerAsideAt.x, at.z - bakerAsideAt.z)
        : Infinity;
}

/** Steps until `job`'s customer has made a visit, bought or missed. */
export const stepUntilVisited = (yard: Farmyard, job: VillagerJob) =>
    stepUntil(yard.farm, () => !!readVisits(yard, job), { maxSeconds: 120 });

/** The villager who works `job`. */
export const findCustomer = (
    { farm }: Pick<Farmyard, "farm">,
    job: VillagerJob,
) =>
    farm.world
        .query(VillagerTrait)
        .find((entity) => entity.get(VillagerJobTrait)?.job === job) ??
    expect.unreachable(`no villager works ${job}`);

/** `stepUntilVisited`, `villager` stood at the crate as it sets out. */
export const stepUntilServed = (
    yard: Farmyard,
    job: VillagerJob,
    villager: Entity,
) => stepStanding(yard, villager, () => !!readVisits(yard, job));

/** Sleeps at the village inn from `hour`, paid, through the morning's
 *  report. Returns the report's day. */
export async function sleepAtInn(yard: Farmyard, hour: number) {
    give(yard, {}, 20);
    await standAtDoorAt(yard, hour);
    press(yard, findDoor(yard));
    stepSeconds(yard.farm, sleepBeats.fallSeconds + sleepBeats.darkSeconds);
    const report = yard.farm.world.get(NightReportTrait)?.day;
    stepSeconds(yard.farm, reportSeconds + sleepBeats.riseSeconds + 0.2);
    await act(async () => undefined);
    return report;
}

//  Alder's visit, after work, is the night's one: no visit stands between
//  its end and the wake.
export const crateForNight = {
    [FarmItem.CarrotCake]: 1,
    [FarmItem.CornMuffin]: 1,
};
