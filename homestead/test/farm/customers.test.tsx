// @vitest-environment node
import { expect } from "vitest";
import { findTimeOfDay, Npc } from "@spawnite/engine";
import {
    hasTrait,
    InactiveTrait,
    readGameSeconds,
    requireAuthority,
    setTrait,
    stepSeconds,
    stepUntil,
    teleport,
    WalletTrait,
    type Entity,
} from "@spawnite/engine/core";
import {
    ComeOutPoint,
    readComeOutPoint,
} from "../../src/kits/diorama-village/doors";
import {
    isAtScheduledStop,
    isScheduledAtPlace,
    readVillagerDay,
    Villager,
} from "../../src/kits/diorama-village";
import {
    bakeryCustomers,
    BakeryMiss,
    BakeryCustomersTrait,
    choosePastry,
    planVisits,
    skipServedVisits,
    settleVisits,
    type VisitSeries,
} from "../../src/farm/customers";
import {
    afterWorkHours,
    bakeryCounter,
    customerDays,
    eveningHours,
    jobDays,
    jobHours,
    villageDoors,
} from "../../src/farm/days";
import { bakeryRules } from "../../src/farm/bakeryJob";
import { VillageHouse } from "../../src/farm/houses";
import { FarmItem, itemPrices } from "../../src/farm/items";
import { VillagerJob } from "../../src/farm/jobs";
import { DayTallyTrait } from "../../src/farm/tally";
import { readAreaCoins } from "../../src/farm/areaCoins";
import { readFarmHours } from "../../src/farm/farmHours";
import { FarmMap } from "../../src/farm/maps";
import { Village } from "../../src/scenes/Village";
import {
    awayPosition,
    puddingLarder,
    readBakerCrate,
    stockLarder,
} from "./bakeryYard";
import { WelcomeBackTrait } from "../../src/farm/closedTime";
import {
    closeSaveFor,
    it,
    leavingSeconds,
    leaveEarlier,
    openSavedFarm,
    readCoins,
    readRecord,
    repairHouse,
    spendAwayFrom,
    standAt,
    stepStanding,
    travel,
    onRoad,
    type Farmyard,
} from "./farmyard";

import {
    crateForNight,
    findCustomer,
    openCustomers,
    readDaySeconds,
    readVisits,
    setHour,
    setHourBeforeStop,
    sleepAtInn,
    stepUntilServed,
    stepUntilVisited,
} from "./customersYard";

//  The village bakery's customers: Rowan at noon and Alder after work
//  walk to the crate and take a pastry, which pays its stall price into
//  the player's wallet. The baker's larder stands empty, so the crate
//  holds what each test stocks and nothing more.

const pastries = (goods: Partial<Record<FarmItem, number>>) => goods;

it("takes the favourite where the crate holds it, else the dearest pastry, else none", () => {
    expect(
        choosePastry(
            pastries({ [FarmItem.CornMuffin]: 1, [FarmItem.BreadPudding]: 1 }),
            FarmItem.CornMuffin,
        ),
    ).toBe(FarmItem.CornMuffin);
    expect(
        choosePastry(
            pastries({ [FarmItem.ApplePie]: 3, [FarmItem.CarrotCake]: 1 }),
            FarmItem.CornMuffin,
        ),
    ).toBe(FarmItem.CarrotCake);
    expect(choosePastry({}, FarmItem.CornMuffin)).toBeNull();
    for (const rules of Object.values(bakeryCustomers))
        expect(itemPrices[rules.favourite]).toBeGreaterThan(0);
});

/** One batch landing in the crate at `atSeconds` of a span. */
interface Landing {
    atSeconds: number;
    goods: Partial<Record<FarmItem, number>>;
}

/** The visits of `series` through a span of `seconds`, with `landings`
 *  stacked in the crate as they land, in the order the jobs' run calls
 *  `settleVisits`: the visits that arrive by a landing, then the landing,
 *  then the rest. The pastries each job's customer took and the coins. */
function settleSpan(
    goods: Partial<Record<FarmItem, number>>,
    series: VisitSeries[],
    landings: Landing[],
    seconds: number,
) {
    let crate = goods;
    let left = series;
    const bought: Partial<Record<VillagerJob, FarmItem[]>> = {};
    const missed: Partial<Record<VillagerJob, number>> = {};
    let coins = 0;
    const settle = (throughSeconds: number) => {
        const result = settleVisits({
            goods: crate,
            series: left,
            throughSeconds,
        });
        crate = result.goods;
        left = result.series;
        for (const visit of result.visits) {
            coins += visit.coins * visit.count;
            if (visit.item) (bought[visit.job] ??= []).push(visit.item);
            else missed[visit.job] = (missed[visit.job] ?? 0) + visit.count;
        }
    };
    for (const landing of landings) {
        if (landing.atSeconds > seconds) break;
        settle(landing.atSeconds);
        crate = { ...crate };
        for (const [item, count] of Object.entries(landing.goods) as [
            FarmItem,
            number,
        ][])
            crate[item] = (crate[item] ?? 0) + count;
    }
    settle(seconds);
    return { bought, missed, coins, crate };
}

