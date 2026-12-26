import {
    addOrSetTrait,
    createQuery,
    defineEvent,
    defineTrait,
    emitEvent,
    findEntity,
    measureLength,
    readEach,
    removeTrait,
    setTrait,
    TransformTrait,
    WhenAbsent,
    type AuthoritativeStep,
    type Entity,
    type Position,
    type Query,
    type World,
} from "@spawnite/engine/core";
import {
    countItem,
    removeItem,
    type ItemStack,
} from "@spawnite/engine/inventory";
import { OrderTrait } from "@spawnite/engine/orders";
import { FieldAct, measureFieldAct } from "../kits/diorama-village";
import { SprinklerTiming, sprinklerTiming } from "./sprinklers";
import { type FarmCrop, farmCrops } from "./crops";
import { FarmItem, takeGoods } from "./items";
import { readCrateRules } from "./upgrades";
import { readKeptMap } from "./keptLand";
import { readPlaceKey } from "./villagePatches";
import walkRoutes from "./walkRoutes.json";
import christmasWalkRoutes from "./walkRoutesChristmas.json";
import { readIsChristmas } from "../christmas/season";
import { FarmMap, FarmMapTrait } from "./maps";
import {
    cutPlot,
    isTended,
    isThirsty,
    isTillable,
    playFieldAct,
    PlotMachine,
    PlotTrait,
    sowPlot,
    tillPlot,
    waterPlot,
    wateringRules,
} from "./plot";
import type { JobLand, ReadyAtStart, StandingJobLand } from "./jobs/land";
import type { NightRun } from "./tally";

//  Every villager's standing job, the farm's rules and not the kit's: a
//  villager who moves in takes a job with a handshake and runs a
//  workplace on their own from then on, stacking what
//  they make in a crate by the workplace, as Graveyard Keeper's zombies
//  run one station each and The Settlers' carriers set goods down at a
//  building's flag. One shape holds every job: the villager, the order,
//  the marks on what is the job's, the crate, the wage and the catch-up.
//  A job differs only in its record in `villagerJobs.ts`: its map, its
//  goods, its next station, its act there and its run through skipped
//  time.

/** A villager's standing job, by the name the save keeps it under. */
export enum VillagerJob {
    /** Hazel's, on the farm: its wheat to bread. */
    Farm = "farm",
    /** The farmhand's, on the village: its plots, each to its chosen crop. */
    Fields = "fields",
    /** The woodcutter's, on the village: the woodlot's trees to wood. */
    Woodlot = "woodlot",
    /** The baker's, on the village: the larder's goods and the farmhand's
     *  carrots and corn to pastries. It takes another job's goods, so it
     *  runs after the jobs that make them. */
    Bakery = "bakery",
    /** The quay hand's, on the harbour: the store's goods to the docked
     *  ship. It runs before the stall's, whose keeper leaves the ship's
     *  goods in the store. */
    Quay = "quay",
    /** The stallkeeper's, on the harbour: the store's goods sold at the
     *  square's produce stall. */
    Stall = "stall",
    /** Isla's, in the mine's inside: the copper workings' seams and
     *  boulders to its crate by the landing. */
    Mine = "mine",
}

/** Why a job waits on a step. */
export enum JobBlock {
    CrateFull = "crate-full",
    MillBusy = "mill-busy",
    BakeryBusy = "bakery-busy",
    /** The larder and the fields' crate hold no pastry's every input. */
    LarderEmpty = "larder-empty",
    /** The harbour's store holds nothing the job takes. */
    StoreEmpty = "store-empty",
    /** The store holds goods, but the day's ship still asks every one. */
    StoreKeptForShip = "store-kept-for-ship",
    /** The store holds goods, but none the docked ship asks. */
    StoreLacksShipGoods = "store-lacks-ship-goods",
    /** No ship stands at the berth taking loads. */
    NoShip = "no-ship",
}

/** On a villager who takes a standing job: which. */
export const VillagerJobTrait = defineTrait("villagerJob", {
    job: VillagerJob.Farm,
    /** The game second the last handshake on the job ends, which holds
     *  a second press until then. The save keeps only `job`. */
    shakeEndsAtSeconds: 0,
});

/** On a villager while the standing job holds them: why it waits on a
 *  step, or null, and whether it has walked its goods to the crate since
 *  it last left its job's place, which it does once each time. */
export const JobTrait = defineTrait("standingJob", {
    blocked: null as JobBlock | null,
    isClosingTried: false,
});

const heldJobs = createQuery(VillagerJobTrait, JobTrait);

/** Whether the village's villager whose job is `job` holds it now: where
 *  the village stands, by the villager, and else by the village's kept
 *  land. */
export function isVillageJobHeld(world: World, job: VillagerJob) {
    if (world.get(FarmMapTrait)?.map !== FarmMap.Village)
        return !!readKeptMap(world, FarmMap.Village)?.jobs[job]?.working;
    return !!findEntity(
        world,
        heldJobs,
        (villager) => villager.get(VillagerJobTrait)?.job === job,
    );
}

/** On a plot, a woodlot spot or a workshop: its crop, tree or batch is
 *  `job`'s, which its villager tends and takes. What the player sowed,
 *  planted or put in carries none, and the job leaves it to the player
 *  until it is cut, felled or taken. */
export const JobHeldTrait = defineTrait("jobHeld", {
    job: VillagerJob.Farm,
});

/** On a job's crate: the job it holds goods for, and the goods in it. */
export const JobCrateTrait = defineTrait("jobCrate", {
    job: VillagerJob.Farm,
    goods: (): Partial<Record<FarmItem, number>> => ({}),
});

/** A job a handshake gave the villager, on the villager. A hire stays:
 *  no press ends a job. */
export const JobGivenEvent = defineEvent("jobGiven");

/** Goods a villager stacked in a crate, on the crate. */
export const GoodsStackedEvent = defineEvent("goodsStacked", () => ({
    item: FarmItem.Bread as FarmItem,
    count: 0,
}));

