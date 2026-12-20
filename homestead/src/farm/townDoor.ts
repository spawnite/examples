import {
    addCoins,
    addOrSetTrait,
    defineCommand,
    definePlugin,
    defineSave,
    defineSystem,
    defineTrait,
    deliver,
    DeliveryRefusal,
    DepositStatus,
    DepositStatusFetchedEvent,
    fetchDepositStatus,
    findCharacter,
    findWalletHolder,
    integer,
    list,
    oneOf,
    Phase,
    Reach,
    readCoins,
    readCommands,
    readEvents,
    readPlayerId,
    readPlayers,
    readTrait,
    records,
    removeTrait,
    settleDeposit,
    spendCoins,
    transact,
    type Authority,
    type AuthoritativeStep,
    type DeepReadonly,
    type Entity,
    type GameDeposits,
    type PlayerEntity,
    type World,
} from "@spawnite/engine/core";
import { addItem, countItem, removeItem } from "@spawnite/engine/inventory";
import { tickRates, z } from "@spawnite/schema";
import { farmToTown } from "../town/deposits";
import { TownDoorTrait, type TownDoor } from "./townDoorTrait";
import {
    addCounts,
    isTravellingGood,
    townBagMaxCoins,
    townBags,
    townBagSlots,
    type TownBagSlot,
    type TravellingLoad,
} from "../town/townBag";
import type { TradeGood, TradeStock } from "../town/trade";
import { runAlone } from "./alone";
import { startTownTrip } from "./farm.plugin";
import { FarmItem, isFarmItem, itemMaxStack, itemOrder } from "./items";

//  The farm's side of the door to town and of the way home, as the town
//  bag design's door, its way home and the farm's note say. The farm is
//  played alone on the page, so its step is the player's own: the door
//  takes the goods off the farm and sends them to the town bag in one
//  commit, and what comes home lands in the bag, or in the parcel where
//  the bag is full, so the farm never declines a load.

/** Goods that came home to a full farm bag, one count per good. A good
 *  the game no longer knows keeps its count and empties nowhere. */
export interface TownParcel {
    goods: TownBagSlot[];
}

/** On the player: the parcel, which the player empties into the bag at
 *  the farm's crate. */
export const TownParcelTrait = defineTrait(
    "townParcel",
    (): TownParcel => ({ goods: [] }),
    { reach: Reach.Owner },
);

/** The farm's note of the door's last load, which the farm keeps until
 *  the town took it or it came back. */
export interface TownNote {
    /** The door's id, which names its commit and its deposit. */
    id: string;
    goods: TownBagSlot[];
    coins: number;
}

/** On the player: the note of the load on its way to town. */
export const TownNoteTrait = defineTrait(
    "townNote",
    (): TownNote => ({ id: "", goods: [], coins: 0 }),
    { reach: Reach.Owner },
);

const countSchema = z.object({
    item: z.string().check(z.minLength(1), z.maxLength(64)),
    count: z.int().check(z.gte(1), z.lte(townBagMaxCoins)),
});

const coinsSchema = z.int().check(z.nonnegative(), z.lte(townBagMaxCoins));

/** The farm record's parcel and note, in the player's game-wide record,
 *  which the door's commit carries. */
export const townTrips = defineSave({
    scopes: ["player"],
    version: 1,
    schema: z.object({
        parcel: z.array(countSchema),
        note: z.nullable(
            z.object({
                id: z.string().check(z.minLength(8), z.maxLength(64)),
                goods: z.array(countSchema),
                coins: coinsSchema,
            }),
        ),
    }),
    read: ({ player }) => {
        const note = readTrait(player, TownNoteTrait);
        return {
            parcel: copyCounts(readTrait(player, TownParcelTrait)?.goods),
            note: note ? { ...note, goods: copyCounts(note.goods) } : null,
        };
    },
    restore: ({ writer, player }, saved) => {
        addOrSetTrait(writer, player, TownParcelTrait, {
            goods: copyCounts(saved.parcel),
        });
        if (saved.note)
            addOrSetTrait(writer, player, TownNoteTrait, {
                ...saved.note,
                goods: copyCounts(saved.note.goods),
            });
        else if (player.has(TownNoteTrait))
            removeTrait(writer, player, TownNoteTrait);
    },
});