/** A customer's one visit, arriving at `arrivalSeconds`. */
const visitAt = (job: VillagerJob, arrivalSeconds: number): VisitSeries => ({
    job,
    arrivalSeconds,
    everySeconds: 1000,
    left: 1,
    isLastCurrent: false,
    isLate: false,
});

it.each([
    {
        name: "a favourite landing before the visit is the pastry waiting sells",
        goods: { [FarmItem.BreadPudding]: 1 },
        series: [visitAt(VillagerJob.Woodlot, 300)],
        landings: [{ atSeconds: 200, goods: { [FarmItem.CarrotCake]: 1 } }],
        bought: { [VillagerJob.Woodlot]: [FarmItem.CarrotCake] },
        missed: {},
    },
    {
        name: "a dearer pastry landing after the visit is not sold to it",
        goods: { [FarmItem.ApplePie]: 1 },
        series: [visitAt(VillagerJob.Fields, 100)],
        landings: [{ atSeconds: 150, goods: { [FarmItem.BreadPudding]: 5 } }],
        bought: { [VillagerJob.Fields]: [FarmItem.ApplePie] },
        missed: {},
    },
    {
        name: "an empty crate filled mid-span misses the visit before and serves the one after",
        goods: {},
        series: [
            visitAt(VillagerJob.Fields, 100),
            visitAt(VillagerJob.Woodlot, 300),
        ],
        landings: [{ atSeconds: 200, goods: { [FarmItem.CornMuffin]: 1 } }],
        bought: { [VillagerJob.Woodlot]: [FarmItem.CornMuffin] },
        missed: { [VillagerJob.Fields]: 1 },
    },
    {
        name: "two customers and one pastry: the earlier arrival buys",
        goods: { [FarmItem.CornMuffin]: 1 },
        series: [
            visitAt(VillagerJob.Fields, 250),
            visitAt(VillagerJob.Woodlot, 120),
        ],
        landings: [],
        bought: { [VillagerJob.Woodlot]: [FarmItem.CornMuffin] },
        missed: { [VillagerJob.Fields]: 1 },
    },
    {
        name: "a visit that cannot reach the crate within its stop misses it late, the crate kept",
        goods: { [FarmItem.CornMuffin]: 1 },
        series: [{ ...visitAt(VillagerJob.Fields, 400), isLate: true }],
        landings: [],
        bought: {},
        missed: { [VillagerJob.Fields]: 1 },
        crate: { [FarmItem.CornMuffin]: 1 },
    },
    {
        name: "a visit arriving after the span ends is left to live play",
        goods: { [FarmItem.CornMuffin]: 1 },
        series: [visitAt(VillagerJob.Fields, 1200)],
        landings: [],
        bought: {},
        missed: {},
    },
])(
    "settles the visits in time order with the batches: $name",
    ({ goods, series, landings, bought, missed, crate }) => {
        const settled = settleSpan(goods, series, landings, 1000);
        expect(settled.bought).toEqual(bought);
        expect(settled.missed).toEqual(missed);
        if (crate) expect(settled.crate).toEqual(crate);
        const sold = Object.values(settled.bought).flat();
        expect(settled.coins).toBe(
            sold.reduce((sum, item) => sum + (itemPrices[item] ?? 0), 0),
        );
    },
);

it("counts the misses of a long span with an empty crate at once, then serves after a landing", () => {
    const daily: VisitSeries = {
        job: VillagerJob.Fields,
        arrivalSeconds: 100,
        everySeconds: 1000,
        left: 1e6,
        isLastCurrent: false,
        isLate: false,
    };
    const settled = settleSpan(
        {},
        [daily],
        [{ atSeconds: 5050, goods: { [FarmItem.CornMuffin]: 2 } }],
        1e9,
    );
    expect(settled.missed).toEqual({ [VillagerJob.Fields]: 1e6 - 2 });
    expect(settled.bought).toEqual({
        [VillagerJob.Fields]: [FarmItem.CornMuffin, FarmItem.CornMuffin],
    });
});

/** A day of 2400 s, so an hour is 100 s, and a walk to the crate of 75 s
 *  along the map's route: a visit chooses from the crate and pays as the
 *  walk reaches it, as live play's does. */