/** Goods a press took from a crate into the presser's bag, on the crate. */
export const GoodsTakenEvent = defineEvent(
    "goodsTaken",
    () => ({
        item: FarmItem.Bread as FarmItem,
        count: 0,
        by: null as Entity | null,
    }),
    { entities: { by: WhenAbsent.Null } },
);

//  Graveyard Keeper's zombies and Stardew Valley's Junimos take no coins;
//  Travellers Rest's staff take coins, which stops the work on an empty
//  wallet. A villager here keeps a share of what they make, so no job
//  stops for want of coins.
/** A villager keeps one unit in this many of each harvest, fell or batch. */
export const wageEvery = 6;

/** The units a villager keeps of a harvest, fell or batch of `units`:
 *  one in six, rounded down, so a batch under six keeps none. */
export const readWage = (units: number) => Math.floor(units / wageEvery);

/** Takes `villager`'s wage of a harvest, fell or batch of `count` out of
 *  their bag: one in six, and nothing from one under six. */
export function deductWage(
    step: AuthoritativeStep,
    villager: Entity,
    { item, count }: Pick<ItemStack, "item" | "count">,
) {
    const wage = readWage(count);
    if (wage > 0) removeItem(step, villager, { item, count: wage });
}

/** The kind of station a job's step works, each walked to and worked one
 *  act at a time. */
export enum JobStage {
    Plot = "plot",
    Tree = "tree",
    /** A seam or a boulder of the mine's inside. */
    Seam = "seam",
    Workshop = "workshop",
    Crate = "crate",
    Larder = "larder",
    /** A stall's till, where a keeper sells. */
    Till = "till",
    /** The quay's berth, where a ship takes loads. */
    Berth = "berth",
}

/** What a job does next: the station it walks to, or null, and why a
 *  step waits. */
export interface JobWork {
    station: Entity | null;
    blocked: JobBlock | null;
}

/** A batch a job started that has not landed: its pace, read from the
 *  land as the job started it, and the inputs it claimed then. */
export interface CommittedBatch {
    rate: JobRate;
    claimed: Partial<Record<FarmItem, number>>;
}

/** Where a job's run through skipped time stands, in seconds from the
 *  span's origin, the leaving for a map the player left, so a run taken
 *  in parts places the batches one run would: when the villager is free
 *  to start the next batch's labour, when the batch's station frees, the
 *  units of the batch under way that have landed, each good's share of a
 *  unit carried over, and the batch under way. */
export interface JobCursor {
    labourFromSeconds: number;
    stationFreeSeconds: number;
    landedUnits: number;
    credited: Partial<Record<FarmItem, number>>;
    batch: CommittedBatch | null;
    /** The next batch a job claimed while the one under way waited at its
     *  station. */
    next: CommittedBatch | null;
    /** The second a job with no batch under way starts its next, its walk
     *  or its shift still ahead, or null with none due. */
    claimAtSeconds: number | null;
    /** The run's last landing that worked its stations, which the run's
     *  end leaves them as.
     *  @defaultValue none landed, so the stations stand as the land's
     *  timers leave them */
    worked?: StationWork;
}

/** A landing that worked a job's stations: its second from the span's
 *  origin, the leaving, and the units its stations gave. */
export interface StationWork {
    atSeconds: number;
    units: number;
}

/** What a job's run through skipped time takes: the seconds, the hour
 *  they began at, and the run the night's report or the arrival's card
 *  counts. */
export interface JobAdvanceOptions {
    seconds: number;
    /** The day clock's hour the skipped seconds began at, which the
     *  villager's hours are read from, or null where it is not known, when
     *  every second counts. */
    fromHour: number | null;
    /** The farm's day the skipped seconds began on. */
    fromDay: number;
    /** Whether the map stood mounted through the skipped seconds, a slept
     *  night, so each villager stands where the span left them. A map
     *  walked back onto or loaded mounts them anew. */
    isMapStood: boolean;
    run: NightRun;
    /** The second of the span from its origin the run starts at: an
     *  earlier settle of a map the player left ran up to it.
     *  @defaultValue 0, the origin */
    fromSeconds?: number;
    /** Each job's run as the span's start found it, kept at the leaving
     *  or by an earlier settle.
     *  @defaultValue every run from the origin, its first walk first */
    cursors?: Partial<Record<VillagerJob, JobCursor>>;
    /** The requests pinned as the player left the map, which a walk back
     *  reads through the rest of its time away, as its settles read them.
     *  @defaultValue the requests pinned now */
    pinned?: Readonly<Partial<Record<FarmItem, number>>>;
    /** What stood ready or grew as the span began, where the land's own
     *  timers ran it on before the jobs, as a night's and a walk home's do.
     *  @defaultValue the land as it stands */
    readyAtStart?: ReadyAtStart;
    /** The seconds the land's own waits still run on after the jobs, in
     *  the same step, as the kit's workshops run a night on after them.
     *  @defaultValue 0, a load's scene, which ran its waits on first */
    waitsAfterSeconds?: number;
    /** Whether a batch that lands in parts lands each part at its own
     *  second, as a settle and an arrival do, so a return reads the same
     *  landings a settle does.
     *  @defaultValue false, the batch whole, as a night lands it at its
     *  shift's end */
    inParts?: boolean;
}

/** Visits that take goods from a job's crate through skipped time, which
 *  that job's run settles in time order with the batches it lands. */
export interface CrateVisits {
    /** The job whose crate the visits take from. */
    job: VillagerJob;
    /** The next visit's arrival in seconds from the span's start, or
     *  Infinity for none. */
    readNextSeconds: () => number;
    /** Settles the visits that arrive by `seconds`; the units they took,
     *  which free the crate's room. */
    serveThrough: (seconds: number) => number;
}

/** What every landing of a run takes: the run that counts it, and
 *  whether its map stood through it, a slept night, whose report counts
 *  the run, where a run of time away tells the day's tally too. */
export type OutletRunOptions = Pick<JobAdvanceOptions, "run" | "isMapStood">;

/** What `JobOutlet.land` takes: the good, its count and its run. */
export interface OutletLandOptions extends OutletRunOptions {
    item: FarmItem;
    count: number;
}

