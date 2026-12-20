import {
    addTrait,
    createQuery,
    findEntity,
    measureLength,
    removeTrait,
    TransformTrait,
    type AuthoritativeStep,
    type Entity,
    type Position,
    type World,
} from "@spawnite/engine/core";
import { countItem } from "@spawnite/engine/inventory";
import {
    collectWorkshopBatch,
    FieldAct,
    measureFieldAct,
    RequestBoardTrait,
    startWorkshopBatch,
    WorkshopMachine,
    WorkshopTrait,
} from "../kits/diorama-village";
import { FarmCrop } from "./crops";
import { FarmItem } from "./items";
import {
    findJobCrate,
    findNearestStation,
    findProductiveRate,
    isCarryingGoods,
    JobBlock,
    JobCrateTrait,
    JobHeldTrait,
    JobTrait,
    readCrateRoom,
    hasPlotWork,
    deductWage,
    measurePlotRoundSeconds,
    placePlotStand,
    longestFieldActSeconds,
    readPlotActSeconds,
    readWage,
    VillagerJob,
    VillagerJobTrait,
    workCrate,
    type JobKind,
    type JobLanding,
    type JobRate,
    type LeaveUnderWayOptions,
    type RateOptions,
    type JobWork,
    type PlotJobRules,
    tendPlot,
    type UnderWayBatch,
    type WalkOptions,
} from "./jobs";
import { defineCrateOutlet } from "./crateOutlet";
import type {
    JobLand,
    LandPlot,
    LandWorkshop,
    StandingJobLand,
} from "./jobLand";
import { FarmMap } from "./maps";
import { isSprinkled } from "./upgrades";
import { playFieldAct, plotColumns, plotRows, PlotTrait } from "./plot";
import { readPlaceKey } from "./villagePatches";
import {
    bakeryPosition,
    cratePosition,
    meadowPosition,
    millPosition,
    plotPosition,
} from "../maps/farmPlaces";
import { bakery, findWorkshop, isWorkshopBuilt, mill } from "./workshops";

/** The villager who moves into the cottage and takes the farm's job: the
 *  name the prompt gives. */
export const handName = "Hazel";

//  The farm's standing job, its rules and not the kit's: the villager who
//  moves into the cottage takes it with a handshake once the mill and the
//  bakery stand, and runs the farm's wheat to bread on her own from then
//  on. Stardew Valley's Junimo hut harvests and
//  never sows, and Graveyard Keeper's zombies run one station each; The
//  Settlers' and Anno's workers carry a chain's goods between its
//  buildings, which is the hand-over here. She tends every plot, carries
//  the wheat to the mill and the flour to the bakery, and stacks the bread
//  in a crate by the bakery, so the player sees each step and what it
//  made. Her wage is a loaf in six of each batch she bakes, so the job never
//  stops for want of coins.

/** The job's numbers: the farm's rules. */
export const jobRules = {
    /** The board's reputation the villager moves in at. A request pays 1
     *  to 5, Marigold's 1.4 on average, so a player who fills each as it
     *  pins reaches it after about 14 of hers, or fewer with the mill's
     *  and the bakery's: by our estimate 10 to 15 minutes of play. */
    reputationMark: 20,
    //  Three and a half of the bakery's batches after her wage, 480 coins
    //  at the stall: a night's work and more, so the crate fills by
    //  morning and waits for the player, or the cart a later layer brings.
    /** The loaves the crate holds. */
    crateLoaves: 24,
};

//  The Settlers' carriers hold goods at a flag while the next building is
//  full; here the hand carries at most a batch of the next step's goods
//  and a step's yield beside it, so a blocked mill or bakery leaves the
//  plots ripe and the mill idle rather than filling her sack.
/** The sheaves she carries at most before she harvests again: one mill
 *  batch's. */
const heldWheat = mill.most * mill.input.count;
/** The flour she carries at most before she grinds again: one bakery
 *  batch's. */
const heldFlour = bakery.most * bakery.input.count;

/** Hazel's plot work: wheat, and a harvest while she carries less than a
 *  mill batch of sheaves. */
const farmPlotRules: PlotJobRules = {
    job: VillagerJob.Farm,
    readCrop: () => FarmCrop.Wheat,
    isHarvestDue: (hand) => countItem(hand, FarmItem.Wheat) < heldWheat,
};

/** Whether `plot` has a step of Hazel's job for `hand` now. */
const hasFarmPlotWork = (plot: Entity, hand: Entity) =>
    hasPlotWork(plot, hand, farmPlotRules);

/** The mill's or the bakery's recipe, each of one input. */
export type JobRecipe = typeof mill | typeof bakery;

/** The recipe a workshop works, where it is the mill or the bakery. */
function readJobRecipe(workshop: Entity): JobRecipe | null {
    const name = workshop.get(WorkshopTrait)?.recipe;
    return name === mill.name ? mill : name === bakery.name ? bakery : null;
}