const planDay = { daySeconds: 2400, walkSeconds: 75 };
const arrival = 300 + 75;
const atStart = { fromSeconds: 0, walkSeconds: 75 };

it.each([
    {
        name: "a stop that begins inside the span chooses at its walk's arrival",
        shifts: [{ startSeconds: 300, endSeconds: 400 }],
        seconds: 1000,
        series: [{ arrivalSeconds: arrival, left: 1, isLastCurrent: false }],
    },
    {
        name: "a span that ends on the walk counts no visit",
        shifts: [{ startSeconds: 300, endSeconds: 400 }],
        seconds: 350,
        series: [],
    },
    {
        name: "a span that ends just past the walk's arrival counts the visit, as waiting does",
        shifts: [{ startSeconds: 300, endSeconds: 400 }],
        seconds: 376,
        series: [{ arrivalSeconds: arrival, left: 1, isLastCurrent: true }],
    },
    {
        name: "a span that ends at the crate counts the visit, its stop still standing",
        shifts: [{ startSeconds: 300, endSeconds: 400 }],
        seconds: 397,
        series: [{ arrivalSeconds: arrival, left: 1, isLastCurrent: true }],
    },
    {
        name: "a stop seeded past its hour still stands just before its own end",
        shifts: [{ startSeconds: 300, endSeconds: 410 }],
        seconds: 405,
        series: [{ arrivalSeconds: arrival, left: 1, isLastCurrent: true }],
    },
    {
        name: "a stop seeded past its hour no longer stands just after its own end",
        shifts: [{ startSeconds: 300, endSeconds: 410 }],
        seconds: 412,
        series: [{ arrivalSeconds: arrival, left: 1, isLastCurrent: false }],
    },
    {
        name: "a visit under way and settled as the span begins counts again only the next day",
        shifts: [
            { startSeconds: 0, endSeconds: 40 },
            { startSeconds: 2340, endSeconds: 2440 },
        ],
        seconds: 3000,
        isSettledAtStart: true,
        series: [{ arrivalSeconds: 2340 + 75, left: 1, isLastCurrent: false }],
    },
    {
        name: "a visit under way from where the customer stands arrives by what is left of its walk",
        shifts: [
            { startSeconds: 0, endSeconds: 40 },
            { startSeconds: 2340, endSeconds: 2440 },
        ],
        seconds: 1000,
        inFlightWalk: { fromSeconds: 0, walkSeconds: 20 },
        series: [{ arrivalSeconds: 20, left: 1, isLastCurrent: false }],
    },
    {
        name: "a visit under way from where the customer stands whose walk outlasts its stop misses it late at the stop's end",
        shifts: [
            { startSeconds: 0, endSeconds: 40 },
            { startSeconds: 2340, endSeconds: 2440 },
        ],
        seconds: 1000,
        inFlightWalk: { fromSeconds: 0, walkSeconds: 45 },
        series: [
            { arrivalSeconds: 40, left: 1, isLastCurrent: false, isLate: true },
        ],
    },
    {
        name: "a visit under way from its stop's start arrives the planned walk after it",
        shifts: [{ startSeconds: 0, endSeconds: 40 }],
        seconds: 1000,
        inFlightWalk: { fromSeconds: -30, walkSeconds: 50 },
        series: [{ arrivalSeconds: 20, left: 1, isLastCurrent: false }],
    },
    {
        name: "a visit under way from its stop's start whose planned walk outlasts the stop misses it late",
        shifts: [{ startSeconds: 0, endSeconds: 40 }],
        seconds: 1000,
        inFlightWalk: { fromSeconds: -30, walkSeconds: 75 },
        series: [
            { arrivalSeconds: 40, left: 1, isLastCurrent: false, isLate: true },
        ],
    },
    {
        name: "a visit under way and late is left to live play while its stop stands",
        shifts: [{ startSeconds: 0, endSeconds: 40 }],
        seconds: 30,
        inFlightWalk: { fromSeconds: 0, walkSeconds: 45 },
        series: [],
    },
    {
        name: "a long span counts one visit a day",
        shifts: [{ startSeconds: 300, endSeconds: 400 }],
        seconds: arrival + 2400 * 9,
        series: [{ arrivalSeconds: arrival, left: 10, isLastCurrent: true }],
    },
])(
    "plans the visits through a span: $name",
    ({ shifts, seconds, isSettledAtStart, inFlightWalk, series }) => {
        expect(
            planVisits({
                ...planDay,
                job: VillagerJob.Fields,
                shifts,
                seconds,
                inFlightWalk: inFlightWalk ?? atStart,
                isSettledAtStart: isSettledAtStart ?? false,
            }),
        ).toMatchObject(
            series.map((one) => ({
                isLate: false,
                ...one,
                job: VillagerJob.Fields,
                everySeconds: planDay.daySeconds,
            })),
        );
    },
);

