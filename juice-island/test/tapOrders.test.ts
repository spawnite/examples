// @vitest-environment node
import { expect, it } from "vitest";
import {
    addPlayer,
    dropPlayer,
    runStepForTest,
    setWorldStanding,
    WorldRole,
    writePredictedForTest,
} from "@spawnite/engine/testing";
import { sendPlayerInput } from "@spawnite/engine";
import { characters } from "@spawnite/engine/characters";
import {
    CommandStatus,
    destroy,
    findCharacter,
    findCommandResult,
    GiveUpReason,
    readTrait,
    requireAuthority,
    respawnCharacter,
    setTrait,
    WorldStanding,
    writeCommand,
    type AuthoritativeStep,
    type Entity,
} from "@spawnite/engine/core";
import {
    addCargo,
    countCargo,
    moveCargo,
    readCargo,
    readRecovery,
    removeCargo,
    type CargoHandle,
} from "@spawnite/engine/carrying";
import { BoatState, BoatTrait, findBoat } from "../src/dock/boat";
import { HireRefusal } from "../src/juice/chain";
import {
    findJuicery,
    findPressPart,
    findSocket,
    PickTrait,
    SoldTrait,
    TreasuryTrait,
} from "../src/juice/stations";
import { lime, limeJuice, orangeJuice } from "../src/juice/cargo";
import { IslandUpgrade, fallSeconds } from "../src/juice/recipes";
import { islandUpgrades, JuiceryTrait } from "../src/juice/upgrades";
import { findHopper, isPressRunning } from "../src/juice/hoppers";
import { findTreasury } from "../src/juice/treasury";
import {
    workers,
    OrderRefusal,
    readQueuedOrders,
} from "../src/workers/workers";
import {
    readHomeSpot,
    readSpoutStand,
    readTreeStand,
} from "../src/workers/workplaces";
import { boardIndex } from "../src/workers/trailStops";
import {
    findOrderedIslander,
    WorkerPhase,
    readWorkerProgress,
} from "../src/workers/orderState";
import {
    findPavilion,
    pavilionStages,
    PavilionTrait,
    readPavilion,
} from "../src/juice/pavilion";
import {
    freeWorkers,
    HelpersTrait,
    HopperSide,
    mostWorkers,
    readWorkerPrice,
    OrderKind,
    OrderStage,
} from "../src/workers/helpers";
import { OrderTrait } from "@spawnite/engine/orders";
import { readContributions } from "../src/records/islandRecord";
import {
    boatLoadSpot,
    crateSpot,
    pavilionCrateSpot,
    plateau,
    sockets,
    spoutSpot,
    westHopperSpot,
    counterStand,
} from "../src/land/layout";
import { workerWalkReach } from "../src/scenes/Islanders";
import {
    findTapOrder,
    listTargetIslanders,
    TapKind,
} from "../src/controls/tap";
import { findChoreMarker, findChorePointer } from "../src/controls/tutorials";
import {
    CarriedSourcesTrait,
    noteCarriedSources,
} from "../src/workers/playerIslanders";
import { PathTrait } from "@spawnite/engine/core";
import { Vector3 } from "three";
import {
    islanderGame,
    join,
    openingSockets,
    openIsland,
    play,
    sendOrder,
    spawnWorker,
    standAt,
    step,
    stepRendered,
    type World,
} from "./island";

//  A tap's order with no room: the nearest free worker takes it, walks the
//  goods from where the tap named to where they go, and the island
//  credits the player who sent it, as it credits a player's own hands.
//  Each worker is held at the stand its order walks it to, so no ground is
//  needed.

async function openTapIsland() {
    const island = await openIsland();
    const { world } = island;
    const player = addPlayer(world, { name: "Ada" });
    const near = spawnWorker(world, 0, readHomeSpot(0));
    const far = spawnWorker(world, 1, [0, plateau, 30]);
    await stepRendered(world);
    return { ...island, player, near, far };
}

const readOrder = (worker: Entity) => readTrait(worker, OrderTrait);

/** Grows socket `socket` a full harvest, ripe on its tree. */
function ripen(world: World, socket: number, count = 2) {
    const tree = findSocket(world, socket)!;
    addCargo(
        requireAuthority(world),
        tree,
        Array.from({ length: count }, () => ({ cargo: lime })),
    );
}

it("refuses an order with nothing to do, and queues one with every worker at work", async () => {
    const { world, player } = await openTapIsland();
    const bare = sockets.findIndex(
        (_, socket) => !openingSockets.includes(socket),
    );
    expect(sendOrder(world, player, OrderKind.Pick, bare)).toEqual({
        accepted: false,
        reason: OrderRefusal.NothingToDo,
    });
    const [socket] = openingSockets;
    expect(sendOrder(world, player, OrderKind.Pick, socket)).toEqual({
        accepted: true,
    });
    ripen(world, openingSockets[1]);
    expect(sendOrder(world, player, OrderKind.Pick, openingSockets[1])).toEqual(
        {
            accepted: true,
        },
    );
    ripen(world, openingSockets[2]);
    expect(sendOrder(world, player, OrderKind.Pick, openingSockets[2])).toEqual(
        {
            accepted: true,
        },
    );
    expect(readQueuedOrders(player)).toMatchObject([
        { kind: OrderKind.Pick, index: openingSockets[2] },
    ]);
});

it("sends one worker to a thing, and answers a second tap with the worker on its way", async () => {
    const { world, player, near, far } = await openTapIsland();
    const [socket] = openingSockets;
    ripen(world, socket);
    expect(sendOrder(world, player, OrderKind.Pick, socket)).toEqual({
        accepted: true,
    });
    expect(sendOrder(world, player, OrderKind.Pick, socket)).toEqual({
        accepted: false,
        reason: OrderRefusal.OnTheWay,
    });
    expect(
        findOrderedIslander(world, { kind: OrderKind.Pick, index: socket }),
    ).toBe(near);
    expect(readOrder(far)).toBeUndefined();
});

