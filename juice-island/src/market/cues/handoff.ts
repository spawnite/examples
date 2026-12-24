import {
    compostAnchor,
    freezerInAnchor,
    hopperAnchor,
    pickupAnchor,
} from "../grove/anchors";
import { MarketAction, MarketSite, type MarketMove } from "../market";
import { displaySlot } from "../stand/anchors";
import type { Point } from "../../views/woodwork";

/** Where a good comes from or goes to, away from the hands. Nothing for a
 *  move that carries no goods. */
export function readHandoff(
    move: MarketMove,
    capacity: number,
): Point | undefined {
    switch (move.action) {
        case MarketAction.Pick:
        case MarketAction.Collect:
            return pickupAnchor(move);
        case MarketAction.Feed:
            return move.site === MarketSite.Freezer
                ? freezerInAnchor(move.stockIndex)
                : hopperAnchor(move.stockIndex);
        case MarketAction.Stock:
            return displaySlot({
                product: move.product,
                index: move.stockIndex,
                capacity,
            });
        case MarketAction.Discard:
            return compostAnchor;
        default:
            return undefined;
    }
}
