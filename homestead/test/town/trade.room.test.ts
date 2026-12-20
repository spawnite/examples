// @vitest-environment node
import { afterEach, expect, it } from "vitest";
import {
    CommandStatus,
    findKeyEntity,
    isDevelopmentWorld,
    KeyedSaveState,
    readControlled,
    readKeyedSaveState,
    readPlayerId,
    readTrait,
    sendCommand,
    setTrait,
    type Entity,
} from "@spawnite/engine/core";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test runs a room, as the room's testing entry serves it
import {
    startTestRoom,
    type TestPage,
    type TestRoom,
} from "@spawnite/room/testing";
import { FarmItem, itemMaxStack, itemOrder } from "../../src/farm/items";
import { game } from "../../src/game";
import { products } from "../../src/products";
import { FarmOrTown } from "../../src/scenes/FarmOrTown";
import { outOfSeasonSeconds } from "../seasonHold";
import { TradeRefusal } from "../../src/town/trade";
import {
    findOwnTrade,
    readOwnTrade,
    TradeStage,
    TradeTrait,
    trades,
} from "../../src/town/trade.plugin";
import {
    readOwnBag,
    TownBagStatus,
    TownBagStatusTrait,
    TownTraderTrait,
    TownBagTrait,
    townBags,
    townBagSlots,
    type TownBagRecord,
} from "../../src/town/townBag";
import { stockTownBag, town } from "../../src/town/town.plugin";

//  Players in one town trade from their town bags, each a key the room
//  holds. After each trade, every good and coin either player started with
//  is still in one of the two bags.

let room: TestRoom | undefined;
afterEach(async () => {
    await room?.close();
    room = undefined;
});

/** `page`'s character on the room. */
function readCharacter(opened: TestRoom, page: TestPage): Entity {
    const [character] = readControlled(opened.world, page.player);
    if (!character) throw new Error(`${page.name} has no character.`);
    return character;
}

/** `entity` as `page` holds it, which its commands name. */
function requirePageEntity(page: TestPage, entity: Entity): Entity {
    const held = page.findPageEntity(entity);
    if (!held) throw new Error(`${page.name}'s page holds no such entity.`);
    return held;
}

/** Where `page`'s town bag stands, on the room. */
const readBagStatus = (page: TestPage) =>
    readTrait(page.player, TownBagStatusTrait)?.status;

/** `page`'s town bag's key entity on the room, or null. */
const findBag = (opened: TestRoom, page: TestPage) =>
    findKeyEntity(opened.world, townBags.for(readPlayerId(page.player)));

/** `page`'s town bag on the room. */
function readBag(opened: TestRoom, page: TestPage): TownBagRecord {
    const bag = findBag(opened, page);
    const record = bag && readTrait(bag, TownBagTrait);
    if (!record) throw new Error(`${page.name}'s town bag is not open.`);
    return {
        slots: record.slots.map((slot) => ({ ...slot })),
        coins: record.coins,
        returning: [...record.returning],
        returningCoins: record.returningCoins,
        homeBatches: record.homeBatches,
    };
}

/** Each of `items`' count over `pages`' bags, and their coins. */
function readTotals(opened: TestRoom, pages: readonly TestPage[]) {
    const totals = { wheat: 0, stone: 0, coins: 0 };
    for (const page of pages) {
        const bag = readBag(opened, page);
        for (const slot of bag.slots) {
            if (slot.item === FarmItem.Wheat) totals.wheat += slot.count;
            if (slot.item === FarmItem.Stone) totals.stone += slot.count;
        }
        totals.coins += bag.coins;
    }
    return totals;
}

/** An offer's counts, in `itemOrder`'s order. */
const countsOf = (goods: Partial<Record<FarmItem, number>>) =>
    itemOrder.map((item) => goods[item] ?? 0);

/** The trade `page`'s page holds, which each trade command names. */
function requirePageTrade(page: TestPage): Entity {
    const trade = findOwnTrade(page.world);
    if (!trade) throw new Error(`${page.name}'s page holds no trade.`);
    return trade;
}

const answer = (page: TestPage, accept: boolean) =>
    sendCommand(page.world, trades.commands.answer, {
        trade: requirePageTrade(page),
        accept,
    });

