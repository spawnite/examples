// @vitest-environment node
import { expect } from "vitest";
import {
    addOrSetTrait,
    DayClockTrait,
    readGameSeconds,
    requireAuthority,
    setTimeOfDay,
    setTrait,
    stepSeconds,
    stepUntil,
} from "@spawnite/engine/core";
import { countItem } from "@spawnite/engine/inventory";
import type { Scene } from "@spawnite/engine/testing";
import { WorkshopTrait } from "../../src/kits/diorama-village";
import { farmDaySeconds } from "../../src/farm/closedTime";
import { jobHours } from "../../src/farm/days";
import { FarmCrop } from "../../src/farm/crops";
import { jobRules } from "../../src/farm/farmJob";
import { FarmItem } from "../../src/farm/items";
import {
    JobCrateTrait,
    JobHeldTrait,
    readWage,
    VillagerJob,
} from "../../src/farm/jobs";
import { PlotTrait } from "../../src/farm/plot";
import { FarmMap } from "../../src/farm/maps";
import {
    bakery,
    breadPudding,
    mill,
    villageBakery,
} from "../../src/farm/workshops";
import {
    openWorkingBakery,
    readBakerCrate,
    readLarder,
    requireBaker,
    stepUntilBaking,
} from "./bakeryYard";
import {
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
    findMeadow,
    findWorkshop,
    harvestCount,
    it,
    leaveEarlier,
    leavingSeconds,
    meadowPosition,
    onRoad,
    readWorkLeft,
    spendAwayFrom,
    travel,
    writePatchOpen,
    type Farmyard,
} from "./farmyard";

//  A time away that ends while a batch the run started still bakes: the
//  batch stands in its oven with the bake it has left, so play lands it
//  about when waiting does, rather than baking it again from its start.

/** The working bakery at the start of Elsie's afternoon, her oven idle. */
async function openAfternoonBakery(scene: Scene) {
    const yard = await openWorkingBakery(scene);
    setTimeOfDay(requireAuthority(yard.farm.world), jobHours.afterNoon);
    return yard;
}

/** Seconds either side of waiting's landing a return mid-bake lands the
 *  same batch in: the run's walks, stand to stand, against live play's
 *  from where the return stands her. Measured: Elsie 3.7 s late at every
 *  return through her bake, Hazel from 1.6 s early to 4.7 s late in the
 *  last two thirds of hers. The old run landed them 10 s to 47 s late. */
const midBakeMarginSeconds = 5;

/** Seconds the return's oven may hold past the bake waiting's batch had
 *  left at the same second, where it still baked: the run's put-in
 *  against live play's. Measured: Elsie 3.7 s for a batch from idle and
 *  1.0 s for a second batch. */
const bakeLeftMarginSeconds = 5;

/** Seconds the waited read of a batch coming ready can lag it: the
 *  arrival's step. */
const readLagSeconds = 0.1;

it.for([
    {
        name: "Elsie's puddings",
        map: FarmMap.Village,
        job: VillagerJob.Bakery,
        recipe: villageBakery.name,
        bakeSeconds: breadPudding.seconds,
        open: openAfternoonBakery,
    },
    //  A return early in her bake finds her plot as the run left it, so
    //  she sows, cuts and takes it to the mill before her collection.
    {
        name: "Hazel's loaves",
        map: FarmMap.Farm,
        job: VillagerJob.Farm,
        recipe: bakery.name,
        bakeSeconds: bakery.seconds,
        open: (scene: Scene) =>
            openFirstBake(scene, { source: BakeSource.Bag }),
    },
])(
    "lands $name about when waiting does after a return mid-bake",
    { timeout: 300_000 },
    async ({ map, job, recipe, bakeSeconds, open }, { scene }) => {
        const compared = await compareMidBakeReturn(scene, {
            map,
            open,
            job,
            recipe,
            earlySeconds: bakeSeconds / 2,
        });

        expect(compared.atReturn).toEqual({
            isLanded: false,
            state: "working",
            heldBy: job,
        });
        expectNearWaiting(compared);
    },
);

/** What `expectNearWaiting` reads of a comparison. */
interface Compared {
    waitedSeconds: number;
    returnedSeconds: number;
    leftSeconds: number | null;
    waitedLeftSeconds: number | null;
}

/** Expects the return's oven to come ready no sooner than waiting's did,
 *  and about then where waiting's still baked at the return's second, and
 *  its batch to land about when waiting's does. Live Hazel's bake can end
 *  before the return's second while she works a plot, and she collects it
 *  later, so only the landing bounds hers. */