it("sends one worker to a press, whether it carries the bottles or holds the handle", async () => {
    const { world, player, near, far } = await openTapIsland();
    const spout = findPressPart(world, { part: "spout", press: 0 })!;
    const hopper = findHopper(world, { press: 0, side: HopperSide.West })!;
    addCargo(requireAuthority(world), hopper, Array(4).fill({ cargo: lime }));
    await stepRendered(world);
    expect(sendOrder(world, player, OrderKind.Hold, 0)).toEqual({
        accepted: true,
    });
    addCargo(requireAuthority(world), spout, [{ cargo: limeJuice }]);
    await stepRendered(world);
    expect(sendOrder(world, player, OrderKind.Carry, 0)).toEqual({
        accepted: false,
        reason: OrderRefusal.OnTheWay,
    });
    expect(readOrder(far)).toBeUndefined();

    //  And the other way round, at the second press.
    addCargo(
        requireAuthority(world),
        findPressPart(world, { part: "spout", press: 1 })!,
        [{ cargo: limeJuice }],
    );
    await stepRendered(world);
    expect(sendOrder(world, player, OrderKind.Carry, 1)).toEqual({
        accepted: true,
    });
    addCargo(
        requireAuthority(world),
        findHopper(world, { press: 1, side: HopperSide.West })!,
        Array(4).fill({ cargo: lime }),
    );
    await stepRendered(world);
    expect(isPressRunning(world, 1)).toBe(true);
    expect(sendOrder(world, player, OrderKind.Hold, 1)).toEqual({
        accepted: false,
        reason: OrderRefusal.OnTheWay,
    });
    expect(readOrder(near)?.kind).toBe(OrderKind.Hold);
    expect(readOrder(far)?.kind).toBe(OrderKind.Carry);
});

it("sends one worker to the pavilion, whichever spout its bottles come from", async () => {
    const { world, player, near, far } = await openTapIsland();
    setTrait(requireAuthority(world), findBoat(world)!, BoatTrait, {
        sailed: 2,
        arrivesAtSeconds: 2_000_000,
    });
    addCargo(
        requireAuthority(world),
        findPressPart(world, { part: "spout", press: 0 })!,
        [{ cargo: limeJuice }],
    );
    await stepRendered(world);
    expect(sendOrder(world, player, OrderKind.Deliver)).toEqual({
        accepted: true,
    });
    standAt(near, readSpoutStand(0));
    play(world, 3);
    expect(countCargo(near)).toBe(1);
    addCargo(
        requireAuthority(world),
        findPressPart(world, { part: "spout", press: 1 })!,
        [{ cargo: limeJuice }],
    );
    await stepRendered(world);
    expect(sendOrder(world, player, OrderKind.Deliver)).toEqual({
        accepted: false,
        reason: OrderRefusal.OnTheWay,
    });
    expect(readOrder(far)).toBeUndefined();
});

it("reads a pavilion worker as walking from the spout until its bottles are down there", async () => {
    const { world, player, near } = await openTapIsland();
    setTrait(requireAuthority(world), findBoat(world)!, BoatTrait, {
        sailed: 2,
        arrivesAtSeconds: 2_000_000,
    });
    addCargo(
        requireAuthority(world),
        findPressPart(world, { part: "spout", press: 0 })!,
        [{ cargo: limeJuice }],
    );
    await stepRendered(world);
    sendOrder(world, player, OrderKind.Deliver);
    standAt(near, readSpoutStand(0));
    expect(readWorkerProgress(near)?.phase).toBe(WorkerPhase.Walking);
    //  The tick its stage turns, before the stand moves to the pavilion.
    for (let tick = 0; tick < 60; tick++) {
        if (readOrder(near)?.stage === OrderStage.Deliver) break;
        step(world);
    }
    expect(readOrder(near)?.stage).toBe(OrderStage.Deliver);
    expect(readWorkerProgress(near)?.phase).toBe(WorkerPhase.Walking);
});

it("reads a picking worker as working at its tree, and leaving once its basket goes", async () => {
    const { world, player, near } = await openTapIsland();
    const [socket] = openingSockets;
    ripen(world, socket);
    sendOrder(world, player, OrderKind.Pick, socket);
    expect(readWorkerProgress(near)?.phase).toBe(WorkerPhase.Walking);
    standAt(near, readTreeStand(socket));
    step(world);
    expect(readWorkerProgress(near)?.phase).toBe(WorkerPhase.Working);
    play(world, 3);
    expect(readOrder(near)?.stage).toBe(OrderStage.Deliver);
    expect(readWorkerProgress(near)?.phase).toBe(WorkerPhase.Leaving);
});

it("sends one worker to empty the island crate", async () => {
    const { world, player, far } = await openTapIsland();
    addCargo(requireAuthority(world), world, [{ cargo: lime }]);
    await stepRendered(world);
    expect(sendOrder(world, player, OrderKind.Crate)).toEqual({
        accepted: true,
    });
    expect(sendOrder(world, player, OrderKind.Crate)).toEqual({
        accepted: false,
        reason: OrderRefusal.OnTheWay,
    });
    expect(readOrder(far)).toBeUndefined();
});

