import {
    counterSize,
    orangeApproachZ,
    popApproachZ,
    marketSpots,
    isBesideCounter,
    workRadius,
    type MarketSpot,
} from "./layout";
import {
    MarketRole,
    MarketProduct,
    MarketStage,
    MarketAction,
    MarketSite,
    packSeconds,
    isBuilt,
    type Market,
    type MarketPerson,
} from "./market";
import type { Carrier, MarketSession } from "./session";
import { readPackSeconds } from "./hut";
import { near, salePrices, type Source } from "./goods";
import {
    productDisplays,
    products,
    readStockSeconds,
    stockSeconds,
} from "./products";

import { Staff, person, walk, aim, arrive, landing } from "./staff";

const [tillX, tillZ] = marketSpots.till;
const [pierX, ferryZ] = marketSpots.ferry;
const queueZ = tillZ - 1.95;
const turn = counterSize.width / 2 + 0.46;
const register: MarketSpot = [tillX, queueZ];

// The middle of the jetty is outbound. The two outside lanes run
// continuously from the ferry to opposite ends of the counter.
const exitTurn: MarketSpot = [tillX, queueZ - 0.92];
const exitJetty: MarketSpot = [pierX + 0.04, exitTurn[1]];
const exitFerry: MarketSpot = [exitJetty[0], ferryZ];
// Two shoppers straddling a right angle are at least spacing / √2 apart.
const spacing = 0.94;

function makeLane(arrival: MarketSpot[], checkout: MarketSpot[]) {
    const points = [...arrival, ...checkout, register];
    let distance = 0;
    const stops = points.map(([x, z], index) => {
        if (index) {
            const [previousX, previousZ] = points[index - 1];
            distance += Math.hypot(x - previousX, z - previousZ);
        }
        return { x, z, distance };
    });
    return { stops, display: stops[arrival.length - 1].distance, distance };
}

const shelfZ = marketSpots.shelf[1] - 1.95;
const rackZ = marketSpots.rack[1] - 1.95;
const limeLine = makeLane(
    [
        [pierX - 0.72, ferryZ],
        [pierX - 0.72, shelfZ],
    ],
    [
        [-13.8, shelfZ],
        [tillX - turn, -4.1],
        [tillX - turn, queueZ],
    ],
);
// A separate approach behind the juice line keeps the far bin open even
// when the juice line is full after friends have gone home.
const forkX = -9.34;
const eastX = -5.8;
const eastFork = orangeApproachZ - ferryZ + forkX - landing[0];
const eastLanding: MarketSpot[] = [
    [landing[0], ferryZ],
    [landing[0], orangeApproachZ],
    [forkX, orangeApproachZ],
];
const juiceLine = makeLane(
    [
        ...eastLanding,
        [forkX, -6.44],
        [eastX, -6.44],
        [eastX, rackZ],
        [tillX + turn, rackZ],
    ],
    [[tillX + turn, queueZ]],
);

const westX = pierX - 0.72;
const crossingZ = -4.18;
const [caseX, caseZ] = marketSpots.popCase;
const popLine = makeLane(
    [
        [westX, ferryZ],
        [westX, popApproachZ],
        [caseX, popApproachZ],
        [caseX, caseZ - 1.95],
    ],
    [
        [caseX + 1.3, caseZ - 1.95],
        [caseX + 1.3, crossingZ],
        [tillX - turn, crossingZ],
        [tillX - turn, queueZ],
    ],
);
// A shopper stopped exactly one space away must leave the crossing free.
const crossingClearance = spacing - 1e-7;
const limeCrossing = crossingZ - ferryZ;
const popCrossing = popLine.stops[5].distance + westX - popLine.stops[5].x;
const [binX] = marketSpots.orangeBin;
const returnZ = -3.58;
const orangeLine = makeLane(
    [...eastLanding, [binX, orangeApproachZ], [binX, returnZ]],
    [
        [tillX + turn, returnZ],
        [tillX + turn, queueZ],
    ],
);
const juiceCrossing =
    juiceLine.display - (eastX - (tillX + turn)) - (rackZ - returnZ);
