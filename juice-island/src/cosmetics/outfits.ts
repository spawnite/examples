import type { ProductKeyInSlot } from "@spawnite/engine";
import type { outfitSlot } from "../products";

/** A product the outfit slot holds. */
export type OutfitProduct = ProductKeyInSlot<typeof outfitSlot>;

/** Each outfit's body, by its product key: the player's character built
 *  again in the outfit's colours, a model of its own in `models/`, since
 *  the islanders are painted on their corners and wear no texture. */
export const outfitModels: Record<OutfitProduct, string> = {
    hibiscusOutfit: "player-hibiscus",
    orchidOutfit: "player-orchid",
};

/** The body the outfit `product` sells draws, or null for no outfit, whose
 *  character keeps the azure body it spawned in. */
export function findOutfitModel(product: string | null) {
    return product !== null && Object.hasOwn(outfitModels, product)
        ? outfitModels[product as OutfitProduct]
        : null;
}