function copyCounts(
    counts: DeepReadonly<TownBagSlot[]> | undefined,
): TownBagSlot[] {
    return (counts ?? []).map(({ item, count }) => ({ item, count }));
}

/** Lands `load` on the farm: each good in the character's bag as far as
 *  it fits, the rest in the parcel, and the coins in the wallet. Throws
 *  where the parcel cannot add the rest, so the load goes back whole. */
function landLoad(
    world: World,
    writer: Authority,
    player: PlayerEntity,
    load: DeepReadonly<TravellingLoad>,
) {
    //  A load that lands before the character stands, as at a page's
    //  load, waits in the parcel whole.
    const character = findCharacter(world, player);
    const rest: TradeGood[] = [];
    for (const { item, count } of load.goods) {
        const taken = character
            ? addItem(writer, character, { item, count })
            : 0;
        if (taken < count) rest.push({ item, count: count - taken });
    }
    if (rest.length > 0) {
        const parcel = addCounts(
            readTrait(player, TownParcelTrait)?.goods ?? [],
            rest,
        );
        //  ponytail: a parcel count past 2^53 throws, so the load goes
        //  back to its sender, which would take some 9 trillion loads.
        if (!parcel)
            throw new Error("The farm's parcel cannot hold this load's goods.");
        addOrSetTrait(writer, player, TownParcelTrait, { goods: parcel });
    }
    if (load.coins > 0)
        addCoins(
            writer,
            findWalletHolder(world, character ?? player),
            load.coins,
        );
}

/** The farm's hooks on the player's game-wide record: a trip home lands,
 *  and a door that came back lands as one and clears its note. */
export const townDeposits = {
    player: {
        onDepositReceive: {
            "town-to-farm": ({ world, writer, player, delivery }) => {
                landLoad(world, writer, player, delivery.payload);
            },
        },
        onDepositReturn: {
            "farm-to-town": ({ world, writer, player, delivery }) => {
                landLoad(world, writer, player, delivery.payload);
                if (readTrait(player, TownNoteTrait)?.id === delivery.id)
                    removeTrait(writer, player, TownNoteTrait);
            },
        },
    },
} satisfies GameDeposits;

/** On the player once the farm asked where its note stands. Not kept:
 *  each load asks again. */
export const TownNoteAskedTrait = defineTrait("townNoteAsked", {});

/** Why the door refused a load. */
export enum DoorRefusal {
    /** The last load has had no answer yet. */
    OnItsWay = "on-its-way",
    /** The bag holds fewer of a good, or the wallet fewer coins, than the
     *  load. */
    GoodsGone = "goods-gone",
    /** The load carries nothing: the player goes with nothing instead. */
    EmptyLoad = "empty-load",
    /** The player has no character to take the goods off. */
    NoCharacter = "no-character",
    /** The farm holds play the platform has not stored yet: save, and
     *  press again once the save status reads saved. */
    Unsaved = "unsaved",
    /** The platform took no send now, such as past its sends a minute. */
    RoadClosed = "road-closed",
}

/** How often the page's view checks the door. */
export const doorCheckSeconds = 2;
/** How long the door reads before it settles the send: a minute. */
export const doorSettleSeconds = 60;
/** The status reads the door asks, one at each check, before it asks the
 *  platform to settle the send. */
export const doorAsks = doorSettleSeconds / doorCheckSeconds;

/** What the door asks at a check. */
export enum DoorAsk {
    /** Read where the send stands. */
    Fetch = "fetch",
    /** Ask the platform to settle the send. */
    Settle = "settle",
    /** Ask nothing until the reads out answer. */
    Wait = "wait",
}

/** What `door` asks at its next check. A read out may have run before the
 *  commit landed and answer not-sent after it, so the settle waits until
 *  every read is answered: its answer is then the last one out, and a
 *  not-sent from it is the platform's final word. */
export function readDoorAsk(door: DeepReadonly<TownDoor>): DoorAsk {
    if (door.isUnsent) return DoorAsk.Wait;
    if (!door.isSettling && door.asks < doorAsks) return DoorAsk.Fetch;
    return door.unanswered === 0 ? DoorAsk.Settle : DoorAsk.Wait;
}

/** The goods of a press in the order packed, each good once, the first
 *  count of it kept. */
