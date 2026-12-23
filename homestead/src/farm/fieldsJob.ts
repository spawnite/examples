import {
    createQuery,
    Not,
    TransformTrait,
    type AuthoritativeStep,
    type Entity,
    type Position,
    type World,
} from "@spawnite/engine/core";
import {
    chosenCrops,
    CropChoice,
    cropsOnMap,
    FarmCrop,
    farmCrops,
    readSownCrop,
} from "./crops";
import { FieldAct, measureFieldAct } from "../kits/diorama-village";
import { FarmItem } from "./items";
import {
    findJobCrate,
    findNearestStation,
    findProductiveRate,
    hasPlotWork,
    isCarryingGoods,
    JobBlock,
    JobCrateTrait,
    deductWage,
    measurePlotRoundSeconds,
    measureWalkSeconds,
    longestFieldActSeconds,
    readPlotActSeconds,
    readCrateRoom,
    readWage,
    tendPlot,
    VillagerJob,
    workCrate,
    type JobKind,
    type JobRate,
    type JobWork,
    type PlotJobRules,
    type RateOptions,
} from "./jobs";
import { defineCrateOutlet } from "./crateOutlet";
import { readStandingLand } from "./jobLand";
import { type JobLand, type LandPlot } from "./jobs/land";
import { addBakeryCropNeeds } from "./bakeryJob";
import { FarmMap, FarmMapTrait, LeftMapTrait } from "./maps";
import { isSprinkled } from "./upgrades";
import { isPlanted, PlotCropChoiceTrait, PlotMachine, PlotTrait } from "./plot";

//  The village's fields, the farmhand's standing job: he tills, sows,
//  waters and cuts every open village plot the player leaves to him, each
//  to the crop its sign sets, and stacks each harvest in a crate by the
//  plots. Farmville's farmhands and Stardew Valley's Junimos only harvest
//  what the player planted; here the player picks the crop and the
//  farmhand regrows it, so the player decides what the village grows.

/** The fields job's numbers: the farm's rules. */
export const fieldsRules = {
    //  Six harvests after the wage, 30 each: two rounds of the village's
    //  three open plots, or more than one of all five once the player
    //  buys the locked two, so the crate fills over a few minutes of play
    //  and a night fills it whole.
    /** The units the crate holds, every crop together. */
    crateRoom: 180,
    //  Stardew Valley's best crop by the day is the slow one that pays
    //  most; corn pays 120 coins in 22 s against wheat's 48 in 11 s.
    /** The crop Auto sows where no open request asks for a crop. */
    autoCrop: FarmCrop.Corn,
};

/** The scratch of Auto's read, written in place by each read. */
const needed: Record<FarmCrop, number> = {
    [FarmCrop.Wheat]: 0,
    [FarmCrop.Carrot]: 0,
    [FarmCrop.Corn]: 0,
};

/** The crop Auto sows now: the one the pinned requests and the bakery
 *  need most, less what the fields' crate holds of it, or corn, which
 *  pays most a second at the stall, where none needs more. */
export function readAutoCrop(land: JobLand) {
    const pinned = land.readPinnedItems();
    for (const crop of Object.values(FarmCrop))
        needed[crop] = pinned[farmCrops[crop].item] ?? 0;
    addBakeryCropNeeds(land, needed);
    const goods = land.readCrateGoods(VillagerJob.Fields);
    let best = fieldsRules.autoCrop;
    let most = 0;
    for (const crop of Object.values(FarmCrop)) {
        const need = needed[crop] - (goods?.[farmCrops[crop].item] ?? 0);
        if (need > most) {
            most = need;
            best = crop;
        }
    }
    return best;
}

/** The crop the farmhand sows on a plot of `land` whose sign sets
 *  `choice`: its sign's, or Auto's. */
export const readFieldsCrop = (land: JobLand, choice: CropChoice) =>
    choice === CropChoice.Auto ? readAutoCrop(land) : chosenCrops[choice];

/** The crop the farmhand sows on `plot` of the map whose scene stands. */
const readStandingFieldsCrop = (world: World, plot: Entity) =>
    readFieldsCrop(
        readStandingLand(world),
        plot.get(PlotCropChoiceTrait)?.choice ?? CropChoice.Auto,
    );

/** The crop the next sowing of `plot` on the map the player stands on
 *  plants, by the player or a villager, as `readSignCrop` reads it. */
export const readPlotCrop = (world: World, plot: Entity) =>
    readSignCrop(
        world.get(FarmMapTrait)?.map ?? FarmMap.Farm,
        plot.get(PlotCropChoiceTrait)?.choice ?? CropChoice.Auto,
        () => readAutoCrop(readStandingLand(world)),
    );

