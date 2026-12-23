import {
    findTimeOfDay,
    readGameSeconds,
    removeTrait,
    requireAuthority,
    setTrait,
    teleport,
    type AuthoritativeStep,
} from "@spawnite/engine/core";
import type { Scene } from "@spawnite/engine/testing";
import { describe, expect } from "vitest";
import { farmDaySeconds } from "../../src/farm/closedTime";
import { readLandCrateRoom } from "../../src/farm/crateOutlet";
import {
    BakeryCustomersTrait,
    readBakeryVisits,
} from "../../src/farm/customers";
import { bakeryRules } from "../../src/farm/bakeryJob";
import { jobRules } from "../../src/farm/farmJob";
import { HillHouse } from "../../src/farm/hill";
import { FarmItem, itemPrices } from "../../src/farm/items";
import { readKeptLand, readStandingLand } from "../../src/farm/jobLand";
import { type JobLand } from "../../src/farm/jobs/land";
import { brookPlaces, jobDays } from "../../src/farm/days";
import { readKeptMap, writeKeptMap } from "../../src/farm/keptLand";
import { settleKeptMaps } from "../../src/farm/keptRun";
import {
    findStationPlace,
    JobTrait,
    measureWalkSeconds,
    VillagerJob,
    type JobCursor,
} from "../../src/farm/jobs";
import { LarderKind } from "../../src/farm/larder";
import { FarmMap } from "../../src/farm/maps";
import { stallGoods } from "../../src/farm/plot";
import { foundryOrder, readShipReserve } from "../../src/farm/quay";
import { readFarmHours } from "../../src/farm/farmHours";
import { VillageHouse } from "../../src/farm/houses";
import {
    createEmptyNightRun,
    DayTallyTrait,
    type NightRun,
} from "../../src/farm/tally";
import {
    advanceJob,
    createJobStepper,
    findStandingVillager,
    readJobWalks,
    readWorkHours,
    runTimeline,
    villagerJobs,
} from "../../src/farm/villagerJobs";
import { findWorkSecond, readDaySeconds } from "../../src/farm/workHours";
import { breadPudding, villageBakery } from "../../src/farm/workshops";
import { RequestBoardTrait, readShifts } from "../../src/kits/diorama-village";
import {
    bakeryPace,
    openBakeryVillage,
    openWorkingBakery,
    stockCrate,
    stockLarder,
} from "./bakeryYard";
import { farmPace } from "./farmJobYard";
import {
    it,
    leaveEarlier,
    onRoad,
    openFarm,
    readCoins,
    readRecord,
    repairHouse,
    walkRoad,
} from "./farmyard";
import { fieldsPace } from "./fieldsYard";
import { openHillJob, readShip, stockStore } from "./harbourYard";
import {
    crateJobs,
    expectFullCrateSettles,
    expectSplitSettles,
    firstBakes,
    fullCrateOvens,
    readBothLands,
    readGround,
    readStations,
    runInStep,
    splitJobs,
    villageMilliseconds,
} from "./jobLandYard";

//  A job's run reads one map's land through its port, the scene's
//  entities while it stands and its record in the land save once the
//  player leaves it. These hold the two to one set of rules: the record
//  and its layout read what the scene stands, and a run over each lands
//  the same goods and ends at the same cursor.

/** The decimal digits of a second two cursors agree to. */
const microsecondDigits = 6;

describe("a kept map's record", () => {
    it.for(crateJobs)(
        "reads the stations the scene stands, for $job",
        { timeout: villageMilliseconds },
        async ({ job, pace }, { scene }) => {
            const yard = await pace.open(scene);
            const stations = runInStep(yard, (step) => {
                const { standing, kept } = readBothLands(step, pace.map);
                expect(kept.readVillager(job)?.isWorking).toBe(true);
                return {
                    standing: readStations(standing, pace.map),
                    kept: readStations(kept, pace.map),
                };
            });
            expect(stations.kept).toEqual(stations.standing);
        },
    );

    it("refuses the mine, which has no layout", async ({ scene }) => {
        const { farm } = await openFarm(scene);
        expect(() => readKeptLand(farm.world, FarmMap.Mine)).toThrow(
            /mine's jobs have no record backing/,
        );
    });
});

describe("a job's run", () => {
    it.for([
        ...crateJobs.map((entry) => ({ ...entry, label: entry.job })),
        ...firstBakes,
    ])(
        "lands the same goods and cursor over the record as over the scene, for $label",
        { timeout: villageMilliseconds },
        async ({ job, pace }, { scene }) => {
            const yard = await pace.open(scene);
            const { world } = yard.farm;
            //  A kept map has no villager standing, so its run takes no
            //  first walk: stood at the first station it would walk to,
            //  the standing one takes none either.
            const villager = findStandingVillager(world, job);
            const first =
                villager &&
                findStationPlace(
                    villagerJobs[job].readWork(world, villager).station ??
                        undefined,
                );
            if (villager && first)
                teleport(requireAuthority(world), villager, {
                    position: { x: first[0], y: first[1] + 0.5, z: first[2] },
                });
            const options = {
                job,
                seconds: readDaySeconds(world) ?? 0,
                fromHour: findTimeOfDay(world) ?? null,
                fromDay: 0,
                isMapStood: false,
                visits: undefined,
                cursor: undefined,
            };
            const standingRun = createEmptyNightRun();
            const keptRun = createEmptyNightRun();
            const ran = runInStep(yard, (step) => {
                const { standing, kept } = readBothLands(step, pace.map);
                return {
                    standing: advanceJob(step, standing, {
                        ...options,
                        run: standingRun,
                    }),
                    kept: advanceJob(step, kept, { ...options, run: keptRun }),
                    standingStations: readStations(standing, pace.map),
                    keptStations: readStations(kept, pace.map),
                };
            });
            expect(standingRun.stacked[job]).toBeDefined();
            expect(keptRun).toEqual(standingRun);
            //  A scene's entity holds its place at single precision, the
            //  layout at double, so a walk differs by under a microsecond.
            const { standing: standingCursor, kept: keptCursor } = ran;
            expect(keptCursor?.landedUnits).toBe(standingCursor?.landedUnits);
            expect(keptCursor?.labourFromSeconds).toBeCloseTo(
                standingCursor?.labourFromSeconds ?? NaN,
                microsecondDigits,
            );
            expect(keptCursor?.stationFreeSeconds).toBeCloseTo(
                standingCursor?.stationFreeSeconds ?? NaN,
                microsecondDigits,
            );
            expect(ran.keptStations).toEqual(ran.standingStations);
        },
    );
});