/** Takes the hand's own ready batch out of `workshop` into her bag,
 *  keeping her wage of the bakery's bread, or puts in a batch of what she
 *  carries; whether she did either. */
function workWorkshop(step: AuthoritativeStep, workshop: Entity, hand: Entity) {
    const recipe = readJobRecipe(workshop);
    if (!recipe) return false;
    if (workshop.has(JobHeldTrait) && workshop.has(WorkshopMachine.is.ready)) {
        const taken = collectWorkshopBatch(step, workshop, hand);
        if (!taken) return false;
        removeTrait(step, workshop, JobHeldTrait);
        if (recipe === bakery)
            deductWage(step, hand, { item: taken.item, count: taken.count });
    } else if (
        isStartDue(hand, recipe) &&
        startWorkshopBatch(step, workshop, hand) > 0
    )
        addTrait(step, workshop, JobHeldTrait, { job: VillagerJob.Farm });
    else return false;
    playFieldAct(step, hand, workshop, FieldAct.HandOver);
    return true;
}

/** Whether `hand` carries a batch's input for `recipe` and room on for
 *  what it makes: the mill waits while she holds a batch of flour. */
const isStartDue = (hand: Entity, recipe: JobRecipe) =>
    countItem(hand, recipe.input.item) >= recipe.input.count &&
    (recipe !== mill || countItem(hand, FarmItem.Flour) < heldFlour);

const plots = createQuery(PlotTrait, TransformTrait);
const boards = createQuery(RequestBoardTrait);

/** Whether a built workshop works or holds a batch that is not the
 *  hand's: the player's own, which the hand leaves alone. */
const isPlayersBatch = (workshop: Entity) =>
    !workshop.has(JobHeldTrait) &&
    (workshop.has(WorkshopMachine.is.working) ||
        workshop.has(WorkshopMachine.is.ready));

/** The chain's workshops, its far end first, and what waits on each. */
const chainWorkshops = [
    [bakery, JobBlock.BakeryBusy],
    [mill, JobBlock.MillBusy],
] as const;

//  Written in place by each read.
const nextWork: JobWork = { station: null, blocked: null };

/** Whether `workshop` takes the hand now: her ready batch to take out, or
 *  an idle workshop for what she carries. */
function isWorkshopDue(workshop: Entity, hand: Entity, recipe: JobRecipe) {
    if (workshop.has(JobHeldTrait))
        return workshop.has(WorkshopMachine.is.ready);
    return workshop.has(WorkshopMachine.is.idle) && isStartDue(hand, recipe);
}

/** Reads what the job does next for `hand`, the chain's far end first so
 *  the goods move on: bread to the crate, the bakery, the mill, then the
 *  plot nearest her with a step. A full crate stops the whole job, since
 *  its bread would have nowhere to go. A read, for the step and a page
 *  alike. */
export function readFarmWork(world: World, hand: Entity): JobWork {
    nextWork.station = null;
    nextWork.blocked = null;
    const crate = findJobCrate(world, VillagerJob.Farm);
    if (!crate || readFarmCrateRoom(world) === 0) {
        nextWork.blocked = JobBlock.CrateFull;
        return nextWork;
    }
    if (isCarryingGoods(hand, farmJobGoods)) {
        nextWork.station = crate;
        return nextWork;
    }
    for (const [recipe, block] of chainWorkshops) {
        const workshop = findWorkshop(world, recipe.name);
        if (!workshop || workshop.has(WorkshopMachine.is.unbuilt)) continue;
        if (isWorkshopDue(workshop, hand, recipe)) {
            nextWork.station = workshop;
            return nextWork;
        }
        if (
            !nextWork.blocked &&
            isPlayersBatch(workshop) &&
            countItem(hand, recipe.input.item) >= recipe.input.count
        )
            nextWork.blocked = block;
    }
    nextWork.station = findNearestStation(world, hand, {
        query: plots,
        hasWork: hasFarmPlotWork,
    });
    return nextWork;
}

/** The loaves the farm's crate has room for: none where it is full or
 *  gone. */
const readFarmCrateRoom = (world: World) =>
    readCrateRoom(
        world,
        findJobCrate(world, VillagerJob.Farm),
        jobRules.crateLoaves,
    );

/** Whether the mill and the bakery both stand built, which the job needs. */
export const isJobOpen = (world: World) =>
    isWorkshopBuilt(world, mill.name) && isWorkshopBuilt(world, bakery.name);

/** Whether the board's reputation has reached the mark the villager
 *  moves in at. */
export function isMoveInMarkReached(world: World) {
    return !!findEntity(
        world,
        boards,
        (board) =>
            (board.get(RequestBoardTrait)?.reputation ?? 0) >=
            jobRules.reputationMark,
    );
}

/** Whether `workshop` takes the hand's batches through skipped time:
 *  built and running, and no batch of the player's in it, which she
 *  leaves until the player takes it. */
