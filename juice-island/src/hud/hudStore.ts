import type { ReactNode } from "react";
import { create } from "zustand";
import type { Entity, WorldId } from "@spawnite/engine";
import type { IslandUpgrade } from "../juice/recipes";
import { ShopTab, type ShopItem } from "./shopCatalog";
import type { TapKind, TapTarget } from "../controls/tap";

//  Which of the HUD's sheets is open, kept apart from the components so a
//  socket's press in the world opens the shop as the crate does.

export enum Sheet {
    None = "none",
    Shop = "shop",
    Invite = "invite",
    Menu = "menu",
    Passport = "passport",
    Book = "book",
    Recipes = "recipes",
    Pavilion = "pavilion",
    Offers = "offers",
    Tasks = "tasks",
    Fair = "fair",
    Brand = "brand",
    Status = "status",
    Treasury = "treasury",
    More = "more",
}

/** What the build tool does once the shop's Decor tab hands it a palm to
 *  buy, a move, a store or a take-out of a stored palm. */
export enum Placing {
    None = "none",
    Palm = "palm",
    Move = "move",
    Store = "store",
    Retrieve = "retrieve",
}

/** A worker a tap lit, by its entity's id, and the kind and station of the
 *  order it was lit on, so another order of the same worker at the same
 *  spout draws unlit. The ring unlights it once that order ends. */
export interface LitWorker {
    worker: number;
    kind: string;
    station: Entity | null;
}

interface HudState {
    sheet: Sheet;
    /** Whether the bubble awaits confirmation or the room's planting reply. */
    isConfirming: boolean;
    /** The price starts moving with its plot before the view settles. */
    isFramingPlant: boolean;
    tab: ShopTab;
    /** The socket a press opened the shop at, which its tree takes. */
    socket: number | null;
    /** The purchase a For sale sign opened the shop at, which the shop
     *  asks about at once. */
    offer: IslandUpgrade | null;
    /** The card the top button opened the shop at, which the shop scrolls
     *  to and tags until the player buys it, changes tab or closes. */
    recommended: ShopItem | null;
    placing: Placing;
    /** The press the recipe board sets: the one it opened at, or the
     *  west press. */
    press: number;
    /** Whether the player has opened the recipe board since it opened,
     *  which its button marks until then. */
    hasSeenRecipes: boolean;
    /** Whether the invite sheet shows the new island's name to type. */
    isNaming: boolean;
    /** The island the arrival card has greeted the player on, and whether
     *  the arrival's markers had their time. Here, since the lobby takes
     *  the island's HUD down while it shows, so closing it is no arrival. */
    greeted: WorldId | null;
    areArrivalMarkersOver: boolean;
    /** What the player's last tap selected, whose bubble stands over it,
     *  or null after a tap on empty ground. */
    selection: TapTarget | null;
    /** What the pointer is on, as a tap there would pick it, or null:
     *  a phone has no pointer between taps. */
    hovered: TapTarget | null;
    setHovered: (hovered: TapTarget | null) => void;
    clearTarget: (kind: TapKind) => void;
    /** The taps that landed on each thing, by `readTapKey`, so each
     *  squashes once a tap: a count that only rises tells a new tap on it
     *  from a tap on something else. */
    taps: Record<string, number>;
    /** The thing the latest tap landed on, which flashes for
     *  `tapFlashSeconds`, or null. */
    flash: TapFlash | null;
    /** Answers a tap on `target`, whatever it then selects. */
    answerTap: (target: TapTarget) => void;
    /** Why the selecting tap sent no worker: the room's refusal, or the
     *  thing's lack of work; null while one went, which the bubble names
     *  from the world, and once a buy in the bubble answers instead. A
     *  line can be a picture, as the full queue's is. */
    orderLine: ReactNode;
    /** The workers whose rings a tap lit: those already working the thing
     *  it selected, each lit only while it keeps that order. */
    litWorkers: readonly LitWorker[];
    setLitWorkers: (litWorkers: readonly LitWorker[]) => void;
    /** Unlights worker `worker`, by its entity's id, as its order ends. */
    unlightWorker: (worker: number) => void;
    select: (selection: TapTarget | null) => void;
    /** Whether the selected station keeps its upgrade behind its arrow:
     *  a tap on the island sends the work, and the arrow opens the buy row,
     *  as Hay Day and Township keep an upgrade behind its own button. */
    isUpgradeHidden: boolean;
    /** Selects `selection` as a tap on the island does, its upgrade behind
     *  its arrow. */
    selectWork: (selection: TapTarget) => void;
    /** Opens the selected station's upgrade, or selects `selection` with
     *  it open. */
    showUpgrade: (selection: TapTarget) => void;
    /** Whether the selection came from a way to the boat, the boat's
     *  marker or the boat card, which the camera answers with the whole
     *  trade rather than the boat's side. */
    isTradeView: boolean;
    /** Selects the boat as a way to it does, which the camera answers
     *  with the trade's view; a new `selection` each press moves it again. */
    selectTrade: (selection: TapTarget) => void;
    /** Whether the moored boat's side is off screen or under the menu
     *  stack, while the boat's own marker shows the way to it. */
    isBoatOutOfSight: boolean;
    setBoatOutOfSight: (isBoatOutOfSight: boolean) => void;
    /** The current goal, above the world markers when the camera pans. */
    goalPanel: HTMLElement | null;
    setGoalPanel: (goalPanel: HTMLElement | null) => void;
    /** The Shop button's element, which the markers keep clear of. */
    shopButton: HTMLElement | null;
    setShopButton: (shopButton: HTMLElement | null) => void;
    /** The More button's element, over the Shop button, which the markers
     *  keep clear of too. */
    moreButton: HTMLElement | null;
    setMoreButton: (moreButton: HTMLElement | null) => void;
    setOrderLine: (orderLine: ReactNode) => void;
    openRecipes: (press?: number) => void;
    choosePress: (press: number) => void;
    openShop: (tab?: ShopTab, socket?: number | null) => void;
    /** Opens the shop at `tab` on the purchase `offer`. */
    openOffer: (tab: ShopTab, offer: IslandUpgrade) => void;
    /** Opens the shop at `tab` on the card of `item`, the move the top
     *  button names. */
    openRecommended: (tab: ShopTab, item: ShopItem) => void;
    /** Clears the offer once the shop has asked about it. */
    takeOffer: () => void;
    /** Opens the invite sheet, with the new island's name to type
     *  when `isNaming`. */
    openInvite: (isNaming?: boolean) => void;
    setNaming: (isNaming: boolean) => void;
    openMenu: () => void;
    openPassport: () => void;
    openBook: () => void;
    openPavilion: () => void;
    openOffers: () => void;
    openTasks: () => void;
    openFair: () => void;
    openBrand: () => void;
    openStatus: () => void;
    openTreasury: () => void;
    /** Opens the More sheet, which holds the island's destinations. */
    openMore: () => void;
    close: () => void;
    setTab: (tab: ShopTab) => void;
    place: (placing: Placing) => void;
}

