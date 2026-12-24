import {
    findController,
    isPlayer,
    isControllerHeld,
    readField,
    measureLength,
    TransformTrait,
    readPlayerId,
    readTrait,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import {
    marketSites,
    marketSpots,
    workRadius,
    type MarketSpot,
} from "../layout";
import {
    buySeconds,
    MarketLoadTrait,
    MarketRole,
    MarketStage,
    MarketPersonTrait,
    findOffer,
    findPlotOffer,
    findRunnerOffer,
    remainingPrice,
    isBuilt,
    MarketSite,
    type Market,
    type MarketLoad,
} from "../market";

export function createCollectionLesson() {
    let waiting = false;
    let collected = false;
    return (coins: number) => {
        if (waiting && !coins) collected = true;
        waiting = coins > 0;
        return waiting && !collected;
    };
}

export interface RouteOptions {
    collect?: boolean;
    waitingAtTill?: boolean;
    market: Market;
    load: MarketLoad;
}

// A shopper can take the first pair before the next frame. The room
// keeps the deposit and queue separate so the trail never points back.
export function findDestination({
    market,
    load,
    collect,
    waitingAtTill,
}: RouteOptions): MarketSpot | undefined {
    if (collect || (waitingAtTill && !market.sales)) return marketSpots.till;
    if (market.stocked) return;
    if (!market.started) return marketSpots.pile;
    if (!isBuilt(market, MarketSite.Tree)) {
        const offer = findOffer(market);
        return offer && marketSites[offer.site];
    }
    if (load.fruit) return marketSpots.shelf;
    return market.firstFruit ? marketSpots.tree : undefined;
}

interface StaffOptions {
    carriers: readonly Entity[];
    loads: readonly (MarketLoad | undefined)[];
    people: readonly Entity[];
}

export function isTillStaffed({ carriers, loads, people }: StaffOptions) {
    if (
        people.some(
            (person) =>
                readField(person, MarketPersonTrait, "kind") ===
                    MarketRole.Cashier &&
                readField(person, MarketPersonTrait, "stage") ===
                    MarketStage.Idle,
        )
    )
        return true;
    const [x, z] = marketSpots.till;
    return carriers.some((other, index) => {
        if (!loads[index]) return false;
        const feet = readField(other, TransformTrait, "position");
        return feet && measureLength(feet.x - x, feet.z - z) <= workRadius;
    });
}

export function readActiveLoad(world: World, body: Entity) {
    return isControllerHeld(world, body)
        ? undefined
        : readTrait(body, MarketLoadTrait);
}

export function findPayerId(world: World, winner: Entity | undefined) {
    const controller = winner && findController(world, winner);
    return isPlayer(controller) ? readPlayerId(controller) : null;
}

export enum OfferSlot {
    Main = "main",
    Alternate = "alternate",
    Plot = "plot",
    Runner = "runner",
}

interface PaymentOptions {
    market: Market;
    loads: readonly (MarketLoad | undefined)[];
    nowSeconds: number;
    slot?: OfferSlot;
}

export function readPayment({
    market,
    loads,
    nowSeconds,
    slot,
}: PaymentOptions) {
    const offer =
        slot === OfferSlot.Plot
            ? findPlotOffer(market)
            : slot === OfferSlot.Runner
              ? findRunnerOffer(market)
              : findOffer(market, slot === OfferSlot.Alternate);
    if (!offer) return;
    const payer = loads.findIndex(
        (load) => load?.paying && load.buying === offer.site,
    );
    // The room names the payer only after the dwell. The earliest active
    // dwell fills a neutral ring until the room resolves simultaneous buyers.
    let deadline = Infinity;
    for (const load of loads) {
        if (load?.buying === offer.site)
            deadline = Math.min(deadline, load.buyAtSeconds);
    }
    const progress = Math.min(
        1,
        Math.max(0, 1 - (deadline - nowSeconds) / buySeconds),
    );
    return {
        payer,
        progress: market.coins || payer >= 0 ? progress : 0,
        remaining: remainingPrice(market, offer.site),
        site: offer.site,
    };
}

// An alternate can become the main offer while someone is already
// paying for it. Only a new site springs into view.
export function createSignMotion() {
    const opened = new Map<MarketSite, number>();
    return (site: MarketSite, seconds: number) => {
        const start = opened.get(site);
        if (start === undefined) opened.set(site, seconds);
        const share = Math.min(1, (seconds - (start ?? seconds)) / 0.24);
        const remaining = 1 - share;
        return 1 + remaining * remaining * (0.88 * share - 0.17);
    };
}
