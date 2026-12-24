import {
    createQuery,
    defineSave,
    defineTrait,
    findCharacter,
    findEntity,
    findPlayerBehind,
    readTrait,
    setTrait,
    removeTrait,
    Reach,
    type Entity,
    type PlayerEntity,
    type TraitRecord,
    type World,
} from "@spawnite/engine/core";
import { OrderTrait, WorkerTrait } from "@spawnite/engine/orders";
import { PlotCrop, plots, type Plot, type Spot } from "../land/layout";

//  The islanders the treasury hires, the island's automation as people:
//  each hire is one more picker, presser or bottler at work, whom every
//  page sees. A picker shakes ripe trees into its basket and walks it into
//  its press's hopper, a presser holds its press's handle, and a
//  bottler walks the spout's bottles to the counter. They work only while
//  a player is on the island.

export enum HelperJob {
    Picker = "picker",
    Presser = "presser",
    Bottler = "bottler",
}

/** A job's one training: a carrier's capacity or
 *  speed, as Burger Please!'s HR room names them, or a presser's batch
 *  prep. */
export enum HelperTraining {
    None = "none",
    Capacity = "capacity",
    Speed = "speed",
    BatchPrep = "batch-prep",
}

/** The trainings each job may take: a carrier one of two, for good. */
export const jobTrainings: Record<HelperJob, readonly HelperTraining[]> = {
    [HelperJob.Picker]: [HelperTraining.Capacity, HelperTraining.Speed],
    [HelperJob.Presser]: [HelperTraining.BatchPrep],
    [HelperJob.Bottler]: [HelperTraining.Capacity, HelperTraining.Speed],
};

/** A carrier's two trainings. */
type CarrierTraining = HelperTraining.Capacity | HelperTraining.Speed;

/** A job with a training it takes, so a shop row or a name names only a
 *  pair the job has. */
export type JobTraining =
    | {
          job: HelperJob.Picker | HelperJob.Bottler;
          training: CarrierTraining;
      }
    | { job: HelperJob.Presser; training: HelperTraining.BatchPrep };

/** Each training as its job's shop card names it. */
const trainingNames = {
    [HelperJob.Picker]: {
        [HelperTraining.Capacity]: "Big basket",
        [HelperTraining.Speed]: "Quick feet",
    },
    [HelperJob.Presser]: { [HelperTraining.BatchPrep]: "Batch prep" },
    [HelperJob.Bottler]: {
        [HelperTraining.Capacity]: "Pack frame",
        [HelperTraining.Speed]: "Quick feet",
    },
} as const;

/** A training as its job's shop card names it: "Big basket". */
export function nameTraining({ job, training }: JobTraining): string {
    //  The same read twice, so each narrows the pair to one job's trainings.
    if (job === HelperJob.Presser) return trainingNames[job][training];
    return trainingNames[job][training];
}

/** `job` with `training`, or null where the job does not take it, as
 *  for a log line or a record read back. */
export function findJobTraining(
    job: HelperJob,
    training: HelperTraining,
): JobTraining | null {
    if (job === HelperJob.Presser)
        return training === HelperTraining.BatchPrep ? { job, training } : null;
    return training === HelperTraining.Capacity ||
        training === HelperTraining.Speed
        ? { job, training }
        : null;
}

/** Each job's training's price, under its first hire's. */
export const trainingPrices: Record<HelperJob, number> = {
    [HelperJob.Picker]: 200,
    [HelperJob.Presser]: 450,
    [HelperJob.Bottler]: 250,
};

/** Metres a second a hire walks, and with quick feet. */
export const hireSpeed = 1.3;
export const trainedSpeed = 2;
/** The goods a carrier with the capacity training takes a trip, and a
 *  pack frame's spout holds. */
export const trainedCapacity = 18;
/** How much faster batch prep runs a press. */
export const prepRate = 1.25;

/** The workers a fresh island has: none, so the player's own islander
 *  does each chore before a worker is bought, as Burger Please! and
 *  Restaurant Tycoon 2 open with the player as the only worker. */
export const freeWorkers = 0;
/** The most workers an island may have, each bought. */
export const mostWorkers = 4;
/** The workers of an island saved while every island opened with two,
 *  which a save that names no count restores with. */
export const workersBeforePurchase = 2;

