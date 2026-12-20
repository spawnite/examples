import {
    Entity,
    Interact,
    InteractPrompt,
    isWithinInteractReach,
    readLocalCharacter,
    readLocalPlayer,
    readTrait,
    sendCommand,
    useCharacter,
    useEntity,
    useWorld,
    useWorldRead,
    Views,
    type Position,
    type World,
} from "@spawnite/engine";
import { countItemSpace } from "@spawnite/engine/inventory";
import { useEffect, useMemo } from "react";
import { create } from "zustand";
import { crateFields, shapeCrates } from "../kits/diorama-village";
import { KitMesh } from "../kits/diorama-village/kitMesh";
import { FootSheet, SheetTitle } from "../town/FootSheet";
import { GoodsStrip } from "../town/PackRows";
import type { TradeGood } from "../town/trade";
import { TradeSlot } from "../town/TradeSlot";
import { isFarmItem } from "./items";
import { farmPressPromptClass, readFarmPromptHeight } from "./prompt";
import { signpostPlaces } from "./signposts";
import { FarmMap } from "./maps";
import { TownParcelTrait, townDoor } from "./townDoor";

//  Goods that came home to a full bag wait in a crate by the signpost they
//  came past, as Stardew Valley's shipping bin and Hay Day's mailbox hold
//  what the bag cannot. The crate opens a sheet of them, and its press
//  takes as many as the bag fits.

const crateSize = 0.9;
const crateLook = crateFields.parse({ size: crateSize, count: 1 });
const crateSeed = 47;
const [signX, signY, signZ] = signpostPlaces[FarmMap.Farm];
/** The crate's foot: a step east of the farm's signpost and north of
 *  it, on the yard's side, so the camera sees it over the farmer. */
// ponytail: a fixed step off the signpost; a place in the map file if the
// crate ever needs to move with the farm's layout.
export const cratePlace: Position = [signX + 1.2, signY, signZ - 1.2];
const reach = 1.4;

/** The goods the local player's parcel holds that the game knows. */
function readParcelGoods(world: World): TradeGood[] {
    const player = readLocalPlayer(world);
    const parcel = player && readTrait(player, TownParcelTrait);
    return (parcel?.goods ?? []).flatMap(({ item, count }) =>
        isFarmItem(item) ? [{ item, count }] : [],
    );
}

const isParcelHeld = (world: World) => readParcelGoods(world).length > 0;

/** Whether the crate's sheet shows. */
const useParcelSheet = create<{ isOpen: boolean }>()(() => ({
    isOpen: false,
}));
const closeParcelSheet = () => useParcelSheet.setState({ isOpen: false });
/** Opens the crate's sheet, as the crate's press does. */
export const openParcelSheet = () => useParcelSheet.setState({ isOpen: true });

/** The sheet the crate opens: what came home, as the door's picker draws
 *  goods, and one press that takes what the bag fits. A view. */
export function ParcelSheet() {
    const world = useWorld();
    const isOpen = useParcelSheet((state) => state.isOpen);
    const goods = useWorldRead(readParcelGoods);
    const character = useCharacter();
    //  A press takes as much as the bag has room for, which a count could
    //  promise wrongly where goods share a stack's last room.
    const isRoom = useWorldRead(() =>
        goods.some(
            ({ item }) => !!character && countItemSpace(character, item) > 0,
        ),
    );
    return (
        <FootSheet
            open={isOpen && goods.length > 0}
            title="Came home"
            mainLabel="Take what fits"
            isMainDisabled={!isRoom}
            line={isRoom ? null : "Make room in your bag"}
            onMain={() => {
                closeParcelSheet();
                void sendCommand(world, townDoor.commands.takeParcel, {});
            }}
            onCancel={closeParcelSheet}
        >
            <SheetTitle>Came home</SheetTitle>
            <GoodsStrip emptySlots={0}>
                {goods.map((good) => (
                    <TradeSlot key={good.item} good={good} />
                ))}
            </GoodsStrip>
        </FootSheet>
    );
}

function CrateLook() {
    const parts = useMemo(
        () => shapeCrates({ fields: crateLook, seed: crateSeed }),
        [],
    );
    return parts.map(({ texture, geometry }) => (
        <KitMesh key={texture.name} texture={texture} geometry={geometry} />
    ));
}

/** Closes the crate's sheet once the player walks out of the crate's
 *  reach, as a shop's counter closes in Stardew Valley. */
function CloseOutOfReach() {
    const crate = useEntity();
    const isOpen = useParcelSheet((state) => state.isOpen);
    const isNear = useWorldRead((world) => {
        const character = readLocalCharacter(world);
        return !!character && isWithinInteractReach(world, crate, character);
    });
    useEffect(() => {
        if (isOpen && !isNear) closeParcelSheet();
    }, [isOpen, isNear]);
    return null;
}

/** The crate by the farm's signpost while the parcel holds goods. */
export function ParcelCrate() {
    const isHeld = useWorldRead(isParcelHeld);
    if (!isHeld) return null;
    return (
        <Entity name="town parcel" position={cratePlace}>
            <Interact
                prompt="Open"
                radius={reach}
                onInteract={openParcelSheet}
            />
            <InteractPrompt
                className={farmPressPromptClass}
                promptHeight={readFarmPromptHeight(reach)}
            />
            <CloseOutOfReach />
            <Views>
                <CrateLook />
            </Views>
        </Entity>
    );
}
