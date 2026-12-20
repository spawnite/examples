// @vitest-environment node
import { describe, expect, it } from "vitest";
import { FarmItem, itemMaxStack } from "../../src/farm/items";
import {
    holdReturnedGoods,
    homeBatchCoins,
    putBagGoods,
    queueGoodsHome,
    readBagStock,
    readHomeBatch,
    readSendingLine,
    takeLoadIn,
    swapBags,
    takeBagGoods,
    townBagMaxCoins,
    townBagSlots,
    type TownBagRecord,
} from "../../src/town/townBag";
import { TradeRefusal } from "../../src/town/trade";

const emptyBag = (): TownBagRecord => ({
    slots: [],
    coins: 0,
    returning: [],
    returningCoins: 0,
    homeBatches: 0,
});

describe("readBagStock", () => {
    it("adds up an item over its slots, in the bag's order, and skips a good the game no longer knows", () => {
        const stock = readBagStock({
            slots: [
                { item: FarmItem.Wheat, count: itemMaxStack },
                { item: "turnip", count: 4 },
                { item: FarmItem.Egg, count: 2 },
                { item: FarmItem.Wheat, count: 1 },
            ],
            coins: 30,
            returning: [],
            returningCoins: 0,
            homeBatches: 0,
        });
        expect(stock).toEqual({
            goods: [
                { item: FarmItem.Wheat, count: itemMaxStack + 1 },
                { item: FarmItem.Egg, count: 2 },
            ],
            coins: 30,
        });
    });
});

describe("readSendingLine", () => {
    it("names what still waits to go home, and nothing once all of it left", () => {
        expect(readSendingLine(emptyBag())).toBeNull();
        expect(
            readSendingLine({
                ...emptyBag(),
                returning: [
                    { item: FarmItem.Wheat, count: 40 },
                    { item: FarmItem.Egg, count: 1 },
                ],
                returningCoins: 12_000,
            }),
        ).toBe("Still sending home: 41 goods and 12,000 coins");
        expect(
            readSendingLine({
                ...emptyBag(),
                returning: [{ item: FarmItem.Egg, count: 1 }],
            }),
        ).toBe("Still sending home: 1 good");
    });
});

describe("putBagGoods and takeBagGoods", () => {
    it("tops up a stack before it takes a new slot, and refuses what no slot holds", () => {
        const slots = putBagGoods(
            [{ item: FarmItem.Wheat, count: itemMaxStack - 2 }],
            [{ item: FarmItem.Wheat, count: 5 }],
        );
        expect(slots).toEqual([
            { item: FarmItem.Wheat, count: itemMaxStack },
            { item: FarmItem.Wheat, count: 3 },
        ]);
        const full = Array.from({ length: townBagSlots }, () => ({
            item: FarmItem.Stone,
            count: itemMaxStack,
        }));
        expect(
            putBagGoods(full, [{ item: FarmItem.Egg, count: 1 }]),
        ).toBeNull();
    });

    it("takes from the last slots of an item first and refuses more than the bag holds", () => {
        const slots = [
            { item: FarmItem.Wheat, count: itemMaxStack },
            { item: FarmItem.Egg, count: 2 },
            { item: FarmItem.Wheat, count: 4 },
        ];
        expect(
            takeBagGoods(slots, [{ item: FarmItem.Wheat, count: 6 }]),
        ).toEqual([
            { item: FarmItem.Wheat, count: itemMaxStack - 2 },
            { item: FarmItem.Egg, count: 2 },
        ]);
        expect(
            takeBagGoods(slots, [{ item: FarmItem.Egg, count: 3 }]),
        ).toBeNull();
    });
});