it("plans a visit a settle is cut just after its arrival in the earlier part, once", () => {
    //  The stop opens at 100 and the walk takes 20: the visit arrives at
    //  120.
    const plan = (seconds: number) =>
        planVisits({
            job: VillagerJob.Fields,
            daySeconds: 2400,
            walkSeconds: 20,
            shifts: [{ startSeconds: 100, endSeconds: 300 }],
            seconds,
            inFlightWalk: { fromSeconds: 0, walkSeconds: 20 },
            isSettledAtStart: true,
        });
    expect(plan(119)).toEqual([]);
    expect(plan(122).map(({ left }) => left)).toEqual([1]);
    const later = plan(150);
    skipServedVisits(later, 122);
    expect(later.map(({ left }) => left)).toEqual([0]);
});

it("chooses a skipped visit's pastry from the crate as its walk reaches it, not from a batch landing after", () => {
    const series = planVisits({
        ...planDay,
        job: VillagerJob.Fields,
        shifts: [{ startSeconds: 300, endSeconds: 400 }],
        seconds: 1000,
        inFlightWalk: atStart,
        isSettledAtStart: false,
    });
    const settled = settleSpan(
        { [FarmItem.ApplePie]: 1 },
        series,
        [{ atSeconds: 385, goods: { [FarmItem.BreadPudding]: 1 } }],
        1000,
    );
    expect(settled.bought).toEqual({
        [VillagerJob.Fields]: [FarmItem.ApplePie],
    });
    expect(settled.crate).toEqual({ [FarmItem.BreadPudding]: 1 });
});

//  The cases that serve a customer at the crate stand them at each stop
//  as they set out, by `stepStanding`; customers.extended walks Rowan's
//  noon and Alder's evening to the crate.

it("sends Rowan to the crate at noon, takes a corn muffin and pays its stall price into the wallet, then sends him on", async ({
    scene,
}) => {
    const { yard, rowan } = await openCustomers(scene, {
        [FarmItem.CornMuffin]: 2,
        [FarmItem.BreadPudding]: 1,
    });
    const coins = readCoins(yard);
    setHourBeforeStop(yard, rowan, jobHours.noon);
    stepUntilServed(yard, VillagerJob.Fields, rowan);

    expect(readVillagerDay(rowan)?.schedule).toBe(
        customerDays[VillagerJob.Fields]?.name,
    );
    expect(readVillagerDay(rowan)?.isAtScheduledStop).toBe(true);
    expect(readBakerCrate(yard)).toEqual({
        [FarmItem.CornMuffin]: 1,
        [FarmItem.BreadPudding]: 1,
    });
    expect(readCoins(yard)).toBe(coins + 34);
    //  The player's wallet, not the customer's own.
    expect(rowan.get(WalletTrait)?.coins ?? 0).toBe(0);
    expect(readVisits(yard, VillagerJob.Fields)).toEqual({
        bought: { [FarmItem.CornMuffin]: 1 },
        coins: 34,
        missed: {},
    });
    //  Once a stop: standing on at the crate takes no second pastry.
    stepSeconds(yard.farm, 5);
    expect(readBakerCrate(yard)[FarmItem.CornMuffin]).toBe(1);
    setHour(yard, jobHours.afterNoon + 0.2);
    stepStanding(
        yard,
        rowan,
        () => !!readVillagerDay(rowan)?.isAtScheduledStop,
        90,
    );
    expect(readVillagerDay(rowan)?.place).toBe("fields");
}, 180_000);

it("turns Alder away after work with the crate empty, counting why, and pays nothing", async ({
    scene,
}) => {
    const { yard, alder } = await openCustomers(scene, {});
    const coins = readCoins(yard);
    setHourBeforeStop(yard, alder, jobHours.end);
    stepUntilServed(yard, VillagerJob.Woodlot, alder);

    expect(readVisits(yard, VillagerJob.Woodlot)).toEqual({
        bought: {},
        coins: 0,
        missed: { [BakeryMiss.CrateEmpty]: 1 },
    });
    expect(readCoins(yard)).toBe(coins);
}, 180_000);

it("keeps a customer's own day, with no visit, until the baker holds her job", async ({
    scene,
}) => {
    const yard = await openSavedFarm(scene, null, Village);
    const rowan = await repairHouse(yard, VillageHouse.Farmhand);
    if (!rowan) throw new Error("Rowan did not move in");
    setHour(yard, jobHours.noon + 0.3);
    stepSeconds(yard.farm, 2);

    expect(readVillagerDay(rowan)?.schedule).toBe(
        jobDays[VillagerJob.Fields]?.name,
    );
    expect(readVillagerDay(rowan)?.place).toBe("inn");
}, 120_000);

