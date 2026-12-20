import {
    addTrait,
    createQuery,
    findEntity,
    MachinePausedTrait,
    MovementTrait,
    Not,
    readEach,
    readGameSeconds,
    removeTrait,
    setTrait,
    TransformTrait,
    type AuthoritativeStep,
    type Entity,
    type Position,
    type Query,
    type World,
    writeStateTags,
} from "@spawnite/engine/core";
import {
    addItem,
    countItem,
    countItemSpace,
    removeItem,
} from "@spawnite/engine/inventory";
import {
    advanceGatherable,
    findWorkshopGood,
    GatherableMachine,
    GatherableTrait,
    VillagerTrait,
    type GatherableState,
    WorkshopMachine,
    WorkshopTrait,
    type WorkshopGood,
} from "../kits/diorama-village";
import { CropChoice, FarmCrop, farmCrops } from "./crops";
import { itemMaxStack, takeGoods, type FarmItem } from "./items";
import { readJobLayout, type JobLayout } from "./jobLayouts";
import {
    addCrateGoods,
    findJobCrate,
    takeCrateGoods,
    findPlotStand,
    findStationPlace,
    findTreeStand,
    JobCrateTrait,
    JobHeldTrait,
    JobTrait,
    placePlotStand,
    placeTreeStand,
    VillagerJobTrait,
    villagerWalkSpeed,
    type VillagerJob,
} from "./jobs";
import { readKeptMap, writeKeptJob, writeKeptMap } from "./keptLand";
import { findLarder, LarderKind, LarderTrait, takeFromLarder } from "./larder";
import { FarmMap, FarmMapTrait, LeftMapTrait } from "./maps";
import {
    isPlanted,
    isPlantedState,
    measureCropLeftSeconds,
    PlotCropChoiceTrait,
    PlotMachine,
    PlotTrait,
    WateredTrait,
} from "./plot";
import { findNodeSpot, isGeodeKey } from "./mineInside";
import { readPinnedItems } from "./requests";
import {
    addShipLoad,
    BerthTrait,
    findQuay,
    isQuayBuilt,
    payShipLoad,
    QuayTrait,
    quayRules,
    readQuayClockAt,
    readSettledQuay,
    settleQuay,
    type QuayRecord,
    type ShipLoadOptions,
} from "./quay";
import { readFarmHours } from "./farmHours";
import type { KeptJob, KeptMapLand } from "./save";
import { AwaySaleOutlet, countUp, tallyAwaySale } from "./tally";
import { findTill, TillTrait } from "./till";
import { readPlaceKey } from "./villagePatches";
import { measureTreeLeftSeconds } from "./woodlot";
import { farmWorkshops, findWorkshop } from "./workshops";

//  Unity's and Unreal's gameplay code reads a level through its actors, and
//  Anno's production reads a building's record whether its island is drawn
//  or not. A job's run through skipped time reads one map's land through
//  this port, so a map whose scene stands and a map the player left kept
//  run one set of rules: the standing map's backing reads its entities,
//  and a kept map's reads its record in the land save. What is game-wide,
//  the upgrades, the calendar, the clock, the wallet and the tally, lives
//  on the world for every map, so a run reads it from `world`.
//  ponytail: the quay's ship, its wants and the run's span are read from
//  the world, so only a standing harbour runs its two jobs: a kept
//  harbour has no record backing, and asking for one throws. Its quay as
//  a record, run on the closed time's timeline, lifts it.

/** One plot as a run reads it: where its villager stands to work it, its
 *  size, and what grows in it and whose it is. */
export interface LandPlot {
    stand: Readonly<Position>;
    columns: number;
    rows: number;
    isWild: boolean;
    isPlanted: boolean;
    /** The units of its crop's item its harvest gives while it stands
     *  ripe and stood ripe as the run began, as `setReadyAtStart` holds
     *  it, or 0. */
    ripeYield: number;
    /** The job whose crop it holds, or null for none or the player's. */
    heldBy: VillagerJob | null;
    /** The crop its sign sets its villager to sow, or Auto. */
    choice: CropChoice;
    /** The crop in it, and the cells sown, while it is planted. */
    crop: FarmCrop;
    planted: number;
    /** The game second its crop stands ripe by its own timers, where it
     *  grew as the run began, or null for none growing then: a crop ripe
     *  then counts in `ripeYield`. */
    grownAtSeconds: number | null;
}

/** One woodlot spot as a run reads it: where its villager stands to work
 *  it, and its tree. */
export interface LandSpot {
    /** The place key the land save keeps it under. */
    at: string;
    stand: Readonly<Position>;
    isEmpty: boolean;
    /** Whether it stands spent: a planted tree's stump. */
    isDepleted: boolean;
    heldBy: VillagerJob | null;
    /** The game second its tree stands whole by its own timers, where it
     *  grew or stood whole as the run began, or null for no tree then. */
    grownAtSeconds: number | null;
}

/** One of the mine inside's nodes as a run reads it: its spot's id,
 *  whether it stands whole, whether swings have been taken at it, and
 *  the job whose source it is, or null for none or the player's. */
export interface LandSource {
    id: string;
    isWhole: boolean;
    isStarted: boolean;
    heldBy: VillagerJob | null;
    /** Its state, and the game second its state's wait began as the land
     *  last read it, null where it has none, so a run reads when it
     *  stands whole again. */
    state: GatherableState;
    waitStartAtSeconds: number | null;
}

/** A workshop as a run reads it: where it stands and its batch. */
export interface LandWorkshop {
    place: Readonly<Position>;
    isUnbuilt: boolean;
    /** Whether its machine stands paused, which only a standing map's
     *  play does. */
    isPaused: boolean;
    isWorking: boolean;
    isReady: boolean;
    /** The job whose batch it holds, or null for none or the player's. */
    heldBy: VillagerJob | null;
    /** The good its batch makes by name, "" for the recipe's own. */
    good: string;
    units: number;
    /** Seconds its batch has worked, while it works, or null. */
    waitedSeconds: number | null;
    /** Seconds its batch had left to work as the run's span began, or as
     *  the land stands outside a run, or null where none worked then. */
    leftSeconds: number | null;
    /** Whether its batch stood ready as the run began: as `isReady`, but
     *  on a standing map whose own timers ran first, as `setReadyAtStart`
     *  held it. */
    wasReady: boolean;
}

