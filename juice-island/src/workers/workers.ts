import {
    addTrait,
    readEvents,
    removeTrait,
    type Authority,
    createQuery,
    defineTargetRule,
    NpcTrait,
    TargetKind,
    type TargetFilter,
    defineCommand,
    definePlugin,
    defineSystem,
    findCharacter,
    findEntity,
    GiveUpReason,
    integer,
    measureLength,
    maxCommandBurst,
    maxCommandsPerSecond,
    oneOf,
    Phase,
    readCommands,
    readEach,
    isPlayer,
    readField,
    readTrait,
    setTrait,
    setWalkTarget,
    transact,
    TransformTrait,
    WalkTargetTrait,
    type AuthoritativeStep,
    type Entity,
    type PlayerEntity,
    type World,
} from "@spawnite/engine/core";
import {
    countCargo,
    hasCargoRoom,
    moveCargo,
    readCargo,
    type CargoTransferContext,
} from "@spawnite/engine/carrying";
import type { Vector3Like } from "three";
import { HireRefusal } from "../juice/chain";
import {
    findPressPart,
    findSocket,
    isTreasuryOpenTo,
    PickTrait,
    TreasuryTrait,
    readJuicery,
    HandleTrait,
    CounterTrait,
    EastHopperTrait,
    RestoredJuiceryTrait,
    PressTrait,
    SpoutTrait,
} from "../juice/stations";
import { fruitFilter, socketReach } from "../juice/recipes";
import { isFeatureOpen } from "../juice/upgrades";
import { countPickable, shakeTree } from "../juice/harvest";
import { isPressRunning, readFruitKind } from "../juice/hoppers";
import {
    isIslandPeopled,
    FruitStandTrait,
    isVisitingCharacter,
} from "../juice/stationUsers";
import { readTreasury, isFruitStandOpen } from "../juice/treasury";
import { IslandFeature } from "../land/levels";
import { BoatSailedEvent, BoatTrait } from "../dock/boat";
import {
    IslandWorkerTrait,
    HelpersTrait,
    mostWorkers,
    OrderKind,
    OrderStage,
    findCreditedPlayer,
    readChoreBit,
    ChoresDoneTrait,
    HoldCreditedTrait,
    RestoredHelpersTrait,
    UnsettledTrait,
    hasIslanderFor,
    type TeachableChore,
} from "./helpers";
import {
    counterStand,
    fruitStandStand,
    crateSpot,
    eastHopperSpot,
    sockets,
    handleSpot,
    type Spot,
} from "../land/layout";
import { IslandAction, writeIslandLog } from "../records/islandRecord";
import { StandTrait } from "../juice/stand";
import {
    isHidingPlace,
    plantCutting,
    searchPlace,
    tendBoard,
} from "../trail/trail";
import { PavilionTrait } from "../juice/pavilion";
import { characters } from "@spawnite/engine/characters";
import { TutorialsResetEvent } from "@spawnite/engine/tutorials";
import {
    cancelQueuedOrder,
    defineOrder,
    endOrder,
    findIdleWorker,
    isWorkerIdle,
    OrderEndReason,
    OrderRefusal as WorkerRefusal,
    OrderQueueTrait,
    orders,
    OrderTrait,
    queueOrder,
    readOrder,
    retryOrderStage,
    setOrderStage,
    WorkerTrait,
    type OrderChooseContext,
    type OrderHandle,
} from "@spawnite/engine/orders";
import {
    readHomeSpot,
    readSpoutStand,
    readHopperSpot,
    findWorkerHopper,
    deliveryKinds,
    readDeliverySpot,
    isWanted,
    isGoldenOnly,
    findDeliverySpout,
    type WorkerOrder,
} from "./workplaces";
import {
    trailPlaces,
    boardIndex,
    readTrailSpot,
    findReach,
    isFindWaiting,
    readFindDrop,
    chooseCuttingSocket,
} from "./trailStops";
import {
    isOrderWorkAvailable,
    islandWorkerQuery,
    helpersQuery,
    readOrderSpot,
    findOrderStation,
    readStationIndex,
    orderKinds,
    orderStages,
    readWorkerOrder,
    type OrderedIslanderOptions,
    isSameThing,
    isThingFull,
    readMostIslanders,
    isOrderOpenTo,
    depositStandIndex,
    readDepositSpot,
    findTakingHopperSpot,
    isIslandWorker,
} from "./orderState";

//  The orders a player's tap sends: the player's own islander, or the
//  nearest free worker while it works, walks to the socket or press the tap
//  named, takes its goods and puts them down where they go, and a worker
//  walks home. One order an islander: with every islander at work the tap
//  waits in the player's queue, up to the orders plugin's `maxQueued`,
//  and each queued order goes to the first islander that comes free, in
//  the order tapped, as RimWorld's shift-click lines up a colonist's jobs.
//  A queued order whose work is gone by its turn drops, and a press on
//  its mark takes it back. One islander a thing, too: a tap on a thing
//  one already works is answered with that islander, save the boat's,
//  which takes a loader a tap. Each order is the orders plugin's, one kind
//  a kind of the island's, whose station is the socket, the spout, the
//  handle, the crate or the trail's store it names. The workers also take
//  chores on their own while no player has an order queued, as
//  `chores.ts` says.

