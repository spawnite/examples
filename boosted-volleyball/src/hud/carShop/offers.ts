import {
    EquipRefusal,
    ProductOwnership,
    PurchaseOutcome,
    PurchaseReason,
    SignInOutcome,
    SignInRefusal,
    type SignInResult,
    SubscribeOutcome,
    SubscribeReason,
} from "@spawnite/engine";
import { notInDeck, shopWords } from "./words";

//  One offer as its card and its detail draw it, from the platform's
//  answers and the page's own presses, apart from the look: every state
//  the shop and the garage show keeps its card, its action and its line in
//  the same places, so a state changes words, never the layout.

/** Whether buying and equipping pause while the party holds a search
 *  ticket. Browsing and previewing stay open. The pause prevents an
 *  equipment change between claiming the match and starting it. */
export const isEquipPausedWhileSearching = true;

/** What the card's status shows. */
export enum StatusKind {
    Loading = "loading",
    PlusExclusive = "plus-exclusive",
    IncludedWithPlus = "included-with-plus",
    Price = "price",
    Owned = "owned",
    Equipped = "equipped",
    NotForSale = "not-for-sale",
}

/** The one primary action an offer's detail holds. */
export enum ActionKind {
    None = "none",
    SignIn = "sign-in",
    GetPlus = "get-plus",
    Buy = "buy",
    Equip = "equip",
    Equipped = "equipped",
}

/** A press the page sent for this offer, or the answer it last heard. */
export enum OfferTaskKind {
    Buying = "buying",
    Bought = "bought",
    SignIn = "sign-in",
    Subscribing = "subscribing",
    Subscribed = "subscribed",
    Equipping = "equipping",
    Equipped = "equipped",
}

/** A press in flight, or its answer: `failed` is an equip whose answer
 *  never came, which the page reads again rather than sends again. */
export type OfferTask =
    | { kind: OfferTaskKind.Buying }
    | {
          kind: OfferTaskKind.Bought;
          outcome: PurchaseOutcome;
          reason?: PurchaseReason;
      }
    | { kind: OfferTaskKind.SignIn; answer: SignInResult | null }
    | { kind: OfferTaskKind.Subscribing }
    | {
          kind: OfferTaskKind.Subscribed;
          outcome: SubscribeOutcome;
          reason?: SubscribeReason;
      }
    | { kind: OfferTaskKind.Equipping }
    | { kind: OfferTaskKind.Equipped; refusal: EquipRefusal | null | "failed" };

/** What an offer's view reads. */
export interface OfferFacts {
    key: string;
    /** The live name, as the platform sells it. */
    name: string;
    /** The live price in Spawnites, for an item sold for them. */
    price?: number;
    /** Exclusive to Spawnite Plus: never sold, given to members. */
    isPlusOnly: boolean;
    isForSale: boolean;
    /** Whether the platform's reads of ownership and the catalog, and of
     *  the subscription for a Plus item, have come. */
    isReady: boolean;
    ownership: ProductOwnership | null;
    isEquipped: boolean;
    isPlusMember: boolean;
    /** Whether a Get Plus can open the platform's sheet here now. */
    canSubscribe: boolean;
    isSearchHeld: boolean;
    task: OfferTask | null;
}

/** The card's status. */
export interface OfferStatus {
    kind: StatusKind;
    text: string;
}

/** The detail's primary action, kept in place when it is closed. */
export type OfferAction =
    | { kind: ActionKind; label: string; isEnabled: boolean }
    | { kind: ActionKind.None; label: null; isEnabled: false };

/** An offer as it draws. */
export interface OfferView {
    status: OfferStatus;
    action: OfferAction;
    /** The state's line under the action: a reason, a wait or an answer. */
    line: string | null;
    /** Whether the action draws in the secondary style, so the line leads:
     *  after a payment whose answer did not come back, a second Buy may
     *  charge twice. */
    isActionQuiet: boolean;
}

/** A price in Spawnites, as the deck writes it. */
export function writeSpawnites(price: number): string {
    return `${price.toLocaleString("en-US")} Spawnites`;
}

/** Whether the player holds the item, bought or through Plus. */
function isHeld(facts: OfferFacts): boolean {
    return facts.ownership !== null || (facts.isPlusOnly && facts.isPlusMember);
}

function readStatus(facts: OfferFacts): OfferStatus {
    if (!facts.isReady) return { kind: StatusKind.Loading, text: "" };
    if (facts.isEquipped)
        return { kind: StatusKind.Equipped, text: shopWords.equipped };
    if (facts.ownership === ProductOwnership.Bought)
        return { kind: StatusKind.Owned, text: shopWords.owned };
    if (facts.isPlusOnly)
        return isHeld(facts)
            ? {
                  kind: StatusKind.IncludedWithPlus,
                  text: shopWords.includedWithPlus,
              }
            : { kind: StatusKind.PlusExclusive, text: notInDeck.plusExclusive };
    if (facts.ownership === ProductOwnership.Subscription)
        return {
            kind: StatusKind.IncludedWithPlus,
            text: shopWords.includedWithPlus,
        };
    if (!facts.isForSale || facts.price === undefined)
        return { kind: StatusKind.NotForSale, text: notInDeck.notForSale };
    return { kind: StatusKind.Price, text: writeSpawnites(facts.price) };
}