const orangeCrossing = orangeLine.display + binX - eastX;
function isEastOrder(product: MarketProduct) {
    return product === MarketProduct.Bottle || product === MarketProduct.Orange;
}
const lines = {
    [MarketProduct.Orange]: orangeLine,
    [MarketProduct.Lime]: limeLine,
    [MarketProduct.Bottle]: juiceLine,
    [MarketProduct.Pop]: popLine,
};
const maxShoppers = 12;
// Once oranges grow the ferry lands a boatload at a time, so the crew
// races a line along the jetty, then restocks in the quiet after it.
const boat = { everySeconds: 45, landsSeconds: 14, rate: 50, room: 4 };
const expandedOrders = [
    MarketProduct.Lime,
    MarketProduct.Bottle,
    MarketProduct.Pop,
    MarketProduct.Bottle,
];

// Only the second and later buyers in each line use shared space.
// Keep a first place even for a display the crew has yet to open.
function countExtraBuyers(market: Market) {
    let extra = 0;
    for (const product of products)
        extra += Math.max(0, market[productDisplays[product].buyers] - 1);
    return extra;
}

export function isProductEligible(market: Market, product: MarketProduct) {
    const { buyers, stock } = productDisplays[product];
    if (!market[buyers]) return true;
    // Shoppers stalled on the west fork can block the neighbouring display.
    if (isBuilt(market, MarketSite.Freezer) && !market[stock]) return false;
    return countExtraBuyers(market) < maxShoppers - products.length;
}

// Both sides turn inward and then run toward the register. A stationary
// buyer faces the next stop even after its movement target has cleared.
export function readQueueHeading({ product, x, z }: MarketPerson) {
    const east = isEastOrder(product);
    const line = lines[product];
    for (const stop of line.stops) {
        if (stop.distance <= line.display) continue;
        const across = stop.x - x;
        if (z > stop.z + 0.001 || (east ? -across : across) > 0.001)
            return Math.atan2(across, stop.z - z);
    }
    return 0;
}

export class Shopper {
    readonly body: MarketPerson;
    readonly line: ReturnType<typeof makeLane>;
    nextSeconds = 0;
    private next = 1;
    distance = 0;

    constructor(number: number, product: MarketProduct, wanted: number) {
        const body = person(MarketRole.Shopper, number);
        this.body = body;
        this.line = lines[product];
        body.product = product;
        body.wanted = wanted;
        body.x = this.line.stops[0].x;
    }

    // Measure spacing along the walk. Advancing the line never sends
    // someone diagonally through an occupied place around the bend.
    advance(step: number, limit: number) {
        const { body, line } = this;
        const stopped = this.distance === limit;
        this.distance = Math.min(this.distance + step, limit);
        while (this.distance > line.stops[this.next].distance) this.next++;
        const from = line.stops[this.next - 1];
        const to = line.stops[this.next];
        const left =
            (to.distance - this.distance) / (to.distance - from.distance);
        body.x = to.x + (from.x - to.x) * left;
        body.z = to.z + (from.z - to.z) * left;
        body.targetX = stopped ? body.x : to.x;
        body.targetZ = stopped ? body.z : to.z;
        if (stopped && body.stage === MarketStage.Arrive)
            body.stage = MarketStage.Wait;
    }
}

export class Customers {
    readonly shoppers: Shopper[] = [];
    readonly queue: Shopper[] = [];
    private cycle = packSeconds;
    private readonly readySeconds = { lime: 0, bottle: 0, pop: 0, orange: 0 };
    private readonly limits = {
        lime: Infinity,
        bottle: Infinity,
        pop: Infinity,
        orange: Infinity,
    };