describe("a job's hours through skipped time", () => {
    it(
        "start each shift after the walk from the stop before it, as live play's villager walks there first",
        async ({ scene }) => {
            const yard = await bakeryPace.open(scene);
            const fromHour = 11;
            const read = runInStep(yard, (step) => {
                const land = readStandingLand(step.world);
                const villager = land.readVillager(VillagerJob.Bakery);
                const schedule = jobDays[VillagerJob.Bakery];
                const daySeconds = readDaySeconds(step.world);
                if (!villager?.key || !schedule || !daySeconds)
                    throw new Error("no baker with a day on the village");
                return {
                    hours: readWorkHours(land, {
                        job: VillagerJob.Bakery,
                        fromHour,
                    }),
                    raw: readShifts(schedule, brookPlaces.bakery, {
                        villager: villager.key,
                        fromHour,
                        seconds: daySeconds,
                        dayLengthSeconds: daySeconds,
                    }),
                    speed: villager.speed,
                };
            });
            //  11:00 at her work, the inn at noon, back at 13:00.
            const [first, afterNoon] = read.hours?.dayShifts ?? [];
            const walk = measureWalkSeconds({
                speed: read.speed,
                from: brookPlaces.inn.at,
                to: brookPlaces.bakery.at,
            });
            expect(walk).toBeGreaterThan(1);
            expect(first).toEqual(read.raw[0]);
            expect(afterNoon?.startSeconds).toBeCloseTo(
                (read.raw[1]?.startSeconds ?? NaN) + walk,
                6,
            );
            expect(afterNoon?.endSeconds).toBe(read.raw[1]?.endSeconds);
        },
        villageMilliseconds,
    );
});

