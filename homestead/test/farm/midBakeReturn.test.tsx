// @vitest-environment node
import { expect } from "vitest";
import {
    DayClockTrait,
    readGameSeconds,
    requireAuthority,
    setTimeOfDay,
    stepSeconds,
    stepUntil,
} from "@spawnite/engine/core";
import { countItem } from "@spawnite/engine/inventory";
import type { Scene } from "@spawnite/engine/testing";
import { WorkshopTrait } from "../../src/kits/diorama-village";
import { farmDaySeconds } from "../../src/farm/closedTime";
import { jobHours } from "../../src/farm/days";
import { jobRules } from "../../src/farm/farmJob";
import { FarmItem } from "../../src/farm/items";
import {
    JobCrateTrait,
    JobHeldTrait,
    readWage,
    VillagerJob,
} from "../../src/farm/jobs";
import { FarmMap } from "../../src/farm/maps";
import {
    bakery,
    breadPudding,
    mill,
    villageBakery,
} from "../../src/farm/workshops";
import { readBakerCrate } from "./bakeryYard";
import {
    bakeLoaves,
    openFirstBake,
    openMillDue,
    openPlayersGrind,
    readKeptCrate,
    settleFarmNow,
} from "./cartAwayYard";
import { openHiredFarm } from "./cartYard";
import {
    BakeSource,
    findCrate,
    findHand,
    readHazelsLoaves,
} from "./farmJobYard";
import {
    compareMidBakeReturn,
    findWorkshop,
    it,
    leaveEarlier,
    leavingSeconds,
    meadowPosition,
    onRoad,
    openReturned,
    readWorkLeft,
    spendAwayFrom,
    travel,
    writePatchOpen,
    type Farmyard,
} from "./farmyard";
import {
    arrivalStepSeconds,
    bothPlotsRound,
    countEarlierLoaves,
    expectNearWaiting,
    expectOvenNearWaiting,
    homeRound,
    openAfternoonBakery,
    openFirstPartBaked,
    midBakeMarginSeconds,
    openRound,
    readBakeryTotals,
    readHazelsWheat,
    readOvenBatch,
    sownRound,
} from "./midBakeYard";
import { setTrait } from "../writes";
import { JobStart, openJobStart, passAway, recordAway } from "./jobTimeline";

//  A time away that ends while a batch the run started still bakes: the
//  batch stands in its oven with the bake it has left, so play lands it
//  about when waiting does, rather than baking it again from its start.

//  A return early in her bake finds her plot as the run left it, so she
//  sows, cuts and takes it to the mill before her collection.
it("lands Hazel's loaves about when waiting does after a return mid-bake", async ({
    scene,
}) => {
    const compared = await compareMidBakeReturn(scene, {
        map: FarmMap.Farm,
        open: (opened) => openFirstBake(opened, { source: BakeSource.Bag }),
        job: VillagerJob.Farm,
        recipe: bakery.name,
        earlySeconds: bakery.seconds / 3,
    });

    expect(compared.atReturn).toEqual({
        isLanded: false,
        state: "working",
        heldBy: VillagerJob.Farm,
    });
    expectNearWaiting(compared);
}, 300_000);

/** The puddings of a full batch, Elsie's wage kept. */
const batchPuddings = breadPudding.most - readWage(breadPudding.most);

/** The seconds live play has Elsie's first batch from idle ready at and in
 *  her crate at, after an afternoon's start, measured. */
const elsiesFirst = { readySeconds: 39.1, landSeconds: 45 };

//  Late in the bake, so little of it is played on.
//  midBakeReturn.extended.test.tsx waits the same batch out live too.
it("lands Elsie's puddings about when live play does after a return late in their bake", async ({
    scene,
}) => {
    const awaySeconds = 38;
    const back = await openReturned(scene, {
        map: FarmMap.Village,
        open: openAfternoonBakery,
        awaySeconds,
    });

    expect(readOvenBatch(back, villageBakery.name)).toEqual({
        heldBy: VillagerJob.Bakery,
        good: breadPudding.name,
        units: breadPudding.most,
    });
    expect(readBakerCrate(back)).toEqual({});
    const { world } = back.farm;
    const readSeconds = awaySeconds + arrivalStepSeconds;
    expectOvenNearWaiting(
        readWorkLeft(world, findWorkshop(back, villageBakery.name)),
        elsiesFirst.readySeconds - readSeconds,
    );
    const from = readGameSeconds(world);
    stepUntil(
        back.farm,
        () => (readBakerCrate(back)[FarmItem.BreadPudding] ?? 0) > 0,
        { maxSeconds: breadPudding.seconds },
    );
    expect(readBakerCrate(back)).toEqual({
        [FarmItem.BreadPudding]: batchPuddings,
    });
    expect(
        Math.abs(
            readSeconds +
                readGameSeconds(world) -
                from -
                elsiesFirst.landSeconds,
        ),
    ).toBeLessThanOrEqual(midBakeMarginSeconds);
    await back.farm.unmount();
}, 120_000);