/** What `JobOutlet.landBatch` takes: each good's count and its run. */
export interface OutletBatchOptions extends OutletRunOptions {
    goods: Partial<Record<FarmItem, number>>;
}

//  The Settlers' carriers set goods down at a building's flag, and Anno's
//  market sells what the warehouse holds; a job here ends at one of the
//  two: a crate the player takes from, or a buyer that pays the player's
//  wallet, as the harbour's stall and its ship do.
/** Where a job's goods go: its crate, or a buyer that pays for them. A
 *  run through skipped time lands what the villager carried and each
 *  batch here, bounded by the room it reads at the run's start. */
export interface JobOutlet {
    /** The units the job's crate holds, every good together, or null
     *  for a job whose goods are sold rather than stacked. */
    crateRoom: number | null;
    /** The units it takes now from `land`'s villager, which bounds the
     *  live step and a run alike: none ends the step under way. */
    readRoom(land: JobLand): number;
    /** The units it takes of a batch a run started, where that differs
     *  from `readRoom`, as a till whose room is the stock its seller may
     *  take, which a sale claims as it starts.
     *  @defaultValue `readRoom` */
    readLandingRoom?(land: JobLand): number;
    /** Lands `count` of `item` a run made or the villager carried: into
     *  the crate, or sold and paid for; the count it landed, which a buyer
     *  that wants less takes less of. The caller takes what the villager
     *  carried out of their bag. */
    land(
        step: AuthoritativeStep,
        land: JobLand,
        options: OutletLandOptions,
    ): number;
    /** Lands a run's batch whole, as `land` lands one good, for a buyer
     *  that pays a load at once, such as a ship whose loader's wage
     *  rounds on the whole load; each good's count it landed.
     *  @defaultValue each good through `land` */
    landBatch?(
        step: AuthoritativeStep,
        land: JobLand,
        options: OutletBatchOptions,
    ): Partial<Record<FarmItem, number>>;
}

/** What a job's `startRun` takes: the seconds of the run, the farm's day
 *  it starts on, and its tally. */
export interface RunStartOptions extends OutletRunOptions {
    seconds: number;
    fromDay: number;
    fromHour: number | null;
}

/** One villager's standing job: where it stands, what it makes, and its
 *  rules, which the shared order, step and catch-up call. */