const isRunFree = (workshop: Readonly<LandWorkshop> | null) =>
    !!workshop &&
    !workshop.isUnbuilt &&
    !workshop.isPaused &&
    !(workshop.heldBy === null && (workshop.isWorking || workshop.isReady));

/** Every plot's size on the farm. */
const farmPlotSize = { columns: plotColumns, rows: plotRows };

//  Her route on the navmesh bends round the mill, its haystack and the
//  pines on its lane, so a run that charged a straight line would land
//  her loaves sooner than live play does.
// ponytail: measured on today's farm map, and on no other: a change to the
// map, its props or the engine's route search moves them, and
// test/farm/farmWalks.test.tsx fails on a leg charged short. A route's
// length read from the map's navmesh as the player leaves would lift it.
/** The metres of each of the farm's walks whose route runs more than 5%
 *  past its straight line, by the place key of each end in the order she
 *  walks it: the navmesh's search may route a walk and its way back
 *  apart. */
const farmRouteMetres = new Map<string, number>();
const homeStand = placePlotStand(plotPosition, farmPlotSize);
const meadowStand = placePlotStand(meadowPosition, farmPlotSize);
for (const [from, to, metres] of [
    [millPosition, bakeryPosition, 27.4],
    [bakeryPosition, millPosition, 27.4],
    [millPosition, cratePosition, 26],
    [cratePosition, millPosition, 26],
    [millPosition, homeStand, 22.5],
    [homeStand, millPosition, 26.1],
    [millPosition, meadowStand, 19.9],
    [meadowStand, millPosition, 19.9],
] as const)
    farmRouteMetres.set(readLegKey(from, to), metres);

/** The key of the walk from `from` to `to` in `farmRouteMetres`. */
function readLegKey(from: Readonly<Position>, to: Readonly<Position>) {
    return `${readPlaceKey(from[0], from[2])} ${readPlaceKey(to[0], to[2])}`;
}

/** Metres Hazel walks from `from` to `to`: her route's where it bends, a
 *  straight line elsewhere. */
export const readFarmWalkMetres = (
    from: Readonly<Position>,
    to: Readonly<Position>,
) =>
    farmRouteMetres.get(readLegKey(from, to)) ??
    measureLength(to[0] - from[0], to[2] - from[2]);

/** Seconds Hazel walking at `speed` takes from `from` to `to`, as
 *  `readFarmWalkMetres` measures it. */
function measureFarmWalkSeconds({ speed, from, to }: WalkOptions) {
    if (speed <= 0) return Infinity;
    return readFarmWalkMetres(from, to) / speed;
}
/** Seconds Hazel walking at `speed` takes from `from` to `to` and back,
 *  each way as `readFarmWalkMetres` measures it. */
export const measureFarmRoundSeconds = (options: WalkOptions) =>
    measureFarmWalkSeconds(options) +
    measureFarmWalkSeconds({ ...options, from: options.to, to: options.from });
/** Seconds of the longer way of Hazel's walk between `from` and `to`,
 *  for a bound on one step of hers whichever way she walks it. */
const measureFarmStepSeconds = (options: WalkOptions) =>
    Math.max(
        measureFarmWalkSeconds(options),
        measureFarmWalkSeconds({
            ...options,
            from: options.to,
            to: options.from,
        }),
    );

/** Seconds a hand-over at a workshop or the crate takes her. */
const handOverSeconds = measureFieldAct(FieldAct.HandOver).seconds;

//  Written in place by each read.
const farmRate: JobRate = {
    labourSeconds: 0,
    readySeconds: 0,
    longestStepSeconds: 0,
    batchGoods: {},
};
const farmRound = {
    sheaves: 0,
    labour: 0,
    longest: 0,
    step: 0,
    grownAt: -Infinity,
};
const farmRoundOptions = {
    speed: 0,
    mill: [0, 0, 0] as Readonly<Position>,
    isSprinkled: false,
    seeded: false,
};

/** Adds `plot`'s share of a round to the hand's pace, where she works
 *  it: its sheaves, her acts and her walk to the mill and back, and its
 *  round of wheat. A crop the player sowed is the player's. A seeded
 *  round takes only the wheat of hers growing as the run began, each cut
 *  once it ripens, so a plot standing empty waits for the round after
 *  rather than holding it back. */
