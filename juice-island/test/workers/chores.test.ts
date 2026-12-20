// @vitest-environment node
import { expect, it } from "vitest";
import { addPlayer, dropPlayer, removePlayer } from "@spawnite/engine/testing";
import {
    destroy,
    readTrait,
    readUnixSeconds,
    requireAuthority,
    setTrait,
    writeCommand,
    type Entity,
} from "@spawnite/engine/core";
import {
    addCargo,
    countCargo,
    readCargo,
    removeCargo,
    setCarryCapacity,
    type CargoHandle,
} from "@spawnite/engine/carrying";
import { OrderTrait } from "@spawnite/engine/orders";
import { BoatState, boatRows, BoatTrait, findBoat } from "../../src/dock/boat";
import {
    findPressPart,
    findSocket,
    SocketTrait,
    SpoutTrait,
} from "../../src/juice/stations";
import {
    basketCapacity,
    lime,
    limeJuice,
    orange,
    orangeJuice,
} from "../../src/juice/cargo";
import { findHopper } from "../../src/juice/hoppers";
import { workers as workerPlugin } from "../../src/workers/workers";
import {
    isHopperTaking,
    readHomeSpot,
    readSpoutStand,
    readTreeStand,
} from "../../src/workers/workplaces";
import { readWorkerOrder } from "../../src/workers/orderState";
import {
    HopperSide,
    isChoreDoneBy,
    isChoreTaught,
    OrderKind,
    OrderStage,
    readChoreBit,
    teachableChores,
    type TeachableChore,
} from "../../src/workers/helpers";
import { readHelpers } from "../../src/juice/stations";
import {
    counterStand,
    handleSpot,
    PlotCrop,
    sockets,
    westHopperSpot,
} from "../../src/land/layout";
import {
    findStand,
    RushSize,
    RushTrait,
    walkInSeconds,
    type Customer,
} from "../../src/juice/stand";
import {
    liveGame,
    openingSockets,
    openIsland,
    sendOrder,
    spawnWorker,
    play,
    standAt,
    step,
    stepRendered,
    teachChores,
    type World,
} from "../island";

//  The workers' chores with nobody tapping: each free worker takes the moored
//  boat, then bottles at a spout, then a ripe tree, then a free handle,
//  and a worker on a handle no tap sent lets go for any of those.

/** The island with no tree planted, `workers` workers at home and a player
 *  on it, not yet stepped, so no chore waits until a test sets one. */
async function openChoreIsland(workers = 2) {
    const island = await openIsland(null, undefined, liveGame);
    const { world } = island;
    for (const socket of openingSockets)
        setTrait(
            requireAuthority(world),
            findSocket(world, socket)!,
            SocketTrait,
            {
                planted: false,
            },
        );
    const player = addPlayer(world, { name: "Ada" });
    const spawned = Array.from({ length: workers }, (_, index) =>
        spawnWorker(world, index, readHomeSpot(index)),
    );
    return { ...island, player, workers: spawned };
}

const readKind = (worker: Entity) => readTrait(worker, OrderTrait)?.kind;

/** The press whose spout a worker's stage fetches from, or -1. */
function readFetchPress(worker: Entity) {
    const station = readTrait(worker, OrderTrait)?.stageStation;
    return (station && readTrait(station, SpoutTrait)?.press) ?? -1;
}

/** Moors the boat asking for `limes` lime bottles and `oranges` orange
 *  ones. */
function moorBoat(world: World, limes: number, oranges = 0) {
    setTrait(requireAuthority(world), findBoat(world)!, BoatTrait, {
        state: BoatState.Moored,
        sailed: 2,
        arrivesAtSeconds: 1,
        waitLeftSeconds: 300,
        asks: [limes, oranges, 0, 0],
        loaded: [0, 0, 0, 0],
    });
}

