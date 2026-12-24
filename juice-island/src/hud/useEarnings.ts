import {
    onTraitAdd,
    onTraitChange,
    useSetupEffect,
    useEvent,
    useWorld,
    WelcomesTrait,
} from "@spawnite/engine";
import { useEffect, useState } from "react";
import { boatRows } from "../dock/boat";
import {
    OpeningStepPaidEvent,
    TreasuryReceiptEvent,
    type TreasuryReceipt,
} from "../juice/stations";
import { readCoins } from "../juice/treasury";

const minute = 60_000;
//  Workers unload one bottle at a time. A pause separates two trips.
export const batchGap = 1200;

interface Payment {
    at: number;
    coins: number;
}

interface Earnings {
    openingBalance: number;
    sales: number;
    bonuses: number;
    gifts: number;
    last: (TreasuryReceipt & Payment) | null;
    recent: Payment[];
}

export function combineSale<Sale extends TreasuryReceipt>(
    last: TreasuryReceipt,
    receipt: Sale,
): Sale {
    const sale = { ...receipt };
    sale.coins += last.coins;
    sale.count += last.count;
    if (sale.cargo !== last.cargo) sale.cargo = "";
    if (!sale.cargo || sale.unit !== last.unit) sale.unit = 0;
    return sale;
}

function notePayment(
    before: Earnings,
    receipt: TreasuryReceipt & Payment,
): Earnings {
    const { at, coins } = receipt;
    const recent = [
        ...before.recent.filter((payment) => payment.at > at - minute),
        { at, coins },
    ];
    if (receipt.count === 0)
        return { ...before, recent, bonuses: before.bonuses + coins };
    const last = before.last;
    const combined = last && at - last.at <= batchGap;
    const sale = combined ? combineSale(last, receipt) : receipt;
    return {
        ...before,
        recent,
        sales: before.sales + coins,
        last: sale,
    };
}

/** A mixed basket or a golden fruit among plain ones has no single price. */
export function describeGoods({ count, unit, cargo }: TreasuryReceipt) {
    if (!cargo) return `${count} items`;
    const bottle = boatRows.find((row) => row.juice.name === cargo);
    const goods = bottle
        ? `${count} bottle${count === 1 ? "" : "s"}`
        : `${count} ${cargo}${count === 1 ? "" : cargo === "mango" ? "es" : "s"}`;
    return unit && count > 1 ? `${goods} × ${unit}` : goods;
}

function describeSale(receipt: TreasuryReceipt) {
    const { count, coins, unit, cargo } = receipt;
    const bottle = boatRows.find((row) => row.juice.name === cargo);
    const product = bottle ? `${bottle.label} · ` : "";
    const sign = count > 1 && unit ? "=" : "·";
    return `${product}${describeGoods(receipt)} ${sign} ${coins} coins`;
}

function startVisit(openingBalance: number): Earnings {
    return {
        openingBalance,
        sales: 0,
        bonuses: 0,
        gifts: 0,
        last: null,
        recent: [],
    };
}

/** A page sees no receipts from before it joined. Purchases can share
 *  an update with several payments, so only the balance reconciliation
 *  uses the difference between coin counts. */
export function useEarnings(coins: number | null) {
    const world = useWorld();
    const [totals, setTotals] = useState(() => startVisit(coins ?? 0));
    //  The room can send the next sale and spend in the same frame as
    //  a rejoin. Capture the snapshot before that change lands, keeping
    //  both payment listeners through the frame's event drain.
    useSetupEffect(
        (writer) => {
            const restart = () => {
                const openingBalance = readCoins(world);
                if (openingBalance === null) return;
                setTotals(startVisit(openingBalance));
            };
            const stopFirst = onTraitAdd(writer, WelcomesTrait, restart);
            const stopNext = onTraitChange(world, WelcomesTrait, restart);
            return () => {
                stopFirst();
                stopNext();
            };
        },
        [world],
    );
    useEvent(TreasuryReceiptEvent, ({ record }) => {
        const payment = { ...record, at: Date.now() };
        setTotals((before) => notePayment(before, payment));
    });
    useEvent(OpeningStepPaidEvent, ({ record }) => {
        const gift = record.coins;
        setTotals((before) => ({ ...before, gifts: before.gifts + gift }));
    });
    useEffect(() => {
        const timer = setInterval(() => {
            const cutoff = Date.now() - minute;
            setTotals((before) => {
                const first = before.recent[0];
                if (!first || first.at > cutoff) return before;
                return {
                    ...before,
                    recent: before.recent.filter(
                        (payment) => payment.at > cutoff,
                    ),
                };
            });
        }, 1000);
        return () => clearInterval(timer);
    }, []);
    const { sales, bonuses, gifts, openingBalance, recent, last } = totals;
    // Count only receipts seen in the last minute, even on a short visit.
    const perMinute = recent.reduce((sum, payment) => sum + payment.coins, 0);
    return {
        sales,
        bonuses,
        gifts,
        spent:
            coins === null
                ? 0
                : Math.max(0, openingBalance + sales + bonuses + gifts - coins),
        perMinute,
        receipt: last && describeSale(last),
    };
}