describe("swapBags", () => {
    it("moves each offer to the other bag, the goods and coins in the two bags unchanged in sum", () => {
        const ada = {
            ...emptyBag(),
            slots: [{ item: FarmItem.Wheat, count: 5 }],
            coins: 20,
        };
        const bo = {
            ...emptyBag(),
            slots: [{ item: FarmItem.Stone, count: 3 }],
            coins: 7,
        };
        const swapped = swapBags(
            [ada, bo],
            [
                { goods: [{ item: FarmItem.Wheat, count: 4 }], coins: 10 },
                { goods: [{ item: FarmItem.Stone, count: 3 }], coins: 0 },
            ],
        );
        expect(swapped).toEqual({
            bags: [
                {
                    ...ada,
                    slots: [
                        { item: FarmItem.Wheat, count: 1 },
                        { item: FarmItem.Stone, count: 3 },
                    ],
                    coins: 10,
                },
                {
                    ...bo,
                    slots: [{ item: FarmItem.Wheat, count: 4 }],
                    coins: 17,
                },
            ],
        });
    });

    it("refuses an offer past the bag, and a bag with no slot for what it gets, naming the side", () => {
        const ada = {
            ...emptyBag(),
            slots: [{ item: FarmItem.Wheat, count: 5 }],
        };
        const full = {
            ...emptyBag(),
            slots: Array.from({ length: townBagSlots }, () => ({
                item: FarmItem.Stone,
                count: itemMaxStack,
            })),
        };
        expect(
            swapBags(
                [ada, full],
                [
                    { goods: [{ item: FarmItem.Wheat, count: 6 }], coins: 0 },
                    { goods: [], coins: 0 },
                ],
            ),
        ).toEqual({ refusal: TradeRefusal.GoodsGone, side: 0 });
        expect(
            swapBags(
                [ada, full],
                [
                    { goods: [], coins: 1 },
                    { goods: [], coins: 0 },
                ],
            ),
        ).toEqual({ refusal: TradeRefusal.CoinsGone, side: 0 });
        expect(
            swapBags(
                [ada, full],
                [
                    { goods: [{ item: FarmItem.Wheat, count: 1 }], coins: 0 },
                    { goods: [], coins: 0 },
                ],
            ),
        ).toEqual({ refusal: TradeRefusal.BagFull, side: 1 });
    });

    it("refuses coins past the most a bag keeps, counting what the bag gives away", () => {
        const rich = { ...emptyBag(), coins: townBagMaxCoins - 1 };
        const bo = { ...emptyBag(), coins: 5 };
        const swap = (richGives: number, boGives: number) =>
            swapBags(
                [rich, bo],
                [
                    { goods: [], coins: richGives },
                    { goods: [], coins: boGives },
                ],
            );
        expect(swap(0, 1)).toMatchObject({
            bags: [{ coins: townBagMaxCoins }, { coins: 4 }],
        });
        expect(swap(0, 2)).toEqual({ refusal: TradeRefusal.BagFull, side: 0 });
        expect(swap(3, 4)).toMatchObject({
            bags: [{ coins: townBagMaxCoins }, { coins: 4 }],
        });
    });
});

/** A bag whose every slot holds a full stack of stone but `open`. */
function bagWithOpenSlots(open: number): TownBagRecord {
    return {
        ...emptyBag(),
        slots: Array.from({ length: townBagSlots - open }, () => ({
            item: FarmItem.Stone,
            count: itemMaxStack,
        })),
    };
}

/** Every good and coin `bag` holds, in its slots and on its way home. */
function countHeld(bag: TownBagRecord) {
    const goods = new Map<string, number>();
    for (const { item, count } of [...bag.slots, ...bag.returning])
        goods.set(item, (goods.get(item) ?? 0) + count);
    return { goods, coins: bag.coins + bag.returningCoins };
}

describe("takeLoadIn", () => {
    it("takes a load whole where it fits, coins last", () => {
        const { bag, taken, isPartial } = takeLoadIn(emptyBag(), {
            goods: [
                { item: FarmItem.Wheat, count: 400 },
                { item: FarmItem.Egg, count: 12 },
            ],
            coins: 70,
        });
        expect(isPartial).toBe(false);
        expect(taken).toEqual({
            goods: [
                { item: FarmItem.Wheat, count: 400 },
                { item: FarmItem.Egg, count: 12 },
            ],
            coins: 70,
        });
        expect(bag.slots).toEqual([
            { item: FarmItem.Wheat, count: 400 },
            { item: FarmItem.Egg, count: 12 },
        ]);
        expect(bag.coins).toBe(70);
        expect(bag.returning).toEqual([]);
    });

    it("splits the first good that does not fit, holds it and every later good as returning, and takes the coins", () => {
        const start: TownBagRecord = {
            ...bagWithOpenSlots(0),
            slots: [
                ...bagWithOpenSlots(1).slots,
                { item: FarmItem.Wheat, count: itemMaxStack - 400 },
            ],
        };
        const { bag, taken, isPartial } = takeLoadIn(start, {
            goods: [
                { item: FarmItem.Wheat, count: itemMaxStack },
                { item: FarmItem.Egg, count: 3 },
            ],
            coins: 20,
        });
        expect(isPartial).toBe(true);
        expect(taken).toEqual({
            goods: [{ item: FarmItem.Wheat, count: 400 }],
            coins: 20,
        });
        expect(bag.returning).toEqual([
            { item: FarmItem.Wheat, count: itemMaxStack - 400 },
            { item: FarmItem.Egg, count: 3 },
        ]);
        expect(bag.returningCoins).toBe(0);
        expect(bag.coins).toBe(20);
        //  Nothing lost or made: the bag holds what it held and the load.
        const before = countHeld(start);
        const after = countHeld(bag);
        expect(after.goods.get(FarmItem.Wheat)).toBe(
            (before.goods.get(FarmItem.Wheat) ?? 0) + itemMaxStack,
        );
        expect(after.goods.get(FarmItem.Egg)).toBe(3);
        expect(after.coins).toBe(20);
    });

    it("adds a load's goods to what already waits to go home, one count per good", () => {
        const { bag } = takeLoadIn(
            {
                ...bagWithOpenSlots(0),
                returning: [{ item: FarmItem.Egg, count: 5 }],
            },
            { goods: [{ item: FarmItem.Egg, count: 2 }], coins: 0 },
        );
        expect(bag.returning).toEqual([{ item: FarmItem.Egg, count: 7 }]);
    });

    it("throws for coins past the most a bag keeps, so the whole load goes home", () => {
        expect(() =>
            takeLoadIn(
                {
                    ...emptyBag(),
                    coins: townBagMaxCoins,
                    returningCoins: 1,
                },
                { goods: [], coins: townBagMaxCoins },
            ),
        ).toThrow(/coins/);
    });
});

