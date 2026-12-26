// @vitest-environment node
import { expect } from "vitest";
import {
    addOrSetTrait,
    CommandStatus,
    DepositSender,
    DepositStatus,
    DepositStatusFetchedEvent,
    emitEvent,
    readTrait,
    removeTrait,
    requireAuthority,
    sendCommand,
    stepSeconds,
} from "@spawnite/engine/core";
import { countItem } from "@spawnite/engine/inventory";
import { farmBagSlots } from "../../src/farm/FarmScene";
import { FarmItem, itemMaxStack, itemOrder } from "../../src/farm/items";
import {
    DoorAsk,
    DoorRefusal,
    doorAsks,
    doorCheckSeconds,
    doorSettleSeconds,
    readDoorAsk,
    readDoorLoad,
    townDeposits,
    townDoor,
    TownNoteAskedTrait,
    TownNoteTrait,
    TownParcelTrait,
    type TownNote,
} from "../../src/farm/townDoor";
import { TownDoorTrait, type TownDoor } from "../../src/farm/townDoorTrait";
import {
    takeLoadIn,
    travellingGoods,
    type TravellingLoad,
} from "../../src/town/townBag";
import {
    give,
    it,
    openFarm,
    openSavedFarm,
    readCoins,
    readRecord,
    type Farmyard,
} from "./farmyard";
import { removeItem } from "../writes";
import { commitWrites } from "../runInAct";

//  The farm's side of the door and the way home: a load that lands lands
//  whole, in the bag as far as it fits and in the parcel past it, and the
//  note of the door's load clears once the town answers. The door's own
//  send needs the page's save host, which the engine's page deposit test
//  covers.

const eggs = (count: number): TravellingLoad => ({
    goods: [{ item: FarmItem.Egg, count }],
    coins: 0,
});

/** A trip home landing on the farm, as the page's take hands it. */
const landTripHome = (
    { farm, player }: Farmyard,
    id: string,
    load: TravellingLoad,
) =>
    townDeposits.player.onDepositReceive["town-to-farm"]({
        world: farm.world,
        writer: requireAuthority(farm.world),
        player,
        delivery: { id, payload: load, sender: DepositSender.Room },
    });

/** Fills the farm's bag with stone, every slot to the brim. */
const fillBag = (yard: Farmyard) =>
    give(yard, { [FarmItem.Stone]: farmBagSlots * itemMaxStack });

/** Writes the door's note as a send leaves it, asked about already: a
 *  farm test opens no page save for the platform to answer from. */
function writeNote({ farm, player }: Farmyard, note: TownNote) {
    const authority = requireAuthority(farm.world);
    addOrSetTrait(authority, player, TownNoteAskedTrait);
    addOrSetTrait(authority, player, TownNoteTrait, note);
}

const pack = (
    { farm }: Farmyard,
    goods: Partial<Record<FarmItem, number>>,
    coins = 0,
) => {
    const packed = itemOrder.filter((item) => goods[item]);
    const answer = sendCommand(farm.world, townDoor.commands.pack, {
        items: packed,
        counts: packed.map((item) => goods[item] ?? 0),
        coins,
    });
    stepSeconds(farm, 0.1);
    return answer;
};

it("lands a trip home in the farm's bag, and its coins in the wallet", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    landTripHome(yard, "home-ada-0", { ...eggs(5), coins: 30 });
    expect(countItem(yard.character, FarmItem.Egg)).toBe(5);
    expect(readCoins(yard)).toBe(30);
    expect(readTrait(yard.player, TownParcelTrait)?.goods ?? []).toEqual([]);
});

it("lands what a full bag cannot take in the parcel, which a press empties as room opens", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    fillBag(yard);
    landTripHome(yard, "home-ada-0", eggs(12));
    landTripHome(yard, "home-ada-1", eggs(3));
    expect(countItem(yard.character, FarmItem.Egg)).toBe(0);
    expect(readTrait(yard.player, TownParcelTrait)?.goods).toEqual([
        { item: FarmItem.Egg, count: 15 },
    ]);

    //  A full bag takes nothing, and the parcel keeps every egg.
    const full = sendCommand(yard.farm.world, townDoor.commands.takeParcel, {});
    stepSeconds(yard.farm, 0.1);
    await expect(full).resolves.toMatchObject({
        status: CommandStatus.Accepted,
    });
    expect(readTrait(yard.player, TownParcelTrait)?.goods).toEqual([
        { item: FarmItem.Egg, count: 15 },
    ]);

    //  One slot free takes the eggs.
    removeItem(requireAuthority(yard.farm.world), yard.character, {
        item: FarmItem.Stone,
        count: itemMaxStack,
    });
    void sendCommand(yard.farm.world, townDoor.commands.takeParcel, {});
    stepSeconds(yard.farm, 0.1);
    expect(countItem(yard.character, FarmItem.Egg)).toBe(15);
    expect(readTrait(yard.player, TownParcelTrait)?.goods).toEqual([]);
});

