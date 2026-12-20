// @vitest-environment node
import { expect } from "vitest";
import {
    CommandStatus,
    findCommandResult,
    requireAuthority,
    spawn,
    teleport,
    writeCommand,
    type Entity,
    type PlayerEntity,
    readPlayerId,
    readUnixSeconds,
    removeTrait,
    addTrait,
    setTrait,
} from "@spawnite/engine/core";
import { PieceTrait } from "@spawnite/engine/building";
import {
    addInventory,
    addItem,
    countItem,
    findItem,
    inventory,
    InventoryTrait,
    openStorage,
    StorageTrait,
} from "@spawnite/engine/inventory";
import {
    addPlayer,
    it,
    runAuthoritativeSystemForTest,
    setUnixSeconds,
    spawnBareCharacter,
} from "@spawnite/engine/testing";
import { benchCosts, Material } from "../../src/gathering/resources";
import { setGroupRecord } from "../../src/group/group";
import { hasStationContents, readTakeDown } from "../../src/home/takedown";
import { homePieces } from "../../src/home/kit";
import { readPieceCentre, type PlacedPiece } from "../../src/home/layout";
import { Facing, HomePiece } from "../../src/home/pieces";
import {
    addTableOrder,
    holdTable,
    readPackedTable,
    readySlots,
    restoreTable,
    type TableRecord,
} from "../../src/home/tableWork";
import {
    HomeLoadedTrait,
    TableCraftsTrait,
    TableRecordTrait,
    TableWorkTrait,
} from "../../src/home/traits";
import { BenchItem, readBenchUnlock } from "../../src/lantern/bench";
import {
    CancelCraftRefusal,
    craftSeconds,
    readCraftQueue,
} from "../../src/lantern/craftQueue";
import { lanterns } from "../../src/lantern/lanterns.plugin";
import { LanternPieceTrait } from "../../src/lantern/save";
import { readTestGroup } from "../group/fixtures";
import {
    at,
    groundY,
    makeSite,
    mustPlace,
    site,
    start,
    type Site,
} from "./site";

//  A crafting table keeps what it makes: an order paid at the table runs
//  there with nobody near, lands in its READY slots, and waits for any
//  member of the home to take it, as a kiln's charcoal waits in its OUTPUT.

const rounds = BenchItem.RevolverCharcoalRounds;
/** Rounds one batch makes. */
const perBatch = readBenchUnlock(rounds).count;

/** A roofed table Ada placed at level 2, open in her window, and the
 *  charcoal for `batches` of rounds in her bag. */
async function openTable(made: Site, batches = 4) {
    const roof: PlacedPiece = {
        piece: HomePiece.Floor,
        cell: at(74, 6, 72),
        quarterTurns: 0,
    };
    const writer = requireAuthority(made.world);
    spawn(writer, homePieces[roof.piece], {
        position: readPieceCentre(roof),
        traits: [
            PieceTrait({
                piece: roof.piece,
                x: roof.cell[0],
                y: roof.cell[1],
                z: roof.cell[2],
                quarterTurns: 0,
                variant: Facing.Wood,
                placedBy: "",
                isStored: false,
                storedBy: "",
            }),
            LanternPieceTrait({ lantern: made.lantern }),
        ],
    });
    made.step();
    const table = await mustPlace(made, HomePiece.CraftingTable, at(75, 0, 72));
    for (const [item, count] of Object.entries(benchCosts[rounds]))
        if (count && batches > 0)
            addItem(writer, made.character, { item, count: count * batches });
    made.step();
    expect(openStorage(writer, made.character, table)).toBe(true);
    return table;
}

/** Who sends a command: a character and its player. */
interface Member {
    character: Entity;
    player: PlayerEntity;
}

/** Bo, a second member of the site's group, beside Ada. */
function joinBo(made: Site): Member {
    const writer = requireAuthority(made.world);
    const character = spawnBareCharacter(made.world, {
        position: { x: site.x + 1, y: groundY, z: site.z - 7 },
        facing: 0,
        health: { current: 100, maximum: 100 },
    });
    const player = addPlayer(made.world, { name: "Bo", controlled: character });
    setGroupRecord(writer, readTestGroup(made.lantern), {
        members: [readPlayerId(made.player), readPlayerId(player)],
    });
    addInventory(writer, character, 16);
    return { character, player };
}

/** Sends `command` as `member` and steps a quarter second, inside every
 *  command's rate. Answers its status. */
