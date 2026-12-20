// @vitest-environment node
import { expect } from "vitest";
import {
    requireAuthority,
    stepSeconds,
    writeCommand,
} from "@spawnite/engine/core";
import { countItem } from "@spawnite/engine/inventory";
import { readHeldEvents } from "@spawnite/engine/testing";
import {
    RequestFilledEvent,
    requestBoards,
} from "../../src/kits/diorama-village";
import { FarmItem, itemPrices } from "../../src/farm/items";
import { FarmMap, isMapOpen } from "../../src/farm/maps";
import {
    canPinRequest,
    farmRequests,
    isHarbourRequest,
    RequestGiver,
    requestSlots,
} from "../../src/farm/requests";
import type { SavedMapLand } from "../../src/farm/save";
import { bakery, mill, villageBakery } from "../../src/farm/workshops";
import { Village } from "../../src/scenes/Village";
import { boardSidePosition, millSidePosition } from "../../src/scenes/Farm";
import {
    expectWaitBegun,
    findBoard,
    give,
    it,
    openFarm,
    openRoad,
    passFirstSale,
    openSavedFarm,
    passBoardWait,
    press,
    readBoard,
    readCoins,
    readRecord,
    readRequest,
    standAt,
    standWorkshopBuilt,
    travel,
    villageRoadPosition,
    type Farmyard,
} from "./farmyard";

/** Sends the player's fill or take-down of `slot`, as the board's panel
 *  does. */
function send(
    yard: Farmyard,
    command: "fillRequest" | "discardRequest",
    slot: number,
) {
    writeCommand(requireAuthority(yard.farm.world), yard.player, {
        command: requestBoards.commands[command],
        payload: { board: findBoard(yard), slot },
    });
    stepSeconds(yard.farm, 0.05);
}

it("pins three requests the farm can fill now", async ({ scene }) => {
    const yard = await openFarm(scene);

    const { slots, reputation } = readBoard(yard);

    expect(slots).toHaveLength(3);
    expect(new Set(slots.map(({ request }) => request)).size).toBe(3);
    expect(reputation).toBe(0);
    //  No mill and no bakery stand yet, so only the stall's keeper asks.
    for (const slot of [0, 1, 2])
        expect(readRequest(yard, slot).giver).toBe(RequestGiver.Marigold);
});

it("pays every request more than the stall pays for its items", () => {
    //  Flour sells nowhere: a sack is the two sheaves the mill took.
    const price = (item: string): number =>
        item === FarmItem.Flour
            ? (mill.input.count / mill.output.count) *
              (itemPrices[FarmItem.Wheat] ?? 0)
            : (itemPrices[item as FarmItem] ?? 0);
    for (const { name, items, coins } of farmRequests) {
        const worth = Object.entries(items).reduce(
            (sum, [item, count]) => sum + count * price(item),
            0,
        );
        expect(coins, name).toBeGreaterThan(worth);
    }
});

it("refuses a fill the bag cannot cover, and takes nothing", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    const request = readRequest(yard, 0);
    const [[item, count] = []] = Object.entries(request.items);
    if (!item || !count) throw new Error("the request asks for nothing");
    give(yard, { [item]: count - 1 });
    await standAt(yard, boardSidePosition);

    send(yard, "fillRequest", 0);
    press(yard, findBoard(yard));

    expect(countItem(yard.character, item)).toBe(count - 1);
    expect(readCoins(yard)).toBe(0);
    expect(readBoard(yard).reputation).toBe(0);
    expect(readBoard(yard).slots[0]?.request).toBe(request.name);
});

it("refuses a fill from out of the board's reach", async ({ scene }) => {
    const yard = await openFarm(scene);
    const request = readRequest(yard, 0);
    give(yard, request.items);
    await standAt(yard, millSidePosition);

    send(yard, "fillRequest", 0);

    expect(readCoins(yard)).toBe(0);
    expect(readBoard(yard).slots[0]?.request).toBe(request.name);
});

it("fills a covered request for its coins and reputation", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    const request = readRequest(yard, 1);
    give(yard, request.items);
    await standAt(yard, boardSidePosition);

    send(yard, "fillRequest", 1);

    for (const item of Object.keys(request.items))
        expect(countItem(yard.character, item), item).toBe(0);
    expect(readCoins(yard)).toBe(request.coins);
    expect(readBoard(yard).reputation).toBe(request.reputation);
    expect(readBoard(yard).slots[1]).toMatchObject({ request: null });
    expect(readHeldEvents(yard.farm.world, RequestFilledEvent)).toContainEqual(
        expect.objectContaining({
            by: yard.character,
            slot: 1,
            request: request.name,
        }),
    );
});

