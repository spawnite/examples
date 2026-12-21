import {
    createQuery,
    defineTargetRule,
    NpcTrait,
    TargetKind,
    type TargetFilter,
    findEntity,
    measureLength,
    readEach,
    readField,
    readTrait,
    TransformTrait,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import { countCargo, hasCargoRoom, readCargo } from "@spawnite/engine/carrying";
import {
    findPressPart,
    findSocket,
    SocketTrait,
    readJuicery,
    findIslandCrate,
    HandleTrait,
    PressTrait,
    SpoutTrait,
} from "../juice/stations";
import { isPressOpen } from "../juice/upgrades";
import {
    findHopper,
    isHopperRefusing,
    isPressRunning,
    readFruitKind,
} from "../juice/hoppers";
import {
    isIslandPeopled,
    FruitStandTrait,
    isVisitingCharacter,
} from "../juice/stationUsers";
import { isFruitStandOpen } from "../juice/treasury";
import {
    IslandWorkerTrait,
    HelpersTrait,
    HopperSide,
    OrderKind,
    OrderStage,
    workerSpeed,
} from "./helpers";
import {
    fruitStandStand,
    crateSpot,
    presses,
    sockets,
    handleSpot,
    westHopperSpot,
    type Spot,
} from "../land/layout";
import { standWorkers } from "../juice/stand";
import { HidingPlaceTrait, PageSlotTrait, WildTreeTrait } from "../trail/trail";
import { characters } from "@spawnite/engine/characters";
import { OrderTrait, readOrder, WorkerTrait } from "@spawnite/engine/orders";
import {
    readTreeStand,
    readSpoutStand,
    readHopperSpot,
    hopperSides,
    askedHopper,
    findWorkerHopper,
    deliveryKinds,
    readDeliverySpot,
    isWanted,
    findDeliverySpout,
    type WorkerOrder,
} from "./workplaces";
import {
    trailPlaces,
    boardIndex,
    findTrailIndex,
    readTrailSpot,
    findTrailStore,
    isFindWaiting,
} from "./trailStops";

/** Who takes a find from its place or files a page: a player's
 *  character, or a worker on a Search order, at its own place on the way
 *  out and at a page slot on the way home. */
const workerFinder = defineTargetRule(
    "workerFinder",
    (world, station, candidate) => {
        if (!candidate.has(IslandWorkerTrait))
            return (
                !candidate.has(NpcTrait) &&
                !isVisitingCharacter(world, candidate)
            );
        const order = readWorkerOrder(candidate);
        if (order?.kind !== OrderKind.Search || !isIslandPeopled(world))
            return false;
        if (order.stage === OrderStage.Deliver)
            return station.has(PageSlotTrait);
        const place = trailPlaces[order.index];
        return (
            readField(station, HidingPlaceTrait, "place") === place ||
            readField(station, WildTreeTrait, "tree") === place
        );
    },
);

/** The `targets` of the trail's stores and the presses' page slots. */
export const trailTargets: TargetFilter = [
    TargetKind.ControlledCharacters,
    characters.collisionLayers.npcs,
    workerFinder,
];

/** Whether an order of `kind` at `index` has work for a worker now. */
export function isOrderWorkAvailable(
    world: World,
    kind: OrderKind,
    index: number,
) {
    if (kind === OrderKind.Pick) {
        const tree = findSocket(world, index);
        const socket = tree && readTrait(tree, SocketTrait);
        if (!tree || !socket?.planted) return false;
        if (countCargo(tree) === 0) return false;
        if (isFruitStandOpen(world)) return true;
        const [x, z] = sockets[index].spot;
        return findWorkerHopper(world, { x, y: 0, z }, socket.fruit) !== null;
    }
    if (kind === OrderKind.Carry) {
        const spout = findPressPart(world, { part: "spout", press: index });
        //  Bottles the moored boat wants are the boat's to load, so no tap
        //  or worker sells them at the counter.
        return (
            !!spout &&
            countCargo(spout) > 0 &&
            !isWanted(world, OrderKind.Load, readCargo(spout))
        );
    }
    if (kind === OrderKind.Hold) {
        const handle = findPressPart(world, { part: "handle", press: index });
        return (
            !!handle &&
            isPressRunning(world, index) &&
            !readField(handle, HandleTrait, "holder")
        );
    }
    if (deliveryKinds.has(kind)) return findDeliverySpout(world, kind) >= 0;
    if (kind === OrderKind.Search) return isFindWaiting(world, index);
    //  A Deposit's work is the fruit its islander holds, which
    //  `isDepositAvailable` reads.
    if (kind === OrderKind.Deposit) return false;
    //  The island crate's goods are the world's recovery store.
    if (kind === OrderKind.Crate) return countCargo(world) > 0;
    return false;
}

export const islandWorkerQuery = /*#__PURE__*/ createQuery(IslandWorkerTrait);
//  Every islander that takes orders: the workers and the players' own.
const workerQuery = /*#__PURE__*/ createQuery(WorkerTrait);
export const helpersQuery = /*#__PURE__*/ createQuery(HelpersTrait);

/** Where an order's goods are, as its station stands: a tree, a spout,
 *  a handle or the island crate. */
export function readOrderSpot(kind: OrderKind, index: number): Spot {
    if (kind === OrderKind.Pick) return readTreeStand(index);
    if (kind === OrderKind.Hold) return handleSpot(index);
    if (kind === OrderKind.Crate) return crateSpot;
    if (kind === OrderKind.Search) return readTrailSpot(index);
    return readSpoutStand(index);
}

/** The station an order of `kind` at `index` names: the tree, the spout,
 *  the handle, the island crate or the trail's store; null for none. */
export function findOrderStation(world: World, kind: OrderKind, index: number) {
    if (kind === OrderKind.Pick) return findSocket(world, index) ?? null;
    if (kind === OrderKind.Hold)
        return findPressPart(world, { part: "handle", press: index }) ?? null;
    if (kind === OrderKind.Crate) return findIslandCrate(world) ?? null;
    if (kind === OrderKind.Search) return findTrailStore(world, index) ?? null;
    if (kind === OrderKind.Deposit) return findDepositStation(world, index);
    return findPressPart(world, { part: "spout", press: index }) ?? null;
}

/** The socket or press number, or the trail place's index, that
 *  `station` names for an order of `kind`; -1 for none. */
export function readStationIndex(kind: OrderKind, station: Entity | null) {
    if (!station) return -1;
    if (kind === OrderKind.Pick)
        return readField(station, SocketTrait, "socket") ?? -1;
    if (kind === OrderKind.Hold)
        return readField(station, HandleTrait, "press") ?? -1;
    if (kind === OrderKind.Crate) return 0;
    if (kind === OrderKind.Deposit)
        return station.has(FruitStandTrait)
            ? depositStandIndex
            : (readField(station, PressTrait, "press") ?? -1);
    if (kind === OrderKind.Search) {
        const place =
            readField(station, HidingPlaceTrait, "place") ??
            readField(station, WildTreeTrait, "tree");
        return place === undefined ? boardIndex : findTrailIndex(place);
    }
    return readField(station, SpoutTrait, "press") ?? -1;
}

export const orderKinds = Object.values(OrderKind);
export const orderStages = Object.values(OrderStage);

//  The order `readWorkerOrder` reads into, refilled by the next read, so a
//  step's reads make no object per worker.
const workerOrder: WorkerOrder = {
    kind: OrderKind.Pick,
    index: 0,
    stage: OrderStage.Fetch,
    socket: -1,
    player: null,
};

/** `worker`'s order, or undefined while it works none. Refilled by the next
 *  read: copy what you keep. */
export function readWorkerOrder(worker: Entity): WorkerOrder | undefined {
    const order = readOrder(worker);
    if (!order) return undefined;
    const kind = orderKinds.find((each) => each === order.kind);
    const stage = orderStages.find((each) => each === order.stage);
    if (!kind || !stage) return undefined;
    workerOrder.kind = kind;
    workerOrder.index = readStationIndex(kind, order.station);
    workerOrder.stage = stage;
    workerOrder.socket =
        (order.stageStation &&
            readField(order.stageStation, SocketTrait, "socket")) ??
        -1;
    workerOrder.player = order.player;
    return workerOrder;
}

/** The orders whose station is read in the room, so a tap's index names
 *  none: one worker works the thing, whichever spout or crate it takes. */
const anyIndexKinds: ReadonlySet<OrderKind> = new Set([
    ...deliveryKinds,
    OrderKind.Crate,
]);

/** The thing each kind of order works, which takes `readMostIslanders`:
 *  a press's bottles and its handle are one press. */
const orderThings: Record<OrderKind, OrderKind> = {
    [OrderKind.Pick]: OrderKind.Pick,
    [OrderKind.Carry]: OrderKind.Carry,
    [OrderKind.Hold]: OrderKind.Carry,
    [OrderKind.Load]: OrderKind.Load,
    [OrderKind.Deliver]: OrderKind.Deliver,
    [OrderKind.Serve]: OrderKind.Serve,
    [OrderKind.Crate]: OrderKind.Crate,
    [OrderKind.Search]: OrderKind.Search,
    [OrderKind.Deposit]: OrderKind.Deposit,
};

/** An order as a tap names it: its kind and the socket, the press or the
 *  trail place. */
export interface OrderedIslanderOptions {
    kind: OrderKind;
    index: number;
}

/** The islander, a worker or a player's own, working the thing an order of
 *  `kind` at `index` works: the tree, the press by either job, the trail
 *  place, or the boat, the pavilion, the stand or the crate whatever
 *  their index; null while none is. */
export function findOrderedIslander(
    world: World,
    options: OrderedIslanderOptions,
): Entity | null {
    let found: Entity | null = null;
    readEach(world, workerQuery, (_traits, worker) => {
        if (found === null && isOrderedTo(worker, options)) found = worker;
    });
    return found;
}

/** The islanders working the thing an order of `kind` at `index` works. */
function countOrderedIslanders(world: World, options: OrderedIslanderOptions) {
    let count = 0;
    readEach(world, workerQuery, (_traits, worker) => {
        if (isOrderedTo(worker, options)) count++;
    });
    return count;
}

function isOrderedTo(worker: Entity, options: OrderedIslanderOptions) {
    const order = readWorkerOrder(worker);
    return !!order && isSameThing(order, options);
}

/** Whether two orders work one thing, as `orderThings` and
 *  `anyIndexKinds` read it. */
export function isSameThing(
    order: OrderedIslanderOptions,
    other: OrderedIslanderOptions,
) {
    return (
        orderThings[order.kind] === orderThings[other.kind] &&
        (anyIndexKinds.has(other.kind) || order.index === other.index)
    );
}

/** Whether the thing an order of `kind` at `index` works has its most
 *  islanders at it. */
export function isThingFull(world: World, options: OrderedIslanderOptions) {
    return (
        countOrderedIslanders(world, options) >= readMostIslanders(options.kind)
    );
}

/** The islanders a thing an order of `kind` works takes at once: the
 *  boat any loader a tap sends and a press or the fruit stand every
 *  player's basket, the stand `standWorkers`, any other one. */
export function readMostIslanders(kind: OrderKind) {
    if (kind === OrderKind.Load || kind === OrderKind.Deposit) return Infinity;
    return kind === OrderKind.Serve ? standWorkers : 1;
}

/** Where a worker stands toward the thing its order works. */
export enum WorkerPhase {
    /** On its way to the thing. */
    Walking = "walking",
    /** At the thing, taking its goods or putting them down. */
    Working = "working",
    /** Done at the thing, taking what it took to where it goes. */
    Leaving = "leaving",
}

export interface WorkerProgress {
    phase: WorkerPhase;
    /** Seconds until it reaches the thing while walking; 0 otherwise. */
    seconds: number;
}

/** Where `worker` stands toward the thing its order works, or null with no
 *  order. A delivery's thing is the boat, the pavilion or the stand, so
 *  its walk counts the spout on the way; any other order's thing is
 *  where it takes its goods from.
 *  ponytail: straight lines at a worker's pace, which a route round a
 *  fence outruns; the route's own length once the engine reads one out. */
export function readWorkerProgress(worker: Entity): WorkerProgress | null {
    const order = readWorkerOrder(worker);
    const record = readTrait(worker, OrderTrait);
    const feet = readField(worker, TransformTrait, "position");
    if (!order || !record || !feet) return null;
    const isDelivery = deliveryKinds.has(order.kind);
    const isLeaving = isDelivery
        ? order.stage === OrderStage.Sell
        : order.stage !== OrderStage.Fetch;
    if (isLeaving) return { phase: WorkerPhase.Leaving, seconds: 0 };
    //  A delivery's last leg reads its destination, not the stand: the
    //  stand moves there a step after the stage turns.
    const stand =
        isDelivery && order.stage === OrderStage.Deliver
            ? readDeliveryPoint(order.kind)
            : (record.stand ??
              readStationPoint(record.stageStation ?? record.station));
    if (!stand) return { phase: WorkerPhase.Working, seconds: 0 };
    const [x, z] = [stand[0], stand.at(-1) ?? 0];
    let metres = Math.max(
        0,
        measureLength(feet.x - x, feet.z - z) - record.reach,
    );
    if (isDelivery && order.stage === OrderStage.Fetch) {
        const [toX, , toZ] = readDeliverySpot(order.kind);
        metres += measureLength(toX - x, toZ - z);
    }
    return metres > 0
        ? { phase: WorkerPhase.Walking, seconds: metres / workerSpeed }
        : { phase: WorkerPhase.Working, seconds: 0 };
}

function readDeliveryPoint(kind: OrderKind): [number, number] {
    const [x, , z] = readDeliverySpot(kind);
    return [x, z];
}

function readStationPoint(station: Entity | null): [number, number] | null {
    const at = station && readField(station, TransformTrait, "position");
    return at ? [at.x, at.z] : null;
}

/** Whether a player's own islander, with what it holds, takes an order
 *  of `kind`: any with no fruit in hand, and with fruit in its basket another
 *  tree while it has room, the walk to drop the fruit off, or a handle,
 *  which takes no goods. Fruit stays in the basket between orders, so
 *  any other order waits for a worker or for the drop. */
export function isOrderOpenTo(islander: Entity, kind: OrderKind) {
    if (!readCargo(islander).some(({ cargo }) => readFruitKind(cargo)))
        return true;
    if (kind === OrderKind.Deposit || kind === OrderKind.Hold) return true;
    return kind === OrderKind.Pick && hasCargoRoom(islander, 1);
}

/** The fruit stand, or undefined before the island mounts. */
function findFruitStand(world: World) {
    return findEntity(world, fruitStandQuery);
}

const fruitStandQuery = /*#__PURE__*/ createQuery(FruitStandTrait);

/** The index a Deposit at the fruit stand names, past every press's. */
export const depositStandIndex = presses.length;

/** The station a Deposit at `index` walks to: the fruit stand while it
 *  buys, or press `index`'s west hopper, which names its press, while
 *  the press stands; null otherwise. */
export function findDepositStation(world: World, index: number) {
    if (index === depositStandIndex)
        return isFruitStandOpen(world) ? (findFruitStand(world) ?? null) : null;
    if (!isPressOpen(readJuicery(world), index)) return null;
    return findHopper(world, { press: index, side: HopperSide.West }) ?? null;
}

/** Where `carrier` puts fruit down on a Deposit at `index`: the fruit
 *  stand while it buys, or press `index`'s hopper that takes a fruit it
 *  holds, and otherwise the press's west hopper, where what no hopper
 *  takes goes into the island crate, as a worker's does, so a full press
 *  never holds the basket and with it the bottles. Null with no fruit, a
 *  closed stand or a press not bought. */
export function readDepositSpot(
    world: World,
    carrier: Entity,
    index: number,
): Spot | null {
    const goods = readCargo(carrier);
    const fruit = goods.some(({ cargo }) => readFruitKind(cargo));
    if (!fruit) return null;
    if (index === depositStandIndex)
        return isFruitStandOpen(world) ? fruitStandStand : null;
    if (!isPressOpen(readJuicery(world), index)) return null;
    return findTakingHopperSpot(world, goods, index) ?? westHopperSpot(index);
}

/** Whether a hopper of press `index` has room for a fruit `carrier`
 *  holds, so a drop-off there presses it rather than stores it. */
export function isPressTakingFruit(
    world: World,
    carrier: Entity,
    index: number,
) {
    return findTakingHopperSpot(world, readCargo(carrier), index) !== null;
}

/** The stand of press `index`'s hopper with room that takes one of
 *  `goods`' fruit, the west first, or null where neither does. */
export function findTakingHopperSpot(
    world: World,
    goods: ReturnType<typeof readCargo>,
    index: number,
): Spot | null {
    for (const side of hopperSides) {
        askedHopper.press = index;
        askedHopper.side = side;
        const hopper = findHopper(world, askedHopper);
        if (!hopper || !hasCargoRoom(hopper, 1)) continue;
        for (const { cargo } of goods) {
            const kind = readFruitKind(cargo);
            if (kind && !isHopperRefusing(world, askedHopper, kind))
                return readHopperSpot(askedHopper);
        }
    }
    return null;
}

/** Whether `worker` is one of the island's workers, not a player's own
 *  islander. */
export function isIslandWorker(worker: Entity) {
    return worker.has(IslandWorkerTrait);
}
