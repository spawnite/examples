import {
    PurchaseOutcome,
    SignInOutcome,
    SignInRefusal,
    SubscribeOutcome,
    SubscriberAccess,
    type ProductKey,
} from "@spawnite/engine";
import { useCallback, useEffect, useRef, useState } from "react";
import { OfferTaskKind, type OfferFacts, type OfferTask } from "./offers";
import type { CarShopSource, ShopOffer, ShopSlot } from "./source";

//  The page's own presses and their answers, by offer, and the facts each
//  offer's view reads. A purchase never equips by itself: a match that
//  claims the player while the platform's sheet is open keeps the receipt
//  and the ownership, and the player equips apart.

/** The task key of a slot's free row, which clears the slot. */
export function readStockTaskKey(slot: ShopSlot): string {
    return `stock:${slot}`;
}

/** The presses, and the answers the page last heard. Each press settles
 *  once its answer is written. */
export interface OfferTasks {
    tasks: Readonly<Partial<Record<string, OfferTask>>>;
    buy: (key: ProductKey) => Promise<void>;
    signIn: (key: ProductKey) => Promise<void>;
    subscribe: (key: ProductKey) => Promise<void>;
    equip: (key: ProductKey) => Promise<void>;
    /** Clears `slot`, the free row's equip. */
    unequip: (slot: ShopSlot) => Promise<void>;
}

/** The presses for `source`, each answer kept while the page shows. */
export function useOfferTasks(source: CarShopSource): OfferTasks {
    const [tasks, setTasks] = useState<Partial<Record<string, OfferTask>>>({});
    const isMountedRef = useRef(true);
    useEffect(() => {
        isMountedRef.current = true;
        return () => {
            isMountedRef.current = false;
        };
    }, []);
    const write = useCallback((key: string, task: OfferTask | undefined) => {
        if (isMountedRef.current)
            setTasks((before) => ({ ...before, [key]: task }));
    }, []);
    const {
        buy,
        signIn,
        subscribe,
        equip,
        unequip,
        ownership,
        product,
        offers,
    } = source;
    const isPlusMember = source.subscription.isBenefitAllowed;
    //  A Plus answer is retired once the item arrives, so a lapse later
    //  in the visit opens Get Plus with no stale line.
    useEffect(() => {
        const arrived = offers.filter(
            ({ key }) =>
                (tasks[key]?.kind === OfferTaskKind.Subscribed ||
                    tasks[key]?.kind === OfferTaskKind.SignIn) &&
                (ownership(key) !== null ||
                    (isPlusMember &&
                        product(key).subscribers ===
                            SubscriberAccess.Exclusive)),
        );
        if (arrived.length === 0) return;
        setTasks((before) => {
            const after = { ...before };
            for (const { key } of arrived) delete after[key];
            return after;
        });
    }, [tasks, offers, ownership, product, isPlusMember]);
    return {
        tasks,
        buy: useCallback(
            (key) => {
                write(key, { kind: OfferTaskKind.Buying });
                return buy(key).then(
                    (result) =>
                        write(key, {
                            kind: OfferTaskKind.Bought,
                            outcome: result.outcome,
                            reason: result.reason,
                        }),
                    () =>
                        write(key, {
                            kind: OfferTaskKind.Bought,
                            outcome: PurchaseOutcome.Unavailable,
                        }),
                );
            },
            [buy, write],
        ),
        signIn: useCallback(
            async (key) => {
                // The popup must open on the player's own press. Signing in
                // never starts a subscription on the player's behalf.
                write(key, { kind: OfferTaskKind.SignIn, answer: null });
                const answer = await signIn().catch(() => ({
                    outcome: SignInOutcome.Refused as const,
                    refusal: SignInRefusal.SignInFailed,
                }));
                write(
                    key,
                    answer.outcome === SignInOutcome.Done
                        ? undefined
                        : { kind: OfferTaskKind.SignIn, answer },
                );
            },
            [signIn, write],
        ),
        subscribe: useCallback(
            (key) => {
                write(key, { kind: OfferTaskKind.Subscribing });
                return subscribe().then(
                    (result) =>
                        write(key, {
                            kind: OfferTaskKind.Subscribed,
                            outcome: result.outcome,
                            reason: result.reason,
                        }),
                    () =>
                        write(key, {
                            kind: OfferTaskKind.Subscribed,
                            outcome: SubscribeOutcome.Unavailable,
                        }),
                );
            },
            [subscribe, write],
        ),
        equip: useCallback(
            (key) => {
                write(key, { kind: OfferTaskKind.Equipping });
                return equip(key).then(
                    (refusal) =>
                        write(key, { kind: OfferTaskKind.Equipped, refusal }),
                    () =>
                        write(key, {
                            kind: OfferTaskKind.Equipped,
                            refusal: "failed",
                        }),
                );
            },
            [equip, write],
        ),
        unequip: useCallback(
            (slot) => {
                const key = readStockTaskKey(slot);
                write(key, { kind: OfferTaskKind.Equipping });
                return unequip(slot).then(
                    () =>
                        write(key, {
                            kind: OfferTaskKind.Equipped,
                            refusal: null,
                        }),
                    () =>
                        write(key, {
                            kind: OfferTaskKind.Equipped,
                            refusal: "failed",
                        }),
                );
            },
            [unequip, write],
        ),
    };
}

/** The facts `offer`'s view reads from `source` and the page's tasks. */
export function readOfferFacts(
    source: CarShopSource,
    offer: ShopOffer,
    tasks: OfferTasks["tasks"],
): OfferFacts {
    const product = source.product(offer.key);
    const isPlusOnly = product.subscribers === SubscriberAccess.Exclusive;
    return {
        key: offer.key,
        name: product.name,
        price: product.price,
        isPlusOnly,
        isForSale: product.isForSale,
        isReady: source.isReady && (!isPlusOnly || source.subscription.isReady),
        ownership: source.ownership(offer.key),
        isEquipped: source.equipped(offer.slot) === offer.key,
        isPlusMember: source.subscription.isBenefitAllowed,
        canSubscribe: source.subscription.isAvailable,
        isSearchHeld: source.isSearchHeld,
        task: tasks[offer.key] ?? null,
    };
}