//  Rowan's door boxed in: the player on its step and a villager on each
//  shoulder, so the engine brings no capsule back out over a character.
const rowanDoor = villageDoors[VillageHouse.Farmhand];
const Stander = ({ at }: { at: ComeOutPoint }) => {
    const [x, z] = readComeOutPoint(rowanDoor, at);
    return (
        <Npc name={`Stander ${at}`} position={[x, 1.5, z]}>
            <Villager home={[x, 0, z]} wander={0} />
        </Npc>
    );
};
const BoxedVillage = () => (
    <>
        <Village />
        <Stander at={ComeOutPoint.RightShoulder} />
        <Stander at={ComeOutPoint.LeftShoulder} />
    </>
);

/** Sends Rowan home at 23:00, stood at his door as he sets out, and
 *  stands the player on its step once he is in. */
function keepIndoors(yard: Farmyard, rowan: Entity) {
    setHour(yard, 23);
    stepStanding(yard, rowan, () => hasTrait(rowan, InactiveTrait), 90);
    teleport(requireAuthority(yard.farm.world), yard.character, {
        position: { x: rowanDoor.step[0], y: 1.5, z: rowanDoor.step[2] },
        keepVelocity: false,
    });
    stepSeconds(yard.farm, 0.5);
}

it("sells nothing to a customer the player keeps indoors through their visit, and serves them once let out", async ({
    scene,
}) => {
    const { yard, rowan } = await openCustomers(
        scene,
        { [FarmItem.CornMuffin]: 1 },
        { Scene: BoxedVillage },
    );
    keepIndoors(yard, rowan);
    setHourBeforeStop(yard, rowan, jobHours.noon);
    //  Past his first try at the door's shoulders, about 4 s after he is due
    //  out, which the standers there refuse.
    stepSeconds(yard.farm, 6);

    expect(hasTrait(rowan, InactiveTrait)).toBe(true);
    expect(readVisits(yard, VillagerJob.Fields)).toBeUndefined();
    expect(readBakerCrate(yard)).toEqual({ [FarmItem.CornMuffin]: 1 });

    await standAt(yard, awayPosition);
    stepUntilServed(yard, VillagerJob.Fields, rowan);
    expect(readVisits(yard, VillagerJob.Fields)?.coins).toBe(34);
}, 240_000);

it("counts a customer the player keeps indoors past their visit's end as one who did not make it in time", async ({
    scene,
}) => {
    const { yard, rowan } = await openCustomers(
        scene,
        { [FarmItem.CornMuffin]: 1 },
        { Scene: BoxedVillage },
    );
    keepIndoors(yard, rowan);
    //  He sets out indoors at noon, and the stop ends at 13:00 with him
    //  still kept there.
    setHour(yard, jobHours.noon + 0.05);
    stepSeconds(yard.farm, 1);
    expect(readVisits(yard, VillagerJob.Fields)).toBeUndefined();
    setHour(yard, jobHours.afterNoon - 0.02);
    //  Still pending across the skipped part of the stop.
    expect(readVisits(yard, VillagerJob.Fields)).toBeUndefined();
    stepUntilVisited(yard, VillagerJob.Fields);

    expect(findTimeOfDay(yard.farm.world)).toBeGreaterThan(jobHours.noon + 0.9);
    expect(readVisits(yard, VillagerJob.Fields)).toEqual({
        bought: {},
        coins: 0,
        missed: { [BakeryMiss.Late]: 1 },
    });
    expect(readBakerCrate(yard)).toEqual({ [FarmItem.CornMuffin]: 1 });
}, 240_000);

it("counts Alder's visit through a night slept at the inn, as waiting through it sells, and keeps the rest of the crate", async ({
    scene,
}) => {
    const slept = await openCustomers(scene, crateForNight);
    const report = await sleepAtInn(slept.yard, jobHours.end - 0.4);

    expect(report?.bakery[VillagerJob.Woodlot]).toEqual({
        bought: { [FarmItem.CarrotCake]: 1 },
        coins: itemPrices[FarmItem.CarrotCake],
        missed: {},
    });
    expect(readBakerCrate(slept.yard)).toEqual({ [FarmItem.CornMuffin]: 1 });
    //  Rowan's noon fell outside the night.
    expect(report?.bakery[VillagerJob.Fields]).toBeUndefined();
    //  A sale in the hours slept counts toward the morning woken to.
    expect(readAreaCoins(slept.yard.farm.world, FarmMap.Village)).toBe(
        itemPrices[FarmItem.CarrotCake],
    );
}, 300_000);