/** The second live play has Elsie's second batch ready at, after a start
 *  with her first part baked, measured. */
const secondReadySeconds = 44;

//  midBakeReturn.extended.test.tsx waits the same two batches out live and
//  plays the return on to the second's landing.
it("takes out Elsie's first batch once and leaves her second the bake it has left at a return in it", async ({
    scene,
}) => {
    const awaySeconds = 35;
    const back = await openReturned(scene, {
        map: FarmMap.Village,
        open: openFirstPartBaked,
        awaySeconds,
    });

    expect(readOvenBatch(back, villageBakery.name)).toEqual({
        heldBy: VillagerJob.Bakery,
        good: breadPudding.name,
        units: breadPudding.most,
    });
    expectOvenNearWaiting(
        readWorkLeft(back.farm.world, findWorkshop(back, villageBakery.name)),
        secondReadySeconds - awaySeconds - arrivalStepSeconds,
    );
    //  Her second batch and the larder's last hold the inputs left.
    expect(readBakeryTotals(back)).toEqual({
        crate: batchPuddings,
        carried: 0,
        inputs: breadPudding.inputs.map(
            ({ count }) => 2 * breadPudding.most * count,
        ),
    });
    await back.farm.unmount();
}, 120_000);

/** Hazel's bake 25 s from ready and her grind 19 s from ready, off whose
 *  bake she walks to the mill in live play. */
const millDueBaking = { start: JobStart.MillDueBaking, hour: 13.5 };

//  Live play lands this bake at 59.8 s on the home plot, once she is back
//  from the mill. With a plot open to her a return would take her there
//  first, so the bake still lands as it is ready.
it.for([
    { name: "keeps", place: "with no plot open to her", isMeadowOpen: false },
    { name: "lands", place: "with the meadow open", isMeadowOpen: true },
])(
    "$name a bake that came ready as Hazel fetched the mill's flour, $place",
    { timeout: 120_000 },
    async ({ isMeadowOpen }, { scene }) => {
        const start = { ...millDueBaking, isMeadowOpen };
        const seconds = 32;
        const away = await recordAway(scene, { ...start, seconds, live: [] });
        const left = await openJobStart(scene, start);
        const back = await spendAwayFrom(scene, left, {
            map: FarmMap.Farm,
            seconds,
        });

        const hand = findHand(back);
        const oven = findWorkshop(back, bakery.name).get(WorkshopTrait);
        expect({
            away: away.landings.map(({ units }) => units),
            crate: readHazelsLoaves(back).crate,
            oven: oven?.state,
            mill: findWorkshop(back, mill.name).get(WorkshopTrait)?.state,
            flour: hand && countItem(hand, FarmItem.Flour),
        }).toEqual(
            isMeadowOpen
                ? {
                      away: [bakeLoaves],
                      crate: bakeLoaves,
                      oven: "idle",
                      mill: "ready",
                      flour: 16,
                  }
                : {
                      away: [],
                      crate: 0,
                      oven: "working",
                      mill: "idle",
                      flour: 16 + mill.most * mill.output.count,
                  },
        );
        await back.farm.unmount();
    },
);