/** Why the room refuses a tap's order. */
export enum OrderRefusal {
    /** The player's own islander and every worker are at work, and the
     *  island queues no order. */
    NoFreeWorker = "no-free-worker",
    /** The player's queue holds as many orders as it takes. */
    QueueFull = "queue-full",
    /** The place has nothing for a worker to do: no ripe fruit, no bottles,
     *  no hopper taking the fruit, no boat in. */
    NothingToDo = "nothing-to-do",
    /** The only bottles the station asks for are golden, which the
     *  pavilion and the stand turn away. */
    GoldenBottle = "golden-bottle",
    /** The thing has as many islanders as it takes, one but at the stand
     *  and the boat; `findOrderedIslander` names one. */
    OnTheWay = "on-the-way",
    /** The player's own islander's basket holds `playerBasketCapacity`
     *  fruit, and no worker can pick in its place: the fruit goes to the
     *  stand or a press first. */
    BasketFull = "basket-full",
    /** The player's own islander holds fruit, which an order of another
     *  kind has no room beside, and no worker can go in its place. */
    HandsFull = "hands-full",
}

/** A worker's Search order, a stage at a time: to the place, searching a
 *  hiding place that waits, taking the find its station gives or the
 *  board gives back, then home with it, planting a cutting or filing a
 *  page or leaving it on the board. */
function workSearch(
    step: AuthoritativeStep,
    worker: Entity,
    { order, at }: SearchOptions,
) {
    const held = countCargo(worker);
    const player = order.player && findCreditedPlayer(step.world, worker);
    //  A find goes only to a player's hands: with its sender gone, an
    //  empty-handed search has nobody to take it for.
    if (held === 0 && !player) {
        endOrder(step, worker, { reason: OrderEndReason.Cancelled });
        return;
    }
    if (order.stage === OrderStage.Fetch) {
        const spot = readTrailSpot(order.index);
        moveWorker(step, worker, { stand: spot });
        if (!isAt(at, spot, findReach)) return;
        const place = trailPlaces[order.index];
        if (place !== undefined && isHidingPlace(place))
            searchPlace(step, place, worker);
        if (order.index === boardIndex && held === 0)
            tendBoard(step, { carrier: worker, player });
        //  Read again: the board hands its find over at once.
        if (countCargo(worker) > 0) setStage(step, worker, OrderStage.Deliver);
        else if (!isFindWaiting(step.world, order.index))
            endOrder(step, worker);
        return;
    }
    if (held === 0) {
        endOrder(step, worker);
        return;
    }
    const socket = chooseCuttingSocket(step.world, {
        worker,
        at,
        order,
        player,
    });
    if (socket !== order.socket)
        moveWorker(step, worker, {
            station:
                socket >= 0 ? (findSocket(step.world, socket) ?? null) : null,
        });
    const drop = readFindDrop(step.world, { worker, at, socket });
    const board = readTrailSpot(boardIndex);
    moveWorker(step, worker, { stand: drop });
    if (!isAt(at, drop, findReach)) return;
    const tree = socket >= 0 && player && findSocket(step.world, socket);
    if (tree && player) plantCutting(step, { tree, carrier: worker, player });
    //  A page goes into the press's slot as the worker stands there.
    else if (drop === board) tendBoard(step, { carrier: worker, player });
}

interface SearchOptions {
    order: WorkerOrder;
    at: Vector3Like;
}

/** The islander a tap's order of `kind` goes to: the sender's own while
 *  it is free and its hands take the order, else the nearest free worker,
 *  never another player's own. A Deposit is the sender's own basket, so
 *  it takes no worker. An order a system gives names no player, and takes
 *  a worker. */
function chooseIslander(
    { world, from, player }: OrderChooseContext,
    kind: OrderKind,
) {
    const own = player && findCharacter(world, player);
    const free =
        own &&
        isOrderOpenTo(own, kind) &&
        findIdleWorker(world, { where: (each) => each === own });
    if (free || kind === OrderKind.Deposit) return free || null;
    return findIdleWorker(world, { from, where: isIslandWorker });
}

/** Why the room refuses `player`'s order of `kind` before it queues: the
 *  player's own islander stands free with hands that do not take it, and
 *  no worker could go in its place. Null where the order may go on. */
export function findHandsRefusal(
    world: World,
    player: PlayerEntity,
    kind: OrderKind,
): OrderRefusal | null {
    const own = findCharacter(world, player);
    if (!own?.has(WorkerTrait) || isOrderOpenTo(own, kind)) return null;
    if (!isWorkerIdle(own)) return null;
    if (kind !== OrderKind.Deposit && findEntity(world, islandWorkerQuery))
        return null;
    return kind === OrderKind.Pick
        ? OrderRefusal.BasketFull
        : OrderRefusal.HandsFull;
}

