// @vitest-environment node
import { expect, it } from "vitest";
import {
    readTrait,
    requireAuthority,
    type Entity,
} from "@spawnite/engine/core";
import {
    addCargo,
    CarrierTrait,
    countCargo,
    hasCargoRoom,
    readCargo,
    removeCargo,
    setCarryCapacity,
} from "@spawnite/engine/carrying";
import { OrderTrait } from "@spawnite/engine/orders";
import {
    findPressPart,
    findSocket,
    TreasuryTrait,
} from "../src/juice/stations";
import {
    basketCapacity,
    lime,
    limeJuice,
    playerBasketCapacity,
} from "../src/juice/cargo";
import { fallSeconds, fruits, socketReach } from "../src/juice/recipes";
import { findHopper } from "../src/juice/hoppers";
import { findTreasury } from "../src/juice/treasury";
import { HopperSide, OrderKind, OrderStage } from "../src/workers/helpers";
import {
    eastHopperSpot,
    fruitStandStand,
    plateau,
    PlotCrop,
    sockets,
    westHopperSpot,
} from "../src/land/layout";
import { isChoreDoneBy } from "../src/workers/helpers";
import { findTapOrder, TapKind } from "../src/controls/tap";
import { findGuideStep, GuideAction } from "../src/hud/OpeningGuide";
import { findChorePointer } from "../src/controls/tutorials";
import { OrderRefusal } from "../src/workers/workers";
import {
    readHomeSpot,
    readTreeStand,
    readSpoutStand,
} from "../src/workers/workplaces";
import { depositStandIndex } from "../src/workers/orderState";
import {
    islanderGame,
    join,
    openBareIslandAt,
    openingSockets,
    openIsland,
    play,
    sendOrder,
    spawnWorker,
    standAt,
    stepRendered,
    type World,
} from "./island";

//  The player's own islander fills its basket over several trees, up to
//  `playerBasketCapacity`, and the player drops it off by a tap on the
//  fruit stand or a press. A worker still walks each tree's fruit to a
//  hopper on its own.

/** A full harvest of limes on socket `socket`'s tree: three of two. */
function ripen(world: World, socket: number, count = 6) {
    addCargo(
        requireAuthority(world),
        findSocket(world, socket)!,
        Array.from({ length: count }, () => ({ cargo: lime })),
    );
}

const readOrder = (islander: Parameters<typeof readTrait>[0]) =>
    readTrait(islander, OrderTrait);

/** Puts `count` limes in `islander`'s basket, as picks would have,
 *  raising it to the basket's size the way a pick does. */
function fillBasket(world: World, islander: Entity, count: number) {
    const authority = requireAuthority(world);
    setCarryCapacity(authority, islander, playerBasketCapacity);
    addCargo(
        authority,
        islander,
        Array.from({ length: count }, () => ({ cargo: lime })),
    );
}

/** The player's islander picks `socket`'s tree, standing at it. */
function pick(
    world: World,
    { player, character }: ReturnType<typeof join>,
    socket: number,
) {
    const answer = sendOrder(world, player, OrderKind.Pick, socket);
    standAt(character, readTreeStand(socket));
    play(world, fallSeconds + 1);
    return answer;
}

async function openBasketIsland() {
    const { world } = await openIsland(null, undefined, islanderGame);
    const ada = join(world, { at: readTreeStand(openingSockets[0]) });
    await stepRendered(world);
    return { world, ada };
}

it("gives the player's islander a basket of a few trees' worth while it picks or holds fruit, a worker's crate of bottles otherwise, and a worker its own", async () => {
    const { world, ada } = await openBasketIsland();
    const worker = spawnWorker(world, 0, readHomeSpot(0));
    play(world, 0.1);
    const empty = readTrait(ada.character, CarrierTrait)?.capacity;
    ripen(world, openingSockets[0]);
    sendOrder(world, ada.player, OrderKind.Pick, openingSockets[0]);
    play(world, 0.1);
    const picking = readTrait(ada.character, CarrierTrait)?.capacity;

    expect(empty).toBe(basketCapacity);
    expect(picking).toBe(playerBasketCapacity);
    expect(readTrait(worker, CarrierTrait)?.capacity).toBe(basketCapacity);
});

