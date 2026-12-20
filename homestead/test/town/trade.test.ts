// @vitest-environment node
import { describe, expect, it } from "vitest";
import { FarmItem } from "../../src/farm/items";
import {
    changeOffer,
    fitOffer,
    isOfferLocked,
    offerGood,
    readBagLeft,
    setOfferCoins,
    TradeSide,
    takeGoodBack,
    type TradeStock,
} from "../../src/town/trade";

const bag: TradeStock = {
    goods: [
        { item: FarmItem.Wheat, count: 40 },
        { item: FarmItem.Egg, count: 6 },
    ],
    coins: 25,
};
const empty: TradeStock = { goods: [], coins: 0 };

describe("fitOffer", () => {
    it("takes an offer down to what a shrunk bag holds, and drops a good it no longer has", () => {
        const shrunk: TradeStock = {
            goods: [{ item: FarmItem.Wheat, count: 10 }],
            coins: 5,
        };
        const offer: TradeStock = {
            goods: [
                { item: FarmItem.Wheat, count: 30 },
                { item: FarmItem.Egg, count: 6 },
            ],
            coins: 20,
        };
        expect(fitOffer(shrunk, offer)).toEqual({
            goods: [{ item: FarmItem.Wheat, count: 10 }],
            coins: 5,
        });
    });

    it("keeps the same offer where the bag still holds it", () => {
        const offer: TradeStock = {
            goods: [{ item: FarmItem.Egg, count: 6 }],
            coins: 25,
        };
        expect(fitOffer(bag, offer)).toBe(offer);
    });
});

describe("offerGood", () => {
    it("offers the whole stack the bag has left", () => {
        const offer = offerGood(bag, empty, FarmItem.Wheat);
        expect(offer.goods).toEqual([{ item: FarmItem.Wheat, count: 40 }]);
        expect(readBagLeft(bag, offer).goods).toEqual([
            { item: FarmItem.Egg, count: 6 },
        ]);
    });

    it("adds one more, up to what the bag holds", () => {
        let offer = offerGood(bag, empty, FarmItem.Egg, 5);
        offer = offerGood(bag, offer, FarmItem.Egg, 1);
        expect(offer.goods).toEqual([{ item: FarmItem.Egg, count: 6 }]);
        expect(offerGood(bag, offer, FarmItem.Egg, 1)).toBe(offer);
    });

    it("offers nothing the bag lacks", () => {
        expect(offerGood(bag, empty, FarmItem.Ruby)).toBe(empty);
    });
});

describe("takeGoodBack", () => {
    it("takes the whole stack back to the bag", () => {
        const offer = offerGood(bag, empty, FarmItem.Wheat);
        expect(takeGoodBack(offer, FarmItem.Wheat).goods).toEqual([]);
    });

    it("takes one back, and the slot goes at none", () => {
        let offer = offerGood(bag, empty, FarmItem.Egg, 2);
        offer = takeGoodBack(offer, FarmItem.Egg, 1);
        expect(offer.goods).toEqual([{ item: FarmItem.Egg, count: 1 }]);
        expect(takeGoodBack(offer, FarmItem.Egg, 1).goods).toEqual([]);
    });
});

describe("setOfferCoins", () => {
    it("keeps the coins from none to what the bag holds", () => {
        expect(setOfferCoins(bag, empty, -1).coins).toBe(0);
        expect(setOfferCoins(bag, empty, 10).coins).toBe(10);
        expect(setOfferCoins(bag, empty, 26).coins).toBe(25);
        expect(readBagLeft(bag, setOfferCoins(bag, empty, 10)).coins).toBe(15);
    });
});

describe("changeOffer", () => {
    const offer = offerGood(bag, empty, FarmItem.Egg);

    it("clears both readies when the side not ready changes its offer", () => {
        const yoursReady = {
            yours: empty,
            theirs: empty,
            isYourReady: true,
            isTheirReady: false,
        };
        const trade = changeOffer(yoursReady, TradeSide.Theirs, offer);
        expect(trade.theirs).toBe(offer);
        expect(trade.isYourReady).toBe(false);
        expect(trade.isTheirReady).toBe(false);
    });

    it("refuses a change from a ready side", () => {
        const bothReady = {
            yours: empty,
            theirs: empty,
            isYourReady: true,
            isTheirReady: true,
        };
        for (const side of [TradeSide.Yours, TradeSide.Theirs]) {
            expect(isOfferLocked(bothReady, side)).toBe(true);
            expect(changeOffer(bothReady, side, offer)).toBe(bothReady);
        }
    });

    it("keeps both readies for an offer that did not change", () => {
        const theirsReady = {
            yours: empty,
            theirs: empty,
            isYourReady: false,
            isTheirReady: true,
        };
        expect(changeOffer(theirsReady, TradeSide.Yours, empty)).toBe(
            theirsReady,
        );
    });
});