/** Whether `carrier` has fruit that a Deposit at `index` puts down now:
 *  the fruit stand buys it, or a hopper of press `index` takes some. */
export function isDepositAvailable(
    world: World,
    carrier: Entity | null | undefined,
    index: number,
) {
    return !!carrier && readDepositSpot(world, carrier, index) !== null;
}

/** A queued order as a tap names it, with its id in the player's queue. */
export interface QueuedIslanderOrder extends OrderedIslanderOptions {
    id: number;
}

/** The orders `player` has queued, as a tap names each: its kind, the
 *  socket, the press or the trail place, and its id, oldest first. */
export function readQueuedOrders(player: Entity | null): QueuedIslanderOrder[] {
    const queued = player && readTrait(player, OrderQueueTrait)?.orders;
    if (!queued) return [];
    const found: QueuedIslanderOrder[] = [];
    for (const order of queued) {
        const kind = orderKinds.find((each) => each === order.kind);
        if (kind)
            found.push({
                kind,
                index: readStationIndex(kind, order.station),
                id: order.id,
            });
    }
    return found;
}

const queueQuery = /*#__PURE__*/ createQuery(OrderQueueTrait);

/** The queued loads a sailing boat takes back, gathered before any is
 *  taken back, so the step makes no list. */
const sailedLoads: { player: PlayerEntity; id: number }[] = [];

/** Takes back every queued load once a boat sails, so a tap for one boat
 *  never loads the next. */
function dropSailedLoads(step: AuthoritativeStep) {
    let hasSailed = false;
    for (const _sailed of readEvents(step, BoatSailedEvent)) hasSailed = true;
    if (!hasSailed) return;
    sailedLoads.length = 0;
    readEach(step.world, queueQuery, ([queue], player) => {
        if (!isPlayer(player)) return;
        for (const { kind, id } of queue.orders)
            if (kind === OrderKind.Load) sailedLoads.push({ player, id });
    });
    for (const load of sailedLoads) cancelQueuedOrder(step, load);
    sailedLoads.length = 0;
}

/** Sends the sender's own islander, or the nearest free worker, on each
 *  order a tap asks for, or queues it while every islander is at work. A
 *  Load order works from the spout holding what the boat lacks, whichever
 *  the tap named. */
function answerOrders(step: AuthoritativeStep) {
    dropSailedLoads(step);
    for (const command of readCommands(step, workers.commands.sendOrder)) {
        const { kind } = command.payload;
        //  Checked before the station is chosen, since a delivery's worker
        //  past the thing's most would take another spout's bottles. A
        //  thing the sender has queued already is on its way too.
        //  A tap with nobody to send is refused, not queued, so a visitor
        //  to an island with no worker reads why.
        if (!hasIslanderFor(step.world, command.player)) {
            command.refuse(OrderRefusal.NoFreeWorker);
            continue;
        }
        const handsRefusal = findHandsRefusal(step.world, command.player, kind);
        if (handsRefusal) {
            command.refuse(handsRefusal);
            continue;
        }
        if (
            isThingFull(step.world, command.payload) ||
            readQueuedOrders(command.player).some((queued) =>
                isSameThing(queued, command.payload),
            )
        ) {
            command.refuse(OrderRefusal.OnTheWay);
            continue;
        }
        const index = deliveryKinds.has(kind)
            ? findDeliverySpout(step.world, kind)
            : command.payload.index;
        const isAvailable =
            kind === OrderKind.Deposit
                ? isDepositAvailable(
                      step.world,
                      findCharacter(step.world, command.player),
                      index,
                  )
                : isOrderWorkAvailable(step.world, kind, index);
        const station =
            index >= 0 &&
            isAvailable &&
            findOrderStation(step.world, kind, index);
        if (!station) {
            command.refuse(
                isGoldenOnly(step.world, kind)
                    ? OrderRefusal.GoldenBottle
                    : OrderRefusal.NothingToDo,
            );
            continue;
        }
        const { refusal } = queueOrder(step, {
            kind: workerOrders[kind],
            station,
            player: command.player,
        });
        if (!refusal) command.accept();
        else command.refuse(readTapRefusal(refusal));
    }
}

/** The island's refusal for the orders plugin's. */
function readTapRefusal(refusal: WorkerRefusal) {
    if (refusal === WorkerRefusal.NoFreeWorker)
        return OrderRefusal.NoFreeWorker;
    if (refusal === WorkerRefusal.QueueFull) return OrderRefusal.QueueFull;
    if (refusal === WorkerRefusal.StationBusy) return OrderRefusal.OnTheWay;
    return OrderRefusal.NothingToDo;
}

/** Takes back each queued order its mark names by id, the sender's own,
 *  so a late press never takes back an order queued after it. */
function cancelOrders(step: AuthoritativeStep) {
    for (const command of readCommands(step, workers.commands.cancelOrder)) {
        if (
            cancelQueuedOrder(step, {
                player: command.player,
                id: command.payload.id,
            })
        )
            command.accept();
        else command.refuse(OrderRefusal.NothingToDo);
    }
}

