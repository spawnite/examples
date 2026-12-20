import {
    defineTrait,
    Reach,
    readTrait,
    type Entity,
} from "@spawnite/engine/core";
import { HealItem, healRows, HealUseTrait } from "../deep/heals";

//  Quick use as data: the bandage, the tonic and the night's flare, one of
//  them selected for Q, and the one in hand in place of the weapon. The
//  rules are `quickRules.ts`'s.

/** What quick use takes in hand: the two heals and the night's flare. */
export const QuickItem = { ...HealItem, Flare: "flare" } as const;
export type QuickItem = (typeof QuickItem)[keyof typeof QuickItem];

/** Each item in its fixed place on the wheel. */
export const quickItems: readonly QuickItem[] = [
    QuickItem.Bandage,
    QuickItem.Tonic,
    QuickItem.Flare,
];

/** Seconds the flare is held to before it is thrown. */
export const flareThrowSeconds = 0.5;

/** Why quick use was refused, beside the heals' own refusals. */
export enum QuickRefusal {
    /** No flare is at hand: no night of the player's own bell is fought
     *  round them, or its flares are spent. */
    NoFlares = "no-flares",
}

/** A character's quick use. */
export interface QuickHand {
    /** The item Q takes in hand. */
    selected: QuickItem;
    /** The item in hand, empty while none is. */
    inHand: QuickItem | "";
    /** The item was taken in hand this step, and the hotbar's slot is not
     *  put away yet. */
    isTaking: boolean;
    /** The hotbar slot put away for it, drawn again as the item is. */
    previousHotbarSlot: number | null;
    /** Seconds left of the flare's throw, 0 while none runs. */
    throwSecondsLeft: number;
}

/** No item in hand, with `selected` kept. */
export const readEmptyQuickHand = (
    selected: QuickItem = QuickItem.Bandage,
): QuickHand => ({
    selected,
    inHand: "",
    isTaking: false,
    previousHotbarSlot: null,
    throwSecondsLeft: 0,
});

/** The character's quick use. Only the player's own page receives it. */
export const QuickHandTrait = defineTrait(
    "lastLightQuickHand",
    () => readEmptyQuickHand(),
    { predicted: true },
);

/** The quick item every page draws in a keeper's hand: the flare from the
 *  moment it is taken until it is thrown, lit for its throw. The heals'
 *  uses reach every page through their clips, so a heal shows nothing
 *  here. */
export interface QuickShown {
    item: typeof QuickItem.Flare | "";
    isLit: boolean;
}

/** No quick item shown: every keeper's record but a flare's holder. */
export const noQuickShown: QuickShown = { item: "", isLit: false };

/** What `hand` shows on every page. */
export function readQuickShown(hand: QuickHand): QuickShown {
    if (hand.inHand !== QuickItem.Flare) return noQuickShown;
    return { item: QuickItem.Flare, isLit: hand.throwSecondsLeft > 0 };
}

/** The quick item a keeper shows, which every page receives, where
 *  `QuickHandTrait` reaches the player's own alone. Written only by the
 *  quick hands' step, from the hand it leaves, and never saved. */
//  ponytail: a record of the game's own beside the engine's item in hand,
//  which the hotbar rewrites each step, so no engine route holds a quick
//  item over the hotbar's choice; an engine route for one lifts it.
export const QuickShownTrait = defineTrait(
    "lastLightQuickShown",
    () => ({ ...noQuickShown }),
    { predicted: true, reach: Reach.Everyone },
);

/** The quick item `character` shows on every page. */
export function readQuickShownOf(character: Entity): QuickShown {
    return readTrait(character, QuickShownTrait) ?? noQuickShown;
}

/** The quick item `character` holds in hand, or null. */
export function readQuickItemInHand(character: Entity): QuickItem | null {
    return readTrait(character, QuickHandTrait)?.inHand || null;
}

/** The item Q takes in `character`'s hand. */
export function readSelectedQuickItem(character: Entity): QuickItem {
    return readTrait(character, QuickHandTrait)?.selected ?? QuickItem.Bandage;
}

/** A use in progress: its item, the seconds left of it and its length. */
export interface QuickUseProgress {
    item: QuickItem;
    secondsLeft: number;
    seconds: number;
}

/** `character`'s use in progress, or null: what the page's ring reads. */
export function readQuickUseProgress(
    character: Entity,
): QuickUseProgress | null {
    const heal = readTrait(character, HealUseTrait);
    if (heal?.item)
        return {
            item: heal.item,
            secondsLeft: Math.max(heal.secondsLeft, 0),
            seconds: healRows[heal.item].useSeconds,
        };
    const secondsLeft = readTrait(character, QuickHandTrait)?.throwSecondsLeft;
    return secondsLeft
        ? { item: QuickItem.Flare, secondsLeft, seconds: flareThrowSeconds }
        : null;
}
