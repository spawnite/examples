import type { SurfaceOverride } from "@spawnite/engine";
import type { ProductKeyInSlot } from "@spawnite/engine/core";
import { keeperOutfitSlot } from "../products";
import { CoatPart, keeperMaterial } from "./parts";
import { TryOnOutfit } from "./tryOn";

//  What a keeper wears, read from the outfit its player equipped, which
//  every page reads from the player's slot and draws as the keeper's body
//  colours or repainted map, and his rucksack. An outfit ends with its
//  ownership with no code here. An outfit is drawn and nothing else: no
//  rule reads this file.

/** An outfit a keeper can wear, by its product. */
export type KeeperOutfit = ProductKeyInSlot<typeof keeperOutfitSlot>;

/** Each tinted outfit's colour on each part of the coat, as the tint over
 *  the file's own shading, which draws most of the coat at about half
 *  of it: a part left out keeps the file's, so the outfit colours both
 *  the coat and the check. */
export const outfitBodyColors = {
    //  Rust and charcoal buffalo check wool, a deep rust and never a
    //  hunter's orange, and a grey wool collar.
    trapper: {
        [CoatPart.Coat]: "#984c33",
        [CoatPart.Check]: "#1e1a18",
        [CoatPart.Collar]: "#6e675e",
    },
} as const satisfies Partial<
    Record<KeeperOutfit, Readonly<Partial<Record<CoatPart, `#${string}`>>>>
>;

/** Each repainted outfit's surfaces over the keeper's material: his whole
 *  colour map painted again on his own UVs, with his face and hands kept
 *  as his file paints them. */
export const outfitSurfaces = {
    //  A charcoal-olive coat, green trousers and a dark collar, with the
    //  straps, belt and buckles still brown leather.
    pineWarden: {
        [keeperMaterial]: {
            map: "assets/forest/keeper-pine-warden-colour.webp",
        },
    },
} as const satisfies Partial<
    Record<KeeperOutfit, Readonly<Record<string, SurfaceOverride>>>
>;

/** What a keeper looks like in an outfit, or in his own coat. */
export interface OutfitLook {
    /** His body colours by part, none for the file's own. A part's colour
     *  multiplies a surface's map, so a repainted outfit has none. */
    bodyColors: Readonly<Partial<Record<CoatPart, `#${string}`>>> | undefined;
    /** His material's surfaces, none for the file's own map. */
    surfaces: Readonly<Record<string, SurfaceOverride>> | undefined;
    /** His rucksack's model near, and past its far level, each built by
     *  `models/pack_kit.py` on the plain rucksack's origin, so every cargo
     *  draws on it alike. */
    rucksack: string;
    rucksackFar: string;
}

/** The keeper's own look: the file's colours and the plain rucksack. */
const ownLook: OutfitLook = {
    bodyColors: undefined,
    surfaces: undefined,
    rucksack: "pack-rucksack",
    rucksackFar: "pack-rucksack-far",
};

/** Each outfit's look. */
const outfitLooks: Record<KeeperOutfit, OutfitLook> = {
    pineWarden: {
        bodyColors: undefined,
        surfaces: outfitSurfaces.pineWarden,
        rucksack: "pack-rucksack-warden",
        rucksackFar: "pack-rucksack-warden-far",
    },
    trapper: {
        bodyColors: outfitBodyColors.trapper,
        surfaces: undefined,
        rucksack: "pack-rucksack-trapper",
        rucksackFar: "pack-rucksack-trapper-far",
    },
};

/** What a keeper in `outfit` looks like, his own look for none: the one
 *  place an outfit becomes a keeper's look. */
export function readOutfitLook(outfit: KeeperOutfit | null): OutfitLook {
    return outfit ? outfitLooks[outfit] : ownLook;
}

/** The outfit each try-on puts on, none for the keeper's own coat. */
const triedOnOutfits: Record<TryOnOutfit, KeeperOutfit | null> = {
    [TryOnOutfit.Own]: null,
    [TryOnOutfit.PineWarden]: "pineWarden",
    [TryOnOutfit.Trapper]: "trapper",
};

/** The outfit a keeper wears: the one a creator tried on, else `worn`,
 *  the one its player wears. */
export function chooseKeeperOutfit(
    tried: TryOnOutfit | undefined,
    worn: KeeperOutfit | null,
): KeeperOutfit | null {
    return tried ? triedOnOutfits[tried] : worn;
}