/** The first two bottle rewards cover a first worker. Further hires
 *  keep their full price as the island grows. */
const firstWorkerPrice = 30;
const workerPriceStep = 150;

/** The price of the next worker with `workers` already on the island. */
export function readWorkerPrice(workers: number) {
    return workers === 0 ? firstWorkerPrice : workerPriceStep * (workers + 1);
}

/** Whom the island has hired, which its record keeps: a bit for each of
 *  `pickerPlots` a picker works, how many pressers and bottlers, one a
 *  press each from the west press on, and each job's training. */
export const HelpersTrait = defineTrait(
    "islandHelpers",
    {
        pickedPlots: 0,
        pressers: 0,
        bottlers: 0,
        pickerTraining: HelperTraining.None,
        presserTraining: HelperTraining.None,
        bottlerTraining: HelperTraining.None,
        workers: freeWorkers,
        /** A bit for each of `teachableChores` someone on the island did with
         *  a tap, which a worker then takes on its own. */
        taughtChores: 0,
        /** A bit for each of `teachableChores` a worker has taken on its own,
         *  which the HUD names once. */
        takenOverChores: 0,
    },
    {
        types: {
            pickedPlots: "uint8",
            pressers: "uint8",
            bottlers: "uint8",
            workers: "uint8",
            taughtChores: "uint8",
            takenOverChores: "uint8",
        },
    },
);

export type Helpers = TraitRecord<typeof HelpersTrait>;

/** The record's field that keeps each job's training. */
export const trainingFields = {
    [HelperJob.Picker]: "pickerTraining",
    [HelperJob.Presser]: "presserTraining",
    [HelperJob.Bottler]: "bottlerTraining",
} as const satisfies Record<HelperJob, keyof Helpers>;

/** The training `job` took, or none. */
export function readTraining(helpers: Helpers | undefined, job: HelperJob) {
    return helpers?.[trainingFields[job]] ?? HelperTraining.None;
}

/** The helpers record as version 1 kept it, its workers named hands. */
interface HelpersBeforeWorkers {
    hands?: number;
}

/** Version 2 names the workers' count `workers`, which version 1 kept as
 *  `hands`, and counts every chore taught and taken over, since the
 *  workers of an island saved before took each from the start. */
export const helperSaves = defineSave({
    scopes: ["world"],
    each: HelpersTrait,
    version: 2,
    migrations: {
        2: ({ hands, ...saved }: HelpersBeforeWorkers) => ({
            ...saved,
            workers: hands ?? workersBeforePurchase,
            taughtChores: allChores,
            takenOverChores: allChores,
        }),
    },
    //  A stored save is outside input: a training no job takes, such as a
    //  presser's capacity, refuses the island's load. Its record came
    //  back, so the first step leaves it.
    onEntityRestore: ({ entity, writer }) => {
        if (entity.has(UnsettledTrait))
            removeTrait(writer, entity, UnsettledTrait);
        //  The treasury's restore ran first and wrote the fallback over
        //  this record: its own values come back.
        const kept = readTrait(entity, RestoredHelpersTrait);
        if (kept) {
            setTrait(writer, entity, HelpersTrait, {
                workers: kept.workers,
                taughtChores: kept.taughtChores,
                takenOverChores: kept.takenOverChores,
            });
            removeTrait(writer, entity, RestoredHelpersTrait);
        }
        const helpers = readTrait(entity, HelpersTrait);
        for (const job of Object.values(HelperJob)) {
            const training = readTraining(helpers, job);
            if (
                training !== HelperTraining.None &&
                !jobTrainings[job].includes(training)
            )
                throw new Error(
                    `helpers.ts: the save trains the ${job} job in ${training}, which it does not take; give it one of ${jobTrainings[job].join(", ")} or none.`,
                );
        }
    },
});

/** The helpers record's own values, kept while the treasury's restore
 *  writes an old island's fallback over a record it found unsettled: the
 *  record's restore, which runs after it when the record loaded, puts
 *  them back. Kept by no save. */
export const RestoredHelpersTrait = defineTrait(
    "islandRestoredHelpers",
    { workers: 0, taughtChores: 0, takenOverChores: 0 },
    { reach: Reach.Authority },
);