function expectNearWaiting(compared: Compared) {
    const { leftSeconds, waitedLeftSeconds } = compared;
    if (leftSeconds === null || waitedLeftSeconds === null)
        throw new Error("no bake to compare");
    expect(leftSeconds).toBeGreaterThanOrEqual(
        waitedLeftSeconds - readLagSeconds,
    );
    if (waitedLeftSeconds > 0)
        expect(leftSeconds - waitedLeftSeconds).toBeLessThanOrEqual(
            bakeLeftMarginSeconds,
        );
    expect(
        Math.abs(compared.returnedSeconds - compared.waitedSeconds),
    ).toBeLessThanOrEqual(midBakeMarginSeconds);
}

/** Seconds of the bake left in Elsie's first batch as the span starts. */
const firstLeftSeconds = 12;

/** The working bakery with Elsie's first batch of puddings in the oven,
 *  `firstLeftSeconds` of its bake left, and the larder holding two more
 *  batches. */
async function openOvenPartBaked(scene: Scene) {
    const yard = await openWorkingBakery(scene);
    const { oven } = stepUntilBaking(yard);
    setTrait(requireAuthority(yard.farm.world), oven, WorkshopTrait, {
        waitStartAtSeconds:
            readGameSeconds(yard.farm.world) -
            breadPudding.seconds +
            firstLeftSeconds,
    });
    return yard;
}

/** The puddings and their goods of Elsie's on the village: in her crate
 *  and her bag, and each input in her larder, her bag and her oven. */
function readBakeryTotals(yard: Farmyard) {
    const baker = requireBaker(yard);
    const oven = findWorkshop(yard, villageBakery.name);
    const ovenUnits = oven.has(JobHeldTrait)
        ? (oven.get(WorkshopTrait)?.units ?? 0)
        : 0;
    const larder = readLarder(yard);
    return {
        crate: readBakerCrate(yard)[FarmItem.BreadPudding] ?? 0,
        carried: countItem(baker, FarmItem.BreadPudding),
        inputs: breadPudding.inputs.map(
            ({ item, count }) =>
                (larder[item] ?? 0) +
                countItem(baker, item) +
                ovenUnits * count,
        ),
    };
}

it(
    "takes out Elsie's first batch once and leaves her second in the oven after a return in its bake",
    {
        timeout: 300_000,
    },
    async ({ scene }) => {
        const puddings = breadPudding.most - readWage(breadPudding.most);
        const compared = await compareMidBakeReturn(scene, {
            map: FarmMap.Village,
            open: openOvenPartBaked,
            job: VillagerJob.Bakery,
            recipe: villageBakery.name,
            earlySeconds: breadPudding.seconds / 2,
            gain: 2 * puddings,
            readTotals: readBakeryTotals,
        });

        expect(compared.atReturn).toEqual({
            isLanded: false,
            state: "working",
            heldBy: VillagerJob.Bakery,
        });
        expect(compared.returnedTotals).toEqual(compared.waitedTotals);
        expectNearWaiting(compared);
    },
);

/** The wheat on each plot she works: the home plot, and the meadow's
 *  where it is open. */
const readHazelsWheat = (yard: Farmyard, isMeadowOpen: boolean) =>
    (isMeadowOpen ? [yard.plot, findMeadow(yard).plot] : [yard.plot]).map(
        (plot) => plot.get(PlotTrait)?.planted,
    );

/** Seconds from her oven coming ready after a return to its loaves in
 *  her crate: the order she took in the bake, such as a sowing, her
 *  hand-over and her walk. Measured: 25.8 s on the home plot, and 11.6 s
 *  in live play's wait from the bake's start. */
const collectionMarginSeconds = bakery.seconds;

/** The loaves of a full bake, her wage kept. */
const bakeLoaves = bakery.most - readWage(bakery.most);

/** Sows her home plot with wheat a second short of ripe, so her first
 *  round of the run cuts it. */
function sowNearlyRipe(yard: Farmyard) {
    const { world } = yard.farm;
    const authority = requireAuthority(world);
    setTrait(authority, yard.plot, PlotTrait, {
        state: "growing",
        planted: harvestCount,
        crop: FarmCrop.Wheat,
        waitStartAtSeconds: readGameSeconds(world) - 3,
        waitHeldAtSeconds: null,
    });
    addOrSetTrait(authority, yard.plot, JobHeldTrait, {
        job: VillagerJob.Farm,
    });
}