/** Whether a press for this offer waits on its answer. A Plus sheet that
 *  answered Pending has closed, so Get Plus opens again and the platform
 *  reopens its checkout. */
export function isWaitingForOffer(facts: OfferFacts): boolean {
    const task = facts.task;
    return (
        task?.kind === OfferTaskKind.Buying ||
        task?.kind === OfferTaskKind.Subscribing ||
        (task?.kind === OfferTaskKind.SignIn && task.answer === null) ||
        task?.kind === OfferTaskKind.Equipping
    );
}

/** An interrupted purchase can still arrive. */
const unconfirmedPurchases: ReadonlySet<PurchaseReason | undefined> = new Set([
    PurchaseReason.SessionChanged,
    PurchaseReason.Unknown,
    undefined,
]);
const unconfirmedSubscribes: ReadonlySet<SubscribeReason | undefined> = new Set(
    [
        SubscribeReason.SessionChanged,
        SubscribeReason.NotInApp,
        SubscribeReason.Unknown,
        undefined,
    ],
);

// Only a purchase opens the app's sign-in sheet. Plus leaves a
// guest on the page, where a new press can open sign-in.
function readGuestAction(task: OfferTask | null) {
    if (
        task?.kind === OfferTaskKind.Subscribed &&
        task.outcome === SubscribeOutcome.Unavailable &&
        task.reason === SubscribeReason.SignIn
    )
        return { line: notInDeck.signInToSubscribe, showSignIn: true };
    if (task?.kind !== OfferTaskKind.SignIn) return null;
    const answer = task.answer;
    if (!answer) return { line: notInDeck.signingIn, showSignIn: true };
    switch (answer.outcome) {
        case SignInOutcome.Done:
            return null;
        case SignInOutcome.Cancelled:
        case SignInOutcome.HandedOff:
            return { line: notInDeck.signInToSubscribe, showSignIn: true };
        case SignInOutcome.DoneOnNewPage:
            return { line: notInDeck.signedIn, showSignIn: false };
        case SignInOutcome.Refused:
            // A pad press cannot give the browser permission to open a popup.
            if (answer.refusal === SignInRefusal.PopupBlocked)
                return { line: notInDeck.popupBlocked, showSignIn: true };
            return answer.refusal === SignInRefusal.SignInFailed
                ? { line: notInDeck.signInFailed, showSignIn: true }
                : { line: notInDeck.signInClosed, showSignIn: false };
    }
}

function readAction(facts: OfferFacts): OfferAction {
    if (!facts.isReady)
        return {
            kind: ActionKind.None,
            label: notInDeck.loading,
            isEnabled: false,
        };
    if (facts.isEquipped)
        return {
            kind: ActionKind.Equipped,
            label: shopWords.equipped,
            isEnabled: false,
        };
    const isOpen = !waitsOnSearch(facts) && !isWaitingForOffer(facts);
    if (isHeld(facts))
        return {
            kind: ActionKind.Equip,
            label: shopWords.equip,
            isEnabled: isOpen,
        };
    if (facts.isPlusOnly)
        return {
            kind: ActionKind.GetPlus,
            //  After a Pending answer the platform reopens its checkout,
            //  which a fresh Get Plus would not say.
            label:
                facts.task?.kind === OfferTaskKind.Subscribed &&
                facts.task.outcome === SubscribeOutcome.Pending
                    ? notInDeck.reopenCheckout
                    : shopWords.getPlus,
            isEnabled: isOpen && facts.canSubscribe,
        };
    //  A withdrawn sale keeps its last price on the closed button, so the
    //  button keeps its size and its line says why it closed.
    return {
        kind: ActionKind.Buy,
        label:
            facts.price === undefined
                ? shopWords.buy
                : `${shopWords.buy} · ${writeSpawnites(facts.price)}`,
        isEnabled: isOpen && facts.isForSale && facts.price !== undefined,
    };
}

/** Whether the search's pause holds this offer's action. */
function waitsOnSearch(facts: OfferFacts): boolean {
    return isEquipPausedWhileSearching && facts.isSearchHeld;
}