function send(
    made: Site,
    member: Member,
    command:
        | { kind: "craft"; item: BenchItem; count: number }
        | { kind: "cancel"; order: number },
) {
    const writer = requireAuthority(made.world);
    const id =
        command.kind === "craft"
            ? writeCommand(writer, member.player, {
                  command: lanterns.commands.craft,
                  payload: { item: command.item, count: command.count },
              })
            : writeCommand(writer, member.player, {
                  command: lanterns.commands.cancelTableCraft,
                  payload: { order: command.order },
              });
    made.step(5);
    return findCommandResult(made.world, member.player, id);
}

/** Stands the clock `seconds` past the site's start and steps once. */
function stepAt(made: Site, seconds: number) {
    setUnixSeconds(made.world, start + seconds);
    made.step();
}

/** What stands in `table`'s READY, its empty slots left out. */
const listReady = (table: Entity) =>
    (table.get(StorageTrait)?.stacks ?? []).filter((stack) => stack !== null);

it("keeps an order placed at the open table there, makes it with nobody near, and lays it in READY", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 2 });
    const table = await openTable(made, 2);
    const ada: Member = made;
    expect(
        send(made, ada, { kind: "craft", item: rounds, count: 2 })?.status,
    ).toBe(CommandStatus.Accepted);
    //  Paid now, at the table, and none of it on Ada's own queue.
    expect(countItem(made.character, Material.Charcoal)).toBe(0);
    expect(readCraftQueue(made.character).orders).toHaveLength(0);
    expect(table.get(TableWorkTrait)?.orders).toMatchObject([
        { item: rounds, count: 2, placedBy: readPlayerId(made.player) },
    ]);
    //  Ada walks off; the table works on.
    teleport(requireAuthority(made.world), made.character, {
        position: { x: site.x + 200, y: groundY, z: site.z },
    });
    stepAt(made, 2 * craftSeconds[rounds] + 1);
    expect(listReady(table)).toEqual([{ item: rounds, count: 2 * perBatch }]);
    expect(table.get(TableWorkTrait)?.orders).toEqual([]);
    expect(table.get(TableWorkTrait)?.ready).toEqual([
        { item: rounds, count: 2 * perBatch },
    ]);
    expect(countItem(made.character, rounds)).toBe(0);
    expect(hasStationContents(table)).toBe(true);
});

it("refuses to take down a table restored with READY stacks, or a retired order alone, before the room gives it its storage", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 2 });
    const table = await openTable(made, 0);
    const writer = requireAuthority(made.world);
    //  As a save's restore or a sleeping home's wake leaves it: the record
    //  and the work written, and no storage or loaded tag yet.
    removeTrait(writer, table, StorageTrait);
    removeTrait(writer, table, HomeLoadedTrait);
    restoreTable(
        writer,
        table,
        [{ item: rounds, count: perBatch }],
        readUnixSeconds(made.world),
    );
    expect(hasStationContents(table)).toBe(true);
    expect(
        readTakeDown(made.world, { player: made.player, entity: table }),
    ).toMatchObject({ canTakeDown: false });
    //  A page holds no record: READY, which it reads, refuses too.
    removeTrait(writer, table, TableRecordTrait);
    expect(hasStationContents(table)).toBe(true);
    //  A retired order alone, which the work leaves out of its orders.
    addTrait(writer, table, TableRecordTrait);
    setTrait(writer, table, TableRecordTrait, {
        stacks: [],
        orders: [
            {
                id: 1,
                item: "retired-thing",
                count: 1,
                made: 1,
                placedBy: readPlayerId(made.player),
                startedAtSeconds: start,
                cost: { [Material.Wood]: 5 },
                carried: 0,
                traded: null,
            },
        ],
        nextId: 2,
        heldAtSeconds: 0,
    });
    restoreTable(writer, table, [], readUnixSeconds(made.world));
    expect(table.get(TableWorkTrait)?.orders).toEqual([]);
    expect(hasStationContents(table)).toBe(true);
});

