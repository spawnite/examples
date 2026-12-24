import { Customers } from "./customers";
import { Production, take, work, near, trees, type Tree } from "./goods";
import { advanceHut, createHut } from "./hut";
import type { Entity } from "@spawnite/engine/core";
import {
    MarketTrait,
    MarketProduct,
    startingPile,
    marketFactor,
    MarketSite,
    MarketAction,
    buySeconds,
    findOffer,
    findPlotOffer,
    findRunnerOffer,
    readPayRate,
    remainingPrice,
    type Offer,
    type Market,
    type MarketLoad,
    type MarketMove,
} from "./market";
import {
    marketSpots,
    marketSites,
    buyRadius,
    paymentMargin,
    pileRadius,
    workRadius,
} from "./layout";

export function createCarrier(character: Entity | null = null) {
    const load: MarketLoad = {
        fruit: 0,
        bottles: 0,
        goods: "",
        buying: "",
        needsExit: false,
        paying: false,
        buyAtSeconds: 0,
    };
    return {
        character,
        seat: 0,
        reservedUntilSeconds: 0,
        planted: MarketSite.Tree,
        load,
        x: Number(marketSpots.spawn[0]),
        z: Number(marketSpots.spawn[1]),
        lastX: NaN,
        lastZ: NaN,
        stillSeconds: 0,
        empty: false,
        wrong: "",
        discarded: false,
        nextSeconds: 0,
    };
}
export type Carrier = ReturnType<typeof createCarrier>;

interface Receipt {
    coins: number;
    expiresAtSeconds: number;
}

type Movement = Partial<Omit<MarketMove, "action" | "site">> &
    Pick<MarketMove, "action" | "site">;

interface Offers {
    first?: Offer;
    second?: Offer;
    plot?: Offer;
    runner?: Offer;
}
interface Payment {
    payer: Carrier;
    offer: Offer;
}
interface PurchaseStep extends Offers {
    crew: Carrier[];
    deltaSeconds: number;
}

// Keep a small correction at the rim from restarting a dwell. A full
// walking step at 60 Hz still cancels it, as does accumulated drift.
function overlapsPrice(carrier: Carrier, offer: Offer) {
    const margin = carrier.load.buying === offer.site ? paymentMargin : 0;
    return near(carrier, marketSites[offer.site]) <= buyRadius + margin;
}

function findNearbyOffer(
    carrier: Carrier,
    { first, second, plot, runner }: Offers,
) {
    if (first && overlapsPrice(carrier, first)) return first;
    if (second && overlapsPrice(carrier, second)) return second;
    if (plot && overlapsPrice(carrier, plot)) return plot;
    if (runner && overlapsPrice(carrier, runner)) return runner;
    return;
}

// Only entering a visible price can start a payment. Rejoining or
// staying on a blocked spot gives no previous offer to enter.
function requiresExit(offer: Offer | undefined, visible?: Offers) {
    return (
        !!offer &&
        offer !== visible?.first &&
        offer !== visible?.second &&
        offer !== visible?.plot &&
        offer !== visible?.runner
    );
}

function stopPaying({ load }: Carrier) {
    load.buying = "";
    load.buyAtSeconds = 0;
    load.paying = false;
}

/** One authority keeps the fractional coin stream for a site, regardless
 * of how many players stop on it. The public record contains whole coins. */
export class MarketSession {
    readonly market: Market = { ...MarketTrait.schema };
    readonly moves: MarketMove[] = [];
    seconds = 0;
    factor = 1;
    private readonly payers = new Map<Offer, Carrier>();
    private readonly credit = new Map<MarketSite, number>();
    private readonly receipts: Receipt[] = [];
    private smoothed = 0;
    private updateSeconds = 1;
    readonly hut = createHut();
    readonly customers = new Customers();
    private readonly production = new Production();

    move(change: Movement) {
        if (change.action === MarketAction.Stock) {
            const product = change.product ?? MarketProduct.Lime;
            if (product === MarketProduct.Lime) this.market.stocked = true;
            this.customers.stock(product, this.seconds);
        }
        if (change.action === MarketAction.Sell && change.coins) {
            this.receipts.push({
                coins: change.coins,
                expiresAtSeconds: this.seconds + 60,
            });
            this.market.lastMinute += change.coins;
        }
        this.moves.push({
            character: null,
            coins: 0,
            count: 1,
            loadIndex: 0,
            stockIndex: 0,
            product: MarketProduct.Lime,
            ...change,
        });
    }

    advance(crew: Carrier[], deltaSeconds: number) {
        this.moves.length = 0;
        const market = this.market;
        market.players = crew.length;
        if (!crew.length) return;
        this.seconds += deltaSeconds;
        this.factor = marketFactor(crew.length);
        market.capacity = Math.ceil(this.factor * 4);
        this.production.grow(this, deltaSeconds);
        const first = findOffer(market);
        const second = findOffer(market, true);
        const before = {
            crew,
            deltaSeconds,
            first,
            second,
            plot: findPlotOffer(market),
            runner: findRunnerOffer(market),
        };
        this.buy(before);
        advanceHut(this, crew, deltaSeconds);
        for (const carrier of crew) work(this, carrier);
        this.production.process(this);
        this.customers.advance(this, crew, deltaSeconds);
        this.updateSales();

        // A purchase or the first sale can uncover a price under a friend.
        // A site that stayed visible keeps its current payer and dwell.
        const next = findOffer(market);
        const other = findOffer(market, true);
        const plot = findPlotOffer(market);
        const runner = findRunnerOffer(market);
        if (
            first === next &&
            second === other &&
            plot === before.plot &&
            runner === before.runner
        )
            return;
        for (const carrier of crew) {
            const site = findNearbyOffer(carrier, {
                first: next,
                second: other,
                plot,
                runner,
            });
            carrier.load.needsExit = requiresExit(
                site,
                carrier.load.needsExit ? undefined : before,
            );
            if (carrier.load.buying !== site?.site) stopPaying(carrier);
        }
    }