/** The stations whose batch or crop stood ready as a run's span began,
 *  by the place key the land save keeps them under, read before the
 *  land's own timers ran it on, as a night and a walk home run them
 *  before the jobs. */
export interface ReadyAtStart {
    places: ReadonlySet<string>;
    /** Each working workshop's seconds worked, by its place key. A night
     *  reads them before the kit runs the waits on, and a load from the
     *  record as the leaving kept them. */
    waited: ReadonlyMap<string, number>;
    /** The seconds each growing plot's crop and each woodlot tree had
     *  left to stand ripe or whole, by its place key, read as `waited`
     *  is. */
    growLeft: ReadonlyMap<string, number>;
}

/** A job's villager as a run reads them: the key that seeds their hours,
 *  where they stand on a standing map, their home and their walking
 *  speed. */
export interface LandVillager {
    key: string | undefined;
    at: Readonly<Position> | null;
    home: Readonly<Position> | null;
    speed: number;
    isWorking: boolean;
}

/** What `addShipLoad` takes: the goods loaded, the loader's wage in
 *  coins and whose wallet the pay goes to. */
export type LandShipLoadOptions = Omit<ShipLoadOptions, "by">;

/** What `takeLarderGoods` and `addBagGoods` take: the good and its
 *  count. */
export interface LandGoodsOptions {
    item: FarmItem;
    count: number;
}

/** One map's land as a job's run through skipped time reads and writes
 *  it. Each read returns null or undefined where the map has no such
 *  station. */
/** Where a run of skipped time began: its game second and farm hour, and
 *  the day's length that turns its seconds into hours. */
export interface LandClockOrigin {
    seconds: number;
    hours: number;
    daySeconds: number;
}

/** A land's clock: the world's now outside a run, else the run's origin
 *  moved to the event it stands at. */
function createLandClock(world: World) {
    let origin: LandClockOrigin | null = null;
    let atSeconds = 0;
    let atHours = 0;
    return {
        readNowSeconds: () =>
            origin ? origin.seconds + atSeconds : readGameSeconds(world),
        readNowHours: () => (origin ? atHours : readFarmHours(world)),
        /** The game second the run's span began, or now outside one. */
        readStartSeconds: () =>
            origin ? origin.seconds : readGameSeconds(world),
        readRunSeconds: (hours: number) =>
            origin
                ? ((hours - origin.hours) * origin.daySeconds) / 24
                : Infinity,
        startClock: (next: LandClockOrigin | null) => {
            origin = next;
            atSeconds = 0;
            atHours = next?.hours ?? 0;
        },
        moveClock: (seconds: number, hours?: number) => {
            atSeconds = seconds;
            atHours =
                hours ??
                (origin
                    ? origin.hours + (seconds * 24) / origin.daySeconds
                    : 0);
        },
    };
}

/** What a run reads and writes of a map's land on either backing. */
interface SharedJobLand {
    /** The world, for what is game-wide. */
    readonly world: World;
    readonly map: FarmMap;
    findCratePlace(job: VillagerJob): Readonly<Position> | null;
    /** `job`'s crate's goods, or null where no crate stands. */
    readCrateGoods(
        job: VillagerJob,
    ): Readonly<Partial<Record<FarmItem, number>>> | null;
    addCrateGoods(
        step: AuthoritativeStep,
        job: VillagerJob,
        goods: Partial<Record<FarmItem, number>>,
    ): void;
    /** Takes up to `count` of `item` from `job`'s crate; the count taken. */
    takeCrateGoods(
        step: AuthoritativeStep,
        job: VillagerJob,
        options: LandGoodsOptions,
    ): number;
    findLarderPlace(kind: LarderKind): Readonly<Position> | null;
    readLarderGoods(
        kind: LarderKind,
    ): Readonly<Partial<Record<FarmItem, number>>> | null;
    /** Takes up to `count` of `item` from the larder; the count taken. */
    takeLarderGoods(
        step: AuthoritativeStep,
        kind: LarderKind,
        options: LandGoodsOptions,
    ): number;
    /** The workshop that bakes or grinds `recipe`, written into scratch the
     *  next read overwrites, or null. */
    readWorkshop(recipe: string): Readonly<LandWorkshop> | null;
    /** Calls `read` with each plot, each written into scratch the next
     *  overwrites. */
    eachPlot(read: (plot: Readonly<LandPlot>) => void): void;
    /** Calls `read` with each woodlot spot, as `eachPlot` does. */
    eachSpot(read: (spot: Readonly<LandSpot>) => void): void;
    /** Calls `read` with each node of the mine's inside, as `eachPlot`
     *  does, its geodes left out. */
    eachSource(read: (source: Readonly<LandSource>) => void): void;
    /** `job`'s villager, written into scratch the next read overwrites, or
     *  null where none lives on the map: on a kept map, where none holds
     *  it or has moved into their house. */
    readVillager(job: VillagerJob): Readonly<LandVillager> | null;
    /** What the requests pinned on every board ask of each item: as they
     *  stand on a standing map, as they stood at the leaving on a kept
     *  one, so a request filled since changes no choice its run makes. */
    readPinnedItems(): Readonly<Partial<Record<FarmItem, number>>>;
    /** Holds `pinned` as the requests a standing map's run reads, or
     *  reads them live again with null; a kept map reads its record's. */
    setPinnedItems(
        pinned: Readonly<Partial<Record<FarmItem, number>>> | null,
    ): void;
    /** Holds `ready` as what stood ready as a standing map's run began,
     *  or reads the land as it stands again with null; a kept map's record
     *  stands as its run began. */
    setReadyAtStart(ready: ReadyAtStart | null): void;
    /** The game second a hook reads as now: the event's a run stands at
     *  while it steps, else the world's. */
    readNowSeconds(): number;
    /** The farm hour, counted from the farm's first day, a hook reads as
     *  now, as `readNowSeconds` says. */
    readNowHours(): number;
    /** Starts a run's clock at its origin, or ends it with null, so a
     *  hook reads the world's now again. */
    startClock(origin: LandClockOrigin | null): void;
    /** Moves a run's clock to `atSeconds` from its origin, at the farm
     *  hour `atHours` where an event names it exactly, such as a ship's,
     *  so a read at that hour sees the event. */
    moveClock(atSeconds: number, atHours?: number): void;
    /** The seconds from a run's origin of the farm hour `hours`, or
     *  Infinity outside a run. */
    readRunSeconds(hours: number): number;
    /** The quay's record, or null where no quay is built. */
    readQuay(): QuayRecord | null;
    /** Moves the quay's ship to the clock's hour: a ship past its hour
     *  sails, one sailed clear frees the berth, and a free berth takes
     *  the day's ship. */
    settleShip(step: AuthoritativeStep): void;
    findTillPlace(): Readonly<Position> | null;
    /** Sets the game second the till's next sale may come at. */
    setTillReadyAt(step: AuthoritativeStep, readyAtSeconds: number): void;
    findBerthPlace(): Readonly<Position> | null;
    /** Loads `job`'s villager's goods aboard the docked ship, as
     *  `addShipLoad` does; the coins it paid. */
    addShipLoad(
        step: AuthoritativeStep,
        job: VillagerJob,
        options: LandShipLoadOptions,
    ): number;
    countBag(job: VillagerJob, item: FarmItem): number;
    countBagSpace(job: VillagerJob, item: FarmItem): number;
    addBagGoods(
        step: AuthoritativeStep,
        job: VillagerJob,
        options: LandGoodsOptions,
    ): void;
    removeBagGoods(
        step: AuthoritativeStep,
        job: VillagerJob,
        options: LandGoodsOptions,
    ): void;
    /** Takes the batch `job` holds out of `recipe`'s workshop, the
     *  workshop left idle, as its villager's collection leaves it. */
    emptyWorkshop(
        step: AuthoritativeStep,
        job: VillagerJob,
        recipe: string,
    ): void;
    /** Cuts every ripe plot `job` holds into its villager's bag, each
     *  left in stubble, as its villager's harvest leaves it. */
    cutRipePlots(step: AuthoritativeStep, job: VillagerJob): void;
}