//  The run lands a round a few seconds after live play does, so the return
//  comes inside the run's own last bake, looked for from half a bake before
//  waiting's landing on.
it.for([
    {
        name: "from empty soil on the home plot",
        loaves: [bakeLoaves],
        isMeadowOpen: false,
        isSown: false,
        isNearWaiting: true,
    },
    //  Their wheat grinds to two full bakes and a loaf over.
    {
        name: "from empty soil on the home plot and the meadow",
        loaves: [bakeLoaves, bakeLoaves, 1],
        isMeadowOpen: true,
        isSown: false,
        //  Left at 11:00. A return in its last loaf's bake lands it about
        //  50 s after waiting, never sooner: she sows a plot before she
        //  collects it, where waiting's Hazel collects it on her way.
        hour: 11,
        isNearWaiting: false,
    },
    //  The round cuts the plot the run began with, which live play would
    //  cut again if the return left it.
    {
        name: "of her wheat nearly ripe at the leaving",
        loaves: [bakeLoaves],
        isMeadowOpen: false,
        isSown: true,
        isNearWaiting: true,
    },
])(
    "finds the last bake of Hazel's round $name in the oven after a return in it",
    { timeout: 300_000 },
    async (
        { loaves, isMeadowOpen, isSown, hour, isNearWaiting },
        { scene },
    ) => {
        const open = async (opened: Scene) => {
            const yard = await openHiredFarm(opened);
            if (isMeadowOpen) await writePatchOpen(yard, meadowPosition);
            if (isSown) sowNearlyRipe(yard);
            if (hour !== undefined) {
                setTimeOfDay(requireAuthority(yard.farm.world), hour);
                stepSeconds(yard.farm, 0.05);
            }
            return yard;
        };
        const earlier = loaves
            .slice(0, -1)
            .reduce((sum, count) => sum + count, 0);
        const compared = await compareMidBakeReturn(scene, {
            map: FarmMap.Farm,
            open,
            job: VillagerJob.Farm,
            recipe: bakery.name,
            earlySeconds: bakery.seconds / 2,
            probeSeconds: bakery.seconds / 2,
            gain: earlier + (loaves.at(-1) ?? 0),
            readTotals: readHazelsLoaves,
            readAtReturn: (yard) => ({
                loaves: readHazelsLoaves(yard),
                wheat: readHazelsWheat(yard, isMeadowOpen),
            }),
        });

        expect(compared.atReturn).toEqual({
            isLanded: false,
            state: "working",
            heldBy: VillagerJob.Farm,
        });
        const { leftSeconds } = compared;
        if (leftSeconds === null) throw new Error("no bake left");
        expect(leftSeconds).toBeLessThanOrEqual(bakery.seconds);
        expect(compared.readAt?.loaves.crate).toBe(earlier);
        //  The round cut them, so live play cuts none of it again.
        for (const planted of compared.readAt?.wheat ?? [])
            expect(planted).toBe(0);
        expect(compared.returnedSeconds).toBeGreaterThanOrEqual(
            compared.waitedSeconds,
        );
        expect(
            compared.returnedSeconds - compared.awaySeconds - leftSeconds,
        ).toBeLessThanOrEqual(collectionMarginSeconds);
        if (isNearWaiting)
            expect(
                compared.returnedSeconds - compared.waitedSeconds,
            ).toBeLessThanOrEqual(midBakeMarginSeconds);
        expect(compared.returnedTotals).toEqual(compared.waitedTotals);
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
 *  and its last ready at 237.5 s and in the crate at 259.0 s. Their chain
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
    lastLandSeconds: 259.0,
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
        goods: roundGoods.none,
    },
    {
        name: "inside its last bake after a settle that landed its first",
        awaySeconds: meadowRound.lastBakeSeconds,
        settleAtSeconds: meadowRound.firstLandSeconds + 8,
        isBaking: true,
        crate: 2 * bakeLoaves,
        goods: roundGoods.none,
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
//  no batch of hers. The run claims it on her walk from her post, before
//  each return here. As wheat that bake would wait on the mill, and behind
//  the player's batch until the player collects it.
it.for([
    {
        name: "past her shift's end, with the player's batch in the mill",
        open: openPlayersGrind,
        hour: jobHours.end - 0.25,
        awaySeconds: 8.5,
    },
    {
        name: "in her hours, with her own grind in the mill",
        open: openMillDue,
        hour: meadowRound.hour,
        awaySeconds: 13,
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
