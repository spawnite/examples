import {
    Button,
    ButtonVariant,
    InputKind,
    InputType,
    Panel,
    PanelVariant,
    runAfterLoadingScreen,
    setInput,
    Slot,
    Text,
    useCharacter,
    useCoarsePointer,
    usePreferredInput,
    useProducts,
    useTrait,
    useWorld,
} from "@spawnite/engine";
import { useEffect, useState } from "react";
import { CharacterPortrait } from "../kits/diorama-village";
import { outfitSlot } from "../products";
import { horseProduct, horses, MountTrait } from "./horse.plugin";
import { requireRiderlessSheet } from "./horseSheets";
import { FarmMap, FarmMapTrait, isSignpostMap } from "./maps";
import { bottomRightOrder, farmKeyCapClass, farmPromptClass } from "./prompt";
import { findOutfitChoice, requireOutfitSheet } from "./outfits";
import { PadBadge } from "./PadBadge";

const ride = horses.inputs.ride;

interface RideButtonProps {
    /** Whether it stands in another Panel's row rather than its own. */
    inRow?: boolean;
}

/** The cap of the ride button's first key, such as `H` for `KeyH`. */
const rideKeyCap =
    ride.kind === InputKind.Button
        ? (ride.keys[0] ?? "").replace(/^Key/, "")
        : "";

//  Pokémon Scarlet's and Genshin Impact's mount buttons sit at the bottom
//  right under the thumb (from memory); 56 px, a
//  tile's size on a phone, as the one button a rider presses on the move.
/** The ride button at the bottom right, once the loading screen has lifted
 *  and the player owns the horse, and only on a map it goes to: the horse's
 *  head calls it, and the farmer's, once he rides, gets him off. H does the
 *  same on a keyboard, and its cap shows on a mouse's screen, and the
 *  pad's button's glyph in its place while a pad is in hand. In a row, the bag's row
 *  on a short screen, it stands as a tile with no Panel. */
export function RideButton({ inRow = false }: RideButtonProps) {
    const world = useWorld();
    const map = useTrait(world, FarmMapTrait)?.map ?? FarmMap.Farm;
    const products = useProducts();
    const isMounted = useTrait(useCharacter(), MountTrait)?.isMounted ?? false;
    const isCoarse = useCoarsePointer();
    const isPad = usePreferredInput() === InputType.Gamepad;
    const choice = findOutfitChoice(products.equipped(outfitSlot));
    //  The portrait serves a press, not the first frame, so the button
    //  mounts after the loading screen. Its first render asks for the
    //  riderless sheet, which starts the file the horse's canter draws,
    //  on a cold start and at a purchase in play alike.
    const [isLifted, setIsLifted] = useState(false);
    useEffect(() => runAfterLoadingScreen(() => setIsLifted(true)), []);
    if (!isLifted || !products.owns(horseProduct) || !isSignpostMap(map))
        return null;
    const riderless = requireRiderlessSheet();
    const tile = (
        <Button
            variant={ButtonVariant.Plain}
            label={isMounted ? "Get off the horse" : "Call the horse"}
            {...(rideKeyCap && { keyShortcuts: rideKeyCap })}
            onPress={() => {
                setInput(ride, true);
                setInput(ride, false);
                //  Lets go of the focus the press gave, so Space stays
                //  the game's press rather than the button's.
                if (document.activeElement instanceof HTMLElement)
                    document.activeElement.blur();
            }}
            className={`${farmPromptClass} relative size-(--farm-small-button) shrink-0 rounded-full p-0`}
        >
            <CharacterPortrait
                sheet={isMounted ? requireOutfitSheet(choice) : riderless}
                label=""
                size={40}
                className="!size-[calc(var(--farm-small-button)*5/7)]"
            />
            {!isCoarse && !isPad && rideKeyCap && (
                <Text
                    as="kbd"
                    size="sm"
                    className={`absolute -top-2 -right-2 ${farmKeyCapClass}`}
                >
                    {rideKeyCap}
                </Text>
            )}
            <PadBadge input={ride} />
        </Button>
    );
    if (inRow) return tile;
    return (
        <Panel
            slot={Slot.BottomRight}
            order={bottomRightOrder.ride}
            variant={PanelVariant.Bare}
        >
            {tile}
        </Panel>
    );
}