const offer = (
    page: TestPage,
    goods: Partial<Record<FarmItem, number>>,
    coins = 0,
) =>
    sendCommand(page.world, trades.commands.offer, {
        trade: requirePageTrade(page),
        counts: countsOf(goods),
        coins,
    });

/** `page` marks the offers ready as its page shows them, or at
 *  `revision`. */
const ready = (
    page: TestPage,
    revision = readOwnTrade(page.world)?.revision ?? 0,
) =>
    sendCommand(page.world, trades.commands.ready, {
        trade: requirePageTrade(page),
        revision,
        isReady: true,
    });

/** `page` sends goods and coins from its town bag to its farm. */
const sendHome = (
    page: TestPage,
    goods: Partial<Record<FarmItem, number>>,
    coins: number,
) =>
    sendCommand(page.world, town.commands.sendHome, {
        counts: countsOf(goods),
        coins,
    });

const cancel = (page: TestPage) =>
    sendCommand(page.world, trades.commands.cancel, {
        trade: requirePageTrade(page),
    });

/** Plays until each of `pages` shows the room's trade as it stands. */
async function syncTrade(opened: TestRoom, pages: readonly TestPage[]) {
    await opened.playUntil(() => {
        const trade = findOwnTrade(opened.world);
        const record = trade && readTrait(trade, TradeTrait);
        return pages.every((page) => {
            const shown = readOwnTrade(page.world);
            return (
                shown?.revision === record?.revision &&
                shown?.stage === record?.stage
            );
        });
    });
}

/** Ada asks Bo, and Bo takes the trade. */
async function openTrade(opened: TestRoom, ada: TestPage, bo: TestPage) {
    const asked = await opened.playUntil(
        sendCommand(ada.world, trades.commands.ask, {
            character: requirePageEntity(ada, readCharacter(opened, bo)),
        }),
    );
    expect(asked.status).toBe(CommandStatus.Accepted);
    await opened.playUntil(
        () => readOwnTrade(bo.world)?.stage === TradeStage.Asked,
    );
    const answered = await opened.playUntil(answer(bo, true));
    expect(answered.status).toBe(CommandStatus.Accepted);
    await syncTrade(opened, [ada, bo]);
}

/** Starts a town with Ada, Bo and Gil, a guest, each bag open but Gil's,
 *  Ada's holding 5 wheat and 20 coins and Bo's 3 stone and 7 coins. */
async function openTown() {
    room = await startTestRoom({
        game,
        unixSeconds: outOfSeasonSeconds,
        scene: FarmOrTown,
        products,
        saves: true,
    });
    const opened = room;
    //  Links with no jitter, Ada's shorter, so what Ada and Bo send in
    //  one turn reaches the room in that order.
    const [ada, bo, gil] = await opened.joinPages([
        { name: "Ada", link: { latencyMilliseconds: 50 } },
        { name: "Bo", link: { latencyMilliseconds: 100 } },
        { name: "Gil", guest: true },
    ]);
    await opened.playUntil(
        () => findBag(opened, ada) !== null && findBag(opened, bo) !== null,
    );
    await opened.runAuthoritativeSystem((step) => {
        setTrait(step, findBag(opened, ada)!, TownBagTrait, {
            slots: [{ item: FarmItem.Wheat, count: 5 }],
            coins: 20,
            returning: [],
            returningCoins: 0,
            homeBatches: 0,
        });
        setTrait(step, findBag(opened, bo)!, TownBagTrait, {
            slots: [{ item: FarmItem.Stone, count: 3 }],
            coins: 7,
            returning: [],
            returningCoins: 0,
            homeBatches: 0,
        });
    });
    await opened.play(1);
    return { opened, ada, bo, gil };
}

const startTotal = { wheat: 5, stone: 3, coins: 27 };