it("sends a loader per tap to the moored boat, each loading from a spout", async () => {
    const { world, player, near, far } = await openTapIsland();
    setTrait(requireAuthority(world), findBoat(world)!, BoatTrait, {
        state: BoatState.Moored,
        sailed: 2,
        arrivesAtSeconds: 1,
        waitLeftSeconds: 300,
        asks: [3, 0, 0, 0],
        loaded: [0, 0, 0, 0],
    });
    addCargo(
        requireAuthority(world),
        findPressPart(world, { part: "spout", press: 0 })!,
        Array.from({ length: 5 }, () => ({ cargo: limeJuice })),
    );
    await stepRendered(world);
    expect(sendOrder(world, player, OrderKind.Load)).toEqual({
        accepted: true,
    });
    expect(sendOrder(world, player, OrderKind.Load)).toEqual({
        accepted: true,
    });
    expect(readOrder(near)?.kind).toBe(OrderKind.Load);
    expect(readOrder(far)?.kind).toBe(OrderKind.Load);
});

it("keeps a press's bottles the moored boat wants for the boat, with one press or two, and sells them once it sails", async () => {
    const { world, player } = await openTapIsland();
    const authority = requireAuthority(world);
    setTrait(authority, findJuicery(world)!, JuiceryTrait, {
        [islandUpgrades[IslandUpgrade.SecondPress].field]: true,
    });
    await stepRendered(world);
    const moor = (asks: number[]) =>
        setTrait(authority, findBoat(world)!, BoatTrait, {
            state: BoatState.Moored,
            sailed: 0,
            arrivesAtSeconds: 1,
            waitLeftSeconds: 300,
            asks,
            loaded: [0, 0, 0, 0],
        });
    const pour = (press: number, cargo: CargoHandle) =>
        addCargo(authority, findPressPart(world, { part: "spout", press })!, [
            { cargo },
        ]);
    const tap = (index: number) =>
        findTapOrder(world, { kind: TapKind.Press, index });
    pour(0, limeJuice);
    pour(1, orangeJuice);

    //  The boat wants the west press's lime alone: the east press sells.
    moor([3, 0, 0, 0]);
    await stepRendered(world);
    expect(tap(0)?.kind).not.toBe(OrderKind.Carry);
    expect(tap(1)).toEqual({ kind: OrderKind.Carry, index: 1 });
    expect(sendOrder(world, player, OrderKind.Carry, 0)).toEqual({
        accepted: false,
        reason: OrderRefusal.NothingToDo,
    });

    //  It wants both: neither press sells, and the boat loads either.
    moor([3, 2, 0, 0]);
    await stepRendered(world);
    expect(tap(0)?.kind).not.toBe(OrderKind.Carry);
    expect(tap(1)?.kind).not.toBe(OrderKind.Carry);
    expect(sendOrder(world, player, OrderKind.Carry, 1)).toEqual({
        accepted: false,
        reason: OrderRefusal.NothingToDo,
    });
    expect(findTapOrder(world, { kind: TapKind.Boat, index: 0 })).toEqual({
        kind: OrderKind.Load,
        index: 0,
    });

    //  While the press runs with its handle free, a tap still sends
    //  nobody: the bubble names the boat, as the pointer does.
    const hopper = findHopper(world, { press: 0, side: HopperSide.West })!;
    addCargo(authority, hopper, Array(4).fill({ cargo: lime }));
    await stepRendered(world);
    expect(isPressRunning(world, 0)).toBe(true);
    expect(tap(0)).toBeNull();

    //  Once it sails, the bottles are the counter's again.
    setTrait(authority, findBoat(world)!, BoatTrait, {
        state: BoatState.Away,
    });
    await stepRendered(world);
    expect(tap(0)).toEqual({ kind: OrderKind.Carry, index: 0 });
});

it("sends the free worker nearest the place the tap named", async () => {
    const { world, player, near, far } = await openTapIsland();
    const spout = findPressPart(world, { part: "spout", press: 0 })!;
    addCargo(requireAuthority(world), spout, [{ cargo: limeJuice }]);
    expect(sendOrder(world, player, OrderKind.Carry, 0)).toEqual({
        accepted: true,
    });
    expect(readOrder(near)).toMatchObject({
        kind: OrderKind.Carry,
        station: spout,
        player,
    });
    expect(readOrder(far)).toBeUndefined();
});

it("picks a tree into the worker's basket, then walks the fruit into a hopper and goes home", async () => {
    const { world, player, near } = await openTapIsland();
    const [socket] = openingSockets;
    ripen(world, socket, 4);
    const ripe = countCargo(findSocket(world, socket)!);
    sendOrder(world, player, OrderKind.Pick, socket);
    standAt(near, readTreeStand(socket));
    play(world, 3);
    expect(countCargo(near)).toBe(ripe);
    expect(readOrder(near)?.stage).toBe(OrderStage.Deliver);
    const hopper = findHopper(world, { press: 0, side: HopperSide.West })!;
    const before = countCargo(hopper);
    standAt(near, westHopperSpot(0));
    play(world, 3);
    expect(countCargo(near)).toBe(0);
    expect(countCargo(hopper)).toBeGreaterThan(before);
    expect(readOrder(near)).toBeUndefined();
});