function fillSpout(
    world: World,
    press: number,
    cargo: CargoHandle,
    count: number,
) {
    addCargo(
        requireAuthority(world),
        findPressPart(world, { part: "spout", press })!,
        Array.from({ length: count }, () => ({ cargo })),
    );
}

/** Plants socket `socket` with fruit ripe on it. */
function ripen(world: World, socket: number) {
    const tree = findSocket(world, socket)!;
    setTrait(requireAuthority(world), tree, SocketTrait, { planted: true });
    addCargo(requireAuthority(world), tree, [{ cargo: lime }, { cargo: lime }]);
}

/** Plants every opening socket with its own fruit ripe on it. */
function ripenAll(world: World) {
    for (const socket of openingSockets) {
        const tree = findSocket(world, socket)!;
        setTrait(requireAuthority(world), tree, SocketTrait, {
            planted: true,
        });
        const cargo = sockets[socket].fruit === PlotCrop.Orange ? orange : lime;
        addCargo(requireAuthority(world), tree, [{ cargo }, { cargo }]);
    }
}

/** Opens the stand and runs a crew rush whose customers, one a place,
 *  wait at the cart asking for `asks`' juices, with all their patience
 *  and nobody more to come, or walk to it `walkedSeconds` after setting
 *  off. */
function runRush(
    world: World,
    asks: CargoHandle[],
    walkedSeconds = walkInSeconds,
) {
    const writer = requireAuthority(world);
    const now = readUnixSeconds(world);
    setTrait(writer, findBoat(world)!, BoatTrait, { sailed: 2 });
    const customers: Customer[] = asks.map((juice, place) => ({
        id: 16 + place,
        place,
        ask: boatRows.findIndex((row) => row.juice === juice),
        setOffAtSeconds: now - walkedSeconds,
        leftAtSeconds: null,
        isServed: false,
        tip: 0,
    }));
    setTrait(writer, findStand(world)!, RushTrait, {
        rush: 1,
        size: RushSize.Crew,
        setOff: 9,
        customers,
        nextSetOffAtSeconds: now + 1_000,
    });
}

/** Runs press `press` on a hopper of limes. */
function runPress(world: World, press: number) {
    addCargo(
        requireAuthority(world),
        findHopper(world, { press, side: HopperSide.West })!,
        Array(4).fill({ cargo: lime }),
    );
}

it("loads the boat, carries a spout's bottles, then picks a ripe tree, with no tap", async () => {
    const { world, workers } = await openChoreIsland(3);
    moorBoat(world, 4);
    fillSpout(world, 0, limeJuice, 5);
    fillSpout(world, 1, orangeJuice, 3);
    ripen(world, openingSockets[0]);
    await stepRendered(world);

    expect(workers.map(readKind)).toEqual([
        OrderKind.Load,
        OrderKind.Carry,
        OrderKind.Pick,
    ]);
});

it("carries no bottles the moored boat wants to the counter", async () => {
    const { world, workers } = await openChoreIsland();
    moorBoat(world, 4);
    fillSpout(world, 0, limeJuice, 5);
    await stepRendered(world);

    expect(workers.map(readKind)).toEqual([OrderKind.Load, undefined]);
});

it("sends another loader only while the boat lacks more than the loaders carry", async () => {
    const { world, workers } = await openChoreIsland();
    moorBoat(world, 20);
    fillSpout(world, 0, limeJuice, 12);
    fillSpout(world, 1, limeJuice, 8);
    await stepRendered(world);

    expect(workers.map(readKind)).toEqual([OrderKind.Load, OrderKind.Load]);
});

it("sends a second loader to the spout of the juice the first loader's spout lacks", async () => {
    const { world, workers } = await openChoreIsland();
    moorBoat(world, 6, 6);
    fillSpout(world, 0, limeJuice, basketCapacity);
    fillSpout(world, 1, orangeJuice, 6);
    await stepRendered(world);

    expect(workers.map(readKind)).toEqual([OrderKind.Load, OrderKind.Load]);
    expect(workers.map(readFetchPress)).toEqual([0, 1]);

    const [, second] = workers;
    standAt(second, readSpoutStand(1));
    for (let tick = 0; tick < 60 && countCargo(second) === 0; tick++)
        step(world);
    expect(readCargo(second).map(({ cargo }) => cargo)).toContain(
        orangeJuice.name,
    );
});

