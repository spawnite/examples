// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    EquipRefusal,
    ProductOwnership,
    PurchaseOutcome,
    PurchaseReason,
    SignInOutcome,
    SignInRefusal,
    SubscribeOutcome,
    SubscribeReason,
} from "@spawnite/engine";
import {
    ActionKind,
    OfferTaskKind,
    readOfferView,
    StatusKind,
    type OfferFacts,
} from "../../../src/hud/carShop/offers";
import { notInDeck, shopWords } from "../../../src/hud/carShop/words";

//  The offer as a card and its detail draw it, for each state of the
//  platform's answers and the page's own presses.

const plusSkin: OfferFacts = {
    key: "nightTide",
    name: "Night Tide",
    isPlusOnly: true,
    isForSale: false,
    isReady: true,
    ownership: null,
    isEquipped: false,
    isPlusMember: false,
    canSubscribe: true,
    isSearchHeld: false,
    task: null,
};

const pricedSkin: OfferFacts = {
    ...plusSkin,
    key: "predator",
    name: "Predator",
    isPlusOnly: false,
    isForSale: true,
    price: 300,
    canSubscribe: false,
};

describe("readOfferView", () => {
    it("offers Get Plus on a Plus item to a player who is not a member", () => {
        const view = readOfferView(plusSkin);
        expect(view.status).toEqual({
            kind: StatusKind.PlusExclusive,
            text: notInDeck.plusExclusive,
        });
        expect(view.action).toEqual({
            kind: ActionKind.GetPlus,
            label: shopWords.getPlus,
            isEnabled: true,
        });
    });

    it("keeps Get Plus in place, closed, where Plus cannot start here", () => {
        const view = readOfferView({ ...plusSkin, canSubscribe: false });
        expect(view.action.kind).toBe(ActionKind.GetPlus);
        expect(view.action.isEnabled).toBe(false);
        expect(view.line).toBe(notInDeck.plusCannotStart);
    });

    it("waits only while sign-in is open and removes an action that cannot open again", () => {
        const waiting = readOfferView({
            ...plusSkin,
            task: { kind: OfferTaskKind.SignIn, answer: null },
        });
        expect(waiting.action).toEqual({
            kind: ActionKind.SignIn,
            label: "Sign in",
            isEnabled: false,
        });
        for (const answer of [
            { outcome: SignInOutcome.DoneOnNewPage, refusal: null },
            { outcome: SignInOutcome.Refused, refusal: SignInRefusal.Declined },
            {
                outcome: SignInOutcome.Refused,
                refusal: SignInRefusal.Unavailable,
            },
            { outcome: SignInOutcome.Refused, refusal: SignInRefusal.Unknown },
        ] as const) {
            const final = readOfferView({
                ...plusSkin,
                task: { kind: OfferTaskKind.SignIn, answer },
            });
            expect(final.action).toEqual({
                kind: ActionKind.None,
                label: null,
                isEnabled: false,
            });
        }
    });

    it("offers Equip on a Plus item to a member", () => {
        const view = readOfferView({
            ...plusSkin,
            isPlusMember: true,
            ownership: ProductOwnership.Subscription,
            canSubscribe: false,
        });
        expect(view.status.text).toBe(shopWords.includedWithPlus);
        expect(view.action).toMatchObject({
            kind: ActionKind.Equip,
            isEnabled: true,
        });
    });

    it("shows the live price on the card and the button", () => {
        const view = readOfferView(pricedSkin);
        expect(view.status).toEqual({
            kind: StatusKind.Price,
            text: "300 Spawnites",
        });
        expect(view.action).toEqual({
            kind: ActionKind.Buy,
            label: "Buy · 300 Spawnites",
            isEnabled: true,
        });
    });

    it("draws a neutral, closed action while the platform's reads load", () => {
        const view = readOfferView({ ...pricedSkin, isReady: false });
        expect(view.status.kind).toBe(StatusKind.Loading);
        expect(view.action).toMatchObject({
            kind: ActionKind.None,
            label: notInDeck.loading,
            isEnabled: false,
        });
    });

    it("marks an owned item Owned with Equip, and a worn one Equipped", () => {
        const owned = readOfferView({
            ...pricedSkin,
            ownership: ProductOwnership.Bought,
        });
        expect(owned.status.text).toBe(shopWords.owned);
        expect(owned.action.kind).toBe(ActionKind.Equip);
        const worn = readOfferView({
            ...pricedSkin,
            ownership: ProductOwnership.Bought,
            isEquipped: true,
        });
        expect(worn.status.text).toBe(shopWords.equipped);
        expect(worn.action).toMatchObject({
            kind: ActionKind.Equipped,
            isEnabled: false,
        });
    });

    it("closes a lost sale in place, keeping what the player owns", () => {
        const lost = readOfferView({ ...pricedSkin, isForSale: false });
        expect(lost.status.text).toBe(notInDeck.notForSale);
        expect(lost.action).toMatchObject({
            kind: ActionKind.Buy,
            isEnabled: false,
        });
        //  The closed Buy keeps its label and says why it closed.
        expect(lost.action.label).toBe(`${shopWords.buy} · 300 Spawnites`);
        expect(lost.line).toBe(notInDeck.noLongerSold("Predator"));
        const kept = readOfferView({
            ...pricedSkin,
            isForSale: false,
            ownership: ProductOwnership.Bought,
        });
        expect(kept.action).toMatchObject({
            kind: ActionKind.Equip,
            isEnabled: true,
        });
    });

    it("says a sale closed after a payment answer, beside what the answer said", () => {
        const refused = readOfferView({
            ...pricedSkin,
            isForSale: false,
            task: {
                kind: OfferTaskKind.Bought,
                outcome: PurchaseOutcome.Unavailable,
                reason: PurchaseReason.Blocked,
            },
        });
        expect(refused.line).toBe(
            `${shopWords.paymentRefused} ${notInDeck.noLongerSold("Predator")}`,
        );
        const closed = readOfferView({
            ...pricedSkin,
            isForSale: false,
            task: {
                kind: OfferTaskKind.Bought,
                outcome: PurchaseOutcome.Cancelled,
            },
        });
        expect(closed.line).toBe(notInDeck.noLongerSold("Predator"));
        //  A checkout still out keeps its wait, so its answer lands.
        const pending = readOfferView({
            ...pricedSkin,
            isForSale: false,
            task: { kind: OfferTaskKind.Buying },
        });
        expect(pending.line).toBe(shopWords.paymentPending);
    });

    it("pauses buying and equipping during a search, with the reason", () => {
        for (const facts of [
            pricedSkin,
            plusSkin,
            { ...pricedSkin, ownership: ProductOwnership.Bought },
        ]) {
            const view = readOfferView({ ...facts, isSearchHeld: true });
            expect(view.action.isEnabled).toBe(false);
            expect(view.line).toBe(shopWords.duringSearch);
        }
    });

    it("waits on a payment with its button closed", () => {
        const view = readOfferView({
            ...pricedSkin,
            task: { kind: OfferTaskKind.Buying },
        });
        expect(view.action.isEnabled).toBe(false);
        expect(view.line).toBe(shopWords.paymentPending);
    });

    it("says a refused payment charged nothing, and a closed sheet nothing", () => {
        const refused = readOfferView({
            ...pricedSkin,
            task: {
                kind: OfferTaskKind.Bought,
                outcome: PurchaseOutcome.Unavailable,
                reason: PurchaseReason.Blocked,
            },
        });
        expect(refused.line).toBe(shopWords.paymentRefused);
        expect(refused.action.isEnabled).toBe(true);
        const cancelled = readOfferView({
            ...pricedSkin,
            task: {
                kind: OfferTaskKind.Bought,
                outcome: PurchaseOutcome.Cancelled,
            },
        });
        expect(cancelled.line).toBeNull();
    });

    it("quiets Buy while a payment's answer did not come back, so the line leads", () => {
        const after = (reason: PurchaseReason) =>
            readOfferView({
                ...pricedSkin,
                task: {
                    kind: OfferTaskKind.Bought,
                    outcome: PurchaseOutcome.Unavailable,
                    reason,
                },
            });
        expect(after(PurchaseReason.SessionChanged).isActionQuiet).toBe(true);
        expect(after(PurchaseReason.SessionChanged).action.isEnabled).toBe(
            true,
        );
        expect(after(PurchaseReason.Blocked).isActionQuiet).toBe(false);
        expect(readOfferView(pricedSkin).isActionQuiet).toBe(false);
    });

    it("drops the unsure line and the quiet once the item turns up owned", () => {
        const owned = readOfferView({
            ...pricedSkin,
            ownership: ProductOwnership.Bought,
            task: {
                kind: OfferTaskKind.Bought,
                outcome: PurchaseOutcome.Unavailable,
                reason: PurchaseReason.SessionChanged,
            },
        });
        expect(owned.action.kind).toBe(ActionKind.Equip);
        expect(owned.isActionQuiet).toBe(false);
        expect(owned.line).toBe(notInDeck.bought("Predator"));
    });

    it("ends the returned line before a closed sale's reason", () => {
        const view = readOfferView({
            ...pricedSkin,
            isForSale: false,
            task: {
                kind: OfferTaskKind.Bought,
                outcome: PurchaseOutcome.Returned,
            },
        });
        expect(view.line).toBe(
            `${notInDeck.returned} ${notInDeck.noLongerSold("Predator")}`,
        );
        expect(notInDeck.returned.endsWith(".")).toBe(true);
    });

    it("points a buyer to the app without suggesting a second payment", () => {
        const task = {
            kind: OfferTaskKind.Bought,
            outcome: PurchaseOutcome.Unavailable,
            reason: PurchaseReason.NotInApp,
        } as const;
        const view = readOfferView({ ...pricedSkin, task });
        expect(view.line).toBe("Buy this item in the Spawnite app.");
        expect(view.action.kind).toBe(ActionKind.None);
        const owned = readOfferView({
            ...pricedSkin,
            task,
            ownership: ProductOwnership.Bought,
        });
        expect(owned.line).toBeNull();
        expect(owned.action.kind).toBe(ActionKind.Equip);
    });

    it("claims nothing about money where the platform never confirmed the refusal", () => {
        //  An interrupted session can settle a purchase as
        //  unavailable whatever happened to it, so its line names no
        //  charge.
        const bought = (reason?: PurchaseReason) =>
            readOfferView({
                ...pricedSkin,
                task: {
                    kind: OfferTaskKind.Bought,
                    outcome: PurchaseOutcome.Unavailable,
                    reason,
                },
            }).line;
        for (const reason of [
            PurchaseReason.SessionChanged,
            PurchaseReason.Unknown,
            undefined,
        ])
            expect(bought(reason)).toBe(notInDeck.paymentUnconfirmed);
        const subscribed = (reason?: SubscribeReason) =>
            readOfferView({
                ...plusSkin,
                task: {
                    kind: OfferTaskKind.Subscribed,
                    outcome: SubscribeOutcome.Unavailable,
                    reason,
                },
            }).line;
        // Only Buy opens the platform's sign-in sheet.
        expect(bought(PurchaseReason.SignIn)).toBeNull();
        expect(subscribed(SubscribeReason.SignIn)).toBe(
            "Sign in to subscribe.",
        );
        expect(subscribed(SubscribeReason.SessionChanged)).toBe(
            notInDeck.plusCannotStart,
        );
        expect(subscribed(undefined)).toBe(notInDeck.plusCannotStart);
        expect(subscribed(SubscribeReason.Blocked)).toBe(
            notInDeck.plusUnavailable,
        );
    });

    it("lets what the player holds now outrank an earlier answer", () => {
        const refunded = readOfferView({
            ...pricedSkin,
            task: {
                kind: OfferTaskKind.Bought,
                outcome: PurchaseOutcome.Bought,
            },
        });
        expect(refunded.line).toBeNull();
        expect(refunded.action).toMatchObject({
            kind: ActionKind.Buy,
            isEnabled: true,
        });
        const lapsed = readOfferView({
            ...plusSkin,
            task: {
                kind: OfferTaskKind.Subscribed,
                outcome: SubscribeOutcome.Subscribed,
            },
        });
        expect(lapsed.line).toBeNull();
        const pending = readOfferView({
            ...plusSkin,
            task: {
                kind: OfferTaskKind.Subscribed,
                outcome: SubscribeOutcome.Pending,
            },
        });
        //  A sheet that answered Pending has closed: Get Plus opens
        //  again, and the platform reopens its checkout.
        expect(pending.action).toMatchObject({
            kind: ActionKind.GetPlus,
            isEnabled: true,
        });
        expect(pending.line).toBe(notInDeck.plusPending("Night Tide"));
        const arrived = readOfferView({
            ...plusSkin,
            isPlusMember: true,
            ownership: ProductOwnership.Subscription,
            task: {
                kind: OfferTaskKind.Subscribed,
                outcome: SubscribeOutcome.Pending,
            },
        });
        expect(arrived.line).toBeNull();
        expect(arrived.action.kind).toBe(ActionKind.Equip);
    });

    it("withdraws a pending Plus promise once the item leaves Plus", () => {
        const withdrawn = readOfferView({
            ...plusSkin,
            isPlusOnly: false,
            task: {
                kind: OfferTaskKind.Subscribed,
                outcome: SubscribeOutcome.Pending,
            },
        });
        expect(withdrawn.status.kind).toBe(StatusKind.NotForSale);
        expect(withdrawn.line).toBe(notInDeck.noLongerSold("Night Tide"));
    });

    it("says the Spawnites went back on a returned purchase", () => {
        const view = readOfferView({
            ...pricedSkin,
            task: {
                kind: OfferTaskKind.Bought,
                outcome: PurchaseOutcome.Returned,
            },
        });
        expect(view.line).toBe(notInDeck.returned);
    });

    it("says a bought item is the player's, and offers Equip apart", () => {
        const view = readOfferView({
            ...pricedSkin,
            ownership: ProductOwnership.Bought,
            task: {
                kind: OfferTaskKind.Bought,
                outcome: PurchaseOutcome.Bought,
            },
        });
        expect(view.line).toBe(notInDeck.bought("Predator"));
        expect(view.action.kind).toBe(ActionKind.Equip);
    });

    it("names Get Plus after a pending answer as a reopened checkout", () => {
        const view = readOfferView({
            ...plusSkin,
            task: {
                kind: OfferTaskKind.Subscribed,
                outcome: SubscribeOutcome.Pending,
            },
        });
        expect(view.action).toMatchObject({
            kind: ActionKind.GetPlus,
            label: notInDeck.reopenCheckout,
            isEnabled: true,
        });
        expect(readOfferView(plusSkin).action.label).toBe(shopWords.getPlus);
    });

    it("reads each subscribe answer", () => {
        const answer = (outcome: SubscribeOutcome) =>
            readOfferView({
                ...plusSkin,
                task: { kind: OfferTaskKind.Subscribed, outcome },
            }).line;
        expect(answer(SubscribeOutcome.Pending)).toBe(
            notInDeck.plusPending("Night Tide"),
        );
        expect(answer(SubscribeOutcome.Unavailable)).toBe(
            notInDeck.plusCannotStart,
        );
        expect(answer(SubscribeOutcome.Cancelled)).toBeNull();
    });

    it("reads each equip answer", () => {
        const owned = { ...pricedSkin, ownership: ProductOwnership.Bought };
        const answer = (refusal: EquipRefusal | null | "failed") =>
            readOfferView({
                ...owned,
                task: { kind: OfferTaskKind.Equipped, refusal },
            });
        expect(answer(null).line).toBeNull();
        expect(answer(EquipRefusal.NotArrived).line).toBe(
            notInDeck.notOnYet("Predator", false),
        );
        expect(answer(EquipRefusal.NotOwned).line).toBe(
            notInDeck.notOwned("Predator"),
        );
        expect(answer("failed").line).toBe(
            notInDeck.notOnYet("Predator", false),
        );
        const equipping = readOfferView({
            ...owned,
            task: { kind: OfferTaskKind.Equipping },
        });
        expect(equipping.action.isEnabled).toBe(false);
        expect(equipping.line).toBe(notInDeck.equipping);
    });

    it("puts the search's reason over any earlier answer", () => {
        const view = readOfferView({
            ...pricedSkin,
            isSearchHeld: true,
            task: {
                kind: OfferTaskKind.Bought,
                outcome: PurchaseOutcome.Unavailable,
            },
        });
        expect(view.line).toBe(shopWords.duringSearch);
    });
});