    private updateSales() {
        const { market, receipts, seconds } = this;
        while (
            receipts.length &&
            receipts[0].expiresAtSeconds <= seconds + 1e-7
        )
            market.lastMinute -= receipts.shift()!.coins;
        if (!market.lastMinute) this.smoothed = market.rate = 0;
        if (seconds + 1e-7 < this.updateSeconds) return;
        this.updateSeconds++;
        this.smoothed += 0.2 * (market.lastMinute - this.smoothed);
        market.rate = Math.round(this.smoothed);
    }

    private buy(step: PurchaseStep) {
        const { crew, deltaSeconds } = step;
        const market = this.market;
        const payers = this.payers;
        payers.clear();
        for (const carrier of crew) {
            const { x, z, load, character } = carrier;
            const still =
                Math.hypot(carrier.lastX - x, carrier.lastZ - z) <
                (load.buying ? paymentMargin : 0.002);
            if (!still || !load.buying) {
                carrier.lastX = x;
                carrier.lastZ = z;
            }
            carrier.stillSeconds = still
                ? carrier.stillSeconds + deltaSeconds
                : 0;
            if (
                !market.started &&
                near(carrier, marketSpots.pile) <= pileRadius
            ) {
                market.started = true;
                market.coins += startingPile;
                this.move({
                    action: MarketAction.Start,
                    site: MarketSite.Till,
                    character,
                    coins: startingPile,
                });
            }
            load.paying = false;
            const offer = findNearbyOffer(carrier, step);
            load.needsExit = requiresExit(
                offer,
                load.needsExit ? undefined : step,
            );
            if (
                !offer ||
                !still ||
                carrier.stillSeconds >= 5 ||
                load.needsExit
            ) {
                stopPaying(carrier);
                carrier.empty = false;
                continue;
            }
            if (load.buying !== offer.site) {
                load.buying = offer.site;
                load.buyAtSeconds = this.seconds + buySeconds - deltaSeconds;
            }
            if (this.seconds + 1e-7 < load.buyAtSeconds) continue;
            if (!market.coins) {
                if (!carrier.empty)
                    this.move({
                        action: MarketAction.Empty,
                        site: offer.site,
                        character,
                    });
                carrier.empty = true;
            } else {
                const payer = payers.get(offer);
                if (!payer || load.buyAtSeconds < payer.load.buyAtSeconds)
                    payers.set(offer, carrier);
            }
        }
        for (const [offer, payer] of payers) this.pay(step, { payer, offer });
    }

    private pay(
        { crew, deltaSeconds }: PurchaseStep,
        { payer, offer }: Payment,
    ) {
        const { market } = this;
        if (!market.coins) return;
        const { site, price } = offer;
        payer.load.paying = true;
        const credit =
            (this.credit.get(site) ?? 0) + readPayRate(price) * deltaSeconds;
        const remaining = remainingPrice(market, site);
        const coins = Math.min(
            Math.floor(credit + 1e-7),
            remaining,
            market.coins,
        );
        this.credit.set(site, credit - coins);
        if (!coins) return;
        const deposit =
            offer === findPlotOffer(market)
                ? "orchardPaid"
                : offer === findRunnerOffer(market)
                  ? "runnerPaid"
                  : findOffer(market) === offer
                    ? "paid"
                    : "extraPaid";
        market.coins -= coins;
        this.move({
            action: MarketAction.Pay,
            site,
            coins,
            character: payer.character,
        });
        if (coins < remaining) {
            market[deposit] += coins;
            return;
        }
        this.credit.delete(site);
        market[deposit] = 0;
        if (deposit === "runnerPaid") market.secondRunner = true;
        else if (deposit === "orchardPaid") market.orangeTrees++;
        else if (deposit === "paid") {
            market.built += market.extraBuilt ? 2 : 1;
            market.extraBuilt = false;
            market.paid = market.extraPaid;
            market.extraPaid = 0;
        } else market.extraBuilt = true;
        if (site === MarketSite.OrangeTree) market.orangeTrees = 1;
        if (site === MarketSite.Basket) market.slots = 5;
        this.move({
            action: MarketAction.Build,
            site,
            coins: offer.price,
            character: payer.character,
        });
        const tree = trees.find((item) => item.site === site);
        if (tree) {
            market[tree.fruit] = Math.ceil(this.factor * 2);
            this.takePair(payer, tree.fruit);
            payer.planted = site;
            payer.reservedUntilSeconds = this.seconds + 1;
            for (const carrier of crew) {
                if (
                    carrier !== payer &&
                    near(carrier, marketSites[site]) <= workRadius
                )
                    this.takePair(carrier, tree.fruit);
            }
        }
    }

    private takePair(carrier: Carrier, key: Tree["fruit"]) {
        take(this, { carrier, key });
        take(this, { carrier, key });
        carrier.nextSeconds = this.seconds + 0.18;
    }
}