/** One loader walking to spout 0's limes for a boat that lacks them. */
async function openLoaderToSpout() {
    const island = await openChoreIsland(1);
    const { world, workers } = island;
    moorBoat(world, basketCapacity * 2);
    fillSpout(world, 0, limeJuice, basketCapacity);
    await stepRendered(world);
    expect(readFetchPress(workers[0])).toBe(0);
    const spout = findPressPart(world, { part: "spout", press: 0 })!;
    return { ...island, worker: workers[0], spout };
}

it("sends a loader whose spout is gone to another spout holding what the boat lacks", async () => {
    const { world, worker, spout } = await openLoaderToSpout();
    fillSpout(world, 1, limeJuice, 4);

    destroy(requireAuthority(world), spout);
    step(world);

    expect(readKind(worker)).toBe(OrderKind.Load);
    expect(readFetchPress(worker)).toBe(1);
});

it("ends an empty-handed loader's order when its spout is gone and no other holds what the boat lacks", async () => {
    const { world, worker, spout } = await openLoaderToSpout();

    destroy(requireAuthority(world), spout);
    step(world);

    expect(readKind(worker)).toBeUndefined();
});

it("ends an empty-handed carry whose spout is gone, so the worker comes free", async () => {
    const { world, workers } = await openChoreIsland(1);
    const [worker] = workers;
    fillSpout(world, 0, orangeJuice, 5);
    await stepRendered(world);
    expect(readKind(worker)).toBe(OrderKind.Carry);

    destroy(
        requireAuthority(world),
        findPressPart(world, { part: "spout", press: 0 })!,
    );
    step(world);

    expect(readKind(worker)).toBeUndefined();
});

it("ends a hold whose handle is gone, so the worker comes free", async () => {
    const { world, workers } = await openChoreIsland(1);
    const [worker] = workers;
    runPress(world, 0);
    await stepRendered(world);
    step(world);
    expect(readKind(worker)).toBe(OrderKind.Hold);

    destroy(
        requireAuthority(world),
        findPressPart(world, { part: "handle", press: 0 })!,
    );
    step(world);

    expect(readKind(worker)).toBeUndefined();
});

it("takes what a loader holds to the boat when its spout goes mid-fetch", async () => {
    const { world, worker, spout } = await openLoaderToSpout();
    standAt(worker, readSpoutStand(0));
    for (let tick = 0; tick < 60 && countCargo(worker) === 0; tick++)
        step(world);
    expect(countCargo(worker)).toBeGreaterThan(0);

    destroy(requireAuthority(world), spout);
    step(world);

    expect(readKind(worker)).toBe(OrderKind.Load);
    expect(readTrait(worker, OrderTrait)?.stage).toBe(OrderStage.Deliver);
});

it("shares a spout's bottles out among the loaders on their way, so a third loader takes the next spout", async () => {
    const { world, workers } = await openChoreIsland(3);
    //  Baskets of half a spout, so two loaders empty spout 0 between them.
    const half = basketCapacity / 2;
    for (const worker of workers)
        setCarryCapacity(requireAuthority(world), worker, half);
    moorBoat(world, half * 3);
    fillSpout(world, 0, limeJuice, half * 2);
    fillSpout(world, 1, limeJuice, half);
    await stepRendered(world);

    expect(workers.map(readKind)).toEqual([
        OrderKind.Load,
        OrderKind.Load,
        OrderKind.Load,
    ]);
    expect(workers.map((worker) => readWorkerOrder(worker)?.index)).toEqual([
        0, 0, 1,
    ]);
});

