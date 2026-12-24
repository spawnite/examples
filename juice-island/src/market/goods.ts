import {
    marketSites,
    marketSpots,
    workRadius,
    type MarketSpot,
} from "./layout";
import {
    MarketAction,
    MarketProduct,
    MarketSite,
    isBuilt,
    readFreezeSeconds,
    type Market,
} from "./market";
import { pressDuration, storageCapacity, readDisplayCapacity } from "./hut";
import { products, productDisplays } from "./products";
import type { Carrier, MarketSession } from "./session";

export const salePrices = { lime: 3, bottle: 6, pop: 9, orange: 6 };

export function near(carrier: Carrier, [x, z]: MarketSpot) {
    return Math.hypot(carrier.x - x, carrier.z - z);
}

export function readTreeCapacity(market: Market) {
    return (
        market.capacity +
        storageCapacity[market.treeLevel - 1] -
        storageCapacity[0]
    );
}

export const trees = [
    {
        site: MarketSite.Tree,
        fruit: "firstFruit",
        tray: "firstTray",
        product: MarketProduct.Lime,
    },
    {
        site: MarketSite.SecondTree,
        fruit: "secondFruit",
        tray: "secondTray",
        product: MarketProduct.Lime,
    },
    {
        site: MarketSite.OrangeTree,
        fruit: "firstOrange",
        tray: "firstOrangeTray",
        product: MarketProduct.Orange,
    },
    {
        site: MarketSite.SecondOrangeTree,
        fruit: "secondOrange",
        tray: "secondOrangeTray",
        product: MarketProduct.Orange,
    },
    {
        site: MarketSite.ThirdOrangeTree,
        fruit: "thirdOrange",
        tray: "thirdOrangeTray",
        product: MarketProduct.Orange,
    },
] as const;
export type Tree = (typeof trees)[number];

class Crop {
    private seconds = 0;
    private fraction = 0;
    constructor(readonly key: Tree["fruit"]) {}
    grow(session: MarketSession, deltaSeconds: number) {
        const market = session.market;
        const limit =
            readTreeCapacity(market) - session.customers.readReserved(this.key);
        if (market[this.key] >= limit) {
            this.seconds = 0;
            return;
        }
        this.seconds += deltaSeconds;
        if (this.seconds + 1e-7 < 7.5) return;
        this.seconds -= 7.5;
        this.fraction += 2 * session.factor;
        const grown = Math.floor(this.fraction);
        this.fraction -= grown;
        market[this.key] = Math.min(limit, market[this.key] + grown);
    }
}

interface Machine {
    input: "hopper" | "freezerFruit";
    output: "spout" | "frozenPops";
    deadline: "bottleAtSeconds" | "popAtSeconds";
    action: MarketAction;
    site: MarketSite;
    product: MarketProduct;
}

class Processor {
    private fraction = 0;
    private cycle = 0;
    constructor(private readonly machine: Machine) {}
    process(session: MarketSession, duration: number) {
        const { input, output, deadline, action, site, product } = this.machine;
        const market = session.market;
        const limit = market.capacity - session.customers.readReserved(output);
        if (!market[input] || market[output] >= limit) {
            market[deadline] = 0;
            return;
        }
        if (!market[deadline]) market[deadline] = session.seconds + duration;
        else if (this.cycle && this.cycle !== duration) {
            const left = (market[deadline] - session.seconds) / this.cycle;
            market[deadline] = session.seconds + left * duration;
        }
        this.cycle = duration;
        if (session.seconds + 1e-7 < market[deadline]) return;
        this.fraction += session.factor;
        const whole = Math.floor(this.fraction);
        this.fraction -= whole;
        const count = Math.min(whole, market[input], limit - market[output]);
        market[input] -= count;
        for (let index = 0; index < count; index++) {
            session.move({
                action,
                site,
                product,
                stockIndex: market[output]++,
            });
        }
        market[deadline] =
            market[input] && market[output] < limit
                ? session.seconds + duration
                : 0;
    }
}

export class Production {
    private juicer = new Processor({
        input: "hopper",
        output: "spout",
        deadline: "bottleAtSeconds",
        action: MarketAction.Bottle,
        site: MarketSite.Press,
        product: MarketProduct.Bottle,
    });
    private freezer = new Processor({
        input: "freezerFruit",
        output: "frozenPops",
        deadline: "popAtSeconds",
        action: MarketAction.Freeze,
        site: MarketSite.Freezer,
        product: MarketProduct.Pop,
    });
    private readonly crops = trees.map((tree) => new Crop(tree.fruit));
    grow(session: MarketSession, deltaSeconds: number) {
        for (const [index, tree] of trees.entries()) {
            if (isBuilt(session.market, tree.site))
                this.crops[index].grow(session, deltaSeconds);
        }
    }
    process(session: MarketSession) {
        this.juicer.process(
            session,
            pressDuration[session.market.pressLevel - 1],
        );
        if (isBuilt(session.market, MarketSite.Freezer))
            this.freezer.process(session, readFreezeSeconds(session.market));
    }
}

export type Source = Tree["fruit" | "tray"] | "spout" | "frozenPops";
type Destination =
    | "shelfFruit"
    | "shelfBottles"
    | "hopper"
    | "freezerFruit"
    | "shelfPops"
    | "shelfOranges";