function readPackedGoods(
    items: readonly FarmItem[],
    counts: readonly number[],
) {
    const goods: TradeGood[] = [];
    items.forEach((item, index) => {
        const count = counts[index] ?? 0;
        if (count > 0 && !goods.some((good) => good.item === item))
            goods.push({ item, count });
    });
    return goods;
}

/** The load that carries `goods` and `coins` in the order packed. A town
 *  slot holds a stack, as a farm slot does, so a good past a stack goes as
 *  a stack a slot. */
export function readDoorLoad(
    goods: readonly TradeGood[],
    coins: number,
): TravellingLoad {
    const load: TravellingLoad["goods"] = [];
    const seen = new Set<FarmItem>();
    for (const { item, count } of goods) {
        if (seen.has(item) || !isTravellingGood(item)) continue;
        seen.add(item);
        for (let left = count; left > 0; left -= itemMaxStack)
            load.push({ item, count: Math.min(left, itemMaxStack) });
    }
    return { goods: load, coins };
}

/** The goods that travel in `character`'s bag, in the bag's order, and
 *  the coins its wallet holds: what a pick for town starts from. */
export function readTravellingStock(
    world: World,
    character: Entity,
): TradeStock {
    return {
        goods: itemOrder.flatMap((item) => {
            if (!isTravellingGood(item)) return [];
            const count = countItem(character, item);
            return count > 0 ? [{ item, count }] : [];
        }),
        coins: readCoins(findWalletHolder(world, character)),
    };
}

/** Whether `character` and its wallet hold every good and coin of
 *  `load`. */
function holdsLoad(world: World, character: Entity, load: TradeStock) {
    return (
        load.goods.every(
            ({ item, count }) => countItem(character, item) >= count,
        ) && readCoins(findWalletHolder(world, character)) >= load.coins
    );
}

/** What `packTownLoad` takes: who sends, the entity whose bag the goods
 *  come off, and the pick. */
export interface PackTownLoadOptions {
    world: World;
    player: PlayerEntity;
    /** The entity whose bag holds the goods: the character on the farm,
     *  and the bare `main` in a record a fetch opened. */
    character: Entity;
    /** The goods in the order packed, each good once, and coins. */
    pick: TradeStock;
    /** The send's id, which names its commit and its deposit. */
    id: string;
}

/** The door's core, which the farm's door and the town's fetch share:
 *  checks the pick against the bag and the wallet, sends the load, then
 *  takes it off the farm and writes the trip note. The caller runs it in
 *  one transaction, so the commit that carries the send holds the debit.
 *  Answers why it sent nothing, with nothing written, or null once sent. */
export function packTownLoad(
    writer: Authority,
    { world, player, character, pick, id }: PackTownLoadOptions,
): DoorRefusal | null {
    const load = readDoorLoad(pick.goods, pick.coins);
    if (load.goods.length === 0 && load.coins === 0)
        return DoorRefusal.EmptyLoad;
    if (!holdsLoad(world, character, pick)) return DoorRefusal.GoodsGone;
    const playerId = readPlayerId(player);
    //  The send comes before any write: a page refuses a send after a
    //  write in the same transaction.
    const queued = deliver(
        writer,
        records.player.for(playerId),
        townBags.for(playerId),
        { deposit: farmToTown, id, payload: load },
    );
    if (!queued.isQueued)
        return queued.refusal === DeliveryRefusal.Unsaved
            ? DoorRefusal.Unsaved
            : DoorRefusal.RoadClosed;
    //  A short debit throws, which takes the queued send back with it.
    for (const good of load.goods)
        if (removeItem(writer, character, good) < good.count)
            throw new Error(
                `The farm's bag holds fewer ${good.item} than its load.`,
            );
    if (!spendCoins(writer, findWalletHolder(world, character), load.coins))
        throw new Error("The farm's wallet holds fewer coins than its load.");
    addOrSetTrait(writer, player, TownNoteTrait, {
        id,
        goods: load.goods.map(({ item, count }) => ({ item, count })),
        coins: load.coins,
    });
    return null;
}

/** Sends each press of the door through `packTownLoad`, and starts the
 *  wait for the platform's answer. The page's view presses once the save
 *  status reads saved, while the picker holds the farm still. */