/** What `fellSpots` and `spendSources` take: the stations, and the game
 *  second the run's last batch spent them at. */
export interface SpendStationsOptions {
    keys: ReadonlySet<string>;
    atSeconds: number;
}

/** The land of the map whose scene stands, its villagers where play left
 *  them. Its play writes its stations. */
export interface StandingJobLand extends SharedJobLand {
    readonly isStanding: true;
    /** Leaves each woodlot spot whose place key `keys` holds felled at the
     *  game second `atSeconds`: a stump, its wait running from then, and
     *  no job's. */
    fellSpots(step: AuthoritativeStep, options: SpendStationsOptions): void;
    /** Leaves each node of the mine's inside whose id `keys` holds spent
     *  at `atSeconds`, as `fellSpots` leaves a spot. */
    spendSources(step: AuthoritativeStep, options: SpendStationsOptions): void;
    /** Leaves each plot `job` holds sown in stubble and no job's, its crop
     *  counted by the run already, as its villager's last harvest leaves
     *  it: all but one that stood ripe as the run began. */
    clearPlots(step: AuthoritativeStep, job: VillagerJob): void;
    /** Puts `job`'s batch under way into `recipe`'s workshop, held by the
     *  job, with `leftSeconds` of its work left, as its villager's put-in
     *  that long before the batch's end leaves it; whether it did. A
     *  workshop that is not idle, or stands paused, takes none. */
    fillWorkshop(
        step: AuthoritativeStep,
        job: VillagerJob,
        recipe: string,
        options: FillWorkshopOptions,
    ): boolean;
    /** Holds the seconds the land's own waits run on after the run, in
     *  the same step, which a batch `fillWorkshop` writes starts its wait
     *  that much later for, or none again with 0. */
    setWaitsAfter(seconds: number): void;
}

/** What `fillWorkshop` takes: the good, its units, and the seconds of its
 *  work left. */
export interface FillWorkshopOptions {
    good: Readonly<Pick<WorkshopGood, "name" | "seconds">>;
    units: number;
    leftSeconds: number;
}

/** The land of a map the player left, as its record keeps it. */
export interface KeptJobLand extends SharedJobLand {
    readonly isStanding: false;
}

/** One map's land as a job's run through skipped time reads and writes
 *  it, its scene standing or its record kept. */
export type JobLand = StandingJobLand | KeptJobLand;

const plots = createQuery(PlotTrait, TransformTrait, Not(LeftMapTrait));
//  Made at the first read: the quay imports what imports this port, so
//  its trait is not yet defined while this module loads.
let berths: Query | undefined;
const spots = createQuery(GatherableTrait, TransformTrait, Not(LeftMapTrait));
const villagers = createQuery(VillagerJobTrait, Not(LeftMapTrait));

//  The standing backing's scratch, written in place by each read.
const plotScratch: LandPlot = {
    stand: [0, 0, 0],
    columns: 0,
    rows: 0,
    isWild: false,
    isPlanted: false,
    ripeYield: 0,
    heldBy: null,
    choice: CropChoice.Auto,
    crop: FarmCrop.Wheat,
    planted: 0,
    grownAtSeconds: null,
};
const spotScratch: LandSpot = {
    at: "",
    stand: [0, 0, 0],
    isEmpty: false,
    isDepleted: false,
    heldBy: null,
    grownAtSeconds: null,
};
const sourceScratch: LandSource = {
    id: "",
    isWhole: true,
    isStarted: false,
    heldBy: null,
    state: "whole",
    waitStartAtSeconds: null,
};
const workshopScratch: LandWorkshop = {
    place: [0, 0, 0],
    isUnbuilt: false,
    isPaused: false,
    isWorking: false,
    isReady: false,
    heldBy: null,
    good: "",
    units: 0,
    waitedSeconds: null,
    leftSeconds: null,
    wasReady: false,
};
const villagerScratch: LandVillager = {
    key: undefined,
    at: null,
    home: null,
    speed: 0,
    isWorking: false,
};

/** The villager of the standing map who takes `job`, or undefined. */
const findVillager = (world: World, job: VillagerJob) =>
    findEntity(
        world,
        villagers,
        (villager) => villager.get(VillagerJobTrait)?.job === job,
    );

const standingLands = new WeakMap<World, StandingJobLand>();