/** The crop the next sowing of a plot of `map` whose sign sets `choice`
 *  plants: the map's one crop, else its sign's, or Auto's as `readAuto`
 *  reads it, where the map grows it, else the map's first crop. One rule
 *  for a standing plot and a kept one. */
export function readSignCrop(
    map: FarmMap,
    choice: CropChoice,
    readAuto: () => FarmCrop,
) {
    //  A map of one crop sows it, with no scan of the board for Auto.
    const crops = cropsOnMap[map];
    if (crops.length === 1) return crops[0];
    return readSownCrop(
        map,
        choice === CropChoice.Auto ? readAuto() : chosenCrops[choice],
    );
}

/** The crop a plot's stake shows: the one in the ground while planted,
 *  else the one its sign sets for the next sowing. */
export const readStakeCrop = (world: World, plot: Entity) =>
    isPlanted(plot)
        ? (plot.get(PlotTrait)?.crop ?? FarmCrop.Wheat)
        : readPlotCrop(world, plot);

/** The farmhand's plot work: each plot's chosen crop, and a harvest
 *  whenever he stands at one, since he stacks each before the next. */
const fieldsPlotRules: PlotJobRules = {
    job: VillagerJob.Fields,
    readCrop: readStandingFieldsCrop,
    isHarvestDue: () => true,
};

/** What the fields job stacks and carries. */
const fieldsGoods = {
    goods: [FarmItem.Wheat, FarmItem.Carrot, FarmItem.Corn],
} as const;

const plots = createQuery(PlotTrait, TransformTrait, Not(LeftMapTrait));

const hasFieldsPlotWork = (plot: Entity, farmhand: Entity) =>
    hasPlotWork(plot, farmhand, fieldsPlotRules);

//  Written in place by each read.
const nextWork: JobWork = { station: null, blocked: null };

/** What the farmhand does next: his harvest to the crate, then the plot
 *  nearest him with a step. A full crate stops the job. */
function readFieldsWork(world: World, farmhand: Entity): JobWork {
    nextWork.station = null;
    nextWork.blocked = null;
    const crate = findJobCrate(world, VillagerJob.Fields);
    if (!crate || readCrateRoom(world, crate, fieldsRules.crateRoom) === 0) {
        nextWork.blocked = JobBlock.CrateFull;
        return nextWork;
    }
    if (isCarryingGoods(farmhand, fieldsGoods)) {
        nextWork.station = crate;
        return nextWork;
    }
    nextWork.station = findNearestStation(world, farmhand, {
        query: plots,
        hasWork: hasFieldsPlotWork,
    });
    return nextWork;
}

/** Does the farmhand's next step at `plot`, keeping his wage of a
 *  harvest; whether he did one. */
function workFieldsPlot(
    step: AuthoritativeStep,
    plot: Entity,
    farmhand: Entity,
) {
    const record = plot.get(PlotTrait);
    const cut =
        record && plot.has(PlotMachine.is.ripe)
            ? { item: farmCrops[record.crop].item, count: record.planted }
            : null;
    if (!tendPlot(step, plot, farmhand, fieldsPlotRules)) return false;
    if (cut) deductWage(step, farmhand, cut);
    return true;
}

/** Whether the farmhand works `plot` through skipped time: open, and no
 *  crop of the player's in it. */
const isFieldsPlot = (plot: Readonly<LandPlot>) =>
    !plot.isWild && (!plot.isPlanted || plot.heldBy === VillagerJob.Fields);

//  Written in place by each read.
const fieldsRate: JobRate = {
    labourSeconds: 0,
    readySeconds: 0,
    longestStepSeconds: 0,
    batchGoods: {},
};
const fieldsRound = { labour: 0, longest: 0, step: 0, grownAt: -Infinity };
const fieldsRoundOptions = {
    land: null as JobLand | null,
    speed: 0,
    crate: [0, 0, 0] as Readonly<Position>,
    isSprinkled: false,
    seeded: false,
};

/** Adds `plot`'s share of a round to the farmhand's pace, where he works
 *  it: his acts and his walk to the crate and back, its crop's round, and
 *  its harvest after his wage. A seeded round takes only the crops of his
 *  growing as the run began, each cut once it ripens, so a plot standing
 *  empty waits for the round after rather than holding them back. */