export interface JobKind {
    map: FarmMap;
    /** What its outlet takes, and what the villager's bag carries. */
    goods: readonly FarmItem[];
    /** What else the villager's bag carries between steps, such as the
     *  baker's flour and eggs on their way to the oven; each takes a slot
     *  of the bag beside the goods.
     *  @defaultValue none */
    carries?: readonly FarmItem[];
    /** Where its goods go: its crate, or a buyer. */
    outlet: JobOutlet;
    /** Whether its workplace stands, so a handshake can give it. */
    isOpen(world: World): boolean;
    /** What its villager's prompt offers before the job is given, such as
     *  "Hire to run the farm", where the workplace stands. */
    hireLine: string;
    /** What its villager's prompt says the workplace still lacks, such as
     *  "Runs the farm once the mill stands", or null where it stands. */
    readMissing(world: World): string | null;
    /** What its villager's prompt says at the crate, such as "Stacking
     *  bread". */
    stackLine: string;
    /** Its next station for `villager`, the chain's far end first, or why
     *  it waits. A read, for the step and a page alike. */
    readWork(world: World, villager: Entity): JobWork;
    /** One act at `station`, and whether it did one; the order ends once
     *  it does none. */
    work(step: AuthoritativeStep, station: Entity, villager: Entity): boolean;
    /** Its pace through a night or the time away, read from `land` as it
     *  stands, or null where it makes nothing: the run stacks whole
     *  batches at this pace. */
    readRate(land: JobLand, options?: RateOptions): JobRate | null;
    /** Takes what the batch its rate last read uses from where the job
     *  draws it, as the batch starts, the way live play's villager
     *  fetches a tray before the oven, so a job that draws on the same
     *  stock later finds it gone; what it took. A batch the span ends
     *  before it lands hands its claim back to the villager's bag. A job
     *  that claims spends nothing as its batch lands.
     *  @defaultValue none */
    claimBatch?(
        step: AuthoritativeStep,
        land: JobLand,
    ): Readonly<Partial<Record<FarmItem, number>>>;
    /** Readies, before a run of `seconds`, what live play keeps through
     *  them that the map's scene makes new on arrival, such as the till's
     *  wait from the leaving: a till made with the scene is ready at once.
     *  @defaultValue none */
    startRun?(
        step: AuthoritativeStep,
        land: JobLand,
        options: RunStartOptions,
    ): void;
    /** Readies, at the end of a run that hands its villager back to live
     *  play, what live play reads next, such as the till's wait from the
     *  run's end.
     *  @defaultValue none */
    endRun?(step: AuthoritativeStep, land: JobLand): void;
    /** Whether a run leaves the goods its villager carries in the bag,
     *  since each takes a timed act at the outlet, such as a sale at the
     *  till, whose `readRate` and `claimBatch` then read and take the
     *  bag, or since a short load waits for the rest, as a miner's cart
     *  does; otherwise they land at once, as a crate takes a bag.
     *  @defaultValue false */
    isCarriedByRate?: boolean;
    /** Whether a job that claims reads and claims its next batch only as
     *  the one before lands, not as that one's labour ends, so the next
     *  batch's size reads the outlet's room that landing leaves, as a
     *  miner's load, cut to the crate's room, does.
     *  @defaultValue false, the next claimed as this one's labour ends */
    isClaimedAtLanding?: boolean;
    /** Whether its labour ends with the batch stacked, so the stations'
     *  waits it reads after the labour overlap it in live play, as a round
     *  from empty stations does: a batch ready by a span's end lands there
     *  rather than at the villager's next shift. A batch that waits at its
     *  station for the villager, as the baker's in her oven, waits on.
     *  @defaultValue false */
    isStackedByLabour?: boolean;
    /** The seconds its station waits after each landing before the next,
     *  such as the till's between two sales, on elapsed time, so a wait
     *  runs on through a break. A job that sets it works at its station
     *  until each landing: a batch's labour starts at the last, and the
     *  batch lands no sooner than this long after it, or after a run's
     *  start, since live play may have landed one just before it. Its
     *  rate then holds only the labour before its landing, such as the
     *  walk for a tray, which runs through the wait.
     *  @defaultValue none: the labour runs on while a batch waits */
    stationWaitSeconds?: number;
    /** The place a round of a job with no crate first walks to on
     *  `land`, which its walk back from its post after a wait measures,
     *  such as the store for a hand who carries nothing.
     *  @defaultValue the station the standing villager walks to next */
    findFirstStation?(land: JobLand): Readonly<Position> | null;
    /** The first walk the labour of the batch `readRate` last read on
     *  `land` counts, such as from the crate to the oven for a bake of the
     *  flour its villager carries. A leaving's cursor walks the villager to
     *  its end from where it stands instead.
     *  @defaultValue none: the batch starts at its work */
    readStartWalk?(land: JobLand): Readonly<StartWalk> | null;
    /** Where the round `readRate` last read on `land` starts, whose labour
     *  counts the walk there from the villager's post: a leaving's cursor
     *  adds what the walk from where it stands runs past that.
     *  @defaultValue none: a round starts wherever its villager stands */
    readRoundPlace?(land: JobLand): Readonly<Position> | null;
    /** The seconds each part of a batch that lands in parts takes in its
     *  station, such as a bake's, its villager's work for the part aside.
     *  @defaultValue none: each part's wait is its station's alone */
    partStationSeconds?: number;
    /** How its villager collects a part of a batch that lands in parts on
     *  `land`, which comes ready `chainSeconds` after the part before it
     *  lands, or Infinity for the first.
     *  @defaultValue none: it waits at its post */
    readPartCollection?(
        land: JobLand,
        chainSeconds: number,
    ): Readonly<PartCollection> | null;
    /** The crate's units a batch already under way on `land` will
     *  fill, which a run through skipped time leaves free for it, such as
     *  the baker's batch in her oven: she takes it out first, as live play
     *  does.
     *  @defaultValue none */
    readReservedRoom?(land: JobLand): number;
    /** The seconds from the run's start until the batch
     *  `readReservedRoom` counts comes ready, such as the bake left of the
     *  baker's batch in her oven, or null where the land cannot say.
     *  @defaultValue null: the next batch's whole wait */
    readReservedSeconds?(land: JobLand): number | null;
    /** The batch of the villager's own a station holds on `land`, ready
     *  or working, which live play's villager collects before the next,
     *  such as Hazel's loaves in her oven; null for none. A run lands it,
     *  as `takeUnderWay` says.
     *  @defaultValue none: the run leaves it for live play */
    readUnderWay?(land: JobLand): Readonly<UnderWayBatch> | null;
    /** Takes the batch `readUnderWay` read off its station as it lands,
     *  the villager's wage kept, with the goods its villager fetched while
     *  it stood there, such as the mill's flour.
     *  @defaultValue none */
    takeUnderWay?(
        step: AuthoritativeStep,
        land: JobLand,
        options: TakeUnderWayOptions,
    ): void;
    /** Holds the batch `readUnderWay` read in its station on `land`, as a
     *  return ends before the run lands it, such as Hazel's bake while she
     *  fetches the mill's flour, so live play lands it about when the run
     *  would. Called for a batch with a `trip`. Whether it held it: one it
     *  does not hold lands at the return where it is ready.
     *  @defaultValue none: a ready one lands at the return */
    holdUnderWay?(
        step: AuthoritativeStep,
        land: StandingJobLand,
        options: HoldUnderWayOptions,
    ): boolean;
    /** Leaves its stations on `land` as the last batch a run landed left
     *  them, such as each tree felled to a stump, its wait running from
     *  the landing, so a station the run credited stands worked rather
     *  than ready for live play to work again. Called once, on the
     *  standing scene, as a run's last span ends, where a batch landed
     *  since the leaving.
     *  @defaultValue none: its stations stand as the land's timers leave
     *  them */
    leaveStations?(
        step: AuthoritativeStep,
        land: StandingJobLand,
        options: LeaveStationsOptions,
    ): void;
    /** Writes the batch a run that ends on the standing scene has under
     *  way back into its station, where the batch is in it by then, such
     *  as a bake with seconds left in its oven, held by the job, so live
     *  play takes it out at the bake's end rather than starting it again.
     *  Whether it wrote it: a batch not in its station yet hands its claim
     *  back to the villager's bag.
     *  @defaultValue none: every batch under way hands its claim back */
    leaveUnderWay?(
        step: AuthoritativeStep,
        land: StandingJobLand,
        options: LeaveUnderWayOptions,
    ): boolean;
    /** Leaves with its villager and on its stations the goods of the
     *  round's parts from `partIndex` on, as a run that ends on the
     *  standing scene finds them not yet in their station, such as the
     *  flour and wheat of Hazel's later bakes, so live play goes on with
     *  the round and lands none of them sooner than the run would. It is
     *  asked after `leaveUnderWay` has put the part before in.
     *  @defaultValue none: live play starts the round again */
    leaveRoundGoods?(
        step: AuthoritativeStep,
        land: StandingJobLand,
        options: LeaveRoundGoodsOptions,
    ): void;
}

/** What `JobKind.readStartWalk` reads: a walk's two ends. */
export type StartWalk = Pick<WalkOptions, "from" | "to">;

/** What `JobKind.takeUnderWay` takes: whether the villager made the
 *  batch's `trip` before it. */
export interface TakeUnderWayOptions {
    isTripTaken: boolean;
}

/** What `JobKind.holdUnderWay` takes, in seconds from the run's start: the
 *  span's end, whether it is outside the villager's hours, when the run
 *  lands the batch, and when the villager sets off on its `trip`, or null
 *  where their hours give them none before the batch is ready. */
export interface HoldUnderWayOptions {
    endSeconds: number;
    isOffHours: boolean;
    landSeconds: number;
    tripFromSeconds: number | null;
}