it("loads the moored boat from a spout and credits the player who sent the worker", async () => {
    const { world, player, near } = await openTapIsland();
    setTrait(requireAuthority(world), findBoat(world)!, BoatTrait, {
        state: BoatState.Moored,
        sailed: 2,
        arrivesAtSeconds: 1,
        waitLeftSeconds: 300,
        asks: [3, 0, 0, 0],
        loaded: [0, 0, 0, 0],
    });
    const spout = findPressPart(world, { part: "spout", press: 0 })!;
    addCargo(
        requireAuthority(world),
        spout,
        Array.from({ length: 5 }, () => ({ cargo: limeJuice })),
    );
    await stepRendered(world);
    expect(sendOrder(world, player, OrderKind.Load)).toEqual({
        accepted: true,
    });
    const [x, , z] = spoutSpot(0);
    standAt(near, [x, plateau, z + 0.7]);
    play(world, 3);
    expect(countCargo(near)).toBe(5);
    standAt(near, boatLoadSpot);
    play(world, 3);
    expect(readTrait(findBoat(world)!, BoatTrait)?.loaded[0]).toBe(3);
    expect(readContributions(world)).toEqual([
        expect.objectContaining({ name: "Ada", bottles: 3 }),
    ]);
    expect(readTrait(player, SoldTrait)?.bottles).toBe(3);
    //  The two the boat did not ask for sell at the counter.
    expect(readOrder(near)?.stage).toBe(OrderStage.Sell);
    standAt(near, counterStand);
    play(world, 3);
    expect(readCargo(near)).toHaveLength(0);
    expect(readOrder(near)).toBeUndefined();
});

it("leaves fruit no hopper takes in the island crate, and frees the worker", async () => {
    const { world, player, near } = await openTapIsland();
    const [socket] = openingSockets;
    sendOrder(world, player, OrderKind.Pick, socket);
    standAt(near, readTreeStand(socket));
    play(world, 1);
    const picked = countCargo(near);
    expect(picked).toBeGreaterThan(0);
    //  Every hopper fills, as while each press stands with a full spout.
    for (const press of [0, 1])
        for (const side of [HopperSide.West, HopperSide.East])
            addCargo(
                requireAuthority(world),
                findHopper(world, { press, side })!,
                Array(12).fill({ cargo: lime }),
            );
    standAt(near, crateSpot);
    play(world, 1);

    expect(countCargo(near)).toBe(0);
    expect(readRecovery(world)).toEqual([
        expect.objectContaining({ count: picked }),
    ]);
    expect(readOrder(near)).toBeUndefined();

    //  Once a hopper has room, a tap on the crate sends the worker for it.
    removeCargo(
        requireAuthority(world),
        findHopper(world, { press: 0, side: HopperSide.West })!,
    );
    await stepRendered(world);
    expect(sendOrder(world, player, OrderKind.Crate)).toEqual({
        accepted: true,
    });
    play(world, 1);
    expect(countCargo(near)).toBe(picked);
    expect(readRecovery(world)).toEqual([]);
});

it("refuses a search past the trailhead's board, which names no place", async () => {
    const { world, player } = await openTapIsland();

    expect(sendOrder(world, player, OrderKind.Search, boardIndex + 1)).toEqual({
        accepted: false,
        reason: OrderRefusal.NothingToDo,
    });
});

it("brings the pavilion the bottles its stage lacks from a spout, given in the sender's name", async () => {
    const { world, player, near } = await openTapIsland();
    setTrait(requireAuthority(world), findBoat(world)!, BoatTrait, {
        sailed: 2,
        arrivesAtSeconds: 2_000_000,
    });
    const spout = findPressPart(world, { part: "spout", press: 0 })!;
    addCargo(
        requireAuthority(world),
        spout,
        Array.from({ length: 5 }, () => ({ cargo: limeJuice })),
    );
    await stepRendered(world);
    expect(sendOrder(world, player, OrderKind.Deliver)).toEqual({
        accepted: true,
    });
    standAt(near, readSpoutStand(0));
    play(world, 3);
    expect(countCargo(near)).toBe(5);
    standAt(near, pavilionCrateSpot);
    play(world, 3);

    expect(countCargo(near)).toBe(0);
    expect(readPavilion(world)?.delivered).toEqual([5]);
    expect(readContributions(world)).toEqual([
        expect.objectContaining({ name: "Ada", given: 5 }),
    ]);
    expect(readOrder(near)).toBeUndefined();
});

it("discounts only the first worker and refuses a fifth", async () => {
    const { world, player } = await openTapIsland();
    setTrait(requireAuthority(world), findTreasury(world)!, TreasuryTrait, {
        coins: 2000,
    });
    //  As a fresh island stands: the test island restores a saved one's.
    setTrait(
        requireAuthority(world),
        world.query(HelpersTrait)[0],
        HelpersTrait,
        {
            workers: freeWorkers,
        },
    );
    const hire = (price: number) => {
        const sent = writeCommand(requireAuthority(world), player, {
            command: workers.commands.hireWorker,
            payload: { price },
        });
        step(world);
        return findCommandResult(world, player, sent);
    };

    expect(freeWorkers).toBe(0);
    expect(readWorkerPrice(freeWorkers)).toBe(30);
    expect(hire(150)).toMatchObject({
        status: CommandStatus.Refused,
        reason: HireRefusal.PriceChanged,
    });
    for (const price of [30, 300, 450, 600])
        expect(hire(price)?.status).toBe(CommandStatus.Accepted);
    expect(hire(600)).toMatchObject({
        status: CommandStatus.Refused,
        reason: HireRefusal.Full,
    });
    expect(readTrait(world.query(HelpersTrait)[0], HelpersTrait)?.workers).toBe(
        mostWorkers,
    );
    expect(readTrait(findTreasury(world)!, TreasuryTrait)?.coins).toBe(
        2000 - 30 - 300 - 450 - 600,
    );
});

it("walks on to a tree out of its reach rather than end the pick", async () => {
    const { world, player, near } = await openTapIsland();
    const [socket] = openingSockets;
    const [x, , z] = readTreeStand(socket);
    sendOrder(world, player, OrderKind.Pick, socket);
    //  Within its stand's reach, and past the tree's.
    standAt(near, [
        x,
        plateau,
        z + 1.1 * Math.sign(z - sockets[socket].spot[1]),
    ]);
    play(world, 1);

    expect(readOrder(near)?.stage).toBe(OrderStage.Fetch);
    expect(countCargo(near)).toBe(0);
});