it("keeps the parcel while a load to town waits on its answer, since a failed send loads the save it left", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    fillBag(yard);
    landTripHome(yard, "home-ada-0", eggs(4));
    removeItem(requireAuthority(yard.farm.world), yard.character, {
        item: FarmItem.Stone,
        count: itemMaxStack,
    });
    writeSentDoor(yard, { id: "door-out", goods: [], coins: 5 });

    const take = sendCommand(yard.farm.world, townDoor.commands.takeParcel, {});
    stepSeconds(yard.farm, 0.1);
    await expect(take).resolves.toMatchObject({
        status: CommandStatus.Refused,
        reason: DoorRefusal.OnItsWay,
    });
    expect(readTrait(yard.player, TownParcelTrait)?.goods).toEqual([
        { item: FarmItem.Egg, count: 4 },
    ]);
});

it("lands a door that came back, and clears its note", async ({ scene }) => {
    const yard = await openFarm(scene);
    writeNote(yard, {
        id: "door-back",
        goods: [{ item: FarmItem.Egg, count: 4 }],
        coins: 6,
    });
    townDeposits.player.onDepositReturn["farm-to-town"]({
        world: yard.farm.world,
        writer: requireAuthority(yard.farm.world),
        player: yard.player,
        delivery: {
            id: "door-back",
            payload: { ...eggs(4), coins: 6 },
            reason: "expired",
        },
    });
    expect(countItem(yard.character, FarmItem.Egg)).toBe(4);
    expect(readCoins(yard)).toBe(6);
    expect(yard.player.has(TownNoteTrait)).toBe(false);
});

it("lands an earlier load that came back once, and keeps a newer fetch's note", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    const newer = { id: "fetch-newer", goods: [], coins: 20 };
    writeNote(yard, newer);
    const comeBack = () =>
        townDeposits.player.onDepositReturn["farm-to-town"]({
            world: yard.farm.world,
            writer: requireAuthority(yard.farm.world),
            player: yard.player,
            delivery: {
                id: "door-earlier",
                payload: { ...eggs(4), coins: 6 },
                reason: "expired",
            },
        });
    comeBack();
    expect(countItem(yard.character, FarmItem.Egg)).toBe(4);
    expect(readCoins(yard)).toBe(6);
    expect(readTrait(yard.player, TownNoteTrait)).toEqual(newer);
});

it("clears the note once the town answers, and keeps it while the load waits", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    const note = { id: "door-note", goods: [], coins: 5 };
    const answer = (status: DepositStatus) =>
        answerStatus(yard, note.id, status);
    for (const status of [
        DepositStatus.Taken,
        DepositStatus.TakenInPart,
        DepositStatus.Returned,
        DepositStatus.NotSent,
    ]) {
        writeNote(yard, note);
        answer(DepositStatus.Waiting);
        expect(readTrait(yard.player, TownNoteTrait)?.id).toBe(note.id);
        answer(status);
        expect(yard.player.has(TownNoteTrait)).toBe(false);
    }
});

/** The platform's answer to a status read of the send `id`. */
function answerStatus(yard: Farmyard, id: string, status: DepositStatus) {
    emitEvent(requireAuthority(yard.farm.world), DepositStatusFetchedEvent, {
        deposit: "farm-to-town",
        id,
        status,
    });
    stepSeconds(yard.farm, 0.1);
}

/** A door sent with its note, as `pack` leaves the farm, one read out
 *  unless `door` says otherwise. */
function writeSentDoor(
    yard: Farmyard,
    note: TownNote,
    door: Partial<TownDoor> = {},
) {
    writeNote(yard, note);
    addOrSetTrait(
        requireAuthority(yard.farm.world),
        yard.player,
        TownDoorTrait,
        {
            id: note.id,
            asks: 1,
            unanswered: 1,
            isSettling: false,
            isUnsent: false,
            ...door,
        },
    );
}

it("leaves everything on the farm when the platform takes no send", async ({
    scene,
    createTestWorld,
}) => {
    //  With the game's own return hook, which every send needs.
    const { world } = createTestWorld({ deposits: townDeposits });
    const yard = await openFarm(scene, undefined, { world });
    give(yard, { [FarmItem.Egg]: 2 }, 10);
    //  A farm test holds no page's save, so the platform takes no send.
    await expect(pack(yard, { [FarmItem.Egg]: 2 }, 10)).resolves.toMatchObject({
        reason: DoorRefusal.RoadClosed,
    });
    expect(countItem(yard.character, FarmItem.Egg)).toBe(2);
    expect(readCoins(yard)).toBe(10);
    expect(yard.player.has(TownNoteTrait)).toBe(false);
    expect(yard.player.has(TownDoorTrait)).toBe(false);
});