it("holds the head while READY has no room, and makes it the second room comes", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 2 });
    const table = await openTable(made, 1);
    const most = findItem(BenchItem.Bandage)?.maxStack ?? 1;
    const full = Array.from({ length: readySlots }, () => ({
        item: BenchItem.Bandage,
        count: most,
    }));
    restoreTable(
        requireAuthority(made.world),
        table,
        full,
        readUnixSeconds(made.world),
    );
    send(made, made, { kind: "craft", item: rounds, count: 1 });
    stepAt(made, 30);
    expect(table.get(TableWorkTrait)).toMatchObject({
        isWaiting: true,
        orders: [{ item: rounds, count: 1 }],
    });
    //  Ada takes a stack of bandages: the head lands at once.
    writeCommand(requireAuthority(made.world), made.player, {
        command: inventory.commands.transfer,
        payload: {
            holder: table,
            slot: 0,
            target: made.character,
            count: 0,
            targetSlot: -1,
        },
        entity: made.character,
    });
    stepAt(made, 31);
    stepAt(made, 31.1);
    expect(countItem(made.character, BenchItem.Bandage)).toBe(most);
    expect(table.get(TableWorkTrait)).toMatchObject({
        isWaiting: false,
        orders: [],
    });
    expect(listReady(table)[0]?.item).toBe(rounds);
});

it("lets another member take what stands ready, and cancel only an order of their own", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 2 });
    const table = await openTable(made, 3);
    const bo = joinBo(made);
    expect(openStorage(requireAuthority(made.world), bo.character, table)).toBe(
        true,
    );
    send(made, made, { kind: "craft", item: rounds, count: 1 });
    send(made, made, { kind: "craft", item: rounds, count: 2 });
    const [first, second] = table.get(TableWorkTrait)?.orders ?? [];
    if (!first || !second) throw new Error("No orders.");
    //  Bo cancels Ada's: refused, and nothing moves.
    const refused = send(made, bo, { kind: "cancel", order: second.id });
    expect(refused).toMatchObject({
        status: CommandStatus.Refused,
        reason: CancelCraftRefusal.NotYours,
    });
    expect(table.get(TableWorkTrait)?.orders).toHaveLength(2);
    //  Ada cancels her second: its two batches' charcoal come back.
    const charcoal = countItem(made.character, Material.Charcoal);
    const back = (benchCosts[rounds][Material.Charcoal] ?? 0) * 2;
    expect(send(made, made, { kind: "cancel", order: second.id })?.status).toBe(
        CommandStatus.Accepted,
    );
    expect(countItem(made.character, Material.Charcoal)).toBe(charcoal + back);
    //  The first lands, and Bo takes it.
    stepAt(made, craftSeconds[rounds] + 2);
    writeCommand(requireAuthority(made.world), bo.player, {
        command: inventory.commands.transfer,
        payload: {
            holder: table,
            slot: 0,
            target: bo.character,
            count: 0,
            targetSlot: -1,
        },
        entity: bo.character,
    });
    made.step(2);
    expect(countItem(bo.character, rounds)).toBeGreaterThan(0);
    expect(listReady(table)).toEqual([]);
    expect(hasStationContents(table)).toBe(false);
});

it("refuses a put into READY", async ({ createTestWorld }) => {
    const made = makeSite(createTestWorld, { level: 2 });
    const table = await openTable(made, 1);
    const writer = requireAuthority(made.world);
    addItem(writer, made.character, { item: Material.Wood, count: 4 });
    const wood = countItem(made.character, Material.Wood);
    const slot = (made.character.get(InventoryTrait)?.stacks ?? []).findIndex(
        (stack) => stack?.item === Material.Wood,
    );
    writeCommand(writer, made.player, {
        command: inventory.commands.transfer,
        payload: {
            holder: made.character,
            slot,
            target: table,
            count: 0,
            targetSlot: -1,
        },
        entity: made.character,
    });
    made.step(2);
    expect(listReady(table)).toEqual([]);
    expect(countItem(made.character, Material.Wood)).toBe(wood);
});

it("gives a night's hold back to the head once the table stands again", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 2 });
    const table = await openTable(made, 1);
    send(made, made, { kind: "craft", item: rounds, count: 1 });
    const begun = table.get(TableWorkTrait)?.orders[0]?.startedAtSeconds ?? 0;
    runAuthoritativeSystemForTest(made, (step) =>
        holdTable(step, table, begun + 1),
    );
    expect(table.get(TableRecordTrait)?.heldAtSeconds).toBe(begun + 1);
    //  Back 60 s later: its batch has as long left as when it was held.
    setUnixSeconds(made.world, begun + 61);
    made.step();
    expect(table.get(TableRecordTrait)?.heldAtSeconds).toBe(0);
    expect(table.get(TableWorkTrait)?.orders[0]?.startedAtSeconds).toBeCloseTo(
        begun + 60,
    );
    expect(listReady(table)).toEqual([]);
});

