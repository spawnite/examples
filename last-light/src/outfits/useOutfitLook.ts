import { useEquippedProduct, useTrait, type Entity } from "@spawnite/engine";
import { keeperOutfitSlot } from "../products";
import { chooseKeeperOutfit, readOutfitLook, type OutfitLook } from "./outfits";
import { TriedOnOutfitTrait } from "./tryOn";

/** What `character` looks like in its player's outfit on this page, or in
 *  the outfit a creator tried on, rendering again as either changes. */
export function useOutfitLook(character: Entity): OutfitLook {
    const worn = useEquippedProduct(character, keeperOutfitSlot);
    const tried = useTrait(character, TriedOnOutfitTrait)?.outfit;
    return readOutfitLook(chooseKeeperOutfit(tried, worn));
}