/** The player `islander`'s chore teaches: the player it is credited to,
 *  where `islander` is that player's own character or only a hired
 *  worker can do the chore. A worker a crew player sent teaches nobody, so no
 *  worker does a tutorial's step in the player's place. */
export function findTaughtPlayer(
    world: World,
    islander: Entity,
): PlayerEntity | null {
    const player = findCreditedPlayer(world, islander);
    if (!player) return null;
    const own = findCharacter(world, player);
    return !own?.has(WorkerTrait) || own === islander ? player : null;
}

/** Marks `chore` done by `player`, whose tutorial for it ends on that,
 *  and taught to the island, so the workers take it on their own from
 *  now. */
function markChoreDone(
    writer: Writer,
    world: World,
    { player, chore }: ChoreDoneOptions,
) {
    const bit = readChoreBit(chore);
    const done = readTrait(player, ChoresDoneTrait);
    if (!done) addTrait(writer, player, ChoresDoneTrait, { done: bit });
    else if ((done.done & bit) === 0)
        setTrait(writer, player, ChoresDoneTrait, { done: done.done | bit });
    const entity = findEntity(world, helpersQuery);
    const helpers = entity && readTrait(entity, HelpersTrait);
    if (entity && helpers && (helpers.taughtChores & bit) === 0)
        setTrait(writer, entity, HelpersTrait, {
            taughtChores: helpers.taughtChores | bit,
        });
}

type Writer = Authority | AuthoritativeStep;

/** What `markChoreDone` takes: the player credited and the chore. */
interface ChoreDoneOptions {
    player: PlayerEntity;
    chore: TeachableChore;
}

/** The chore a transfer into `to` finishes: fruit into a hopper or the
 *  fruit stand is a pick's, bottles into the counter a carry's, onto the
 *  boat a load's. */
function readTransferChore(to: Entity): TeachableChore | null {
    if (
        to.has(PressTrait) ||
        to.has(EastHopperTrait) ||
        to.has(FruitStandTrait)
    )
        return OrderKind.Pick;
    if (to.has(CounterTrait)) return OrderKind.Carry;
    return to.has(BoatTrait) ? OrderKind.Load : null;
}

/** A transfer a player's own islander, or a worker a visitor sent, made
 *  into a hopper, the counter or the boat: that chore done by the player
 *  and taught to the island. A worker a crew player sent teaches nothing. An islander on an
 *  order teaches only that order's chore, so a load sold at the counter
 *  after its boat sailed teaches no carry. A worker's own chore or a
 *  hire's teaches nothing, and neither does fruit left in the island
 *  crate or bottles a boat did not take. */
export function markChoreTransfer({
    writer,
    world,
    to,
    carrier,
}: CargoTransferContext) {
    const chore = to && readTransferChore(to);
    const order = carrier && readTrait(carrier, OrderTrait);
    //  A Deposit finishes the pick its fruit came from.
    const kind =
        order?.kind === OrderKind.Deposit ? OrderKind.Pick : order?.kind;
    if (!chore || (order && kind !== chore)) return;
    const player = carrier && findTaughtPlayer(world, carrier);
    if (player) markChoreDone(writer, world, { player, chore });
}

const settlingQuery = /*#__PURE__*/ createQuery(UnsettledTrait);
const keptHelpersQuery = /*#__PURE__*/ createQuery(RestoredHelpersTrait);
const keptLevelQuery = /*#__PURE__*/ createQuery(RestoredJuiceryTrait);
/** Each mark a load leaves, with the query that finds it. */
const loadMarks = [
    [settlingQuery, UnsettledTrait],
    [keptHelpersQuery, RestoredHelpersTrait],
    [keptLevelQuery, RestoredJuiceryTrait],
] as const;

/** On an island's first step, clears the marks the load left: every
 *  record's values are settled before it, a saved one's by its restore,
 *  an old island's missing helpers or Juicery by the treasury's, and a
 *  fresh island's at its spawn, no chore taught, no worker and level 1.
 *  The worker view waits for the helpers' mark to go. */
function clearLoadMarks(step: AuthoritativeStep) {
    for (const [query, trait] of loadMarks)
        for (
            let entity = findEntity(step.world, query);
            entity;
            entity = findEntity(step.world, query)
        )
            removeTrait(step, entity, trait);
}

/** Forgets the chores a player did as the player asks to see the
 *  tutorials again, so the next one done ends each tutorial once more.
 *  ponytail: a hold or delivery credited on the reset's own step lands
 *  after the forget, so that pointer stays complete until the chore is
 *  done again. Ordering the forget after the marks would lift it. */
function forgetChores(step: AuthoritativeStep) {
    for (const { entity } of readEvents(step, TutorialsResetEvent))
        if (entity?.has(ChoresDoneTrait))
            removeTrait(step, entity, ChoresDoneTrait);
}

const handleQuery = /*#__PURE__*/ createQuery(HandleTrait);

/** Marks the handle done by the player who sent each islander holding a
 *  running press's handle: holding is the chore, with no goods moved. */