it("fills the first covered request on a press", async ({ scene }) => {
    const yard = await openFarm(scene);
    await passFirstSale(yard);
    const request = readRequest(yard, 2);
    give(yard, request.items);
    await standAt(yard, boardSidePosition);

    press(yard, findBoard(yard));

    expect(readCoins(yard)).toBe(request.coins);
    expect(readBoard(yard).slots[2]).toMatchObject({ request: null });
});

it("pins a new request once an emptied slot has waited", async ({ scene }) => {
    const yard = await openFarm(scene);
    const request = readRequest(yard, 0);
    give(yard, request.items);
    await standAt(yard, boardSidePosition);
    send(yard, "fillRequest", 0);

    //  The wait starts at the fill, then runs on to a fifth of a second
    //  short of its end, and the steps cross it.
    expectWaitBegun(yard, readBoard(yard).slots[0]?.waitStartAtSeconds ?? null);
    passBoardWait(yard, 0.2);
    stepSeconds(yard.farm, 0.05);
    expect(readBoard(yard).slots[0]?.request).toBeNull();
    stepSeconds(yard.farm, 0.1);

    const pinned = readBoard(yard).slots.map(({ request }) => request);
    expect(pinned[0]).not.toBeNull();
    expect(new Set(pinned).size).toBe(3);
});

it("takes a request down for a new one after the same wait", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    await standAt(yard, boardSidePosition);

    send(yard, "discardRequest", 2);

    expect(readBoard(yard).slots[2]?.request).toBeNull();
    expect(readCoins(yard)).toBe(0);
    expectWaitBegun(yard, readBoard(yard).slots[2]?.waitStartAtSeconds ?? null);
    passBoardWait(yard, 0.2);
    stepSeconds(yard.farm, 0.05);
    expect(readBoard(yard).slots[2]?.request).toBeNull();
    stepSeconds(yard.farm, 0.1);
    expect(readBoard(yard).slots[2]?.request).not.toBeNull();
});

it("asks for flour and bread once the mill and the bakery stand", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    for (const recipe of [mill, bakery]) standWorkshopBuilt(yard, recipe.name);
    await standAt(yard, boardSidePosition);
    const givers = new Set<string>();
    const items = new Set<string>();
    const isDone = () =>
        givers.size === 3 &&
        items.has(FarmItem.Flour) &&
        items.has(FarmItem.Bread);
    //  Take each request down and let a new one pin, until the miller and
    //  the baker have each asked, and for flour and for bread.
    for (let round = 0; round < 40 && !isDone(); round += 1) {
        send(yard, "discardRequest", round % 3);
        passBoardWait(yard);
        for (const slot of [0, 1, 2]) {
            const request = readRequest(yard, slot);
            givers.add(request.giver);
            for (const item of Object.keys(request.items)) items.add(item);
        }
    }

    expect(givers).toEqual(new Set(Object.values(RequestGiver)));
    expect([...items]).toEqual(
        expect.arrayContaining([FarmItem.Flour, FarmItem.Bread]),
    );
}, 20_000);

it("asks on the farm for wheat, flour and bread alone, the village open and its bakery built", async ({
    scene,
}) => {
    const village = await openSavedFarm(scene, null, Village);
    openRoad(village);
    standWorkshopBuilt(village, villageBakery.name);
    const yard = await travel(scene, village, villageRoadPosition);
    expect(isMapOpen(yard.farm.world, FarmMap.Village)).toBe(true);
    for (const recipe of [mill, bakery]) standWorkshopBuilt(yard, recipe.name);

    //  Every request of the farm's can pin now, and the harbour's cannot.
    const pinnable = farmRequests.filter((request) =>
        canPinRequest(yard.farm.world, request),
    );
    expect(pinnable).toEqual(
        farmRequests.filter((request) => !isHarbourRequest(request)),
    );
    expect(
        new Set(pinnable.flatMap(({ items }) => Object.keys(items))),
    ).toEqual(new Set([FarmItem.Wheat, FarmItem.Flour, FarmItem.Bread]));
    //  Each good in several sizes, so the three slots seldom repeat.
    for (const item of [FarmItem.Wheat, FarmItem.Flour, FarmItem.Bread])
        expect(
            new Set(pinnable.map(({ items }) => items[item] ?? 0)).size - 1,
            item,
        ).toBeGreaterThanOrEqual(requestSlots);
}, 60_000);

