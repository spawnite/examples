import { MarketProduct, MarketSite, type Market } from "./market";

interface ProductDisplay {
    site: MarketSite;
    buyers: keyof Pick<
        Market,
        "fruitBuyers" | "juiceBuyers" | "popBuyers" | "orangeBuyers"
    >;
    stock: keyof Pick<
        Market,
        "shelfFruit" | "shelfBottles" | "shelfPops" | "shelfOranges"
    >;
}

/** Where shoppers collect each product, and the record of what is left. */
export const productDisplays: Record<MarketProduct, ProductDisplay> = {
    [MarketProduct.Lime]: {
        site: MarketSite.Shelf,
        stock: "shelfFruit",
        buyers: "fruitBuyers",
    },
    [MarketProduct.Bottle]: {
        site: MarketSite.Rack,
        stock: "shelfBottles",
        buyers: "juiceBuyers",
    },
    [MarketProduct.Pop]: {
        site: MarketSite.PopCase,
        stock: "shelfPops",
        buyers: "popBuyers",
    },
    [MarketProduct.Orange]: {
        site: MarketSite.OrangeBin,
        stock: "shelfOranges",
        buyers: "orangeBuyers",
    },
};
export const products = Object.values(MarketProduct);

/** How long a good flies between two pairs of hands, or to a display. The
 *  room waits for the same landing, so a shopper never takes a good that is
 *  still in the air or walks off ahead of one. */
export const stockSeconds = 0.3;
// A bottle goes round the hat to the rack, long enough to follow by eye.
const bottleStockSeconds = 0.46;
export function readStockSeconds(product: MarketProduct) {
    return product === MarketProduct.Bottle ? bottleStockSeconds : stockSeconds;
}
