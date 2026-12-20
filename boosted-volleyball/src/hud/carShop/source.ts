import {
    CommandStatus,
    requestSignIn,
    sendCommand,
    useProducts,
    usePlayer,
    useQueryFirst,
    useSubscription,
    useTrait,
    useWorld,
    type BuyResult,
    type ProductCatalogState,
    type EquipRefusal,
    type ProductInfo,
    type ProductKey,
    type ProductLoss,
    type ProductOwnership,
    type SubscribeResult,
    type UseSubscriptionResult,
} from "@spawnite/engine";
import { createContext, use, useCallback, useMemo } from "react";
import {
    carLook,
    CarLookTrait,
    defaultCarNumber,
    defaultLivery,
    defaultPaint,
    readNumber,
    readPaint,
    type LiveryKey,
    type PaintKey,
} from "../../car/carLook";
import { LobbyTrait } from "../../lobby/lobbyRecord";
import { isSearching, SearchState } from "../../lobby/search";
import { bodySlot, pointEffectSlot, products as catalog } from "../../products";

//  What the shop and the garage read and press, in one place: the live
//  route over the platform's `useProducts` and `useSubscription`, the
//  player's free paint and the party's search, or a fixture that a proof
//  route or a test hands in through `CarShopSourceContext`.

/** A slot the shop sells into. */
export type ShopSlot = typeof bodySlot | typeof pointEffectSlot;

/** The shelf's order: the Plus car, the car for Spawnites, then the effect. */
export const shelfOrder: readonly ProductKey[] = [
    "nightTide",
    "predator",
    "pearlBloom",
];

/** An offer on the shelf. */
export interface ShopOffer {
    key: ProductKey;
    slot: ShopSlot;
}

/** The shelf stays in this order as the catalog and ownership arrive. */
export const liveOffers: readonly ShopOffer[] = shelfOrder.flatMap((key) => {
    const slot = catalog[key].slot;
    return slot ? [{ key, slot }] : [];
});

/** The product fields the screens draw. */
export type ShopProduct = Pick<
    ProductInfo,
    "name" | "price" | "isForSale" | "subscribers" | "icon"
>;

/** What the screens read and press. */
export interface CarShopSource {
    offers: readonly ShopOffer[];
    /** Whether ownership and the catalog have come. */
    isReady: boolean;
    /** How the platform's latest catalog read ended. */
    catalogState: ProductCatalogState;
    /** Reads the catalog again; call it from the player's press. */
    fetchCatalog: () => void;
    subscription: Pick<
        UseSubscriptionResult,
        "isReady" | "isAvailable" | "isBenefitAllowed"
    >;
    product: (key: ProductKey) => ShopProduct;
    ownership: (key: ProductKey) => ProductOwnership | null;
    equipped: (slot: ShopSlot) => ProductKey | null;
    losses: readonly ProductLoss[];
    /** The player's saved free paint. */
    paint: PaintKey;
    /** The player's saved door number. */
    number: number;
    /** The player's saved livery id, as the save holds it. */
    livery: string;
    /** Whether the party's search holds a ticket. */
    isSearchHeld: boolean;
    /** Garage can equip until the lobby announces the match. */
    isMatchFound: boolean;
    buy: (key: ProductKey) => Promise<BuyResult>;
    subscribe: () => Promise<SubscribeResult>;
    signIn: typeof requestSignIn;
    equip: (key: ProductKey) => Promise<EquipRefusal | null>;
    unequip: (slot: ShopSlot) => Promise<void>;
    dismissLoss: (loss: ProductLoss) => Promise<void>;
    /** Resolves how the room answered the paint. */
    setPaint: (paint: PaintKey) => Promise<CommandStatus>;
    /** Resolves how the room answered the number. */
    setNumber: (number: number) => Promise<CommandStatus>;
    /** Resolves how the room answered the livery. */
    setLivery: (livery: LiveryKey) => Promise<CommandStatus>;
}

/** A fixture source for a proof route or a test, or null for the live
 *  one. */
export const CarShopSourceContext = createContext<CarShopSource | null>(null);

/** Whether `search` holds a ticket. A search that ended reads its reason,
 *  which holds none. */
export function isTicketHeld(search: string | undefined): boolean {
    return isSearching(search ?? SearchState.Idle);
}

/** The live source, over the platform and the room. */
function useLiveSource(): CarShopSource {
    const world = useWorld();
    const products = useProducts();
    const subscription = useSubscription();
    const look = useTrait(usePlayer(), CarLookTrait);
    const lobby = useTrait(useQueryFirst(LobbyTrait), LobbyTrait);
    const setPaint = useCallback(
        async (paint: PaintKey) => {
            const result = await sendCommand(world, carLook.commands.setPaint, {
                paint,
            });
            return result.status;
        },
        [world],
    );
    const setNumber = useCallback(
        async (number: number) => {
            const result = await sendCommand(
                world,
                carLook.commands.setNumber,
                { number },
            );
            return result.status;
        },
        [world],
    );
    const setLivery = useCallback(
        async (livery: LiveryKey) => {
            const result = await sendCommand(
                world,
                carLook.commands.setLivery,
                { livery },
            );
            return result.status;
        },
        [world],
    );
    return useMemo(
        () => ({
            offers: liveOffers,
            isReady: products.isReady,
            catalogState: products.catalogState,
            fetchCatalog: products.fetchCatalog,
            subscription,
            product: products.product,
            ownership: products.ownership,
            equipped: products.equipped,
            losses: products.losses,
            //  The ids the room replicates, drawn as the room draws them.
            paint: look ? readPaint(look.paint) : defaultPaint,
            number: look ? readNumber(look.number) : defaultCarNumber,
            livery: look?.livery ?? defaultLivery,
            isSearchHeld: isTicketHeld(lobby?.search),
            isMatchFound: lobby?.search === SearchState.Found,
            buy: (key) => products.buy(key),
            subscribe: subscription.subscribe,
            signIn: requestSignIn,
            equip: products.equip,
            unequip: products.unequip,
            dismissLoss: products.dismissLoss,
            setPaint,
            setNumber,
            setLivery,
        }),
        [
            products,
            subscription,
            look?.paint,
            look?.number,
            look?.livery,
            lobby?.search,
            setPaint,
            setNumber,
            setLivery,
        ],
    );
}

/** The fixture a proof route or a test handed in, else the live source. */
export function useCarShopSource(): CarShopSource {
    const fixture = use(CarShopSourceContext);
    const live = useLiveSource();
    return fixture ?? live;
}