it(
    "opens a town bag for each signed-in player and none for a guest, and refuses a trade with a guest either way",
    { timeout: 180_000 },
    async () => {
        const { opened, ada, bo, gil } = await openTown();
        expect(readBagStatus(ada)).toBe(TownBagStatus.Open);
        expect(readBagStatus(gil)).toBe(TownBagStatus.Guest);
        expect(findBag(opened, gil)).toBeNull();

        //  Each page holds its own bag, and none of the other's.
        expect(readOwnBag(ada.world)?.coins).toBe(20);
        expect(readOwnBag(bo.world)?.coins).toBe(7);
        expect(readOwnBag(gil.world)).toBeNull();
        //  Every page reads whether each player can trade, so no page
        //  offers a Trade button on a guest, and no page but the guest's
        //  own reads that the player is a guest.
        const gilOnAda = requirePageEntity(ada, gil.player);
        expect(readTrait(gilOnAda, TownTraderTrait)?.canTrade).toBe(false);
        expect(readTrait(gilOnAda, TownBagStatusTrait)).toBeUndefined();
        expect(
            readTrait(requirePageEntity(gil, ada.player), TownTraderTrait)
                ?.canTrade,
        ).toBe(true);

        const askGil = await opened.playUntil(
            sendCommand(ada.world, trades.commands.ask, {
                character: requirePageEntity(ada, readCharacter(opened, gil)),
            }),
        );
        //  The asker learns only that the player cannot trade, never why.
        expect(askGil).toMatchObject({
            status: CommandStatus.Refused,
            reason: TradeRefusal.Unavailable,
        });
        const gilAsks = await opened.playUntil(
            sendCommand(gil.world, trades.commands.ask, {
                character: requirePageEntity(gil, readCharacter(opened, ada)),
            }),
        );
        expect(gilAsks).toMatchObject({
            status: CommandStatus.Refused,
            reason: TradeRefusal.Guest,
        });
        expect(readOwnTrade(ada.world)).toBeNull();
    },
);

it(
    "swaps two offers between the bags once both are ready, with a ready offer locked and a change clearing both readies",
    { timeout: 180_000 },
    async () => {
        const { opened, ada, bo } = await openTown();
        await openTrade(opened, ada, bo);

        const adaOffer = await opened.playUntil(
            offer(ada, { [FarmItem.Wheat]: 5 }, 2),
        );
        expect(adaOffer.status).toBe(CommandStatus.Accepted);
        //  An offer past the bag is refused.
        const tooMuch = await opened.playUntil(
            offer(bo, { [FarmItem.Stone]: 4 }),
        );
        expect(tooMuch).toMatchObject({
            status: CommandStatus.Refused,
            reason: TradeRefusal.GoodsGone,
        });
        await opened.playUntil(offer(bo, { [FarmItem.Stone]: 3 }, 7));
        await syncTrade(opened, [ada, bo]);

        //  Ada is ready, so her offer is locked until she takes it back.
        await opened.playUntil(ready(ada));
        const locked = await opened.playUntil(
            offer(ada, { [FarmItem.Wheat]: 4 }),
        );
        expect(locked).toMatchObject({
            status: CommandStatus.Refused,
            reason: TradeRefusal.Locked,
        });

        //  Bo, not ready, changes his offer: both readies clear.
        await opened.playUntil(offer(bo, { [FarmItem.Stone]: 3 }, 6));
        await syncTrade(opened, [ada, bo]);
        expect(readOwnTrade(ada.world)?.sides[0]?.isReady).toBe(false);
        expect(readBag(opened, ada).coins).toBe(20);

        for (const page of [ada, bo]) await opened.playUntil(ready(page));
        await opened.playUntil(
            () => readOwnTrade(ada.world)?.stage === TradeStage.Done,
        );
        expect(readBag(opened, ada)).toEqual({
            slots: [{ item: FarmItem.Stone, count: 3 }],
            coins: 24,
            returning: [],
            returningCoins: 0,
            homeBatches: 0,
        });
        expect(readBag(opened, bo)).toEqual({
            slots: [{ item: FarmItem.Wheat, count: 5 }],
            coins: 3,
            returning: [],
            returningCoins: 0,
            homeBatches: 0,
        });
        expect(readTotals(opened, [ada, bo])).toEqual(startTotal);
    },
);