/** What `JobKind.leaveRoundGoods` takes: each part of the round, the first
 *  of them not in its station yet, and the seconds from the span's end
 *  until the run had that one ready. */
export interface LeaveRoundGoodsOptions {
    landings: readonly Readonly<JobLanding>[];
    partIndex: number;
    readyInSeconds: number;
}

/** What `JobKind.leaveUnderWay` takes: what the batch claimed, the units
 *  of the job's good it lands, those of the part it waits on where it
 *  lands in parts,
 *  the seconds from the span's end until the run had it ready and until
 *  it had it landed, and the job's landing for a batch of its own that the
 *  run took out of the station before this one went in. */
export interface LeaveUnderWayOptions {
    claimed: Readonly<Partial<Record<FarmItem, number>>>;
    units: number;
    readyInSeconds: number;
    landInSeconds: number;
    /** The seconds until a batch in one part goes into its station, below 0
     *  for one in it. */
    putInSeconds: number;
    /** Whether the run lands in parts, as a return's does, rather than each
     *  round whole, as a night's does. */
    isInParts: boolean;
    /** Lands what fits of `count` of `item` in the job's outlet, the room
     *  the run kept for the station's batch included, counted in the run;
     *  the count landed. */
    stack: (item: FarmItem, count: number) => number;
}

/** What `JobKind.readRate` takes: whether its round is the run's first
 *  over its stations, which starts from what they held as the run began,
 *  a crop or a tree of the job's growing landing as it grows, rather than
 *  from empty stations, as each round after does, and when the batch before
 *  it lands.
 *  @defaultValue a round from empty stations */
export interface RateOptions {
    seeded: boolean;
    /** For the next batch's pace while one of goods in hand, or the one its
     *  station held as the run began, still waits there: the seconds from
     *  the next one's labour's start until that one lands.
     *  @defaultValue no batch waits */
    landsInSeconds?: number;
    /** Whether the run lands in parts, as a return's does, rather than each
     *  round whole, as a night's does.
     *  @defaultValue `true` */
    isInParts?: boolean;
}

/** What `JobKind.readPartCollection` reads, as `placeBatch` takes them:
 *  the rest of the order the villager is on as the part comes ready, and
 *  the labour from its collection to its landing. */
export interface PartCollection {
    orderSeconds: number;
    landingSeconds: number;
}

/** What `JobKind.leaveStations` takes: the game second the run's last
 *  landing that worked its stations came at, and the units its stations
 *  gave. */
export interface LeaveStationsOptions {
    atSeconds: number;
    units: number;
}

/** An order beside a batch under way, such as Hazel's for the mill's flour
 *  while her bake is in the oven: the soonest second it stands ready, on
 *  the batch's clock, and the seconds from its start until its villager is
 *  at the batch's station. */
export interface UnderWayTrip {
    fromSeconds: number;
    seconds: number;
}

/** What `JobKind.readUnderWay` reads: where its station stands, the
 *  seconds until it is ready from where the land stands, a map the player
 *  left at its leaving, the labour from its collection to its landing, and
 *  the units of the job's good it lands. */
export interface UnderWayBatch {
    place: Readonly<Position>;
    readySeconds: number;
    labourSeconds: number;
    longestStepSeconds: number;
    units: number;
    /** The order that takes its villager away before it is ready, which a
     *  run that lands in parts waits for, or null for none.
     *  @defaultValue none */
    trip?: Readonly<UnderWayTrip> | null;
    /** The soonest second a batch of goods in hand starts after it. */
    nextFromSeconds: number;
}

//  Stardew Valley ends a day by each object's rule and idle games pay the
//  time away by rate; Anno and The Settlers never skip time, so their
//  workers' goods come as fast seen or unseen. Stepping this game's own
//  systems through a night costs a phone minutes, so a
//  job's run counts batches by a rate, which a test holds at or under the
//  same seconds of live play, and the land the job holds ages by its own
//  timers, as the player's land does.
/** A job's pace through skipped time, from a start with every station
 *  empty: the seconds of a batch's labour, its villager's acts and walks,
 *  which wait for the villager's shifts, then the seconds its stations
 *  take to ready it, a crop's growth or a bake, which run on elapsed time,
 *  and what each batch stacks after the wage. A good may come in a share
 *  of a unit, such as a fell's mean wood: the run stacks the whole units
 *  of its running sum. Its longest single step, a walk and the act at its
 *  end, is the labour a shift's end lets finish past it, as live play
 *  finishes the act under way. */
export interface JobRate {
    labourSeconds: number;
    readySeconds: number;
    longestStepSeconds: number;
    batchGoods: Partial<Record<FarmItem, number>>;
    /** The second on its land's clock its labour starts no earlier than,
     *  such as a miner's first source back from growing. A run that
     *  places the batch keeps the bound as its own labour's start, which
     *  its saved cursor holds.
     *  @defaultValue none */
    startsAtSeconds?: number;
    /** The units of the batch its stations give, such as the ore a
     *  miner's load mines beside what her cart already held, which its
     *  landing leaves those stations worked for; 0 for a batch of goods
     *  in hand, such as a bake from flour.
     *  @defaultValue every unit of the batch */
    stationUnits?: number;
    /** How a batch of one good lands in parts, the first ready first,
     *  which a settle and an arrival land each on its own. A night lands
     *  the batch whole.
     *  @defaultValue the batch whole */
    landings?: readonly JobLanding[];
    /** The share of `labourSeconds` before a batch started with none
     *  under way goes into its station, such as the baker's fetch from
     *  the larder. Batch on batch she gathers while the one before bakes,
     *  so only a run's start from idle reads it, and a run's cursor keeps
     *  none.
     *  @defaultValue the labour whole */
    fillSeconds?: number;
    /** The labour from such a batch's ready to its landing, such as the
     *  baker's take-out and her carry to the crate, read as
     *  `fillSeconds` is.
     *  @defaultValue `0` */
    landingSeconds?: number;
}

/** A part of a job's batch: its units, and the seconds before the whole
 *  batch that its stations ready it, each collection aside, so the
 *  difference between two parts is the seconds from the first's landing
 *  to the second's ready. */