it("picks three trees in a row into the player's basket, with no walk to drop it off, and refuses a fourth once full", async () => {
    const { world, ada } = await openBasketIsland();
    const [first, second, third, fourth] = openingSockets;
    for (const socket of [first, second, third, fourth]) ripen(world, socket);

    for (const [index, socket] of [first, second, third].entries()) {
        expect(pick(world, ada, socket)).toEqual({ accepted: true });
        //  The pick ends at the tree, the fruit kept.
        expect(readOrder(ada.character)).toBeUndefined();
        expect(countCargo(ada.character)).toBe(6 * (index + 1));
    }
    expect(countCargo(ada.character)).toBe(playerBasketCapacity);

    expect(sendOrder(world, ada.player, OrderKind.Pick, fourth)).toEqual({
        accepted: false,
        reason: OrderRefusal.BasketFull,
    });
    expect(countCargo(findSocket(world, fourth)!)).toBe(6);
});

it("picks what fits of a tree too big for the room left, and leaves the rest on it", async () => {
    const { world, ada } = await openBasketIsland();
    const [first] = openingSockets;
    fillBasket(world, ada.character, playerBasketCapacity - 2);
    ripen(world, first);

    expect(pick(world, ada, first)).toEqual({ accepted: true });

    expect(countCargo(ada.character)).toBe(playerBasketCapacity);
    expect(countCargo(findSocket(world, first)!)).toBe(4);
    expect(readOrder(ada.character)).toBeUndefined();
});

it("sends a worker for a pick while the player's basket is full, which walks the fruit to a hopper itself", async () => {
    const { world, ada } = await openBasketIsland();
    const [first] = openingSockets;
    const worker = spawnWorker(world, 0, readHomeSpot(0));
    fillBasket(world, ada.character, playerBasketCapacity);
    ripen(world, first, 4);
    play(world, 0.1);

    expect(sendOrder(world, ada.player, OrderKind.Pick, first)).toEqual({
        accepted: true,
    });
    expect(readOrder(ada.character)).toBeUndefined();
    expect(readOrder(worker)).toMatchObject({ kind: OrderKind.Pick });
    standAt(worker, readTreeStand(first));
    play(world, fallSeconds + 1);
    expect(readOrder(worker)?.stage).toBe(OrderStage.Deliver);
});

it("refuses a carry while the player's islander holds fruit and no worker could go", async () => {
    const { world, ada } = await openBasketIsland();
    addCargo(requireAuthority(world), ada.character, [{ cargo: lime }]);
    play(world, 0.1);

    expect(sendOrder(world, ada.player, OrderKind.Crate)).toEqual({
        accepted: false,
        reason: OrderRefusal.HandsFull,
    });
});

it("drops the basket into a press's two hoppers on a tap there, and leaves what neither takes in the island crate", async () => {
    const { world, ada } = await openBasketIsland();
    const authority = requireAuthority(world);
    const west = findHopper(world, { press: 0, side: HopperSide.West })!;
    const east = findHopper(world, { press: 0, side: HopperSide.East })!;
    //  Room for 4 in the west hopper and 4 in the east.
    const room = 4;
    const limes = (count: number) =>
        Array.from({ length: count }, () => ({ cargo: lime }));
    addCargo(authority, west, limes(basketCapacity - room));
    addCargo(authority, east, limes(basketCapacity - room));
    fillBasket(world, ada.character, playerBasketCapacity);
    play(world, 0.1);
    expect(
        findTapOrder(world, { kind: TapKind.Press, index: 0 }, ada.character),
    ).toEqual({ kind: OrderKind.Deposit, index: 0 });

    expect(sendOrder(world, ada.player, OrderKind.Deposit, 0)).toEqual({
        accepted: true,
    });
    expect(readOrder(ada.character)?.stage).toBe(OrderStage.Deliver);
    standAt(ada.character, westHopperSpot(0));
    play(world, 2);
    expect(countCargo(west)).toBe(basketCapacity);
    standAt(ada.character, eastHopperSpot(0));
    play(world, 2);

    expect(countCargo(east)).toBe(basketCapacity);
    expect(countCargo(ada.character)).toBe(0);
    expect(countCargo(world)).toBe(playerBasketCapacity - 2 * room);
    expect(readOrder(ada.character)).toBeUndefined();
    expect(isChoreDoneBy(ada.player, OrderKind.Pick)).toBe(true);
});

