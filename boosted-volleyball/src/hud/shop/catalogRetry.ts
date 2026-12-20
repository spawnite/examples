import { ProductCatalogState } from "@spawnite/engine";
import { notInDeck, shopWords } from "../carShop/words";

//  Whether the Shop's closed plate shows, and whether it offers to read the
//  platform's catalog again: a fresh read can help only where the last one
//  failed, came back empty or needed a press.

/** What the closed plate offers for the catalog. */
export enum CatalogRetry {
    /** No Retry: no read is needed, or none can help. */
    None = "none",
    Offered = "offered",
    /** The read the player asked for is under way. */
    Reading = "reading",
}

/** The facts the plate reads. */
export interface CatalogFacts {
    catalogState: ProductCatalogState;
    /** Whether ownership and the live catalog have come. */
    isReady: boolean;
    /** Whether the shelf has nothing to show from the catalog it holds. */
    isShelfClosed: boolean;
    /** Whether the catalog the page holds has come and sells nothing,
     *  which an empty read leaves through every later read but a good
     *  one. */
    isSoldOut: boolean;
    /** Whether a purchase or a subscription is under way, whose receipt
     *  the shelf keeps. */
    hasOpenTask: boolean;
    /** Whether the player pressed Retry since the plate opened. */
    hasRetried: boolean;
}

/** Whether the closed plate shows, and what it offers. */
export interface ClosedPlate {
    isShown: boolean;
    retry: CatalogRetry;
}

/** Where the plate stands. A failed first read leaves no live catalog,
 *  so the declared prices would be a guess: the plate shows instead. */
export function readClosedPlate({
    catalogState,
    isReady,
    isShelfClosed,
    isSoldOut,
    hasOpenTask,
    hasRetried,
}: CatalogFacts): ClosedPlate {
    //  Short of a good read, a catalog that sells nothing is a fault, and
    //  an owner's shelf would read "no longer sold" on every other offer.
    const isDown = isShelfClosed || !isReady || (isSoldOut && !hasOpenTask);
    switch (catalogState) {
        case ProductCatalogState.Empty:
        case ProductCatalogState.Failed:
        case ProductCatalogState.PressRequired:
            return {
                isShown: isDown,
                retry: isDown ? CatalogRetry.Offered : CatalogRetry.None,
            };
        case ProductCatalogState.Pending:
            return {
                isShown: isDown,
                retry: isDown ? CatalogRetry.Reading : CatalogRetry.None,
            };
        case ProductCatalogState.Loading:
            //  The app can answer a player's read with a load first.
            return hasRetried && isDown
                ? { isShown: true, retry: CatalogRetry.Reading }
                : { isShown: isShelfClosed, retry: CatalogRetry.None };
        case ProductCatalogState.Unsupported:
            return { isShown: isDown, retry: CatalogRetry.None };
        case ProductCatalogState.Ready:
            return { isShown: isShelfClosed, retry: CatalogRetry.None };
    }
}

/** The plate's message. */
export function readClosedLine(
    retry: CatalogRetry,
    { catalogState, hasRetried }: CatalogFacts,
): string {
    if (retry === CatalogRetry.Reading) return notInDeck.catalogChecking;
    if (retry === CatalogRetry.None) return shopWords.unavailable;
    if (catalogState === ProductCatalogState.PressRequired)
        return notInDeck.catalogPressAgain;
    return hasRetried ? notInDeck.catalogStillDown : shopWords.unavailable;
}
