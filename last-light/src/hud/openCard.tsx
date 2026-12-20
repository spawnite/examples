import { useInventoryWindow } from "@spawnite/engine/inventory";
import { useEffect } from "react";
import { create } from "zustand";
import { useGroupPanel } from "../group/GroupPanel";
import { useLanternPanel } from "../lantern/LanternPanel";
import { useMapScreen } from "../map/MapScreen";
import { useLadderScreen } from "./LadderScreen";
import { useRespawnConfirm } from "./RespawnConfirm";

//  The one flag a card sets while it is open, as wiki/ui/style.md says: an
//  open card hides the HUD prompts that compete with it (the quest line,
//  the world prompts and the toasts, each marked `ll-competes`), and the
//  compass, health, hotbar and the revive and bandage keys stay. Behind a
//  station's card the world dims and blurs, as Enshrouded's crafting
//  screens dim theirs; the night's result blurs the screen behind its own
//  dialog. The flag stands on the page's root as `data-ll-card`, which
//  src/styles.css reads, so a card in any file sets it with no prop
//  passed down.

/** What an open card does to the screen behind it, weakest first. */
export enum OpenCardKind {
    /** Hides the prompts that compete with it, as the map does. */
    Card = "card",
    /** Also dims and blurs the world: the bench, the chest, the kiln,
     *  the lantern's window, the bell card and the lantern's levels. */
    Station = "station",
    /** A held night's result, whose dialog blurs the screen warm. */
    Held = "held",
    /** A lost night's result: the same, gone cold and grey. */
    Lost = "lost",
}

/** Each kind's rank: the strongest open card sets the flag. */
const ranks: Readonly<Record<OpenCardKind, number>> = {
    [OpenCardKind.Card]: 0,
    [OpenCardKind.Station]: 1,
    [OpenCardKind.Held]: 2,
    [OpenCardKind.Lost]: 2,
};

/** The cards open on this page, by a name each card picks. */
export const useOpenCards = create<{
    open: Readonly<Record<string, OpenCardKind>>;
}>(() => ({ open: {} }));

/** Marks the card `name` open as `kind`, or shut for null. */
export function setCardOpen(name: string, kind: OpenCardKind | null) {
    useOpenCards.setState(({ open }) => {
        if ((open[name] ?? null) === kind) return {};
        const next = { ...open };
        if (kind) next[name] = kind;
        else delete next[name];
        return { open: next };
    });
}

/** Holds the card `name` open as `kind` while `isOpen`, and shuts it on
 *  unmount. */
export function useCardOpen(name: string, kind: OpenCardKind, isOpen: boolean) {
    useEffect(() => {
        setCardOpen(name, isOpen ? kind : null);
        return () => setCardOpen(name, null);
    }, [name, kind, isOpen]);
}

/** The strongest kind among `open`, or null for none. */
export function readCardFlag(
    open: Readonly<Record<string, OpenCardKind>>,
): OpenCardKind | null {
    let flag: OpenCardKind | null = null;
    for (const kind of Object.values(open))
        if (flag === null || ranks[kind] > ranks[flag]) flag = kind;
    return flag;
}

/** The flag on the page now, for a view that hides itself in code rather
 *  than by the stylesheet. */
export const useCardFlag = () =>
    useOpenCards((state) => readCardFlag(state.open));

/** Sets the flag for the cards that existed before it, from their own
 *  stores, and writes the strongest open card onto the page's root.
 *  Mounted once beside the HUD. */
export function OpenCardFlag() {
    const isLanternOpen = useLanternPanel((state) => state.lantern !== null);
    const isInventoryOpen = useInventoryWindow((state) => state.isOpen);
    const isMapOpen = useMapScreen((state) => state.isOpen);
    const isLadderOpen = useLadderScreen((state) => state.isOpen);
    const isGroupOpen = useGroupPanel((state) => state.isOpen);
    const isRespawnOpen = useRespawnConfirm((state) => state.isOpen);
    useCardOpen("lantern", OpenCardKind.Station, isLanternOpen);
    useCardOpen("group", OpenCardKind.Station, isGroupOpen);
    useCardOpen("inventory", OpenCardKind.Station, isInventoryOpen);
    //  The map is a screen of its own over the world, so nothing behind it
    //  is drawn blurred.
    useCardOpen("map", OpenCardKind.Card, isMapOpen);
    useCardOpen("ladder", OpenCardKind.Station, isLadderOpen);
    useCardOpen("respawn", OpenCardKind.Station, isRespawnOpen);
    const flag = useCardFlag();
    useEffect(() => {
        const root = document.documentElement;
        if (flag) root.dataset.llCard = flag;
        else delete root.dataset.llCard;
        return () => {
            delete root.dataset.llCard;
        };
    }, [flag]);
    return null;
}