it("counts a fetching loader's bottles in hand, and sends no second loader for what it already took", async () => {
    const { world, workers } = await openChoreIsland();
    const [first, second] = workers;
    moorBoat(world, basketCapacity);
    fillSpout(world, 0, limeJuice, basketCapacity);
    await stepRendered(world);
    expect(workers.map(readKind)).toEqual([OrderKind.Load, undefined]);

    standAt(first, readSpoutStand(0));
    for (let tick = 0; tick < 60 && countCargo(first) === 0; tick++)
        step(world);
    expect(countCargo(first)).toBeGreaterThan(0);
    expect(countCargo(first)).toBeLessThan(basketCapacity);
    step(world);

    expect(readKind(second)).toBeUndefined();
});

it("counts the surplus juice a loader's basket fills with, and sends a second loader for the juice it cannot take", async () => {
    const { world, workers } = await openChoreIsland();
    //  A basket of eight, which the spout's first eight limes fill, four
    //  of them more than the boat lacks.
    setCarryCapacity(requireAuthority(world), workers[0], 8);
    moorBoat(world, 4, 4);
    fillSpout(world, 0, limeJuice, 8);
    fillSpout(world, 0, orangeJuice, 4);
    fillSpout(world, 1, orangeJuice, 4);
    await stepRendered(world);

    expect(workers.map(readKind)).toEqual([OrderKind.Load, OrderKind.Load]);
});

it("holds a running press's handle when nothing else waits, and lets go for a ripe tree", async () => {
    const { world, workers } = await openChoreIsland(1);
    const [worker] = workers;
    runPress(world, 0);
    //  The press starts in the step, and its handle waits from the next.
    await stepRendered(world);
    step(world);
    expect(readKind(worker)).toBe(OrderKind.Hold);

    ripen(world, openingSockets[0]);
    step(world);
    expect(readKind(worker)).toBe(OrderKind.Pick);
});

it("lets go of a handle no tap sent for a tap that waits, and takes the tap", async () => {
    const { world, player, workers } = await openChoreIsland(1);
    const [worker] = workers;
    runPress(world, 0);
    await stepRendered(world);
    step(world);
    expect(readKind(worker)).toBe(OrderKind.Hold);

    ripen(world, openingSockets[0]);
    expect(sendOrder(world, player, OrderKind.Pick, openingSockets[0])).toEqual(
        { accepted: true },
    );
    step(world);
    expect(readTrait(worker, OrderTrait)).toMatchObject({
        kind: OrderKind.Pick,
        player,
    });
});

it("keeps a handle a tap sent the worker to after its sender leaves, while another player's tap waits", async () => {
    const { world, player, workers } = await openChoreIsland(1);
    const [worker] = workers;
    const ben = addPlayer(world, { name: "Ben" });
    runPress(world, 0);
    await stepRendered(world);
    expect(sendOrder(world, ben, OrderKind.Hold, 0)).toEqual({
        accepted: true,
    });
    removePlayer(world, ben);
    step(world);

    ripen(world, openingSockets[0]);
    expect(sendOrder(world, player, OrderKind.Pick, openingSockets[0])).toEqual(
        { accepted: true },
    );
    step(world);
    expect(readKind(worker)).toBe(OrderKind.Hold);
});

it("takes its next chore on the step its last one ends, never free between", async () => {
    const { world, workers } = await openChoreIsland(1);
    const [worker] = workers;
    fillSpout(world, 0, limeJuice, 2);
    ripen(world, openingSockets[0]);
    await stepRendered(world);
    expect(readKind(worker)).toBe(OrderKind.Carry);

    //  The bottles go before the worker reaches the spout, so its Carry
    //  ends there with nothing to take, and the ripe tree waits.
    const spout = findPressPart(world, { part: "spout", press: 0 })!;
    removeCargo(requireAuthority(world), spout, { count: 2 });
    standAt(worker, readSpoutStand(0));
    step(world);
    expect(readKind(worker)).toBe(OrderKind.Pick);
});

