import {
    defineEvent,
    defineTrait,
    EventReplication,
    EventScope,
    WhenAbsent,
    type Entity,
    type TraitRecord,
} from "@spawnite/engine/core";

export enum MarketSite {
    Till = "till",
    Shelf = "shelf",
    Tree = "tree",
    SecondTree = "second-tree",
    Cashier = "cashier",
    Rack = "rack",
    Press = "press",
    Basket = "basket",
    Runner = "runner",
    Shore = "shore",
    PopCase = "pop-case",
    Freezer = "freezer",
    OrangeBin = "orange-bin",
    OrangeTree = "orange-tree",
    Picker = "picker",
    SecondOrangeTree = "second-orange-tree",
    ThirdOrangeTree = "third-orange-tree",
    SecondRunner = "second-runner",
}
export enum MarketProduct {
    Lime = "lime",
    Bottle = "bottle",
    Pop = "pop",
    Orange = "orange",
}
export enum MarketAction {
    Start = "start",
    Pay = "pay",
    Build = "build",
    Pick = "pick",
    Stock = "stock",
    Feed = "feed",
    Bottle = "bottle",
    Freeze = "freeze",
    Collect = "collect",
    Sell = "sell",
    Sweep = "sweep",
    Discard = "discard",
    Wrong = "wrong",
    Empty = "empty",
}
export enum MarketRole {
    Shopper = "shopper",
    Picker = "picker",
    Cashier = "cashier",
    Runner = "runner",
}
export enum MarketStage {
    Arrive = "arrive",
    Wait = "wait",
    Queue = "queue",
    Leave = "leave",
    Fetch = "fetch",
    Stock = "stock",
    Idle = "idle",
}

export const pickerNumber = 3;
export const freezerSeconds = 5;
/** A pop takes this long until the first one sells, so whoever fed the
 *  freezer is still beside it when their pop leaps out. */
const firstPopSeconds = 2;
export const pressSeconds = 3;
export const buySeconds = 0.3;
/** Coins a second into a price: about 0.7 s for a whole one. */
export function readPayRate(price: number) {
    return Math.max(28, price * 1.4);
}
export const packSeconds = 1.5;

export function readFreezeSeconds({ popSales }: { popSales: number }) {
    return popSales ? freezerSeconds : firstPopSeconds;
}

export function marketFactor(players: number) {
    return players < 2 ? 1 : Math.min(2.5, 2 + (players - 2) * 0.25);
}

export const MarketTrait = defineTrait(
    "islandMarket",
    {
        started: false,
        stocked: false,
        extraBuilt: false,
        extraPaid: 0,
        built: 0,
        displayLevel: 1,
        displayPaid: 0,
        treeLevel: 1,
        pressLevel: 1,
        cashierLevel: 1,
        treePaid: 0,
        pressPaid: 0,
        cashierPaid: 0,
        paid: 0,
        secondRunner: false,
        orangeTrees: 0,
        firstOrange: 0,
        secondOrange: 0,
        thirdOrange: 0,
        firstTray: 0,
        secondTray: 0,
        firstOrangeTray: 0,
        secondOrangeTray: 0,
        thirdOrangeTray: 0,
        shelfOranges: 0,
        orangeBuyers: 0,
        orangeSales: 0,
        orchardPaid: 0,
        runnerPaid: 0,
        coins: 0,
        tillCoins: 0,
        firstFruit: 0,
        secondFruit: 0,
        shelfFruit: 0,
        shelfBottles: 0,
        shelfPops: 0,
        freezerFruit: 0,
        frozenPops: 0,
        popAtSeconds: 0,
        popBuyers: 0,
        popSales: 0,
        hopper: 0,
        spout: 0,
        bottleAtSeconds: 0,
        sales: 0,
        lastMinute: 0,
        rate: 0,
        juiceSales: 0,
        fruitBuyers: 0,
        juiceBuyers: 0,
        players: 0,
        capacity: 4,
        slots: 3,
        compost: false,
        packingAtSeconds: 0,
        packingRemainingSeconds: packSeconds,
    },
    {
        types: {
            built: "uint8",
            displayLevel: "uint8",
            displayPaid: "uint16",
            treeLevel: "uint8",
            pressLevel: "uint8",
            cashierLevel: "uint8",
            treePaid: "uint16",
            pressPaid: "uint16",
            cashierPaid: "uint16",
            paid: "uint16",
            orangeTrees: "uint8",
            firstOrange: "uint8",
            secondOrange: "uint8",
            thirdOrange: "uint8",
            firstTray: "uint8",
            secondTray: "uint8",
            firstOrangeTray: "uint8",
            secondOrangeTray: "uint8",
            thirdOrangeTray: "uint8",
            shelfOranges: "uint8",
            orangeBuyers: "uint8",
            orangeSales: "uint32",
            orchardPaid: "uint16",
            runnerPaid: "uint16",
            extraPaid: "uint8",
            coins: "float64",
            tillCoins: "uint32",
            firstFruit: "uint8",
            secondFruit: "uint8",
            shelfFruit: "uint8",
            shelfBottles: "uint8",
            shelfPops: "uint8",
            freezerFruit: "uint8",
            frozenPops: "uint8",
            popAtSeconds: "float64",
            popBuyers: "uint8",
            popSales: "uint32",
            hopper: "uint8",
            spout: "uint8",
            bottleAtSeconds: "float64",
            sales: "uint32",
            lastMinute: "uint32",
            rate: "uint32",
            juiceSales: "uint32",
            fruitBuyers: "uint8",
            juiceBuyers: "uint8",
            players: "uint8",
            capacity: "uint8",
            slots: "uint8",
            packingAtSeconds: "float64",
        },
    },
);