function markHeldHandles(step: AuthoritativeStep) {
    readEach(step.world, creditedQuery, (_traits, islander) => {
        if (readTrait(islander, OrderTrait)?.kind !== OrderKind.Hold)
            removeTrait(step, islander, HoldCreditedTrait);
    });
    readEach(step.world, handleQuery, ([handle]) => {
        const holder = handle.holder;
        if (!holder || holder.has(HoldCreditedTrait)) return;
        const order = readTrait(holder, OrderTrait);
        const player =
            order?.kind === OrderKind.Hold
                ? findTaughtPlayer(step.world, holder)
                : null;
        if (!player) return;
        //  Once a hold, so a tutorial reset mid-hold waits for the next.
        addTrait(step, holder, HoldCreditedTrait);
        markChoreDone(step, step.world, { player, chore: OrderKind.Hold });
    });
}

const creditedQuery = /*#__PURE__*/ createQuery(HoldCreditedTrait);

/** Who walks bottles into the boat, the pavilion's crate or the stand: a
 *  player's character, or a worker whose delivery to that station has its
 *  bottles on the way there. A hire never does, since only a carried crate
 *  loads a boat. */
const workerDelivery = defineTargetRule(
    "workerDelivery",
    (world, station, candidate) => {
        const order = readTrait(candidate, OrderTrait);
        //  The player's own islander on an order delivers only where the
        //  order walks it, as a worker does.
        if (!candidate.has(IslandWorkerTrait) && !order)
            return (
                !candidate.has(NpcTrait) &&
                !isVisitingCharacter(world, candidate)
            );
        if (order?.stage !== OrderStage.Deliver) return false;
        const kind = station.has(BoatTrait)
            ? OrderKind.Load
            : station.has(PavilionTrait)
              ? OrderKind.Deliver
              : station.has(StandTrait)
                ? OrderKind.Serve
                : null;
        return order.kind === kind && isIslandPeopled(world);
    },
);

/** The `targets` of the boat's hold, the pavilion's crate and the
 *  stand. */
export const deliveryTargets: TargetFilter = [
    TargetKind.ControlledCharacters,
    characters.collisionLayers.npcs,
    workerDelivery,
];

/** What `moveWorker` changes of a worker's stage; what it leaves out stays. */
interface MoveWorkerOptions {
    stage?: OrderStage;
    stand?: Spot;
    station?: Entity | null;
}

/** Moves `worker`'s order on: its stage, where it stands, or the station
 *  its stage works, the rest kept. */
function moveWorker(
    step: AuthoritativeStep,
    worker: Entity,
    move: MoveWorkerOptions,
) {
    const order = readOrder(worker);
    const kind = order && orderKinds.find((each) => each === order.kind);
    const stage =
        move.stage ?? orderStages.find((each) => each === order?.stage);
    if (!order || !kind || !stage) return;
    setOrderStage(step, worker, {
        kind: workerOrders[kind],
        stage,
        station: move.station === undefined ? order.stageStation : move.station,
        stand: move.stand ?? order.stand,
    });
}

/** What `findDeliverySource` reads of a delivery's worker. */
interface DeliverySourceOptions {
    kind: OrderKind;
    /** The bottles it holds already. */
    held: number;
}

/** The press whose spout a delivery's worker fetches from: the one its
 *  stage names, or, while it holds no bottle and that spout holds none
 *  its station wants, as after another player took them, the one that
 *  does, which its stage then names. -1 for a stage with no spout. */
function findDeliverySource(
    step: AuthoritativeStep,
    worker: Entity,
    { kind, held }: DeliverySourceOptions,
) {
    const { world } = step;
    const named = readField(worker, OrderTrait, "stageStation");
    const press = (named && readField(named, SpoutTrait, "press")) ?? -1;
    if (held > 0 || (named && isWanted(world, kind, readCargo(named))))
        return press;
    const wanted = findDeliverySpout(world, kind);
    const spout =
        wanted >= 0 && findPressPart(world, { part: "spout", press: wanted });
    if (!spout) return press;
    moveWorker(step, worker, { station: spout, stand: readSpoutStand(wanted) });
    return wanted;
}

function setStage(step: AuthoritativeStep, worker: Entity, stage: OrderStage) {
    moveWorker(step, worker, { stage });
}

/** Metres from a stand a worker counts as there. */
const standReach = 1.2;

/** Metres from a tree's stand a picker counts as there: the nearest a
 *  hired worker's walk is sure to end, as the orders plugin's reach check
 *  reads it, 1 + √2 of the walk's arrival radius of 0.35 m, where the
 *  navmesh reaches no nearer. Within it the trunk stands within
 *  `socketReach`, as `treeStandIn` says. At `standReach`, a picker would
 *  count as there up to 2.5 m from the trunk, out of shaking reach. */
const pickReach = 0.85;

function isAt(at: Vector3Like, [x, , z]: Spot, reach = standReach) {
    return measureLength(at.x - x, at.z - z) <= reach;
}

/** Where a worker holding goods takes them: fruit to the fruit stand
 *  while it buys, else to the nearest hopper that takes it, and bottles to
 *  the counter. Null while nothing takes its fruit. */