//  The same farm at the edges of her hours, the grind ready 19 s in and
//  the bake 25 s in. Live play leaves a grind that comes ready outside
//  them in the mill until she is back at work. One she set off for before
//  a break is in her bag once she reaches the mill, 38 s in, so that
//  return comes later. Either way the bake waits ready in the oven.
it.for([
    {
        name: "a grind due just before her noon break in her bag",
        hour: 11.65,
        awaySeconds: 42,
        isFetched: true,
    },
    {
        name: "a grind due in her noon break in the mill",
        hour: 11.8,
        awaySeconds: 32,
    },
    {
        name: "a grind due after her closing in the mill",
        hour: 20.8,
        awaySeconds: 32,
    },
])(
    "leaves her bake ready in the oven and $name at a return outside her hours",
    { timeout: 120_000 },
    async ({ hour, awaySeconds, isFetched = false }, { scene }) => {
        const left = await openJobStart(scene, {
            start: JobStart.MillDueBaking,
            hour,
        });
        const there = await travel(
            scene,
            left,
            onRoad(FarmMap.Farm, FarmMap.Village),
        );
        passAway(there, {
            map: FarmMap.Farm,
            awaySeconds,
            leftHour: hour,
        });
        const back = await travel(
            scene,
            there,
            onRoad(FarmMap.Village, FarmMap.Farm),
        );
        stepSeconds(back.farm, 0.1);

        const hand = findHand(back);
        const grind = mill.most * mill.output.count;
        expect({
            crate: readHazelsLoaves(back).crate,
            oven: findWorkshop(back, bakery.name).get(WorkshopTrait)?.state,
            mill: findWorkshop(back, mill.name).get(WorkshopTrait)?.state,
            flour: hand && countItem(hand, FarmItem.Flour),
        }).toEqual({
            crate: 0,
            oven: "ready",
            mill: isFetched ? "idle" : "ready",
            flour: isFetched ? 16 + grind : 16,
        });
        await back.farm.unmount();
    },
);

//  Each return comes inside the run's own last bake, whose bake left then
//  is measured. midBakeReturn.extended.test.tsx waits the same rounds out
//  live and plays each return on to its landing.
it.for([
    { ...homeRound, awaySeconds: 125.1, leftSeconds: 9.4 },
    { ...bothPlotsRound, awaySeconds: 285.6, leftSeconds: 18.4 },
    { ...sownRound, awaySeconds: 113.4, leftSeconds: 9.8 },
])(
    "finds the last bake of Hazel's round $name in the oven after a return in it",
    { timeout: 120_000 },
    async ({ awaySeconds, leftSeconds, ...round }, { scene }) => {
        const back = await openReturned(scene, {
            map: FarmMap.Farm,
            open: (opened) => openRound(opened, round),
            awaySeconds,
        });

        expect(readOvenBatch(back, bakery.name)).toEqual({
            heldBy: VillagerJob.Farm,
            good: bakery.name,
            units: round.lastUnits,
        });
        expect(
            readWorkLeft(back.farm.world, findWorkshop(back, bakery.name)),
        ).toBeCloseTo(leftSeconds, 0);
        expect(readHazelsLoaves(back).crate).toBe(countEarlierLoaves(round));
        //  The round cut them, so live play cuts none of it again.
        for (const planted of readHazelsWheat(back, round.isMeadowOpen))
            expect(planted).toBe(0);
        await back.farm.unmount();
    },
);

/** What `returnToRound` takes: the hour of the leaving, the seconds away,
 *  whether she works the meadow's plot too, and the loaves her crate holds
 *  as she is left. */
interface RoundReturnOptions {
    hour: number;
    awaySeconds: number;
    /** @defaultValue true */
    isMeadowOpen?: boolean;
    /** @defaultValue 0 */
    crateLoaves?: number;
    /** The seconds after the leaving a purchase on the other map settles
     *  the farm at, before the return.
     *  @defaultValue none */
    settleAtSeconds?: number;
    /** The seconds after the leaving a second time away begins, from a
     *  first return then.
     *  @defaultValue none: one time away */
    leaveAgainAtSeconds?: number;
}

/** The flour and the wheat in Hazel's bag, and the flour at the mill. */
function readRoundGoods(yard: Farmyard) {
    const hand = findHand(yard);
    const millBatch = findWorkshop(yard, mill.name);
    return {
        flour: hand ? countItem(hand, FarmItem.Flour) : 0,
        wheat: hand ? countItem(hand, FarmItem.Wheat) : 0,
        milled:
            millBatch.get(JobHeldTrait)?.job === VillagerJob.Farm
                ? (millBatch.get(WorkshopTrait)?.units ?? 0)
                : 0,
    };
}

/** The farm, its meadow open or not, left at `hour` with Hazel's stations
 *  empty and `crateLoaves` in her crate, back after `awaySeconds`: whether
 *  her oven bakes a batch of hers, its bake left, and her loaves. */