it("takes the requests an older save pinned for fruit, crops and pastries off the farm's board, and keeps what the bag holds", async ({
    scene,
}) => {
    const first = await openSavedFarm(scene, null);
    openRoad(first);
    const held = {
        [FarmItem.Apple]: 5,
        [FarmItem.Pear]: 2,
        [FarmItem.ApplePie]: 3,
    };
    give(first, held);
    stepSeconds(first.farm, 0.1);
    const record = readRecord(first.session);
    const [board] = findSavedBoards(record);
    if (!board) throw new Error("the record keeps no board");
    const kept = board.slots[2]?.request;
    board.slots[0] = pinned("pies");
    board.slots[1] = pinned("carrot-cakes");

    const next = await openSavedFarm(scene, record);

    expect(readBoard(next).slots.map(({ request }) => request)).toEqual([
        null,
        null,
        kept,
    ]);
    for (const [item, count] of Object.entries(held))
        expect(countItem(next.character, item), item).toBe(count);
    passBoardWait(next);
    for (const slot of [0, 1])
        expect(isHarbourRequest(readRequest(next, slot))).toBe(false);
}, 60_000);

it("asks for no flour or bread while the mill is unbuilt", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    standWorkshopBuilt(yard, bakery.name);
    await standAt(yard, boardSidePosition);

    //  Each round takes every card down, so twelve draws in four waits.
    for (let round = 0; round < 4; round += 1) {
        for (const slot of [0, 1, 2]) send(yard, "discardRequest", slot);
        passBoardWait(yard);
        for (const slot of [0, 1, 2]) {
            const { items } = readRequest(yard, slot);
            expect(items).not.toHaveProperty(FarmItem.Flour);
            expect(items).not.toHaveProperty(FarmItem.Bread);
        }
    }
}, 20_000);

/** The boards of a land record, wherever the save files them. */
function findSavedBoards(record: unknown): SavedMapLand["boards"] {
    if (typeof record !== "object" || record === null) return [];
    if ("boards" in record && Array.isArray(record.boards))
        return record.boards;
    return Object.values(record).flatMap(findSavedBoards);
}

it("brings back the board, a slot mid-wait and the reputation after a reload", async ({
    scene,
}) => {
    const first = await openSavedFarm(scene, null);
    const request = readRequest(first, 0);
    give(first, request.items);
    await standAt(first, boardSidePosition);
    send(first, "fillRequest", 0);
    //  Three seconds short of its end, so the load's own seconds and the
    //  wait's last ones show the wait was kept rather than started again.
    passBoardWait(first, 3);
    const kept = readBoard(first);

    const next = await openSavedFarm(scene, readRecord(first.session));

    const board = readBoard(next);
    expect(board.reputation).toBe(request.reputation);
    expect(board.slots.map(({ request }) => request)).toEqual(
        kept.slots.map(({ request }) => request),
    );
    stepSeconds(next.farm, 1.5);
    expect(readBoard(next).slots[0]?.request).toBeNull();
    stepSeconds(next.farm, 2);
    expect(readBoard(next).slots[0]?.request).not.toBeNull();
}, 60_000);

it("empties a saved slot that names no request, and pins it after its wait", async ({
    scene,
}) => {
    const first = await openSavedFarm(scene, null);
    const record = readRecord(first.session);
    const [saved] = findSavedBoards(record);
    if (!saved) throw new Error("the record keeps no board");
    const kept = saved.slots.map(({ request }) => request);
    Object.assign(saved.slots[0] ?? {}, { request: "golden-goose" });

    const next = await openSavedFarm(scene, record);

    const slots = readBoard(next).slots.map(({ request }) => request);
    expect(slots).toEqual([null, kept[1], kept[2]]);
    //  Its wait starts at the load, and pins as any emptied slot's does.
    expectWaitBegun(next, readBoard(next).slots[0]?.waitStartAtSeconds ?? null);
    passBoardWait(next, 1);
    expect(readBoard(next).slots[0]?.request).toBeNull();
    stepSeconds(next.farm, 1.5);
    expect(readBoard(next).slots[0]?.request).not.toBeNull();
}, 60_000);

/** A saved slot holding `request`, with no wait. */
const pinned = (request: string) => ({ request, waitedSeconds: null });

//  Each breaks one of the layout's two guards: the slots' number, and no
//  request pinned twice.
for (const [layout, slots] of [
    [
        "one request pinned twice",
        ["wheat-bundle", "wheat-bundle", "seed-wheat"],
    ],
    [
        "four slots",
        ["wheat-bundle", "seed-wheat", "porridge-wheat", "grain-for-the-mill"],
    ],
] as const)
    it(`pins a new set for a saved board of ${layout}, keeping its reputation`, async ({
        scene,
    }) => {
        const first = await openSavedFarm(scene, null);
        const record = readRecord(first.session);
        const [saved] = findSavedBoards(record);
        if (!saved) throw new Error("the record keeps no board");
        Object.assign(saved, { slots: slots.map(pinned), reputation: 7 });

        const next = await openSavedFarm(scene, record);

        const board = readBoard(next);
        const names = board.slots.map(({ request }) => request);
        expect(board.reputation).toBe(7);
        expect(names).toHaveLength(3);
        expect(names).not.toContain(null);
        expect(new Set(names).size).toBe(3);
    }, 60_000);
