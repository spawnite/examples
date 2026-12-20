import {
    ProductCatalogState,
    ProductOwnership,
    PurchaseOutcome,
    PurchaseReason,
    SubscribeOutcome,
    SubscribeReason,
    type ProductKey,
} from "@spawnite/engine";
import { PaintKey } from "../../../car/carLook";
import { garageWords, notInDeck, previewWords, shopWords } from "../words";
import {
    baseFixture,
    createFixtureSource,
    type FixturePresses,
    type FixtureState,
} from "../fixtureSource";
import type { CarShopSource } from "../source";

//  The named states the proof route opens, each a fixture of the
//  offers standing in for the platform. Every offer, price and answer here
//  is a fixture: nothing is registered or sold.

/** Which screen a proof state opens. */
export enum ProofScreen {
    Shop = "shop",
    Garage = "garage",
}

/** The detail's action a proof state presses once the page shows, to
 *  reach a state only a press reaches, such as a payment under way, and
 *  the line its answer shows. */
export interface ProofAct {
    line: string;
}

/** One state the proof route opens. */
export interface ProofState {
    name: string;
    screen: ProofScreen;
    state: FixtureState;
    presses?: FixturePresses;
    /** The offer the shop opens on. */
    initialKey?: ProductKey;
    /** Buttons the proof presses once the page shows, by their labels,
     *  such as a garage tab or a showroom scheme. */
    clickLabels?: readonly string[];
    /** The card the proof focuses after those presses, by its label. */
    focusLabel?: string;
    act?: ProofAct;
}

/** A press the platform never answers, so its wait stays on screen. */
function never<Value>(): Promise<Value> {
    return new Promise<Value>(() => undefined);
}

/** No live catalog has come: its first read failed. */
const catalogDown: FixtureState = { ...baseFixture, isReady: false };

const member = {
    isReady: true,
    isAvailable: false,
    isBenefitAllowed: true,
};