export type Market = TraitRecord<typeof MarketTrait>;

/** Preserve the pickup order for mixed loads. L is a lime, J is a bottle, P is an ice pop and O is an orange. */
export const MarketLoadTrait = defineTrait(
    "islandMarketLoad",
    {
        fruit: 0,
        bottles: 0,
        goods: "",
        buying: (): MarketSite | "" => "",
        needsExit: false,
        paying: false,
        buyAtSeconds: 0,
    },
    { types: { fruit: "uint8", bottles: "uint8", buyAtSeconds: "float64" } },
);
export type MarketLoad = TraitRecord<typeof MarketLoadTrait>;

export const MarketPersonTrait = defineTrait(
    "islandMarketPerson",
    {
        kind: (): MarketRole => MarketRole.Shopper,
        stage: (): MarketStage => MarketStage.Arrive,
        number: 0,
        product: (): MarketProduct => MarketProduct.Lime,
        count: 0,
        wanted: 0,
        isFirst: false,
        x: 0,
        z: 0,
        targetX: 0,
        targetZ: 0,
    },
    { types: { number: "uint32", count: "uint8", wanted: "uint8" } },
);
export type MarketPerson = TraitRecord<typeof MarketPersonTrait>;

export interface MarketMove {
    action: MarketAction;
    site: MarketSite;
    character: Entity | null;
    count: number;
    coins: number;
    product: MarketProduct;
    loadIndex: number;
    stockIndex: number;
    helper?: number;
    tray?: boolean;
}

/** Stock and coins always come from the room's records. A page that misses
 * a movement skips only the matching sound and flight. */
export const MarketMovedEvent = defineEvent(
    "marketMoved",
    (): MarketMove => ({
        action: MarketAction.Start,
        site: MarketSite.Till,
        character: null,
        count: 0,
        coins: 0,
        product: MarketProduct.Lime,
        loadIndex: 0,
        stockIndex: 0,
        helper: 0,
        tray: false,
    }),
    {
        scope: EventScope.Global,
        replication: EventReplication.Cosmetic,
        entities: { character: WhenAbsent.Null },
    },
);

export interface Offer {
    site: MarketSite;
    price: number;
}

export const startingPile = 30;
const opening: readonly Offer[] = [
    { site: MarketSite.Till, price: 5 },
    { site: MarketSite.Shelf, price: 7 },
    { site: MarketSite.Tree, price: 8 },
    { site: MarketSite.SecondTree, price: 16 },
    { site: MarketSite.Cashier, price: 16 },
    { site: MarketSite.Rack, price: 12 },
    { site: MarketSite.Press, price: 14 },
    { site: MarketSite.Basket, price: 72 },
    { site: MarketSite.Runner, price: 96 },
    { site: MarketSite.Shore, price: 108 },
    { site: MarketSite.PopCase, price: 108 },
    { site: MarketSite.Freezer, price: 108 },
    { site: MarketSite.OrangeBin, price: 168 },
    { site: MarketSite.OrangeTree, price: 192 },
    { site: MarketSite.Picker, price: 210 },
];