it("sells the basket at the fruit stand on a tap there, on a level 1 island", async () => {
    const { world } = await openBareIslandAt(1, null, undefined, islanderGame);
    const ada = join(world, { at: [0, plateau, 30] });
    await stepRendered(world);
    const treasury = findTreasury(world)!;
    const before = readTrait(treasury, TreasuryTrait)!.coins;
    addCargo(
        requireAuthority(world),
        ada.character,
        Array.from({ length: 6 }, () => ({ cargo: lime })),
    );
    play(world, 0.1);
    expect(
        findTapOrder(
            world,
            { kind: TapKind.FruitStand, index: 0 },
            ada.character,
        ),
    ).toEqual({ kind: OrderKind.Deposit, index: depositStandIndex });
    expect(findTapOrder(world, { kind: TapKind.FruitStand, index: 0 })).toBe(
        null,
    );

    expect(
        sendOrder(world, ada.player, OrderKind.Deposit, depositStandIndex),
    ).toEqual({ accepted: true });
    standAt(ada.character, fruitStandStand);
    play(world, 3);

    expect(readCargo(ada.character)).toEqual([]);
    expect(readTrait(treasury, TreasuryTrait)!.coins).toBe(
        before + 6 * fruits[PlotCrop.Lime].standPrice,
    );
    expect(readOrder(ada.character)).toBeUndefined();
});

it("refuses a drop-off with no fruit in the basket", async () => {
    const { world, ada } = await openBasketIsland();

    expect(sendOrder(world, ada.player, OrderKind.Deposit, 0)).toEqual({
        accepted: false,
        reason: OrderRefusal.NothingToDo,
    });
});

it("counts a picker at a tree only where it can shake the trunk, as across a path from the tree it just picked", async () => {
    const { world, ada } = await openBasketIsland();
    ripen(world, openingSockets[0]);
    sendOrder(world, ada.player, OrderKind.Pick, openingSockets[0]);
    const reach = readOrder(ada.character)?.reach ?? Infinity;

    for (const [socket, { spot }] of sockets.entries()) {
        const [x, , z] = readTreeStand(socket);
        const trunk = Math.hypot(x - spot[0], z - spot[1]);
        expect(trunk + reach).toBeLessThanOrEqual(socketReach);
    }
});

it("leaves the basket's fruit in the island crate at a press whose hoppers and spout are full, so the bottles can go, and keeps a bottle in hand", async () => {
    const { world, ada } = await openBasketIsland();
    const authority = requireAuthority(world);
    const limes = (count: number) =>
        Array.from({ length: count }, () => ({ cargo: lime }));
    for (const side of [HopperSide.West, HopperSide.East]) {
        const hopper = findHopper(world, { press: 0, side })!;
        addCargo(authority, hopper, limes(basketCapacity));
    }
    const spout = findPressPart(world, { part: "spout", press: 0 })!;
    while (hasCargoRoom(spout, 1))
        addCargo(authority, spout, [{ cargo: limeJuice }]);
    addCargo(authority, ada.character, [...limes(6), { cargo: limeJuice }]);
    play(world, 0.1);

    expect(sendOrder(world, ada.player, OrderKind.Deposit, 0)).toEqual({
        accepted: true,
    });
    standAt(ada.character, westHopperSpot(0));
    play(world, 2);

    expect(countCargo(ada.character)).toBe(1);
    expect(countCargo(world)).toBe(6);
    expect(sendOrder(world, ada.player, OrderKind.Carry, 0)).toEqual({
        accepted: true,
    });
});

it("drops a queued pick the full basket cannot take, so the drop-off queued behind it runs", async () => {
    const { world, ada } = await openBasketIsland();
    const [first, second, third, fourth] = openingSockets;
    for (const socket of [first, second, third, fourth]) ripen(world, socket);
    pick(world, ada, first);
    pick(world, ada, second);
    expect(sendOrder(world, ada.player, OrderKind.Pick, third)).toEqual({
        accepted: true,
    });
    expect(sendOrder(world, ada.player, OrderKind.Pick, fourth)).toEqual({
        accepted: true,
    });
    expect(sendOrder(world, ada.player, OrderKind.Deposit, 0)).toEqual({
        accepted: true,
    });
    standAt(ada.character, readTreeStand(third));
    play(world, fallSeconds + 1);

    expect(countCargo(ada.character)).toBe(playerBasketCapacity);
    expect(readOrder(ada.character)?.kind).toBe(OrderKind.Deposit);
});