it("picks from a walk that ended the worker's reach short of its stand, away from the tree", async () => {
    const { world, player, near } = await openTapIsland();
    const [socket] = openingSockets;
    ripen(world, socket, 2);
    const ripe = countCargo(findSocket(world, socket)!);
    const [x, , z] = readTreeStand(socket);
    sendOrder(world, player, OrderKind.Pick, socket);
    //  Where the worker's walk may end: its reach short of the stand, on
    //  the side away from the tree, as a worker walking in from the path
    //  stops.
    standAt(near, [
        x,
        plateau,
        z + workerWalkReach * Math.sign(z - sockets[socket].spot[1]),
    ]);
    play(world, 3);

    expect(countCargo(near)).toBe(ripe);
    expect(readOrder(near)?.stage).toBe(OrderStage.Deliver);
});

it("sends no worker to the pavilion for golden bottles, which it refuses", async () => {
    const { world, player } = await openTapIsland();
    setTrait(requireAuthority(world), findBoat(world)!, BoatTrait, {
        sailed: 2,
        arrivesAtSeconds: 2_000_000,
    });
    addCargo(
        requireAuthority(world),
        findPressPart(world, { part: "spout", press: 0 })!,
        Array.from({ length: 3 }, () => ({
            cargo: limeJuice,
            data: { golden: true },
        })),
    );
    await stepRendered(world);

    //  The tap still asks, so the bubble shows the room's line.
    expect(findTapOrder(world, { kind: TapKind.Pavilion, index: 0 })).toEqual({
        kind: OrderKind.Deliver,
        index: 0,
    });
    expect(sendOrder(world, player, OrderKind.Deliver)).toEqual({
        accepted: false,
        reason: OrderRefusal.GoldenBottle,
    });
});

it("sends a worker to the finished bar with golden bottles, which it buys", async () => {
    const { world, player } = await openTapIsland();
    setTrait(requireAuthority(world), findBoat(world)!, BoatTrait, {
        sailed: 2,
        arrivesAtSeconds: 2_000_000,
    });
    setTrait(requireAuthority(world), findPavilion(world)!, PavilionTrait, {
        built: pavilionStages.length,
    });
    addCargo(
        requireAuthority(world),
        findPressPart(world, { part: "spout", press: 0 })!,
        [{ cargo: limeJuice, data: { golden: true } }],
    );
    await stepRendered(world);

    expect(sendOrder(world, player, OrderKind.Deliver)).toEqual({
        accepted: true,
    });
});

it("frees a worker whose crate order finds the crate already emptied, though a press runs", async () => {
    const { world, player, near } = await openTapIsland();
    addCargo(requireAuthority(world), world, [{ cargo: lime }]);
    addCargo(
        requireAuthority(world),
        findHopper(world, { press: 0, side: HopperSide.West })!,
        Array(4).fill({ cargo: lime }),
    );
    await stepRendered(world);
    expect(sendOrder(world, player, OrderKind.Crate)).toEqual({
        accepted: true,
    });
    //  Emptied before the worker comes, as by a player's own hands.
    removeCargo(requireAuthority(world), world);
    standAt(near, crateSpot);
    play(world, 1);

    expect(countCargo(near)).toBe(0);
    expect(isPressRunning(world, 0)).toBe(true);
    expect(readOrder(near)).toBeUndefined();
});

//  The players' own islanders: a tap sends the tapper's own first, and a
//  worker while it works or where the tapper has none, never another
//  player's.

it("sends the tapper's own islander first, and the nearest worker while it works", async () => {
    const { world } = await openIsland(null, undefined, islanderGame);
    const [first, second] = openingSockets;
    const { player, character } = join(world, {
        at: readTreeStand(first),
    });
    const worker = spawnWorker(world, 0, readHomeSpot(0));
    await stepRendered(world);
    ripen(world, first);
    ripen(world, second);

    expect(sendOrder(world, player, OrderKind.Pick, first)).toEqual({
        accepted: true,
    });
    expect(readOrder(character)).toMatchObject({
        kind: OrderKind.Pick,
        player,
    });
    expect(readOrder(worker)).toBeUndefined();
    expect(
        listTargetIslanders(world, { kind: TapKind.Socket, index: first }),
    ).toEqual([character]);

    expect(sendOrder(world, player, OrderKind.Pick, second)).toEqual({
        accepted: true,
    });
    expect(readOrder(worker)).toMatchObject({ kind: OrderKind.Pick, player });
});

it("sends a worker for a tapper with no islander, never another player's own", async () => {
    const { world } = await openIsland(null, undefined, islanderGame);
    const [socket] = openingSockets;
    const { character: adaIslander } = join(world, {
        at: readTreeStand(socket),
    });
    const visitor = addPlayer(world, { name: "Bo" });
    const worker = spawnWorker(world, 0, [0, plateau, 30]);
    await stepRendered(world);
    ripen(world, socket);

    expect(sendOrder(world, visitor, OrderKind.Pick, socket)).toEqual({
        accepted: true,
    });
    expect(readOrder(adaIslander)).toBeUndefined();
    expect(readOrder(worker)).toMatchObject({ player: visitor });
});

it("picks a tree with the tapper's own islander, which keeps the fruit and stands free at the tree", async () => {
    const { world } = await openIsland(null, undefined, islanderGame);
    const [socket] = openingSockets;
    const { player, character } = join(world, {
        at: readTreeStand(socket),
    });
    await stepRendered(world);
    ripen(world, socket, 4);

    sendOrder(world, player, OrderKind.Pick, socket);
    standAt(character, readTreeStand(socket));
    play(world, 3);
    expect(countCargo(character)).toBeGreaterThan(0);
    expect(countCargo(findSocket(world, socket)!)).toBe(0);
    expect(readOrder(character)).toBeUndefined();
    //  A walk past a hopper with no order drops the fruit there.
    standAt(character, westHopperSpot(0));
    play(world, 3);
    expect(countCargo(character)).toBe(0);
});