export const productCodes = {
    [MarketProduct.Lime]: "L",
    [MarketProduct.Bottle]: "J",
    [MarketProduct.Pop]: "P",
    [MarketProduct.Orange]: "O",
};
const outlets = {
    spout: { site: MarketSite.Press, product: MarketProduct.Bottle },
    frozenPops: { site: MarketSite.Freezer, product: MarketProduct.Pop },
};

function readDestination(key: Destination) {
    if (key === "hopper")
        return { site: MarketSite.Press, product: MarketProduct.Lime };
    if (key === "freezerFruit")
        return { site: MarketSite.Freezer, product: MarketProduct.Lime };
    const product = products.find(
        (item) => productDisplays[item].stock === key,
    )!;
    return { site: productDisplays[product].site, product };
}

interface Pickup {
    carrier: Carrier;
    key: Source;
}

export function take(session: MarketSession, { carrier, key }: Pickup) {
    const { market } = session;
    const { character, load } = carrier;
    if (!market[key] || load.goods.length >= market.slots) return;
    const tree = trees.find((item) => item.fruit === key || item.tray === key);
    const { site, product } =
        key === "spout" || key === "frozenPops" ? outlets[key] : tree!;
    if (
        site === carrier.planted &&
        session.seconds < carrier.reservedUntilSeconds
    )
        return;
    session.move({
        action: tree ? MarketAction.Pick : MarketAction.Collect,
        site,
        tray: tree?.tray === key,
        character,
        product,
        stockIndex: --market[key],
        loadIndex: load.goods.length,
    });
    load.goods += productCodes[product];
    if (product === MarketProduct.Bottle) load.bottles++;
    if (product === MarketProduct.Lime) load.fruit++;
    carrier.nextSeconds = session.seconds + 0.18;
}

function remove(carrier: Carrier, index: number) {
    const { load } = carrier;
    if (load.goods[index] === "J") load.bottles--;
    else if (load.goods[index] === "L") load.fruit--;
    load.goods = load.goods.slice(0, index) + load.goods.slice(index + 1);
}

function destination(
    market: Market,
    carrier: Carrier,
): Destination | undefined {
    for (const product of products) {
        const { site, stock } = productDisplays[product];
        if (
            isBuilt(market, site) &&
            near(carrier, marketSites[site]) <= workRadius
        )
            return stock;
    }
    if (
        isBuilt(market, MarketSite.Press) &&
        near(carrier, marketSpots.hopper) <= workRadius
    )
        return "hopper";
    if (
        isBuilt(market, MarketSite.Freezer) &&
        near(carrier, marketSpots.freezerIn) <= workRadius
    )
        return "freezerFruit";
    return;
}

function drop(session: MarketSession, carrier: Carrier) {
    const { market } = session;
    const { load, character } = carrier;
    const key = destination(market, carrier);
    if (!key || !load.goods) {
        carrier.wrong = "";
        return false;
    }
    const { product, site } = readDestination(key);
    const feed = key === "hopper" || key === "freezerFruit";

    const loadIndex = load.goods.indexOf(productCodes[product]);
    if (loadIndex < 0) {
        if (carrier.wrong !== key)
            session.move({
                action: MarketAction.Wrong,
                site,
                character,
                product,
            });
        carrier.wrong = key;
    } else if (
        market[key] < (feed ? market.capacity : readDisplayCapacity(market))
    ) {
        remove(carrier, loadIndex);
        carrier.wrong = key;
        session.move({
            action: feed ? MarketAction.Feed : MarketAction.Stock,
            site,
            character,
            product,
            stockIndex: market[key]++,
            loadIndex,
        });
        carrier.nextSeconds = session.seconds + 0.18;
    }
    return true;
}

function compost(session: MarketSession, carrier: Carrier) {
    const { market } = session;
    const { load, character } = carrier;
    if (
        !market.compost &&
        products.some(
            (product) =>
                load.goods.includes(productCodes[product]) &&
                market[productDisplays[product].stock] >=
                    readDisplayCapacity(market),
        )
    )
        market.compost = true;
    if (!market.compost || near(carrier, marketSpots.compost) > workRadius) {
        carrier.discarded = false;
        return;
    }
    if (!load.goods || carrier.discarded || carrier.stillSeconds < 1) return;
    const loadIndex = load.goods.length - 1;
    const product = products.find(
        (item) => productCodes[item] === load.goods[loadIndex],
    )!;
    remove(carrier, loadIndex);
    carrier.discarded = true;
    session.move({
        action: MarketAction.Discard,
        site: MarketSite.Basket,
        character,
        product,
        loadIndex,
    });
}

export function work(session: MarketSession, carrier: Carrier) {
    compost(session, carrier);
    if (session.seconds < carrier.nextSeconds || drop(session, carrier)) return;
    for (const tree of trees) {
        if (near(carrier, marketSites[tree.site]) > workRadius) continue;
        take(session, {
            carrier,
            key: session.market[tree.tray] ? tree.tray : tree.fruit,
        });
        return;
    }
    if (near(carrier, marketSpots.spout) <= workRadius)
        take(session, { carrier, key: "spout" });
    else if (
        isBuilt(session.market, MarketSite.Freezer) &&
        near(carrier, marketSpots.freezerOut) <= workRadius
    )
        take(session, { carrier, key: "frozenPops" });
}