/** On the helpers record and the Juicery from their spawn, as a fresh
 *  island's, until their record restores or the island's first step.
 *  The treasury's restore gives one still marked what every island had
 *  before it kept the record, every chore taught and two workers, and
 *  level 3 with the orange orchard and the east press, which the
 *  record's own restore takes back when it loaded.
 *  Kept by no save. */
export const UnsettledTrait = defineTrait(
    "islandUnsettled",
    {},
    { reach: Reach.Authority },
);

/** On each hired islander: its job, and where it works: a picker's plot
 *  in `pickerPlots`, or a presser's or bottler's press. */
export const HelperTrait = defineTrait(
    "islandHelper",
    { job: HelperJob.Picker, index: 0 },
    { types: { index: "uint8" } },
);

/** The tools a player borrows from the rack, each a training's effect
 *  for a while: the big basket's capacity, and the prep knife's batch
 *  prep at a press whose handle its holder holds. */
export enum IslandTool {
    BigBasket = "big-basket",
    PrepKnife = "prep-knife",
}

/** Seconds a tool lasts, as Burger Please!'s pickup does. */
export const toolSeconds = 180;

/** The tool a player's character holds, and the wall-clock second it
 *  runs out, as the island's other clocks run: kept by no save, so a
 *  restart drops it. */
export const HeldToolTrait = defineTrait(
    "islandHeldTool",
    { tool: IslandTool.BigBasket, endsAtSeconds: 0 },
    { types: { endsAtSeconds: "float64" } },
);

/** Each job's first hire's price, rising along the island's route. */
const firstPrices: Record<HelperJob, number> = {
    [HelperJob.Picker]: 400,
    [HelperJob.Presser]: 600,
    [HelperJob.Bottler]: 300,
};

/** Each further hire of a job costs half as much again as the last, as
 *  the tree's price grows past the route. */
const hireGrowth = 1.5;

/** The price of the next hire of `job`, with `hired` already at work. */
export function calculateHirePrice(job: HelperJob, hired: number): number {
    return Math.round(firstPrices[job] * hireGrowth ** hired);
}

/** Whether a picker works plot `plot` of `pickerPlots`. */
export function isPlotPicked(helpers: Helpers, plot: number) {
    return (helpers.pickedPlots & (1 << plot)) !== 0;
}

/** How many of `job` the island has hired. */
export function countHired(helpers: Helpers | undefined, job: HelperJob) {
    if (!helpers) return 0;
    if (job === HelperJob.Presser) return helpers.pressers;
    if (job === HelperJob.Bottler) return helpers.bottlers;
    return pickerPlots.filter((_, plot) => isPlotPicked(helpers, plot)).length;
}

/** The plots a picker works, in hiring order: the four orchards, the west
 *  limes by the west press first, then the bare plots once one holds a
 *  tree, then the mango terrace, last so every hire saved before it keeps
 *  its plot. */
export const pickerPlots: readonly Plot[] = [
    plots[2],
    plots[0],
    plots[1],
    plots[3],
    plots[4],
    plots[5],
    plots[6],
];

/** A plot as a card names it. */
export function readPlotName(plot: Plot): string {
    if (plot.crop === PlotCrop.Mango) return "mango terrace";
    const side = plot.centre[0] < 0 ? "west" : "east";
    const row =
        plot.centre[1] < -5 ? "north-" : plot.centre[1] > 5 ? "south-" : "";
    return `${row}${side} ${plot.crop === "bare" ? "plot" : `${plot.crop}s`}`;
}

/** A press as a card names it. */
export function readPressName(press: number): string {
    return ["west press", "east press", "third press"][press] ?? "press";
}

/** The side of a press a hopper stands on. */
export enum HopperSide {
    West = "west",
    East = "east",
}

/** Where a new hire appears: the dock's foot, as one landed off the
 *  boat, east of the crates there. */
export const arrivalSpot: Spot = [8.6, 0.8, 21.3];

//  The island's workers: islanders a player's tap sends, one job at a time,
//  as Boom Beach's villagers walk to what was bought. A worker is the
//  player's hands on the island, so it picks golden fruit and loads the
//  boat, which a hire never does.