// ponytail: the wheat's growth left counts no watering of hers, so the
// cut lands late by up to a watering's share of the stages left: fewer
// loaves than live play, never more. Her pours in the wait would make it
// exact.
function countFarmRound(plot: Readonly<LandPlot>) {
    const { speed, mill, isSprinkled, seeded } = farmRoundOptions;
    if (plot.isWild || (plot.isPlanted && plot.heldBy === null)) return;
    const grownAtSeconds =
        plot.heldBy === VillagerJob.Farm ? plot.grownAtSeconds : null;
    if (seeded && grownAtSeconds === null) return;
    const there = { speed, from: plot.stand, to: mill };
    const leg = measureFarmStepSeconds(there);
    const walk = measureFarmRoundSeconds(there);
    farmRound.step = Math.max(farmRound.step, leg + longestFieldActSeconds);
    if (seeded) {
        // ponytail: the last crop to grow holds back the rest, so a lot of
        // staggered ages lands its first round late by the spread: fewer goods
        // than live play, never more. A landing per station would lift it.
        farmRound.sheaves += plot.planted;
        farmRound.labour += stoopSeconds + walk;
        farmRound.grownAt = Math.max(farmRound.grownAt, grownAtSeconds ?? 0);
        return;
    }
    farmRound.sheaves += plot.columns * plot.rows;
    farmRound.labour += readPlotActSeconds(isSprinkled) + walk;
    farmRound.longest = Math.max(
        farmRound.longest,
        measurePlotRoundSeconds(FarmCrop.Wheat, isSprinkled) + walk,
    );
}

/** The loaves a round's `flour` gives after her wage, and each bake of
 *  them, a full batch at a time, one after another in the one oven. */
function countLoaves(flour: number) {
    const landings: JobLanding[] = [];
    let units = Math.floor(flour / bakery.input.count);
    let bakes = Math.ceil(units / bakery.most);
    let loaves = 0;
    while (units > 0) {
        const batch = Math.min(units, bakery.most);
        const baked = batch - readWage(batch);
        bakes -= 1;
        landings.push({
            units: baked,
            earlierSeconds: bakes * bakery.seconds,
        });
        loaves += baked;
        units -= batch;
    }
    return { loaves, landings };
}

//  Live play's Hazel takes the chain's far end first: the flour she
//  carries to the oven, the mill's flour, the wheat she carries to the
//  mill, then her plots. A run takes the goods she had under way the same
//  way, a bake at a time, before a round from empty stations.
/** Where Hazel's next bake in a run comes from, ahead of a round from
 *  empty stations, in the order live play's Hazel takes them. */
enum BakeFrom {
    /** The flour in her bag. */
    Bag = "bag",
    /** Her batch of flour ready at the mill. */
    Mill = "mill",
    /** The wheat in her bag, ground at the mill. */
    Wheat = "wheat",
    /** Her ripe plots, cut and ground at the mill. */
    Plots = "plots",
}

/** The bake a rate last read, which the claim of its batch takes: where it
 *  comes from, whether it collects her ready grind first, its loaves
 *  before her wage, and the flour and the wheat it takes from her bag
 *  once the mill's flour and her plots' wheat are in it. Written in place
 *  by each read. */
const bakePlan = {
    from: null as BakeFrom | null,
    isGrindCollected: false,
    units: 0,
    flour: 0,
    wheat: 0,
};

/** The places a farm run walks between. */
interface FarmPlaces {
    mill: Readonly<Position>;
    oven: Readonly<Position>;
    crate: Readonly<Position>;
}

/** The flour one grind of `wheat` gives, up to a mill batch. */
const readGrindFlour = (wheat: number) =>
    Math.min(mill.most, Math.floor(wheat / mill.input.count)) *
    mill.output.count;

/** The loaves a bake of `flour` gives before her wage, up to a batch. */
const readBakeUnits = (flour: number) =>
    Math.min(bakery.most, Math.floor(flour / bakery.input.count));

/** Reads into `bakePlan` a bake of `units` from `from`, its flour from what
 *  she holds first, `held`, and the rest ground from her wheat; whether
 *  there is one. */
function planBake(from: BakeFrom, units: number, held: number) {
    if (units < 1) return false;
    const flour = units * bakery.input.count;
    bakePlan.from = from;
    bakePlan.units = units;
    bakePlan.flour = Math.min(held, flour);
    bakePlan.wheat =
        ((flour - bakePlan.flour) / mill.output.count) * mill.input.count;
    return true;
}

/** Reads into `bakePlan` the bake Hazel takes next from what she had under
 *  way on `land`, the chain's far end first, as live play's Hazel takes
 *  them, or none; whether one is there. Each route needs only its own
 *  stations: the flour in her bag bakes past the player's grind. Her
 *  batch in the oven goes first, as her collection, so no bake starts
 *  while it holds the oven. A grind or a crop counts only where it stood
 *  ready as the run began, since a night and a walk home run the land's
 *  timers first: one ready since came ready while she worked. */