it("starts the trip once the platform holds the door's send, and keeps its note", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    const note = { id: "door-held", goods: [], coins: 4 };
    writeSentDoor(yard, note);
    //  Not sent yet, before a settle: the commit may still be on its way.
    answerStatus(yard, note.id, DepositStatus.NotSent);
    expect(yard.player.has(TownDoorTrait)).toBe(true);

    //  A farm test's page has no teleporter, which the app gives a
    //  published page, so the trip's start throws here.
    expect(() => answerStatus(yard, note.id, DepositStatus.Waiting)).toThrow(
        /teleportPlayers needs a room/,
    );
    expect(readTrait(yard.player, TownNoteTrait)?.id).toBe(note.id);
});

it("holds the farm when a settle finds the send never landed, and the reload of the last save brings the goods back whole", async ({
    scene,
}) => {
    const yard = await openSavedFarm(scene, null);
    give(yard, { [FarmItem.Egg]: 4 });
    //  The last save before the press, which the page's save loads again
    //  once its own try meets the id the settle closed.
    const head = readRecord(yard.session);
    removeItem(requireAuthority(yard.farm.world), yard.character, {
        item: FarmItem.Egg,
        count: 4,
    });
    writeSentDoor(
        yard,
        {
            id: "door-lost",
            goods: [{ item: FarmItem.Egg, count: 4 }],
            coins: 0,
        },
        { isSettling: true },
    );
    answerStatus(yard, "door-lost", DepositStatus.NotSent);

    //  The farm puts nothing back itself and stays held, asking nothing more.
    expect(countItem(yard.character, FarmItem.Egg)).toBe(0);
    const door = readTrait(yard.player, TownDoorTrait);
    expect(door?.isUnsent).toBe(true);
    expect(door && readDoorAsk(door)).toBe(DoorAsk.Wait);
    expect(readTrait(yard.player, TownNoteTrait)?.id).toBe("door-lost");

    const loaded = await openSavedFarm(scene, head);
    expect(countItem(loaded.character, FarmItem.Egg)).toBe(4);
    expect(loaded.player.has(TownNoteTrait)).toBe(false);
    expect(loaded.player.has(TownDoorTrait)).toBe(false);
    //  Nothing holds the reloaded farm's save.
    expect(JSON.stringify(readRecord(loaded.session))).not.toContain(
        "door-lost",
    );
});

it("marks a door unsent only on the settle's answer, not a read that left before it", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    //  The read may have run before the commit landed, and the settle
    //  after it, so only the last answer out says the send never landed.
    writeSentDoor(
        yard,
        {
            id: "door-late",
            goods: [{ item: FarmItem.Egg, count: 4 }],
            coins: 0,
        },
        { isSettling: true, unanswered: 2 },
    );
    answerStatus(yard, "door-late", DepositStatus.NotSent);
    expect(countItem(yard.character, FarmItem.Egg)).toBe(0);
    expect(readTrait(yard.player, TownDoorTrait)).toMatchObject({
        unanswered: 1,
        isUnsent: false,
    });

    answerStatus(yard, "door-late", DepositStatus.NotSent);
    expect(countItem(yard.character, FarmItem.Egg)).toBe(0);
    expect(readTrait(yard.player, TownDoorTrait)?.isUnsent).toBe(true);
});

it("settles a door only once every read it sent is answered, and again where the settle got no answer", () => {
    const door = {
        id: "door",
        asks: 1,
        unanswered: 1,
        isSettling: false,
        isUnsent: false,
    };
    expect(readDoorAsk(door)).toBe(DoorAsk.Fetch);
    const spent = { ...door, asks: doorAsks };
    expect(readDoorAsk(spent)).toBe(DoorAsk.Wait);
    expect(readDoorAsk({ ...spent, unanswered: 0 })).toBe(DoorAsk.Settle);
    const settling = { ...spent, isSettling: true };
    expect(readDoorAsk(settling)).toBe(DoorAsk.Wait);
    expect(readDoorAsk({ ...settling, unanswered: 0 })).toBe(DoorAsk.Settle);
});

