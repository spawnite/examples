import { Button, ButtonVariant, openShop, useProducts } from "@spawnite/engine";
import { CharacterPortrait } from "../kits/diorama-village";
import { outfitSlot } from "../products";
import { findOutfitChoice, requireOutfitSheet } from "./outfits";
import { useFarmMinorTileClass } from "./prompt";

//  Brawl Stars and Pocket Camp open their wardrobes from the character's
//  face in the HUD; here the farmer's head and shoulders, in the outfit
//  the player wears, sit on a tile beside the book's.
/** The outfits' tile under the minimap: a press opens the engine's shop
 *  on the outfit the player wears, or on its list while the farmer wears
 *  his own blue, whose card leads it. */
export function OutfitsButton() {
    const { equipped } = useProducts();
    const worn = equipped(outfitSlot);
    const tileClass = useFarmMinorTileClass();
    return (
        <Button
            variant={ButtonVariant.Plain}
            label="Outfits"
            onPress={() => {
                openShop(worn === null ? undefined : { product: worn });
                //  Lets go of the focus the press gave, so the shop's close
                //  hands none back and Space stays the game's press rather
                //  than the button's.
                if (document.activeElement instanceof HTMLElement)
                    document.activeElement.blur();
            }}
            className={tileClass}
        >
            <CharacterPortrait
                sheet={requireOutfitSheet(findOutfitChoice(worn))}
                label=""
                size={44}
                className="!size-[calc(var(--farm-minor-button)*0.6875)]"
            />
        </Button>
    );
}