    // Wait until the last drop has landed before handing it to a shopper.
    stock(product: MarketProduct, seconds: number) {
        this.readySeconds[product] = seconds + readStockSeconds(product);
    }
    readonly cashier = person(MarketRole.Cashier, 0);
    readonly staff = new Staff();
    readonly runner = this.staff.runner;
    // Five keeps the first passenger in the outfit loaded at the starter pile.
    private number = 5;
    private introduced = false;
    private preview = false;
    private popPreview = false;
    private orangePreview = false;
    private nextBuyer = 0;
    private remainder = 0;
    private choice = 0;
    private boatSeconds = 0;
    readReserved(source: Source) {
        return this.staff.readReserved(source);
    }

    private welcome(product: MarketProduct, wanted: number) {
        this.shoppers.push(new Shopper(this.number++, product, wanted));
    }

    private admit(session: MarketSession, deltaSeconds: number) {
        const { market, factor } = session;
        // A departing friend can leave a whole line above the new limit.
        // Keep those shoppers and one place per other open display as it drains.
        const isCaseOpen = isBuilt(market, MarketSite.PopCase);
        const hasBin = isBuilt(market, MarketSite.OrangeBin);
        const reserved =
            countExtraBuyers(market) +
            1 +
            Number(isBuilt(market, MarketSite.Rack)) +
            Number(isCaseOpen) +
            Number(hasBin);
        const sailing = market.orangeTrees > 0;
        const limit = Math.min(
            maxShoppers,
            Math.max(4 + market.players * 2, reserved) +
                (sailing ? boat.room : 0),
        );
        // She crosses to the bare plot, so the next arrow leads to someone
        // who wants limes rather than to an empty mat.
        if (!this.introduced && isBuilt(market, MarketSite.Till)) {
            this.introduced = true;
            this.welcome(MarketProduct.Lime, 2);
        }
        if (
            !this.preview &&
            isBuilt(market, MarketSite.Rack) &&
            this.canLand(true) &&
            this.shoppers.length < limit &&
            (market.fruitBuyers > 0 || this.shoppers.length < limit - 1)
        ) {
            this.preview = true;
            this.welcome(MarketProduct.Bottle, 1);
        }
        if (!isBuilt(market, MarketSite.Tree)) return;
        const running = isBuilt(market, MarketSite.Runner);
        const freezing = isBuilt(market, MarketSite.Freezer);
        if (
            !this.popPreview &&
            isCaseOpen &&
            this.shoppers.length < limit &&
            this.canLand()
        ) {
            this.popPreview = true;
            this.welcome(MarketProduct.Pop, 1);
        }
        if (
            !this.orangePreview &&
            hasBin &&
            this.shoppers.length < limit &&
            this.canLand(true)
        ) {
            this.orangePreview = true;
            this.welcome(MarketProduct.Orange, 1);
        }
        const isLanding = sailing && this.boatSeconds < boat.landsSeconds;
        if (sailing)
            this.boatSeconds =
                (this.boatSeconds + deltaSeconds) % boat.everySeconds;
        const rate = sailing
            ? isLanding
                ? boat.rate
                : 9
            : freezing
              ? 10
              : market.juiceSales
                ? running
                    ? 9
                    : 8
                : 7;
        const arrivals = Math.min(factor, 1.25);
        this.nextBuyer += (deltaSeconds * rate * arrivals) / 60;
        if (this.nextBuyer < 1) return;
        this.nextBuyer--;
        if (this.shoppers.length >= limit) return;
        // A raw order can still be filled while the crew saves for the press.
        const choice = this.choice++;
        let product = MarketProduct.Lime;
        if (sailing && this.orangePreview) {
            // The next in the boat steps up for one whose display is empty.
            product = products[choice % products.length];
            for (let next = 1; next < products.length; next++) {
                if (isProductEligible(market, product)) break;
                product = products[(choice + next) % products.length];
            }
        } else if (freezing) {
            product = expandedOrders[choice % expandedOrders.length];
        } else if (
            market.juiceSales &&
            (this.shoppers.length < limit - 1 || market.fruitBuyers > 0) &&
            (running ? choice % 7 !== 0 && choice % 7 !== 3 : choice % 2 === 1)
        ) {
            product = MarketProduct.Bottle;
        }
        if (!isProductEligible(market, product)) return;
        if (!this.canLand(isEastOrder(product))) return;
        this.remainder += (2 * factor) / arrivals;
        const units = Math.floor(this.remainder);
        this.remainder -= units;
        this.welcome(product, units);
    }