function takeDoorPresses(step: AuthoritativeStep) {
    for (const command of readCommands(step, townDoor.commands.pack)) {
        const { player } = command;
        //  A load still waiting changes on the farm only by coming back,
        //  whose hook clears the note: the town takes it while the player
        //  stands in town, and the next load asks where it stands. A fetch
        //  from town keeps no such guard: each load lands or comes back by
        //  its own id.
        if (player.has(TownNoteTrait) || player.has(TownDoorTrait)) {
            command.refuse(DoorRefusal.OnItsWay);
            continue;
        }
        const character = findCharacter(step.world, player);
        if (!character) {
            command.refuse(DoorRefusal.NoCharacter);
            continue;
        }
        const pick = {
            goods: readPackedGoods(
                command.payload.items,
                command.payload.counts,
            ),
            coins: command.payload.coins,
        };
        const id = `door-${crypto.randomUUID()}`;
        const packed = transact(step, () =>
            packTownLoad(step, {
                world: step.world,
                player,
                character,
                pick,
                id,
            }),
        );
        //  A debit that came up short aborted the send with it.
        const refusal = packed.isApplied ? packed.value : DoorRefusal.GoodsGone;
        if (refusal !== null) {
            command.refuse(refusal);
            continue;
        }
        addOrSetTrait(step, player, TownDoorTrait, {
            id,
            asks: 1,
            unanswered: 1,
            isSettling: false,
            isUnsent: false,
        });
        addOrSetTrait(step, player, TownNoteAskedTrait);
        fetchDepositStatus(step, { deposit: farmToTown, id });
        command.accept();
    }
}

/** Asks again where each door sent stands, at each check the page's view
 *  sends while it waits, and past the asks the door waits for, asks the
 *  platform to settle it, so the wait always ends. */
function checkDoors(step: AuthoritativeStep) {
    for (const command of readCommands(step, townDoor.commands.checkDoor)) {
        const { player } = command;
        const door = readTrait(player, TownDoorTrait);
        command.accept();
        if (!door) {
            //  The load's own read of a note can go unanswered, so the open
            //  picker asks again while it shows the load on its way.
            const note = readTrait(player, TownNoteTrait);
            if (note)
                fetchDepositStatus(step, { deposit: farmToTown, id: note.id });
            continue;
        }
        const options = { deposit: farmToTown, id: door.id };
        const ask = readDoorAsk(door);
        if (ask === DoorAsk.Wait) continue;
        if (ask === DoorAsk.Fetch) fetchDepositStatus(step, options);
        else settleDeposit(step, options);
        addOrSetTrait(step, player, TownDoorTrait, {
            ...door,
            asks: door.asks + 1,
            unanswered: door.unanswered + 1,
            isSettling: ask === DoorAsk.Settle || door.isSettling,
        });
    }
}

/** Reads each answer about the farm's sends. For the door just sent: a
 *  send the platform holds starts the trip, one that came back lands by
 *  its hook, and one a settle closed unsent holds the farm. For a
 *  note found at a load: taken, come back or never sent clears it. A load
 *  still waiting keeps its note. */
function hearDoorStatus(step: AuthoritativeStep) {
    for (const { record } of readEvents(step, DepositStatusFetchedEvent)) {
        if (record.deposit !== farmToTown.name) continue;
        for (const player of readPlayers(step.world)) {
            const door = readTrait(player, TownDoorTrait);
            const note = readTrait(player, TownNoteTrait);
            if (door?.id === record.id) {
                const heard = { ...door, unanswered: door.unanswered - 1 };
                addOrSetTrait(step, player, TownDoorTrait, heard);
                if (record.status !== null)
                    hearDoor(step, player, heard, record.status);
            } else if (
                note?.id === record.id &&
                record.status !== null &&
                record.status !== DepositStatus.Waiting
            )
                removeTrait(step, player, TownNoteTrait);
        }
    }
}