async function returnToRound(
    scene: Scene,
    {
        hour,
        awaySeconds,
        isMeadowOpen = true,
        crateLoaves = 0,
        settleAtSeconds,
        leaveAgainAtSeconds,
    }: RoundReturnOptions,
) {
    const yard = await openHiredFarm(scene);
    if (isMeadowOpen) await writePatchOpen(yard, meadowPosition);
    const { world } = yard.farm;
    const authority = requireAuthority(world);
    setTrait(authority, findCrate(yard), JobCrateTrait, {
        goods: { [FarmItem.Bread]: crateLoaves },
    });
    setTimeOfDay(authority, hour);
    stepSeconds(yard.farm, 0.1);
    //  Left at `hour`, so the kept land holds her at work then, and the
    //  clock moved on to the return on the other map.
    let there = await travel(
        scene,
        yard,
        onRoad(FarmMap.Farm, FarmMap.Village),
    );
    const day = there.farm.world.queryFirst(DayClockTrait)?.get(DayClockTrait);
    if (!day) throw new Error("no day clock");
    /** Moves the clock on to `seconds` after the leaving. */
    const moveTo = (seconds: number, fromSeconds: number) => {
        setTimeOfDay(
            requireAuthority(there.farm.world),
            hour + (seconds * 24) / day.dayLengthSeconds,
        );
        leaveEarlier(there, FarmMap.Farm, seconds - fromSeconds);
    };
    let fromSeconds = 0;
    if (leaveAgainAtSeconds !== undefined) {
        moveTo(leaveAgainAtSeconds, 0);
        const between = await travel(
            scene,
            there,
            onRoad(FarmMap.Village, FarmMap.Farm),
        );
        there = await travel(
            scene,
            between,
            onRoad(FarmMap.Farm, FarmMap.Village),
        );
        fromSeconds = leaveAgainAtSeconds;
    }
    let settledLoaves: number | null = null;
    if (settleAtSeconds !== undefined) {
        moveTo(settleAtSeconds, fromSeconds);
        settleFarmNow(there);
        settledLoaves = readKeptCrate(there);
        fromSeconds = settleAtSeconds;
    }
    moveTo(awaySeconds, fromSeconds);
    const back = await travel(
        scene,
        there,
        onRoad(FarmMap.Village, FarmMap.Farm),
    );
    stepSeconds(back.farm, 0.1);
    const oven = findWorkshop(back, bakery.name);
    const returned = {
        isBaking:
            oven.get(WorkshopTrait)?.state === "working" &&
            oven.get(JobHeldTrait)?.job === VillagerJob.Farm,
        isHeld:
            (oven.get(WorkshopTrait)?.units ?? 0) > 0 &&
            oven.get(JobHeldTrait)?.job === VillagerJob.Farm,
        leftSeconds: readWorkLeft(back.farm.world, oven),
        loaves: readHazelsLoaves(back),
        goods: readRoundGoods(back),
        settledLoaves,
    };
    await back.farm.unmount();
    return returned;
}

/** Her round of the home plot and the meadow left at 13:30, in seconds
 *  after the leaving, and a time away inside the run's own last bake.
 *  Measured: the run has its first bake ready at 113.8 s and in the crate
 *  at 128.3 s, its second ready at 195.4 s and in the crate at 209.9 s,
 *  and its last ready at 237.5 s and in the crate at 253.5 s. Their chain
 *  alone, with no collection, would ready the last at 208.6 s. Her walk
 *  from her post to the oven and her collection, where a return stands
 *  her, take 10.4 s. The return reads the oven 0.5 s past the time away,
 *  after the road's steps and its own. */
const meadowRound = {
    hour: 13.5,
    firstReadySeconds: 113.8,
    firstLandSeconds: 128.3,
    secondReadySeconds: 195.4,
    secondLandSeconds: 209.9,
    lastReadySeconds: 237.5,
    lastLandSeconds: 253.5,
    postCollectionSeconds: 10.4,
    chainLastReadySeconds: 208.6,
    readSeconds: 0.5,
    lastBakeSeconds: 225,
};

/** The second live play lands the meadow round's second bake at, measured,
 *  and one by which a second time away lands it too. */
const liveSecondLandSeconds = 207.8;
const repeatedLandSeconds = 245;

//  A grind makes 17 sacks and a full bake takes 16, so her bag keeps a sack
//  of the first grind and two of the second, which the last bake's loaf
//  takes.
/** Where the round's flour not yet in the oven stands at a return, by the
 *  bakes still to go in. */