    private canLand(east = false) {
        // A buyer gains 0.89 m on a hire before turning off the jetty.
        if (east && !this.staff.isPierClear(this.cashier, 2)) return false;
        return this.isLaneFree(east);
    }

    isLaneFree(east: boolean) {
        return !this.shoppers.some(
            ({ body, distance }) =>
                isEastOrder(body.product) === east && distance < spacing,
        );
    }
    private shop(session: MarketSession, tick: number) {
        const { market } = session;
        const limits = this.limits;
        limits.orange = limits.lime = limits.bottle = limits.pop = Infinity;
        let westLimit = Infinity;
        let eastLimit = Infinity;
        market.orangeBuyers =
            market.fruitBuyers =
            market.juiceBuyers =
            market.popBuyers =
                0;
        for (let index = 0; index < this.shoppers.length; index++) {
            const shopper = this.shoppers[index];
            const { body } = shopper;
            if (body.stage === MarketStage.Leave) {
                if (walk(body, tick * 3.5)) {
                    if (body.targetZ === marketSpots.ferry[1]) {
                        this.shoppers.splice(index--, 1);
                    } else if (body.targetX === tillX) aim(body, exitJetty);
                    else aim(body, exitFerry);
                }
                continue;
            }
            const queued = body.stage === MarketStage.Queue;
            const { line } = shopper;
            const goal = queued
                ? line.distance - (shopper === this.queue[0] ? 0 : spacing)
                : line.display;
            const product = body.product;
            let limit = Math.min(goal, limits[product]);
            const east = isEastOrder(product);
            const fork = east ? eastFork : popApproachZ - ferryZ;
            if (shopper.distance < fork)
                limit = Math.min(limit, east ? eastLimit : westLimit);
            if (east || this.popPreview) {
                const nearLine = east ? juiceLine : limeLine;
                const farLine = east ? orangeLine : popLine;
                const approach = east ? juiceCrossing : limeCrossing;
                const returning = east ? orangeCrossing : popCrossing;
                // Leave each crossing open for the other line. The bag
                // already in the crossing goes first.
                if (
                    line === nearLine &&
                    shopper.distance <= approach - spacing &&
                    (limit < Math.min(line.display, approach + spacing) ||
                        this.queue.some(
                            (other) =>
                                other.line === farLine &&
                                Math.abs(other.distance - returning) <
                                    crossingClearance,
                        ))
                )
                    limit = Math.min(limit, approach - spacing);
                if (
                    queued &&
                    line === farLine &&
                    shopper.distance <= returning - spacing &&
                    this.shoppers.some(
                        (other) =>
                            other.line === nearLine &&
                            Math.abs(other.distance - approach) <
                                crossingClearance,
                    )
                )
                    limit = Math.min(limit, returning - spacing);
                if (queued) {
                    // Two displays feed each side of the register. Leave a gap
                    // at their junction until the preceding bag clears the turn.
                    for (const prior of this.queue) {
                        if (prior === shopper) break;
                        if (isEastOrder(prior.body.product) !== east) continue;
                        limit = Math.min(
                            limit,
                            line.distance -
                                Math.min(
                                    5,
                                    prior.line.distance - prior.distance,
                                ) -
                                spacing,
                        );
                    }
                }
            }
            shopper.advance(tick * 3.5, Math.max(shopper.distance, limit));
            limits[product] = shopper.distance - spacing;
            // At the east fork a full inherited line leaves 0.67 m
            // beside the turn. The through lane stays open at 0.64 m.
            if (shopper.distance < fork + (east ? 0.64 : spacing)) {
                if (east)
                    eastLimit = Math.min(eastLimit, shopper.distance - spacing);
                else
                    westLimit = Math.min(westLimit, shopper.distance - spacing);
            }
            if (queued) continue;
            const { buyers, stock: key } = productDisplays[product];
            market[buyers]++;
            if (
                shopper.distance !== line.display ||
                shopper.nextSeconds > session.seconds
            )
                continue;
            // The last good has landed in the bag, so off to the register.
            if (body.count === body.wanted) {
                body.stage = MarketStage.Queue;
                this.queue.push(shopper);
                market[buyers]--;
                continue;
            }
            if (this.readySeconds[product] > session.seconds || !market[key])
                continue;
            market[key]--;
            body.count++;
            shopper.nextSeconds = session.seconds + stockSeconds;
        }
    }