function hearDoor(
    step: AuthoritativeStep,
    player: PlayerEntity,
    door: DeepReadonly<TownDoor>,
    status: DepositStatus,
) {
    switch (status) {
        case DepositStatus.Waiting:
        case DepositStatus.Taken:
        case DepositStatus.TakenInPart:
            removeTrait(step, player, TownDoorTrait);
            startTownTrip(step, player);
            return;
        case DepositStatus.Returned:
            //  Its return hook lands the goods and clears the note.
            removeTrait(step, player, TownDoorTrait);
            return;
        case DepositStatus.NotSent:
            //  Before the settle's answer, the commit may still land.
            if (!door.isSettling || door.unanswered > 0) return;
            //  The page's save still holds the commit that carries the
            //  send, and its next try meets the closed id and loads the
            //  last save, which holds the goods. Goods put back here would
            //  be play that load throws away, so the farm stays held.
            addOrSetTrait(step, player, TownDoorTrait, {
                ...door,
                isUnsent: true,
            });
    }
}

/** Asks once a load where each note found on the farm stands. */
function askNotes(step: AuthoritativeStep) {
    for (const player of readPlayers(step.world)) {
        const note = readTrait(player, TownNoteTrait);
        if (!note || player.has(TownNoteAskedTrait)) continue;
        addOrSetTrait(step, player, TownNoteAskedTrait);
        fetchDepositStatus(step, { deposit: farmToTown, id: note.id });
    }
}

/** Empties each pressed parcel into the bag as far as it fits. */
function takeParcels(step: AuthoritativeStep) {
    for (const command of readCommands(step, townDoor.commands.takeParcel)) {
        const { player } = command;
        const character = findCharacter(step.world, player);
        if (!character) {
            command.refuse(DoorRefusal.NoCharacter);
            continue;
        }
        //  A send the platform never takes loads the save it left, which
        //  would put back what a take moved.
        if (player.has(TownDoorTrait)) {
            command.refuse(DoorRefusal.OnItsWay);
            continue;
        }
        const left: TownBagSlot[] = [];
        for (const { item, count } of readTrait(player, TownParcelTrait)
            ?.goods ?? []) {
            const taken = isFarmItem(item)
                ? addItem(step, character, { item, count })
                : 0;
            if (taken < count) left.push({ item, count: count - taken });
        }
        addOrSetTrait(step, player, TownParcelTrait, { goods: left });
        command.accept();
    }
}

/** The farm's door to town, its note and its parcel, which a page played
 *  alone runs. */
export const townDoor = definePlugin(() => ({
    name: "town-door",
    description:
        "The farm's door to town, which takes the goods and coins a player packs off the farm and sends them to the player's town bag, the farm's note of that load until the town answers, and the parcel that holds goods come home to a full bag.",
    commands: {
        /** Packs goods and coins for the town: the goods in the order
         *  packed, a count beside each, and coins. */
        pack: defineCommand(
            {
                items: list(oneOf(FarmItem), itemOrder.length),
                counts: list(
                    integer(0, itemMaxStack * townBagSlots),
                    itemOrder.length,
                ),
                coins: integer(0, Number.MAX_SAFE_INTEGER),
            },
            { refusals: Object.values(DoorRefusal), perSecond: 2, burst: 4 },
        ),
        /** Asks again where the door just sent stands: the page's view
         *  sends it every 2 seconds while the picker waits. */
        //  ponytail: a paused game played alone steps once for each
        //  command it admits, and a command earns its credit per step, so
        //  past its burst a check would be refused until the hold ends. At the most ticks a second, one step earns one
        //  check. Once a paused page refills credit by its own time, this
        //  goes back to the 2 a second the view sends.
        checkDoor: defineCommand(
            {},
            { perSecond: Math.max(...tickRates), burst: 2 },
        ),
        /** Empties the parcel into the farm's bag as far as it fits. */
        takeParcel: defineCommand(
            {},
            {
                refusals: [DoorRefusal.NoCharacter, DoorRefusal.OnItsWay],
                perSecond: 4,
                burst: 4,
            },
        ),
    },
    systems: [
        defineSystem({
            name: "keepTownDoor",
            phase: Phase.Rules,
            description:
                "Sends each press of the farm's door with the goods off the farm in one commit, starts the trip once the platform holds the send, asks where a note found at a load stands and clears it on the answer, and empties a pressed parcel into the bag.",
            answers: ["pack", "checkDoor", "takeParcel"],
            run: runAlone((step: AuthoritativeStep) => {
                hearDoorStatus(step);
                takeDoorPresses(step);
                checkDoors(step);
                askNotes(step);
                takeParcels(step);
            }),
        }),
    ],
}));
