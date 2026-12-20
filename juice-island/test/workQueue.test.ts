// @vitest-environment node
import { expect, it } from "vitest";
import { addPlayer, runStepForTest } from "@spawnite/engine/testing";
import {
    readTrait,
    requireAuthority,
    setTrait,
    writeCommand,
    findCommandResult,
    CommandStatus,
    type AuthoritativeStep,
    type Entity,
    type PlayerEntity,
} from "@spawnite/engine/core";
import { addCargo, countCargo, removeCargo } from "@spawnite/engine/carrying";
import { endOrder, OrderTrait } from "@spawnite/engine/orders";
import { findPressPart, findSocket } from "../src/juice/stations";
import { lime, limeJuice } from "../src/juice/cargo";
import { findHopper } from "../src/juice/hoppers";
import { HopperSide, OrderKind } from "../src/workers/helpers";
import { BoatState, BoatTrait, castOff, findBoat } from "../src/dock/boat";
import { plateau } from "../src/land/layout";
import {
    OrderRefusal,
    readQueuedOrders,
    workers,
} from "../src/workers/workers";
import {
    readHomeSpot,
    readSpoutStand,
    readTreeStand,
} from "../src/workers/workplaces";
import {
    calmGame,
    islanderGame,
    join,
    liveGame,
    openingSockets,
    openIsland,
    play,
    sendOrder,
    step,
    spawnWorker,
    standAt,
    stepRendered,
    teachChores,
    type World,
} from "./island";

//  The player's queue of taps on Juice Island: a tap while every islander
//  is at work waits, and the queued taps are worked in the order tapped,
//  each by the player's own islander or the first worker free. A queued
//  tree another player picked bare drops, and so does a queued carry
//  from a press another islander holds by its turn, the queue holds five,
//  a press on a queued mark takes it back, and each player's queue is the
//  player's own.

const readOrder = (islander: Entity) => readTrait(islander, OrderTrait);

/** Grows socket `socket` a full harvest, ripe on its tree. */
function ripen(world: World, socket: number) {
    addCargo(requireAuthority(world), findSocket(world, socket)!, [
        { cargo: lime },
        { cargo: lime },
    ]);
}

/** Ends `islander`'s order, as once its fruit is in a hopper. */
function finish(world: World, islander: Entity) {
    runStepForTest(world, (step) =>
        //  A world with no room decides outcomes, so its step is the
        //  authoritative one `endOrder` takes.
        endOrder(step as AuthoritativeStep, islander),
    );
}

function readQueuedSockets(player: PlayerEntity) {
    return readQueuedOrders(player).map((order) => order.index);
}

/** An island with Ada's own islander at its first tree and every opening
 *  tree ripe; `version` the live game for one whose workers take chores. */
async function openQueueIsland(version = islanderGame) {
    const { world } = await openIsland(null, undefined, version);
    const ada = join(world, { at: readTreeStand(openingSockets[0]) });
    await stepRendered(world);
    for (const socket of openingSockets) ripen(world, socket);
    return { world, ada };
}

it("queues taps while the player's islander is at work, and picks each tree in the order tapped", async () => {
    const { world, ada } = await openQueueIsland();
    const [first, second, third] = openingSockets;

    for (const socket of [first, second, third])
        expect(sendOrder(world, ada.player, OrderKind.Pick, socket)).toEqual({
            accepted: true,
        });
    expect(readOrder(ada.character)?.station).toBe(findSocket(world, first));
    expect(readQueuedSockets(ada.player)).toEqual([second, third]);

    finish(world, ada.character);
    step(world);
    expect(readOrder(ada.character)?.station).toBe(findSocket(world, second));
    expect(readQueuedSockets(ada.player)).toEqual([third]);

    finish(world, ada.character);
    step(world);
    expect(readOrder(ada.character)?.station).toBe(findSocket(world, third));
    expect(readQueuedSockets(ada.player)).toEqual([]);
});