/** The land of the map whose scene stands, read from its entities, so a
 *  run writes them and emits their events as play does. One port a world,
 *  so the live step's reads make none. */
export function readStandingLand(world: World): StandingJobLand {
    let land = standingLands.get(world);
    if (!land) {
        land = createStandingLand(world);
        standingLands.set(world, land);
    }
    return land;
}

/** The standing map's port over `world`'s entities. */
function createStandingLand(world: World): StandingJobLand {
    const clock = createLandClock(world);
    //  The requests a walk back's run reads, held from the leaving.
    let heldPinned: Readonly<Partial<Record<FarmItem, number>>> | null = null;
    //  What stood ready as a night's or a walk home's run began.
    let heldReady: ReadyAtStart | null = null;
    //  The seconds the kit's waits run on after a night's run.
    let waitsAfterSeconds = 0;
    /** Whether `entity`, ready now, stood ready as the run began. */
    const wasReady = (entity: Entity) => {
        if (!heldReady) return true;
        const at = entity.get(TransformTrait)?.position;
        return !!at && heldReady.places.has(readPlaceKey(at.x, at.z));
    };
    /** The game second `entity`'s crop or tree stands grown, from what
     *  it had left as the run began: `left` reads it from the land as it
     *  stands outside one. */
    const readGrownAt = (entity: Entity, left: () => number | null) => {
        const at = entity.get(TransformTrait)?.position;
        const seconds = heldReady
            ? at && heldReady.growLeft.get(readPlaceKey(at.x, at.z))
            : left();
        return seconds == null ? null : clock.readStartSeconds() + seconds;
    };
    const findBuiltQuay = () => {
        const quay = findQuay(world);
        return isQuayBuilt(quay) ? quay : undefined;
    };
    return {
        world,
        ...clock,
        readPinnedItems: () => heldPinned ?? readPinnedItems(world),
        setPinnedItems: (pinned) => {
            heldPinned = pinned;
        },
        setReadyAtStart: (ready) => {
            heldReady = ready;
        },
        readQuay: () => findBuiltQuay()?.get(QuayTrait) ?? null,
        settleShip: (step) => {
            const quay = findBuiltQuay();
            if (quay)
                settleQuay(
                    step,
                    quay,
                    readQuayClockAt(world, clock.readNowHours()),
                );
        },
        get map() {
            return world.get(FarmMapTrait)?.map ?? FarmMap.Farm;
        },
        isStanding: true,
        findCratePlace: (job) => findStationPlace(findJobCrate(world, job)),
        readCrateGoods: (job) =>
            findJobCrate(world, job)?.get(JobCrateTrait)?.goods ?? null,
        addCrateGoods: (step, job, goods) => {
            const crate = findJobCrate(world, job);
            if (crate) addCrateGoods(step, crate, goods);
        },
        takeCrateGoods: (step, job, options) => {
            const crate = findJobCrate(world, job);
            return crate ? takeCrateGoods(step, crate, options) : 0;
        },
        findLarderPlace: (kind) => findStationPlace(findLarder(world, kind)),
        readLarderGoods: (kind) =>
            findLarder(world, kind)?.get(LarderTrait)?.goods ?? null,
        takeLarderGoods: (step, kind, options) => {
            const larder = findLarder(world, kind);
            return larder ? takeFromLarder(step, larder, options) : 0;
        },
        readWorkshop: (recipe) => {
            const workshop = findWorkshop(world, recipe);
            const place = findStationPlace(workshop);
            if (!workshop || !place) return null;
            //  The record's state, which a run's take writes, rather than
            //  the machine's tags, which follow a write a step later.
            const record = workshop.get(WorkshopTrait);
            workshopScratch.place = place;
            workshopScratch.isUnbuilt = record?.state === "unbuilt";
            workshopScratch.isPaused = workshop.has(MachinePausedTrait);
            workshopScratch.isWorking = record?.state === "working";
            workshopScratch.isReady = record?.state === "ready";
            workshopScratch.wasReady =
                workshopScratch.isReady && wasReady(workshop);
            workshopScratch.heldBy = workshop.get(JobHeldTrait)?.job ?? null;
            workshopScratch.good = record?.good ?? "";
            workshopScratch.units = record?.units ?? 0;
            workshopScratch.waitedSeconds =
                WorkshopMachine.read(workshop).waitedSeconds ?? null;
            //  A night's and a load's run read the wait as their span began,
            //  before the kit ran it on; a held wait, as a pause holds it,
            //  says nothing.
            const waited = heldReady
                ? heldReady.waited.get(readPlaceKey(place[0], place[2]))
                : record?.state === "working" &&
                    record.waitStartAtSeconds !== null &&
                    record.waitHeldAtSeconds === null
                  ? readGameSeconds(world) - record.waitStartAtSeconds
                  : undefined;
            workshopScratch.leftSeconds =
                record && waited !== undefined
                    ? Math.max(0, record.seconds - waited)
                    : null;
            return workshopScratch;
        },
        eachPlot: (read) =>
            readEach(world, plots, (_traits, plot) => {
                const record = plot.get(PlotTrait);
                const stand = findPlotStand(plot);
                if (!record || !stand) return;
                plotScratch.stand = stand;
                plotScratch.columns = record.columns;
                plotScratch.rows = record.rows;
                plotScratch.isWild = plot.has(PlotMachine.is.wild);
                plotScratch.isPlanted = isPlanted(plot);
                plotScratch.ripeYield =
                    record.state === "ripe" && wasReady(plot)
                        ? record.planted
                        : 0;
                plotScratch.heldBy = plot.get(JobHeldTrait)?.job ?? null;
                plotScratch.choice =
                    plot.get(PlotCropChoiceTrait)?.choice ?? CropChoice.Auto;
                plotScratch.crop = record.crop;
                plotScratch.planted = record.planted;
                plotScratch.grownAtSeconds = readGrownAt(plot, () =>
                    readStandingCropLeft(plot),
                );
                read(plotScratch);
            }),
        eachSpot: (read) =>
            readEach(world, spots, (_traits, spot) => {
                const stand = findTreeStand(spot);
                if (!stand || spot.get(GatherableTrait)?.isPlanted !== true)
                    return;
                const at = spot.get(TransformTrait)?.position;
                spotScratch.at = at ? readPlaceKey(at.x, at.z) : "";
                spotScratch.stand = stand;
                spotScratch.isEmpty = spot.has(GatherableMachine.is.empty);
                spotScratch.isDepleted =
                    spot.has(GatherableMachine.is.depleted) ||
                    spot.has(GatherableMachine.is.felled);
                spotScratch.heldBy = spot.get(JobHeldTrait)?.job ?? null;
                spotScratch.grownAtSeconds = readGrownAt(spot, () =>
                    readStandingTreeLeft(spot),
                );
                read(spotScratch);
            }),
        eachSource: (read) =>
            readEach(world, spots, (_traits, node) => {
                const id = findNodeSpot(world, node);
                if (!id || isGeodeKey(id)) return;
                const { value, waitedSeconds } = GatherableMachine.read(node);
                sourceScratch.id = id;
                sourceScratch.isWhole = value === "whole";
                sourceScratch.isStarted =
                    (node.get(GatherableTrait)?.hits ?? 0) > 0;
                sourceScratch.heldBy = node.get(JobHeldTrait)?.job ?? null;
                sourceScratch.state = value;
                sourceScratch.waitStartAtSeconds =
                    waitedSeconds === undefined
                        ? null
                        : readGameSeconds(world) - waitedSeconds;
                read(sourceScratch);
            }),
        readVillager: (job) => {
            const villager = findVillager(world, job);
            if (!villager) return null;
            const at = villager.get(TransformTrait)?.position;
            const record = villager.get(VillagerTrait);
            villagerScratch.key = record?.key;
            villagerScratch.at = at ? [at.x, at.y, at.z] : null;
            villagerScratch.home = record
                ? [record.homeX, 0, record.homeZ]
                : null;
            villagerScratch.speed = villager.get(MovementTrait)?.speed ?? 0;
            villagerScratch.isWorking = villager.has(JobTrait);
            return villagerScratch;
        },
        findTillPlace: () => findStationPlace(findTill(world)),
        setTillReadyAt: (step, readyAtSeconds) => {
            const till = findTill(world);
            if (till) setTrait(step, till, TillTrait, { readyAtSeconds });
        },
        findBerthPlace: () => {
            berths ??= createQuery(BerthTrait);
            return findStationPlace(findEntity(world, berths));
        },
        addShipLoad: (step, job, options) => {
            const quay = findQuay(world);
            const by = findVillager(world, job);
            return quay && by
                ? addShipLoad(
                      step,
                      quay,
                      { ...options, by },
                      clock.readNowHours(),
                  )
                : 0;
        },
        countBag: (job, item) => {
            const villager = findVillager(world, job);
            return villager ? countItem(villager, item) : 0;
        },
        countBagSpace: (job, item) => {
            const villager = findVillager(world, job);
            return villager ? countItemSpace(villager, item) : 0;
        },
        addBagGoods: (step, job, options) => {
            const villager = findVillager(world, job);
            if (villager) addItem(step, villager, options);
        },
        removeBagGoods: (step, job, options) => {
            const villager = findVillager(world, job);
            if (villager) removeItem(step, villager, options);
        },
        emptyWorkshop: (step, job, recipe) => {
            const workshop = findWorkshop(world, recipe);
            if (!workshop || workshop.get(JobHeldTrait)?.job !== job) return;
            const state = workshop.get(WorkshopTrait)?.state;
            if (state === "ready") {
                setTrait(step, workshop, WorkshopTrait, { units: 0, good: "" });
                WorkshopMachine.send(step, workshop, "collect");
            }
            //  A night's and a walk home's run take a batch at the second
            //  its wait ends on their timeline, which the kit's own timer
            //  reaches only after them, so the batch is written out whole.
            else if (state === "working")
                setTrait(step, workshop, WorkshopTrait, {
                    state: "idle",
                    units: 0,
                    good: "",
                    waitStartAtSeconds: null,
                    waitHeldAtSeconds: null,
                });
            else
                throw new Error(
                    `The ${job} job took a batch out of the standing ${recipe}, which holds none: read its batch with readWorkshop before taking it.`,
                );
            removeTrait(step, workshop, JobHeldTrait);
        },
        cutRipePlots: (step, job) => {
            const villager = findVillager(world, job);
            if (!villager) return;
            readEach(world, plots, (_traits, plot) => {
                const record = plot.get(PlotTrait);
                if (
                    !record ||
                    record.state !== "ripe" ||
                    plot.get(JobHeldTrait)?.job !== job ||
                    !wasReady(plot)
                )
                    return;
                addItem(step, villager, {
                    item: farmCrops[record.crop].item,
                    count: record.planted,
                });
                setTrait(step, plot, PlotTrait, { planted: 0 });
                PlotMachine.send(step, plot, "cut");
                if (plot.has(WateredTrait))
                    setTrait(step, plot, WateredTrait, { state: null });
                removeTrait(step, plot, JobHeldTrait);
            });
        },
        fellSpots: (step, { keys, atSeconds }) =>
            readEach(world, spots, (_traits, spot) => {
                const at = spot.get(TransformTrait)?.position;
                if (
                    spot.get(GatherableTrait)?.isPlanted === true &&
                    at &&
                    keys.has(readPlaceKey(at.x, at.z))
                )
                    spendStanding(step, spot, atSeconds);
            }),
        spendSources: (step, { keys, atSeconds }) =>
            readEach(world, spots, (_traits, node) => {
                const id = findNodeSpot(world, node);
                if (id && keys.has(id)) spendStanding(step, node, atSeconds);
            }),
        clearPlots: (step, job) =>
            readEach(world, plots, (_traits, plot) => {
                //  A crop ripe as the span began is an input the run had not
                //  cut, which stays the villager's to harvest.
                if (
                    plot.get(JobHeldTrait)?.job !== job ||
                    !isPlanted(plot) ||
                    wasReady(plot)
                )
                    return;
                setTrait(step, plot, PlotTrait, {
                    state: "stubble",
                    planted: 0,
                    waitStartAtSeconds: null,
                    waitHeldAtSeconds: null,
                });
                writeStateTags(plot, PlotTrait);
                if (plot.has(WateredTrait))
                    setTrait(step, plot, WateredTrait, { state: null });
                removeTrait(step, plot, JobHeldTrait);
            }),
        fillWorkshop: (step, job, recipe, { good, units, leftSeconds }) => {
            const workshop = findWorkshop(world, recipe);
            if (
                !workshop ||
                workshop.has(MachinePausedTrait) ||
                workshop.has(JobHeldTrait) ||
                workshop.get(WorkshopTrait)?.state !== "idle"
            )
                return false;
            //  The wait starts as far back as the batch has worked, and
            //  later by what the kit's waits still run on, so it stands
            //  with `leftSeconds` once they have.
            const worked = good.seconds - Math.min(good.seconds, leftSeconds);
            setTrait(step, workshop, WorkshopTrait, {
                state: "working",
                good: good.name === recipe ? "" : good.name,
                units,
                seconds: good.seconds,
                waitStartAtSeconds:
                    readGameSeconds(world) - worked + waitsAfterSeconds,
                waitHeldAtSeconds: null,
            });
            writeStateTags(workshop, WorkshopTrait);
            addTrait(step, workshop, JobHeldTrait, { job });
            return true;
        },
        setWaitsAfter: (seconds) => {
            waitsAfterSeconds = seconds;
        },
    };
}

