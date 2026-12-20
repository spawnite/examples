import { useEffect } from "react";
import {
    CharacterView,
    readModel,
    useEquippedProduct,
    useModel,
    type CharacterViewProps,
} from "@spawnite/engine";
import { findOutfitModel, outfitModels } from "../cosmetics/outfits";
import { outfitSlot } from "../products";

/** Every character on the island, a player's islander in the outfit its
 *  player wears: the outfit's own body in place of the azure one, for
 *  this draw alone, so a refund or the end of Spawnite Plus dresses the
 *  islander in azure again with no code. An islander no player is behind
 *  wears no outfit. */
export function IslanderView({ entity, ...view }: CharacterViewProps) {
    //  Loaded once the first islander draws, so a crewmate who joins in an
    //  outfit draws at once rather than waiting unseen on its file.
    useEffect(() => {
        for (const model of Object.values(outfitModels))
            useModel.preload(readModel(model));
    }, []);
    const model = findOutfitModel(useEquippedProduct(entity, outfitSlot));
    return (
        <CharacterView
            entity={entity}
            {...view}
            appearance={model ? { model } : undefined}
        />
    );
}
