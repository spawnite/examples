import type { FarmItem } from "../farm/items";

//  The trade window's rules, apart from the room: what a move between the
//  bag and an offer leaves, the coins' bounds, and a change clearing both
//  readies, as Steam's and Roblox's trade windows clear a confirm when
//  either side's offer moves. The room's trade takes the same rules.

/** One good and how many of it. */
export interface TradeGood {
    item: FarmItem;
    count: number;
}

/** Goods and coins: a bag's, or what one side of a trade offers. */
export interface TradeStock {
    goods: readonly TradeGood[];
    coins: number;
}

/** The two sides of a trade, as the player sees them. */
export enum TradeSide {
    Yours = "yours",
    Theirs = "theirs",
}

/** Both offers and whether each side has marked them ready. */
export interface TradeOffers {
    yours: TradeStock;
    theirs: TradeStock;
    isYourReady: boolean;
    isTheirReady: boolean;
}

/** How many of `item` `stock` holds. */
export const readGoodCount = (stock: TradeStock, item: FarmItem) =>
    stock.goods.find((good) => good.item === item)?.count ?? 0;

/** `stock` with `item` at `count`, in its place, last where it is new,
 *  and gone at none. */
function withGoodCount(stock: TradeStock, item: FarmItem, count: number) {
    const isHeld = stock.goods.some((good) => good.item === item);
    const goods = isHeld
        ? stock.goods.map((good) =>
              good.item === item ? { item, count } : good,
          )
        : [...stock.goods, { item, count }];
    return { ...stock, goods: goods.filter((good) => good.count > 0) };
}

/** What the bag holds that `offer` does not take, in the bag's order. */
export function readBagLeft(bag: TradeStock, offer: TradeStock): TradeStock {
    return {
        goods: bag.goods
            .map(({ item, count }) => ({
                item,
                count: count - readGoodCount(offer, item),
            }))
            .filter((good) => good.count > 0),
        coins: bag.coins - offer.coins,
    };
}

/** `offer` within what `bag` holds now, each good and the coins taken
 *  down to the bag's; the same offer where the bag still holds it. */
export function fitOffer(bag: TradeStock, offer: TradeStock): TradeStock {
    const goods = offer.goods
        .map(({ item, count }) => ({
            item,
            count: Math.min(count, readGoodCount(bag, item)),
        }))
        .filter((good) => good.count > 0);
    const coins = Math.min(offer.coins, bag.coins);
    const isSame =
        coins === offer.coins &&
        goods.length === offer.goods.length &&
        goods.every((good, index) => good.count === offer.goods[index]?.count);
    return isSame ? offer : { goods, coins };
}

/** `offer` with `count` more of `item`, as many as the bag has left at
 *  most, the whole of it by default; the same offer where none is left. */
export function offerGood(
    bag: TradeStock,
    offer: TradeStock,
    item: FarmItem,
    count = Infinity,
): TradeStock {
    const left = readGoodCount(bag, item) - readGoodCount(offer, item);
    const added = Math.min(count, left);
    if (added <= 0) return offer;
    return withGoodCount(offer, item, readGoodCount(offer, item) + added);
}

/** `offer` with `count` fewer of `item`, back in the bag, the whole of it
 *  by default. */
export function takeGoodBack(
    offer: TradeStock,
    item: FarmItem,
    count = Infinity,
): TradeStock {
    const offered = readGoodCount(offer, item);
    if (offered === 0) return offer;
    return withGoodCount(offer, item, Math.max(0, offered - count));
}

/** `offer` with `coins` whole coins, from none to what the bag holds. */
export function setOfferCoins(
    bag: TradeStock,
    offer: TradeStock,
    coins: number,
): TradeStock {
    const kept = Math.min(Math.max(0, Math.floor(coins)), bag.coins);
    return kept === offer.coins ? offer : { ...offer, coins: kept };
}

/** How a trade ended. */
export enum TradeOutcome {
    /** Both players were ready, and the goods and coins changed hands. */
    Done = "done",
    /** The other player cancelled or left. */
    Cancelled = "cancelled",
}

/** Whether `side` is ready, which locks its offer until it takes the
 *  ready back, so nobody pulls a good after the other side agreed. */
export const isOfferLocked = (trade: TradeOffers, side: TradeSide) =>
    side === TradeSide.Yours ? trade.isYourReady : trade.isTheirReady;

/** `trade` with `side`'s offer now `offer`. A change clears both readies,
 *  so nobody is ready for a deal that is no longer on the table. A change
 *  from a ready side is refused: the same `trade` comes back. */
export function changeOffer(
    trade: TradeOffers,
    side: TradeSide,
    offer: TradeStock,
): TradeOffers {
    if (trade[side] === offer || isOfferLocked(trade, side)) return trade;
    return { ...trade, [side]: offer, isYourReady: false, isTheirReady: false };
}

/** Why the room refused a trade's step, or why a trade ended. */
export enum TradeRefusal {
    /** Asked oneself. */
    Self = "self",
    /** Asked something that is no player's character. */
    NotAPlayer = "not-a-player",
    /** The asker is a guest, who has not signed in: a guest walks the town
     *  but does not trade. */
    Guest = "guest",
    /** The asker's own town bag has not opened yet. */
    BagClosed = "bag-closed",
    /** The one asked cannot trade now. Whether they have not signed in or
     *  their bag has not opened is not the asker's to know. */
    Unavailable = "unavailable",
    /** The asker or the one asked is in another trade. */
    Busy = "busy",
    /** No trade of the player's is waiting on this step. */
    NoTrade = "no-trade",
    /** A ready side's offer, which stays as it is until its player takes
     *  ready back. */
    Locked = "locked",
    /** An offer counts a good the player's bag lacks. */
    GoodsGone = "goods-gone",
    /** An offer counts more coins than the player's bag holds. */
    CoinsGone = "coins-gone",
    /** A bag has no slot for what the other side offers. */
    BagFull = "bag-full",
    /** The one asked said no. */
    Declined = "declined",
    /** A trader pressed Cancel. */
    Cancelled = "cancelled",
    /** A trader went home or dropped out of the town. */
    TraderLeft = "trader-left",
    /** A Ready named offers that changed before it reached the room, so
     *  it would accept terms its player never saw. */
    Changed = "changed",
}