it("counts the visits through the time away that waiting would see, and a long absence takes no more than the crate holds", async ({
    scene,
}) => {
    const { yard } = await openCustomers(scene, {
        [FarmItem.CornMuffin]: 1,
        [FarmItem.ApplePie]: 1,
    });
    //  Back at about 13:00 from an hour and a half before: Rowan's noon
    //  began in the time away, and Alder's evening did not.
    setHour(yard, jobHours.afterNoon);
    const back = await spendAwayFrom(scene, yard, {
        map: FarmMap.Village,
        seconds: (1.5 * readDaySeconds(yard)) / 24,
    });
    expect(readVisits(back, VillagerJob.Fields)?.bought).toEqual({
        [FarmItem.CornMuffin]: 1,
    });
    expect(readVisits(back, VillagerJob.Woodlot)).toBeUndefined();

    //  A month away: the run settles each visit of it.
    const far = await spendAwayFrom(scene, back, {
        map: FarmMap.Village,
        seconds: 30 * readDaySeconds(back),
    });
    const rowan = readVisits(far, VillagerJob.Fields);
    const alder = readVisits(far, VillagerJob.Woodlot);
    const bought =
        Object.keys(rowan?.bought ?? {}).length +
        Object.keys(alder?.bought ?? {}).length;
    expect(bought).toBe(2);
    expect(readBakerCrate(far)).toEqual({});
    expect(rowan?.missed[BakeryMiss.CrateEmpty]).toBeGreaterThan(25);
    expect(alder?.missed[BakeryMiss.CrateEmpty]).toBeGreaterThan(25);
}, 300_000);

it("sells a visit through the time away the pastry waiting sells, with Elsie's batches landing on either side of it", async ({
    scene,
}) => {
    //  One apple pie as the player leaves at 11:30, and Elsie bakes bread
    //  puddings through the time away: her first lands after Rowan's
    //  arrival in live play, so the run sells him the pie, as the
    //  extended file's wait does. She eats at the inn from noon, so her
    //  batch lands once she is back at 13:00.
    const { yard } = await openCustomers(scene, { [FarmItem.ApplePie]: 1 });
    stockLarder(yard, puddingLarder);
    setHour(yard, jobHours.afterNoon + 0.5);
    const back = await spendAwayFrom(scene, yard, {
        map: FarmMap.Village,
        seconds: (2 * readDaySeconds(yard)) / 24,
    });

    expect(readBakerCrate(back)[FarmItem.BreadPudding]).toBeGreaterThan(0);
    expect(readVisits(back, VillagerJob.Fields)).toEqual({
        bought: { [FarmItem.ApplePie]: 1 },
        coins: itemPrices[FarmItem.ApplePie],
        missed: {},
    });
}, 300_000);

it("pays what waiting pays through the time away that ends seconds after Rowan reaches the crate", async ({
    scene,
}) => {
    const crate = { [FarmItem.CornMuffin]: 1, [FarmItem.ApplePie]: 1 };
    //  Waited: from a second before Rowan sets out for noon until two
    //  seconds past his live arrival at the crate.
    const waited = await openCustomers(scene, crate);
    setHourBeforeStop(waited.yard, waited.rowan, jobHours.noon);
    const hour = findTimeOfDay(waited.yard.farm.world) ?? NaN;
    const from = readGameSeconds(waited.yard.farm.world);
    const coins = readCoins(waited.yard);
    stepUntil(
        waited.yard.farm,
        () => !!readVisits(waited.yard, VillagerJob.Fields),
        { maxSeconds: 120 },
    );
    stepSeconds(waited.yard.farm, 2);
    const seconds = readGameSeconds(waited.yard.farm.world) - from;
    const waitedVisit = readVisits(waited.yard, VillagerJob.Fields);
    const waitedCoins = readCoins(waited.yard) - coins;
    const waitedCrate = { ...readBakerCrate(waited.yard) };
    await waited.yard.farm.unmount();

    //  Skipped: the same hours spent away from the village.
    const { yard } = await openCustomers(scene, crate);
    setHour(yard, hour + (seconds * 24) / readDaySeconds(yard));
    const back = await spendAwayFrom(scene, yard, {
        map: FarmMap.Village,
        seconds: seconds - leavingSeconds,
    });

    expect(waitedVisit).toEqual({
        bought: { [FarmItem.CornMuffin]: 1 },
        coins: itemPrices[FarmItem.CornMuffin],
        missed: {},
    });
    expect(readVisits(back, VillagerJob.Fields)).toEqual(waitedVisit);
    expect(readCoins(back) - coins).toBe(waitedCoins);
    expect(readBakerCrate(back)).toEqual(waitedCrate);
}, 300_000);