/** Leaves the standing `gatherable` spent at the game second `atSeconds`,
 *  its wait run on from then through each stage it passes since, and no
 *  job's. */
function spendStanding(
    step: AuthoritativeStep,
    gatherable: Entity,
    atSeconds: number,
) {
    const now = readGameSeconds(step.world);
    //  A planted tree's last swing fells it to a stump, a source's
    //  depletes it.
    const isPlanted = gatherable.get(GatherableTrait)?.isPlanted === true;
    setTrait(step, gatherable, GatherableTrait, {
        state: isPlanted ? "felled" : "depleted",
        hits: 0,
        pendingReward: null,
        waitStartAtSeconds: now,
        waitHeldAtSeconds: null,
    });
    writeStateTags(gatherable, GatherableTrait);
    advanceGatherable(step, gatherable, Math.max(0, now - atSeconds));
    removeTrait(step, gatherable, JobHeldTrait);
}

const workshops = createQuery(WorkshopTrait, TransformTrait, Not(LeftMapTrait));

/** What stands ready on the map whose scene stands, before a night runs
 *  its timers on: each workshop's ready batch and each ripe plot. */
export function readStandingReady(world: World): ReadyAtStart {
    const places = new Set<string>();
    const waited = new Map<string, number>();
    const readKey = (entity: Entity) => {
        const at = entity.get(TransformTrait)?.position;
        return at ? readPlaceKey(at.x, at.z) : null;
    };
    const add = (entity: Entity) => {
        const key = readKey(entity);
        if (key) places.add(key);
    };
    readEach(world, workshops, (_traits, workshop) => {
        const record = workshop.get(WorkshopTrait);
        if (record?.state === "ready") add(workshop);
        const key = readKey(workshop);
        if (
            key &&
            record?.state === "working" &&
            record.waitStartAtSeconds !== null &&
            record.waitHeldAtSeconds === null
        )
            waited.set(key, readGameSeconds(world) - record.waitStartAtSeconds);
    });
    const growLeft = new Map<string, number>();
    const addLeft = (entity: Entity, left: number | null) => {
        const key = readKey(entity);
        if (key && left !== null) growLeft.set(key, left);
    };
    readEach(world, plots, (_traits, plot) => {
        if (plot.get(PlotTrait)?.state === "ripe") add(plot);
        else addLeft(plot, readStandingCropLeft(plot));
    });
    readEach(world, spots, (_traits, spot) => {
        if (spot.get(GatherableTrait)?.isPlanted === true)
            addLeft(spot, readStandingTreeLeft(spot));
    });
    return { places, waited, growLeft };
}