function readDropSpot(world: World, worker: Entity, at: Vector3Like) {
    const [first] = readCargo(worker);
    const fruit = first && readFruitKind(first.cargo);
    if (!fruit) return counterStand;
    if (isFruitStandOpen(world)) return fruitStandStand;
    const hopper = findWorkerHopper(world, at, fruit);
    return hopper && readHopperSpot(hopper);
}

/** Walks each free worker home, while a player is on the island. */
function homeWorkers(step: AuthoritativeStep) {
    if (!isIslandPeopled(step.world)) return;
    readEach(step.world, islandWorkerQuery, ([worker], entity) => {
        if (!entity.has(OrderTrait))
            aimHome(step, entity, readHomeSpot(worker.index));
    });
}

/** Moves a worker on with its order, a stage at a time: the orders plugin's
 *  `work` for every island kind. The stations move the goods as the worker
 *  walks into them, as they do for a hire, which `stationUser` admits by
 *  the order. */
function workOrder(step: AuthoritativeStep, entity: Entity) {
    if (!isIslandPeopled(step.world)) return;
    const at = readField(entity, TransformTrait, "position");
    if (!at) return;
    const order = readWorkerOrder(entity);
    if (!order) return;
    if (order.kind === OrderKind.Search) {
        workSearch(step, entity, { order, at });
        return;
    }
    const held = countCargo(entity);
    const { kind, stage } = order;
    if (stage === OrderStage.Fetch) {
        //  A delivery fetches from the spout its stage names, which moves
        //  to the one holding what its station wants before it takes a
        //  bottle; any other order from its own station.
        const index = deliveryKinds.has(kind)
            ? findDeliverySource(step, entity, { kind, held })
            : order.index;
        //  Its source gone with no other to take: what it holds goes on.
        //  An empty-handed delivery's stage named the spout, so the plugin
        //  ends it `station-gone`; any other kind's stage names a stand
        //  alone, so the game ends it here.
        if (index < 0) {
            if (held > 0) setStage(step, entity, OrderStage.Deliver);
            else if (!deliveryKinds.has(kind))
                endOrder(step, entity, { reason: OrderEndReason.StationGone });
            return;
        }
        if (kind === OrderKind.Hold) {
            moveWorker(step, entity, { stand: handleSpot(index) });
            if (!isPressRunning(step.world, index)) endOrder(step, entity);
            return;
        }
        const spot = readOrderSpot(kind, index);
        moveWorker(step, entity, { stand: spot });
        if (!isAt(at, spot)) return;
        if (kind === OrderKind.Pick) {
            fetchFruit(step, entity, index, held);
            return;
        }
        const isCrate = kind === OrderKind.Crate;
        const spout = isCrate
            ? undefined
            : findPressPart(step.world, { part: "spout", press: index });
        //  An order reaches only a press that stands, as its work was
        //  checked; one whose spout is gone has nothing left in it.
        const isLeft = isCrate
            ? countCargo(step.world) > 0
            : !!spout && countCargo(spout) > 0;
        if (held > 0 && (!hasCargoRoom(entity, 1) || !isLeft))
            setStage(step, entity, OrderStage.Deliver);
        //  An empty crate ends its order at once; a spout's waits while
        //  its press still pours.
        else if (
            held === 0 &&
            !isLeft &&
            (isCrate || !isPressRunning(step.world, index))
        )
            endOrder(step, entity);
        return;
    }
    if (held === 0) {
        endOrder(step, entity);
        return;
    }
    if (kind === OrderKind.Deposit) {
        const drop = readDepositSpot(step.world, entity, order.index);
        if (!drop) {
            endOrder(step, entity);
            return;
        }
        moveWorker(step, entity, { stand: drop });
        const isLeft =
            order.index !== depositStandIndex &&
            !findTakingHopperSpot(step.world, readCargo(entity), order.index);
        if (
            isLeft &&
            (isAt(at, drop) || isAt(at, eastHopperSpot(order.index)))
        ) {
            moveCargo(step, {
                from: entity,
                to: step.world,
                filter: fruitFilter,
            });
            endOrder(step, entity);
        }
        return;
    }
    if (stage === OrderStage.Deliver && deliveryKinds.has(kind)) {
        moveWorker(step, entity, { stand: readDeliverySpot(kind) });
        //  What the station would not take sells at the counter.
        if (!isWanted(step.world, kind, readCargo(entity)))
            setStage(step, entity, OrderStage.Sell);
        return;
    }
    const drop =
        stage === OrderStage.Sell
            ? counterStand
            : readDropSpot(step.world, entity, at);
    if (drop) {
        moveWorker(step, entity, { stand: drop });
        return;
    }
    //  No hopper takes the fruit, as while every press stands with a
    //  full spout: the worker leaves it in the island crate, for a tap
    //  there to bring back, rather than wait with it for good.
    moveWorker(step, entity, { stand: crateSpot });
    if (!isAt(at, crateSpot)) return;
    moveCargo(step, { from: entity, to: step.world });
    endOrder(step, entity);
}