it("drops a queued tree another player picked bare, and goes on to the next", async () => {
    const { world, ada } = await openQueueIsland();
    const [first, picked, next] = openingSockets;
    sendOrder(world, ada.player, OrderKind.Pick, first);
    sendOrder(world, ada.player, OrderKind.Pick, picked);
    sendOrder(world, ada.player, OrderKind.Pick, next);

    //  Bo's tap sends Bo's own islander to the tree Ada queued.
    const bo = join(world, { at: readTreeStand(picked), name: "Bo" });
    step(world);
    expect(sendOrder(world, bo.player, OrderKind.Pick, picked)).toEqual({
        accepted: true,
    });
    expect(readOrder(bo.character)).toMatchObject({ player: bo.player });
    const tree = findSocket(world, picked)!;
    removeCargo(requireAuthority(world), tree, { count: 2 });

    finish(world, ada.character);
    step(world);

    expect(readOrder(ada.character)?.station).toBe(findSocket(world, next));
    expect(readQueuedSockets(ada.player)).toEqual([]);
});

it("drops a queued carry from a press whose handle another player's islander took, since a press takes one islander", async () => {
    const { world, ada } = await openQueueIsland();
    const authority = requireAuthority(world);
    addCargo(
        authority,
        findHopper(world, { press: 0, side: HopperSide.West })!,
        Array(4).fill({ cargo: lime }),
    );
    addCargo(authority, findPressPart(world, { part: "spout", press: 0 })!, [
        { cargo: limeJuice },
    ]);
    const bo = join(world, {
        at: readTreeStand(openingSockets[1]),
        name: "Bo",
    });
    await stepRendered(world);
    sendOrder(world, ada.player, OrderKind.Pick, openingSockets[0]);
    expect(sendOrder(world, ada.player, OrderKind.Carry, 0)).toEqual({
        accepted: true,
    });
    expect(readQueuedOrders(ada.player)).toMatchObject([
        { kind: OrderKind.Carry, index: 0 },
    ]);

    //  Bo's tap waits behind Ada's carry, then takes Bo's own islander on
    //  the same step, as Ada's islander is still at work.
    expect(sendOrder(world, bo.player, OrderKind.Hold, 0)).toEqual({
        accepted: true,
    });
    expect(readOrder(bo.character)?.kind).toBe(OrderKind.Hold);

    finish(world, ada.character);
    step(world);
    expect(readOrder(ada.character)).toBeUndefined();
    expect(readQueuedOrders(ada.player)).toEqual([]);
});

it("sends a queued load to the spout that holds the bottles by its turn, and drops it once none does", async () => {
    const { world, ada } = await openQueueIsland();
    const authority = requireAuthority(world);
    setTrait(authority, findBoat(world)!, BoatTrait, {
        state: BoatState.Moored,
        sailed: 2,
        arrivesAtSeconds: 1,
        waitLeftSeconds: 300,
        asks: [3, 0, 0, 0],
        loaded: [0, 0, 0, 0],
    });
    const [west, east] = [0, 1].map((press) =>
        findPressPart(world, { part: "spout", press })!,
    );
    addCargo(authority, west, [{ cargo: limeJuice }]);
    await stepRendered(world);
    const queueLoad = (socket: number) => {
        sendOrder(world, ada.player, OrderKind.Pick, socket);
        expect(sendOrder(world, ada.player, OrderKind.Load)).toEqual({
            accepted: true,
        });
    };
    queueLoad(openingSockets[0]);

    //  Bo's islander took the west spout's bottle while Ada's load waited.
    removeCargo(authority, west, { count: 1 });
    addCargo(authority, east, [{ cargo: limeJuice }]);
    finish(world, ada.character);
    step(world);
    expect(readOrder(ada.character)).toMatchObject({
        kind: OrderKind.Load,
        stageStation: east,
    });

    //  A second load waits, and every bottle goes before its turn.
    finish(world, ada.character);
    step(world);
    queueLoad(openingSockets[1]);
    removeCargo(authority, east, { count: 1 });
    finish(world, ada.character);
    step(world);
    expect(readOrder(ada.character)).toBeUndefined();
    expect(readQueuedOrders(ada.player)).toEqual([]);
});