/** The seconds the standing `plot`'s crop has left to ripen, or null
 *  where none grows: a ripe crop counts as ready, not growing. */
function readStandingCropLeft(plot: Entity) {
    const record = plot.get(PlotTrait);
    if (!record || record.state === "ripe") return null;
    return measureCropLeftSeconds({
        crop: record.crop,
        state: record.state,
        waitedSeconds: PlotMachine.read(plot).waitedSeconds ?? null,
    });
}

/** The seconds the standing woodlot `spot`'s tree has left to stand
 *  whole, or null where none grows. */
function readStandingTreeLeft(spot: Entity) {
    const { value, waitedSeconds } = GatherableMachine.read(spot);
    return measureTreeLeftSeconds(value, waitedSeconds ?? null);
}

/** What stood ready on a map's kept part, each workshop's ready batch and
 *  each ripe plot, and each working batch's seconds worked, as its record
 *  keeps them. */
export function readKeptReady(
    part: Pick<KeptMapLand, "plots" | "workshops" | "gatherables">,
): ReadyAtStart {
    const places = new Set<string>();
    const waited = new Map<string, number>();
    const growLeft = new Map<string, number>();
    for (const record of part.gatherables) {
        const left = measureTreeLeftSeconds(record.state, record.waitedSeconds);
        if (left !== null) growLeft.set(record.at, left);
    }
    for (const workshop of part.workshops) {
        if (workshop.state === "ready") places.add(workshop.at);
        if (workshop.state === "working" && workshop.waitedSeconds !== null)
            waited.set(workshop.at, workshop.waitedSeconds);
    }
    for (const plot of part.plots) {
        if (plot.state === "ripe") places.add(plot.at);
        const left = readKeptCropLeft(plot);
        if (left !== null) growLeft.set(plot.at, left);
    }
    return { places, waited, growLeft };
}

/** The seconds a kept `plot`'s crop had left to ripen at the leaving, or
 *  null where none grew: a ripe crop counts as ready, not growing. */
function readKeptCropLeft(plot: KeptMapLand["plots"][number]) {
    return plot.state === "ripe" ? null : measureCropLeftSeconds(plot);
}

const keptLands = new WeakMap<World, Partial<Record<FarmMap, KeptJobLand>>>();

/** The land of `map` as the world keeps it while the player is away,
 *  read from its record in the land save and its layout, so a run writes
 *  the record. One port a world and map. Throws for a map with no
 *  layout, the harbour among them, whose jobs run only while it stands. */
