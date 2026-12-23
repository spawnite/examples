import type { AuthoritativeStep, Position, World } from "@spawnite/engine/core";
import type { GatherableState, WorkshopGood } from "../../kits/diorama-village";
import type { CropChoice, FarmCrop } from "../crops";
import type { FarmItem } from "../items";
import type { VillagerJob } from "../jobs";
import type { LarderKind } from "../larder";
import type { FarmMap } from "../maps";
import type { QuayRecord, ShipLoadOptions } from "../quay";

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
    /** The game second the run's span began, which a station's seconds left
     *  count from, or now outside a run. */
    readStartSeconds(): number;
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