it.for([
    { seconds: 100, puddings: bakeryRules.crateRoom - 1 },
    { seconds: 200, puddings: bakeryRules.crateRoom },
])(
    "starts Elsie's batch again through the time away once Rowan's noon frees a full crate, after her walk back and her bake: $seconds s from 11:30",
    { timeout: 300_000 },
    async ({ seconds, puddings }, { scene }) => {
        //  Live play sells Rowan his pudding 60 s from 11:30 and lands
        //  her batch at 109 s, after her walk back and a 30 s bake. A batch
        //  started at the sale, its walk skipped, lands by 90 s: the slot
        //  stays empty at 100 s and fills by 200 s. The extended file
        //  waits it out live.
        const { yard } = await openCustomers(scene, {
            [FarmItem.BreadPudding]: bakeryRules.crateRoom,
        });
        stockLarder(yard, puddingLarder);
        setHour(
            yard,
            jobHours.noon - 0.5 + (seconds * 24) / readDaySeconds(yard),
        );
        const back = await spendAwayFrom(scene, yard, {
            map: FarmMap.Village,
            seconds: seconds - leavingSeconds,
        });

        expect(readVisits(back, VillagerJob.Fields)?.bought).toEqual({
            [FarmItem.BreadPudding]: 1,
        });
        expect(readBakerCrate(back)[FarmItem.BreadPudding]).toBe(puddings);
    },
);

it("pays Rowan's visit from before the day's tally began on the walk back, and leaves it out of the tally", async ({
    scene,
}) => {
    const { yard } = await openCustomers(scene, { [FarmItem.ApplePie]: 1 });
    setHour(yard, jobHours.afterNoon);
    const there = await travel(
        scene,
        yard,
        onRoad(FarmMap.Village, FarmMap.Farm),
    );
    leaveEarlier(there, FarmMap.Village, (1.5 * readDaySeconds(yard)) / 24);
    //  As a wake on the farm starts the day's tally after the visit.
    const { world } = there.farm;
    setTrait(requireAuthority(world), world, DayTallyTrait, {
        fromHours: readFarmHours(world),
    });
    const coins = readCoins(there);
    const back = await travel(
        scene,
        there,
        onRoad(FarmMap.Farm, FarmMap.Village),
    );
    stepSeconds(back.farm, 0.5);

    expect(readCoins(back) - coins).toBeGreaterThanOrEqual(
        itemPrices[FarmItem.ApplePie] ?? Infinity,
    );
    expect(readVisits(back, VillagerJob.Fields)).toBeUndefined();
}, 300_000);

it.for([
    {
        name: "with stock, one sale",
        crate: { [FarmItem.CornMuffin]: 1 },
        visits: {
            bought: { [FarmItem.CornMuffin]: 1 },
            coins: itemPrices[FarmItem.CornMuffin] ?? 0,
            missed: {},
        },
    },
    {
        name: "with the crate empty, one miss",
        crate: {},
        visits: {
            bought: {},
            coins: 0,
            missed: { [BakeryMiss.CrateEmpty]: 1 },
        },
    },
])(
    "settles a visit once through a road trip that leaves on the walk to the crate and returns after its stop: $name",
    { timeout: 300_000 },
    async ({ crate, visits }, { scene }) => {
        const { yard, rowan } = await openCustomers(scene, crate);
        setHourBeforeStop(yard, rowan, jobHours.noon);
        stepUntil(
            yard.farm,
            () =>
                isScheduledAtPlace(rowan, bakeryCounter) &&
                !isAtScheduledStop(rowan, bakeryCounter) &&
                !!yard.farm.world.get(BakeryCustomersTrait)?.setOut[
                    VillagerJob.Fields
                ],
            { maxSeconds: 120 },
        );
        const there = await travel(
            scene,
            yard,
            onRoad(FarmMap.Village, FarmMap.Farm),
        );
        //  An hour and a half on the farm, the clock moved on and the
        //  village left that long before, in place of the wait.
        setHour(there, (findTimeOfDay(there.farm.world) ?? 0) + 1.5);
        leaveEarlier(
            there,
            FarmMap.Village,
            (1.5 * readDaySeconds(there)) / 24,
        );
        const back = await travel(
            scene,
            there,
            onRoad(FarmMap.Farm, FarmMap.Village),
        );
        stepSeconds(back.farm, 2);

        expect(findTimeOfDay(back.farm.world)).toBeGreaterThan(
            jobHours.noon + 1,
        );
        expect(readVisits(back, VillagerJob.Fields)).toEqual(visits);
    },
);