it("keeps a handle a tap sent the worker to while other work waits", async () => {
    const { world, player, workers } = await openChoreIsland(1);
    const [worker] = workers;
    runPress(world, 0);
    await stepRendered(world);
    expect(sendOrder(world, player, OrderKind.Hold, 0)).toEqual({
        accepted: true,
    });

    ripen(world, openingSockets[0]);
    step(world);
    expect(readKind(worker)).toBe(OrderKind.Hold);
});

it("stands at home with no chore and nobody on the island", async () => {
    const island = await openIsland(null, undefined, liveGame);
    const worker = spawnWorker(island.world, 0, readHomeSpot(0));
    await stepRendered(island.world);

    expect(readKind(worker)).toBeUndefined();
});

it("picks no ripe tree while no hopper has room for its fruit", async () => {
    const { world, workers } = await openChoreIsland(1);
    expect(isHopperTaking(world, PlotCrop.Lime)).toBe(true);
    for (const press of [0, 1])
        for (const side of [HopperSide.West, HopperSide.East]) {
            const hopper = findHopper(world, { press, side })!;
            addCargo(
                requireAuthority(world),
                hopper,
                Array(basketCapacity).fill({ cargo: lime }),
            );
        }
    expect(isHopperTaking(world, PlotCrop.Lime)).toBe(false);
    ripen(world, openingSockets[0]);
    await stepRendered(world);

    expect(readKind(workers[0])).not.toBe(OrderKind.Pick);
});

it("takes one worker off its chores for a rush, which serves the stand and the other works on", async () => {
    const { world, workers } = await openChoreIsland();
    runRush(world, [limeJuice]);
    fillSpout(world, 0, orangeJuice, 2);
    ripen(world, openingSockets[0]);
    await stepRendered(world);
    //  Nothing asked waits at a spout, so the stand's worker stands by.
    expect(workers.map(readKind)).toEqual([undefined, OrderKind.Carry]);

    fillSpout(world, 1, limeJuice, 1);
    step(world);
    expect(workers.map(readKind)).toEqual([OrderKind.Serve, OrderKind.Carry]);
});

it("walks an asked bottle to the stand rather than the counter during a rush", async () => {
    const { world, workers } = await openChoreIsland();
    moorBoat(world, 0, 4);
    fillSpout(world, 1, orangeJuice, 4);
    await stepRendered(world);
    expect(workers.map(readKind)).toEqual([OrderKind.Load, undefined]);

    runRush(world, [limeJuice]);
    fillSpout(world, 0, limeJuice, 2);
    step(world);
    expect(workers.map(readKind)).toEqual([OrderKind.Load, OrderKind.Serve]);
});

it("carries no asked bottle to the counter while the stand's workers are on their way", async () => {
    const { world, workers } = await openChoreIsland();
    runRush(world, [limeJuice]);
    fillSpout(world, 0, limeJuice, 2);
    ripen(world, openingSockets[0]);
    await stepRendered(world);

    expect(workers.map(readKind)).toEqual([OrderKind.Serve, OrderKind.Pick]);
});

it("picks a tree whose fruit the moored boat lacks before a nearer one", async () => {
    const { world, workers } = await openChoreIsland(1);
    ripenAll(world);
    //  The nearest ripe tree to the worker's home is an orange.
    moorBoat(world, 4, 0);
    await stepRendered(world);

    expect(readKind(workers[0])).toBe(OrderKind.Pick);
    expect(sockets[readWorkerOrder(workers[0])!.index].fruit).toBe(
        PlotCrop.Lime,
    );
});

it("carries no bottle to the counter that a customer still walking to the cart asks for", async () => {
    const { world, workers } = await openChoreIsland();
    runRush(world, [limeJuice], 0);
    fillSpout(world, 0, limeJuice, 1);
    await stepRendered(world);

    expect(workers.map(readKind)).toEqual([undefined, undefined]);
});

