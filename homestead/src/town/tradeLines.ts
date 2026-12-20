import { commandRefusalLines, type RefusalLines } from "@spawnite/engine";
import { TradeRefusal } from "./trade";

/** What a Ready reads when the offers changed before it reached the room. */
export const changedOfferLine =
    "The offer changed: check it and press Ready again";

/** What the player reads for each refusal of a trade's own step, beside
 *  the engine's. A refusal the button or the window already rules out,
 *  such as a guest's, still reads plainly where a late tap meets it. */
export const tradeRefusalLines: RefusalLines = {
    ...commandRefusalLines,
    [TradeRefusal.Self]: "",
    [TradeRefusal.NotAPlayer]: "",
    [TradeRefusal.Guest]: "Guests can't trade",
    [TradeRefusal.BagClosed]: "Your town bag isn't open yet",
    [TradeRefusal.Unavailable]: "That player can't trade right now",
    [TradeRefusal.Busy]: "Already in a trade",
    [TradeRefusal.NoTrade]: "",
    [TradeRefusal.Locked]: "Take back Ready to change your offer",
    [TradeRefusal.GoodsGone]: "Your bag no longer holds that",
    [TradeRefusal.CoinsGone]: "Your bag no longer holds those coins",
    [TradeRefusal.Changed]: changedOfferLine,
};