it("gives a visitor's queued load to the worker nearest the spout that holds the bottles by its turn", async () => {
    const { world } = await openIsland(null, undefined, islanderGame);
    const authority = requireAuthority(world);
    const visitor = addPlayer(world, { name: "Vi" });
    const [west, east] = [0, 1].map((press) =>
        findPressPart(world, { part: "spout", press })!,
    );
    const atWest = spawnWorker(world, 0, readSpoutStand(0));
    const atEast = spawnWorker(world, 1, readSpoutStand(1));
    setTrait(authority, findBoat(world)!, BoatTrait, {
        state: BoatState.Moored,
        sailed: 2,
        arrivesAtSeconds: 1,
        waitLeftSeconds: 300,
        asks: [3, 0, 0, 0],
        loaded: [0, 0, 0, 0],
    });
    for (const socket of openingSockets.slice(0, 2)) ripen(world, socket);
    addCargo(authority, west, [{ cargo: limeJuice }]);
    await stepRendered(world);
    for (const socket of openingSockets.slice(0, 2))
        sendOrder(world, visitor, OrderKind.Pick, socket);
    expect(sendOrder(world, visitor, OrderKind.Load)).toEqual({
        accepted: true,
    });
    expect(readQueuedOrders(visitor)).toHaveLength(1);

    removeCargo(authority, west, { count: 1 });
    addCargo(authority, east, [{ cargo: limeJuice }]);
    standAt(atWest, readSpoutStand(0));
    standAt(atEast, readSpoutStand(1));
    finish(world, atWest);
    finish(world, atEast);
    step(world);

    expect(readOrder(atEast)).toMatchObject({
        kind: OrderKind.Load,
        stageStation: east,
    });
    expect(readOrder(atWest)).toBeUndefined();
});

it("takes back a queued load once the boat it was tapped for sails, so it never loads the next", async () => {
    const { world, ada } = await openQueueIsland();
    const authority = requireAuthority(world);
    const boat = findBoat(world)!;
    const moor = (sailed: number) =>
        setTrait(authority, boat, BoatTrait, {
            state: BoatState.Moored,
            sailed,
            arrivesAtSeconds: 1,
            waitLeftSeconds: 300,
            asks: [3, 0, 0, 0],
            loaded: [0, 0, 0, 0],
        });
    moor(2);
    addCargo(authority, findPressPart(world, { part: "spout", press: 0 })!, [
        { cargo: limeJuice },
    ]);
    await stepRendered(world);
    sendOrder(world, ada.player, OrderKind.Pick, openingSockets[0]);
    sendOrder(world, ada.player, OrderKind.Pick, openingSockets[1]);
    expect(sendOrder(world, ada.player, OrderKind.Load)).toEqual({
        accepted: true,
    });

    runStepForTest(world, (step) =>
        castOff(step as AuthoritativeStep, boat, readTrait(boat, BoatTrait)!),
    );
    step(world);
    moor(3);
    expect(readQueuedOrders(ada.player).map((order) => order.kind)).toEqual([
        OrderKind.Pick,
    ]);
});

it("refuses a tap past five queued, and takes one back by its id alone", async () => {
    const { world, ada } = await openQueueIsland();
    const [working, ...queued] = openingSockets;
    expect(queued.length).toBeGreaterThan(5);
    sendOrder(world, ada.player, OrderKind.Pick, working);
    for (const socket of queued.slice(0, 5))
        sendOrder(world, ada.player, OrderKind.Pick, socket);

    expect(sendOrder(world, ada.player, OrderKind.Pick, queued[5])).toEqual({
        accepted: false,
        reason: OrderRefusal.QueueFull,
    });
    expect(sendOrder(world, ada.player, OrderKind.Pick, queued[0])).toEqual({
        accepted: false,
        reason: OrderRefusal.OnTheWay,
    });

    const [first] = readQueuedOrders(ada.player);
    expect(cancelOrder(world, ada.player, first.id)).toBe(
        CommandStatus.Accepted,
    );
    expect(readQueuedSockets(ada.player)).toEqual(queued.slice(1, 5));

    //  A late press on the old mark leaves the tree's new order queued.
    sendOrder(world, ada.player, OrderKind.Pick, queued[0]);
    expect(cancelOrder(world, ada.player, first.id)).toBe(
        CommandStatus.Refused,
    );
    expect(readQueuedSockets(ada.player)).toEqual([
        ...queued.slice(1, 5),
        queued[0],
    ]);
});