const roundGoods = {
    /** Her first bake is newly in: she has yet to load the second grind. */
    twoBakesUnground: { flour: 1, wheat: mill.most * 2, milled: 0 },
    twoBakesAtMill: { flour: 1, wheat: 0, milled: mill.most },
    twoBakesInBag: { flour: 1 + mill.most, wheat: 0, milled: 0 },
    lastBake: { flour: 2, wheat: 0, milled: 0 },
    none: { flour: 0, wheat: 0, milled: 0 },
    /** Her next round's first grind is at the mill as this one ends, and
     *  the wheat of its second in her bag. */
    nextRound: { flour: 0, wheat: mill.most * 2, milled: mill.most },
    /** The home plot's round is one full bake. Its grind makes a sack
     *  more, which the run does not count. */
    homeRound: {
        flour: 0,
        wheat: 0,
        milled: bakery.most * bakery.input.count,
    },
};

it.for([
    {
        name: "inside its last bake",
        awaySeconds: meadowRound.lastBakeSeconds,
        isBaking: true,
        crate: 2 * bakeLoaves,
        goods: roundGoods.nextRound,
    },
    {
        name: "inside its last bake after a settle that landed its first",
        awaySeconds: meadowRound.lastBakeSeconds,
        settleAtSeconds: meadowRound.firstLandSeconds + 8,
        isBaking: true,
        crate: 2 * bakeLoaves,
        goods: roundGoods.nextRound,
    },
    //  Her last bake is ready and waits for her collection, so live play
    //  lands its loaf no sooner than the run's landing.
    {
        name: "after its last bake is ready",
        awaySeconds: meadowRound.lastReadySeconds + 2.5,
        isBaking: true,
        crate: 2 * bakeLoaves,
        goods: roundGoods.nextRound,
    },
    {
        name: "after its last bake is ready after a settle that landed its first",
        awaySeconds: meadowRound.lastReadySeconds + 2.5,
        settleAtSeconds: meadowRound.firstLandSeconds + 8,
        isBaking: true,
        crate: 2 * bakeLoaves,
        goods: roundGoods.nextRound,
    },
    //  She has collected her first bake and fetches the flour of her
    //  second, which is not in yet.
    {
        name: "between her first and second bakes",
        awaySeconds: meadowRound.firstLandSeconds + 12,
        isBaking: false,
        crate: bakeLoaves,
        goods: roundGoods.twoBakesAtMill,
    },
    {
        name: "between her first and second bakes after a settle that landed her first",
        awaySeconds: meadowRound.firstLandSeconds + 12,
        settleAtSeconds: meadowRound.firstLandSeconds + 8,
        isBaking: false,
        crate: bakeLoaves,
        goods: roundGoods.twoBakesAtMill,
    },
    //  Her second bake goes in once she has collected the first, so it
    //  still waits for her in the oven, and the last is not in yet,
    //  though their chain alone would have the last baking.
    {
        name: "while her second bake waits for her",
        awaySeconds: meadowRound.secondReadySeconds + 4,
        isBaking: false,
        isHeld: true,
        crate: bakeLoaves,
        goods: roundGoods.lastBake,
    },
    //  Past the second its chain alone would ready the last bake, which
    //  still bakes, since it went in only once she had collected the
    //  second.
    {
        name: "past its chain's last ready second",
        awaySeconds: meadowRound.chainLastReadySeconds + 3,
        isBaking: true,
        crate: 2 * bakeLoaves,
        goods: roundGoods.none,
    },
])(
    "leaves the meadow round's last bake as each collection allows after a return $name",
    { timeout: 120_000 },
    async (
        {
            awaySeconds,
            settleAtSeconds,
            isBaking,
            isHeld = isBaking,
            crate,
            goods,
        },
        { scene },
    ) => {
        const returned = await returnToRound(scene, {
            hour: meadowRound.hour,
            awaySeconds,
            settleAtSeconds,
        });

        expect(returned.isBaking).toBe(isBaking);
        expect(returned.isHeld).toBe(isHeld);
        expect(returned.loaves).toEqual({ crate, carried: 0 });
        expect(returned.goods).toEqual(goods);
        //  The oven holds the bake until the run's landing less her walk
        //  from her post and her collection, so live play lands it no
        //  sooner, and at most a whole bake.
        if (isBaking)
            expect(returned.leftSeconds).toBeCloseTo(
                Math.min(
                    bakery.seconds,
                    meadowRound.lastLandSeconds -
                        meadowRound.postCollectionSeconds -
                        awaySeconds -
                        meadowRound.readSeconds,
                ),
                0,
            );
    },
);