// ponytail: a grind that comes ready in the span waits for a round from
// her plots: fewer loaves than live play. Its ready second on the run's
// timeline would take it up. Her wheat growing as the span began is the
// seeded round's, cut as it ripens.
function readNextBake(land: JobLand) {
    const job = VillagerJob.Farm;
    bakePlan.from = null;
    bakePlan.isGrindCollected = false;
    const oven = land.readWorkshop(bakery.name);
    if (oven?.heldBy === job && (oven.isWorking || oven.isReady)) return false;
    const bagFlour = land.countBag(job, FarmItem.Flour);
    const bagWheat = land.countBag(job, FarmItem.Wheat);
    const millWorkshop = land.readWorkshop(mill.name);
    const isGrindReady = millWorkshop?.heldBy === job && millWorkshop.wasReady;
    const grindFlour = isGrindReady
        ? millWorkshop.units * mill.output.count
        : 0;
    if (bagFlour >= bakery.input.count)
        return planBake(BakeFrom.Bag, readBakeUnits(bagFlour), bagFlour);
    //  Her ready grind, collected, bakes where it makes a loaf; short of
    //  one, a grind of her wheat makes up the rest.
    const held = bagFlour + grindFlour;
    if (isGrindReady && readBakeUnits(held) > 0)
        return planBake(BakeFrom.Mill, readBakeUnits(held), held);
    const isMillIdle =
        isGrindReady ||
        (isRunFree(millWorkshop) &&
            !millWorkshop?.isWorking &&
            !millWorkshop?.isReady);
    if (!isMillIdle) return false;
    bakePlan.isGrindCollected = isGrindReady;
    if (
        bagWheat >= mill.input.count &&
        planBake(
            BakeFrom.Wheat,
            readBakeUnits(held + readGrindFlour(bagWheat)),
            held,
        )
    )
        return true;
    let ripeWheat = 0;
    land.eachPlot((plot) => {
        if (plot.heldBy === job) ripeWheat += plot.ripeYield;
    });
    if (
        ripeWheat > 0 &&
        planBake(
            BakeFrom.Plots,
            readBakeUnits(held + readGrindFlour(bagWheat + ripeWheat)),
            held,
        )
    )
        return true;
    bakePlan.isGrindCollected = false;
    return false;
}

/** Hazel's pace through her next bake from what she had under way, as
 *  `readNextBake` read it, from her crate: her walks by each station it
 *  uses and back, her hand-overs, her cut of each ripe plot, and the grind
 *  and the bake, each with an order at another station after it, so a
 *  bake after it starts once it is out and none lands sooner than live
 *  play's. */
//  Live play's Hazel takes an order at a plot, the mill or the crate while
//  the mill grinds or the oven bakes, and collects once it is done: at most
//  the wait and one order, the walk to her farthest station and back and
//  an act there.
// ponytail: each wait counts in full beside a whole order, though live
// play's Hazel walks it in the wait, and the claim's other ripe plots
// each take a walk from the mill and back: a bake errs late by up to a
// bake's 30 s. Her round's labour beside the wait would make it exact.
function readBakeRate(land: JobLand, places: FarmPlaces, speed: number) {
    const { from, units, isGrindCollected } = bakePlan;
    const leg = (from: Readonly<Position>, to: Readonly<Position>) =>
        measureFarmWalkSeconds({ speed, from, to });
    const crateLeg = leg(places.oven, places.crate);
    const isGround = from !== BakeFrom.Bag;
    const isGrind = from === BakeFrom.Wheat || from === BakeFrom.Plots;
    //  Live play's Hazel cuts the ripe plot nearest her and takes its
    //  wheat to the mill. Here one plot is walked from the crate to the
    //  mill and each other is a walk from the mill and back, which by the
    //  triangle's sides is no shorter than her way by whichever she picks.
    let leadWalk = leg(places.crate, isGround ? places.mill : places.oven);
    let plotSeconds = 0;
    let widestRoute = 0;
    let ripeWheat = 0;
    //  A short grind she collects first takes her to the mill before her
    //  plots, so each plot is a walk from the mill and back.
    if (from === BakeFrom.Plots)
        land.eachPlot((plot) => {
            if (plot.heldBy !== VillagerJob.Farm || plot.ripeYield <= 0) return;
            const plotLeg = leg(plot.stand, places.mill);
            const plotRound = plotLeg + leg(places.mill, plot.stand);
            const route = leg(places.crate, plot.stand) + plotLeg;
            plotSeconds += plotRound + stoopSeconds;
            ripeWheat += plot.ripeYield;
            //  The widest, so the two backings' plot orders pick one.
            if (!isGrindCollected && route > widestRoute) {
                widestRoute = route;
                leadWalk = route - plotRound;
            }
        });
    //  The order she may take in each wait: the farthest of her stations.
    //  The mill has an order for her in the oven's wait where it holds a
    //  batch of hers the bake leaves there, or stands free with wheat
    //  left in her bag past the bake's to load it; never with the
    //  player's batch in it.
    const millWorkshop = land.readWorkshop(mill.name);
    const isMillBatch =
        millWorkshop?.heldBy === VillagerJob.Farm &&
        (millWorkshop.isWorking || millWorkshop.isReady) &&
        from !== BakeFrom.Mill &&
        !isGrindCollected;
    const wheatLeft =
        land.countBag(VillagerJob.Farm, FarmItem.Wheat) +
        ripeWheat -
        bakePlan.wheat;
    const isMillOrder =
        isMillBatch ||
        (isRunFree(millWorkshop) && wheatLeft >= mill.input.count);
    const ovenStep = readOrderSeconds(land, places, {
        from: places.oven,
        leg,
        isMillOrder,
    });
    const millStep = isGrind
        ? readOrderSeconds(land, places, {
              from: places.mill,
              leg,
              isMillOrder: false,
          })
        : 0;
    const handOvers =
        (from === BakeFrom.Bag ? 3 : from === BakeFrom.Mill ? 4 : 5) +
        (isGrindCollected ? 1 : 0);
    farmRate.labourSeconds =
        leadWalk +
        plotSeconds +
        (isGround ? leg(places.mill, places.oven) : 0) +
        crateLeg +
        handOvers * handOverSeconds +
        (isGrind ? mill.seconds + millStep : 0) +
        bakery.seconds +
        ovenStep;
    farmRate.readySeconds = 0;
    //  Her shift's end lets the act under way finish, as live play's
    //  Hazel's does, and no walk or wait past it: the bake's collection
    //  waits for her next shift.
    farmRate.longestStepSeconds = longestFieldActSeconds;
    farmRate.batchGoods[FarmItem.Bread] = units - readWage(units);
    //  A bake from the flour or wheat in hand works no plot: one that
    //  stood ripe was cut as the batch claimed it.
    farmRate.stationUnits = 0;
    delete farmRate.landings;
    delete farmRate.startsAtSeconds;
    return findProductiveRate(farmRate, farmJobGoods.goods);
}

