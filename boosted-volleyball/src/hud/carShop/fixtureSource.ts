import {
    CommandStatus,
    ProductCatalogState,
    PurchaseOutcome,
    SignInOutcome,
    SubscribeOutcome,
    type ProductKey,
    type ProductLoss,
    type ProductOwnership,
} from "@spawnite/engine";
import {
    defaultCarNumber,
    defaultLivery,
    defaultPaint,
    type PaintKey,
} from "../../car/carLook";
import { products } from "../../products";
import {
    liveOffers,
    type CarShopSource,
    type ShopOffer,
    type ShopProduct,
    type ShopSlot,
} from "./source";

//  The proof route and tests use the offers with their declared
//  names and prices so they can show the shop without selling anything.

/** The platform's and the room's answers a fixture stands in for. */
export interface FixtureState {
    offers: readonly ShopOffer[];
    isReady: boolean;
    catalogState: ProductCatalogState;
    /** The catalog the page holds came with no rows, which it keeps
     *  through a failed read. */
    isCatalogEmpty: boolean;
    subscription: CarShopSource["subscription"];
    owned: Partial<Record<ProductKey, ProductOwnership>>;
    equipped: Partial<Record<ShopSlot, ProductKey>>;
    /** Offers the platform stopped selling, sold where left out. */
    notForSale: readonly ProductKey[];
    losses: readonly ProductLoss[];
    paint: PaintKey;
    number: number;
    livery: string;
    isSearchHeld: boolean;
    isMatchFound: boolean;
}

/** The presses a fixture answers, each settled where left out. */
export type FixturePresses = Partial<
    Pick<
        CarShopSource,
        | "fetchCatalog"
        | "buy"
        | "subscribe"
        | "signIn"
        | "equip"
        | "unequip"
        | "dismissLoss"
        | "setPaint"
        | "setNumber"
        | "setLivery"
    >
>;

/** A player alone, ready, owning nothing, not searching. */
export const baseFixture: FixtureState = {
    offers: liveOffers,
    isReady: true,
    catalogState: ProductCatalogState.Ready,
    isCatalogEmpty: false,
    subscription: {
        isReady: true,
        isAvailable: true,
        isBenefitAllowed: false,
    },
    owned: {},
    equipped: {},
    notForSale: [],
    losses: [],
    paint: defaultPaint,
    number: defaultCarNumber,
    livery: defaultLivery,
    isSearchHeld: false,
    isMatchFound: false,
};

/** The declaration's own values, as `product` answers before the
 *  catalog comes, or for a catalog that came with no rows. */
function readDeclared(key: ProductKey, state: FixtureState): ShopProduct {
    const declared = products[key];
    const isListed =
        !state.isCatalogEmpty &&
        state.catalogState !== ProductCatalogState.Empty;
    const price = "price" in declared ? declared.price : undefined;
    const subscribers =
        isListed && "subscribers" in declared
            ? declared.subscribers
            : undefined;
    return {
        name: declared.name,
        price,
        subscribers,
        isForSale:
            isListed && price !== undefined && !state.notForSale.includes(key),
        icon: `/${declared.icon}`,
    };
}

/** A source over `state`, answering `presses`. */
export function createFixtureSource(
    state: FixtureState,
    presses: FixturePresses = {},
): CarShopSource {
    return {
        offers: state.offers,
        isReady: state.isReady,
        catalogState: state.catalogState,
        fetchCatalog: presses.fetchCatalog ?? (() => undefined),
        subscription: state.subscription,
        product: (key) => readDeclared(key, state),
        ownership: (key) => state.owned[key] ?? null,
        equipped: (slot) => state.equipped[slot] ?? null,
        losses: state.losses,
        paint: state.paint,
        number: state.number,
        livery: state.livery,
        isSearchHeld: state.isSearchHeld,
        isMatchFound: state.isMatchFound,
        buy:
            presses.buy ??
            (() => Promise.resolve({ outcome: PurchaseOutcome.Cancelled })),
        subscribe:
            presses.subscribe ??
            (() => Promise.resolve({ outcome: SubscribeOutcome.Cancelled })),
        signIn:
            presses.signIn ??
            (() =>
                Promise.resolve({
                    outcome: SignInOutcome.Cancelled,
                    refusal: null,
                })),
        equip: presses.equip ?? (() => Promise.resolve(null)),
        unequip: presses.unequip ?? (() => Promise.resolve()),
        dismissLoss: presses.dismissLoss ?? (() => Promise.resolve()),
        setPaint:
            presses.setPaint ?? (() => Promise.resolve(CommandStatus.Accepted)),
        setNumber:
            presses.setNumber ??
            (() => Promise.resolve(CommandStatus.Accepted)),
        setLivery:
            presses.setLivery ??
            (() => Promise.resolve(CommandStatus.Accepted)),
    };
}