it("keeps a player's drop-off guide while a crewmate drops off at the same press, and hides it while the player's own runs", async () => {
    const { world, ada } = await openBasketIsland();
    const bo = join(world, { at: [0, plateau, 30], name: "Bo" });
    const limes = Array.from({ length: 2 }, () => ({ cargo: lime }));
    addCargo(requireAuthority(world), bo.character, limes);
    fillBasket(world, ada.character, playerBasketCapacity);
    play(world, 0.1);
    expect(sendOrder(world, bo.player, OrderKind.Deposit, 0)).toEqual({
        accepted: true,
    });
    const beside = findGuideStep(world, ada.player);
    expect(sendOrder(world, ada.player, OrderKind.Deposit, 0)).toEqual({
        accepted: true,
    });

    expect(beside?.action).toBe(GuideAction.Deposit);
    expect(findGuideStep(world, ada.player)?.action).not.toBe(
        GuideAction.Deposit,
    );
});

it("takes no bottles from a spout it walks into while it holds fruit, and takes them with empty hands", async () => {
    const { world, ada } = await openBasketIsland();
    const authority = requireAuthority(world);
    const spout = findPressPart(world, { part: "spout", press: 0 })!;
    addCargo(authority, spout, [{ cargo: limeJuice }, { cargo: limeJuice }]);
    addCargo(authority, ada.character, [{ cargo: lime }, { cargo: lime }]);
    standAt(ada.character, readSpoutStand(0));
    play(world, 2);
    const withFruit = countCargo(ada.character);
    removeCargo(authority, ada.character, { count: 2 });
    play(world, 2);

    expect(withFruit).toBe(2);
    expect(countCargo(ada.character)).toBe(2);
    expect(countCargo(spout)).toBe(0);
});

it("points the drop-off guide only at a press whose hoppers take the fruit", async () => {
    const { world, ada } = await openBasketIsland();
    const authority = requireAuthority(world);
    const limes = (count: number) =>
        Array.from({ length: count }, () => ({ cargo: lime }));
    const readGuidePress = () => {
        const step = findGuideStep(world, ada.player);
        return step && "marker" in step ? step.marker.target : null;
    };
    fillBasket(world, ada.character, playerBasketCapacity);
    play(world, 0.1);
    const open = readGuidePress();
    for (const side of [HopperSide.West, HopperSide.East]) {
        const hopper = findHopper(world, { press: 0, side })!;
        addCargo(authority, hopper, limes(basketCapacity));
    }
    play(world, 0.1);

    expect(open).toEqual({ kind: TapKind.Press, index: 0 });
    expect(readGuidePress()).toEqual({ kind: TapKind.Press, index: 1 });
});

it("waits with the handle lesson while the player's islander holds fruit, which a tap on the press drops off", async () => {
    const { world, ada } = await openBasketIsland();
    const hopper = findHopper(world, { press: 0, side: HopperSide.West })!;
    addCargo(requireAuthority(world), hopper, [
        { cargo: lime },
        { cargo: lime },
    ]);
    play(world, 0.1);
    const empty = findChorePointer(world, ada.player, OrderKind.Hold);
    addCargo(requireAuthority(world), ada.character, [{ cargo: lime }]);
    play(world, 0.1);

    expect(empty).toBe(0);
    expect(
        findTapOrder(world, { kind: TapKind.Press, index: 0 }, ada.character)
            ?.kind,
    ).toBe(OrderKind.Deposit);
    expect(findChorePointer(world, ada.player, OrderKind.Hold)).toBe(-1);
});

it("points a full basket at the first press, whose tap stores it in the island crate, when no press's hoppers take the fruit", async () => {
    const { world, ada } = await openBasketIsland();
    const authority = requireAuthority(world);
    const limes = (count: number) =>
        Array.from({ length: count }, () => ({ cargo: lime }));
    for (const press of [0, 1])
        for (const side of [HopperSide.West, HopperSide.East]) {
            const hopper = findHopper(world, { press, side })!;
            addCargo(authority, hopper, limes(basketCapacity));
        }
    fillBasket(world, ada.character, playerBasketCapacity);
    play(world, 0.1);
    const step = findGuideStep(world, ada.player);

    expect(step?.action).toBe(GuideAction.Deposit);
    expect(step && "marker" in step ? step.marker.target : null).toEqual({
        kind: TapKind.Press,
        index: 0,
    });
    expect(step?.line).toBe(
        `Full: tap the press to store ${playerBasketCapacity}`,
    );
});