/** What `readOrderSeconds` takes: where she waits, the walk between two
 *  places, and whether the mill has an order for her in the wait. */
interface OrderOptions {
    from: Readonly<Position>;
    leg: (from: Readonly<Position>, to: Readonly<Position>) => number;
    isMillOrder: boolean;
}

/** The seconds of the longest order Hazel can take from `from` while it
 *  works: the walk to the farthest of her workable plots, the mill where
 *  it has an order for her, the oven and the crate and back, and an act
 *  there. */
function readOrderSeconds(
    land: JobLand,
    places: FarmPlaces,
    { from, leg, isMillOrder }: OrderOptions,
) {
    const round = (to: Readonly<Position>) => leg(from, to) + leg(to, from);
    let farthest = Math.max(
        isMillOrder ? round(places.mill) : 0,
        round(places.oven),
        round(places.crate),
    );
    land.eachPlot((plot) => {
        if (plot.isWild || (plot.isPlanted && plot.heldBy === null)) return;
        farthest = Math.max(farthest, round(plot.stand));
    });
    return farthest + longestFieldActSeconds;
}

/** Seconds her cut of a ripe plot takes her. */
const stoopSeconds = measureFieldAct(FieldAct.Stoop).seconds;

/** The hand's pace through skipped time: her next bake from the goods she
 *  had under way, as `readBakeRate` counts it, and with none, a round from
 *  empty stations. A workshop holding the player's batch stops the job,
 *  which waits on the player by day too. */
function readFarmRate(
    land: JobLand,
    options: RateOptions = { seeded: false },
): JobRate | null {
    bakePlan.from = null;
    const millWorkshop = land.readWorkshop(mill.name);
    const millPlace = millWorkshop?.place;
    const isMillFree = isRunFree(millWorkshop);
    const bakeryWorkshop = land.readWorkshop(bakery.name);
    const bakeryPlace = bakeryWorkshop?.place;
    const cratePlace = land.findCratePlace(VillagerJob.Farm);
    if (!millPlace || !bakeryPlace || !cratePlace) return null;
    if (!isRunFree(bakeryWorkshop)) return null;
    const speed = land.readVillager(VillagerJob.Farm)?.speed ?? 0;
    const places = { mill: millPlace, oven: bakeryPlace, crate: cratePlace };
    if (readNextBake(land)) return readBakeRate(land, places, speed);
    return isMillFree
        ? readRoundRate(land, { ...options, places, speed })
        : null;
}

/** What `readRoundRate` takes: the places her round walks between, her
 *  walking speed, and whether it is seeded. */
interface RoundRateOptions extends RateOptions {
    places: FarmPlaces;
    speed: number;
}

/** Counts into `farmRound` a round of the plots she works on `land`, or
 *  with `seeded` of only those growing as the run began. */
function countFarmRounds(land: JobLand, seeded: boolean) {
    farmRound.sheaves = 0;
    farmRound.labour = 0;
    farmRound.longest = 0;
    farmRound.step = 0;
    farmRound.grownAt = -Infinity;
    farmRoundOptions.seeded = seeded;
    land.eachPlot(countFarmRound);
}

/** The hand's pace through a round from empty stations: a batch is a
 *  round of every plot she works, its wheat ground at the mill a batch at
 *  a time, the flour baked a batch at a time, and the bread stacked, her
 *  wage kept. Her labour is her acts at each plot, workshop and the crate
 *  and her walks between them. The chain's goods wait on each other, so a
 *  batch takes its plots' round, its grinds and its bakes one after
 *  another; it lands first once her labour and that chain are both done,
 *  and comes after as fast as the longer of the two allows. The seeded
 *  round cuts the wheat she had growing as the run began, her labour
 *  starting once the last of it is ripe. */