//  A chore stays the players' until someone on the island taps it, and a
//  worker takes one of its kind on its own only after.

/** Leaves `chore` alone waiting: a ripe tree, a running press with its
 *  handle free, a spout's bottles, or the moored boat and its bottles. */
async function waitFor(world: World, chore: TeachableChore) {
    if (chore === OrderKind.Pick) ripen(world, openingSockets[0]);
    else if (chore === OrderKind.Hold) runPress(world, 0);
    else if (chore === OrderKind.Carry) fillSpout(world, 0, limeJuice, 2);
    else {
        moorBoat(world, 4);
        fillSpout(world, 0, limeJuice, 4);
    }
    await stepRendered(world);
    //  A press starts in the step, and its handle waits from the next.
    step(world);
}

it.each(teachableChores)(
    "leaves %s to the players until the island is taught it, then a worker takes it",
    async (chore) => {
        const { world, workers } = await openChoreIsland(1);
        teachChores(
            world,
            teachableChores.filter((each) => each !== chore),
        );
        await waitFor(world, chore);
        expect(readKind(workers[0])).toBeUndefined();

        teachChores(world, teachableChores);
        step(world);
        expect(readKind(workers[0])).toBe(chore);
    },
);

/** Stands `worker` at socket `socket`'s tree, then at the west press's
 *  west hopper, a few seconds each, as its walk would take it: a pick
 *  done, its fruit put down. */
function pickAndDrop(world: World, worker: Entity, socket: number) {
    standAt(worker, readTreeStand(socket));
    play(world, 3);
    standAt(worker, westHopperSpot(0));
    play(world, 3);
}

it("learns a pick once the islander a tap sent puts its fruit down, then a worker takes the next on its own", async () => {
    const { world, player, workers } = await openChoreIsland();
    teachChores(world, []);
    ripen(world, openingSockets[0]);
    ripen(world, openingSockets[1]);
    await stepRendered(world);

    expect(sendOrder(world, player, OrderKind.Pick, openingSockets[0])).toEqual(
        { accepted: true },
    );
    //  Sent is not done: the tap alone teaches nothing.
    expect(isChoreTaught(readHelpers(world), OrderKind.Pick)).toBe(false);
    expect(workers.map(readKind)).toEqual([OrderKind.Pick, undefined]);

    pickAndDrop(world, workers[0], openingSockets[0]);
    expect(isChoreTaught(readHelpers(world), OrderKind.Pick)).toBe(true);
    step(world);
    const unsent = workers.filter(
        (worker) =>
            readKind(worker) === OrderKind.Pick &&
            readTrait(worker, OrderTrait)?.player === null,
    );
    expect(unsent).toHaveLength(1);
    expect(readHelpers(world)?.takenOverChores).toBe(
        readChoreBit(OrderKind.Pick),
    );
});

it("teaches nothing from a carry that finds its spout empty, and teaches a pick its worker finishes after its sender left", async () => {
    const { world, player, workers } = await openChoreIsland(1);
    teachChores(world, []);
    fillSpout(world, 0, limeJuice, 2);
    await stepRendered(world);
    sendOrder(world, player, OrderKind.Carry, 0);
    const spout = findPressPart(world, { part: "spout", press: 0 })!;
    removeCargo(requireAuthority(world), spout, { count: 2 });
    standAt(workers[0], readSpoutStand(0));
    play(world, 2);
    expect(readKind(workers[0])).toBeUndefined();
    expect(isChoreTaught(readHelpers(world), OrderKind.Carry)).toBe(false);

    //  The pick was sent and done, whoever is on to see it.
    ripen(world, openingSockets[0]);
    sendOrder(world, player, OrderKind.Pick, openingSockets[0]);
    dropPlayer(world, player);
    addPlayer(world, { name: "Bo" });
    pickAndDrop(world, workers[0], openingSockets[0]);
    expect(isChoreTaught(readHelpers(world), OrderKind.Pick)).toBe(true);
});