/** The line a press's answer leaves, or null where it says nothing. */
function readTaskLine(facts: OfferFacts): string | null {
    const task = facts.task;
    switch (task?.kind) {
        case OfferTaskKind.Buying:
        case OfferTaskKind.Subscribing:
            return shopWords.paymentPending;
        case OfferTaskKind.Equipping:
            return notInDeck.equipping;
        case OfferTaskKind.Bought:
            switch (task.outcome) {
                //  What the player holds now outranks an earlier answer, so
                //  a refund or a lapse since takes the line back.
                case PurchaseOutcome.Bought:
                case PurchaseOutcome.Queued:
                    return isHeld(facts) ? notInDeck.bought(facts.name) : null;
                case PurchaseOutcome.Returned:
                    return notInDeck.returned;
                case PurchaseOutcome.Unavailable:
                    if (
                        task.reason === PurchaseReason.SignIn ||
                        task.reason === PurchaseReason.NotInApp
                    )
                        return null;
                    //  An unsure answer the item's arrival settles.
                    if (!unconfirmedPurchases.has(task.reason))
                        return shopWords.paymentRefused;
                    return isHeld(facts)
                        ? notInDeck.bought(facts.name)
                        : notInDeck.paymentUnconfirmed;
                case PurchaseOutcome.Cancelled:
                    return null;
            }
            return null;
        case OfferTaskKind.Subscribed:
            switch (task.outcome) {
                case SubscribeOutcome.Subscribed:
                    return facts.isPlusMember ? notInDeck.plusStarted : null;
                //  The promise holds only while Plus still gives the item.
                case SubscribeOutcome.Pending:
                    return isHeld(facts) || !facts.isPlusOnly
                        ? null
                        : notInDeck.plusPending(facts.name);
                case SubscribeOutcome.Unavailable:
                    if (task.reason === SubscribeReason.SignIn) return null;
                    return unconfirmedSubscribes.has(task.reason)
                        ? notInDeck.plusCannotStart
                        : notInDeck.plusUnavailable;
                case SubscribeOutcome.Cancelled:
                    return null;
            }
            return null;
        case OfferTaskKind.Equipped:
            switch (task.refusal) {
                case null:
                    return null;
                case EquipRefusal.NotOwned:
                case EquipRefusal.RequiredNotOwned:
                    return notInDeck.notOwned(facts.name);
                case EquipRefusal.NoSlot:
                    return notInDeck.noSlot(facts.name);
                case EquipRefusal.NotArrived:
                case "failed":
                    return notInDeck.notOnYet(facts.name, false);
            }
            return null;
        case OfferTaskKind.SignIn:
        case undefined:
            return null;
    }
}

function readLine(facts: OfferFacts, action: OfferAction): string | null {
    if (
        waitsOnSearch(facts) &&
        action.kind !== ActionKind.Equipped &&
        action.kind !== ActionKind.None
    )
        return shopWords.duringSearch;
    const taskLine = readTaskLine(facts);
    //  A sale closed after an answer says why Buy closed, beside what the
    //  answer said of the money. A checkout still out keeps its wait.
    if (
        action.kind === ActionKind.Buy &&
        !facts.isForSale &&
        !isWaitingForOffer(facts)
    ) {
        const closed = notInDeck.noLongerSold(facts.name);
        return taskLine === null ? closed : `${taskLine} ${closed}`;
    }
    if (taskLine !== null) return taskLine;
    if (action.kind === ActionKind.GetPlus && !facts.canSubscribe)
        return notInDeck.plusCannotStart;
    return null;
}

/** The offer `facts` as its card and detail draw it. */
export function readOfferView(facts: OfferFacts): OfferView {
    const action = readAction(facts);
    // A missing app and a closed app channel can give the same answer.
    // Point to the store without making a claim about the balance.
    if (
        action.kind === ActionKind.Buy &&
        facts.isForSale &&
        facts.task?.kind === OfferTaskKind.Bought &&
        facts.task.outcome === PurchaseOutcome.Unavailable &&
        facts.task.reason === PurchaseReason.NotInApp
    )
        return {
            status: readStatus(facts),
            action: { kind: ActionKind.None, label: null, isEnabled: false },
            line: notInDeck.buyInApp,
            isActionQuiet: false,
        };
    const guest =
        action.kind === ActionKind.GetPlus ? readGuestAction(facts.task) : null;
    if (guest)
        return {
            status: readStatus(facts),
            action: guest.showSignIn
                ? {
                      kind: ActionKind.SignIn,
                      label: notInDeck.signIn,
                      isEnabled: action.isEnabled,
                  }
                : { kind: ActionKind.None, label: null, isEnabled: false },
            line: waitsOnSearch(facts) ? shopWords.duringSearch : guest.line,
            isActionQuiet: false,
        };
    return {
        status: readStatus(facts),
        action,
        line: readLine(facts, action),
        isActionQuiet:
            action.kind === ActionKind.Buy &&
            facts.task?.kind === OfferTaskKind.Bought &&
            facts.task.outcome === PurchaseOutcome.Unavailable &&
            unconfirmedPurchases.has(facts.task.reason),
    };
}