it("starts the tapper's own islander's stage again where it gave up as no-input, as in a hidden tab, so the order waits for the page", async () => {
    const { world } = await openIsland(null, undefined, islanderGame);
    const [socket] = openingSockets;
    const { player, character } = join(world, { at: [0, plateau, 30] });
    await stepRendered(world);
    ripen(world, socket);
    sendOrder(world, player, OrderKind.Pick, socket);
    const first = readOrder(character)!.stageAtSeconds;

    //  What the room writes as the 3 s wait ends with no input landed.
    setTrait(requireAuthority(world), character, OrderTrait, {
        gaveUp: GiveUpReason.NoInput,
    });
    step(world);

    expect(readOrder(character)).toMatchObject({
        kind: OrderKind.Pick,
        stage: OrderStage.Fetch,
        gaveUp: null,
    });
    expect(readOrder(character)!.stageAtSeconds).toBeGreaterThan(first);
});

it("waits for the page where the tapper's own islander's walk stops under way as the page hides, rather than end the pick", async () => {
    const { world } = await openIsland(
        null,
        undefined,
        islanderGame,
        WorldRole.Room,
    );
    const [socket] = openingSockets;
    //  A room spawns the player's own islander as the player joins.
    const player = addPlayer(world, { name: "Ada" });
    const character = findCharacter(world, player)!;
    standAt(character, [0, plateau, 30]);
    await stepRendered(world);
    ripen(world, socket);
    expect(sendOrder(world, player, OrderKind.Pick, socket)).toEqual({
        accepted: true,
    });
    const first = readOrder(character)!.stageAtSeconds;
    //  The page's walk toward the tree, under way.
    const [x, y, z] = readTreeStand(socket);
    const stand = new Vector3(x, y, z);
    writePredictedForTest(character, PathTrait, {
        corners: [stand.clone()],
        destination: stand.clone(),
    });
    step(world);
    expect(readOrder(character)?.isWalked).toBe(true);

    //  The stop the page sends as it hides, short of the tree, and no input
    //  of the page's lands on the room.
    writePredictedForTest(character, PathTrait, {
        corners: [],
        destination: stand.clone(),
    });
    play(world, 1);

    expect(readOrder(character)).toMatchObject({
        kind: OrderKind.Pick,
        stage: OrderStage.Fetch,
    });
    expect(readOrder(character)!.stageAtSeconds).toBeGreaterThan(first);
});

it("leaves a shake still falling on its tree when the player calls the islander's pick off", async () => {
    const { world } = await openIsland(null, undefined, islanderGame);
    const [socket] = openingSockets;
    const { player, character } = join(world, {
        at: readTreeStand(socket),
    });
    await stepRendered(world);
    ripen(world, socket, 4);
    const tree = findSocket(world, socket)!;
    const ripe = countCargo(tree);

    sendOrder(world, player, OrderKind.Pick, socket);
    standAt(character, readTreeStand(socket));
    for (let tick = 0; tick < 10; tick++) {
        if (readTrait(tree, PickTrait)?.picker === character) break;
        step(world);
    }
    expect(readTrait(tree, PickTrait)?.picker).toBe(character);

    //  The player sends the islander elsewhere, as a tap on the sand does.
    const elsewhere = new Vector3(0, plateau, 30);
    writePredictedForTest(character, PathTrait, {
        corners: [elsewhere.clone()],
        destination: elsewhere,
    });
    step(world);
    expect(readOrder(character)).toBeUndefined();
    play(world, fallSeconds + 0.5);

    expect(countCargo(character)).toBe(0);
    expect(countCargo(tree)).toBe(ripe);
});

/** The moored boat, asking for `limes` lime bottles. */
function moorBoat(world: World, limes = 4) {
    setTrait(requireAuthority(world), findBoat(world)!, BoatTrait, {
        state: BoatState.Moored,
        sailed: 0,
        arrivesAtSeconds: 1,
        waitLeftSeconds: 300,
        asks: [limes, 0, 0, 0],
        loaded: [0, 0, 0, 0],
    });
}

/** A player's own islander that took four limes from press 0's spout on
 *  an order of `kind` the player's tap sent, and walks them away, with
 *  `held` already in its basket as the tap came. */
async function carryFromSpout(
    kind: OrderKind.Load | OrderKind.Carry,
    held: readonly { cargo: typeof lime }[] = [],
) {
    const { world } = await openIsland(null, undefined, islanderGame);
    const { player, character } = join(world, { at: readSpoutStand(0) });
    await stepRendered(world);
    if (held.length > 0) addCargo(requireAuthority(world), character, held);
    //  A carry of the boat's bottles is refused, so its boat moors mid-carry.
    if (kind !== OrderKind.Carry) moorBoat(world);
    const spout = findPressPart(world, { part: "spout", press: 0 })!;
    addCargo(
        requireAuthority(world),
        spout,
        Array.from({ length: 4 }, () => ({ cargo: limeJuice })),
    );
    step(world);
    expect(sendOrder(world, player, kind)).toEqual({ accepted: true });
    standAt(character, readSpoutStand(0));
    play(world, 2);
    expect(countCargo(character)).toBe(4 + held.length);
    expect(countCargo(spout)).toBe(0);
    if (kind === OrderKind.Carry) moorBoat(world);
    return { world, player, character, spout };
}