it("accepts checks past the burst at two a second", async ({ scene }) => {
    const yard = await openFarm(scene);
    //  A pausing modal earns a command's credit back by the time it stands,
    //  which the engine's own tests pin, so steps pass that time here.
    const secondsBetweenChecks = 0.5;
    for (let check = 0; check < 4; check++) {
        const answer = sendCommand(
            yard.farm.world,
            townDoor.commands.checkDoor,
            {},
        );
        stepSeconds(yard.farm, secondsBetweenChecks);
        await expect(answer).resolves.toMatchObject({
            status: CommandStatus.Accepted,
        });
    }
});

it("reads for about a minute before it settles a send that never answered", () => {
    const outage = (seconds: number) => ({
        id: "door",
        asks: Math.floor(seconds / doorCheckSeconds),
        unanswered: 0,
        isSettling: false,
        isUnsent: false,
    });
    expect(readDoorAsk(outage(doorSettleSeconds - doorCheckSeconds))).toBe(
        DoorAsk.Fetch,
    );
    expect(readDoorAsk(outage(doorSettleSeconds))).toBe(DoorAsk.Settle);
    expect(doorSettleSeconds).toBe(60);
});

it("sends a load in the order packed, a good past a stack as a stack per town slot", () => {
    expect(
        readDoorLoad(
            [
                { item: FarmItem.Egg, count: 2 },
                { item: FarmItem.Wheat, count: itemMaxStack + 1 },
                { item: FarmItem.Egg, count: 5 },
            ],
            7,
        ),
    ).toEqual({
        goods: [
            { item: FarmItem.Egg, count: 2 },
            { item: FarmItem.Wheat, count: itemMaxStack },
            { item: FarmItem.Wheat, count: 1 },
        ],
        coins: 7,
    });
});

it("carries a farm bag full to every slot whole into an empty town bag", () => {
    //  Every slot a full stack: one of each good that travels, and wheat in
    //  the slot tree seeds would take, since they never leave the farm.
    const goods = travellingGoods.map((item) => ({
        item,
        count: item === FarmItem.Wheat ? itemMaxStack * 2 : itemMaxStack,
    }));
    expect(goods.length + 1).toBe(farmBagSlots);
    const { bag, isPartial } = takeLoadIn(
        {
            slots: [],
            coins: 0,
            returning: [],
            returningCoins: 0,
            homeBatches: 0,
        },
        readDoorLoad(goods, Number.MAX_SAFE_INTEGER),
    );
    expect(isPartial).toBe(false);
    expect(bag.slots).toHaveLength(farmBagSlots);
    expect(bag.coins).toBe(Number.MAX_SAFE_INTEGER);
    expect(bag.returning).toEqual([]);
});

it("refuses a door with nothing packed, more than the farm holds, or a load still on its way", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    give(yard, { [FarmItem.Egg]: 2 }, 10);
    await expect(pack(yard, {})).resolves.toMatchObject({
        reason: DoorRefusal.EmptyLoad,
    });
    await expect(pack(yard, { [FarmItem.Egg]: 3 })).resolves.toMatchObject({
        reason: DoorRefusal.GoodsGone,
    });
    await expect(pack(yard, { [FarmItem.Egg]: 1 }, 11)).resolves.toMatchObject({
        reason: DoorRefusal.GoodsGone,
    });
    writeNote(yard, { id: "door-waits", goods: [], coins: 1 });
    await expect(pack(yard, { [FarmItem.Egg]: 1 })).resolves.toMatchObject({
        reason: DoorRefusal.OnItsWay,
    });
    //  Nothing left the farm.
    expect(countItem(yard.character, FarmItem.Egg)).toBe(2);
    expect(readCoins(yard)).toBe(10);
});

it("keeps the parcel and the note in the player's record", async ({
    scene,
}) => {
    const yard = await openSavedFarm(scene, null);
    fillBag(yard);
    landTripHome(yard, "home-ada-0", eggs(7));
    const note = {
        id: "door-kept",
        goods: [{ item: FarmItem.Wheat, count: 2 }],
        coins: 3,
    };
    writeNote(yard, note);
    expect(JSON.stringify(readRecord(yard.session))).toContain(
        JSON.stringify({ parcel: [{ item: FarmItem.Egg, count: 7 }], note }),
    );

    //  A load with no note restores the parcel; one with a note asks the
    //  page's save where it stands, which a farm test has none of.
    await commitWrites(yard.farm, () =>
        removeTrait(
            requireAuthority(yard.farm.world),
            yard.player,
            TownNoteTrait,
        ),
    );
    const loaded = await openSavedFarm(scene, readRecord(yard.session));
    expect(readTrait(loaded.player, TownParcelTrait)?.goods).toEqual([
        { item: FarmItem.Egg, count: 7 },
    ]);
    expect(loaded.player.has(TownNoteTrait)).toBe(false);
});