it(
    "keeps an offer within the bag after its player sends goods home, and clears both readies only where the offer changed",
    { timeout: 180_000 },
    async () => {
        const { opened, ada, bo } = await openTown();
        await openTrade(opened, ada, bo);
        await opened.playUntil(offer(ada, { [FarmItem.Wheat]: 3 }, 15));
        await syncTrade(opened, [ada, bo]);
        await opened.playUntil(ready(ada));

        //  The bag still holds the whole offer, so it stays ready.
        const offeredAt = readOwnTrade(opened.world)!.revision;
        const spare = await opened.playUntil(
            sendHome(ada, { [FarmItem.Wheat]: 1 }, 5),
        );
        expect(spare.status).toBe(CommandStatus.Accepted);
        expect(readOwnTrade(opened.world)).toMatchObject({
            revision: offeredAt,
            sides: [{ coins: 15, isReady: true }, { isReady: false }],
        });

        const short = await opened.playUntil(
            sendHome(ada, { [FarmItem.Wheat]: 2 }, 11),
        );
        expect(short.status).toBe(CommandStatus.Accepted);
        expect(readOwnTrade(opened.world)).toMatchObject({
            stage: TradeStage.Open,
            revision: offeredAt + 1,
            sides: [
                {
                    counts: countsOf({ [FarmItem.Wheat]: 2 }),
                    coins: 4,
                    isReady: false,
                },
                { isReady: false },
            ],
        });

        //  The offer as it now stands swaps.
        await syncTrade(opened, [ada, bo]);
        for (const page of [ada, bo]) await opened.playUntil(ready(page));
        await opened.playUntil(
            () => readOwnTrade(ada.world)?.stage === TradeStage.Done,
        );
        expect(readBag(opened, ada)).toMatchObject({ slots: [], coins: 0 });
        expect(readBag(opened, bo).coins).toBe(11);
    },
);

it(
    "refuses a Ready sent before the offers changed, and lets a Cancel sent before the last Ready end the trade",
    { timeout: 180_000 },
    async () => {
        const { opened, ada, bo } = await openTown();
        const startTotal = readTotals(opened, [ada, bo]);
        await openTrade(opened, ada, bo);
        await opened.playUntil(offer(ada, { [FarmItem.Wheat]: 5 }));
        await opened.playUntil(offer(bo, {}, 7));
        await syncTrade(opened, [ada, bo]);

        //  Ada saw 7 coins, but Bo's change to 1 reaches the room first.
        const seen = readOwnTrade(ada.world)?.revision ?? 0;
        await opened.playUntil(offer(bo, {}, 1));
        const stale = await opened.playUntil(ready(ada, seen));
        expect(stale).toMatchObject({
            status: CommandStatus.Refused,
            reason: TradeRefusal.Changed,
        });
        await syncTrade(opened, [ada, bo]);
        expect(readOwnTrade(ada.world)?.sides[0]?.isReady).toBe(false);

        //  Ada readies the terms on Ada's window, then cancels, and Bo readies at
        //  once. The room's step waits until both have arrived, so one step
        //  admits the Cancel and then the Ready, and the Ready meets an
        //  ended trade rather than swapping the bags.
        await opened.playUntil(ready(ada));
        await syncTrade(opened, [ada, bo]);
        const cancelled = cancel(ada);
        const late = ready(bo);
        opened.stall(0.5);
        const [cancelResult, lateResult] = await opened.playUntil(
            Promise.all([cancelled, late]),
        );
        expect(cancelResult.status).toBe(CommandStatus.Accepted);
        expect(lateResult).toMatchObject({
            status: CommandStatus.Refused,
            reason: TradeRefusal.NoTrade,
        });
        await syncTrade(opened, [ada, bo]);
        expect(readOwnTrade(ada.world)).toMatchObject({
            stage: TradeStage.Ended,
            refusal: TradeRefusal.Cancelled,
        });
        expect(readTotals(opened, [ada, bo])).toEqual(startTotal);
        expect(readBag(opened, ada).coins).toBe(20);
    },
);