/** What an order sends a worker to do, at the socket or press its index
 *  names: pick a tree into a hopper, carry a spout's bottles to the
 *  counter, hold a press's handle while it runs, load the moored boat
 *  from a spout, bring the pavilion its bottles from a spout, serve the
 *  tasting stand's customers from a spout, empty the island crate, or
 *  search the mangrove trail's place and bring its find home. */
export enum OrderKind {
    Pick = "pick",
    Carry = "carry",
    Hold = "hold",
    Load = "load",
    Deliver = "deliver",
    Crate = "crate",
    Serve = "serve",
    Search = "search",
    /** The player's own islander walks the fruit in its basket into the
     *  fruit stand, or the hoppers of the press a tap names. */
    Deposit = "deposit",
}

/** The chores a worker takes on its own only once the island is taught
 *  each, as Hay Day points at each first action and the player does it.
 *  Each is a bit of the record's `taughtChores` and `takenOverChores`, by
 *  its place here, so a new chore is appended. */
export const teachableChores = [
    OrderKind.Pick,
    OrderKind.Hold,
    OrderKind.Carry,
    OrderKind.Load,
] as const;

export type TeachableChore = (typeof teachableChores)[number];

/** Every chore's bit, as an island saved before the teaching reads. */
export const allChores = (1 << teachableChores.length) - 1;

/** The bit `chore` keeps in the record's chore fields. */
export function readChoreBit(chore: TeachableChore) {
    return 1 << teachableChores.indexOf(chore);
}

/** On a player: a bit for each of `teachableChores` the player did,
 *  which ends that chore's tutorial. Kept by no save: the tutorials keep
 *  what each player completed. */
export const ChoresDoneTrait = defineTrait(
    "islandChoresDone",
    { done: 0 },
    //  The room alone reads it, as a player's tutorials reach the player.
    { types: { done: "uint8" }, reach: Reach.Authority },
);

/** On an islander holding a handle a player sent it to, once its hold has
 *  counted as the player's: a hold counts once, at its start. Kept by no
 *  save. */
export const HoldCreditedTrait = defineTrait(
    "islandHoldCredited",
    {},
    { reach: Reach.Authority },
);

/** Whether `player` did `chore` since coming on. */
export function isChoreDoneBy(player: Entity, chore: TeachableChore) {
    const done = readTrait(player, ChoresDoneTrait)?.done ?? 0;
    return (done & readChoreBit(chore)) !== 0;
}

/** Whether the island is taught the chore an order of `kind` is. */
export function isChoreTaught(helpers: Helpers | undefined, kind: OrderKind) {
    const chore = teachableChores.find((each) => each === kind);
    return (
        !!helpers &&
        !!chore &&
        (helpers.taughtChores & readChoreBit(chore)) !== 0
    );
}

/** Where an order stands: the worker on its way to take the goods, on its
 *  way to put them down, or selling at the counter what the boat or the
 *  pavilion left in its hands. */
export enum OrderStage {
    Fetch = "fetch",
    Deliver = "deliver",
    Sell = "sell",
}

/** Metres a second a worker walks, twice a hire's pace, since a tap waits
 *  on it: about ten seconds from home to the farthest press. */
export const workerSpeed = 2.6;

/** On each worker: its place among the island's workers. */
export const IslandWorkerTrait = defineTrait(
    "islandWorker",
    { index: 0 },
    { types: { index: "uint8" } },
);

const islandWorkerQuery = /*#__PURE__*/ createQuery(IslandWorkerTrait);

/** Whether a tap of `player`'s has anyone to send, now or once free: the
 *  player's own islander or one of the island's workers. A visitor to an
 *  island that hired none has nobody. */
export function hasIslanderFor(world: World, player: PlayerEntity) {
    return (
        !!findCharacter(world, player)?.has(WorkerTrait) ||
        findEntity(world, islandWorkerQuery) !== undefined
    );
}

/** The player the island credits for what `carrier` moved: the player
 *  behind a player's character, or the player who sent a worker's order
 *  while that player is still on; null for a hire's. The order is the
 *  orders plugin's record on the worker. */
export function findCreditedPlayer(
    world: World,
    carrier: Entity,
): PlayerEntity | null {
    const behind = findPlayerBehind(world, carrier);
    if (behind) return behind;
    const sender = readTrait(carrier, OrderTrait)?.player;
    return sender?.isAlive() ? findPlayerBehind(world, sender) : null;
}