function readRoundRate(
    land: JobLand,
    { places, speed, seeded }: RoundRateOptions,
): JobRate | null {
    const { mill: millPlace, oven: bakeryPlace, crate: cratePlace } = places;
    farmRoundOptions.speed = speed;
    farmRoundOptions.mill = millPlace;
    farmRoundOptions.isSprinkled = isSprinkled(land.world, FarmMap.Farm);
    countFarmRounds(land, seeded);
    if (seeded && farmRound.grownAt === -Infinity) countFarmRounds(land, false);
    delete farmRate.startsAtSeconds;
    if (farmRound.grownAt > -Infinity)
        farmRate.startsAtSeconds = farmRound.grownAt;
    const grindUnits = Math.floor(farmRound.sheaves / mill.input.count);
    const grinds = Math.ceil(grindUnits / mill.most);
    const { loaves, landings } = countLoaves(grindUnits * mill.output.count);
    const bakes = landings.length;
    const millWalk = { speed, from: millPlace, to: bakeryPlace };
    const crateWalk = { speed, from: bakeryPlace, to: cratePlace };
    const millRound = measureFarmRoundSeconds(millWalk);
    const crateRound = measureFarmRoundSeconds(crateWalk);
    const labour =
        farmRound.labour +
        grinds * (2 * handOverSeconds + millRound) +
        bakes * (3 * handOverSeconds + crateRound);
    const chain =
        farmRound.longest + grinds * mill.seconds + bakes * bakery.seconds;
    farmRate.batchGoods[FarmItem.Bread] = loaves;
    delete farmRate.stationUnits;
    farmRate.landings = landings;
    farmRate.labourSeconds = labour;
    farmRate.readySeconds = chain;
    farmRate.longestStepSeconds = Math.max(
        farmRound.step,
        Math.max(
            measureFarmStepSeconds(millWalk),
            measureFarmStepSeconds(crateWalk),
        ) + handOverSeconds,
    );
    return findProductiveRate(farmRate, farmJobGoods.goods);
}

//  Written in place by each read.
const ovenBatch: UnderWayBatch = {
    place: [0, 0, 0],
    readySeconds: 0,
    labourSeconds: 0,
    longestStepSeconds: 0,
    units: 0,
};

/** Hazel's walk on `land` from the oven at `oven` to her crate at
 *  `crate`. */
const readCrateWalk = (
    land: JobLand,
    oven: Readonly<Position>,
    crate: Readonly<Position>,
): WalkOptions => ({
    speed: land.readVillager(VillagerJob.Farm)?.speed ?? 0,
    from: oven,
    to: crate,
});

/** Her labour from her bake's end to its loaves in the crate along
 *  `crateWalk`: her hand-over at the oven, her trip to the crate and back
 *  and her stacking there. */
const measureCollectionSeconds = (crateWalk: WalkOptions) =>
    3 * handOverSeconds + measureFarmRoundSeconds(crateWalk);

/** Hazel's own batch in the oven, ready or baking, as live play's hand
 *  collects it: the rest of its bake, then her hand-over at the oven, her
 *  trip to the crate and back and her stacking there, its loaves after
 *  her wage. Null with none of hers in it, or with the oven paused, whose
 *  bake the span does not run on. */
function readFarmUnderWay(land: JobLand): UnderWayBatch | null {
    const oven = land.readWorkshop(bakery.name);
    const cratePlace = land.findCratePlace(VillagerJob.Farm);
    if (
        !oven ||
        !cratePlace ||
        oven.isPaused ||
        oven.heldBy !== VillagerJob.Farm ||
        !(oven.isReady || oven.isWorking)
    )
        return null;
    const crateWalk = readCrateWalk(land, oven.place, cratePlace);
    const loaves = oven.units * bakery.output.count;
    ovenBatch.place = oven.place;
    //  The bake left as the span began: a night's run and a walk home's
    //  come after the oven's own timer ran on.
    ovenBatch.readySeconds = oven.wasReady
        ? 0
        : (oven.leftSeconds ??
          Math.max(0, bakery.seconds - (oven.waitedSeconds ?? 0)));
    ovenBatch.labourSeconds = measureCollectionSeconds(crateWalk);
    ovenBatch.longestStepSeconds =
        measureFarmStepSeconds(crateWalk) + handOverSeconds;
    ovenBatch.units = loaves - readWage(loaves);
    return ovenBatch;
}

//  What her claim took, written in place by each claim.
const claimed: Partial<Record<FarmItem, number>> = {};

/** Claims the bake the rate last read as she starts it: the mill's flour
 *  and her ripe plots' wheat into her bag where it comes from them, then
 *  the bake's flour and wheat out of her bag; what it took. A round from
 *  empty stations takes nothing. */