/** The player's tap on the sand, which calls the islander's order off. */
function callOff(world: World, character: Entity) {
    const elsewhere = new Vector3(0, plateau, 30);
    writePredictedForTest(character, PathTrait, {
        corners: [elsewhere.clone()],
        destination: elsewhere,
    });
    step(world);
    expect(readOrder(character)).toBeUndefined();
}

it("returns a load to the island crate when membership ends on arrival at the boat", async () => {
    const { world, player, character, spout } = await carryFromSpout(
        OrderKind.Load,
    );
    expect(readOrder(character)?.stage).toBe(OrderStage.Deliver);
    setWorldStanding(world, player, WorldStanding.Member);
    standAt(character, boatLoadSpot);
    setWorldStanding(world, player, WorldStanding.Visitor);
    step(world, 2);

    expect(readTrait(findBoat(world)!, BoatTrait)?.loaded[0]).toBe(0);
    expect(readContributions(world)).toEqual([]);
    expect(readOrder(character)).toBeUndefined();
    expect(countCargo(character)).toBe(0);
    expect(countCargo(spout)).toBe(0);
    expect(readRecovery(world)).toEqual([{ cargo: limeJuice.name, count: 4 }]);
});

it("puts a called-off load's bottles back in their spout, so a tap on the boat sends a loader again", async () => {
    const { world, player, character, spout } = await carryFromSpout(
        OrderKind.Load,
    );

    callOff(world, character);

    expect(countCargo(character)).toBe(0);
    expect(countCargo(spout)).toBe(4);
    expect(readRecovery(world)).toEqual([]);
    expect(findTapOrder(world, { kind: TapKind.Boat, index: 0 })).toEqual({
        kind: OrderKind.Load,
        index: 0,
    });
    expect(findChorePointer(world, player, OrderKind.Load)).toBe(0);
    expect(findChoreMarker(world, player, OrderKind.Load)).toBe(0);
    expect(sendOrder(world, player, OrderKind.Load)).toEqual({
        accepted: true,
    });
});

it("puts a called-off carry's bottles back in their spout, where the boat still wants them", async () => {
    const { world, character, spout } = await carryFromSpout(OrderKind.Carry);

    callOff(world, character);

    expect(countCargo(spout)).toBe(4);
    expect(readRecovery(world)).toEqual([]);
});

it("puts back what fits when the press poured again meanwhile, and the rest in the island crate", async () => {
    const { world, character, spout } = await carryFromSpout(OrderKind.Load);
    addCargo(
        requireAuthority(world),
        spout,
        Array.from({ length: 10 }, () => ({ cargo: limeJuice })),
    );

    callOff(world, character);

    expect(countCargo(spout)).toBe(12);
    expect(countCargo(world)).toBe(2);
});

it("puts a called-off load's bottles in the island crate when their spout is gone", async () => {
    const { world, character, spout } = await carryFromSpout(OrderKind.Load);
    destroy(requireAuthority(world), spout);
    step(world);

    callOff(world, character);

    expect(countCargo(character)).toBe(0);
    expect(countCargo(world)).toBe(4);
});

it("puts a called-off load's bottles back in their spout once the boat sailed meanwhile", async () => {
    const { world, character, spout } = await carryFromSpout(OrderKind.Load);
    setTrait(requireAuthority(world), findBoat(world)!, BoatTrait, {
        state: BoatState.Away,
    });
    step(world);
    expect(readOrder(character)?.stage).toBe(OrderStage.Sell);

    callOff(world, character);

    expect(countCargo(spout)).toBe(4);
    expect(readRecovery(world)).toEqual([]);
});

it("puts a called-off load's bottles back in their spout when the player steers away with the keys", async () => {
    const { world, character, spout } = await carryFromSpout(OrderKind.Load);

    sendPlayerInput(character, characters.inputs.move, { x: 1, y: 0 });
    step(world);
    sendPlayerInput(character, characters.inputs.move, { x: 0, y: 0 });

    expect(readOrder(character)).toBeUndefined();
    expect(countCargo(spout)).toBe(4);
    expect(readRecovery(world)).toEqual([]);
});

it("keeps the fruit of earlier trees in the basket when the player calls the islander's next pick off", async () => {
    const { world } = await openIsland(null, undefined, islanderGame);
    const [socket] = openingSockets;
    const { player, character } = join(world, { at: [0, plateau, 30] });
    await stepRendered(world);
    addCargo(requireAuthority(world), character, [
        { cargo: lime },
        { cargo: lime },
    ]);
    ripen(world, socket, 4);
    expect(sendOrder(world, player, OrderKind.Pick, socket)).toEqual({
        accepted: true,
    });

    callOff(world, character);

    expect(countCargo(character)).toBe(2);
    expect(readRecovery(world)).toEqual([]);
});

it("puts each called-off bottle back in the spout it was taken from, of the same kind too, and a full spout's in the island crate", async () => {
    const { world } = await openIsland(null, undefined, islanderGame);
    const { player, character } = join(world, { at: readSpoutStand(0) });
    await stepRendered(world);
    moorBoat(world);
    const authority = requireAuthority(world);
    const west = findPressPart(world, { part: "spout", press: 0 })!;
    const east = findPressPart(world, { part: "spout", press: 1 })!;
    //  An orange bottle and a premium lime the islander walked off the
    //  east spout before the tap.
    addCargo(authority, east, [
        { cargo: orangeJuice },
        { cargo: limeJuice, data: { premium: true } },
    ]);
    moveCargo(authority, { from: east, to: character });
    addCargo(
        authority,
        west,
        Array.from({ length: 4 }, () => ({ cargo: limeJuice })),
    );
    step(world);
    expect(sendOrder(world, player, OrderKind.Load)).toEqual({
        accepted: true,
    });
    standAt(character, readSpoutStand(0));
    play(world, 2);
    expect(countCargo(character)).toBe(6);
    //  The west press pours again while the islander walks.
    addCargo(
        authority,
        west,
        Array.from({ length: 12 }, () => ({ cargo: limeJuice })),
    );

    callOff(world, character);

    expect(countCargo(east)).toBe(2);
    expect(readCargo(east)).toEqual(
        expect.arrayContaining([
            expect.objectContaining({ cargo: orangeJuice.name }),
            expect.objectContaining({
                cargo: limeJuice.name,
                data: { premium: true },
            }),
        ]),
    );
    expect(countCargo(west)).toBe(12);
    expect(readRecovery(world)).toEqual([{ cargo: limeJuice.name, count: 4 }]);
});

