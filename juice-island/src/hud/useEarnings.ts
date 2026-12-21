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
import { nameFruit } from "../weather/weather";
import { toastSeconds } from "./useFreshLogLines";

const minute = 60_000;
const windowLength = 5 * minute;
//  Workers unload one bottle at a time. A pause separates two trips.
const batchGap = 1200;

interface Payment {
    at: number;
    coins: number;
}

interface Earnings {
    started: number;
    openingBalance: number;
    sales: number;
    bonuses: number;
    gifts: number;
    batches: number;
    last: (TreasuryReceipt & Payment) | null;
    recent: Payment[];
}

function notePayment(
    before: Earnings,
    receipt: TreasuryReceipt & Payment,
): Earnings {
    const { at, coins } = receipt;
    const recent = [
        ...before.recent.filter((payment) => payment.at > at - windowLength),
        { at, coins },
    ];
    if (receipt.count === 0)
        return { ...before, recent, bonuses: before.bonuses + coins };
    const last = before.last;
    const combined = last && at - last.at <= batchGap;
    const sale = { ...receipt };
    if (combined) {
        sale.coins += last.coins;
        sale.count += last.count;
        if (sale.cargo !== last.cargo) sale.cargo = "";
        if (!sale.cargo || sale.unit !== last.unit) sale.unit = 0;
    }
    return {
        ...before,
        recent,
        sales: before.sales + coins,
        batches: before.batches + (combined ? 0 : 1),
        last: sale,
    };
}

function describeSale({ count, coins, unit, cargo }: TreasuryReceipt) {
    if (!cargo) return `${count} items · +${coins}`;
    const name =
        boatRows.find((row) => row.juice.name === cargo)?.label ??
        nameFruit(cargo);
    return unit && count > 1
        ? `${count} ${name} × ${unit} = ${coins}`
        : `${count} ${name} · +${coins}`;
}

function startVisit(openingBalance: number, started: number): Earnings {
    return {
        openingBalance,
        started,
        sales: 0,
        bonuses: 0,
        gifts: 0,
        batches: 0,
        last: null,
        recent: [],
    };
}

/** A page sees no receipts from before it joined. Purchases can share
 *  an update with several payments, so only the balance reconciliation
 *  uses the difference between coin counts. */
export function useEarnings(coins: number | null) {
    const [now, setNow] = useState(Date.now);
    const world = useWorld();
    const [totals, setTotals] = useState(() => startVisit(coins ?? 0, now));
    //  The room can send the next sale and spend in the same frame as
    //  a rejoin. Capture the snapshot before that change lands, keeping
    //  both payment listeners through the frame's event drain.
    useSetupEffect(
        (writer) => {
            const restart = () => {
                const openingBalance = readCoins(world);
                if (openingBalance === null) return;
                const started = Date.now();
                setNow(started);
                setTotals(startVisit(openingBalance, started));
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
        setNow(payment.at);
        setTotals((before) => notePayment(before, payment));
    });
    useEvent(OpeningStepPaidEvent, ({ record }) => {
        const gift = record.coins;
        setTotals((before) => ({ ...before, gifts: before.gifts + gift }));
    });
    useEffect(() => {
        const timer = setInterval(() => setNow(Date.now()), 1000);
        return () => clearInterval(timer);
    }, []);
    const { sales, bonuses, gifts, openingBalance, recent, last, batches } =
        totals;
    const elapsed = Math.min(windowLength, now - totals.started);
    const gross = recent.reduce(
        (sum, payment) =>
            payment.at > now - windowLength ? sum + payment.coins : sum,
        0,
    );
    //  Don't extrapolate a first handful of fruit across a minute.
    const rate =
        batches >= 2 && elapsed >= minute / 2
            ? Math.round((gross * minute) / elapsed)
            : null;
    return {
        sales,
        bonuses,
        gifts,
        spent:
            coins === null
                ? 0
                : Math.max(0, openingBalance + sales + bonuses + gifts - coins),
        rate,
        seconds: Math.floor(elapsed / 1000),
        summary:
            rate !== null
                ? `≈${rate.toLocaleString("en")}/min`
                : last && `Last sale +${last.coins}`,
        receipt: last && describeSale(last),
        isFresh: last !== null && now - last.at < toastSeconds * 1000,
    };
}
