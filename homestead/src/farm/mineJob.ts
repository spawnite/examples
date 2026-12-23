import {
    addOrSetTrait,
    createQuery,
    defineTrait,
    emitEvent,
    Not,
    readGameSeconds,
    removeTrait,
    TransformTrait,
    type AuthoritativeStep,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import { countItem, removeItem } from "@spawnite/engine/inventory";
import {
    FieldAct,
    GatherableMachine,
    GatherableTrait,
    isAtScheduledStop,
    isScheduledAtPlace,
    strikeGatherable,
    type GatherableRules,
} from "../kits/diorama-village";
import { defineCrateOutlet, readLandCrateRoom } from "./crateOutlet";
import { jobPlaces } from "./days";
import { FarmItem, isFarmItem } from "./items";
import type {
    JobLand,
    LandGoodsOptions,
    LandSource,
    StandingJobLand,
} from "./jobs/land";
import {
    addCrateGoods,
    findJobCrate,
    findNearestStation,
    findProductiveRate,
    GoodsStackedEvent,
    JobBlock,
    JobCrateTrait,
    JobHeldTrait,
    readCrateRoom,
    VillagerJob,
    type JobKind,
    type LeaveStationsOptions,
    type JobRate,
    type JobWork,
    type RunStartOptions,
} from "./jobs";
import { LeftMapTrait, FarmMap } from "./maps";
import { isMouthOpen } from "./mineDoors";
import {
    findNodeSpot,
    findSpotNode,
    mineNodeRules,
    workingsNodes,
} from "./mineInside";
import { MineDoor } from "./mineRooms";
import { faceTo, playFieldAct } from "./plot";

//  Isla's standing job in the copper workings. Graveyard Keeper's zombie miner
//  and Stardew Valley's Junimos work a source the player could, at their
//  own pace; here she mines the workings' seams and boulders one source
//  at a time, slower than the player, so her work adds to the player's.
//  A source the player started stays the player's.

/** Isla's job's numbers: the farm's rules. */
export const mineJobRules = {
    //  A round of the workings' ten sources gives about 17 goods, so the
    //  crate fills in about two rounds, a quarter of an hour, as the
    //  woodlot's does.
    /** The units the crate holds, every good together. */
    crateRoom: 36,
    /** The goods her cart takes before she tips it, which keeps one as
     *  her wage. */
    loadUnits: 6,
    /** Seconds from her first swing at one source to her first at the
     *  next: one source about every 40 s, slower than the player. */
    sourceSeconds: 40,
};

/** What her job stacks, in the bag's order: copper, then coal, then
 *  stone, which a tie of her wage and a short crate take first. */
const mineGoods = {
    goods: [FarmItem.CopperOre, FarmItem.Coal, FarmItem.Stone],
} as const;

/** On Isla while she holds her job: the game second her next source's
 *  first swing may come at, which keeps her to her pace. */
export const MinerTrait = defineTrait("miner", { nextSourceAtSeconds: 0 });

let workingsSources: ReadonlySet<string> | undefined;

/** The spot ids of the workings' nodes, the sources her job takes, made
 *  at the first read: the inside's rules import what imports this job. */
const readWorkingsSources = () =>
    (workingsSources ??= new Set(workingsNodes.map(({ spot }) => spot.id)));

const sources = createQuery(GatherableTrait, TransformTrait, Not(LeftMapTrait));

/** Whether `node` is one of the workings' sources. */
const isWorkingsSource = (world: World, node: Entity) => {
    const id = findNodeSpot(world, node);
    return !!id && readWorkingsSources().has(id);
};

/** Whether `node` is the player's: swings taken at it that are not
 *  hers. */
const isPlayersSource = (node: Entity) =>
    (node.get(GatherableTrait)?.hits ?? 0) > 0 &&
    node.get(JobHeldTrait)?.job !== VillagerJob.Mine;

//  The world the next `hasSourceWork` reads, since a station's test takes
//  no world.
let sourceWorld: World | null = null;

/** Whether `node` has a step of her job now: a whole source of the
 *  workings that is hers or nobody's. */
const hasSourceWork = (node: Entity) =>
    !!sourceWorld &&
    node.has(GatherableMachine.is.whole) &&
    !isPlayersSource(node) &&
    isWorkingsSource(sourceWorld, node);

/** The goods her cart holds, every one together. */
function countLoad(isla: Entity) {
    let units = 0;
    for (const item of mineGoods.goods) units += countItem(isla, item);
    return units;
}

/** Whether she keeps her job's place now; one with no day always does. */
const isAtPost = (isla: Entity) => {
    const place = jobPlaces[VillagerJob.Mine];
    return !place || isAtScheduledStop(isla, place);
};

/** Whether she tips her cart now, with `room` in the crate: a full load,
 *  a load that fills what room the crate has left, or what she carries
 *  as she leaves her place. */
const isTipDue = (isla: Entity, room: number) =>
    isLoadDue(countLoad(isla), room, !isAtPost(isla));

/** Whether a cart of `load` goods is tipped into a crate with `room`: a
 *  full load, one that fills the room left, or any load as she leaves. */
const isLoadDue = (load: number, room: number, isLeaving: boolean) =>
    room > 0 &&
    load > 0 &&
    (load >= mineJobRules.loadUnits || load >= room || isLeaving);

//  Written in place by each read.
const nextWork: JobWork = { station: null, blocked: null };

/** What Isla does next: her cart tipped where it is full, or at her
 *  shift's end, then the whole source of the workings nearest her. A
 *  crate with no room past what her cart holds stops her before another
 *  source. */
function readMineWork(world: World, isla: Entity): JobWork {
    nextWork.station = null;
    nextWork.blocked = null;
    const crate = findJobCrate(world, VillagerJob.Mine);
    const room = crate
        ? readCrateRoom(world, crate, mineJobRules.crateRoom)
        : 0;
    const load = countLoad(isla);
    if (crate && isTipDue(isla, room)) {
        nextWork.station = crate;
        return nextWork;
    }
    if (!crate || room <= load || load >= mineJobRules.loadUnits) {
        nextWork.blocked = JobBlock.CrateFull;
        return nextWork;
    }
    sourceWorld = world;
    nextWork.station = findNearestStation(world, isla, {
        query: sources,
        hasWork: hasSourceWork,
    });
    sourceWorld = null;
    return nextWork;
}

/** Moves `count` of `item` from her cart into `crate`. */
function tipGood(
    step: AuthoritativeStep,
    crate: Entity,
    isla: Entity,
    { item, count }: LandGoodsOptions,
) {
    if (count <= 0) return;
    removeItem(step, isla, { item, count });
    addCrateGoods(step, crate, { [item]: count });
    emitEvent(step, GoodsStackedEvent, { item, count }, { entity: crate });
}

//  A load's first six goods by the bag's order, written in place by each
//  tip.
const tipped: Partial<Record<FarmItem, number>> = {};

/** The good a load of `goods` holds most of, a tie going to the one the
 *  bag's order lists first: the good her wage keeps one of. */
export function findWageGood(
    goods: Readonly<Partial<Record<FarmItem, number>>>,
): FarmItem {
    let most: FarmItem = mineGoods.goods[0];
    for (const item of mineGoods.goods)
        if ((goods[item] ?? 0) > (goods[most] ?? 0)) most = item;
    return most;
}

//  Her cart's goods, written in place by each read.
const cartGoods: Partial<Record<FarmItem, number>> = {};

/** Reads into `tipped` what a cart of `cart` tips into a crate with
 *  `room`: a full load of six where the crate has room for it, keeping
 *  one of the good the load holds most of, or, short of a load or of the
 *  crate's room, what fits in the bag's order with no wage. The good her
 *  wage keeps one of, or null for none. */
function readTip(
    cart: Readonly<Partial<Record<FarmItem, number>>>,
    room: number,
): FarmItem | null {
    const { loadUnits } = mineJobRules;
    let load = 0;
    for (const item of mineGoods.goods) load += cart[item] ?? 0;
    const isWaged = load >= loadUnits && room >= loadUnits;
    let left = isWaged ? loadUnits : room;
    for (const item of mineGoods.goods) {
        tipped[item] = Math.min(cart[item] ?? 0, left);
        left -= tipped[item];
    }
    if (!isWaged) return null;
    const wage = findWageGood(tipped);
    tipped[wage] = (tipped[wage] ?? 0) - 1;
    return wage;
}

/** Tips her cart into `crate`, as `readTip` reads it. Whether she tipped
 *  any. */
function tipCart(step: AuthoritativeStep, crate: Entity, isla: Entity) {
    const room = readCrateRoom(step.world, crate, mineJobRules.crateRoom);
    if (!isTipDue(isla, room)) return false;
    for (const item of mineGoods.goods) cartGoods[item] = countItem(isla, item);
    const wage = readTip(cartGoods, room);
    if (wage) removeItem(step, isla, { item: wage, count: 1 });
    for (const item of mineGoods.goods)
        tipGood(step, crate, isla, { item, count: tipped[item] ?? 0 });
    playFieldAct(step, isla, crate, FieldAct.HandOver);
    return true;
}

/** Swings once at her source `node`, facing it, as her pace allows, and
 *  whether the step goes on: a source the player started, or one gone,
 *  ends it. Her first swing makes the source hers, and its last leaves
 *  it to nobody. A node or a miner on a map the player left is not hers
 *  to work, which the kit's actions cannot know. */
function workSource(step: AuthoritativeStep, node: Entity, isla: Entity) {
    if (
        node.has(LeftMapTrait) ||
        isla.has(LeftMapTrait) ||
        !node.has(GatherableMachine.is.whole) ||
        isPlayersSource(node)
    )
        return false;
    const at = node.get(TransformTrait)?.position;
    if (at) faceTo(step, isla, at);
    const now = readGameSeconds(step.world);
    const isFirst = node.get(JobHeldTrait)?.job !== VillagerJob.Mine;
    //  A source she has started she finishes; past her shift's end, or at
    //  noon, she starts none, though her pace held her at it till then.
    const place = jobPlaces[VillagerJob.Mine];
    if (isFirst && place && !isScheduledAtPlace(isla, place)) return false;
    if (isFirst) {
        if (now < (isla.get(MinerTrait)?.nextSourceAtSeconds ?? 0)) return true;
        addOrSetTrait(step, isla, MinerTrait, {
            nextSourceAtSeconds: now + mineJobRules.sourceSeconds,
        });
        addOrSetTrait(step, node, JobHeldTrait, { job: VillagerJob.Mine });
    }
    if (strikeGatherable(step, node, { actor: isla }).refusal) {
        if (isFirst) removeTrait(step, node, JobHeldTrait);
        return false;
    }
    if (!node.has(GatherableMachine.is.whole))
        removeTrait(step, node, JobHeldTrait);
    return true;
}

/** Whether a run counts `source` as hers: a workings node nobody else
 *  started, whole or growing back. */
const isRunSource = (source: Readonly<LandSource>) =>
    readWorkingsSources().has(source.id) &&
    (!source.isWhole ||
        !source.isStarted ||
        source.heldBy === VillagerJob.Mine);

//  Written in place by each read.
const mineRate: JobRate = {
    labourSeconds: 0,
    readySeconds: 0,
    longestStepSeconds: 0,
    batchGoods: {},
};
const mineRound = {
    sources: 0,
    backSeconds: 0,
    /** The game second the round counts the sources standing whole at. */
    nowSeconds: 0,
    /** The soonest game second a source not yet whole stands whole. */
    firstBackAtSeconds: Infinity,
};

/** The game second `source` stands whole again by `rules`, from the wait
 *  the land read: never later than now for one standing whole. */
function readSourceBackAt(
    source: Readonly<LandSource>,
    {
        depletedSeconds,
        regrowSeconds,
    }: Pick<GatherableRules, "depletedSeconds" | "regrowSeconds">,
) {
    if (source.isWhole || source.waitStartAtSeconds === null) return -Infinity;
    return (
        source.waitStartAtSeconds +
        (source.state === "regrowing"
            ? regrowSeconds
            : depletedSeconds + regrowSeconds)
    );
}

/** Adds `source`'s share of a round to her pace, where she works it: its
 *  mean yield and the seconds it takes to grow back, where it stands
 *  whole at the round's second. */
function countMineRound(source: Readonly<LandSource>) {
    const node = findSpotNode(source.id);
    const rules = node && mineNodeRules[node];
    if (!rules?.gives || !isRunSource(source)) return;
    const { item, min, max } = rules.gives;
    if (!isFarmItem(item)) return;
    const backAt = readSourceBackAt(source, rules);
    if (backAt > mineRound.nowSeconds) {
        mineRound.firstBackAtSeconds = Math.min(
            mineRound.firstBackAtSeconds,
            backAt,
        );
        return;
    }
    mineRound.sources += 1;
    mineRound.backSeconds = Math.max(
        mineRound.backSeconds,
        rules.depletedSeconds + rules.regrowSeconds,
    );
    mineRate.batchGoods[item] =
        (mineRate.batchGoods[item] ?? 0) + (min + max) / 2;
}

/** Counts a round of her sources on `land` standing whole at
 *  `nowSeconds` into the rate's goods. */
function countMineSources(land: JobLand, nowSeconds: number) {
    for (const item of mineGoods.goods) mineRate.batchGoods[item] = 0;
    mineRound.sources = 0;
    mineRound.backSeconds = 0;
    mineRound.nowSeconds = nowSeconds;
    mineRound.firstBackAtSeconds = Infinity;
    land.eachSource(countMineRound);
}

/** Her pace through skipped time: a batch is one load of her cart, six
 *  goods, or the crate's room where it has less. It takes what her cart
 *  holds as its labour starts and mines the rest in the mix a round of
 *  her sources standing whole gives, one source every `sourceSeconds`
 *  with her walks inside it. A full load the crate has room for keeps
 *  her wage of one of the good the load holds most of. A round that comes
 *  back to a source before it has grown back waits for it, the wait
 *  shared among its loads. With no source whole, her labour starts as the
 *  first is back, in her hours, and counts those whole then. */
// ponytail: every load in the round's mean mix, so her wage is the
// load's most-held good by the mix, and a source she works in the run
// stays as the land read it until the run ends, when her last load's are
// left spent; drawing each source in turn would keep each load's own. A
// load a run carries past her shift's end lands at her next one, with
// her wage, where play tips it short at 21:00 with none.
function readMineRate(land: JobLand): JobRate | null {
    if (!land.findCratePlace(VillagerJob.Mine)) return null;
    const nowSeconds = land.readNowSeconds();
    countMineSources(land, nowSeconds);
    //  With none whole, her labour starts as the first is back.
    delete mineRate.startsAtSeconds;
    if (
        mineRound.sources === 0 &&
        Number.isFinite(mineRound.firstBackAtSeconds)
    ) {
        mineRate.startsAtSeconds = mineRound.firstBackAtSeconds;
        countMineSources(land, mineRate.startsAtSeconds);
    }
    const { sourceSeconds, loadUnits, crateRoom } = mineJobRules;
    let units = 0;
    for (const item of mineGoods.goods) units += mineRate.batchGoods[item] ?? 0;
    const room = readLandCrateRoom(land, VillagerJob.Mine, crateRoom);
    const load = Math.min(loadUnits, room);
    let carried = 0;
    for (const item of mineGoods.goods)
        carried += land.countBag(VillagerJob.Mine, item);
    const mined = load - carried;
    mineRate.stationUnits = mined;
    if (units <= 0 || mined <= 0) return null;
    //  The share of a round the load's mined goods take.
    const share = mined / units;
    for (const item of mineGoods.goods)
        mineRate.batchGoods[item] = (mineRate.batchGoods[item] ?? 0) * share;
    //  A load cut to the crate's room lands whole goods, so it fills the
    //  room it was cut to.
    if (load < loadUnits) roundToWhole(mineRate.batchGoods, mined);
    for (const item of mineGoods.goods)
        mineRate.batchGoods[item] =
            (mineRate.batchGoods[item] ?? 0) +
            land.countBag(VillagerJob.Mine, item);
    //  A load short of six, the crate's room, is tipped with no wage.
    if (load >= loadUnits) {
        const wage = findWageGood(mineRate.batchGoods);
        mineRate.batchGoods[wage] = (mineRate.batchGoods[wage] ?? 0) - 1;
    }
    mineRate.labourSeconds = mineRound.sources * sourceSeconds * share;
    mineRate.readySeconds =
        Math.max(
            0,
            mineRound.backSeconds - (mineRound.sources - 1) * sourceSeconds,
        ) * share;
    mineRate.longestStepSeconds = sourceSeconds;
    return findProductiveRate(mineRate, mineGoods.goods);
}

/** Rounds `goods`, which sum to the whole `units`, to whole counts with
 *  the same sum: each down, then one more to the largest remainders. */
function roundToWhole(goods: Partial<Record<FarmItem, number>>, units: number) {
    let left = units;
    for (const item of mineGoods.goods) {
        const whole = Math.floor(goods[item] ?? 0);
        remainders[item] = (goods[item] ?? 0) - whole;
        goods[item] = whole;
        left -= whole;
    }
    for (; left > 0; left--) {
        let most: FarmItem = mineGoods.goods[0];
        for (const item of mineGoods.goods)
            if ((remainders[item] ?? 0) > (remainders[most] ?? 0)) most = item;
        goods[most] = (goods[most] ?? 0) + 1;
        remainders[most] = -1;
    }
}

//  Each good's share past its whole count, written in place by each
//  rounding.
const remainders: Partial<Record<FarmItem, number>> = {};

//  What a batch's claim takes, written in place by each claim.
const claimedCart: Partial<Record<FarmItem, number>> = {};

/** Takes her cart's goods into the batch whose rate counted them, as her
 *  labour on it starts. */
function claimMineBatch(step: AuthoritativeStep, land: JobLand) {
    for (const item of mineGoods.goods) {
        const count = land.countBag(VillagerJob.Mine, item);
        claimedCart[item] = count;
        if (count > 0)
            land.removeBagGoods(step, VillagerJob.Mine, { item, count });
    }
    return claimedCart;
}

/** Tips her cart as a run starts, where a tip is due, as `tipCart`
 *  tips it in play, so a cart full or filling the crate's room lands
 *  before her next source. What stays in her cart, the run's first batch
 *  takes. */
function startMineRun(
    step: AuthoritativeStep,
    land: JobLand,
    { run, isMapStood }: RunStartOptions,
) {
    let load = 0;
    for (const item of mineGoods.goods) {
        cartGoods[item] = land.countBag(VillagerJob.Mine, item);
        load += cartGoods[item];
    }
    const room = mineOutlet.readRoom(land);
    if (!isLoadDue(load, room, false)) return;
    const wage = readTip(cartGoods, room);
    if (wage)
        land.removeBagGoods(step, VillagerJob.Mine, { item: wage, count: 1 });
    for (const item of mineGoods.goods) {
        const count = tipped[item] ?? 0;
        if (count <= 0) continue;
        land.removeBagGoods(step, VillagerJob.Mine, { item, count });
        mineOutlet.land(step, land, { item, count, run, isMapStood });
    }
}

const mineOutlet = defineCrateOutlet(VillagerJob.Mine, mineJobRules.crateRoom);

/** Whether her job can be given: once the drift is open, as the design
 *  sets her hire. */
const isMineOpen = (world: World) => isMouthOpen(world, MineDoor.West);

//  Written in place by each call.
const spentSources = { ids: new Set<string>(), units: 0 };

/** Adds `source` to those her last load spent, while the load's units
 *  are not yet counted, where it stands whole and is hers. */
function countSpentSource(source: Readonly<LandSource>) {
    const node = findSpotNode(source.id);
    const gives = node && mineNodeRules[node]?.gives;
    if (spentSources.units <= 0 || !gives || !source.isWhole) return;
    if (!isRunSource(source)) return;
    spentSources.ids.add(source.id);
    spentSources.units -= (gives.min + gives.max) / 2;
}

/** Leaves the sources her last load took spent at its landing: whole ones
 *  of hers, each its mean yield, until the load's units are counted. */
// ponytail: the load's sources in the layout's order, not her round's,
// from those whole at the arrival, not those the load drew on. So a short
// absence may show another seam spent than the one she took, or one that
// grew back after the load. Keeping the load's source keys on the cursor
// makes it exact.
function leaveMineSources(
    step: AuthoritativeStep,
    land: StandingJobLand,
    { atSeconds, units }: LeaveStationsOptions,
) {
    spentSources.ids.clear();
    spentSources.units = units;
    land.eachSource(countSpentSource);
    land.spendSources(step, { keys: spentSources.ids, atSeconds });
}

/** Isla's job in the mine's inside: the copper workings' seams and
 *  boulders mined into her cart, tipped six at a time into the crate by
 *  the landing. */
export const mineJob: JobKind = {
    map: FarmMap.MineInside,
    goods: mineGoods.goods,
    outlet: mineOutlet,
    isOpen: isMineOpen,
    hireLine: "Hire to mine the workings",
    readMissing: (world) =>
        isMineOpen(world)
            ? null
            : "Mines the workings once the drift is opened",
    stackLine: "Tipping the cart",
    readWork: readMineWork,
    work: (step, station, isla) =>
        station.has(JobCrateTrait)
            ? tipCart(step, station, isla)
            : workSource(step, station, isla),
    readRate: readMineRate,
    startRun: startMineRun,
    claimBatch: claimMineBatch,
    isClaimedAtLanding: true,
    isCarriedByRate: true,
    leaveStations: leaveMineSources,
};