/** At its tree, a worker shakes it while fruit fits its basket, and takes
 *  the basket on once it is full or the tree holds nothing more. A
 *  player's own islander keeps the fruit and stands free there, so the
 *  player picks another tree or drops the basket off by a tap. */
function fetchFruit(
    step: AuthoritativeStep,
    worker: Entity,
    socket: number,
    held: number,
) {
    const tree = findSocket(step.world, socket);
    const pick = tree && readTrait(tree, PickTrait);
    if (!tree || !pick) {
        endOrder(step, worker);
        return;
    }
    //  The tree's fruit is still falling into a basket.
    if (pick.picker) return;
    const [x, z] = sockets[socket].spot;
    const at = readField(worker, TransformTrait, "position");
    const isPickable =
        hasCargoRoom(worker, 1) && countPickable(step.world, tree, worker) > 0;
    const isInReach = !!at && measureLength(at.x - x, at.z - z) <= socketReach;
    //  Short of the tree's reach, the worker walks on to its stand.
    if (isPickable && !isInReach) return;
    if (isPickable) {
        shakeTree(step, tree, worker);
        return;
    }
    if (held > 0 && isIslandWorker(worker))
        setStage(step, worker, OrderStage.Deliver);
    else endOrder(step, worker);
}

/** Walks a free `worker` home to `spot`, setting the target only when it
 *  moves. */
function aimHome(step: AuthoritativeStep, worker: Entity, spot: Spot) {
    const target = readTrait(worker, WalkTargetTrait)?.point;
    if (target && target[0] === spot[0] && target[2] === spot[2]) return;
    setWalkTarget(step, worker, spot);
}

/** Hires each worker the shop buys, in one transaction against the
 *  treasury, at `readWorkerPrice`'s price. */
function hireWorkers(step: AuthoritativeStep) {
    for (const command of readCommands(step, workers.commands.hireWorker)) {
        const entity = findEntity(step.world, helpersQuery);
        const helpers = entity && readTrait(entity, HelpersTrait);
        const held = readTreasury(step.world);
        const price = helpers ? readWorkerPrice(helpers.workers) : 0;
        if (!isTreasuryOpenTo(step.world, command.player))
            command.refuse(HireRefusal.Visitor);
        else if (!isFeatureOpen(readJuicery(step.world), IslandFeature.Workers))
            command.refuse(HireRefusal.Level);
        else if (!entity || !helpers || helpers.workers >= mostWorkers)
            command.refuse(HireRefusal.Full);
        else if (command.payload.price !== price)
            command.refuse(HireRefusal.PriceChanged);
        else if (!held || held.coins < price)
            command.refuse(HireRefusal.TooPoor);
        else {
            transact(step, () => {
                setTrait(step, held.treasury, TreasuryTrait, {
                    coins: held.coins - price,
                });
                setTrait(step, entity, HelpersTrait, {
                    workers: helpers.workers + 1,
                });
                writeIslandLog(step, step.world, {
                    player: command.player,
                    action: IslandAction.Hired,
                    thing: "worker",
                });
            });
            command.accept();
        }
    }
}

/** The first worker's price: about three minutes of the opening's four
 *  lime trees, 48 coins a minute, as Restaurant Tycoon 2's first worker
 *  costs 200 beside its first minutes' earnings. */
const firstWorkerPrice = 150;

/** The price of the next worker with `workers` already on the island:
 *  the first's, and each after it the first's more. */
export function readWorkerPrice(workers: number) {
    return firstWorkerPrice * (workers + 1);
}

/** The dearest worker, which a command's price may name. */
const mostWorkerPrice = readWorkerPrice(mostWorkers - 1);

/** One of the island's kinds of order, worked a stage at a time by
 *  `workOrder`: a worker stands within its stand's reach, a trail place's
 *  wider one for a Search, and a station takes `readMostIslanders`. */
function defineWorkerOrder(kind: OrderKind) {
    return defineOrder(kind, {
        stages: OrderStage,
        reach:
            kind === OrderKind.Search
                ? findReach
                : kind === OrderKind.Pick
                  ? pickReach
                  : standReach,
        maxPerStation: readMostIslanders(kind),
        chooseWorker: (context) => chooseIslander(context, kind),
        //  The thing's most is read here too, so a queued order whose
        //  thing another islander took by its turn drops: a press's
        //  bottles and its handle, or the pavilion from either spout.
        //  A delivery's stage keeps the spout its order named while that
        //  spout holds what its station wants, as a chore's loader names
        //  the one it chose, and otherwise names the one that does by its
        //  turn, whichever the tap found.
        plan: ({ world, station, player }) => {
            //  A queued order the player's own islander cannot take with
            //  what it holds, and no worker could take instead, drops at
            //  its turn, so the drop-off queued behind it runs.
            if (
                player &&
                isPlayer(player) &&
                findHandsRefusal(world, player, kind)
            )
                return null;
            const index = readStationIndex(kind, station);
            if (kind === OrderKind.Deposit) {
                const own =
                    player && isPlayer(player) && findCharacter(world, player);
                const stand =
                    own && index >= 0 && readDepositSpot(world, own, index);
                return stand ? { stage: OrderStage.Deliver, stand } : null;
            }
            if (
                index < 0 ||
                !isOrderWorkAvailable(world, kind, index) ||
                isThingFull(world, { kind, index })
            )
                return null;
            if (!deliveryKinds.has(kind))
                return {
                    stage: OrderStage.Fetch,
                    stand: readOrderSpot(kind, index),
                };
            const press =
                station && isWanted(world, kind, readCargo(station))
                    ? index
                    : findDeliverySpout(world, kind);
            return {
                stage: OrderStage.Fetch,
                station: findPressPart(world, { part: "spout", press }) ?? null,
                stand: readSpoutStand(press),
            };
        },
        //  A player's islander whose page went away, as a hidden tab,
        //  waits for the page: the walk sets off as it comes back.
        work: ({ step, worker, gaveUp }) => {
            if (gaveUp === GiveUpReason.NoInput) retryOrderStage(step, worker);
            else workOrder(step, worker);
        },
    });
}