// ponytail: the crop's growth left counts no watering of his, so the cut
// lands late by up to a watering's share of the stages left: fewer goods
// than live play, never more. His pours in the wait would make it exact.
function countFieldsRound(plot: Readonly<LandPlot>) {
    const { land, speed, crate, isSprinkled, seeded } = fieldsRoundOptions;
    if (!land || !isFieldsPlot(plot)) return;
    const grownAtSeconds =
        plot.heldBy === VillagerJob.Fields ? plot.grownAtSeconds : null;
    if (seeded && grownAtSeconds === null) return;
    const leg = measureWalkSeconds({ speed, from: plot.stand, to: crate });
    const walk = 2 * leg;
    fieldsRound.step = Math.max(fieldsRound.step, leg + longestFieldActSeconds);
    const crop = seeded ? plot.crop : readFieldsCrop(land, plot.choice);
    const harvest = seeded ? plot.planted : plot.columns * plot.rows;
    const { item } = farmCrops[crop];
    fieldsRate.batchGoods[item] =
        (fieldsRate.batchGoods[item] ?? 0) + harvest - readWage(harvest);
    if (seeded) {
        // ponytail: the last crop to grow holds back the rest, so a lot of
        // staggered ages lands its first round late by the spread: fewer goods
        // than live play, never more. A landing per station would lift it.
        fieldsRound.labour += stoopSeconds + walk;
        fieldsRound.grownAt = Math.max(
            fieldsRound.grownAt,
            grownAtSeconds ?? 0,
        );
        return;
    }
    fieldsRound.labour += readPlotActSeconds(isSprinkled) + walk;
    fieldsRound.longest = Math.max(
        fieldsRound.longest,
        measurePlotRoundSeconds(crop, isSprinkled) + walk,
    );
}

/** Seconds his cut of a ripe plot takes him. */
const stoopSeconds = measureFieldAct(FieldAct.Stoop).seconds;

/** Counts into `fieldsRate` a round of the plots he works on `land`, or
 *  with `seeded` of only those growing as the run began. */
function countFieldsRounds(land: JobLand, seeded: boolean) {
    for (const item of fieldsGoods.goods) delete fieldsRate.batchGoods[item];
    fieldsRound.labour = 0;
    fieldsRound.longest = 0;
    fieldsRound.step = 0;
    fieldsRound.grownAt = -Infinity;
    fieldsRoundOptions.seeded = seeded;
    land.eachPlot(countFieldsRound);
}

/** The farmhand's pace through skipped time: a batch is a cut of every
 *  plot he works, each of its sign's crop, Auto read before each batch
 *  the run counts. He works one plot at a time, so his first batch lands once he
 *  has worked them all and the slowest crop has grown, and a batch comes
 *  after as fast as his labour or the slowest plot's round allows. The
 *  seeded round cuts what he had growing as the run began, his labour
 *  starting once the last of it is ripe. */
function readFieldsRate(
    land: JobLand,
    { seeded }: RateOptions = { seeded: false },
): JobRate | null {
    const crate = land.findCratePlace(VillagerJob.Fields);
    if (!crate) return null;
    fieldsRoundOptions.land = land;
    fieldsRoundOptions.speed =
        land.readVillager(VillagerJob.Fields)?.speed ?? 0;
    fieldsRoundOptions.crate = crate;
    fieldsRoundOptions.isSprinkled = isSprinkled(land.world, FarmMap.Village);
    countFieldsRounds(land, seeded);
    if (seeded && fieldsRound.grownAt === -Infinity)
        countFieldsRounds(land, false);
    fieldsRoundOptions.land = null;
    delete fieldsRate.startsAtSeconds;
    if (fieldsRound.grownAt > -Infinity)
        fieldsRate.startsAtSeconds = fieldsRound.grownAt;
    fieldsRate.labourSeconds = fieldsRound.labour;
    fieldsRate.readySeconds = fieldsRound.longest;
    fieldsRate.longestStepSeconds = fieldsRound.step;
    return findProductiveRate(fieldsRate, fieldsGoods.goods);
}

/** The farmhand's job on the village: every open plot, each to its sign's
 *  crop, stacked in the crate by the plots. */
export const fieldsJob: JobKind = {
    map: FarmMap.Village,
    goods: fieldsGoods.goods,
    outlet: defineCrateOutlet(VillagerJob.Fields, fieldsRules.crateRoom),
    //  The plots stand open from the start; his house is the gate.
    isOpen: () => true,
    hireLine: "Hire to run the fields",
    readMissing: () => null,
    stackLine: "Stacking the harvest",
    readWork: readFieldsWork,
    work: (step, station, farmhand) =>
        station.has(JobCrateTrait)
            ? workCrate(step, station, farmhand, {
                  goods: fieldsJob.goods,
                  room: fieldsRules.crateRoom,
              })
            : workFieldsPlot(step, station, farmhand),
    readRate: readFieldsRate,
    leaveStations: (step, land) => land.clearPlots(step, VillagerJob.Fields),
};