it("forgets where its bottles came from as the player's islander respawns, which empties its basket", async () => {
    const { world } = await openIsland(null, undefined, islanderGame);
    const { character } = join(world, { at: readSpoutStand(1) });
    await stepRendered(world);
    const authority = requireAuthority(world);
    const east = findPressPart(world, { part: "spout", press: 1 })!;
    addCargo(authority, east, [{ cargo: orangeJuice }]);
    moveCargo(authority, { from: east, to: character });
    expect(readTrait(character, CarriedSourcesTrait)?.sources).toEqual([
        expect.objectContaining({ cargo: orangeJuice.name, press: 1 }),
    ]);

    runStepForTest(world, (step) =>
        //  A world with no room decides outcomes, so its step is the
        //  authoritative one `respawnCharacter` takes.
        respawnCharacter(step as AuthoritativeStep, character, {
            evenIfNotDown: true,
        }),
    );
    step(world);

    expect(countCargo(character)).toBe(0);
    expect(character.has(CarriedSourcesTrait)).toBe(false);
});

it("notes where each good the player's islander takes came from, and forgets the one that left by its kind and data", async () => {
    const { world } = await openIsland(null, undefined, islanderGame);
    const { character } = join(world, { at: readSpoutStand(0) });
    await stepRendered(world);
    const authority = requireAuthority(world);
    const west = findPressPart(world, { part: "spout", press: 0 })!;
    const east = findPressPart(world, { part: "spout", press: 1 })!;
    addCargo(authority, east, [{ cargo: limeJuice }]);
    moveCargo(authority, { from: east, to: character });
    addCargo(authority, west, [{ cargo: limeJuice, data: { golden: true } }]);
    moveCargo(authority, { from: west, to: character });
    addCargo(authority, world, [{ cargo: orangeJuice }]);
    moveCargo(authority, { from: world, to: character });
    const presses = () =>
        readTrait(character, CarriedSourcesTrait)!.sources.map(
            ({ press }) => press,
        );
    expect(presses()).toEqual([1, 0, -1]);

    //  A station that passes the golden lime and takes the plain one under
    //  it, as the pavilion's stage does.
    const [plain] = readCargo(character);
    noteCarriedSources({
        world,
        from: character,
        to: null,
        carrier: character,
        station: null,
        items: [plain],
        writer: authority,
    });

    expect(presses()).toEqual([0, -1]);
});

it("keeps a golden bottle's own spout once the pavilion takes the plain one under it, and puts it back there", async () => {
    const { world } = await openIsland(null, 1_000_000, islanderGame);
    const authority = requireAuthority(world);
    //  The second boat has sailed, which opens the pavilion's first stage.
    setTrait(authority, findBoat(world)!, BoatTrait, {
        sailed: 2,
        arrivesAtSeconds: 2_000_000,
    });
    const { player, character } = join(world, { at: readSpoutStand(0) });
    await stepRendered(world);
    const west = findPressPart(world, { part: "spout", press: 0 })!;
    const east = findPressPart(world, { part: "spout", press: 1 })!;
    addCargo(authority, east, [{ cargo: limeJuice }]);
    moveCargo(authority, { from: east, to: character });
    addCargo(authority, west, [{ cargo: limeJuice, data: { golden: true } }]);
    moveCargo(authority, { from: west, to: character });
    //  The stage takes the plain lime and passes the golden one.
    standAt(character, pavilionCrateSpot);
    step(world, 120);
    expect(readCargo(character)).toEqual([
        { cargo: limeJuice.name, data: { golden: true } },
    ]);

    //  The east spout fills, the boat moors, and a Load sent from the west
    //  spout is called off there.
    addCargo(
        authority,
        east,
        Array.from({ length: 12 }, () => ({ cargo: limeJuice })),
    );
    moorBoat(world);
    standAt(character, readSpoutStand(0));
    step(world);
    expect(sendOrder(world, player, OrderKind.Load)).toEqual({
        accepted: true,
    });
    callOff(world, character);

    expect(readCargo(west)).toEqual([
        { cargo: limeJuice.name, data: { golden: true } },
    ]);
    expect(readRecovery(world)).toEqual([]);
});

it("forgets where its bottles came from as the player's connection drops, which returns its basket", async () => {
    const { world } = await openIsland(null, undefined, islanderGame);
    const { player, character } = join(world, { at: readSpoutStand(1) });
    await stepRendered(world);
    const authority = requireAuthority(world);
    const east = findPressPart(world, { part: "spout", press: 1 })!;
    addCargo(authority, east, [{ cargo: orangeJuice }]);
    moveCargo(authority, { from: east, to: character });
    expect(character.has(CarriedSourcesTrait)).toBe(true);

    dropPlayer(world, player);
    step(world);

    expect(countCargo(character)).toBe(0);
    expect(character.has(CarriedSourcesTrait)).toBe(false);
});