export function readKeptLand(world: World, map: FarmMap): KeptJobLand {
    const lands = keptLands.get(world) ?? {};
    keptLands.set(world, lands);
    const layout = readJobLayout(map);
    if (!layout)
        throw new Error(
            `The ${map}'s jobs have no record backing to run on while the player is away: they run only while its scene stands. Run them from readStandingLand, or give the ${map} a layout in jobLayouts.ts and a record backing for its stations.`,
        );
    return (lands[map] ??= createKeptLand(world, map, layout));
}

/** The middle of a place the land save keys by its x and z. */
function readKeyPlace(at: string): Position {
    const [x = 0, z = 0] = at.split(",").map(Number);
    return [x, 0, z];
}

/** The kept map's port over `map`'s record and `layout`. */
function createKeptLand(
    world: World,
    map: FarmMap,
    layout: JobLayout,
): KeptJobLand {
    const readPart = () => readKeptMap(world, map);
    const readJob = (job: VillagerJob) => readPart()?.jobs[job];
    const writeJob = (
        step: AuthoritativeStep,
        job: VillagerJob,
        fields: Partial<KeptJob>,
    ) => writeKeptJob(step, world, { map, job, fields });
    /** The job whose mark is on the station at `at`, or null. */
    const findHeldBy = (at: string): VillagerJob | null => {
        const jobs = readPart()?.jobs;
        //  A key's loop, which types its key as a string naming a job.
        for (const job in jobs)
            if (jobs[job as VillagerJob]?.held.includes(at))
                return job as VillagerJob;
        return null;
    };
    const findLarder = (kind: LarderKind) => {
        const place = layout.larders[kind];
        const at = place && readPlaceKey(place[0], place[2]);
        return readPart()?.larders.find((larder) => larder.at === at);
    };
    const clock = createLandClock(world);
    /** The kept quay, where it is built. */
    const readBuiltQuay = () => {
        const quay = readPart()?.quay;
        return quay && quay.stage >= quayRules.buildStages ? quay : null;
    };
    /** Writes the kept quay's ship and its last dock day. */
    const writeQuay = (step: AuthoritativeStep, record: QuayRecord) => {
        const part = readPart();
        if (part?.quay)
            writeKeptMap(step, world, {
                map,
                part: { ...part, quay: { ...part.quay, ...record } },
            });
    };
    return {
        world,
        map,
        isStanding: false,
        ...clock,
        readPinnedItems: () => readPart()?.pinned ?? {},
        setPinnedItems: () => undefined,
        setReadyAtStart: () => undefined,
        readQuay: readBuiltQuay,
        settleShip: (step) => {
            const quay = readBuiltQuay();
            if (!quay) return;
            const settled = readSettledQuay(
                quay,
                readQuayClockAt(world, clock.readNowHours()),
            );
            if (
                settled.ship !== quay.ship ||
                settled.lastDockedDay !== quay.lastDockedDay
            )
                writeQuay(step, settled);
        },
        findCratePlace: (job) => layout.crates[job] ?? null,
        readCrateGoods: (job) =>
            layout.crates[job] ? (readJob(job)?.crate ?? {}) : null,
        addCrateGoods: (step, job, goods) => {
            const crate = { ...readJob(job)?.crate };
            for (const [item, count] of Object.entries(goods) as [
                FarmItem,
                number,
            ][])
                countUp(crate, item, count);
            writeJob(step, job, { crate });
        },
        takeCrateGoods: (step, job, options) => {
            const crate = { ...readJob(job)?.crate };
            const taken = takeGoods(crate, options);
            if (taken > 0) writeJob(step, job, { crate });
            return taken;
        },
        findLarderPlace: (kind) => layout.larders[kind] ?? null,
        readLarderGoods: (kind) => findLarder(kind)?.goods ?? null,
        takeLarderGoods: (step, kind, options) => {
            const part = readPart();
            const larder = findLarder(kind);
            if (!part || !larder) return 0;
            const goods = { ...larder.goods };
            const taken = takeGoods(goods, options);
            if (taken > 0)
                writeKeptMap(step, world, {
                    map,
                    part: {
                        ...part,
                        larders: part.larders.map((kept) =>
                            kept === larder ? { ...kept, goods } : kept,
                        ),
                    },
                });
            return taken;
        },
        readWorkshop: (recipe) => {
            const place = layout.workshops[recipe];
            const at = place && readPlaceKey(place[0], place[2]);
            const record = readPart()?.workshops.find(
                (workshop) => workshop.at === at,
            );
            if (!place || !record) return null;
            const made = farmWorkshops.find(({ name }) => name === recipe);
            //  The record keeps the wait as it stood at the leaving, the
            //  span's start.
            workshopScratch.leftSeconds =
                record.state === "working" &&
                record.waitedSeconds !== null &&
                made
                    ? Math.max(
                          0,
                          findWorkshopGood(made, record.good).seconds -
                              record.waitedSeconds,
                      )
                    : null;
            workshopScratch.place = place;
            workshopScratch.isUnbuilt = record.state === "unbuilt";
            workshopScratch.isPaused = false;
            workshopScratch.isWorking = record.state === "working";
            workshopScratch.isReady = record.state === "ready";
            workshopScratch.wasReady = workshopScratch.isReady;
            workshopScratch.heldBy = findHeldBy(record.at);
            workshopScratch.good = record.good;
            workshopScratch.units = record.units;
            workshopScratch.waitedSeconds = record.waitedSeconds;
            return workshopScratch;
        },
        eachPlot: (read) => {
            for (const record of readPart()?.plots ?? []) {
                plotScratch.stand = placePlotStand(
                    readKeyPlace(record.at),
                    layout.plotSize,
                );
                plotScratch.columns = layout.plotSize.columns;
                plotScratch.rows = layout.plotSize.rows;
                plotScratch.isWild = record.state === "wild";
                plotScratch.isPlanted = isPlantedState(record.state);
                plotScratch.ripeYield =
                    record.state === "ripe" ? record.planted : 0;
                plotScratch.heldBy = findHeldBy(record.at);
                plotScratch.choice = record.choice;
                plotScratch.crop = record.crop;
                plotScratch.planted = record.planted;
                const left = readKeptCropLeft(record);
                plotScratch.grownAtSeconds =
                    left === null ? null : clock.readStartSeconds() + left;
                read(plotScratch);
            }
        },
        eachSpot: (read) => {
            for (const record of readPart()?.gatherables ?? []) {
                if (!layout.spotKeys.has(record.at)) continue;
                spotScratch.at = record.at;
                spotScratch.stand = placeTreeStand(readKeyPlace(record.at));
                spotScratch.isEmpty = record.state === "empty";
                spotScratch.isDepleted =
                    record.state === "depleted" || record.state === "felled";
                spotScratch.heldBy = findHeldBy(record.at);
                const left = measureTreeLeftSeconds(
                    record.state,
                    record.waitedSeconds,
                );
                spotScratch.grownAtSeconds =
                    left === null ? null : clock.readStartSeconds() + left;
                read(spotScratch);
            }
        },
        eachSource: (read) => {
            const part = readPart();
            const records = part?.gatherables;
            //  The record keeps each wait as it stood at the leaving.
            const leftAtSeconds = part?.leftAtSeconds ?? null;
            //  A node the record keeps no row for stands whole, untouched.
            for (const [id, place] of layout.sources) {
                const record = records?.find(({ at }) => at === `node:${id}`);
                const waited = record?.waitedSeconds ?? null;
                sourceScratch.id = id;
                sourceScratch.state = record?.state ?? "whole";
                sourceScratch.isWhole = sourceScratch.state === "whole";
                sourceScratch.isStarted = (record?.hits ?? 0) > 0;
                sourceScratch.heldBy = findHeldBy(place);
                sourceScratch.waitStartAtSeconds =
                    waited === null || leftAtSeconds === null
                        ? null
                        : leftAtSeconds - waited;
                read(sourceScratch);
            }
        },
        readVillager: (job) => {
            const villager = layout.villagers[job];
            const kept = readJob(job);
            //  The record keeps a job for a villager who has not moved
            //  in, so a villager stands where they hold it or the
            //  record's residents name their house.
            const isResident =
                villager?.residence != null &&
                !!readPart()?.residents.includes(villager.residence);
            if (!villager || (!kept?.working && !isResident)) return null;
            villagerScratch.key = villager.key;
            villagerScratch.at = null;
            villagerScratch.home = villager.home;
            villagerScratch.speed = villagerWalkSpeed;
            villagerScratch.isWorking = kept?.working ?? false;
            return villagerScratch;
        },
        findTillPlace: () => layout.till,
        // ponytail: the save keeps no till's wait; the stall's kept cursor
        // holds her next sale, and a walk back finds the till ready.
        setTillReadyAt: () => undefined,
        findBerthPlace: () => layout.berth,
        addShipLoad: (step, job, { items, keepEvery, payee }) => {
            const quay = readBuiltQuay();
            const atHours = clock.readNowHours();
            const paid =
                quay?.ship &&
                payShipLoad(step, quay.ship, {
                    items,
                    keepEvery,
                    payee,
                    nowHours: atHours,
                });
            if (!quay || !paid) return 0;
            writeQuay(step, {
                ship: paid.ship,
                lastDockedDay: quay.lastDockedDay,
            });
            //  A kept quay emits no load event for the day's tally to read,
            //  as the standing one's `addShipLoad` does, so it tells the
            //  tally itself.
            tallyAwaySale(step, world, {
                outlet: AwaySaleOutlet.Ship,
                atHours,
                items,
                coins: paid.coins,
                bonus: paid.bonus,
                job,
            });
            return paid.coins + paid.bonus;
        },
        countBag: (job, item) => readJob(job)?.carried[item] ?? 0,
        countBagSpace: (job, item) => {
            const carried = readJob(job)?.carried ?? {};
            //  A good a slot, each stacking to the item's most.
            const slots = layout.villagers[job]?.bagSlots;
            if (slots == null)
                throw new Error(
                    `A bag's room asked of the ${job} job on the ${map}'s kept record, whose layout gives its villager no bag slots: give them in jobLayouts.ts, as the harbour's villagers have them.`,
                );
            let free = slots;
            for (const good in carried)
                if ((carried[good as FarmItem] ?? 0) > 0) free -= 1;
            const held = carried[item] ?? 0;
            return (
                Math.max(0, free) * itemMaxStack +
                (held > 0 ? itemMaxStack - held : 0)
            );
        },
        addBagGoods: (step, job, { item, count }) => {
            const carried = { ...readJob(job)?.carried };
            countUp(carried, item, count);
            writeJob(step, job, { carried });
        },
        removeBagGoods: (step, job, options) => {
            const carried = { ...readJob(job)?.carried };
            if (takeGoods(carried, options) > 0)
                writeJob(step, job, { carried });
        },
        emptyWorkshop: (step, job, recipe) => {
            const place = layout.workshops[recipe];
            const at = place && readPlaceKey(place[0], place[2]);
            const part = readPart();
            const kept = part?.jobs[job];
            if (!part || !kept || !at || !kept.held.includes(at)) return;
            writeKeptMap(step, world, {
                map,
                part: {
                    ...part,
                    workshops: part.workshops.map((workshop) =>
                        workshop.at === at
                            ? {
                                  ...workshop,
                                  state: "idle" as const,
                                  units: 0,
                                  waitedSeconds: null,
                              }
                            : workshop,
                    ),
                    jobs: {
                        ...part.jobs,
                        [job]: {
                            ...kept,
                            held: kept.held.filter((held) => held !== at),
                        },
                    },
                },
            });
        },
        cutRipePlots: (step, job) => {
            const part = readPart();
            const kept = part?.jobs[job];
            if (!part || !kept) return;
            const carried = { ...kept.carried };
            const cut = new Set<string>();
            const plots = part.plots.map((plot) => {
                if (plot.state !== "ripe" || !kept.held.includes(plot.at))
                    return plot;
                cut.add(plot.at);
                countUp(carried, farmCrops[plot.crop].item, plot.planted);
                return {
                    ...plot,
                    state: "stubble" as const,
                    planted: 0,
                    waitedSeconds: null,
                    watered: null,
                };
            });
            if (cut.size === 0) return;
            writeKeptMap(step, world, {
                map,
                part: {
                    ...part,
                    plots,
                    jobs: {
                        ...part.jobs,
                        [job]: {
                            ...kept,
                            carried,
                            held: kept.held.filter((held) => !cut.has(held)),
                        },
                    },
                },
            });
        },
    };
}
