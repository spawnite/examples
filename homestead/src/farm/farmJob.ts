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
    measureWalkSeconds,
    placePlotStand,
    longestFieldActSeconds,
    readPlotActSeconds,
    readWage,
    VillagerJob,
    VillagerJobTrait,
    workCrate,
    type JobKind,
    type HoldUnderWayOptions,
    type TakeUnderWayOptions,
    type UnderWayTrip,
    type JobLanding,
    type JobRate,
    type LeaveRoundGoodsOptions,
    type LeaveUnderWayOptions,
    type RateOptions,
    type JobWork,
    type StartWalk,
    type PartCollection,
    type PlotJobRules,
    tendPlot,
    type UnderWayBatch,
    type WalkOptions,
} from "./jobs";
import { defineCrateOutlet } from "./crateOutlet";
import {
    readBakeWaitSeconds,
    readNextPutInSeconds,
    type HazelTrips,
} from "./bakeWait";
import type {
    JobLand,
    LandPlot,
    LandWorkshop,
    StandingJobLand,
} from "./jobs/land";
import { FarmMap } from "./maps";
import {
    FlourStage,
    readFlourStage,
    type FlourStageResult,
} from "./returnFlour";
import { isSprinkled } from "./upgrades";
import { playFieldAct, plotColumns, plotRows, PlotTrait } from "./plot";
import { readPlaceKey } from "./villagePatches";
import {
    bakeryPosition,
    cratePosition,
    fieldsPostPosition,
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

/** Whether `workshop` takes a new batch of the hand's now: as
 *  `isRunFree`, with none of hers in it either. */
const isTakingBatch = (workshop: Readonly<LandWorkshop> | null) =>
    isRunFree(workshop) && !workshop?.isWorking && !workshop?.isReady;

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

/** Metres her way from the mill to the oven runs past its charged leg: she
 *  hands over on the mill's west side, and her route leaves round its
 *  east. Measured in live play. */
const millTurnMetres = 2.3;
//  The kit resumes a stroll an order cut short after its shortest pause.
// ponytail: the kit's own number is no export, so this repeats it, and a
// kit that pauses longer needs it raised, or the small bake lands sooner
// than live play's. An export of the kit's would lift it.
/** Seconds she stands after an order with no next one before she sets off
 *  for her post. */
const idlePauseSeconds = 2.5;
/** Seconds a hand-over at a workshop or the crate takes her. */
const handOverSeconds = measureFieldAct(FieldAct.HandOver).seconds;
/** Seconds her cut of a ripe plot takes her. */
const stoopSeconds = measureFieldAct(FieldAct.Stoop).seconds;
/** Seconds her acts at a ripe plot take her in one visit: the cutting, the
 *  tilling, the sowing and a pour. */
const ripeVisitSeconds =
    measureFieldAct(FieldAct.Till).seconds +
    2 * stoopSeconds +
    measureFieldAct(FieldAct.Pour).seconds;

//  Written in place by each read.
const farmRate: JobRate = {
    labourSeconds: 0,
    readySeconds: 0,
    longestStepSeconds: 0,
    batchGoods: {},
};
const farmRound = {
    sheaves: 0,
    /** Seconds from her post to the mill with a plot's wheat, by the plot
     *  that takes longest. */
    lead: 0,
    /** Where that plot's round starts. */
    place: null as Readonly<Position> | null,
    /** Seconds of the order she takes while the mill grinds: the walk to
     *  the plot nearest the mill and back, and her acts there. */
    order: Infinity,
    /** Seconds her order at another of her plots adds to that: an act,
     *  and for a seeded round, whose other plots stand unsown, the walk
     *  between the two. */
    between: 0,
    first: null as Readonly<Position> | null,
    step: 0,
    grownAt: -Infinity,
};
const farmRoundOptions = {
    speed: 0,
    mill: [0, 0, 0] as Readonly<Position>,
    isSprinkled: false,
    seeded: false,
};

/** Whether Hazel works `plot`: cleared, and no crop the player sowed. */
const isWorkable = (plot: Readonly<LandPlot>) =>
    !plot.isWild && (!plot.isPlanted || plot.heldBy !== null);

/** Adds `plot`'s share of a round to the hand's pace, where she works
 *  it: its sheaves, and where it is the round's longest to start from or
 *  the nearest to the mill, her way through it. One plot's wheat fills the
 *  mill, so her first grind waits for one, and she cuts the others in the
 *  waits of the grinds and bakes after it. A seeded round takes only the
 *  wheat of hers growing as the run began, each cut once it ripens, so a
 *  plot standing empty waits for the round after rather than holding it
 *  back. */
// ponytail: the wheat's growth left counts no watering of hers, so the
// cut lands late by up to a watering's share of the stages left: fewer
// loaves than live play, never more. Her pours in the wait would make it
// exact.
function countFarmRound(plot: Readonly<LandPlot>) {
    const { speed, mill, isSprinkled, seeded } = farmRoundOptions;
    if (!isWorkable(plot)) return;
    const there = { speed, from: plot.stand, to: mill };
    farmRound.order = Math.min(
        farmRound.order,
        measureFarmRoundSeconds(there) + readPlotActSeconds(isSprinkled),
    );
    if (farmRound.first)
        farmRound.between = Math.max(
            farmRound.between,
            longestFieldActSeconds +
                (seeded
                    ? measureFarmStepSeconds({
                          speed,
                          from: farmRound.first,
                          to: plot.stand,
                      })
                    : 0),
        );
    farmRound.first ??= [...plot.stand];
    const grownAtSeconds =
        plot.heldBy === VillagerJob.Farm ? plot.grownAtSeconds : null;
    if (seeded && grownAtSeconds === null) return;
    farmRound.step = Math.max(
        farmRound.step,
        measureFarmStepSeconds(there) + longestFieldActSeconds,
    );
    const lead =
        measureFarmWalkSeconds({
            speed,
            from: fieldsPostPosition,
            to: plot.stand,
        }) +
        (seeded
            ? stoopSeconds
            : measurePlotRoundSeconds(FarmCrop.Wheat, isSprinkled)) +
        measureFarmWalkSeconds(there);
    if (lead > farmRound.lead) {
        farmRound.lead = lead;
        farmRound.place = [...plot.stand];
    }
    if (seeded) {
        // ponytail: the last crop to grow holds back the rest, so a lot of
        // staggered ages lands its first round late by the spread: fewer goods
        // than live play, never more. A landing per station would lift it.
        farmRound.sheaves += plot.planted;
        farmRound.grownAt = Math.max(farmRound.grownAt, grownAtSeconds ?? 0);
        return;
    }
    farmRound.sheaves += plot.columns * plot.rows;
}

/** The seconds from a bake's landing to the next one's put-in in a round
 *  of Hazel's: `fetchSeconds`, her walk for the mill's flour and to the
 *  oven with it, and `inBagSeconds`, for flour already in her bag, which is below 0, since
 *  she puts that in as she takes the bake before it out. */
interface BakeGaps {
    fetchSeconds: number;
    inBagSeconds: number;
}

/** The loaves a round's `flour` gives after her wage, and each bake of
 *  them, a full batch at a time. A bake goes into the one oven once the one
 *  before it has landed and its own flour is there: the mill's, a grind at
 *  a time, or what the grinds before it left in her bag. */
function countLoaves(flour: number, { fetchSeconds, inBagSeconds }: BakeGaps) {
    const landings: JobLanding[] = [];
    const grindFlour = mill.most * mill.output.count;
    let units = Math.floor(flour / bakery.input.count);
    let unground = flour;
    let held = 0;
    let loaves = 0;
    while (units > 0) {
        const batch = Math.min(units, bakery.most);
        const needed = batch * bakery.input.count;
        let gapSeconds = inBagSeconds;
        if (held < needed) {
            //  One grind's flour makes a whole bake.
            const ground = Math.min(unground, grindFlour);
            unground -= ground;
            held += ground;
            gapSeconds = fetchSeconds;
        }
        held -= needed;
        for (const landing of landings)
            landing.earlierSeconds += gapSeconds + bakery.seconds;
        const baked = batch - readWage(batch);
        landings.push({ units: baked, earlierSeconds: 0 });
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
    /** Her batch of flour at the mill, once it is ground. */
    Mill = "mill",
    /** The wheat in her bag, ground at the mill. */
    Wheat = "wheat",
    /** Her ripe plots, cut and ground at the mill. */
    Plots = "plots",
}

/** The bake a rate last read, which the claim of its batch takes: where it
 *  comes from, the first place she walks to for it, whether it collects
 *  her ready grind first, the second on the land's clock that grind is
 *  done where the span ran it, its loaves before her wage, and the flour
 *  and the wheat it takes from her bag once the mill's flour and her
 *  plots' wheat are in it. Written in place by each read. */
const bakePlan = {
    from: null as BakeFrom | null,
    firstPlace: null as Readonly<Position> | null,
    isGrindCollected: false,
    groundAtSeconds: -Infinity,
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
 *  grind counts from the second it is done
 *  on the run's clock, and one with a loaf in it is waited for, as live
 *  play's Hazel does with the mill full. A crop counts only where it stood
 *  ready as the run began, since a night and a walk home run the land's
 *  timers first: one ripe since came ripe while she worked. Her wheat
 *  growing as the span began is the seeded round's, cut as it ripens. */
function readNextBake(land: JobLand) {
    const job = VillagerJob.Farm;
    bakePlan.from = null;
    bakePlan.isGrindCollected = false;
    bakePlan.groundAtSeconds = -Infinity;
    const bagFlour = land.countBag(job, FarmItem.Flour);
    const bagWheat = land.countBag(job, FarmItem.Wheat);
    const millWorkshop = land.readWorkshop(mill.name);
    const groundAtSeconds = readGroundAtSeconds(land, millWorkshop);
    const isGrindReady = groundAtSeconds <= land.readNowSeconds();
    const grindFlour =
        groundAtSeconds < Infinity
            ? (millWorkshop?.units ?? 0) * mill.output.count
            : 0;
    if (bagFlour >= bakery.input.count)
        return planBake(BakeFrom.Bag, readBakeUnits(bagFlour), bagFlour);
    //  Her grind, collected, bakes where it makes a loaf; short of one, a
    //  grind of her wheat makes up the rest.
    const held = bagFlour + grindFlour;
    bakePlan.groundAtSeconds = groundAtSeconds;
    if (grindFlour > 0 && readBakeUnits(held) > 0)
        return planBake(BakeFrom.Mill, readBakeUnits(held), held);
    const isMillIdle = isGrindReady || isTakingBatch(millWorkshop);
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

/** The second on `land`'s clock her batch in `millWorkshop` is ground:
 *  -Infinity for one that stood ready as the run began, and Infinity for
 *  none of hers or a paused one. */
function readGroundAtSeconds(
    land: JobLand,
    millWorkshop: Readonly<LandWorkshop> | null,
) {
    if (millWorkshop?.heldBy !== VillagerJob.Farm) return Infinity;
    if (millWorkshop.wasReady) return -Infinity;
    return millWorkshop.isPaused || millWorkshop.leftSeconds === null
        ? Infinity
        : land.readStartSeconds() + millWorkshop.leftSeconds;
}

/** Hazel's pace through her next bake from what she had under way, as
 *  `readNextBake` read it, from her crate: her labour ends as the bake goes
 *  into the oven, and its wait is the bake and her way back to it, as
 *  `readBakeWaitSeconds` counts it, so the work after it runs beside the
 *  wait as live play's does. */
// ponytail: only wheat in her bag is ground beside the bake before it.
// Flour at the mill and ripe plots are taken once that bake has landed,
// since a return in its wait hands them to her bag, a walk nearer the oven
// than live play has them: such a bake lands late by up to a grind. A
// claim that goes back where it stood would lift it.
function readBakeRate(
    land: JobLand,
    places: FarmPlaces,
    { speed, landsInSeconds, isInParts = true }: BakeRateOptions,
) {
    const { from, units, isGrindCollected, groundAtSeconds } = bakePlan;
    const leg = (from: Readonly<Position>, to: Readonly<Position>) =>
        measureFarmWalkSeconds({ speed, from, to });
    const trips = measureTrips(land, places, speed);
    const isGrind = from === BakeFrom.Wheat || from === BakeFrom.Plots;
    //  Live play's Hazel cuts the ripe plot nearest her and takes its
    //  wheat to the mill. Here one plot is walked from the crate to the
    //  mill and each other is a walk from the mill and back, which by the
    //  triangle's sides is no shorter than her way by whichever she picks.
    let leadWalk = leg(
        places.crate,
        from === BakeFrom.Bag ? places.oven : places.mill,
    );
    bakePlan.firstPlace = from === BakeFrom.Bag ? places.oven : places.mill;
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
            plotSeconds +=
                plotRound + (isInParts ? ripeVisitSeconds : stoopSeconds);
            ripeWheat += plot.ripeYield;
            //  The widest, so the two backings' plot orders pick one.
            if (!isGrindCollected && route > widestRoute) {
                widestRoute = route;
                leadWalk = route - plotRound;
                bakePlan.firstPlace = [...plot.stand];
            }
        });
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
    const isMillFree = isRunFree(millWorkshop);
    const isBesideBake =
        landsInSeconds !== undefined &&
        from === BakeFrom.Wheat &&
        !isGrindCollected;
    const isMillLoad = isMillFree && wheatLeft >= mill.input.count;
    const orderSeconds = readOrderSeconds(land, places, {
        from: places.oven,
        leg,
        isMillOrder: isMillBatch || isMillLoad,
    });
    //  Her way to the mill with a grind loaded in it, or to the station
    //  her goods are at.
    const loadSeconds =
        leadWalk +
        plotSeconds +
        (isGrindCollected ? handOverSeconds : 0) +
        (isGrind ? handOverSeconds : 0);
    if (isInParts) {
        farmRate.labourSeconds = isBesideBake
            ? readNextPutInSeconds(landsInSeconds, trips)
            : loadSeconds +
              (from === BakeFrom.Bag
                  ? handOverSeconds
                  : measureToOvenSeconds(places, speed)) +
              (isGrind ? readGrindSeconds(land, places, speed) : 0);
        const waitSeconds = readBakeWaitSeconds({
            trips,
            //  She cut her plots again in the grind's wait.
            isWheatInHand: from === BakeFrom.Plots || isMillLoad,
            isSown: isGrind,
            lateOrderSeconds: isMillBatch ? orderSeconds : 0,
        });
        //  The run walks her back from her post after a wait.
        farmRate.readySeconds =
            waitSeconds -
            measureWalkSeconds({
                speed,
                from: fieldsPostPosition,
                to: places.crate,
            });
    } else {
        // ponytail: a night counts the grind, the bake and a whole order
        // after each as her labour, so her shift's end stops it and nothing
        // runs beside it: fewer loaves than live play, never more. Leaving
        // a night's bake in the oven ready would lift it.
        farmRate.labourSeconds =
            loadSeconds +
            (isGrind
                ? mill.seconds +
                  readOrderSeconds(land, places, {
                      from: places.mill,
                      leg,
                      isMillOrder: false,
                  })
                : 0) +
            (from === BakeFrom.Bag
                ? handOverSeconds
                : leg(places.mill, places.oven) + 2 * handOverSeconds) +
            bakery.seconds +
            orderSeconds +
            handOverSeconds +
            trips.landingSeconds;
        farmRate.readySeconds = 0;
    }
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
    const startsAtSeconds = Math.max(
        from === BakeFrom.Mill || isGrindCollected
            ? groundAtSeconds
            : -Infinity,
        landsInSeconds !== undefined && !isBesideBake
            ? land.readNowSeconds() + landsInSeconds
            : -Infinity,
    );
    if (startsAtSeconds > -Infinity) farmRate.startsAtSeconds = startsAtSeconds;
    return findProductiveRate(farmRate, farmJobGoods.goods);
}

/** What `readBakeRate` takes: her walking speed, the seconds until the bake
 *  before it lands, for one read as that bake goes in, and whether the run
 *  lands in parts. */
interface BakeRateOptions extends Pick<
    RateOptions,
    "landsInSeconds" | "isInParts"
> {
    speed: number;
}

//  Written in place by each read.
const farmTrips: HazelTrips = {
    loadedSeconds: 0,
    cutSeconds: 0,
    growSeconds: 0,
    fromMillSeconds: 0,
    landingSeconds: 0,
    fetchSeconds: 0,
    cutFirstSeconds: 0,
    fromPostSeconds: 0,
    detourSeconds: 0,
};

/** Hazel's trips round her stations on `land`, as `HazelTrips` names
 *  them: each by the plot of hers that takes longest, but the loaded one,
 *  which goes by the plot nearest the mill. */
function measureTrips(
    land: JobLand,
    places: FarmPlaces,
    speed: number,
): Readonly<HazelTrips> {
    const { mill: millPlace, oven, crate } = places;
    const leg = (from: Readonly<Position>, to: Readonly<Position>) =>
        measureFarmWalkSeconds({ speed, from, to });
    const toMill = leg(oven, millPlace);
    const fromMill = leg(millPlace, oven) + millTurnMetres / speed;
    const growthRound = measurePlotRoundSeconds(
        FarmCrop.Wheat,
        isSprinkled(land.world, FarmMap.Farm),
    );
    const stackSeconds = 2 * handOverSeconds + leg(oven, crate);
    let nearest = Infinity;
    //  With no plot to work she sets off for her post once the mill is
    //  loaded, and turns back at most from there.
    let loadedSeconds =
        toMill +
        leg(millPlace, fieldsPostPosition) +
        leg(fieldsPostPosition, oven) +
        millTurnMetres / speed +
        longestFieldActSeconds;
    let plotWalk = 0;
    let detourSeconds = 0;
    land.eachPlot((plot) => {
        if (!isWorkable(plot)) return;
        const there = leg(millPlace, plot.stand);
        const back = leg(plot.stand, millPlace);
        if (there < nearest) {
            nearest = there;
            loadedSeconds =
                toMill + there + longestFieldActSeconds + leg(plot.stand, oven);
        }
        plotWalk = Math.max(plotWalk, leg(oven, plot.stand) + back);
        //  A bake comes ready on her way between a plot and the mill, or
        //  as a plot grows, which her way by the crate runs beside.
        detourSeconds = Math.max(
            detourSeconds,
            fromMill + stackSeconds + leg(crate, plot.stand) - there,
            leg(plot.stand, oven) + stackSeconds + leg(crate, millPlace) - back,
        );
    });
    farmTrips.loadedSeconds = loadedSeconds + 2 * handOverSeconds;
    farmTrips.cutSeconds = plotWalk + ripeVisitSeconds;
    farmTrips.growSeconds = plotWalk + growthRound;
    farmTrips.fromMillSeconds = 2 * handOverSeconds + fromMill;
    farmTrips.landingSeconds = leg(oven, crate) + handOverSeconds;
    farmTrips.fetchSeconds =
        leg(crate, millPlace) + measureToOvenSeconds(places, speed);
    farmTrips.cutFirstSeconds = Math.max(0, farmTrips.cutSeconds - toMill);
    farmTrips.fromPostSeconds = leg(fieldsPostPosition, oven);
    farmTrips.detourSeconds = detourSeconds;
    return farmTrips;
}

/** Seconds from her order at the mill for its flour to that flour in the
 *  oven. */
const measureToOvenSeconds = (
    { mill, oven }: Pick<FarmPlaces, "mill" | "oven">,
    speed: number,
) =>
    2 * longestFieldActSeconds +
    measureFarmWalkSeconds({ speed, from: mill, to: oven }) +
    millTurnMetres / speed +
    handOverSeconds;

/** Seconds from her wheat in the mill until she stands there for its flour:
 *  the grind and her walk back from her post, or the order she takes in it,
 *  as a round counts it. */
function readGrindSeconds(land: JobLand, places: FarmPlaces, speed: number) {
    farmRoundOptions.speed = speed;
    farmRoundOptions.mill = places.mill;
    farmRoundOptions.isSprinkled = isSprinkled(land.world, FarmMap.Farm);
    countFarmRounds(land, true);
    const { order, between } = farmRound;
    return Math.max(
        mill.seconds +
            measureFarmWalkSeconds({
                speed,
                from: fieldsPostPosition,
                to: places.mill,
            }),
        order < Infinity ? order + between : 0,
    );
}

/** What `readOrderSeconds` takes: where she waits, the walk between two
 *  places, and whether the mill has an order for her in the wait. */
interface OrderOptions {
    from: Readonly<Position>;
    leg: (from: Readonly<Position>, to: Readonly<Position>) => number;
    isMillOrder: boolean;
}

/** The seconds of the longest order Hazel can take from `from` while it
 *  works: her walk to the farthest of her workable plots, the oven, the
 *  crate and the mill where it has an order for her and back, and an act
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

/** The hand's pace through skipped time: her next bake from the goods she
 *  had under way, as `readBakeRate` counts it, and with none, a round from
 *  empty stations. While a batch of hers holds the oven no bake of goods
 *  starts, so beside it there is a round's pace or none. A workshop holding
 *  the player's batch stops the job, which waits on the player by day
 *  too. */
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
    const isOvenHeld = bakeryWorkshop.isWorking || bakeryWorkshop.isReady;
    const { landsInSeconds, isInParts } = options;
    if (!isOvenHeld && readNextBake(land))
        return readBakeRate(land, places, {
            speed,
            landsInSeconds,
            isInParts,
        });
    if (isOvenHeld && landsInSeconds !== undefined && readNextBake(land)) {
        bakePlan.from = null;
        return null;
    }
    return isMillFree
        ? readRoundRate(land, { ...options, places, speed, isOvenHeld })
        : null;
}

/** What `readRoundRate` takes: the places her round walks between, her
 *  walking speed, whether it is seeded, and whether the bake before it is
 *  one the oven held as the run began. */
interface RoundRateOptions extends RateOptions {
    places: FarmPlaces;
    speed: number;
    isOvenHeld: boolean;
}

/** Counts into `farmRound` a round of the plots she works on `land`, or
 *  with `seeded` of only those growing as the run began. */
function countFarmRounds(land: JobLand, seeded: boolean) {
    farmRound.sheaves = 0;
    farmRound.lead = 0;
    farmRound.place = null;
    farmRound.order = Infinity;
    farmRound.between = 0;
    farmRound.first = null;
    farmRound.step = 0;
    farmRound.grownAt = -Infinity;
    farmRoundOptions.seeded = seeded;
    land.eachPlot(countFarmRound);
}

//  Live play's Hazel walks one circuit while the oven bakes: to the mill
//  with her wheat, to the plot nearest it, back to the oven, the crate, the
//  mill for its flour and the oven again. So the grinds and the plots' work
//  run inside her bakes' waits, and only the first bake waits for its
//  wheat, its grind and an order she takes during it.
/** The hand's pace through a round from empty stations: a batch is a
 *  round of every plot she works, its wheat ground at the mill a batch at
 *  a time, the flour baked a batch at a time, and the bread stacked, her
 *  wage kept. Her labour is her way from her post to the first bake's
 *  put-in: a plot's round, its wheat to the mill, the grind with the order
 *  she takes in it, and the flour to the oven. The bakes follow, each in
 *  once the one before has landed and its own flour is at the oven, as
 *  `countLoaves` places them and `readFarmCollection` collects them. The
 *  next round's labour starts at the first put-in, so a run bakes as fast
 *  as the longer of that labour and the bakes allows. The seeded round
 *  cuts the wheat she had growing as the run began, her labour starting
 *  once the last of it is ripe. */
//  Measured against live play from 8:00, 11:00 and 13:30, with the meadow
//  open or not, from empty soil, grown wheat, a bake under way and her
//  flour or wheat in hand: no bake lands sooner than live play's. From
//  empty soil at 13:30 the first round's full bakes land 1 to 5 s after it.
//  A noon break inside the round makes them later.
function readRoundRate(
    land: JobLand,
    { places, speed, seeded, landsInSeconds, isOvenHeld }: RoundRateOptions,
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
    const ovenWalk = { speed, from: millPlace, to: bakeryPlace };
    const crateWalk = { speed, from: bakeryPlace, to: cratePlace };
    const toOvenSeconds = measureToOvenSeconds(places, speed);
    const inBagSeconds = -(measureFarmWalkSeconds(crateWalk) + handOverSeconds);
    const fetchSeconds =
        measureFarmWalkSeconds({ speed, from: cratePlace, to: millPlace }) +
        toOvenSeconds;
    const { loaves, landings } = countLoaves(grindUnits * mill.output.count, {
        fetchSeconds,
        inBagSeconds,
    });
    farmRate.batchGoods[FarmItem.Bread] = loaves;
    delete farmRate.stationUnits;
    farmRate.landings = landings;
    farmRate.labourSeconds =
        farmRound.lead +
        Math.max(mill.seconds, farmRound.order + farmRound.between) +
        toOvenSeconds;
    //  A later round's wheat is cut and ground in the round before's bakes,
    //  so its first bake waits for that round's first to land, then for its
    //  flour's fetch, or for the small bake that the flour left over from the
    //  rounds makes, whichever is longer. A round begun from empty stations
    //  as that bake goes in is slower than live play's too, so the shorter of
    //  the two counts.
    // ponytail: one round in two at the home plot leaves enough over for that
    // bake, and each is charged it, so such a round lands late by up to the
    // difference. The flour left over from the rounds before would lift it.
    if (!seeded)
        farmRate.labourSeconds = Math.min(
            farmRate.labourSeconds,
            bakery.seconds +
                readCollectSeconds(land, Infinity) +
                Math.max(
                    fetchSeconds,
                    inBagSeconds +
                        bakery.seconds +
                        readCollectSeconds(land, inBagSeconds + bakery.seconds),
                ),
        );
    //  Beside a bake she put in from goods in hand, she has worked her
    //  plots and the mill in its wait, so her round waits only for that
    //  bake's landing and her wheat. One the oven held as the run began
    //  finds her anywhere in that round, which its collection holds up.
    if (landsInSeconds !== undefined) {
        const trips = measureTrips(land, places, speed);
        const growingSeconds = Math.max(
            0,
            farmRound.grownAt - land.readNowSeconds(),
        );
        let roundSeconds = 0;
        if (isOvenHeld)
            roundSeconds = farmRate.labourSeconds + trips.detourSeconds;
        else if (growingSeconds > 0) roundSeconds = farmRate.labourSeconds;
        farmRate.labourSeconds = Math.max(
            roundSeconds,
            readNextPutInSeconds(landsInSeconds, trips) - growingSeconds,
        );
    }
    farmRate.readySeconds = bakery.seconds + (landings[0]?.earlierSeconds ?? 0);
    farmRate.longestStepSeconds = Math.max(
        farmRound.step,
        Math.max(
            measureFarmStepSeconds(ovenWalk),
            measureFarmStepSeconds(crateWalk),
        ) + handOverSeconds,
    );
    return findProductiveRate(farmRate, farmJobGoods.goods);
}

//  Written in place by each read.
const ovenCollection: PartCollection = { orderSeconds: 0, landingSeconds: 0 };

/** How Hazel collects a bake of a round on `land`, then walks it to the
 *  crate. While one of the mill's flour bakes, she takes her wheat to the
 *  mill and works the plot nearest it, so she is back once that way ends.
 *  One of the flour left in her bag goes in before she stacks the bake
 *  before it, so she goes by the crate to the mill, for its flour. She has
 *  no wheat to load there then, so she works the plot nearest it, or
 *  strolls home until the bake is ready and turns back from there,
 *  whichever is longer. Null where a place she walks to is missing. */
// ponytail: whether a plot has work for her then needs her plots' states
// through the round, so the small bake lands late by up to the difference.
function readFarmCollection(
    land: JobLand,
    chainSeconds: number,
): Readonly<PartCollection> | null {
    const millPlace = land.readWorkshop(mill.name)?.place;
    const ovenPlace = land.readWorkshop(bakery.name)?.place;
    const cratePlace = land.findCratePlace(VillagerJob.Farm);
    if (!millPlace || !ovenPlace || !cratePlace) return null;
    const speed = land.readVillager(VillagerJob.Farm)?.speed ?? 0;
    const leg = (from: Readonly<Position>, to: Readonly<Position>) =>
        measureFarmWalkSeconds({ speed, from, to });
    const landingSeconds = leg(ovenPlace, cratePlace) + handOverSeconds;
    ovenCollection.landingSeconds = landingSeconds;
    let nearest = Infinity;
    let plotSeconds = 0;
    land.eachPlot((plot) => {
        if (!isWorkable(plot)) return;
        const there = leg(millPlace, plot.stand);
        if (there >= nearest) return;
        nearest = there;
        plotSeconds =
            there + longestFieldActSeconds + leg(plot.stand, ovenPlace);
    });
    const isInBag = chainSeconds < bakery.seconds;
    //  Until she has handed over at the mill, from the bake's put-in.
    const atMillSeconds =
        2 * handOverSeconds +
        (isInBag
            ? landingSeconds + leg(cratePlace, millPlace)
            : leg(ovenPlace, millPlace));
    const leftSeconds = bakery.seconds - atMillSeconds;
    let orderSeconds = Math.max(0, plotSeconds - leftSeconds);
    if (isInBag) {
        //  Her way home is her way to the oven until she nears her post, so
        //  each second of it is one less of the walk back.
        const strolledSeconds = Math.max(0, leftSeconds - idlePauseSeconds);
        orderSeconds = Math.max(
            orderSeconds,
            leg(fieldsPostPosition, ovenPlace),
            leg(millPlace, ovenPlace) +
                millTurnMetres / speed +
                handOverSeconds -
                strolledSeconds,
        );
    }
    ovenCollection.orderSeconds = orderSeconds;
    return ovenCollection;
}

/** Seconds from a round's bake ready on `land` to its loaves in the crate,
 *  as `readFarmCollection` collects it. */
function readCollectSeconds(land: JobLand, chainSeconds: number) {
    const collection = readFarmCollection(land, chainSeconds);
    return collection ? collection.orderSeconds + collection.landingSeconds : 0;
}

//  Written in place by each read.
const ovenBatch: UnderWayBatch = {
    place: [0, 0, 0],
    readySeconds: 0,
    labourSeconds: 0,
    longestStepSeconds: 0,
    units: 0,
    nextFromSeconds: 0,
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

//  Written in place by each read.
const millTrip: UnderWayTrip = { fromSeconds: 0, seconds: 0 };

/** Reads into `millTrip` Hazel's trip from her post for the mill's flour
 *  while her bake is in the oven: she sets off once the grind is ready, and
 *  collects the bake once she is back. Null where no grind of hers comes
 *  ready before the bake, or where a plot stands open to her. */
// ponytail: two cases have no trip here, so their bake lands as soon as it
// is ready, sooner than live play's. A plot open to her takes her first at
// a return, which would hold the bake too long. A grind that stood ready as
// the player left may be the order she held, which the cursor counts and
// does not name. That order, kept in the cursor, would lift both.
function readMillTrip(
    land: JobLand,
    places: Pick<FarmPlaces, "mill" | "oven">,
    speed: number,
) {
    const fromSeconds =
        readGroundAtSeconds(land, land.readWorkshop(mill.name)) -
        land.readStartSeconds();
    //  A workshop's read writes one record in place.
    const oven = land.readWorkshop(bakery.name);
    const ovenLeftSeconds = oven?.wasReady ? 0 : (oven?.leftSeconds ?? 0);
    if (speed <= 0 || fromSeconds <= 0 || fromSeconds >= ovenLeftSeconds)
        return null;
    let isPlotOpen = false;
    land.eachPlot((plot) => {
        isPlotOpen ||= isWorkable(plot);
    });
    if (isPlotOpen) return null;
    const walks = measurePostWalks(speed, places);
    millTrip.fromSeconds = fromSeconds;
    millTrip.seconds = walks.toMillSeconds + walks.fromMillSeconds;
    return millTrip;
}

/** Hazel's own batch in the oven, ready or baking, as live play's hand
 *  collects it: the rest of its bake, then her hand-over at the oven, her
 *  trip to the crate and back and her stacking there, its loaves after
 *  her wage. Null with none of hers in it, or with the oven paused, whose
 *  bake the span does not run on. */
function readFarmUnderWay(land: JobLand): UnderWayBatch | null {
    //  A workshop's read writes one record in place, so the oven's is last.
    const millPlace = land.readWorkshop(mill.name)?.place;
    const oven = land.readWorkshop(bakery.name);
    const cratePlace = land.findCratePlace(VillagerJob.Farm);
    if (
        !oven ||
        !millPlace ||
        !cratePlace ||
        oven.isPaused ||
        oven.heldBy !== VillagerJob.Farm ||
        !(oven.isReady || oven.isWorking)
    )
        return null;
    const places = { mill: millPlace, oven: oven.place, crate: cratePlace };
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
    ovenBatch.trip = readMillTrip(land, places, crateWalk.speed);
    //  She may have put it in with no wheat in hand, whose wait outlasts
    //  the bake, so a bake of goods after it starts no sooner than that.
    ovenBatch.nextFromSeconds =
        ovenBatch.readySeconds -
        bakery.seconds +
        readBakeWaitSeconds({
            trips: measureTrips(land, places, crateWalk.speed),
            isWheatInHand: false,
            isSown: true,
            lateOrderSeconds: 0,
        });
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

/** Her walk to the first place of her next bake in a run, as the rate last
 *  read it, from her crate, which the rate's labour counts; or null for a
 *  round from empty stations, which starts at her work with no walk. */
function readFarmStartWalk(land: JobLand): StartWalk | null {
    const crate = land.findCratePlace(VillagerJob.Farm);
    const { from, firstPlace } = bakePlan;
    if (from === null || !firstPlace || !crate) return null;
    return { from: crate, to: firstPlace };
}

/** Takes Hazel's batch out of the oven as it lands, her wage of it kept,
 *  as her collection at the oven keeps it. */
function takeFarmUnderWay(
    step: AuthoritativeStep,
    land: JobLand,
    { isTripTaken }: TakeUnderWayOptions,
) {
    if (isTripTaken) bagMillFlour(step, land);
    land.emptyWorkshop(step, VillagerJob.Farm, bakery.name);
}

/** Puts the mill's flour in Hazel's bag, as her trip for it does, or the
 *  run would send her for it again in the next bake. */
function bagMillFlour(step: AuthoritativeStep, land: JobLand) {
    const units = land.readWorkshop(mill.name)?.units ?? 0;
    land.emptyWorkshop(step, VillagerJob.Farm, mill.name);
    land.addBagGoods(step, VillagerJob.Farm, {
        item: FarmItem.Flour,
        count: units * mill.output.count,
    });
}

/** Leaves Hazel's bake in the oven at a return before the run lands it, as
 *  a grind of hers was due first; whether it did. Both batches stay as they
 *  are where her hours give her no trip before the bake, or she has not set
 *  off, or a whole bake is too short to wait for her. Otherwise the flour
 *  is in her bag. In her hours the bake is then ready as her way from her
 *  post by the oven brings it to the crate when the run would. With no trip
 *  and too little time left for that way, the bake lands at the return. */
function holdFarmUnderWay(
    step: AuthoritativeStep,
    land: StandingJobLand,
    {
        endSeconds,
        landSeconds,
        tripFromSeconds,
        isOffHours,
    }: HoldUnderWayOptions,
) {
    const job = VillagerJob.Farm;
    //  A workshop's read writes one record in place, so the oven's is last.
    const millPlace = land.readWorkshop(mill.name)?.place;
    const cratePlace = land.findCratePlace(job);
    const oven = land.readWorkshop(bakery.name);
    if (!millPlace || !oven || !cratePlace) return false;
    const { units, place, isReady } = oven;
    const speed = land.readVillager(job)?.speed ?? 0;
    const walks = measurePostWalks(speed, { mill: millPlace, oven: place });
    const leftSeconds =
        landSeconds -
        endSeconds -
        walks.toOvenSeconds -
        2 * handOverSeconds -
        measureFarmWalkSeconds({ speed, from: place, to: cratePlace });
    if (tripFromSeconds === null) return isOffHours || leftSeconds > 0;
    if (tripFromSeconds > endSeconds) return true;
    if (!isOffHours && !isReady && leftSeconds > bakery.seconds) return true;
    bagMillFlour(step, land);
    if (isOffHours || (isReady && leftSeconds <= 0)) return true;
    land.emptyWorkshop(step, job, bakery.name);
    return land.fillWorkshop(step, job, bakery.name, {
        good: bakery,
        units,
        leftSeconds: Math.min(bakery.seconds, Math.max(0, leftSeconds)),
    });
}

/** The oven units of a bake whose loaves less her wage are `loaves`: the
 *  fullest such batch, where two give the same. */
function readBakeUnitsOf(loaves: number) {
    for (let units = bakery.most; units >= loaves; units--)
        if (units - readWage(units) === loaves) return units;
    return 0;
}

/** Hazel's walks with a bake's flour once a return stands her at her post,
 *  as `readFlourStage` takes them. */
function measurePostWalks(
    speed: number,
    { mill, oven }: Pick<FarmPlaces, "mill" | "oven">,
) {
    const leg = (from: Readonly<Position>, to: Readonly<Position>) =>
        measureFarmWalkSeconds({ speed, from, to });
    return {
        toOvenSeconds: leg(fieldsPostPosition, oven),
        toMillSeconds: leg(fieldsPostPosition, mill),
        fromMillSeconds:
            handOverSeconds + leg(mill, oven) + millTurnMetres / speed,
    };
}

/** Leaves `flour` at the stage a return's `placed` names: ground flour in
 *  her bag, a batch at the mill, or wheat in her bag, as it is too where
 *  the mill takes no batch. */
function leaveFlour(
    step: AuthoritativeStep,
    land: StandingJobLand,
    { flour, placed }: LeaveFlourOptions,
) {
    const job = VillagerJob.Farm;
    if (flour <= 0) return;
    const grinds = flour / mill.output.count;
    if (placed.stage === FlourStage.Bag)
        land.addBagGoods(step, job, { item: FarmItem.Flour, count: flour });
    else if (
        placed.stage === FlourStage.Wheat ||
        !land.fillWorkshop(step, job, mill.name, {
            good: mill,
            units: grinds,
            leftSeconds: placed.leftSeconds,
        })
    )
        land.addBagGoods(step, job, {
            item: FarmItem.Wheat,
            count: grinds * mill.input.count,
        });
}

/** What `leaveFlour` takes: the flour, at the mill up to a grind, and where
 *  it goes. */
interface LeaveFlourOptions {
    flour: number;
    placed: Readonly<FlourStageResult>;
}

/** Leaves the flour of a bake she claimed back along her chain, where her
 *  walk with it from her post would put it in the oven sooner than the run
 *  would and the mill takes it; whether it did. The flour left in her bag
 *  goes with it, up to a grind, so she bakes no small batch of that
 *  first. */
function leaveClaimedFlour(
    step: AuthoritativeStep,
    land: StandingJobLand,
    { flour, putInSeconds, places }: ClaimedFlourOptions,
) {
    const job = VillagerJob.Farm;
    const speed = land.readVillager(job)?.speed ?? 0;
    if (speed <= 0) return false;
    const placed = readFlourStage({
        ...measurePostWalks(speed, places),
        putInSeconds,
        ovenLeftSeconds: null,
        isMillTaken: !isTakingBatch(land.readWorkshop(mill.name)),
    });
    if (placed.stage === FlourStage.Bag) return false;
    const grind = Math.min(
        mill.most * mill.output.count,
        flour + land.countBag(job, FarmItem.Flour),
    );
    if (grind > flour)
        land.removeBagGoods(step, job, {
            item: FarmItem.Flour,
            count: grind - flour,
        });
    leaveFlour(step, land, { flour: grind, placed });
    return true;
}

/** What `leaveClaimedFlour` takes: the flour claimed, the seconds from the
 *  span's end to its bake's put-in, and the places she walks between. */
interface ClaimedFlourOptions {
    flour: number;
    putInSeconds: number;
    places: FarmPlaces;
}

/** Leaves her bake in the oven with what it has left, where the run had put
 *  it in by its end, or at a return its flour at the mill where she had yet
 *  to carry it to the oven; whether it left either. A bake is in once it is
 *  ready in less than a bake. It has that long left, or where her order in
 *  its wait lands it later than her walk from her post and her collection,
 *  where a return stands her, its landing less those, so live play lands it
 *  no sooner than the run would. */
function leaveFarmUnderWay(
    step: AuthoritativeStep,
    land: StandingJobLand,
    {
        claimed,
        units: loaves,
        readyInSeconds,
        landInSeconds,
        putInSeconds,
        isInParts,
    }: LeaveUnderWayOptions,
) {
    const flour =
        (claimed[FarmItem.Flour] ?? 0) +
        ((claimed[FarmItem.Wheat] ?? 0) / mill.input.count) * mill.output.count;
    const isRound = flour <= 0;
    const units = isRound ? readBakeUnitsOf(loaves) : readBakeUnits(flour);
    const oven = land.readWorkshop(bakery.name)?.place;
    const millPlace = land.readWorkshop(mill.name)?.place;
    const crate = land.findCratePlace(VillagerJob.Farm);
    if (!oven || !millPlace || !crate) return false;
    const crateWalk = readCrateWalk(land, oven, crate);
    const collectSeconds = measureCollectionSeconds(crateWalk);
    if (units < 1) return false;
    //  A round's chain runs its bakes on their own clock, and a bake of
    //  goods in hand has her way back to it in its wait. A night counts that
    //  wait as her labour, so only its landing says when it went in.
    let bakeLeftSeconds = readyInSeconds;
    if (!isRound)
        bakeLeftSeconds = isInParts
            ? putInSeconds + bakery.seconds
            : landInSeconds - collectSeconds;
    if (bakeLeftSeconds >= bakery.seconds)
        return (
            !isRound &&
            //  A night's goes back to her bag, for the morning.
            isInParts &&
            !claimed[FarmItem.Wheat] &&
            leaveClaimedFlour(step, land, {
                flour,
                putInSeconds,
                places: { mill: millPlace, oven, crate },
            })
        );
    const fromPostSeconds =
        measureFarmWalkSeconds({
            speed: crateWalk.speed,
            from: fieldsPostPosition,
            to: oven,
        }) + collectSeconds;
    return land.fillWorkshop(step, VillagerJob.Farm, bakery.name, {
        good: bakery,
        units,
        leftSeconds: Math.max(
            0,
            Math.min(
                bakery.seconds,
                Math.max(bakeLeftSeconds, landInSeconds - fromPostSeconds),
            ),
        ),
    });
}

/** The flour of a round's bakes from `partIndex` of `landings` on: what her
 *  bag holds of it as the bake before goes in, the grind that makes up the
 *  rest of the first, 0 where her bag holds it all, and what is still to
 *  grind after that, a grind at a time as `countLoaves` counts them. */
function splitRoundFlour(
    landings: readonly Readonly<JobLanding>[],
    partIndex: number,
) {
    const grindFlour = mill.most * mill.output.count;
    let unground = 0;
    for (const { units } of landings)
        unground += readBakeUnitsOf(units) * bakery.input.count;
    let held = 0;
    for (const [index, { units }] of landings.entries()) {
        const needed = readBakeUnitsOf(units) * bakery.input.count;
        const ground = held < needed ? Math.min(unground, grindFlour) : 0;
        unground -= ground;
        if (index === partIndex) return { held, ground, unground };
        held += ground - needed;
    }
    return { held: 0, ground: 0, unground: 0 };
}

//  Live play's Hazel holds a round's later flour in her bag, at the mill or
//  as wheat, so a return leaves it there and she takes the round up by her
//  own rules. She stands at her post by then, so each stage of the chain
//  is a wait she cannot cut short: the goods go to the last stage from
//  which she puts the bake in no sooner than the run would.
/** Leaves the flour of a round's bakes not in the oven yet: the first one's
 *  at the stage `readFlourStage` gives, and the later grinds' as wheat in
 *  her bag. A round still at its plots keeps none and starts again. */
// ponytail: she stands at her post after a return, not where the run had
// her, so a bake whose flour she was carrying lands late by up to that
// carry. Standing her on her way would make it exact.
function leaveFarmRound(
    step: AuthoritativeStep,
    land: StandingJobLand,
    { landings, partIndex, readyInSeconds }: LeaveRoundGoodsOptions,
) {
    const job = VillagerJob.Farm;
    const oven = land.readWorkshop(bakery.name);
    const ovenPlace = oven?.place;
    let ovenLeftSeconds: number | null = null;
    if (oven?.isReady) ovenLeftSeconds = 0;
    if (oven?.isWorking)
        ovenLeftSeconds = bakery.seconds - (oven.waitedSeconds ?? 0);
    const millPlace = land.readWorkshop(mill.name)?.place;
    const speed = land.readVillager(job)?.speed ?? 0;
    if (!ovenPlace || !millPlace || speed <= 0) return;
    const walks = measurePostWalks(speed, {
        mill: millPlace,
        oven: ovenPlace,
    });
    const putInSeconds = readyInSeconds - bakery.seconds;
    //  The round's first bake has cut its wheat by a grind before her way by
    //  the mill to its put-in. Before that the wheat may stand on her plots
    //  yet, as it may while the bake in the oven outlasts a grind.
    if (
        partIndex === 0 &&
        Math.max(
            ovenLeftSeconds ?? 0,
            putInSeconds - walks.toMillSeconds - walks.fromMillSeconds,
        ) > mill.seconds
    )
        return;
    const { held, ground, unground } = splitRoundFlour(landings, partIndex);
    leaveFlour(step, land, {
        flour: held,
        placed: { stage: FlourStage.Bag, leftSeconds: 0 },
    });
    leaveFlour(step, land, {
        flour: ground,
        placed: readFlourStage({
            ...walks,
            putInSeconds,
            ovenLeftSeconds,
            //  The run ground this flour: a grind of hers in its way takes
            //  it back to wheat, and the player's batch stops a round.
            isMillTaken: false,
        }),
    });
    leaveFlour(step, land, {
        flour: unground,
        placed: { stage: FlourStage.Wheat, leftSeconds: 0 },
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
    readStartWalk: readFarmStartWalk,
    readRoundPlace: () => (bakePlan.from === null ? farmRound.place : null),
    partStationSeconds: bakery.seconds,
    readPartCollection: readFarmCollection,
    readUnderWay: readFarmUnderWay,
    takeUnderWay: takeFarmUnderWay,
    holdUnderWay: holdFarmUnderWay,
    leaveUnderWay: leaveFarmUnderWay,
    leaveRoundGoods: leaveFarmRound,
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