/** Sends `player`'s press on a queued mark, and the room's answer. */
function cancelOrder(world: World, player: PlayerEntity, id: number) {
    const sent = writeCommand(requireAuthority(world), player, {
        command: workers.commands.cancelOrder,
        payload: { id },
    });
    step(world);
    return findCommandResult(world, player, sent)?.status;
}

it("keeps each player's queue the player's own, worked by the player's own islander", async () => {
    const { world, ada } = await openQueueIsland();
    const bo = join(world, {
        at: readTreeStand(openingSockets[1]),
        name: "Bo",
    });
    step(world);
    const [adaFirst, boFirst, adaNext, boNext] = openingSockets;
    sendOrder(world, ada.player, OrderKind.Pick, adaFirst);
    sendOrder(world, bo.player, OrderKind.Pick, boFirst);
    sendOrder(world, ada.player, OrderKind.Pick, adaNext);
    sendOrder(world, bo.player, OrderKind.Pick, boNext);
    expect(readQueuedSockets(ada.player)).toEqual([adaNext]);
    expect(readQueuedSockets(bo.player)).toEqual([boNext]);

    //  Bo's islander comes free first, and takes Bo's tree, not Ada's,
    //  though Ada queued hers first.
    finish(world, bo.character);
    step(world);
    expect(readOrder(bo.character)).toMatchObject({
        station: findSocket(world, boNext),
        player: bo.player,
    });
    expect(readQueuedSockets(ada.player)).toEqual([adaNext]);
});

it("gives a worker that comes free the player's queued tap before any chore", async () => {
    const { world, ada } = await openQueueIsland(liveGame);
    teachChores(world, [OrderKind.Pick]);
    const worker = spawnWorker(world, 0, readHomeSpot(0));
    step(world);
    //  The worker took a pick of its own, so every islander is at work.
    const chore = readOrder(worker)?.station;
    expect(chore).toBeTruthy();
    const [own, first, second] = openingSockets.filter(
        (socket) => findSocket(world, socket) !== chore,
    );
    sendOrder(world, ada.player, OrderKind.Pick, own);
    sendOrder(world, ada.player, OrderKind.Pick, first);
    sendOrder(world, ada.player, OrderKind.Pick, second);
    expect(readQueuedSockets(ada.player)).toEqual([first, second]);
    //  Ada's own pick ends at its tree, so she stands far off, still on
    //  her way there while the worker comes free.
    standAt(ada.character, [0, plateau, 30]);

    //  The chore's tree goes bare under the worker, so its pick ends in
    //  the orders' own step, where the next chore would follow at once.
    const choreSocket = openingSockets.find(
        (socket) => findSocket(world, socket) === chore,
    )!;
    standAt(worker, readTreeStand(choreSocket));
    play(world, 2);
    for (const holder of [chore!, worker]) {
        const count = countCargo(holder);
        if (count > 0) removeCargo(requireAuthority(world), holder, { count });
    }
    step(world, 2);

    expect(readOrder(worker)).toMatchObject({
        station: findSocket(world, first),
        player: ada.player,
    });
});

it("refuses a tap with nobody to send, rather than queueing it for a worker the island has not hired", async () => {
    const { world } = await openIsland(null, undefined, calmGame);
    const visitor = join(world, { name: "Bo" });
    await stepRendered(world);
    ripen(world, openingSockets[0]);

    expect(
        sendOrder(world, visitor.player, OrderKind.Pick, openingSockets[0]),
    ).toEqual({ accepted: false, reason: OrderRefusal.NoFreeWorker });
    expect(readQueuedOrders(visitor.player)).toEqual([]);
});
