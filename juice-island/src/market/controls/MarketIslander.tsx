import {
    CharacterView,
    findController,
    isPlayer,
    readPlayerId,
    useEquippedProduct,
    useQuery,
    useWorldRead,
    type CharacterViewProps,
} from "@spawnite/engine";
import { findOutfitModel } from "../../cosmetics/outfits";
import { outfitSlot } from "../../products";
import { MarketLoadTrait } from "../market";
import { readMarketColour } from "./marketColour";
import { findPaintedModel } from "./playerPaint";

/** A player's islander, in the outfit its player bought or, in company, in
 *  its player's colour. Alone it keeps the azure shirt. */
export function MarketIslander({ entity, ...view }: CharacterViewProps) {
    const outfit = findOutfitModel(useEquippedProduct(entity, outfitSlot));
    const inCompany = useQuery(MarketLoadTrait).length > 1;
    const painted = useWorldRead((world) => {
        const player = findController(world, entity);
        return inCompany && isPlayer(player)
            ? findPaintedModel(readMarketColour(world, readPlayerId(player)))
            : null;
    });
    const model = outfit ?? painted;
    return (
        <CharacterView
            entity={entity}
            {...view}
            appearance={model ? { model } : undefined}
        />
    );
}
