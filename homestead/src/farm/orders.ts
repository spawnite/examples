import { FarmItem, itemPrices } from "./items";

//  The stall's price stays steady, and an order paid over it is the
//  premium for bringing what was asked.
//  Hay Day's players skip a truck order that pays under the roadside shop,
//  so every order here pays the stall's price for its goods and a share
//  over it. A harbour special request and a quay ship's order are both
//  such orders, each with its own share.

/** The share over the stall's price a harbour special request pays:
 *  half again. The farm's requests pay about a third over and add
 *  reputation; the harbour's pay none, so they pay more coin. */
export const specialRequestBonus = 0.5;

/** What the stall pays for `items`, by the steady prices. Throws for an
 *  item the stall does not buy, which no order may ask for. */
export function readStallWorth(
    items: Readonly<Partial<Record<FarmItem, number>>>,
) {
    let worth = 0;
    for (const [item, count] of Object.entries(items) as [FarmItem, number][]) {
        const price = itemPrices[item];
        if (price === undefined)
            throw new Error(
                `An order asks for ${item}, which the stall does not buy: give it a price in itemPrices in src/farm/items.ts, or ask for another good.`,
            );
        worth += price * count;
    }
    return worth;
}

/** The coins an order for `items` pays: the stall's price for them and
 *  `bonus`, a share of it, over, to the nearest coin. */
export const readBonusOrderCoins = (
    items: Readonly<Partial<Record<FarmItem, number>>>,
    bonus: number,
) => Math.round(readStallWorth(items) * (1 + bonus));