it(
    "takes an offer of one good over two slots, and refuses a swap a full bag cannot hold with both bags kept and both readies cleared",
    { timeout: 180_000 },
    async () => {
        const { opened, ada, bo } = await openTown();
        //  Ada's bag: wheat over two slots, and stone in every other.
        const fullBag: TownBagRecord = {
            slots: [
                { item: FarmItem.Wheat, count: itemMaxStack },
                { item: FarmItem.Wheat, count: 1 },
                ...Array.from({ length: townBagSlots - 2 }, () => ({
                    item: FarmItem.Stone,
                    count: itemMaxStack,
                })),
            ],
            coins: 20,
            returning: [],
            returningCoins: 0,
            homeBatches: 0,
        };
        await opened.runAuthoritativeSystem((step) => {
            setTrait(step, findBag(opened, ada)!, TownBagTrait, fullBag);
            setTrait(step, findBag(opened, bo)!, TownBagTrait, {
                slots: [{ item: FarmItem.Egg, count: 3 }],
                coins: 7,
                returning: [],
                returningCoins: 0,
                homeBatches: 0,
            });
        });
        await openTrade(opened, ada, bo);
        const both = await opened.playUntil(
            offer(ada, { [FarmItem.Wheat]: itemMaxStack + 1 }),
        );
        expect(both.status).toBe(CommandStatus.Accepted);

        //  With no wheat offered, Ada's bag keeps every slot full, so
        //  Bo's egg has nowhere to go.
        await opened.playUntil(offer(ada, {}, 2));
        await opened.playUntil(offer(bo, { [FarmItem.Egg]: 1 }, 3));
        await syncTrade(opened, [ada, bo]);
        for (const page of [ada, bo]) await opened.playUntil(ready(page));
        await syncTrade(opened, [ada, bo]);
        expect(readOwnTrade(ada.world)).toMatchObject({
            stage: TradeStage.Open,
            refusal: TradeRefusal.BagFull,
            refusedPlayer: readPlayerId(ada.player),
            sides: [{ isReady: false }, { isReady: false }],
        });

        //  Both press Ready again before either page hears of the other:
        //  the same refusal reads as a new one, by its revision.
        const refusedAt = readOwnTrade(ada.world)!.revision;
        await opened.playUntil(Promise.all([ready(ada), ready(bo)]));
        await syncTrade(opened, [ada, bo]);
        expect(readOwnTrade(ada.world)).toMatchObject({
            refusal: TradeRefusal.BagFull,
            revision: refusedAt + 1,
        });
        expect(readBag(opened, ada)).toEqual(fullBag);
        expect(readBag(opened, bo)).toEqual({
            slots: [{ item: FarmItem.Egg, count: 3 }],
            coins: 7,
            returning: [],
            returningCoins: 0,
            homeBatches: 0,
        });
    },
);

it(
    "ends a trade when a trader leaves, and closes the leaver's bag",
    { timeout: 180_000 },
    async () => {
        const { opened, ada, bo } = await openTown();
        await openTrade(opened, ada, bo);
        await opened.playUntil(offer(ada, { [FarmItem.Wheat]: 2 }, 5));
        const boHandle = townBags.for(readPlayerId(bo.player));
        await bo.leave();
        await opened.playUntil(
            () => readOwnTrade(ada.world)?.stage === TradeStage.Ended,
        );
        expect(readOwnTrade(ada.world)?.refusal).toBe(TradeRefusal.TraderLeft);
        await opened.playUntil(
            () =>
                readKeyedSaveState(opened.world, boHandle) ===
                KeyedSaveState.Closed,
        );
        //  Nothing moved.
        expect(readBag(opened, ada)).toEqual({
            slots: [{ item: FarmItem.Wheat, count: 5 }],
            coins: 20,
            returning: [],
            returningCoins: 0,
            homeBatches: 0,
        });
    },
);

//  A test room's pages join as bots, which a creator command refuses, so
//  the stock command's rule is called on the room here.
it(
    "stocks a town bag for a playtest in a development room",
    { timeout: 180_000 },
    async () => {
        const { opened, ada } = await openTown();
        expect(isDevelopmentWorld(opened.world)).toBe(true);
        const refusal = await opened.runAuthoritativeSystem((step) =>
            stockTownBag(step, ada.player),
        );
        expect(refusal).toBeNull();
        expect(readBag(opened, ada).slots).toHaveLength(itemOrder.length - 1);
        expect(readBag(opened, ada).coins).toBe(520);
    },
);