/** A tapped thing's flash: a new object each tap, numbered, so a repeat
 *  tap on the same thing changes how it looks at once. */
export interface TapFlash extends TapTarget {
    /** 1 for a tap while no flash runs, one more for each tap during one. */
    sequence: number;
}

/** Seconds a tapped thing flashes, a squash's length. */
export const tapFlashSeconds = 0.4;

/** The key of `target` among the taps the HUD answers. */
export function readTapKey(target: Pick<TapTarget, "kind" | "index">) {
    return `${target.kind}:${target.index}`;
}

export const useHud = create<HudState>()((set, get) => ({
    sheet: Sheet.None,
    isConfirming: false,
    isFramingPlant: false,
    tab: ShopTab.Orchard,
    socket: null,
    offer: null,
    recommended: null,
    placing: Placing.None,
    press: 0,
    hasSeenRecipes: false,
    isNaming: false,
    greeted: null,
    areArrivalMarkersOver: false,
    selection: null,
    hovered: null,
    setHovered: (hovered) => set({ hovered }),
    clearTarget: (kind) => {
        const { selection, select, hovered, flash } = get();
        if (selection?.kind === kind) select(null);
        if (hovered?.kind === kind) set({ hovered: null });
        if (flash?.kind === kind) set({ flash: null });
    },
    taps: {},
    flash: null,
    answerTap: (target) => {
        const flash = { ...target, sequence: (get().flash?.sequence ?? 0) + 1 };
        set((state) => {
            const key = readTapKey(target);
            return {
                taps: { ...state.taps, [key]: (state.taps[key] ?? 0) + 1 },
                flash,
            };
        });
        setTimeout(() => {
            if (get().flash === flash) set({ flash: null });
        }, tapFlashSeconds * 1000);
    },
    orderLine: null,
    litWorkers: [],
    select: (selection) =>
        set({
            selection,
            isTradeView: false,
            isUpgradeHidden: false,
            orderLine: null,
            litWorkers: [],
        }),
    isUpgradeHidden: false,
    selectWork: (selection) =>
        set({
            selection,
            isTradeView: false,
            isUpgradeHidden: true,
            orderLine: null,
            litWorkers: [],
        }),
    showUpgrade: (selection) =>
        set((state) =>
            isSameTarget(state.selection, selection)
                ? { isUpgradeHidden: false }
                : {
                      selection,
                      isTradeView: false,
                      isUpgradeHidden: false,
                      orderLine: null,
                      litWorkers: [],
                  },
        ),
    isTradeView: false,
    selectTrade: (selection) =>
        set({
            selection,
            isTradeView: true,
            isUpgradeHidden: true,
            orderLine: null,
            litWorkers: [],
        }),
    isBoatOutOfSight: false,
    setBoatOutOfSight: (isBoatOutOfSight) => set({ isBoatOutOfSight }),
    goalPanel: null,
    setGoalPanel: (goalPanel) => set({ goalPanel }),
    shopButton: null,
    setShopButton: (shopButton) => set({ shopButton }),
    moreButton: null,
    setMoreButton: (moreButton) => set({ moreButton }),
    setLitWorkers: (litWorkers) => set({ litWorkers }),
    unlightWorker: (worker) =>
        set((state) => ({
            litWorkers: state.litWorkers.filter(
                (each) => each.worker !== worker,
            ),
        })),
    setOrderLine: (orderLine) => set({ orderLine }),
    openRecipes: (press = 0) =>
        set({ sheet: Sheet.Recipes, press, hasSeenRecipes: true }),
    choosePress: (press) => set({ press }),
    openShop: (tab = ShopTab.Orchard, socket = null) =>
        set({
            sheet: Sheet.Shop,
            tab,
            socket,
            recommended: null,
            placing: Placing.None,
        }),
    openRecommended: (tab, item) =>
        set({
            sheet: Sheet.Shop,
            tab,
            socket: null,
            recommended: item,
            placing: Placing.None,
        }),
    openOffer: (tab, offer) =>
        set({
            sheet: Sheet.Shop,
            tab,
            socket: null,
            offer,
            recommended: null,
            placing: Placing.None,
        }),
    takeOffer: () => set({ offer: null }),
    openInvite: (isNaming = false) => set({ sheet: Sheet.Invite, isNaming }),
    setNaming: (isNaming) => set({ isNaming }),
    openMenu: () => set({ sheet: Sheet.Menu }),
    openPassport: () => set({ sheet: Sheet.Passport }),
    openBook: () => set({ sheet: Sheet.Book }),
    openPavilion: () => set({ sheet: Sheet.Pavilion }),
    openOffers: () => set({ sheet: Sheet.Offers }),
    openTasks: () => set({ sheet: Sheet.Tasks }),
    openFair: () => set({ sheet: Sheet.Fair }),
    openBrand: () => set({ sheet: Sheet.Brand }),
    openStatus: () => set({ sheet: Sheet.Status }),
    openTreasury: () => set({ sheet: Sheet.Treasury }),
    openMore: () => set({ sheet: Sheet.More }),
    close: () =>
        set({
            sheet: Sheet.None,
            socket: null,
            offer: null,
            recommended: null,
            isNaming: false,
        }),
    //  A tap on the tab already open changes nothing, so the card the
    //  top button named keeps its mark.
    setTab: (tab) =>
        set((state) =>
            state.tab === tab ? state : { tab, recommended: null },
        ),
    //  The build tool takes every tap while it holds a palm, so an open
    //  bubble closes rather than keep a live Buy under it.
    place: (placing) =>
        set({
            placing,
            sheet: Sheet.None,
            socket: null,
            recommended: null,
            selection: null,
            isTradeView: false,
            orderLine: null,
            litWorkers: [],
        }),
}));

/** Whether `selection` names `target`. */
export function isSameTarget(selection: TapTarget | null, target: TapTarget) {
    return selection?.kind === target.kind && selection.index === target.index;
}

/** What the island lights: what the pointer is on, or else the
 *  selection, whose bubble stands over it; nothing while a palm is placed. */
export function readLitTarget({
    placing,
    hovered,
    selection,
}: Pick<HudState, "placing" | "hovered" | "selection">) {
    return placing === Placing.None ? (hovered ?? selection) : null;
}

/** Whether the bubble over `target` is open. A mark anchored to a thing
 *  yields to its bubble, so nothing stands behind the bubble's buttons. */
export function useIsBubbleOpen(target: TapTarget) {
    return useHud((state) => isSameTarget(state.selection, target));
}