function claimFarmBatch(step: AuthoritativeStep, land: JobLand) {
    const job = VillagerJob.Farm;
    for (const item in claimed) delete claimed[item as FarmItem];
    const { from, flour, wheat, isGrindCollected } = bakePlan;
    bakePlan.from = null;
    bakePlan.isGrindCollected = false;
    if (from === null) return claimed;
    if (from === BakeFrom.Mill || isGrindCollected) {
        const milled =
            (land.readWorkshop(mill.name)?.units ?? 0) * mill.output.count;
        land.emptyWorkshop(step, job, mill.name);
        land.addBagGoods(step, job, { item: FarmItem.Flour, count: milled });
    }
    if (from === BakeFrom.Plots) land.cutRipePlots(step, job);
    if (flour > 0) {
        land.removeBagGoods(step, job, { item: FarmItem.Flour, count: flour });
        claimed[FarmItem.Flour] = flour;
    }
    if (wheat > 0) {
        land.removeBagGoods(step, job, { item: FarmItem.Wheat, count: wheat });
        claimed[FarmItem.Wheat] = wheat;
    }
    return claimed;
}

/** Where her next bake in a run starts, as the rate last read it: her
 *  crate, which its walks count from; or null for a round from empty
 *  stations, which starts at her work with no walk. */
const readFarmStartPlace = (land: JobLand) =>
    bakePlan.from === null ? null : land.findCratePlace(VillagerJob.Farm);

/** Takes Hazel's batch out of the oven as it lands, her wage of it kept,
 *  as her collection at the oven keeps it. */
const takeFarmUnderWay = (step: AuthoritativeStep, land: JobLand) =>
    land.emptyWorkshop(step, VillagerJob.Farm, bakery.name);

/** Leaves her bake in the oven with what it has left, where the run had
 *  put it in by its end: its landing less her collection's labour, as
 *  `readFarmUnderWay` lands a bake from the oven; whether it did. */
function leaveFarmUnderWay(
    step: AuthoritativeStep,
    land: StandingJobLand,
    { claimed, landInSeconds }: LeaveUnderWayOptions,
) {
    const flour =
        (claimed[FarmItem.Flour] ?? 0) +
        ((claimed[FarmItem.Wheat] ?? 0) / mill.input.count) * mill.output.count;
    const units = readBakeUnits(flour);
    const oven = land.readWorkshop(bakery.name)?.place;
    const crate = land.findCratePlace(VillagerJob.Farm);
    if (!oven || !crate) return false;
    const leftSeconds =
        landInSeconds -
        measureCollectionSeconds(readCrateWalk(land, oven, crate));
    if (units < 1 || leftSeconds >= bakery.seconds) return false;
    return land.fillWorkshop(step, VillagerJob.Farm, bakery.name, {
        good: bakery,
        units,
        leftSeconds: Math.max(0, leftSeconds),
    });
}

/** What Hazel's job stacks and carries. */
const farmJobGoods = { goods: [FarmItem.Bread] } as const;

/** Hazel's job on the farm: every wheat plot, the mill and the bakery,
 *  its bread stacked in the crate by the bakery. */
export const farmJob: JobKind = {
    map: FarmMap.Farm,
    goods: farmJobGoods.goods,
    outlet: defineCrateOutlet(VillagerJob.Farm, jobRules.crateLoaves),
    isOpen: isJobOpen,
    hireLine: "Hire to run the farm",
    readMissing: (world) => {
        const missing = [mill, bakery]
            .filter((recipe) => !isWorkshopBuilt(world, recipe.name))
            .map(({ name }) => name);
        return missing.length > 0
            ? `Runs the farm once the ${missing.join(" and the ")} ${missing.length > 1 ? "stand" : "stands"}`
            : null;
    },
    stackLine: "Stacking bread",
    readWork: readFarmWork,
    work: (step, station, hand) =>
        station.has(PlotTrait)
            ? tendPlot(step, station, hand, farmPlotRules)
            : station.has(JobCrateTrait)
              ? workCrate(step, station, hand, {
                    goods: farmJob.goods,
                    room: jobRules.crateLoaves,
                })
              : workWorkshop(step, station, hand),
    readRate: readFarmRate,
    //  Her round's labour counts her trips to the crate, and a bake's
    //  rate has no wait after it.
    isStackedByLabour: true,
    claimBatch: claimFarmBatch,
    readStartPlace: readFarmStartPlace,
    readUnderWay: readFarmUnderWay,
    takeUnderWay: takeFarmUnderWay,
    leaveUnderWay: leaveFarmUnderWay,
    leaveStations: (step, land) => land.clearPlots(step, VillagerJob.Farm),
};

/** Whether `villager` is Hazel, who takes the farm's job. */
export const isFarmHand = (villager: Entity) =>
    villager.get(VillagerJobTrait)?.job === VillagerJob.Farm;

/** Whether Hazel holds the farm's job. */
export const isFarmHandHired = (world: World) =>
    world
        .query(VillagerJobTrait)
        .some((hand) => isFarmHand(hand) && hand.has(JobTrait));
