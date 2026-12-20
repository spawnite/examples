import { LiveryKey, PaintKey } from "../../car/carLook";

//  Every word the shop and the garage draw, from the lobby's copy deck
//  (its Shop, Garage and Searching rows). A name and a price come from the
//  product's data, never from here. A line the deck does not hold is the
//  platform's own word, or marked `notInDeck` for the copy pass.

/** The shop's words. */
export const shopWords = {
    title: "Shop",
    pointEffectLine: "Plays when your touch wins the point",
    plus: "Plus",
    includedWithPlus: "Included with Plus",
    owned: "Owned",
    equipped: "Equipped ✓",
    getPlus: "Get Plus",
    buy: "Buy",
    equip: "Equip",
    duringSearch: "Buying and equipping pause while you search.",
    paymentPending: "Waiting for the payment…",
    paymentRefused: "The payment did not go through. Nothing was charged.",
    unavailable: "The shop is not available right now.",
} as const;

/** The garage's words. */
export const garageWords = {
    title: "Garage",
    body: "Body",
    paint: "Paint",
    pointEffect: "Point effect",
    stockCar: "Stock car",
    free: "Free",
    skinMarks:
        "Your paint colors the door number. Only the stock car has the stripe.",
    equip: (name: string | number) => `Equip ${name}`,
    sandFan: "Sand fan",
    sandFanLine: "The stock effect, in your side's color",
    effectLine:
        "Plays on the sand when your touch wins the point. Anyone else's point plays their own.",
} as const;

/** The preview bar's words. */
export const previewWords = {
    orange: "Orange",
    blue: "Blue",
    previewBoost: "Preview boost",
    playEffect: "Play the effect",
    /** Before the glyph of the right stick's press, and after it. */
    press: "Press",
    toTurn: "to turn",
    keysToTurn: "Drag or J/L to turn",
    dragToTurn: "Drag to turn",
    switchSide: "Switch side",
    back: "Back",
} as const;

/** Each paint's name, as the deck lists them. */
export const paintNames: Readonly<Record<PaintKey, string>> = {
    [PaintKey.Cream]: "Cream",
    [PaintKey.ChalkWhite]: "Chalk white",
    [PaintKey.Teal]: "Teal",
    [PaintKey.Charcoal]: "Charcoal",
    [PaintKey.Lime]: "Lime",
    [PaintKey.Flamingo]: "Flamingo",
    [PaintKey.Lilac]: "Lilac",
    [PaintKey.Maroon]: "Maroon",
};

/** Lines the copy deck does not hold, kept apart for the copy pass. The
 *  sentences with a name are the engine's standard shop's words. */
export const notInDeck = {
    openingGarage: "Opening Garage…",
    preparingPreview: "Preparing preview…",
    previewLoading: (name: string) => `Loading ${name}…`,
    previewFailed: (name: string) => `${name} didn't load.`,
    wornFailed: (name: string) =>
        `${name} didn't load. You're in the stock car until it does.`,
    includedWithSpawnitePlus: "Included with Spawnite Plus",
    plusExclusive: "Plus exclusive",
    pointDetail: "Plays when your touch wins the point.",
    inspect: "Inspect",
    skinAndBoost: "Car skin + boost",
    plusAccess: "Use while you're a Spawnite Plus member.",
    kept: "Yours to keep.",
    loading: "Loading…",
    notForSale: "Not for sale",
    plusCannotStart: "Spawnite Plus can't be started here.",
    plusUnavailable: "Spawnite Plus can't be started here. Nothing was spent.",
    signIn: "Sign in",
    signingIn: "Signing in…",
    signInToSubscribe: "Sign in to subscribe.",
    popupBlocked: "Click Sign in or press Enter to open the sign-in window.",
    signInFailed: "Sign-in didn't finish. Nothing was spent.",
    signInClosed: "Sign-in can't open from the game now. Nothing was spent.",
    signedIn: "You're signed in.",
    plusStarted: "Spawnite Plus is on.",
    buyInApp: "Buy this item in the Spawnite app.",
    paymentUnconfirmed:
        "The payment's answer did not come back. Check the Garage before you buy again.",
    plusPending: (name: string) =>
        `Spawnite Plus is waiting for the payment. ${name} comes with it.`,
    reopenCheckout: "Reopen checkout",
    noLongerSold: (name: string) => `${name} is no longer sold.`,
    withdrawnSkinDetail: "A new look for the stock car, with its own boost.",
    backToHome: "Back to Home",
    retry: "Retry",
    checking: "Checking…",
    catalogChecking: "Checking the shop…",
    catalogStillDown: "The shop is still not available. Try again in a moment.",
    catalogPressAgain: "Press Retry to check the shop again.",
    equippedCue: (name: string) => `${name} equipped.`,
    previewingCue: (wornName: string, shownName: string) =>
        `${wornName} equipped. Previewing ${shownName}.`,
    select: "Select",
    numberTab: "Number",
    numberLine: "Choose a door number from 0 to 99. Type it or use the slider.",
    doorNumber: "Door number",
    numberDown: "One less",
    numberUp: "One more",
    numberNotSaved: "Your number did not change. Try again.",
    liveryTab: "Livery",
    liveryLine: "The markings on your car. The body takes your side's color.",
    liveryNotSaved: "Your livery did not change. Try again.",
    liveryNames: {
        [LiveryKey.DiagonalSlash]: "Diagonal slash",
        [LiveryKey.CleanBody]: "Clean body",
        [LiveryKey.TwinStripe]: "Twin stripe",
    } satisfies Readonly<Record<LiveryKey, string>>,
    bought: (name: string) => `${name} is yours.`,
    returned: "Your Spawnites were returned.",
    equipping: "Equipping…",
    notOwned: (name: string) => `You don't own ${name}.`,
    notOnYet: (name: string, isAfterBuy: boolean) =>
        isAfterBuy
            ? `${name} is not on yet. Your purchase is safe.`
            : `${name} is not on yet.`,
    noSlot: (name: string) => `${name} can't be equipped.`,
    plusLoss: (name: string) =>
        `${name} came off. You had it with Spawnite Plus.`,
    refunded: (name: string) =>
        `${name} came off because its purchase was refunded.`,
    paintNotSaved: "Your paint did not change. Try again.",
} as const;