it("keeps the day's visits through a reload, and a customer at the crate as it loads buys no second pastry", async ({
    scene,
}) => {
    const { yard, rowan } = await openCustomers(scene, {
        [FarmItem.CornMuffin]: 2,
    });
    setHourBeforeStop(yard, rowan, jobHours.noon);
    stepUntilServed(yard, VillagerJob.Fields, rowan);
    const record = readRecord(yard.session);
    await yard.farm.unmount();

    const next = await openSavedFarm(scene, record, Village);
    stepSeconds(next.farm, 10);

    expect(readVisits(next, VillagerJob.Fields)?.coins).toBe(34);
    expect(readBakerCrate(next)).toEqual({ [FarmItem.CornMuffin]: 1 });
    expect(
        next.farm.world.get(BakeryCustomersTrait)?.lastVisits[
            VillagerJob.Fields
        ],
    ).toEqual(
        yard.farm.world.get(BakeryCustomersTrait)?.lastVisits[
            VillagerJob.Fields
        ],
    );
}, 240_000);

it("pays the wallet on a load the visit the welcome-back card counts through the hours the game stood closed", async ({
    scene,
}) => {
    const { yard } = await openCustomers(scene, { [FarmItem.ApplePie]: 1 });
    setHour(yard, jobHours.noon - 0.5);
    const coins = readCoins(yard);
    const closedSeconds = (1.5 * readDaySeconds(yard)) / 24;
    const record = readRecord(yard.session);
    await yard.farm.unmount();
    closeSaveFor(record, closedSeconds);

    const back = await openSavedFarm(scene, record, Village);
    const card = back.farm.world.get(WelcomeBackTrait);

    expect(card?.coins).toBe(itemPrices[FarmItem.ApplePie]);
    expect(readCoins(back)).toBe(coins + (card?.coins ?? 0));
    await back.farm.unmount();
}, 240_000);

it("serves a customer again on the next day's visit with no sleep between, through a save on the way", async ({
    scene,
}) => {
    const { yard, rowan } = await openCustomers(scene, {
        [FarmItem.CornMuffin]: 2,
    });
    setHourBeforeStop(yard, rowan, jobHours.noon);
    stepUntilServed(yard, VillagerJob.Fields, rowan);
    //  Awake through the night: the dawn turns the farm's day and the
    //  day's tally still holds the first visit.
    setHour(yard, 23.9);
    stepSeconds(yard.farm, 2);
    setHour(yard, 8);
    stepSeconds(yard.farm, 2);
    setHourBeforeStop(yard, rowan, jobHours.noon);
    stepUntil(
        yard.farm,
        () =>
            isScheduledAtPlace(rowan, bakeryCounter) &&
            !isAtScheduledStop(rowan, bakeryCounter),
        { maxSeconds: 120 },
    );
    const record = readRecord(yard.session);
    await yard.farm.unmount();

    const next = await openSavedFarm(scene, record, Village);
    stepStanding(
        next,
        findCustomer(next, VillagerJob.Fields),
        () => readBakerCrate(next)[FarmItem.CornMuffin] !== 1,
    );

    expect(readBakerCrate(next)).toEqual({});
    expect(readVisits(next, VillagerJob.Fields)?.coins).toBe(
        2 * (itemPrices[FarmItem.CornMuffin] ?? 0),
    );
}, 300_000);

it("keeps a visit a save made on the way to the crate, and buys it after the reload", async ({
    scene,
}) => {
    const { yard, rowan } = await openCustomers(scene, {
        [FarmItem.CornMuffin]: 2,
    });
    setHourBeforeStop(yard, rowan, jobHours.noon);
    stepUntil(
        yard.farm,
        () =>
            isScheduledAtPlace(rowan, bakeryCounter) &&
            !isAtScheduledStop(rowan, bakeryCounter),
        { maxSeconds: 120 },
    );
    const record = readRecord(yard.session);
    await yard.farm.unmount();

    const next = await openSavedFarm(scene, record, Village);
    //  Walked live: a walk that stalls on the reload fails here.
    stepUntilVisited(next, VillagerJob.Fields);

    expect(readVisits(next, VillagerJob.Fields)).toEqual({
        bought: { [FarmItem.CornMuffin]: 1 },
        coins: itemPrices[FarmItem.CornMuffin],
        missed: {},
    });
}, 240_000);

it("keeps an hour at the crate after work, before the fire", () => {
    const alder = customerDays[VillagerJob.Woodlot];
    expect(alder?.stops.map(({ fromHour }) => fromHour)).toEqual([
        jobHours.start,
        jobHours.noon,
        jobHours.afterNoon,
        jobHours.end,
        jobHours.end + afterWorkHours,
        jobHours.end + afterWorkHours + eveningHours,
    ]);
});
