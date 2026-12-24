import { near } from "./goods";
import { buyRadius, marketSpots } from "./layout";
import {
    buySeconds,
    readPayRate,
    MarketAction,
    MarketSite,
    packSeconds,
    pressSeconds,
    type Market,
} from "./market";
import type { Carrier, MarketSession } from "./session";

export enum Upgrade {
    Tree = "tree",
    Display = "display",
    Press = "press",
    Cashier = "cashier",
}

export const storageCapacity: readonly number[] = [4, 5, 6, 8];
export const pressDuration: readonly number[] = [pressSeconds, 2.7, 2.4, 2.1];
export const packDuration: readonly number[] = [packSeconds, 1.3, 1.1, 0.9];
const firstPackSeconds = 0.8;

/** The time one bag takes. The island's first sale teaches the till, so its
 * coins land before a new player wonders what they are waiting for. */
export function readPackSeconds({
    sales,
    cashierLevel,
}: Pick<Market, "sales" | "cashierLevel">) {
    return sales ? packDuration[cashierLevel - 1] : firstPackSeconds;
}

const speedPrices = [180, 540, 2160];
export function readDisplayCapacity(
    market: Pick<Market, "displayLevel" | "capacity">,
) {
    return (
        market.capacity +
        storageCapacity[market.displayLevel - 1] -
        storageCapacity[0]
    );
}

const tracks = {
    [Upgrade.Tree]: {
        level: "treeLevel",
        paid: "treePaid",
        values: storageCapacity,
        prices: [150, 450, 1800],
    },
    [Upgrade.Display]: {
        level: "displayLevel",
        paid: "displayPaid",
        values: storageCapacity,
        prices: [120, 360, 1440],
    },
    [Upgrade.Press]: {
        level: "pressLevel",
        paid: "pressPaid",
        values: pressDuration,
        prices: speedPrices,
    },
    [Upgrade.Cashier]: {
        level: "cashierLevel",
        paid: "cashierPaid",
        values: packDuration,
        prices: speedPrices,
    },
} as const;

export function readUpgrade(market: Market, upgrade: Upgrade) {
    const track = tracks[upgrade];
    const level = market[track.level];
    const current = track.values[level - 1];
    return {
        level,
        price: track.prices[level - 1] ?? 0,
        paid: market[track.paid],
        current,
        next: track.values[level] ?? current,
    };
}

export enum UpgradeRefusal {
    Locked = "hut-locked",
    Away = "away-from-hut",
    Changed = "upgrade-changed",
}

interface HoldOptions {
    upgrade: Upgrade;
    level: number;
    held: boolean;
}

export interface UpgradeHold {
    carrier: Carrier;
    empty: boolean;
    upgrade: Upgrade;
    level: number;
    startsAtSeconds: number;
    expiresAtSeconds: number;
}

const upgrades = Object.values(Upgrade);
export const upgradeCount = upgrades.reduce(
    (sum, upgrade) => sum + tracks[upgrade].prices.length,
    0,
);
const renewalSeconds = 0.35;

/** The upgrade button stays up after the last upgrade is bought. */
export function hasUpgradeButton(market: Market) {
    return market.sales > 0;
}

export function findNextUpgrade(market: Market) {
    if (market.built < 9) return;
    let lowest = Infinity;
    let nextUpgrade: Upgrade | undefined;
    for (const upgrade of upgrades) {
        const track = tracks[upgrade];
        const price = track.prices[market[track.level] - 1];
        const left = price - market[track.paid];
        if (price && left < lowest) {
            lowest = left;
            nextUpgrade = upgrade;
        }
    }
    return nextUpgrade;
}

export function createHut() {
    return {
        holds: new Map<Carrier, UpgradeHold>(),
        fractions: new Map<Upgrade, number>(),
    };
}

export function holdUpgrade(
    session: MarketSession,
    carrier: Carrier,
    { upgrade, level, held }: HoldOptions,
) {
    const { market, seconds, hut } = session;
    const pending = hut.holds.get(carrier);
    const matches = pending?.upgrade === upgrade && pending.level === level;
    if (!held) {
        if (matches) hut.holds.delete(carrier);
        return null;
    }
    if (!matches) hut.holds.delete(carrier);
    if (market.built < 9) return UpgradeRefusal.Locked;
    if (near(carrier, marketSpots.basket) > buyRadius)
        return UpgradeRefusal.Away;
    const track = tracks[upgrade];
    if (market[track.level] !== level || level >= track.values.length)
        return UpgradeRefusal.Changed;
    const expiresAtSeconds = seconds + renewalSeconds;
    if (matches && seconds < pending.expiresAtSeconds)
        pending.expiresAtSeconds = expiresAtSeconds;
    else
        hut.holds.set(carrier, {
            carrier,
            empty: false,
            upgrade,
            level,
            startsAtSeconds: seconds + buySeconds,
            expiresAtSeconds,
        });
    return null;
}

export function advanceHut(
    session: MarketSession,
    crew: readonly Carrier[],
    deltaSeconds: number,
) {
    const { market, seconds, hut } = session;
    if (!hut.holds.size) return;
    for (const upgrade of upgrades) {
        const track = tracks[upgrade];
        let payer: UpgradeHold | undefined;
        let earliest = Infinity;
        // Crew arrives in seat order, which breaks ties between simultaneous holds.
        for (const carrier of crew) {
            const hold = hut.holds.get(carrier);
            if (hold?.upgrade !== upgrade) continue;
            if (
                !carrier.stillSeconds ||
                near(carrier, marketSpots.basket) > buyRadius ||
                market[track.level] !== hold.level ||
                seconds > hold.expiresAtSeconds + 1e-7
            ) {
                hut.holds.delete(carrier);
                continue;
            }
            if (hold.startsAtSeconds < earliest) {
                earliest = hold.startsAtSeconds;
                payer = hold;
            }
        }
        if (!payer || seconds <= earliest + 1e-7) continue;
        const site = MarketSite.Basket;
        const { character } = payer.carrier;
        if (!market.coins) {
            if (!payer.empty)
                session.move({ action: MarketAction.Empty, site, character });
            payer.empty = true;
            continue;
        }
        const { price, paid } = readUpgrade(market, upgrade);
        const credit =
            (hut.fractions.get(upgrade) ?? 0) +
            readPayRate(price) * Math.min(deltaSeconds, seconds - earliest);
        const whole = Math.floor(credit + 1e-7);
        const coins = Math.min(whole, price - paid, market.coins);
        hut.fractions.set(upgrade, credit - whole);
        if (!coins) continue;
        market.coins -= coins;
        market[track.paid] += coins;
        session.move({ action: MarketAction.Pay, site, character, coins });
        if (market[track.paid] < price) continue;
        market[track.paid] = 0;
        market[track.level]++;
        hut.fractions.delete(upgrade);
        session.move({
            action: MarketAction.Build,
            site,
            character,
            coins: price,
        });
    }
}