type Progress = Pick<Market, "built"> &
    Partial<Pick<Market, "extraBuilt" | "orangeTrees" | "secondRunner">>;

export function isHire(site: MarketSite) {
    return (
        site === MarketSite.Cashier ||
        site === MarketSite.Runner ||
        site === MarketSite.Picker ||
        site === MarketSite.SecondRunner
    );
}

export function isOrangeTree(site: MarketSite) {
    return (
        site === MarketSite.OrangeTree ||
        site === MarketSite.SecondOrangeTree ||
        site === MarketSite.ThirdOrangeTree
    );
}

const orangePlots: readonly Offer[] = [
    { site: MarketSite.SecondOrangeTree, price: 300 },
    { site: MarketSite.ThirdOrangeTree, price: 480 },
];
const runnerOffer: Offer = { site: MarketSite.SecondRunner, price: 480 };

export function findPlotOffer(market: Market): Offer | undefined {
    return orangePlots[market.orangeTrees - 1];
}

/** One runner keeps every display stocked, so a new island never sees this
 * price. An island that already paid part of it can still finish. */
export function findRunnerOffer(market: Market) {
    return market.runnerPaid > 0 &&
        !market.secondRunner &&
        isBuilt(market, MarketSite.Picker)
        ? runnerOffer
        : undefined;
}

/** built is the length of the completed prefix. Within a pair the second
 * purchase can be complete before the first. */
export function isBuilt(market: Progress, site: MarketSite) {
    if (site === MarketSite.SecondOrangeTree)
        return (market.orangeTrees ?? 0) >= 2;
    if (site === MarketSite.ThirdOrangeTree)
        return (market.orangeTrees ?? 0) >= 3;
    if (site === MarketSite.SecondRunner) return !!market.secondRunner;
    const index = opening.findIndex((offer) => offer.site === site);
    return (
        index >= 0 &&
        (index < market.built ||
            (!!market.extraBuilt && index === market.built + 1))
    );
}

export function findOffer(
    market: Market,
    alternate = false,
): Offer | undefined {
    const next = opening[market.built];
    if (!next) return;
    if (
        next.site === MarketSite.Till &&
        !market.started &&
        !market.coins &&
        !market.paid
    )
        return;
    if (
        next.site === MarketSite.SecondTree &&
        !market.sales &&
        !market.extraBuilt &&
        !market.paid &&
        !market.extraPaid &&
        market.coins < next.price
    )
        return;
    if (!alternate) return next;
    if (
        !market.extraBuilt &&
        (next.site === MarketSite.SecondTree || next.site === MarketSite.Basket)
    )
        return opening[market.built + 1];
    return;
}

export function isConstructionValid(market: Market) {
    const { coins, built, started, paid, extraPaid, extraBuilt } = market;
    if (!Number.isSafeInteger(coins) || coins < 0 || built > opening.length)
        return false;
    // Before the first tree earns money, the wallet and the opening pile
    // must cover the remaining steps to that tree.
    let available = coins + paid + (started ? 0 : startingPile);
    for (let index = built; index <= 2; index++) {
        available -= opening[index].price;
    }
    if (available < 0) return false;
    const next = findOffer(market);
    if (paid && (!next || paid >= next.price)) return false;
    if (
        extraBuilt &&
        next?.site !== MarketSite.SecondTree &&
        next?.site !== MarketSite.Basket
    )
        return false;
    if (
        market.orangeTrees > 3 ||
        !!market.orangeTrees !== isBuilt(market, MarketSite.OrangeTree)
    )
        return false;
    if (market.secondRunner && !isBuilt(market, MarketSite.Picker))
        return false;
    if (
        market.orchardPaid &&
        market.orchardPaid >= (findPlotOffer(market)?.price ?? 0)
    )
        return false;
    if (
        market.runnerPaid &&
        market.runnerPaid >= (findRunnerOffer(market)?.price ?? 0)
    )
        return false;
    const other = findOffer(market, true);
    return !extraPaid || (!!other && extraPaid < other.price);
}

export function remainingPrice(market: Market, site: MarketSite) {
    const main = findOffer(market);
    if (main?.site === site) return main.price - market.paid;
    const other = findOffer(market, true);
    if (other?.site === site) return other.price - market.extraPaid;
    const plot = findPlotOffer(market);
    if (plot?.site === site) return plot.price - market.orchardPaid;
    const runner = findRunnerOffer(market);
    return runner?.site === site ? runner.price - market.runnerPaid : 0;
}