export interface JobLanding {
    units: number;
    earlierSeconds: number;
}

/** `rate` as a record of its own, apart from the one a read writes in
 *  place. */
export const copyRate = ({ landings, ...rate }: JobRate) => ({
    ...rate,
    batchGoods: { ...rate.batchGoods },
    //  A rate that lands whole keeps no `landings` key, since a save
    //  refuses one that holds undefined.
    ...(landings && { landings: landings.map((landing) => ({ ...landing })) }),
});

/** `rate` where it makes something of `goods`, the goods its job stacks:
 *  a finite labour and wait of none or more, one of them taking time, each
 *  good a finite count of none or more, and a whole unit at least of one
 *  of them in each batch, so the crate's room bounds a run; otherwise
 *  null. Every job's `readRate` returns through it, so the run never meets
 *  a pace that cannot land. */
export function findProductiveRate(
    rate: JobRate,
    goods: readonly FarmItem[],
): JobRate | null {
    const { labourSeconds, readySeconds, longestStepSeconds, batchGoods } =
        rate;
    if (!Number.isFinite(labourSeconds) || labourSeconds < 0) return null;
    if (!Number.isFinite(longestStepSeconds) || longestStepSeconds < 0)
        return null;
    if (!Number.isFinite(readySeconds) || readySeconds < 0) return null;
    if (labourSeconds + readySeconds <= 0) return null;
    for (const item in batchGoods)
        if (!goods.some((good) => good === item)) return null;
    let isLanding = false;
    for (const item of goods) {
        const count = batchGoods[item] ?? 0;
        if (!Number.isFinite(count) || count < 0) return null;
        if (count >= 1) isLanding = true;
    }
    return isLanding ? rate : null;
}

const crates = createQuery(JobCrateTrait);

/** `job`'s crate, or undefined where none stands. */
export const findJobCrate = (world: World, job: VillagerJob) =>
    findEntity(world, crates, (crate) => crate.get(JobCrateTrait)?.job === job);

/** The units of every good in `crate`. */
export function countCrateGoods(crate: Entity) {
    let units = 0;
    for (const count of Object.values(crate.get(JobCrateTrait)?.goods ?? {}))
        units += count ?? 0;
    return units;
}

/** The units `crate` on `world` has room for under `room`, its first
 *  room as the cooper's crates raise it: none where it is full. */
export const readCrateRoom = (
    world: World,
    crate: Entity | undefined,
    room: number,
) =>
    crate
        ? Math.max(0, readCrateRules(world, room) - countCrateGoods(crate))
        : 0;

/** Moves as much of `item` as `villager` carries and `crate` has room
 *  for under `room` into the crate; the count moved. */
export function stackInCrate(
    step: AuthoritativeStep,
    crate: Entity,
    villager: Entity,
    { item, room }: { item: FarmItem; room: number },
) {
    const count = Math.min(
        countItem(villager, item),
        readCrateRoom(step.world, crate, room),
    );
    if (count <= 0) return 0;
    removeItem(step, villager, { item, count });
    addCrateGoods(step, crate, { [item]: count });
    emitEvent(step, GoodsStackedEvent, { item, count }, { entity: crate });
    return count;
}

/** Adds `goods` to what `crate` holds. */
export function addCrateGoods(
    step: AuthoritativeStep,
    crate: Entity,
    goods: Partial<Record<FarmItem, number>>,
) {
    const record = crate.get(JobCrateTrait);
    if (!record) return;
    const next = { ...record.goods };
    for (const [item, count] of Object.entries(goods) as [FarmItem, number][])
        next[item] = (next[item] ?? 0) + count;
    setTrait(step, crate, JobCrateTrait, { goods: next });
}

/** Takes up to `count` of `item` out of `crate`, as much as it holds;
 *  the count taken, which the caller puts where it goes. */
export function takeCrateGoods(
    step: AuthoritativeStep,
    crate: Entity,
    { item, count }: Pick<OutletLandOptions, "item" | "count">,
) {
    const goods = { ...crate.get(JobCrateTrait)?.goods };
    const taken = takeGoods(goods, { item, count });
    if (taken <= 0) return 0;
    setTrait(step, crate, JobCrateTrait, { goods });
    return taken;
}

/** What `workCrate` takes: the goods a job stacks, and its crate's room. */
export interface WorkCrateOptions {
    goods: readonly FarmItem[];
    room: number;
}

/** Stacks every good `villager` carries of `goods` into the crate while
 *  it has `room`, playing the hand-over; whether it stacked any. */
export function workCrate(
    step: AuthoritativeStep,
    crate: Entity,
    villager: Entity,
    { goods, room }: WorkCrateOptions,
) {
    let stacked = 0;
    for (const item of goods)
        stacked += stackInCrate(step, crate, villager, { item, room });
    if (stacked > 0) playFieldAct(step, villager, crate, FieldAct.HandOver);
    return stacked > 0;
}

/** Whether `villager` carries any good `kind` stacks. */
export const isCarryingGoods = (
    villager: Entity,
    kind: Pick<JobKind, "goods">,
) => kind.goods.some((item) => countItem(villager, item) > 0);

/** Metres east of a plot's edge a villager stands, on its path side, and
 *  metres in from its south edge: by its near corner, in front of the
 *  crop from the camera and clear of where the farmer stands to press
 *  the plot, beside the middle of its east edge. */
const standOut = 0.7;
const standIn = 0.5;

/** A plot's size: its columns and rows of soil, a metre each. */
export interface PlotSize {
    columns: number;
    rows: number;
}

/** Where a villager stands to work a plot of `size` whose middle stands
 *  at `at`: beside its east edge, the path's side, by its south corner. */
export const placePlotStand = (
    [x, y, z]: Readonly<Position>,
    { columns, rows }: PlotSize,
): [number, number, number] => [
    x + columns / 2 + standOut,
    y,
    z + rows / 2 - standIn,
];

/** Where a villager stands to work `plot`, as `placePlotStand` places
 *  it. */