describe("a kept run's own land", () => {
    it(
        "works the customers' hours by the record's baker, not the world's",
        async ({ scene }) => {
            const yard = await fieldsPace.open(scene);
            const baker = await openBakeryVillage(yard);
            const fromHour = findTimeOfDay(yard.farm.world) ?? null;
            const options = { job: VillagerJob.Fields, fromHour };
            const hours = runInStep(yard, (step) => {
                const { kept } = readBothLands(step, FarmMap.Village);
                const withBaker = readWorkHours(kept, options);
                //  Elsie leaves her job on the scene, and the kept village
                //  keeps her at it.
                removeTrait(step, baker, JobTrait);
                return {
                    withBaker,
                    kept: readWorkHours(kept, options),
                    standing: readWorkHours(
                        readStandingLand(step.world),
                        options,
                    ),
                };
            });
            expect(hours.withBaker).not.toBeNull();
            expect(hours.kept).toEqual(hours.withBaker);
            expect(hours.standing).not.toEqual(hours.withBaker);
        },
        villageMilliseconds,
    );

    it(
        "reads the requests pinned as the player left, not as they stand since",
        async ({ scene }) => {
            const yard = await farmPace.open(scene);
            const read = runInStep(yard, (step) => {
                const { standing, kept } = readBothLands(step, FarmMap.Farm);
                const left = { ...kept.readPinnedItems() };
                //  Every request on the board filled since.
                for (const board of step.world.query(RequestBoardTrait)) {
                    const record = board.get(RequestBoardTrait);
                    if (record)
                        setTrait(step, board, RequestBoardTrait, {
                            ...record,
                            slots: record.slots.map((slot) => ({
                                ...slot,
                                request: null,
                            })),
                        });
                }
                return {
                    left,
                    kept: { ...kept.readPinnedItems() },
                    standing: { ...standing.readPinnedItems() },
                };
            });
            expect(Object.keys(read.left).length).toBeGreaterThan(0);
            expect(read.kept).toEqual(read.left);
            expect(read.standing).toEqual({});
        },
        villageMilliseconds,
    );

    it(
        "refuses a job of another map",
        async ({ scene }) => {
            const yard = await farmPace.open(scene);
            expect(() =>
                runInStep(yard, (step) =>
                    advanceJob(step, readBothLands(step, FarmMap.Farm).kept, {
                        job: VillagerJob.Quay,
                        seconds: 60,
                        fromHour: null,
                        fromDay: 0,
                        isMapStood: false,
                        run: createEmptyNightRun(),
                        visits: undefined,
                        cursor: undefined,
                    }),
                ),
            ).toThrow(/runs on the harbour, not over the farm's land/);
        },
        villageMilliseconds,
    );

    it(
        "keeps a full crate's job waiting, and wakes it at the next settle after the walk back once room frees",
        async ({ scene }) => {
            const yard = await farmPace.open(scene);
            const seconds = 100;
            const options = {
                job: VillagerJob.Farm,
                fromHour: null,
                fromDay: 0,
                isMapStood: false,
                visits: undefined,
                inParts: true,
            };
            const ran = runInStep(yard, (step) => {
                const { kept } = readBothLands(step, FarmMap.Farm);
                const room = readLandCrateRoom(
                    kept,
                    VillagerJob.Farm,
                    jobRules.crateLoaves,
                );
                kept.addCrateGoods(step, VillagerJob.Farm, {
                    [FarmItem.Bread]: room,
                });
                const full = advanceJob(step, kept, {
                    ...options,
                    seconds,
                    run: createEmptyNightRun(),
                    cursor: undefined,
                });
                kept.takeCrateGoods(step, VillagerJob.Farm, {
                    item: FarmItem.Bread,
                    count: room,
                });
                const woken = advanceJob(step, kept, {
                    ...options,
                    fromSeconds: seconds,
                    seconds: seconds + 1,
                    run: createEmptyNightRun(),
                    cursor: full,
                });
                return {
                    full,
                    woken,
                    walks: readJobWalks(kept, { job: VillagerJob.Farm }),
                };
            });
            expect(ran.full?.batch).toBeNull();
            expect(ran.full?.labourFromSeconds).toBeLessThan(seconds);
            //  Her round reads the land as its labour starts.
            expect(ran.woken?.claimAtSeconds).toBe(
                seconds + ran.walks.returnSeconds,
            );
            expect(ran.woken?.labourFromSeconds).toBe(
                seconds + ran.walks.returnSeconds,
            );
        },
        villageMilliseconds,
    );
});

//  jobLand.extended cuts each span in eight more ways.
describe("a kept map's settle in parts", () => {
    it.for(splitJobs)(
        "lands what one settle lands, cut in half and in three, for $label",
        { timeout: villageMilliseconds },
        (entry, { scene }) => expectSplitSettles(scene, entry, false),
    );

    it.for(fullCrateOvens)(
        "lands $label oven a full crate held at one second, the span cut each side of the room a cart frees",
        { timeout: villageMilliseconds },
        ({ bakeSeconds }, { scene }) =>
            expectFullCrateSettles(scene, bakeSeconds, false),
    );
});

describe("a kept village's bakery customers", () => {
    it(
        "buy through a settle in parts what one settle sells them, wherever the span is cut, and pay each visit as its walk reaches the crate",
        { timeout: villageMilliseconds },
        async ({ scene }) => {
            const yard = await bakeryPace.open(scene);
            for (const house of [
                VillageHouse.Farmhand,
                VillageHouse.Woodcutter,
            ])
                if (!(await repairHouse(yard, house)))
                    throw new Error(`no one moved into the ${house} house`);
            stockCrate(yard, VillagerJob.Bakery, {
                [FarmItem.CornMuffin]: 1,
                [FarmItem.CarrotCake]: 1,
            });
            const { world } = yard.farm;
            const seconds = readDaySeconds(world) ?? 0;
            const fromHour = findTimeOfDay(world) ?? null;
            const settled = runInStep(yard, (step) => {
                const { kept } = readBothLands(step, FarmMap.Village);
                //  Cuts a hundredth of a second each side of the first
                //  visit's arrival, the second live play's walk reaches
                //  the crate.
                const arrivalSeconds =
                    readBakeryVisits(step, kept, {
                        seconds,
                        fromSeconds: 0,
                        fromHour,
                        fromDay: 0,
                        isMapStood: false,
                    })?.readNextSeconds() ?? Infinity;
                const cuts = [
                    ...[1, 2, 3, 4, 5, 6, 7].map((part) => [
                        (seconds * part) / 8,
                    ]),
                    [arrivalSeconds - 0.01],
                    [arrivalSeconds + 0.01],
                ];
                const start = structuredClone(
                    readKeptMap(world, FarmMap.Village),
                );
                const tally = structuredClone(world.get(DayTallyTrait));
                const customers = structuredClone(
                    world.get(BakeryCustomersTrait),
                );
                if (!start || !tally || !customers)
                    throw new Error("the village keeps no land");
                /** Settles the bakery's job and its visits from the
                 *  leaving, in a settle ending at each of `ends`. */
                const settle = (ends: readonly number[]) => {
                    writeKeptMap(step, world, {
                        map: FarmMap.Village,
                        part: start,
                    });
                    setTrait(step, world, DayTallyTrait, tally);
                    setTrait(step, world, BakeryCustomersTrait, customers);
                    const coins = readCoins(yard);
                    const run = createEmptyNightRun();
                    let cursor = start.jobs[VillagerJob.Bakery]?.run;
                    let fromSeconds = 0;
                    let firstCoins: number | null = null;
                    for (const end of [...ends, seconds]) {
                        const options = {
                            seconds: end,
                            fromSeconds,
                            fromHour,
                            fromDay: 0,
                            isMapStood: false,
                        };
                        const visits = readBakeryVisits(step, kept, {
                            ...options,
                        });
                        cursor = advanceJob(step, kept, {
                            ...options,
                            job: VillagerJob.Bakery,
                            visits,
                            inParts: true,
                            run,
                            cursor,
                        });
                        visits?.serveThrough(end);
                        firstCoins ??= readCoins(yard) - coins;
                        fromSeconds = end;
                    }
                    return {
                        firstCoins,
                        settled: {
                            cursor,
                            crate: kept.readCrateGoods(VillagerJob.Bakery),
                            visits: world.get(DayTallyTrait)?.bakery,
                            coins: readCoins(yard) - coins,
                        },
                    };
                };
                return {
                    arrivalSeconds,
                    whole: settle([]).settled,
                    parts: cuts.map(settle),
                };
            });
            expect(settled.arrivalSeconds).toBeLessThan(seconds);
            expect(settled.whole.visits?.[VillagerJob.Fields]).toBeDefined();
            expect(settled.whole.coins).toBeGreaterThan(0);
            for (const parts of settled.parts)
                expect(parts.settled).toEqual(settled.whole);
            expect(settled.parts.at(-2)?.firstCoins).toBe(0);
            //  The first visit is Alder's carrot cake.
            expect(settled.parts.at(-1)?.firstCoins).toBe(
                itemPrices[FarmItem.CarrotCake],
            );
        },
    );
    it(
        "pay a visit a settle ends just past its arrival, and serve it no second time where live play follows",
        { timeout: villageMilliseconds },
        async ({ scene }) => {
            const yard = await bakeryPace.open(scene);
            if (!(await repairHouse(yard, VillageHouse.Farmhand)))
                throw new Error("no one moved into the farmhand's house");
            stockCrate(yard, VillagerJob.Bakery, { [FarmItem.CornMuffin]: 1 });
            const { world } = yard.farm;
            const fromHour = findTimeOfDay(world) ?? null;
            const seconds = readDaySeconds(world) ?? 0;
            const read = runInStep(yard, (step) => {
                const { kept, standing } = readBothLands(step, FarmMap.Village);
                const span = {
                    fromHour,
                    fromDay: 0,
                    isMapStood: false,
                };
                const cutSeconds =
                    (readBakeryVisits(step, kept, {
                        ...span,
                        seconds,
                        fromSeconds: 0,
                    })?.readNextSeconds() ?? Infinity) + 0.01;
                const coins = readCoins(yard);
                const settle = readBakeryVisits(step, kept, {
                    ...span,
                    seconds: cutSeconds,
                    fromSeconds: 0,
                });
                settle?.serveThrough(cutSeconds);
                const keptCrate = kept.readCrateGoods(VillagerJob.Bakery);
                const standingBefore = standing.readCrateGoods(
                    VillagerJob.Bakery,
                )?.[FarmItem.CornMuffin];
                const arrival = readBakeryVisits(step, standing, {
                    ...span,
                    seconds: cutSeconds,
                    fromSeconds: cutSeconds,
                });
                arrival?.serveThrough(cutSeconds);
                return {
                    cutSeconds,
                    keptCrate,
                    standingBefore,
                    standingAfter: standing.readCrateGoods(
                        VillagerJob.Bakery,
                    )?.[FarmItem.CornMuffin],
                    coins: readCoins(yard) - coins,
                };
            });
            expect(read.cutSeconds).toBeLessThan(seconds);
            expect(read.keptCrate?.[FarmItem.CornMuffin]).toBeUndefined();
            expect(read.standingAfter).toBe(read.standingBefore);
            expect(read.coins).toBe(itemPrices[FarmItem.CornMuffin]);
        },
    );
    it(
        "counts a visit in a day's tally that begins just before its arrival, in one settle and in parts",
        { timeout: villageMilliseconds },
        async ({ scene }) => {
            const yard = await bakeryPace.open(scene);
            if (!(await repairHouse(yard, VillageHouse.Farmhand)))
                throw new Error("no one moved into the farmhand's house");
            stockCrate(yard, VillagerJob.Bakery, { [FarmItem.CornMuffin]: 1 });
            const { world } = yard.farm;
            const daySeconds = readDaySeconds(world) ?? 0;
            const fromHour = findTimeOfDay(world) ?? 0;
            const hoursAt = (seconds: number) =>
                fromHour + (seconds * 24) / daySeconds;
            const bought = runInStep(yard, (step) => {
                const { kept } = readBothLands(step, FarmMap.Village);
                const span = {
                    fromHour,
                    fromDay: 0,
                    isMapStood: false,
                };
                const arrivalSeconds =
                    readBakeryVisits(step, kept, {
                        ...span,
                        seconds: daySeconds,
                        fromSeconds: 0,
                    })?.readNextSeconds() ?? Infinity;
                const start = structuredClone(
                    readKeptMap(world, FarmMap.Village),
                );
                const customers = structuredClone(
                    world.get(BakeryCustomersTrait),
                );
                if (!start || !customers)
                    throw new Error("the village keeps no land");
                const settle = (ends: readonly number[]) => {
                    writeKeptMap(step, world, {
                        map: FarmMap.Village,
                        part: start,
                    });
                    setTrait(step, world, BakeryCustomersTrait, customers);
                    setTrait(step, world, DayTallyTrait, {
                        bakery: {},
                        fromHours: hoursAt(arrivalSeconds - 0.02),
                    });
                    kept.startClock({
                        seconds: 0,
                        hours: fromHour,
                        daySeconds,
                    });
                    let fromSeconds = 0;
                    for (const end of ends) {
                        const visits = readBakeryVisits(step, kept, {
                            ...span,
                            seconds: end,
                            fromSeconds,
                        });
                        runTimeline(step, [], {
                            seconds: end,
                            visits,
                            land: kept,
                        });
                        fromSeconds = end;
                    }
                    kept.startClock(null);
                    return world.get(DayTallyTrait)?.bakery[VillagerJob.Fields]
                        ?.bought;
                };
                const end = arrivalSeconds + 60;
                return {
                    whole: settle([end]),
                    parts: settle([arrivalSeconds + 0.01, end]),
                };
            });
            expect(bought.whole).toEqual({ [FarmItem.CornMuffin]: 1 });
            expect(bought.parts).toEqual(bought.whole);
        },
    );
});

/** Each harbour job with the hill house its villager moves into. */
const harbourJobs = [
    { job: VillagerJob.Quay, house: HillHouse.QuayHand },
    { job: VillagerJob.Stall, house: HillHouse.Stallkeeper },
] as const;

/** Milliseconds a harbour test may take: its yard builds the quay and
 *  repairs a hill house first. */
const harbourMilliseconds = 300_000;

/** Each harbour job, with the foundry shut and open: open, day 4's ship
 *  is the foundry's, and the store holds ore past its order to sell. */
const harbourCases = harbourJobs.flatMap((each) => [
    { ...each, foundry: "shut", isFoundryOpen: false },
    { ...each, foundry: "open", isFoundryOpen: true },
]);

/** The copper ore past the foundry's order the store holds where the
 *  foundry is open, which the stallkeeper may sell. */
const spareCopper = 12;

/** The harbour with `house`'s villager at their job, the store holding
 *  the day's ship's order and two trays of a good it does not ask. Where
 *  `isFoundryOpen`, the foundry opens before day 4's ship docks, and the
 *  store holds `spareCopper` more copper ore. */
async function openHarbourJob(
    scene: Parameters<typeof openHillJob>[0],
    house: HillHouse,
    isFoundryOpen = false,
) {
    const yard = await openHillJob(
        scene,
        house,
        isFoundryOpen ? { day: 4, isFoundryOpen } : {},
    );
    if (isFoundryOpen) expect(readShip(yard)?.order).toBe(foundryOrder.name);
    const reserve = readShipReserve(yard.farm.world);
    const free =
        stallGoods.find(({ item }) => !reserve[item])?.item ??
        expect.unreachable("the ship asks every good");
    const copper = isFoundryOpen
        ? {
              [FarmItem.CopperOre]:
                  (reserve[FarmItem.CopperOre] ?? 0) + spareCopper,
          }
        : {};
    stockStore(yard, { ...reserve, [free]: 24, ...copper });
    return yard;
}

/** `value` as JSON holds it, so Infinity reads as null on both sides. */
const readPlain = <Value,>(value: Value): Value =>
    JSON.parse(JSON.stringify(value));

/** Everything `land` gives the harbour's jobs: the villagers and their
 *  bags, the till, the berth, the store and the quay's record. */
function readHarbour(land: JobLand) {
    const quay = land.readQuay();
    return {
        jobs: readStations(land, FarmMap.Harbour).jobs,
        till: readGround(land.findTillPlace()),
        berth: readGround(land.findBerthPlace()),
        store: {
            place: readGround(land.findLarderPlace(LarderKind.Store)),
            goods: land.readLarderGoods(LarderKind.Store),
        },
        //  The scene's quay record holds only while the step's system
        //  runs.
        quay:
            quay &&
            readPlain({ ship: quay.ship, lastDockedDay: quay.lastDockedDay }),
    };
}

/** `value` with each fraction matched to `microsecondDigits`: a scene's
 *  entity holds its place at single precision, the layout at double. */
const readNear = <Value,>(value: Value): Value =>
    JSON.parse(JSON.stringify(value), (_, each: unknown) =>
        typeof each === "number" && !Number.isInteger(each)
            ? expect.closeTo(each, microsecondDigits)
            : each,
    );

/** What `runClocked` takes: the job, its span's seconds from now, the
 *  run its card counts and the cursor it starts from. */
interface ClockedRunOptions {
    job: VillagerJob;
    fromSeconds: number;
    seconds: number;
    run: NightRun;
    cursor: JobCursor | undefined;
}

/** Runs `job` over `land` from `fromSeconds` to `seconds` after now on
 *  one timeline with the quay's ships, its clock's origin now, as a kept
 *  settle runs it from the leaving. Where the run stands at the end. */
function runClocked(
    step: AuthoritativeStep,
    land: JobLand,
    { job, fromSeconds, seconds, run, cursor }: ClockedRunOptions,
) {
    const { world } = step;
    land.startClock({
        seconds: readGameSeconds(world),
        hours: readFarmHours(world),
        daySeconds: readDaySeconds(world) ?? expect.unreachable("no clock"),
    });
    land.moveClock(fromSeconds);
    const stepper = createJobStepper(step, land, {
        job,
        seconds,
        fromSeconds,
        fromHour: findTimeOfDay(world) ?? null,
        fromDay: 0,
        isMapStood: false,
        inParts: true,
        run,
        cursor,
    });
    runTimeline(step, [stepper], { seconds, visits: undefined, land });
    land.moveClock(seconds);
    const end = stepper.finish({ isEnd: false });
    land.startClock(null);
    return end;
}

describe("a harbour job over its record", () => {
    it.for(harbourJobs)(
        "reads the till, the berth, the store and the villagers the scene stands, for $job",
        { timeout: harbourMilliseconds },
        async ({ house }, { scene }) => {
            const yard = await openHarbourJob(scene, house);
            const read = runInStep(yard, (step) => {
                const { standing, kept } = readBothLands(step, FarmMap.Harbour);
                return {
                    standing: readHarbour(standing),
                    kept: readHarbour(kept),
                };
            });
            expect(read.standing.quay?.ship).not.toBeNull();
            expect(readPlain(read.kept)).toEqual(readNear(read.standing));
        },
    );

    it.for(harbourCases)(
        "pays over the record what it pays over the scene through a day of ships, for $job, the foundry $foundry",
        { timeout: harbourMilliseconds },
        async ({ job, house, isFoundryOpen }, { scene }) => {
            const yard = await openHarbourJob(scene, house, isFoundryOpen);
            const options = {
                job,
                fromSeconds: 0,
                seconds: farmDaySeconds,
                cursor: undefined,
            };
            const ran = runInStep(yard, (step) => {
                const { standing, kept } = readBothLands(step, FarmMap.Harbour);
                const runOver = (land: JobLand) => {
                    const run = createEmptyNightRun();
                    const coins = readCoins(yard);
                    const cursor = runClocked(step, land, { ...options, run });
                    return {
                        cursor,
                        run,
                        coins: readCoins(yard) - coins,
                        harbour: readHarbour(land),
                    };
                };
                return { standing: runOver(standing), kept: runOver(kept) };
            });
            expect(ran.standing.coins).toBeGreaterThan(0);
            expect(readPlain(ran.kept)).toEqual(readNear(ran.standing));
        },
    );

    it.for(harbourCases)(
        "lands what one settle lands, wherever a day of ships is cut, for $job, the foundry $foundry",
        { timeout: harbourMilliseconds },
        async ({ job, house, isFoundryOpen }, { scene }) => {
            const yard = await openHarbourJob(scene, house, isFoundryOpen);
            const { world } = yard.farm;
            const seconds = farmDaySeconds;
            //  The day opens at 8:00: its ship sails at 19:00 and the next
            //  docks at 7:00, so the cuts fall on each side of both.
            const cuts = [
                ...[1, 2, 3, 4, 5, 6, 7].map((part) => [(seconds * part) / 8]),
                [seconds / 5, seconds / 3, (seconds * 2) / 3],
            ];
            const settled = runInStep(yard, (step) => {
                const { kept } = readBothLands(step, FarmMap.Harbour);
                const start = structuredClone(
                    readKeptMap(world, FarmMap.Harbour),
                );
                if (!start) throw new Error("the harbour keeps no land");
                /** Settles the job from the leaving, in a settle ending at
                 *  each of `ends` in turn. */
                const settle = (ends: readonly number[]) => {
                    writeKeptMap(step, world, {
                        map: FarmMap.Harbour,
                        part: start,
                    });
                    const run = createEmptyNightRun();
                    const coins = readCoins(yard);
                    let cursor = start.jobs[job]?.run;
                    let fromSeconds = 0;
                    for (const end of [...ends, seconds]) {
                        //  Each part starts from its cursor as a save keeps
                        //  it, so a batch under way carries its own claim.
                        cursor = readPlain(
                            runClocked(step, kept, {
                                job,
                                fromSeconds,
                                seconds: end,
                                run,
                                cursor,
                            }),
                        );
                        fromSeconds = end;
                    }
                    return {
                        cursor,
                        run,
                        coins: readCoins(yard) - coins,
                        harbour: readHarbour(kept),
                    };
                };
                return { whole: settle([]), parts: cuts.map(settle) };
            });
            expect(settled.whole.coins).toBeGreaterThan(0);
            for (const parts of settled.parts)
                expect(parts).toEqual(settled.whole);
        },
    );

    it(
        "saves a kept harbour that a settle left mid-sale",
        { timeout: harbourMilliseconds },
        async ({ scene }) => {
            const yard = await openHarbourJob(scene, HillHouse.Stallkeeper);
            const there = await walkRoad(
                scene,
                yard,
                onRoad(FarmMap.Harbour, FarmMap.Village),
            );
            leaveEarlier(there, FarmMap.Harbour, 45);
            runInStep(there, settleKeptMaps);
            expect(
                readKeptMap(there.farm.world, FarmMap.Harbour)?.jobs[
                    VillagerJob.Stall
                ]?.run?.batch,
            ).toBeTruthy();
            expect(() => readRecord(yard.session)).not.toThrow();
            await there.farm.unmount();
        },
    );
});

describe("the quay hand's cargo", () => {
    it("walks none of the last ship's cargo to a docked ship that asks none of it, the store empty", async ({
        scene,
    }) => {
        const yard = await openHillJob(scene, HillHouse.QuayHand);
        const reserve = readShipReserve(yard.farm.world);
        const cargo =
            stallGoods.find(({ item }) => !reserve[item])?.item ??
            expect.unreachable("the ship asks every good");
        stockStore(yard, {});
        const next = runInStep(yard, (step) => {
            const land = readStandingLand(step.world);
            land.addBagGoods(step, VillagerJob.Quay, { item: cargo, count: 2 });
            expect(villagerJobs[VillagerJob.Quay].outlet.readRoom(land)).toBe(
                Object.values(reserve).reduce(
                    (sum, count) => sum + (count ?? 0),
                    0,
                ),
            );
            //  A cut after the leaving, as a settle in parts starts one,
            //  wakes the run where it stood.
            const stepper = createJobStepper(step, land, {
                job: VillagerJob.Quay,
                seconds: farmDaySeconds,
                fromSeconds: farmDaySeconds / 8,
                fromHour: null,
                fromDay: 0,
                isMapStood: false,
                inParts: true,
                run: createEmptyNightRun(),
                cursor: undefined,
            });
            const first = stepper.readNextSeconds();
            stepper.wake(farmDaySeconds / 4);
            return { first, woken: stepper.readNextSeconds() };
        });
        //  His rate carries his cargo, so no walk of it is ever due.
        expect(next).toEqual({ first: Infinity, woken: Infinity });
    });
});

/** A batch of bread puddings' goods. */
const puddingGoods = {
    [FarmItem.Bread]: breadPudding.most,
    [FarmItem.Milk]: breadPudding.most,
    [FarmItem.Egg]: breadPudding.most,
};

/** The village's baker at work with `batches` batches of bread
 *  puddings in her larder and nothing in her bag. */
async function openBakerWith(scene: Scene, batches: number) {
    const yard = await openWorkingBakery(scene);
    stockLarder(
        yard,
        Object.fromEntries(
            Object.entries(puddingGoods).map(([item, count]) => [
                item,
                count * batches,
            ]),
        ),
    );
    runInStep(yard, (step) => {
        const land = readStandingLand(step.world);
        for (const item of villagerJobs[VillagerJob.Bakery].carries ?? []) {
            const count = land.countBag(VillagerJob.Bakery, item);
            if (count > 0)
                land.removeBagGoods(step, VillagerJob.Bakery, { item, count });
        }
    });
    return yard;
}

/** The baker's run through a day over the village as it stands, its
 *  first batch claimed as it starts, since she keeps hours and starts her
 *  shift at her work, and the bread the larder holds after that claim. */
function startBakerRun(step: AuthoritativeStep) {
    const land = readStandingLand(step.world);
    const stepper = createJobStepper(step, land, {
        job: VillagerJob.Bakery,
        seconds: farmDaySeconds,
        fromHour: null,
        fromDay: 0,
        isMapStood: false,
        run: createEmptyNightRun(),
        cursor: undefined,
    });
    const larder = land.readLarderGoods(LarderKind.Bakery);
    return { stepper, larderBread: larder?.[FarmItem.Bread] ?? 0 };
}

describe("the baker's next batch", () => {
    it(
        "claims its goods as its labour starts in the oven's wait, so goods landing after wait for the batch out",
        {
            timeout: villageMilliseconds,
        },
        async ({ scene }) => {
            const yard = await openBakerWith(scene, 1);
            const ran = runInStep(yard, (step) => {
                const { stepper, larderBread } = startBakerRun(step);
                expect(larderBread).toBe(0);
                const claimSeconds = stepper.readNextSeconds();
                stepper.landNext(claimSeconds);
                stockLarder(yard, puddingGoods);
                const landSeconds = stepper.readNextSeconds();
                stepper.landNext(landSeconds);
                return {
                    claimSeconds,
                    landSeconds,
                    cursor: stepper.finish({ isEnd: false }),
                };
            });
            expect(ran.claimSeconds).toBeLessThan(ran.landSeconds);
            expect(ran.landSeconds).toBeLessThan(Infinity);
            expect(ran.cursor.labourFromSeconds).toBeGreaterThanOrEqual(
                ran.landSeconds,
            );
        },
    );

    it(
        "keeps every good of both batches at a run's end in the oven's wait, one baking and the other's in her bag",
        {
            timeout: villageMilliseconds,
        },
        async ({ scene }) => {
            const yard = await openBakerWith(scene, 2);
            const ended = runInStep(yard, (step) => {
                const { stepper, larderBread } = startBakerRun(step);
                expect(larderBread).toBe(breadPudding.most);
                stepper.landNext(stepper.readNextSeconds());
                stepper.finish({ isEnd: true });
                const land = readStandingLand(step.world);
                const oven = land.readWorkshop(villageBakery.name);
                const larder = land.readLarderGoods(LarderKind.Bakery);
                return {
                    oven: oven && {
                        heldBy: oven.heldBy,
                        isWorking: oven.isWorking,
                        units: oven.units,
                    },
                    goods: breadPudding.inputs.map(({ item, count }) => {
                        const bag = land.countBag(VillagerJob.Bakery, item);
                        return {
                            bag,
                            all:
                                bag +
                                (larder?.[item] ?? 0) +
                                (oven?.units ?? 0) * count,
                        };
                    }),
                };
            });
            expect(ended.oven).toEqual({
                heldBy: VillagerJob.Bakery,
                isWorking: true,
                units: breadPudding.most,
            });
            expect(ended.goods).toEqual(
                breadPudding.inputs.map(() => ({
                    bag: breadPudding.most,
                    all: breadPudding.most * 2,
                })),
            );
        },
    );
});

describe("a job's start a settle cut in its walk", () => {
    it(
        "keeps its second, and claims nothing where the stock is gone by then",
        {
            timeout: villageMilliseconds,
        },
        async ({ scene }) => {
            const yard = await openBakerWith(scene, 0);
            const ran = runInStep(yard, (step) => {
                const land = readStandingLand(step.world);
                const options = {
                    job: VillagerJob.Bakery,
                    seconds: farmDaySeconds,
                    fromHour: null,
                    fromDay: 0,
                    isMapStood: false,
                    run: createEmptyNightRun(),
                };
                const first = createJobStepper(step, land, {
                    ...options,
                    cursor: undefined,
                });
                //  A delivery wakes her at second 100, her walk still ahead.
                stockLarder(yard, puddingGoods);
                first.wake(100);
                const claimSeconds = first.readNextSeconds();
                const cutSeconds = (100 + claimSeconds) / 2;
                const cursor = first.finish({ isEnd: false });
                const resumed = createJobStepper(step, land, {
                    ...options,
                    fromSeconds: cutSeconds,
                    cursor: JSON.parse(JSON.stringify(cursor)),
                });
                const resumedSeconds = resumed.readNextSeconds();
                stockLarder(yard, {});
                resumed.landNext(resumedSeconds);
                return {
                    claimSeconds,
                    cutSeconds,
                    resumedSeconds,
                    afterSeconds: resumed.readNextSeconds(),
                };
            });
            expect(ran.claimSeconds).toBeGreaterThan(ran.cutSeconds);
            expect(ran.resumedSeconds).toBe(ran.claimSeconds);
            expect(ran.afterSeconds).toBe(Infinity);
        },
    );
});

/** What `startCarryingBaker` takes: the puddings in her bag, and the
 *  hour the run starts at, null to read every second as a working one. */
interface CarryingBakerOptions {
    count: number;
    fromHour?: number | null;
}

/** The baker's run through a day over the village as it stands, with
 *  `count` puddings in her bag and her stood by the road, far from her
 *  crate: the stepper, its options, the land, and her walk back from her
 *  post. */
function startCarryingBaker(
    step: AuthoritativeStep,
    { count, fromHour = null }: CarryingBakerOptions,
) {
    const land = readStandingLand(step.world);
    land.addBagGoods(step, VillagerJob.Bakery, {
        item: FarmItem.BreadPudding,
        count,
    });
    const baker =
        findStandingVillager(step.world, VillagerJob.Bakery) ??
        expect.unreachable("no baker");
    const [x, y, z] = onRoad(FarmMap.Village, FarmMap.Farm);
    teleport(step, baker, { position: { x, y, z } });
    const options = {
        job: VillagerJob.Bakery,
        seconds: farmDaySeconds,
        fromHour,
        fromDay: 0,
        isMapStood: false,
        run: createEmptyNightRun(),
    };
    const stepper = createJobStepper(step, land, {
        ...options,
        cursor: undefined,
    });
    const { returnSeconds } = readJobWalks(land, { job: VillagerJob.Bakery });
    return { stepper, land, options, returnSeconds };
}

/** The puddings the baker's crate holds. */
const readCratePuddings = (land: JobLand) =>
    land.readCrateGoods(VillagerJob.Bakery)?.[FarmItem.BreadPudding] ?? 0;

describe("the baker's carried pastries", () => {
    it(
        "reach a crate that was full as she left only after her walk back from her post once room frees, wherever a settle cuts the walk",
        { timeout: villageMilliseconds },
        async ({ scene }) => {
            const yard = await openBakerWith(scene, 0);
            stockCrate(yard, VillagerJob.Bakery, {
                [FarmItem.BreadPudding]: bakeryRules.crateRoom,
            });
            const ran = runInStep(yard, (step) => {
                const { stepper, land, options, returnSeconds } =
                    startCarryingBaker(step, { count: 1 });
                const full = stepper.readNextSeconds();
                //  A customer buys one at second 50.
                stockCrate(yard, VillagerJob.Bakery, {
                    [FarmItem.BreadPudding]: bakeryRules.crateRoom - 1,
                });
                stepper.wake(50);
                const inWalk = readCratePuddings(land);
                const depositSeconds = stepper.readNextSeconds();
                //  A settle ends halfway through her walk back.
                const cutSeconds = 50 + returnSeconds / 2;
                const cursor = stepper.finish({ isEnd: false });
                const resumed = createJobStepper(step, land, {
                    ...options,
                    fromSeconds: cutSeconds,
                    cursor: JSON.parse(JSON.stringify(cursor)),
                });
                const atCut = {
                    crate: readCratePuddings(land),
                    bag: land.countBag(
                        VillagerJob.Bakery,
                        FarmItem.BreadPudding,
                    ),
                };
                const resumedSeconds = resumed.readNextSeconds();
                resumed.landNext(resumedSeconds);
                return {
                    full,
                    inWalk,
                    depositSeconds,
                    returnSeconds,
                    atCut,
                    resumedSeconds,
                    deposited: readCratePuddings(land),
                };
            });
            expect(ran.full).toBe(Infinity);
            expect(ran.returnSeconds).toBeGreaterThan(0);
            expect(ran.inWalk).toBe(bakeryRules.crateRoom - 1);
            expect(ran.depositSeconds).toBe(50 + ran.returnSeconds);
            expect(ran.atCut).toEqual({
                crate: bakeryRules.crateRoom - 1,
                bag: 1,
            });
            expect(ran.resumedSeconds).toBe(ran.depositSeconds);
            expect(ran.deposited).toBe(bakeryRules.crateRoom);
        },
    );

    it(
        "keep the second they reach the crate when a wake falls in her walk and a settle cuts it",
        { timeout: villageMilliseconds },
        async ({ scene }) => {
            const yard = await openBakerWith(scene, 0);
            stockCrate(yard, VillagerJob.Bakery, {
                [FarmItem.BreadPudding]: bakeryRules.crateRoom,
            });
            const ran = runInStep(yard, (step) => {
                const { stepper, land, options, returnSeconds } =
                    startCarryingBaker(step, { count: 3 });
                //  A customer buys three at second 50, and she walks back
                //  from her post.
                stockCrate(yard, VillagerJob.Bakery, {
                    [FarmItem.BreadPudding]: bakeryRules.crateRoom - 3,
                });
                stepper.wake(50);
                const depositSeconds = stepper.readNextSeconds();
                //  A delivery wakes her a second before she reaches it.
                stockLarder(yard, puddingGoods);
                stepper.wake(depositSeconds - 1);
                const cutSeconds = depositSeconds - 0.5;
                const cursor = stepper.finish({ isEnd: false });
                const resumed = createJobStepper(step, land, {
                    ...options,
                    fromSeconds: cutSeconds,
                    cursor: JSON.parse(JSON.stringify(cursor)),
                });
                const resumedSeconds = resumed.readNextSeconds();
                resumed.landNext(depositSeconds);
                return {
                    depositSeconds,
                    returnSeconds,
                    resumedSeconds,
                    deposited: readCratePuddings(land),
                };
            });
            expect(ran.depositSeconds).toBe(50 + ran.returnSeconds);
            expect(ran.returnSeconds).toBeGreaterThan(1);
            expect(ran.resumedSeconds).toBe(ran.depositSeconds);
            expect(ran.deposited).toBe(bakeryRules.crateRoom);
        },
    );

    it(
        "wait for her next shift when a sale frees room after her work ends",
        { timeout: villageMilliseconds },
        async ({ scene }) => {
            const yard = await openBakerWith(scene, 0);
            stockCrate(yard, VillagerJob.Bakery, {
                [FarmItem.BreadPudding]: bakeryRules.crateRoom,
            });
            const ran = runInStep(yard, (step) => {
                const { stepper, land, returnSeconds } = startCarryingBaker(
                    step,
                    { count: 1, fromHour: 11 },
                );
                const hours = readWorkHours(land, {
                    job: VillagerJob.Bakery,
                    fromHour: 11,
                });
                const shifts = hours?.dayShifts ?? [];
                //  Her night: the shift before the widest gap to the next.
                let closing = shifts[0];
                let widest = 0;
                for (const [index, shift] of shifts.entries()) {
                    const gap =
                        (shifts[index + 1]?.startSeconds ?? -Infinity) -
                        shift.endSeconds;
                    if (gap > widest) {
                        widest = gap;
                        closing = shift;
                    }
                }
                if (!closing) throw new Error("the baker keeps no hours");
                //  An evening visitor buys one after her work ends.
                const saleSeconds = closing.endSeconds + 1;
                stockCrate(yard, VillagerJob.Bakery, {
                    [FarmItem.BreadPudding]: bakeryRules.crateRoom - 1,
                });
                stepper.wake(saleSeconds);
                return {
                    depositSeconds: stepper.readNextSeconds(),
                    nextShiftSeconds: findWorkSecond(hours, saleSeconds),
                    saleSeconds,
                    returnSeconds,
                };
            });
            expect(ran.nextShiftSeconds).toBeGreaterThan(ran.saleSeconds);
            expect(ran.depositSeconds).toBe(
                ran.nextShiftSeconds + ran.returnSeconds,
            );
        },
    );
});