describe("holdReturnedGoods", () => {
    it("merges a trip home that came back into what waits to go home", () => {
        const bag = holdReturnedGoods(
            {
                ...emptyBag(),
                returning: [{ item: FarmItem.Wheat, count: 10 }],
                returningCoins: 4,
            },
            {
                goods: [
                    { item: FarmItem.Wheat, count: 999 },
                    { item: FarmItem.Pear, count: 2 },
                ],
                coins: 3000,
            },
        );
        expect(bag.returning).toEqual([
            { item: FarmItem.Wheat, count: 1009 },
            { item: FarmItem.Pear, count: 2 },
        ]);
        expect(bag.returningCoins).toBe(3004);
    });

    it("leaves coins past a safe sum in the bag's own coins", () => {
        const bag = holdReturnedGoods(
            { ...emptyBag(), returningCoins: townBagMaxCoins },
            { goods: [], coins: 9 },
        );
        expect(bag.returningCoins).toBe(townBagMaxCoins);
        expect(bag.coins).toBe(9);
    });
});

describe("queueGoodsHome", () => {
    it("moves goods and coins out of the slots into what waits to go home", () => {
        const bag = queueGoodsHome(
            {
                ...emptyBag(),
                slots: [{ item: FarmItem.Wheat, count: 50 }],
                coins: 100,
            },
            { goods: [{ item: FarmItem.Wheat, count: 20 }], coins: 30 },
        );
        expect(bag).toMatchObject({
            slots: [{ item: FarmItem.Wheat, count: 30 }],
            coins: 70,
            returning: [{ item: FarmItem.Wheat, count: 20 }],
            returningCoins: 30,
        });
    });

    it("refuses more than the bag holds", () => {
        expect(
            queueGoodsHome(emptyBag(), {
                goods: [{ item: FarmItem.Wheat, count: 1 }],
                coins: 0,
            }),
        ).toBeNull();
        expect(queueGoodsHome(emptyBag(), { goods: [], coins: 1 })).toBeNull();
    });
});

describe("readHomeBatch", () => {
    it("sends at most a stack of each good and a batch of coins, and counts the batch", () => {
        const batch = readHomeBatch(
            {
                ...emptyBag(),
                returning: [
                    { item: FarmItem.Wheat, count: itemMaxStack + 5 },
                    { item: FarmItem.Egg, count: 3 },
                ],
                returningCoins: homeBatchCoins + 1,
                homeBatches: 2,
            },
            "player-1",
        );
        expect(batch?.id).toBe("home-player-1-2");
        expect(batch?.load).toEqual({
            goods: [
                { item: FarmItem.Wheat, count: itemMaxStack },
                { item: FarmItem.Egg, count: 3 },
            ],
            coins: homeBatchCoins,
        });
        expect(batch?.bag).toMatchObject({
            returning: [{ item: FarmItem.Wheat, count: 5 }],
            returningCoins: 1,
            homeBatches: 3,
        });
    });

    it("sends nothing while nothing waits", () => {
        expect(readHomeBatch(emptyBag(), "player-1")).toBeNull();
    });
});