/** Every proof state, in the shop's order. */
export const proofStates: readonly ProofState[] = [
    {
        name: "Plus car, not a member",
        screen: ProofScreen.Shop,
        state: baseFixture,
    },
    {
        name: "Car to buy",
        screen: ProofScreen.Shop,
        state: baseFixture,
        initialKey: "predator",
    },
    {
        name: "Effect during a search",
        screen: ProofScreen.Shop,
        state: { ...baseFixture, isSearchHeld: true },
        initialKey: "pearlBloom",
    },
    {
        name: "Loading",
        screen: ProofScreen.Shop,
        state: { ...baseFixture, isReady: false },
        initialKey: "predator",
    },
    {
        name: "Payment pending",
        screen: ProofScreen.Shop,
        state: baseFixture,
        presses: { buy: never },
        initialKey: "predator",
        act: { line: shopWords.paymentPending },
    },
    {
        name: "Payment refused",
        screen: ProofScreen.Shop,
        state: baseFixture,
        presses: {
            buy: () =>
                Promise.resolve({
                    outcome: PurchaseOutcome.Unavailable,
                    reason: PurchaseReason.Blocked,
                }),
        },
        initialKey: "predator",
        act: { line: shopWords.paymentRefused },
    },
    {
        name: "Payment unconfirmed",
        screen: ProofScreen.Shop,
        state: baseFixture,
        presses: {
            buy: () =>
                Promise.resolve({
                    outcome: PurchaseOutcome.Unavailable,
                    reason: PurchaseReason.SessionChanged,
                }),
        },
        initialKey: "predator",
        act: { line: notInDeck.paymentUnconfirmed },
    },
    {
        name: "Bought, Equip apart",
        screen: ProofScreen.Shop,
        state: {
            ...baseFixture,
            owned: { predator: ProductOwnership.Bought },
        },
        initialKey: "predator",
    },
    {
        name: "Equipped",
        screen: ProofScreen.Shop,
        state: {
            ...baseFixture,
            owned: { predator: ProductOwnership.Bought },
            equipped: { body: "predator" },
        },
        initialKey: "predator",
    },
    {
        name: "Plus member",
        screen: ProofScreen.Shop,
        state: {
            ...baseFixture,
            subscription: member,
            owned: { nightTide: ProductOwnership.Subscription },
        },
    },
    {
        name: "Plus cannot start here",
        screen: ProofScreen.Shop,
        state: {
            ...baseFixture,
            subscription: { ...member, isBenefitAllowed: false },
        },
    },
    {
        name: "Plus pending",
        screen: ProofScreen.Shop,
        state: baseFixture,
        presses: {
            subscribe: () =>
                Promise.resolve({ outcome: SubscribeOutcome.Pending }),
        },
        act: { line: notInDeck.plusPending("Night Tide") },
    },
    {
        name: "Sale withdrawn",
        screen: ProofScreen.Shop,
        state: { ...baseFixture, notForSale: ["predator"] },
        initialKey: "predator",
    },
    {
        name: "Plus ended",
        screen: ProofScreen.Shop,
        state: {
            ...baseFixture,
            losses: [
                {
                    slot: "body",
                    key: "nightTide",
                    heldBy: ProductOwnership.Subscription,
                    isTold: false,
                    revision: 1,
                },
            ],
        },
    },
    {
        name: "Unavailable",
        screen: ProofScreen.Shop,
        state: { ...baseFixture, offers: [] },
    },
    {
        name: "Catalog failed",
        screen: ProofScreen.Shop,
        state: { ...catalogDown, catalogState: ProductCatalogState.Failed },
    },
    {
        name: "Catalog checking",
        screen: ProofScreen.Shop,
        state: { ...catalogDown, catalogState: ProductCatalogState.Pending },
    },
    {
        //  The fixture's read never answers, so the press reaches the
        //  failed-again line.
        name: "Catalog failed again",
        screen: ProofScreen.Shop,
        state: { ...catalogDown, catalogState: ProductCatalogState.Failed },
        clickLabels: [notInDeck.retry],
    },
    {
        name: "Catalog needs a press",
        screen: ProofScreen.Shop,
        state: {
            ...catalogDown,
            catalogState: ProductCatalogState.PressRequired,
        },
    },
    {
        name: "Catalog read unsupported",
        screen: ProofScreen.Shop,
        state: {
            ...catalogDown,
            catalogState: ProductCatalogState.Unsupported,
        },
    },
    {
        name: "Guest needs to sign in for Plus",
        screen: ProofScreen.Shop,
        state: baseFixture,
        presses: {
            subscribe: () =>
                Promise.resolve({
                    outcome: SubscribeOutcome.Unavailable,
                    reason: SubscribeReason.SignIn,
                }),
        },
        act: { line: notInDeck.signInToSubscribe },
    },
    {
        name: "Body, a member previews the Plus car",
        screen: ProofScreen.Garage,
        clickLabels: [garageWords.body],
        state: {
            ...baseFixture,
            subscription: member,
            owned: { nightTide: ProductOwnership.Subscription },
        },
        focusLabel: "Night Tide",
    },
    {
        name: "Paint, previewing teal",
        screen: ProofScreen.Garage,
        state: baseFixture,
        clickLabels: [garageWords.paint],
        focusLabel: "Teal",
    },
    {
        name: "Point effect owned",
        screen: ProofScreen.Garage,
        state: {
            ...baseFixture,
            owned: { pearlBloom: ProductOwnership.Bought },
        },
        clickLabels: [garageWords.pointEffect],
        focusLabel: "Pearl Bloom",
    },
    {
        name: "During a search",
        screen: ProofScreen.Garage,
        state: { ...baseFixture, isSearchHeld: true },
        focusLabel: "Flamingo",
    },
    {
        name: "Match found",
        screen: ProofScreen.Garage,
        clickLabels: [garageWords.body],
        state: {
            ...baseFixture,
            isSearchHeld: true,
            isMatchFound: true,
            owned: { predator: ProductOwnership.Bought },
        },
        focusLabel: "Predator",
    },
    {
        name: "Plus ended, back to stock",
        screen: ProofScreen.Garage,
        state: {
            ...baseFixture,
            losses: [
                {
                    slot: "body",
                    key: "nightTide",
                    heldBy: ProductOwnership.Subscription,
                    isTold: false,
                    revision: 1,
                },
            ],
        },
    },
    {
        name: "Plus renewed, choice restored",
        screen: ProofScreen.Garage,
        clickLabels: [garageWords.body],
        state: {
            ...baseFixture,
            subscription: member,
            owned: { nightTide: ProductOwnership.Subscription },
            equipped: { body: "nightTide" },
        },
    },
    {
        name: "Paint on a team, orange preview",
        screen: ProofScreen.Garage,
        state: { ...baseFixture, paint: PaintKey.Charcoal },
        clickLabels: [garageWords.paint, previewWords.orange],
    },
];

/** The source a proof state hands its page. */
export function createProofSource(proof: ProofState): CarShopSource {
    return createFixtureSource(proof.state, proof.presses);
}