export function findPlotStand(plot: Entity): [number, number, number] | null {
    const at = plot.get(TransformTrait)?.position;
    const size = plot.get(PlotTrait);
    if (!at || !size) return null;
    return placePlotStand([at.x, at.y, at.z], size);
}

/** Whether `character` carries a full can: a villager while their job
 *  waters a plot, whose strides drip. */
export const isCarryingWater = (character: Entity) =>
    character.has(VillagerJobTrait) &&
    character.get(OrderTrait)?.stage === JobStage.Plot;

/** What `findNearestStation` takes: the stations to walk, and whether one
 *  has a step for the villager. */
export interface NearestStationOptions {
    query: Query;
    hasWork: (station: Entity, villager: Entity) => boolean;
}

//  The walk below's scratch, written in place by each read.
const nearest = {
    world: null as World | null,
    villager: null as Entity | null,
    hasWork: null as NearestStationOptions["hasWork"] | null,
    x: 0,
    z: 0,
    distance: Infinity,
    station: null as Entity | null,
};

/** Takes `station` as the nearest so far where it has a step for the
 *  villager, no order names it, and it lies nearer than the last. */
function readNearerStation(_traits: unknown, station: Entity) {
    const { world, villager, hasWork } = nearest;
    const position = station.get(TransformTrait)?.position;
    if (!world || !villager || !hasWork || !position) return;
    if (!hasWork(station, villager) || isTended(world, station)) return;
    const dx = position.x - nearest.x;
    const dz = position.z - nearest.z;
    //  Compared squared, so no root differs between engines.
    const distance = dx * dx + dz * dz;
    if (distance >= nearest.distance) return;
    nearest.distance = distance;
    nearest.station = station;
}

/** The station of `query` nearest `villager` that has a step for them
 *  and no order names, or null. */
export function findNearestStation(
    world: World,
    villager: Entity,
    { query, hasWork }: NearestStationOptions,
) {
    const at = villager.get(TransformTrait)?.position;
    if (!at) return null;
    nearest.world = world;
    nearest.villager = villager;
    nearest.hasWork = hasWork;
    nearest.x = at.x;
    nearest.z = at.z;
    nearest.distance = Infinity;
    nearest.station = null;
    readEach(world, query, readNearerStation);
    const station = nearest.station;
    nearest.world = null;
    nearest.villager = null;
    nearest.hasWork = null;
    nearest.station = null;
    return station;
}

/** What a job's plot work takes: the job, the crop its sowing plants on
 *  a plot, and whether its villager has room for a harvest now. */
export interface PlotJobRules {
    job: VillagerJob;
    readCrop(world: World, plot: Entity): FarmCrop;
    isHarvestDue(villager: Entity): boolean;
}

/** Whether `plot` has a step of `rules`' job for `villager` now: a
 *  tilling, a sowing, a watering of the job's crop, or its harvest while
 *  the villager has room for it. A crop the player sowed is the
 *  player's. */
export function hasPlotWork(
    plot: Entity,
    villager: Entity,
    rules: PlotJobRules,
) {
    if (isTillable(plot) || plot.has(PlotMachine.is.tilled)) return true;
    if (plot.get(JobHeldTrait)?.job !== rules.job) return false;
    if (plot.has(PlotMachine.is.ripe)) return rules.isHarvestDue(villager);
    return isThirsty(plot);
}

/** Does `plot`'s next step of `rules`' job with `villager`'s body, and
 *  whether it did one. */
export function tendPlot(
    step: AuthoritativeStep,
    plot: Entity,
    villager: Entity,
    rules: PlotJobRules,
) {
    if (!hasPlotWork(plot, villager, rules)) return false;
    if (isTillable(plot)) tillPlot(step, plot, villager);
    else if (plot.has(PlotMachine.is.tilled)) {
        sowPlot(step, plot, {
            by: villager,
            crop: rules.readCrop(step.world, plot),
        });
        addOrSetTrait(step, plot, JobHeldTrait, { job: rules.job });
    } else if (plot.has(PlotMachine.is.ripe)) {
        cutPlot(step, plot, { by: villager, into: villager });
        removeTrait(step, plot, JobHeldTrait);
    } else waterPlot(step, plot, villager);
    return true;
}

/** Where `station` stands, which a villager walks to itself, such as a
 *  crate or a workshop: its position, or null. */
export function findStationPlace(
    station: Entity | undefined,
): Readonly<Position> | null {
    const at = station?.get(TransformTrait)?.position;
    return at ? [at.x, at.y, at.z] : null;
}

/** Metres a second a villager walks at the job, a stroll beside the
 *  farmer's run. */
export const villagerWalkSpeed = 1.6;

/** The fewest slots a job villager's bag holds, whatever goods the job
 *  carries. */
export const minBagSlots = 3;

/** What `measureWalkSeconds` takes: the walker's speed in metres a
 *  second, and the walk's two ends. */
export interface WalkOptions {
    speed: number;
    from: Readonly<Position>;
    to: Readonly<Position>;
}

//  Anno caches the road distance between two buildings and measures it
//  again when a road changes. A kept map stands no scene and no navmesh,
//  so each map's routes between the places its runs walk are measured
//  once, by test/farm/walkRoutes.test.tsx, which fails when a map moves
//  one. A standing map reads them too, so a night there and a settle of
//  a kept map count one walk the same.
// ponytail: measured with every job's building standing and the locked
// plots no job needs fenced, which only lengthens a route; a walk from
// where a villager happens to stand stays straight. Reading the routes
// from the map's navmesh as the player leaves would lift both.
/** A route table as the two season files hold it: each map's walks by
 *  their two ends' place keys, and the metres of each. */
type RouteTable = Record<string, Record<string, number>>;

/** The metres of each walk in `table` whose route runs past its straight
 *  line by more than the navmesh's snap, by its two ends' place keys in
 *  the order walked. */
function readRouteMetres(table: RouteTable) {
    const metres = new Map<string, number>();
    for (const legs of Object.values(table))
        for (const [leg, length] of Object.entries(legs))
            metres.set(leg, length);
    return metres;
}