//  The flour of the bakes after the one she waits on goes to the last stage
//  of her chain from which she puts the next in no sooner than waiting.
//  midBakeReturn.extended.test.tsx plays two such returns on to their
//  bakes' landings.
it.for([
    {
        name: "with her first bake newly in the oven",
        awaySeconds: meadowRound.firstReadySeconds - bakery.seconds + 4,
        isHeld: true,
        crate: 0,
        goods: roundGoods.twoBakesUnground,
    },
    {
        name: "later in her first bake",
        awaySeconds: meadowRound.firstReadySeconds - 5,
        isHeld: true,
        crate: 0,
        goods: roundGoods.twoBakesAtMill,
    },
    {
        //  Wheat in her bag would send her to the mill before the oven, and
        //  the bake that waits there would land 38 s late.
        name: "with her first bake ready in the oven",
        awaySeconds: meadowRound.firstReadySeconds + 10,
        isHeld: true,
        crate: 0,
        goods: roundGoods.twoBakesAtMill,
    },
    {
        name: "with her at the oven with the second bake's flour",
        awaySeconds: meadowRound.secondReadySeconds - bakery.seconds - 3,
        isHeld: false,
        crate: bakeLoaves,
        goods: roundGoods.twoBakesInBag,
    },
    {
        name: "in her second bake",
        awaySeconds: meadowRound.secondReadySeconds - 10,
        isHeld: true,
        crate: bakeLoaves,
        goods: roundGoods.lastBake,
    },
    {
        //  Her round is one bake here, in the crate by 131 s, and the next
        //  round's goes in at about 163 s.
        name: "between two rounds on the home plot alone",
        isMeadowOpen: false,
        awaySeconds: 140,
        isHeld: false,
        crate: bakeLoaves,
        goods: roundGoods.homeRound,
    },
    {
        //  The run has collected her second bake's flour by then. In her
        //  bag it would bake 18 s sooner than live play's.
        name: "from a second time away on her way with the second bake's flour",
        leaveAgainAtSeconds: 110,
        awaySeconds: 132,
        isHeld: false,
        crate: bakeLoaves,
        goods: roundGoods.twoBakesAtMill,
    },
])(
    "leaves the flour of Hazel's later bakes where she takes it up after a return $name",
    { timeout: 120_000 },
    async (
        {
            isMeadowOpen,
            leaveAgainAtSeconds,
            awaySeconds,
            isHeld,
            crate,
            goods,
        },
        { scene },
    ) => {
        const returned = await returnToRound(scene, {
            hour: meadowRound.hour,
            isMeadowOpen,
            leaveAgainAtSeconds,
            awaySeconds,
        });

        expect(returned.isHeld).toBe(isHeld);
        expect(returned.loaves).toEqual({ crate, carried: 0 });
        expect(returned.goods).toEqual(goods);
    },
);

//  The first return leaves the second bake's flour grinding at the mill, and
//  live play lands that bake at 208 s. A round begun again from her plots
//  lands it past 250 s.
it.for([
    {
        name: "with her first bake in the oven",
        leaveAgainAtSeconds: 110,
    },
    {
        name: "with the mill's grind alone under way",
        leaveAgainAtSeconds: 130,
    },
])(
    "bakes the flour a return left at the mill on the next time away, left $name",
    { timeout: 120_000 },
    async ({ leaveAgainAtSeconds }, { scene }) => {
        const returned = await returnToRound(scene, {
            hour: meadowRound.hour,
            leaveAgainAtSeconds,
            settleAtSeconds: liveSecondLandSeconds,
            awaySeconds: repeatedLandSeconds,
        });

        expect(returned.settledLoaves).toBe(bakeLoaves);
        expect(returned.loaves.crate).toBe(2 * bakeLoaves);
    },
);

/** The seconds until Hazel's oven bakes a batch of hers in `yard`, which
 *  must be before her shift ends. */
function stepUntilPutIn(yard: Farmyard) {
    const { world } = yard.farm;
    const from = readGameSeconds(world);
    const oven = findWorkshop(yard, bakery.name);
    stepUntil(
        yard.farm,
        () =>
            oven.get(WorkshopTrait)?.state === "working" &&
            oven.get(JobHeldTrait)?.job === VillagerJob.Farm,
        { maxSeconds: 9 },
    );
    return readGameSeconds(world) - from;
}