    private serve(session: MarketSession, crew: Carrier[]) {
        const { market, seconds } = session;
        const duration = readPackSeconds(market);
        if (duration !== this.cycle) {
            const ratio = duration / this.cycle;
            market.packingRemainingSeconds *= ratio;
            if (market.packingAtSeconds)
                market.packingAtSeconds =
                    seconds + (market.packingAtSeconds - seconds) * ratio;
            this.cycle = duration;
        }
        const front = this.queue[0]?.body;
        const staffed = this.cashier.stage === MarketStage.Idle;
        const player = crew.find(
            (carrier) => near(carrier, marketSpots.till) <= workRadius,
        );
        if (
            !front ||
            front.x !== tillX ||
            front.z !== queueZ ||
            (!staffed && !player)
        ) {
            if (market.packingAtSeconds) {
                market.packingRemainingSeconds = Math.max(
                    0,
                    market.packingAtSeconds - seconds,
                );
                market.packingAtSeconds = 0;
            }
            return;
        }
        if (!market.packingAtSeconds)
            market.packingAtSeconds = seconds + market.packingRemainingSeconds;
        if (seconds + 1e-7 < market.packingAtSeconds) return;
        market.packingAtSeconds = 0;
        market.packingRemainingSeconds = duration;
        this.queue.shift();
        front.isFirst = false;
        front.stage = MarketStage.Leave;
        aim(front, exitTurn);
        const coins = front.count * salePrices[front.product];
        market.tillCoins += coins;
        market.sales++;
        if (front.product === MarketProduct.Bottle) market.juiceSales++;
        if (front.product === MarketProduct.Pop) market.popSales++;
        if (front.product === MarketProduct.Orange) market.orangeSales++;
        session.move({
            site: MarketSite.Till,
            action: MarketAction.Sell,
            count: front.count,
            product: front.product,
            coins,
            character: staffed ? null : (player?.character ?? null),
        });
    }

    advance(session: MarketSession, crew: Carrier[], tick: number) {
        const { market } = session;
        this.admit(session, tick);
        this.shop(session, tick);
        if (
            isBuilt(market, MarketSite.Cashier) &&
            this.cashier.stage === MarketStage.Arrive &&
            (this.cashier.z !== ferryZ || this.canLand(true))
        )
            arrive(this.cashier, tick);
        this.staff.advance(session, tick);
        this.serve(session, crew);
        const leader = this.queue[0];
        if (leader) leader.body.isFirst = true;
        if (market.tillCoins) {
            const carrier = crew.find(isBesideCounter);
            if (carrier) {
                session.move({
                    action: MarketAction.Sweep,
                    site: MarketSite.Till,
                    coins: market.tillCoins,
                    character: carrier.character,
                });
                market.coins += market.tillCoins;
                market.tillCoins = 0;
            }
        }
    }
}