//  The Christmas season stands solid pines and presents that bend some
//  routes, so each state of the season keeps its own table.
/** Each walk's metres out of the season and in it. */
const routeMetres = {
    plain: readRouteMetres(walkRoutes),
    christmas: readRouteMetres(christmasWalkRoutes),
};

/** Seconds a villager walking at `speed` takes from `from` to `to`, which
 *  a run reads for each walk its villager takes: along the map's route
 *  where `walkRoutes.json`, or `walkRoutesChristmas.json` in the season,
 *  keeps one, else in a straight line. Infinity
 *  for a villager with no walking speed, who works nothing through a
 *  run. */
export function measureWalkSeconds({ speed, from, to }: WalkOptions) {
    if (speed <= 0) return Infinity;
    const leg = `${readPlaceKey(from[0], from[2])} ${readPlaceKey(to[0], to[2])}`;
    return (
        ((readIsChristmas() ? routeMetres.christmas : routeMetres.plain).get(
            leg,
        ) ?? measureLength(to[0] - from[0], to[2] - from[2])) / speed
    );
}

/** The seconds of a walk from `from` to `to` and of the walk back, each
 *  as `measureWalkSeconds` reads it: a route and its way back can run
 *  apart. */
export const measureWalkWays = (options: WalkOptions) =>
    [
        measureWalkSeconds(options),
        measureWalkSeconds({ ...options, from: options.to, to: options.from }),
    ] as const;

/** Seconds a villager's acts take through one round of a plot: the
 *  tilling, the sowing and the cutting, and three pours where no
 *  sprinkler waters each stage as it begins. */
//  ponytail: a dawn sprinkler waters at most one stage of a round, which
//  this counts as none; count the stages that begin in its hour if the
//  dawn timing is chosen.
export const readPlotActSeconds = (isSprinkled: boolean) =>
    measureFieldAct(FieldAct.Till).seconds +
    2 * measureFieldAct(FieldAct.Stoop).seconds +
    (isSprinkled && sprinklerTiming === SprinklerTiming.StageStart
        ? 0
        : 3 * measureFieldAct(FieldAct.Pour).seconds);

/** Seconds the longest single act at a plot or a station takes a
 *  villager. */
export const longestFieldActSeconds = Math.max(
    measureFieldAct(FieldAct.Till).seconds,
    measureFieldAct(FieldAct.Stoop).seconds,
    measureFieldAct(FieldAct.Pour).seconds,
    measureFieldAct(FieldAct.HandOver).seconds,
);

/** Seconds one round of a plot of `crop` takes a villager by night: its
 *  stages, each sped by a watering, and the tilling, the sowing, three
 *  pours and the cutting. */
export const measurePlotRoundSeconds = (crop: FarmCrop, isSprinkled = false) =>
    Object.values(farmCrops[crop].growSeconds).reduce(
        (sum, seconds) => sum + seconds * (1 - wateringRules.share),
        0,
    ) + readPlotActSeconds(isSprinkled);

/** Metres east and south of each job's crate a villager stands to stack
 *  it: beside its box, which the navmesh cuts out, and clear of its south
 *  side, where the player stands to take the goods; a job that sells has
 *  no crate. Hazel's loaves come
 *  from the bakery west of her crate, and the woodlot's crate has trees
 *  to its east, so both stands are west of their crates. */
const crateStandOffsets: Partial<
    Record<VillagerJob, readonly [number, number]>
> = {
    [VillagerJob.Farm]: [-1.1, 0],
    [VillagerJob.Fields]: [1.1, 0],
    [VillagerJob.Woodlot]: [-1.1, 0],
    [VillagerJob.Bakery]: [1.1, 0],
    //  The workings' crate stands against the tunnel's south wall, so
    //  Isla tips her load from the lane north of it.
    [VillagerJob.Mine]: [0, -1.1],
};

/** Metres east and south of the larder a villager stands to fill it:
 *  south-west of it, since the bakery's crate stands east of it and the
 *  player stands before it. */
const larderStandOffset = [-1, 1] as const;

/** Where a villager stands to stack a crate or fill the larder: beside
 *  its box rather than at its middle, which stands inside the box the
 *  navmesh cuts out, so a walk to the middle stops short of it. */
export function findBoxStand(station: Entity): [number, number, number] | null {
    const at = station.get(TransformTrait)?.position;
    if (!at) return null;
    const job = station.get(JobCrateTrait)?.job;
    const [east, south] = (job && crateStandOffsets[job]) || larderStandOffset;
    return [at.x + east, at.y, at.z + south];
}

/** Metres west of a workshop's press point a villager stands to work
 *  it: off the point, where the player stands to press the workshop, so
 *  a press there finds the workshop and not the villager. West, since
 *  the bakeries' crate and larder stand east of their doors. */
const workshopStandOut = 1.4;

/** Where a villager stands to work a workshop whose press point stands
 *  at `at`: west of it. */
export const placeWorkshopStand = ([x, y, z]: Readonly<Position>): [
    number,
    number,
    number,
] => [x - workshopStandOut, y, z];

/** Where a villager stands to work `workshop`, as `placeWorkshopStand`
 *  places it. */
export function findWorkshopStand(
    workshop: Entity,
): [number, number, number] | null {
    const at = workshop.get(TransformTrait)?.position;
    return at ? placeWorkshopStand([at.x, at.y, at.z]) : null;
}

/** Metres east of a woodlot tree's trunk a villager stands to plant or
 *  swing: clear of its collider, in the aisle between the lot's columns. */
const treeStandOut = 1;

/** Where a villager stands to work a woodlot spot whose trunk stands at
 *  `at`: east of it. */
export const placeTreeStand = ([x, y, z]: Readonly<Position>): [
    number,
    number,
    number,
] => [x + treeStandOut, y, z];

/** Where a villager stands to work a woodlot `spot`, as `placeTreeStand`
 *  places it. */
export function findTreeStand(spot: Entity): [number, number, number] | null {
    const at = spot.get(TransformTrait)?.position;
    return at ? placeTreeStand([at.x, at.y, at.z]) : null;
}