it("learns the pick alone from two players' picks sent on the same step", async () => {
    const { world, player, workers } = await openChoreIsland();
    const bo = addPlayer(world, { name: "Bo" });
    teachChores(world, []);
    ripen(world, openingSockets[0]);
    ripen(world, openingSockets[1]);
    await stepRendered(world);

    const writer = requireAuthority(world);
    for (const [sender, socket] of [
        [player, openingSockets[0]],
        [bo, openingSockets[1]],
    ] as const)
        writeCommand(writer, sender, {
            command: workerPlugin.commands.sendOrder,
            payload: { kind: OrderKind.Pick, index: socket },
        });
    step(world);
    expect(workers.map(readKind)).toEqual([OrderKind.Pick, OrderKind.Pick]);

    //  Both pick, then both put their fruit down on the same step.
    standAt(workers[0], readTreeStand(openingSockets[0]));
    standAt(workers[1], readTreeStand(openingSockets[1]));
    play(world, 3);
    expect(workers.map((worker) => countCargo(worker) > 0)).toEqual([
        true,
        true,
    ]);
    standAt(workers[0], westHopperSpot(0));
    standAt(workers[1], westHopperSpot(0));
    play(world, 3);
    expect(workers.map((worker) => countCargo(worker))).toEqual([0, 0]);
    const helpers = readHelpers(world);
    for (const chore of teachableChores)
        expect(isChoreTaught(helpers, chore)).toBe(chore === OrderKind.Pick);
    expect(isChoreDoneBy(player, OrderKind.Pick)).toBe(true);
    expect(isChoreDoneBy(bo, OrderKind.Pick)).toBe(true);
});

it("teaches neither a load nor a carry from a loader whose boat sails before it, and sells its bottles at the counter", async () => {
    const { world, player, workers } = await openChoreIsland(1);
    teachChores(world, []);
    moorBoat(world, 4);
    fillSpout(world, 0, limeJuice, 4);
    await stepRendered(world);
    expect(sendOrder(world, player, OrderKind.Load)).toEqual({
        accepted: true,
    });
    standAt(workers[0], readSpoutStand(0));
    play(world, 2);
    expect(countCargo(workers[0])).toBe(4);

    setTrait(requireAuthority(world), findBoat(world)!, BoatTrait, {
        state: BoatState.Away,
    });
    standAt(workers[0], counterStand);
    play(world, 3);
    expect(countCargo(workers[0])).toBe(0);
    //  The player followed the boat, so the counter's carry is untaught.
    expect(isChoreTaught(readHelpers(world), OrderKind.Load)).toBe(false);
    expect(isChoreTaught(readHelpers(world), OrderKind.Carry)).toBe(false);
});

it("learns the handle once the islander a tap sent holds it", async () => {
    const { world, player, workers } = await openChoreIsland(1);
    teachChores(world, []);
    runPress(world, 0);
    await stepRendered(world);
    step(world);

    expect(sendOrder(world, player, OrderKind.Hold, 0)).toEqual({
        accepted: true,
    });
    expect(isChoreTaught(readHelpers(world), OrderKind.Hold)).toBe(false);
    standAt(workers[0], handleSpot(0));
    play(world, 2);
    expect(isChoreTaught(readHelpers(world), OrderKind.Hold)).toBe(true);
});

it("serves a rush on its own before the counter's carry is taught, as the stand's rule always did", async () => {
    const { world, workers } = await openChoreIsland();
    teachChores(world, [OrderKind.Pick]);
    runRush(world, [limeJuice]);
    fillSpout(world, 0, limeJuice, 1);
    ripen(world, openingSockets[0]);
    await stepRendered(world);

    expect(workers.map(readKind)).toEqual([OrderKind.Serve, OrderKind.Pick]);
});
