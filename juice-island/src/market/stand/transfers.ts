import {
    MarketProduct,
    MarketAction,
    pickerNumber,
    type MarketMove,
} from "../market";
import { pickupAnchor } from "../grove/anchors";
import { readStockSeconds, stockSeconds } from "../products";
import type { Point } from "../../views/woodwork";

// Meet the first sweep frame from MarketCues.
export const saleSeconds = 0.48;
export const frostSeconds = 0.5;
// Delivered goods squash on the display and spring back.
export const settleSeconds = 0.26;

interface Landing {
    product: MarketProduct;
    index: number;
    /** The number of the runner who set it down, or 0 for a player. */
    runner: number;
    arrivesSeconds: number;
    taken: boolean;
}
interface PickupOptions {
    product: MarketProduct;
    remaining: number;
    count: number;
    nowSeconds: number;
}
interface SettleOptions {
    product: MarketProduct;
    index: number;
    nowSeconds: number;
}
/** A breath of frost over one place in the ice pop case. */
interface Puff {
    index: number;
    startSeconds: number;
    lands: boolean;
}
interface RunnerPickup {
    from: Point;
    startSeconds: number;
}
interface RunnerSlot {
    runner: number;
    slot: number;
    nowSeconds: number;
}

interface Transfer extends MarketMove {
    tick: number;
}

export function createTransfers() {
    const arrivals: Landing[] = [];
    const loads = new Map<number, RunnerPickup[]>();
    const frost: Puff[] = [];
    let pickedSeconds = -Infinity;
    let lastSaleSeconds = -Infinity;
    let lastSaleTick = -1;
    let payment = 0;
    let swept = 0;
    return {
        runnerPickup({ runner, slot, nowSeconds }: RunnerSlot) {
            const pickup = loads.get(runner)?.[slot];
            return pickup && nowSeconds - pickup.startSeconds < stockSeconds
                ? pickup
                : undefined;
        },
        /** When the picker last shook a fruit loose. */
        pickerSeconds() {
            return pickedSeconds;
        },
        move(record: Transfer, nowSeconds: number) {
            const runner = record.helper ?? 0;
            if (
                runner &&
                (record.action === MarketAction.Collect ||
                    record.action === MarketAction.Pick)
            ) {
                // The grove draws the fruit falling into the picker's tray.
                if (runner === pickerNumber) pickedSeconds = nowSeconds;
                else {
                    const load = loads.get(runner) ?? [];
                    load[record.loadIndex] = {
                        startSeconds: nowSeconds,
                        from: pickupAnchor(record),
                    };
                    loads.set(runner, load);
                }
            }
            if (record.action === MarketAction.Sell) {
                lastSaleTick = record.tick;
                lastSaleSeconds = nowSeconds;
                payment = record.coins;
                swept = 0;
            }
            // Only a same-tick sweep waits for the coins to hit the tray.
            if (record.action === MarketAction.Sweep) {
                if (record.tick === lastSaleTick) swept = record.coins;
                else lastSaleSeconds = -Infinity;
            }
            if (record.action === MarketAction.Stock) {
                const arrivesSeconds =
                    nowSeconds +
                    (runner ? stockSeconds : readStockSeconds(record.product));
                arrivals.push({
                    product: record.product,
                    index: record.stockIndex,
                    runner,
                    arrivesSeconds,
                    taken: false,
                });
                if (record.product === MarketProduct.Pop)
                    frost.push({
                        index: record.stockIndex,
                        startSeconds: arrivesSeconds,
                        lands: true,
                    });
            }
        },
        saleProgress(nowSeconds: number) {
            return Math.min(1, (nowSeconds - lastSaleSeconds) / saleSeconds);
        },
        saleCoins(nowSeconds: number) {
            return this.saleProgress(nowSeconds) < 1 ? payment : 0;
        },
        pile(tillCoins: number, nowSeconds: number) {
            const paying = this.saleCoins(nowSeconds);
            return paying
                ? Math.max(0, (swept || tillCoins) - paying)
                : tillCoins;
        },
        isLanding(product: MarketProduct, index: number, nowSeconds: number) {
            return arrivals.some(
                (drop) =>
                    drop.index === index &&
                    drop.product === product &&
                    nowSeconds < drop.arrivesSeconds,
            );
        },
        drops(nowSeconds: number) {
            while (
                arrivals.length &&
                nowSeconds - arrivals[0].arrivesSeconds >= settleSeconds
            )
                arrivals.shift();
            return arrivals.filter(
                (drop) => drop.runner && nowSeconds < drop.arrivesSeconds,
            );
        },
        /** How far a landed item has sprung back, from 0 to 1. */
        settling({ product, index, nowSeconds }: SettleOptions) {
            for (let place = arrivals.length - 1; place >= 0; place--) {
                const drop = arrivals[place];
                const since = nowSeconds - drop.arrivesSeconds;
                if (
                    since >= 0 &&
                    drop.index === index &&
                    drop.product === product
                )
                    return Math.min(1, since / settleSeconds);
            }
            return 1;
        },
        puffs(nowSeconds: number): readonly Puff[] {
            while (
                frost.length &&
                nowSeconds - frost[0].startSeconds >= frostSeconds
            )
                frost.shift();
            return frost;
        },
        take({ product, remaining, count, nowSeconds }: PickupOptions) {
            // A shopper may have collected the item before the player sees it land.
            return Array.from({ length: count }, (_, offset) => {
                const index = remaining + offset;
                const pending = arrivals.find(
                    (drop) =>
                        drop.product === product &&
                        drop.index === index &&
                        drop.arrivesSeconds > nowSeconds &&
                        !drop.taken,
                );
                if (pending) pending.taken = true;
                const startSeconds = Math.max(
                    nowSeconds,
                    pending?.arrivesSeconds ?? 0,
                );
                if (product === MarketProduct.Pop)
                    frost.push({ index, startSeconds, lands: false });
                return { index, startSeconds };
            });
        },
    };
}
