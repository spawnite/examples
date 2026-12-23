import {
    createQuery,
    emitEvent,
    findEntity,
    readGameSeconds,
    setTrait,
    type AuthoritativeStep,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import { addFarmCoins } from "./areaCoins";
import { removeItem } from "@spawnite/engine/inventory";
import { FieldAct, measureFieldAct } from "../kits/diorama-village";
import { FarmItem, itemPrices } from "./items";
import {
    findProductiveRate,
    JobBlock,
    measureWalkWays,
    VillagerJob,
    wageEvery,
    type JobKind,
    type JobOutlet,
    type JobRate,
    type JobWork,
    type OutletBatchOptions,
} from "./jobs";
import { readStandingLand } from "./jobLand";
import { type JobLand } from "./jobs/land";
import { findTill, TillTrait } from "./till";
import { findLarder, LarderKind, LarderTrait } from "./larder";
import { findLandPlayer } from "./landPlayer";
import { FarmMap } from "./maps";
import { isFoundryOpen } from "./foundry";
import {
    foundryStallGoods,
    ItemsSoldEvent,
    playFieldAct,
    stallGoods,
} from "./plot";
import {
    BerthTrait,
    findQuay,
    isQuayBuilt,
    loadShip,
    readQuayClockAt,
    readQuayReserve,
    readQuayWants,
    readSettledQuay,
    readShipReserve,
    readShipWants,
} from "./quay";
import { AwaySaleOutlet, countSold, tallyAwaySale } from "./tally";

//  The harbour's two standing jobs, the farm's rules and not the kit's:
//  the stallkeeper sells the store's goods at the square's produce stall,
//  and the quay hand carries them to the docked ship. Anno's market sells
//  what the warehouse holds and its port loads a ship from it; Hay Day's
//  roadside shop and its boat take from the barn. Both pay the player's
//  wallet, as the stall and the ship pay the player, less the villager's
//  wage of one coin in six. Every number
//  here was chosen by the dispatcher on the hill houses' numbers, for the
//  maintainer to tune after playing.

/** The stallkeeper's numbers. */
export const stallJobRules = {
    //  About 22 sales in a working day of 13.5 hours at the default
    //  clock, so the stall shows each sale.
    /** Seconds between two sales at the stall, one good a sale. */
    saleSeconds: 30,
    /** The goods a walk to the store fetches at most. */
    tray: 6,
};

/** The quay hand's numbers. */
export const quayJobRules = {
    /** The goods a walk from the store to the berth carries at most: a
     *  villager's bag in the village's jobs. */
    load: 6,
};

const berths = createQuery(BerthTrait);

/** The harbour's store once the quay stands, or undefined. */
const findStore = (world: World) => findLarder(world, LarderKind.Store);

/** The goods `land`'s store holds, or null where none stands. */
const readStoreGoods = (land: JobLand) =>
    land.readLarderGoods(LarderKind.Store);

/** Whether the store and the berth stand: the quay is built. */
const isHarbourOpen = (world: World) => isQuayBuilt(findQuay(world));

/** A harbour job's refusal before the quay stands: its duty, once the
 *  quay is built, or null where it stands. */
const readQuayHireRefusal = (world: World, duty: string) =>
    isHarbourOpen(world) ? null : `${duty} once the quay is built`;

/** The goods the stall buys once the foundry opens, the dearest first:
 *  what both jobs may ever carry. */
const harbourGoods = foundryStallGoods.map(({ item }) => item);

/** The goods the stall buys from the start, the dearest first. */
const steadyHarbourGoods = stallGoods.map(({ item }) => item);

/** The goods the jobs on `land` take from the store and sell at the till
 *  now, the dearest first: the ores only once the foundry opens, as the
 *  square's stall buys them. */
const readHarbourGoods = (land: JobLand) =>
    isFoundryOpen(land.world) ? harbourGoods : steadyHarbourGoods;

/** The coins a sale of `count` of `item` pays the player: the stall's
 *  price for each, less one coin in six of it, the keeper's wage. */
export function readTillPay(item: FarmItem, count: number) {
    const price = itemPrices[item] ?? 0;
    return count * (price - Math.floor(price / wageEvery));
}

/** What the day's ship still asks, which the stallkeeper leaves in the
 *  store, as `readShipReserve` reads it once for a scan of the goods. */
type ShipReserve = ReturnType<typeof readShipReserve>;

/** The farm's clock `land` reads as now: a run's event's, or the
 *  world's. */
const readLandClock = (land: JobLand) =>
    readQuayClockAt(land.world, land.readNowHours());

/** What the stallkeeper leaves in the store for the ships: what the day's
 *  ship still asks at `land`'s now, live and at each event of a run of
 *  skipped time alike, since the run steps the ships by their hours. */
function readStallReserve(land: JobLand): ShipReserve {
    const quay = land.readQuay();
    if (!quay) return {};
    const clock = readLandClock(land);
    return readQuayReserve(readSettledQuay(quay, clock), clock);
}

/** What the ship at `land`'s quay takes at its now, or null. */
function readLandShipWants(land: JobLand) {
    const quay = land.readQuay();
    return quay && readQuayWants(quay, readLandClock(land));
}

/** What the store holds of `item` that the stallkeeper may sell: all of
 *  it, less what the day's ship still asks, its `reserve`. */
function readSellable(land: JobLand, item: FarmItem, reserve: ShipReserve) {
    const held = readStoreGoods(land)?.[item] ?? 0;
    return Math.max(0, held - (reserve[item] ?? 0));
}

/** The dearest good the store holds that the stallkeeper may sell, or
 *  null. */
function findSellable(land: JobLand) {
    const reserve = readStallReserve(land);
    for (const item of readHarbourGoods(land))
        if (readSellable(land, item, reserve) > 0) return item;
    return null;
}

/** Whether the store holds any good the stall buys, kept or not. */
function isStoreStocked(land: JobLand) {
    const goods = readStoreGoods(land);
    return (
        !!goods && readHarbourGoods(land).some((item) => (goods[item] ?? 0) > 0)
    );
}

/** The dearest good the stall buys that `job`'s villager on `land`
 *  carries, or null. */
const findCarried = (land: JobLand, job: VillagerJob) =>
    readHarbourGoods(land).find((item) => land.countBag(job, item) > 0) ?? null;

/** The units the stallkeeper on `land` carries of the goods the stall
 *  buys. */
const countCarried = (land: JobLand) =>
    readHarbourGoods(land).reduce(
        (sum, item) => sum + land.countBag(VillagerJob.Stall, item),
        0,
    );

/** Moves up to `most` units into `job`'s villager's bag from `land`'s
 *  store, each good's count from `readCount`, the dearest first; the
 *  units moved. */
function moveStoreGoods(
    step: AuthoritativeStep,
    land: JobLand,
    { job, most, readCount }: TakeStoreGoodsOptions,
) {
    let left = most;
    for (const item of readHarbourGoods(land)) {
        const count = Math.min(
            left,
            readCount(item),
            land.countBagSpace(job, item),
        );
        if (count <= 0) continue;
        const taken = land.takeLarderGoods(step, LarderKind.Store, {
            item,
            count,
        });
        if (taken > 0) land.addBagGoods(step, job, { item, count: taken });
        left -= taken;
    }
    return most - left;
}

/** Takes up to `most` units into `villager`'s bag from the store, as
 *  `moveStoreGoods` does, with a stoop; whether it took any. */
function takeStoreGoods(
    step: AuthoritativeStep,
    store: Entity,
    villager: Entity,
    options: TakeStoreGoodsOptions,
) {
    const land = readStandingLand(step.world);
    if (moveStoreGoods(step, land, options) === 0) return false;
    playFieldAct(step, villager, store, FieldAct.Stoop);
    return true;
}

/** What `takeStoreGoods` and `moveStoreGoods` take: the job whose
 *  villager walks, the units at most, and how many of each good the walk
 *  may take. */
interface TakeStoreGoodsOptions {
    job: VillagerJob;
    most: number;
    readCount: (item: FarmItem) => number;
}

/** The stall's till as the stallkeeper's outlet: every sale pays the
 *  wallet. Its room is what she may sell: what she carries and the
 *  store's goods past what the day's ship asks, and none while the land
 *  has no player to pay. */
const tillOutlet: JobOutlet = {
    crateRoom: null,
    readRoom: (land) => {
        if (!findLandPlayer(land.world)) return 0;
        const reserve = readStallReserve(land);
        let room = countCarried(land);
        for (const item of readHarbourGoods(land))
            room += readSellable(land, item, reserve);
        return room;
    },
    //  A sale owns the good it claimed, which no longer counts as stock.
    readLandingRoom: (land) => (findLandPlayer(land.world) ? Infinity : 0),
    land: (step, land, { item, count, run, isMapStood }) => {
        const payee = findLandPlayer(step.world);
        if (!payee) return 0;
        const coins = readTillPay(item, count);
        addFarmCoins(step, payee, coins, FarmMap.Harbour);
        countSold(run, { job: VillagerJob.Stall, item, count, coins });
        if (!isMapStood)
            tallyAwaySale(step, step.world, {
                outlet: AwaySaleOutlet.Till,
                atHours: land.readNowHours(),
                items: { [item]: count },
                coins,
                job: VillagerJob.Stall,
            });
        return count;
    },
};

/** The stallkeeper's next station: the till while she carries goods,
 *  the store while it holds any she may sell, or why she waits: a store
 *  whose every good the ship still asks, or an empty one. */
function readStallWork(world: World): JobWork {
    const land = readStandingLand(world);
    if (findCarried(land, VillagerJob.Stall))
        return { station: findTill(world) ?? null, blocked: null };
    const store = findStore(world);
    if (store && findSellable(land)) return { station: store, blocked: null };
    return {
        station: null,
        blocked: isStoreStocked(land)
            ? JobBlock.StoreKeptForShip
            : JobBlock.StoreEmpty,
    };
}

/** One sale at the till once its wait is over, the dearest good she
 *  carries; a wait still running keeps her at it. */
function sellAtTill(step: AuthoritativeStep, till: Entity, keeper: Entity) {
    const item = findCarried(readStandingLand(step.world), VillagerJob.Stall);
    const payee = findLandPlayer(step.world);
    if (!item || !payee) return false;
    const now = readGameSeconds(step.world);
    const record = till.get(TillTrait);
    if (!record) return false;
    if (now < record.readyAtSeconds) return true;
    removeItem(step, keeper, { item, count: 1 });
    const coins = readTillPay(item, 1);
    addFarmCoins(step, payee, coins, FarmMap.Harbour);
    setTrait(step, till, TillTrait, {
        readyAtSeconds: now + stallJobRules.saleSeconds,
    });
    playFieldAct(step, keeper, till, FieldAct.HandOver);
    emitEvent(
        step,
        ItemsSoldEvent,
        { item, count: 1, coins, by: keeper },
        { entity: till },
    );
    return true;
}

//  The read below's scratch, written in place by each read.
const stallRate: JobRate = {
    labourSeconds: 0,
    readySeconds: 0,
    longestStepSeconds: 0,
    batchGoods: {},
};

/** The stallkeeper's pace through skipped time: a batch is one sale of
 *  the dearest good she carries, handed over as she reaches the till, or
 *  else of the dearest she may sell from the store after the walk to it
 *  and back that fetches a tray, the rest of it then carried. The till's
 *  wait after each sale is the job's `stationWaitSeconds`. */
function readStallRate(land: JobLand): JobRate | null {
    const till = land.findTillPlace();
    const carried = findCarried(land, VillagerJob.Stall);
    const item = carried ?? findSellable(land);
    if (!till || !item) return null;
    const speed = land.readVillager(VillagerJob.Stall)?.speed ?? 0;
    const handOver = measureFieldAct(FieldAct.HandOver).seconds;
    stallRate.labourSeconds = handOver;
    stallRate.longestStepSeconds = handOver;
    if (!carried) {
        const store = land.findLarderPlace(LarderKind.Store);
        if (!store) return null;
        const [there, back] = measureWalkWays({
            speed,
            from: till,
            to: store,
        });
        const stoop = measureFieldAct(FieldAct.Stoop).seconds;
        //  The tray's first sale pays the whole walk, as live play sells
        //  nothing until she is back, and the rest sell at the till's
        //  wait from her bag.
        stallRate.labourSeconds += there + stoop + back;
        stallRate.longestStepSeconds = Math.max(there + stoop, back + handOver);
    }
    for (const good of Object.keys(stallRate.batchGoods) as FarmItem[])
        delete stallRate.batchGoods[good];
    stallRate.batchGoods[item] = 1;
    return findProductiveRate(stallRate, harbourGoods);
}

/** What `claimRateBatch` takes: the job, and the rate it last read. */
interface ClaimRateBatchOptions {
    job: VillagerJob;
    rate: JobRate;
}

//  The claim below's scratch, written in place by each claim.
const claimed: Partial<Record<FarmItem, number>> = {};

/** Takes the batch `rate` last read out of `job`'s villager's bag, the
 *  rest out of the store, as the batch starts, so a job that draws on the
 *  same stock later finds it gone and the batch lands what it took; what
 *  it took. The rate's scratch still holds the batch, since the run
 *  claims right after it reads the rate. */
function claimRateBatch(
    step: AuthoritativeStep,
    land: JobLand,
    { job, rate }: ClaimRateBatchOptions,
): Readonly<Partial<Record<FarmItem, number>>> {
    for (const item of Object.keys(claimed) as FarmItem[]) delete claimed[item];
    for (const [item, count] of Object.entries(rate.batchGoods) as [
        FarmItem,
        number,
    ][]) {
        const carried = Math.min(count, land.countBag(job, item));
        if (carried > 0)
            land.removeBagGoods(step, job, { item, count: carried });
        const taken =
            count > carried
                ? land.takeLarderGoods(step, LarderKind.Store, {
                      item,
                      count: count - carried,
                  })
                : 0;
        claimed[item] = carried + taken;
    }
    return claimed;
}

/** The stallkeeper's job on the harbour: the store's goods sold one at a
 *  time at the produce stall, never what the day's ship still asks. */
export const stallJob: JobKind = {
    map: FarmMap.Harbour,
    goods: harbourGoods,
    outlet: tillOutlet,
    isOpen: isHarbourOpen,
    hireLine: "Hire to keep the produce stall",
    readMissing: (world) => readQuayHireRefusal(world, "Keeps the stall"),
    stackLine: "Selling",
    readWork: readStallWork,
    work: (step, station, keeper) => {
        if (station.has(TillTrait)) return sellAtTill(step, station, keeper);
        const land = readStandingLand(step.world);
        if (!station.has(LarderTrait) || findCarried(land, VillagerJob.Stall))
            return false;
        const reserve = readShipReserve(step.world);
        return takeStoreGoods(step, station, keeper, {
            job: VillagerJob.Stall,
            most: stallJobRules.tray,
            readCount: (item) => readSellable(land, item, reserve),
        });
    },
    readRate: readStallRate,
    stationWaitSeconds: stallJobRules.saleSeconds,
    findFirstStation: (land) =>
        findCarried(land, VillagerJob.Stall)
            ? land.findTillPlace()
            : land.findLarderPlace(LarderKind.Store),
    isCarriedByRate: true,
    //  A batch the rate read from the store fetches a tray into her bag
    //  first, and each sale claims its good from her bag as it starts,
    //  and the till's wait starts again from the return, so the time
    //  away's last sale is never followed by one at once.
    claimBatch: (step, land) => {
        if (!findCarried(land, VillagerJob.Stall)) {
            const reserve = readStallReserve(land);
            moveStoreGoods(step, land, {
                job: VillagerJob.Stall,
                most: stallJobRules.tray,
                readCount: (item) => readSellable(land, item, reserve),
            });
        }
        land.setTillReadyAt(
            step,
            land.readNowSeconds() + stallJobRules.saleSeconds,
        );
        return claimRateBatch(step, land, {
            job: VillagerJob.Stall,
            rate: stallRate,
        });
    },
    //  Her last sale came before the leaving, so the till's wait from the
    //  leaving ends no sooner than live play's.
    startRun: (step, land) => {
        land.setTillReadyAt(
            step,
            land.readNowSeconds() + stallJobRules.saleSeconds,
        );
    },
    //  A tray the run ended inside goes back to her bag, and live play
    //  sold its last sale under a sale's wait before the end, so the
    //  till's wait from the end comes no sooner than live play's.
    endRun: (step, land) => {
        land.setTillReadyAt(
            step,
            land.readNowSeconds() + stallJobRules.saleSeconds,
        );
    },
};

/** Loads what the ship asks of `goods` as one load, paid with one wage
 *  on the whole, as `loadShip` hands a load over live; each good's count
 *  it loaded. */
function landShipLoad(
    step: AuthoritativeStep,
    land: JobLand,
    { goods, run }: OutletBatchOptions,
) {
    const wants = readLandShipWants(land);
    const items: Partial<Record<FarmItem, number>> = {};
    for (const [item, count] of Object.entries(goods) as [FarmItem, number][]) {
        const wanted = Math.min(count, wants?.[item] ?? 0);
        if (wanted > 0) items[item] = wanted;
    }
    if (Object.keys(items).length === 0) return items;
    const coins = land.addShipLoad(step, VillagerJob.Quay, {
        items,
        keepEvery: wageEvery,
        payee: findLandPlayer(land.world),
    });
    //  The load's coins count once, on its first good.
    let paid = coins;
    for (const [item, count] of Object.entries(items) as [FarmItem, number][]) {
        countSold(run, { job: VillagerJob.Quay, item, count, coins: paid });
        paid = 0;
    }
    return items;
}

/** The docked ship as the quay hand's outlet: each load pays the wallet,
 *  and the full ship its bonus. Its room is what the ship still asks,
 *  and none while the land has no player to pay. */
const shipOutlet: JobOutlet = {
    crateRoom: null,
    readRoom: (land) => {
        if (!findLandPlayer(land.world)) return 0;
        const wants = readLandShipWants(land);
        let room = 0;
        for (const count of Object.values(wants ?? {})) room += count ?? 0;
        return room;
    },
    land: (step, land, { item, count, ...options }) =>
        landShipLoad(step, land, { goods: { [item]: count }, ...options })[
            item
        ] ?? 0,
    landBatch: landShipLoad,
};

/** What the ship still asks that the store holds, by item. */
function readStoreWants(land: JobLand) {
    const wants = readLandShipWants(land);
    const store = readStoreGoods(land);
    if (!wants || !store) return null;
    const ready: Partial<Record<FarmItem, number>> = {};
    let isReady = false;
    for (const [item, need] of Object.entries(wants) as [FarmItem, number][]) {
        const count = Math.min(need, store[item] ?? 0);
        if (count <= 0) continue;
        ready[item] = count;
        isReady = true;
    }
    return isReady ? ready : null;
}

/** Whether the quay hand on `land` carries any good the ship still
 *  asks. */
function isCarryingShipGoods(land: JobLand) {
    const wants = readLandShipWants(land);
    return (
        !!wants &&
        (Object.keys(wants) as FarmItem[]).some(
            (item) => land.countBag(VillagerJob.Quay, item) > 0,
        )
    );
}

/** The quay hand's next station: the berth while he carries what the
 *  ship asks, the store while it holds any of it, or why he waits. */
function readQuayWork(world: World): JobWork {
    const land = readStandingLand(world);
    if (!readShipWants(world, findQuay(world)))
        return { station: null, blocked: JobBlock.NoShip };
    if (isCarryingShipGoods(land))
        return {
            station: findEntity(world, berths) ?? null,
            blocked: null,
        };
    const store = findStore(world);
    if (store && readStoreWants(land)) return { station: store, blocked: null };
    return {
        station: null,
        blocked: isStoreStocked(land)
            ? JobBlock.StoreLacksShipGoods
            : JobBlock.StoreEmpty,
    };
}

//  The read below's scratch, written in place by each read.
const quayRate: JobRate = {
    labourSeconds: 0,
    readySeconds: 0,
    longestStepSeconds: 0,
    batchGoods: {},
};

/** The first good the ship asks that the store holds, and how many a
 *  load carries of it, or null: a load carries one good, live and
 *  through a run. */
function readNextLoad(land: JobLand) {
    const ready = readStoreWants(land);
    if (!ready) return null;
    const [item, count] = Object.entries(ready)[0] as [FarmItem, number];
    return { item, count: Math.min(count, quayJobRules.load) };
}

/** The quay hand's pace through skipped time: a batch is the load he
 *  carries of what the ship asks, after the walk from the store to the
 *  berth and a hand-over, as no part of that walk is shorter. Else it is
 *  one load of the first good the ship asks that the store holds, its
 *  walk from the store to the berth and back, a stoop at the store and a
 *  hand-over at the ship. */
function readQuayRate(land: JobLand): JobRate | null {
    const berth = land.findBerthPlace();
    const store = land.findLarderPlace(LarderKind.Store);
    const wants = readLandShipWants(land);
    if (!berth || !store || !wants) return null;
    const speed = land.readVillager(VillagerJob.Quay)?.speed ?? 0;
    const [walk, walkBack] = measureWalkWays({
        speed,
        from: store,
        to: berth,
    });
    const handOver = measureFieldAct(FieldAct.HandOver).seconds;
    for (const good of Object.keys(quayRate.batchGoods) as FarmItem[])
        delete quayRate.batchGoods[good];
    for (const [item, need] of Object.entries(wants) as [FarmItem, number][]) {
        const carried = Math.min(need, land.countBag(VillagerJob.Quay, item));
        if (carried > 0) quayRate.batchGoods[item] = carried;
    }
    if (Object.keys(quayRate.batchGoods).length > 0) {
        quayRate.labourSeconds = walk + handOver;
        quayRate.longestStepSeconds = walk + handOver;
        return findProductiveRate(quayRate, harbourGoods);
    }
    const load = readNextLoad(land);
    if (!load) return null;
    const acts = measureFieldAct(FieldAct.Stoop).seconds + handOver;
    quayRate.labourSeconds = walk + walkBack + acts;
    quayRate.longestStepSeconds = Math.max(walk, walkBack) + acts;
    quayRate.batchGoods[load.item] = load.count;
    return findProductiveRate(quayRate, harbourGoods);
}

/** The quay hand's job on the harbour: the store's goods the docked ship
 *  asks, carried to the berth a load at a time. */
export const quayJob: JobKind = {
    map: FarmMap.Harbour,
    goods: harbourGoods,
    outlet: shipOutlet,
    isOpen: isHarbourOpen,
    hireLine: "Hire to load the ships",
    readMissing: (world) => readQuayHireRefusal(world, "Loads the ships"),
    stackLine: "Loading the ship",
    readWork: readQuayWork,
    work: (step, station, hand) => {
        if (station.has(BerthTrait)) {
            const quay = findQuay(step.world);
            const payee = findLandPlayer(step.world);
            const loaded =
                quay &&
                payee &&
                loadShip(step, quay, hand, { keepEvery: wageEvery, payee });
            if (!loaded) return false;
            playFieldAct(step, hand, station, FieldAct.HandOver);
            return true;
        }
        const land = readStandingLand(step.world);
        if (!station.has(LarderTrait) || isCarryingShipGoods(land))
            return false;
        //  One good a load, as a run counts a batch, so the wage rounds
        //  alike live and through the time away.
        const load = readNextLoad(land);
        return (
            !!load &&
            takeStoreGoods(step, station, hand, {
                job: VillagerJob.Quay,
                most: load.count,
                readCount: (item) => (item === load.item ? load.count : 0),
            })
        );
    },
    readRate: readQuayRate,
    findFirstStation: (land) =>
        isCarryingShipGoods(land)
            ? land.findBerthPlace()
            : land.findLarderPlace(LarderKind.Store),
    isCarriedByRate: true,
    claimBatch: (step, land) =>
        claimRateBatch(step, land, { job: VillagerJob.Quay, rate: quayRate }),
};