//  Her sack holds a bake's flour as the player leaves, and the mill takes
//  no batch of hers. The run claims it as she reaches the oven, before each
//  return here, and has yet to put it in. As wheat that bake would wait on
//  the mill, and behind the player's batch until the player collects it.
it.for([
    {
        name: "past her shift's end, with the player's batch in the mill",
        open: openPlayersGrind,
        hour: jobHours.end - 0.25,
        awaySeconds: 5.5,
    },
    {
        name: "in her hours, with her own grind in the mill",
        open: openMillDue,
        hour: meadowRound.hour,
        awaySeconds: 10,
    },
])(
    "keeps the flour Hazel had in her sack for the oven after a return, where the run lands its bake $name",
    { timeout: 120_000 },
    async ({ open, hour, awaySeconds }, { scene }) => {
        const openAt = async (atHour: number) => {
            const yard = await open(scene);
            setTimeOfDay(requireAuthority(yard.farm.world), atHour);
            return yard;
        };
        const stayed = await openAt(hour);
        const waitedSeconds = stepUntilPutIn(stayed);
        await stayed.farm.unmount();
        const left = await openAt(hour + (awaySeconds * 24) / farmDaySeconds);

        const back = await spendAwayFrom(scene, left, {
            map: FarmMap.Farm,
            seconds: awaySeconds - leavingSeconds,
        });

        const { flour, wheat } = readRoundGoods(back);
        expect({ flour, wheat }).toEqual({
            flour: bakery.most * bakery.input.count,
            wheat: 0,
        });
        expect(awaySeconds + stepUntilPutIn(back)).toBeGreaterThanOrEqual(
            waitedSeconds,
        );
        await back.farm.unmount();
    },
);

//  A settle 4.5 s before the second bake is collected: the chain alone
//  would land it about 10 s before the settle.
it(
    "credits a settle with the meadow round's second bake only once she has collected it",
    { timeout: 120_000 },
    async ({ scene }) => {
        const returned = await returnToRound(scene, {
            hour: meadowRound.hour,
            awaySeconds: meadowRound.lastBakeSeconds,
            settleAtSeconds: meadowRound.secondLandSeconds - 4.5,
        });

        expect(returned.settledLoaves).toBe(bakeLoaves);
        expect(returned.isBaking).toBe(true);
        expect(returned.loaves).toEqual({ crate: 2 * bakeLoaves, carried: 0 });
    },
);

//  Room for one bake's loaves alone or fewer, which live play stops at:
//  her first bake lands what fits, and the round stops there.
// ponytail: the overflow counts none on arrival, where live play leaves it
// in her hand. Keeping it in her bag lifts it, once the closed-time test
// bounds her crate apart from her bag.
it.for([
    { name: "fills", room: bakeLoaves },
    { name: "overfills", room: bakeLoaves - 3 },
])(
    "stops the round at its first bake after a return in its last bake where that bake $name her crate",
    { timeout: 120_000 },
    async ({ room }, { scene }) => {
        const crateLoaves = jobRules.crateLoaves - room;

        const returned = await returnToRound(scene, {
            hour: meadowRound.hour,
            awaySeconds: meadowRound.lastBakeSeconds,
            crateLoaves,
        });

        expect(returned.isHeld).toBe(false);
        expect(returned.loaves).toEqual({
            crate: jobRules.crateLoaves,
            carried: 0,
        });
    },
);

//  Live play's bake waits in the oven for her next shift, so the run's
//  does too, and lands nothing sooner.
it(
    "keeps the round's first bake in the oven after a return where she could not collect it in her hours",
    { timeout: 120_000 },
    async ({ scene }) => {
        const { hour, firstReadySeconds, lastBakeSeconds } = meadowRound;
        const day = 24 / farmDaySeconds;
        //  Late enough that the round's first bake comes ready 5 s past
        //  her shift's end.
        const lateHour = jobHours.end - (firstReadySeconds - 5) * day;
        expect(lateHour).toBeGreaterThan(hour);

        const returned = await returnToRound(scene, {
            hour: lateHour,
            awaySeconds: lastBakeSeconds,
        });

        expect(returned.isHeld).toBe(true);
        expect(returned.leftSeconds).toBeLessThanOrEqual(bakery.seconds);
        expect(returned.loaves).toEqual({ crate: 0, carried: 0 });
    },
);