it("starts a restored head stamped past the room's clock now, so a clock that ran ahead never stalls the table", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 2 });
    const table = await openTable(made, 1);
    send(made, made, { kind: "craft", item: rounds, count: 1 });
    const record = table.get(TableRecordTrait);
    const head = record?.orders[0];
    expect(head).toBeDefined();
    if (!record || !head) return;
    const now = head.startedAtSeconds;
    //  The record a room an hour ahead kept.
    setTrait(requireAuthority(made.world), table, TableRecordTrait, {
        stacks: [...record.stacks],
        orders: [{ ...head, startedAtSeconds: now + 3_600 }],
        nextId: record.nextId,
        heldAtSeconds: 0,
    });
    restoreTable(requireAuthority(made.world), table, [], now);
    expect(table.get(TableWorkTrait)?.orders[0]?.startedAtSeconds).toBe(now);
    stepAt(made, now - start + craftSeconds[rounds] + 1);
    expect(listReady(table)).toMatchObject([{ item: rounds }]);
});

it("gives an order of an item the bench no longer makes back to whoever placed it, not into READY", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 2 });
    const table = await openTable(made, 0);
    const wood = countItem(made.character, Material.Wood);
    const record = table.get(TableRecordTrait);
    if (!record) throw new Error("No table record");
    setTrait(requireAuthority(made.world), table, TableRecordTrait, {
        stacks: [...record.stacks],
        heldAtSeconds: 0,
        orders: [
            {
                id: record.nextId,
                item: "retired-thing",
                count: 2,
                made: 1,
                placedBy: readPlayerId(made.player),
                startedAtSeconds: start,
                cost: { [Material.Wood]: 5 },
                carried: 0,
                traded: null,
            },
        ],
        nextId: record.nextId + 1,
    });
    made.step();
    expect(countItem(made.character, Material.Wood)).toBe(wood + 10);
    expect(listReady(table)).toEqual([]);
    expect(table.get(TableWorkTrait)?.orders).toEqual([]);
});

it("shows an order on its placer's card in the step its cost leaves the bag", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 2 });
    const table = await openTable(made, 1);
    runAuthoritativeSystemForTest(made, (step) =>
        addTableOrder(step, made.player, table, {
            item: rounds,
            count: 1,
            made: perBatch,
            cost: benchCosts[rounds],
        }),
    );
    expect(made.player.get(TableCraftsTrait)?.orders).toMatchObject([
        { item: rounds, count: 1 },
    ]);
});

it("packs what a table made and the inputs and embers of what it had not", () => {
    const record: TableRecord = {
        stacks: [null],
        orders: [
            {
                id: 1,
                item: rounds,
                count: 3,
                made: perBatch,
                placedBy: "ada",
                startedAtSeconds: start,
                cost: { [Material.Charcoal]: 1, [Material.Ember]: 2 },
                carried: 0,
                traded: null,
            },
            {
                id: 2,
                item: "retired-thing",
                count: 1,
                made: 1,
                placedBy: "bo",
                startedAtSeconds: 0,
                cost: { [Material.Wood]: 5, [Material.Ember]: 3 },
                carried: 0,
                traded: null,
            },
        ],
        nextId: 3,
        heldAtSeconds: 0,
    };
    //  One batch made by now; two to give back, and the retired order.
    const packed = readPackedTable(record, start + craftSeconds[rounds] + 1);
    expect(packed.stacks.filter((stack) => stack !== null)).toEqual([
        { item: rounds, count: perBatch },
        { item: Material.Charcoal, count: 2 },
        { item: Material.Wood, count: 5 },
    ]);
    expect(packed.owed).toEqual([
        { account: "ada", embers: 4 },
        { account: "bo", embers: 3 },
    ]);
    //  A held table makes nothing past its hold.
    const held = readPackedTable(
        { ...record, heldAtSeconds: start + 1 },
        start + 100,
    );
    expect(held.stacks.some((stack) => stack?.item === rounds)).toBe(false);
});

it("keeps the bandage and the pick on the player's own queue, at a table too", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 2 });
    const table = await openTable(made, 0);
    addItem(requireAuthority(made.world), made.character, {
        item: Material.Wood,
        count: (benchCosts[BenchItem.Bandage][Material.Wood] ?? 0) * 2,
    });
    expect(
        send(made, made, { kind: "craft", item: BenchItem.Bandage, count: 2 })
            ?.status,
    ).toBe(CommandStatus.Accepted);
    expect(readCraftQueue(made.character).orders).toMatchObject([
        { item: BenchItem.Bandage, count: 2 },
    ]);
    expect(table.get(TableWorkTrait)?.orders).toEqual([]);
});