/** The island's kinds of order, by its `OrderKind`, which the game's
 *  `orders({ kinds })` installs. */
export const workerOrders: Record<OrderKind, OrderHandle<OrderStage, never>> = {
    [OrderKind.Pick]: defineWorkerOrder(OrderKind.Pick),
    [OrderKind.Carry]: defineWorkerOrder(OrderKind.Carry),
    [OrderKind.Hold]: defineWorkerOrder(OrderKind.Hold),
    [OrderKind.Load]: defineWorkerOrder(OrderKind.Load),
    [OrderKind.Deliver]: defineWorkerOrder(OrderKind.Deliver),
    [OrderKind.Crate]: defineWorkerOrder(OrderKind.Crate),
    [OrderKind.Serve]: defineWorkerOrder(OrderKind.Serve),
    [OrderKind.Search]: defineWorkerOrder(OrderKind.Search),
    [OrderKind.Deposit]: defineWorkerOrder(OrderKind.Deposit),
};

export const workers = definePlugin(() => ({
    name: "workers",
    commands: {
        sendOrder: defineCommand(
            {
                kind: oneOf(OrderKind),
                /** The socket of a Pick, the press of a Carry or a Hold;
                 *  any other kind's is read in the room. */
                index: integer(0, sockets.length - 1),
            },
            {
                refusals: Object.values(OrderRefusal),
                perSecond: maxCommandsPerSecond,
                burst: maxCommandBurst,
            },
        ),
        /** Takes back a queued order by its id, as its mark shows it. */
        cancelOrder: defineCommand(
            { id: integer(1, Number.MAX_SAFE_INTEGER) },
            {
                refusals: [OrderRefusal.NothingToDo],
                perSecond: maxCommandsPerSecond,
                burst: maxCommandBurst,
            },
        ),
        hireWorker: defineCommand(
            {
                /** The price the shop showed, which the room charges only
                 *  while it is still the next worker's. */
                price: integer(0, mostWorkerPrice),
            },
            {
                refusals: Object.values(HireRefusal),
                perSecond: maxCommandsPerSecond,
                burst: maxCommandBurst,
            },
        ),
    },
    systems: [
        defineSystem({
            name: "orders",
            phase: Phase.Rules,
            answers: ["sendOrder"],
            //  So a tap queued behind an older one is tried on its step,
            //  and a worker sent works its first stage on it.
            before: [orders.systems.runQueues, orders.systems.runOrders],
            description: "Sends the nearest free worker on a tap's order.",
            run: answerOrders,
        }),
        defineSystem({
            name: "cancelOrders",
            phase: Phase.Rules,
            answers: ["cancelOrder"],
            //  So an order taken back is never given on the same step.
            before: [orders.systems.runQueues],
            description:
                "Takes back the queued order a press on its mark names by its id.",
            run: cancelOrders,
        }),
        defineSystem({
            name: "clearLoadMarks",
            phase: Phase.Rules,
            description:
                "Clears the marks a load leaves on the helpers and the Juicery, on the island's first step.",
            run: clearLoadMarks,
        }),
        defineSystem({
            name: "forgetChores",
            phase: Phase.Rules,
            description:
                "Forgets a player's chores done as the player resets the tutorials.",
            run: forgetChores,
        }),
        defineSystem({
            name: "markHeldHandles",
            phase: Phase.Rules,
            //  After the orders run, which bring a holder to its handle.
            after: [orders.systems.runOrders],
            description:
                "Marks a handle held by an islander a player sent as that player's chore done.",
            run: markHeldHandles,
        }),
        defineSystem({
            name: "hireWorkers",
            phase: Phase.Rules,
            answers: ["hireWorker"],
            description: "Hires a worker the shop buys from the treasury.",
            run: hireWorkers,
        }),
        defineSystem({
            name: "home",
            phase: Phase.Rules,
            description: "Walks each free worker home.",
            run: homeWorkers,
        }),
    ],
}))();
