import {
    createQuery,
    definePlugin,
    findEntity,
    defineSystem,
    measureLength,
    Phase,
    readEach,
    readEvents,
    readField,
    readTrait,
    setTrait,
    TransformTrait,
    type AuthoritativeStep,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import { CarrierTrait, countCargo, readCargo } from "@spawnite/engine/carrying";
import {
    endOrder,
    giveOrder,
    isWorkerIdle,
    OrderEndedEvent,
    OrderQueueTrait,
    orders,
    OrderTrait,
    WorkerTrait,
} from "@spawnite/engine/orders";
import type { Vector3Like } from "three";
import {
    BoatState,
    boatRows,
    BoatTrait,
    countLacking,
    findBoat,
} from "../dock/boat";
import {
    findHelpers,
    findPressPart,
    findSocket,
    readHelpers,
    readJuicery,
    SocketTrait,
    SpoutTrait,
} from "../juice/stations";
import { blends } from "../juice/recipes";
import { countOpenPresses } from "../juice/hoppers";
import { isIslandPeopled } from "../juice/stationUsers";
import { workerOrders, workers } from "./workers";
import { findDeliverySpout, isHopperTaking, isWanted } from "./workplaces";
import {
    findOrderStation,
    isOrderWorkAvailable,
    readWorkerOrder,
} from "./orderState";
import {
    HelpersTrait,
    isChoreTaught,
    IslandWorkerTrait,
    OrderKind,
    OrderStage,
    readChoreBit,
    teachableChores,
} from "./helpers";
import { sockets, type Fruit } from "../land/layout";
import { isGolden } from "../juice/golden";
import {
    findStand,
    isReservedAtStand,
    isRushOn,
    RushTrait,
    standWorkers,
} from "../juice/stand";

//  The workers work on their own: with nobody tapping, each free worker takes
//  the next chore by a fixed order, the moored boat, bottles at a spout, a
//  ripe tree, then a running press's free handle, the nearest first within
//  each, and stands at home when none waits. So the island plays itself
//  while the player watches, as Eatventure's staff take the next waiting
//  customer and Stardew Valley's Junimos harvest what is ripe. A worker on
//  a handle no tap sent lets go the moment other work waits. A chore no
//  player sent credits nobody, as a hire's work does. A worker picks a
//  tree whose fruit is asked for before a nearer one, and a rush takes
//  the first worker off its chores to serve the stand alone, while any
//  other walks asked bottles there rather than to the counter.

/** The chores a free worker takes, in the order it takes them. */
const choreKinds = [
    OrderKind.Load,
    OrderKind.Carry,
    OrderKind.Pick,
    OrderKind.Hold,
] as const;

/** The worker a rush takes off its chores to serve the stand alone, by its
 *  `IslandWorkerTrait` index: the first the island bought. */
const standWorkerIndex = 0;

/** The thing an order works, which one islander works at a time: a
 *  press's bottles and its handle are one press. The boat is no such
 *  thing: it takes loaders while it lacks bottles. */
const choreThings: Partial<Record<OrderKind, OrderKind>> = {
    [OrderKind.Carry]: OrderKind.Carry,
    [OrderKind.Hold]: OrderKind.Carry,
    [OrderKind.Pick]: OrderKind.Pick,
};

const workerQuery = /*#__PURE__*/ createQuery(WorkerTrait);
const islandWorkerQuery = /*#__PURE__*/ createQuery(
    IslandWorkerTrait,
    TransformTrait,
);

/** Whether an islander other than `self` works the thing an order of
 *  `kind` at `index` works. */
function isClaimedByOther(
    world: World,
    kind: OrderKind,
    index: number,
    self: Entity,
) {
    const thing = choreThings[kind];
    let isClaimed = false;
    readEach(world, workerQuery, (_traits, worker) => {
        if (isClaimed || worker === self) return;
        const order = readWorkerOrder(worker);
        isClaimed =
            !!order &&
            choreThings[order.kind] === thing &&
            order.index === index;
    });
    return isClaimed;
}

//  Bottles of each boat row the moored boat lacks that no loader carries
//  or walks to fetch, written in place by `countUnpromised`.
const unpromised: number[] = [];

//  How many of each press's spout bottles, from the first, the loaders on
//  their way there take, written in place by `countUnpromised`.
const spoutTaken: number[] = [];

/** The boat row of a bottle of `cargo`, or -1 for none. */
function findBoatRow(cargo: string) {
    for (let row = 0; row < boatRows.length; row++)
        if (boatRows[row].juice.name === cargo) return row;
    return -1;
}

/** Takes up to `most` of `goods` from `from` on off `unpromised`, each
 *  from its own row, and returns how many it took: every bottle counts
 *  toward `most`, a surplus one too, since a basket fills with the
 *  spout's bottles in order whatever the boat lacks. */
function promise(
    goods: ReturnType<typeof readCargo>,
    from: number,
    most: number,
) {
    const end = Math.min(goods.length, from + most);
    for (let index = from; index < end; index++) {
        const row = findBoatRow(goods[index].cargo);
        if (row >= 0 && unpromised[row] > 0) unpromised[row]--;
    }
    return Math.max(0, end - from);
}

/** Fills `unpromised` with what the moored boat lacks of each juice that
 *  no loader but `self` already carries or walks to fetch: a loader
 *  counts what it carries, and on its way the spout's next bottles no
 *  loader before it takes, up to its basket's room. False with no boat
 *  moored. */
function countUnpromised(world: World, self: Entity) {
    const boat = findBoat(world);
    const record = boat && readTrait(boat, BoatTrait);
    if (!record || record.state !== BoatState.Moored) return false;
    for (let row = 0; row < boatRows.length; row++)
        unpromised[row] = Math.max(0, countLacking(record, row));
    spoutTaken.fill(0);
    readEach(world, workerQuery, (_traits, worker) => {
        if (worker === self) return;
        const order = readWorkerOrder(worker);
        if (order?.kind !== OrderKind.Load) return;
        const carried = readCargo(worker);
        promise(carried, 0, Infinity);
        if (order.stage !== OrderStage.Fetch) return;
        //  The spout its stage fetches from, which a reroute can move off
        //  the one its order named.
        const spout = readField(worker, OrderTrait, "stageStation");
        const press = spout ? readField(spout, SpoutTrait, "press") : undefined;
        const capacity = readField(worker, CarrierTrait, "capacity") ?? 0;
        if (!spout || press === undefined) return;
        const taken = spoutTaken[press] ?? 0;
        spoutTaken[press] =
            taken + promise(readCargo(spout), taken, capacity - carried.length);
    });
    return true;
}

/** The first open press whose spout holds a bottle no loader but `self`
 *  takes, of a juice the moored boat lacks that none has promised, or
 *  -1. */
function findUnpromisedSpout(world: World, self: Entity) {
    if (!countUnpromised(world, self)) return -1;
    const open = countOpenPresses(readJuicery(world));
    for (let press = 0; press < open; press++) {
        const spout = findPressPart(world, { part: "spout", press });
        if (!spout) continue;
        const goods = readCargo(spout);
        for (
            let index = spoutTaken[press] ?? 0;
            index < goods.length;
            index++
        ) {
            const row = findBoatRow(goods[index].cargo);
            if (row >= 0 && unpromised[row] > 0) return press;
        }
    }
    return -1;
}

/** The rush running at the stand, or undefined while none does. */
function readRunningRush(world: World) {
    const stand = findStand(world);
    const rush = stand && readTrait(stand, RushTrait);
    return isRushOn(rush) ? rush : undefined;
}

//  The fruits `readAskedFruits` reads into, refilled by the next read.
const askedFruits = new Set<Fruit>();

/** Adds the fruits boat row `row`'s juice is pressed from. */
function addRowFruits(row: number) {
    const { fruit, blend } = boatRows[row];
    if (fruit) askedFruits.add(fruit);
    if (blend) {
        askedFruits.add(blends[blend].west.fruit);
        askedFruits.add(blends[blend].east.fruit);
    }
}

/** The fruits of the juices the moored boat lacks and the stand's waiting
 *  customers ask for; empty while nothing is asked. Refilled by the next
 *  read.
 *  ponytail: a lack counts whatever the spouts already hold of it; the
 *  bottles on hand subtracted once a run shows the presses overshoot. */
function readAskedFruits(world: World): ReadonlySet<Fruit> {
    askedFruits.clear();
    const boat = findBoat(world);
    const record = boat && readTrait(boat, BoatTrait);
    if (record?.state === BoatState.Moored)
        for (let row = 0; row < boatRows.length; row++)
            if (countLacking(record, row) > 0) addRowFruits(row);
    const rush = readRunningRush(world);
    if (rush)
        for (const customer of rush.customers)
            if (customer.leftAtSeconds === null) addRowFruits(customer.ask);
    return askedFruits;
}

/** Where a chore waits: its kind and the socket or press. */
interface Chore {
    kind: OrderKind;
    index: number;
}

//  The chore `findChore` found, refilled by the next find.
const found: Chore = { kind: OrderKind.Pick, index: -1 };

/** Where the work of an order of `kind` at `index` stands. */
function readChoreSpot(world: World, kind: OrderKind, index: number) {
    const station = findOrderStation(world, kind, index);
    return station && readField(station, TransformTrait, "position");
}

/** Writes into `found` a Serve order at the first spout holding a bottle
 *  a waiting customer asks for, while the stand takes another worker and
 *  none is on its way to a spout, since a worker takes all the bottles
 *  there. False for none. */
function findServe(world: World) {
    let serving = 0;
    let isFetching = false;
    readEach(world, workerQuery, (_traits, worker) => {
        const order = readWorkerOrder(worker);
        if (order?.kind !== OrderKind.Serve) return;
        serving++;
        if (order.stage === OrderStage.Fetch) isFetching = true;
    });
    if (isFetching || serving >= standWorkers) return false;
    const spout = findDeliverySpout(world, OrderKind.Serve);
    if (spout < 0) return false;
    found.kind = OrderKind.Serve;
    found.index = spout;
    return true;
}

/** The first chore by rank that waits for `worker`, the nearest within its
 *  rank, as far as `lastKind`; null while none does. During a rush, a
 *  Serve comes before a Carry, and the stand's worker takes nothing else.
 *  Refilled by the next find: copy what you keep. */
function findChore(
    world: World,
    worker: Entity,
    lastKind: OrderKind,
): Chore | null {
    const at = readField(worker, TransformTrait, "position");
    if (!at) return null;
    const isRush = !!readRunningRush(world);
    if (
        isRush &&
        readField(worker, IslandWorkerTrait, "index") === standWorkerIndex
    )
        return findServe(world) ? found : null;
    const helpers = readHelpers(world);
    for (const kind of choreKinds) {
        //  A chore stays the players' until someone on the island did it.
        //  A rush's serving is the stand's own rule, taught or not.
        if (!isChoreTaught(helpers, kind)) {
            if (kind === OrderKind.Carry && isRush && findServe(world))
                return found;
            if (kind === lastKind) break;
            continue;
        }
        if (kind === OrderKind.Load) {
            const spout = findUnpromisedSpout(world, worker);
            if (spout >= 0) {
                found.kind = kind;
                found.index = spout;
                return found;
            }
        } else if (kind === OrderKind.Carry && isRush && findServe(world))
            return found;
        else if (kind === OrderKind.Pick) {
            const fruits = readAskedFruits(world);
            if (
                (fruits.size > 0 &&
                    findNearest(world, { worker, at, kind, fruits })) ||
                findNearest(world, { worker, at, kind })
            )
                return found;
        } else if (findNearest(world, { worker, at, kind })) return found;
        if (kind === lastKind) break;
    }
    return null;
}

/** Whether an order of `kind` at `index` has work: for a tree, planted
 *  and holding fruit a hopper takes, read from the tree first and with no
 *  allocation, since every idle worker asks it of every tree each step. */
function isChoreWaiting(world: World, kind: OrderKind, index: number) {
    if (kind !== OrderKind.Pick)
        return isOrderWorkAvailable(world, kind, index);
    const tree = findSocket(world, index);
    const socket = tree && readTrait(tree, SocketTrait);
    if (!tree || !socket?.planted || countCargo(tree) === 0) return false;
    return isHopperTaking(world, socket.fruit);
}

/** What `findNearest` takes: for a Pick, the fruits it keeps to, every
 *  fruit where none is named. */
interface NearestOptions {
    worker: Entity;
    at: Vector3Like;
    kind: OrderKind;
    fruits?: ReadonlySet<Fruit>;
}

/** Writes into `found` the nearest socket or press with work of `kind`
 *  no other islander works. False for none. */
function findNearest(
    world: World,
    { worker, at, kind, fruits }: NearestOptions,
) {
    const count =
        kind === OrderKind.Pick
            ? sockets.length
            : countOpenPresses(readJuicery(world));
    let distance = Infinity;
    for (let index = 0; index < count; index++) {
        if (
            (fruits && !fruits.has(sockets[index].fruit)) ||
            !isChoreWaiting(world, kind, index) ||
            isClaimedByOther(world, kind, index, worker) ||
            (kind === OrderKind.Carry && isSpoutWanted(world, index))
        )
            continue;
        const spot = readChoreSpot(world, kind, index);
        const along = spot ? measureLength(spot.x - at.x, spot.z - at.z) : 0;
        if (along < distance) {
            distance = along;
            found.kind = kind;
            found.index = index;
        }
    }
    return distance < Infinity;
}

/** Whether the moored boat wants the bottles at press `press`'s spout, or
 *  a customer at the stand or on its way there asks for one, which a
 *  loader or a server takes rather than a carrier to the counter. */
function isSpoutWanted(world: World, press: number) {
    const spout = findPressPart(world, { part: "spout", press });
    if (!spout) return false;
    const goods = readCargo(spout);
    return (
        isWanted(world, OrderKind.Load, goods) ||
        goods.some(
            ({ cargo, data }) =>
                !isGolden(data) && isReservedAtStand(world, cargo),
        )
    );
}

/** Gives `worker` the chore `chore`, and marks its chore taken over the
 *  first time a worker takes one of its kind on its own. False where the
 *  order was refused. */
function giveChore(step: AuthoritativeStep, worker: Entity, chore: Chore) {
    const station = findOrderStation(step.world, chore.kind, chore.index);
    if (!station) return false;
    const { refusal } = giveOrder(step, {
        kind: workerOrders[chore.kind],
        station,
        worker,
    });
    if (!refusal) markTakenOver(step, chore.kind);
    return !refusal;
}

/** Sets `kind`'s bit in the record's `takenOverChores`, which the HUD
 *  reads to name the takeover once. A Serve marks none: the counter's
 *  carry is named when a worker first carries there. */
function markTakenOver(step: AuthoritativeStep, kind: OrderKind) {
    const chore = teachableChores.find((each) => each === kind);
    const entity = findHelpers(step.world);
    const helpers = entity && readTrait(entity, HelpersTrait);
    if (!chore || !entity || !helpers) return;
    const takenOver = helpers.takenOverChores | readChoreBit(chore);
    if (takenOver !== helpers.takenOverChores)
        setTrait(step, entity, HelpersTrait, { takenOverChores: takenOver });
}

/** Whether `worker` holds a handle no tap sent it to, even one whose
 *  sender has left since. */
function isHoldingUnsent(worker: Entity) {
    const order = readTrait(worker, OrderTrait);
    return (
        order?.hasPlayer === false &&
        readWorkerOrder(worker)?.kind === OrderKind.Hold
    );
}

/** Gives a free `worker` the first chore that waits, if one does. */
function takeChore(step: AuthoritativeStep, worker: Entity) {
    const chore = findChore(step.world, worker, OrderKind.Hold);
    if (chore) giveChore(step, worker, chore);
}

/** Each free worker takes the first chore that waits, and a worker holding a
 *  handle on its own lets go for a chore above it. */
const queuedQuery = /*#__PURE__*/ createQuery(OrderQueueTrait);

/** Whether a player has an order queued, which takes the next free
 *  worker before any chore does, as a tap comes before a chore. */
function isOrderQueued(world: World) {
    return findEntity(world, queuedQuery) !== undefined;
}

/** How many orders the players have queued. */
function countQueuedOrders(world: World) {
    let count = 0;
    readEach(world, queuedQuery, ([queue]) => {
        count += queue.orders.length;
    });
    return count;
}

/** Lets go of as many handles no tap sent as there are taps queued, so
 *  the queue takes those workers on the next step, as a chore above a
 *  handle takes one. */
function yieldHandles(step: AuthoritativeStep) {
    let wanted = countQueuedOrders(step.world);
    readEach(step.world, islandWorkerQuery, (_traits, worker) => {
        if (wanted === 0 || !isHoldingUnsent(worker)) return;
        endOrder(step, worker);
        wanted--;
    });
}

function takeChores(step: AuthoritativeStep) {
    const { world } = step;
    if (!isIslandPeopled(world)) return;
    if (isOrderQueued(world)) {
        yieldHandles(step);
        return;
    }
    readEach(world, islandWorkerQuery, (_traits, worker) => {
        if (isWorkerIdle(worker)) takeChore(step, worker);
    });
    readEach(world, islandWorkerQuery, (_traits, worker) => {
        if (!isHoldingUnsent(worker)) return;
        const chore = findChore(world, worker, OrderKind.Pick);
        if (!chore) return;
        endOrder(step, worker);
        giveChore(step, worker, chore);
    });
}

/** Each worker whose order ended in this step's orders takes its next
 *  chore in the same step, so no page sees it free between two chores. */
function takeNextChores(step: AuthoritativeStep) {
    if (!isIslandPeopled(step.world) || isOrderQueued(step.world)) return;
    for (const { entity } of readEvents(step, OrderEndedEvent))
        if (entity?.has(IslandWorkerTrait) && isWorkerIdle(entity))
            takeChore(step, entity);
}

export const chores = definePlugin(() => ({
    name: "chores",
    systems: [
        defineSystem({
            name: "takeChores",
            phase: Phase.Rules,
            //  After the taps and the queued taps, so a tap's order comes
            //  first, and before the orders run, so a chore's first stage
            //  works this step.
            after: [workers.systems.orders, orders.systems.runQueues],
            before: [orders.systems.runOrders],
            description:
                "Gives each free worker the next chore: the moored boat, the stand in a rush, bottles at a spout, a ripe tree, then a free handle.",
            run: takeChores,
        }),
        defineSystem({
            name: "takeNextChores",
            phase: Phase.Rules,
            //  Before the walk home, which a worker with a chore skips.
            after: [orders.systems.runOrders],
            before: [workers.systems.home],
            description:
                "Gives a worker whose chore ended this step its next one in the same step.",
            run: takeNextChores,
        }),
    ],
}))();
