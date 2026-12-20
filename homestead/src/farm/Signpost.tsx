import {
    Button,
    ButtonVariant,
    Entity,
    Image,
    Interact,
    InteractChoiceTrait,
    InteractPrompt,
    isTeleportAvailable,
    Panel,
    readBoundKeys,
    Row,
    Stack,
    sendCommand,
    Slot,
    Text,
    useAction,
    usePlayer,
    useTrait,
    useWorld,
    useWorldRead,
    type PageActionHandle,
} from "@spawnite/engine";
import { useEffect, useRef } from "react";
import { create } from "zustand";
import { farm } from "./farm.plugin";
import { FarmMap, FarmMapTrait, isSignpostMap, SignpostTrait } from "./maps";
import {
    farmPressPromptClass,
    farmPromptClass,
    readFarmPromptHeight,
    touchTargetClass,
} from "./prompt";
import { routeMapNames } from "./RouteCards";
import { routePictures, townPicture } from "./routePictures";
import { openTownDoor } from "./TownDoorPicker";
import { listSignpostMaps, signpostPlaces, signpostReach } from "./signposts";
import { BoundPrompt } from "./BoundPrompt";
import { PadCardRow } from "./PadCardRow";
import { closeBag, useIsBagOpen } from "./BagPanel";
import { closeBook, useBook } from "./bookStore";
import { CornerClose } from "./CornerClose";
import { closeOnPressOutside, useCloseUnderMenu } from "./panelClose";

//  Stardew Valley's minecart opens a short list of its stops at a press,
//  each a tap away. A signpost's press opens its maps at the foot of the
//  screen, as a shop's counter opens its offers, and a click, a tap or
//  its key takes the player there.

/** Metres over the signpost's foot its prompt stands. */
const promptHeight = readFarmPromptHeight(signpostReach);

/** The key that picks each place, by its place on the list: the board's
 *  three keys, since a signpost and the board are never at hand together,
 *  and a fourth for the town once every other map is listed. */
export const pickActions: readonly PageActionHandle[] = [
    farm.actions.pickFirst,
    farm.actions.pickSecond,
    farm.actions.pickThird,
    farm.actions.pickFourth,
];

/** Whether the list of the signpost the player stands at shows, which a
 *  press of the signpost flips. */
const useSignpostList = create<{ isOpen: boolean }>()(() => ({
    isOpen: false,
}));

//  One panel stands at a time: the list shuts the bag and the book as it
//  opens, and either opening shuts it, so no two take the same press.
const toggleList = () => {
    const isOpen = !useSignpostList.getState().isOpen;
    if (isOpen) {
        closeBag();
        closeBook();
    }
    useSignpostList.setState({ isOpen });
};
const closeList = () => useSignpostList.setState({ isOpen: false });

/** What `Signpost` takes: the map it stands on. */
export interface SignpostProps {
    map: FarmMap;
}

/** The signpost beside `map`'s first road, which its map file draws: a
 *  press opens the list of the town, where a move there can run, and the
 *  other outdoor maps the player has stood on. */
export function Signpost({ map }: SignpostProps) {
    const world = useWorld();
    //  A signpost with nothing to list, such as a new farm's on a page
    //  with no town, offers no press.
    const hasPlaces = useWorldRead(
        () =>
            isTeleportAvailable(world) ||
            (isSignpostMap(map) && listSignpostMaps(world, map).length > 0),
    );
    if (!isSignpostMap(map)) return null;
    return (
        <Entity
            name="signpost"
            position={signpostPlaces[map]}
            traits={[SignpostTrait()]}
        >
            {hasPlaces && (
                <>
                    <Interact
                        prompt="Travel"
                        radius={signpostReach}
                        onInteract={toggleList}
                    />
                    <InteractPrompt
                        className={farmPressPromptClass}
                        promptHeight={promptHeight}
                    />
                </>
            )}
        </Entity>
    );
}

/** What `PlaceCard` takes: the place's name and picture, what a pick
 *  does, and the key that picks it. */
interface PlaceCardProps {
    name: string;
    picture: string;
    onTravel: () => void;
    pickAction?: PageActionHandle;
}

/** One place on the list: its picture and its name, a click, a tap or
 *  its key taking the player there. */
function PlaceCard({ name, picture, onTravel, pickAction }: PlaceCardProps) {
    const travel = () => {
        closeList();
        onTravel();
    };
    useAction(pickAction ?? farm.actions.pickFirst, {
        enabled: pickAction !== undefined,
        onPress: travel,
    });
    const key =
        pickAction && readBoundKeys(pickAction)[0]?.replace(/^Digit/, "");
    return (
        <Button
            variant={ButtonVariant.Plain}
            label={`Travel to the ${name.toLowerCase()}`}
            {...(key && { keyShortcuts: key })}
            onPress={travel}
            className={`${farmPromptClass} ${touchTargetClass} min-w-28 items-stretch px-2 py-1.5 text-left`}
        >
            <Row gap="sm" align="center">
                <Image
                    src={picture}
                    label={name}
                    className="size-10 shrink-0 rounded-sm"
                />
                <Text size="sm" className="font-semibold text-inherit">
                    {name}
                </Text>
                {pickAction && (
                    <BoundPrompt
                        input={pickAction}
                        className="ml-auto pointer-coarse:hidden"
                    />
                )}
            </Row>
        </Button>
    );
}

/** The maps of the signpost the player stands at, at the foot of the
 *  screen, once a press opened them: shut again as the player walks off,
 *  presses the signpost again, its ✕, Escape or anywhere beside it. */
export function SignpostPanel() {
    const world = useWorld();
    const isOpen = useSignpostList(({ isOpen }) => isOpen);
    const sign = useTrait(usePlayer(), InteractChoiceTrait)?.interactable;
    const isAtSign = !!sign?.has(SignpostTrait);
    const here = useTrait(world, FarmMapTrait)?.map ?? FarmMap.Farm;
    const maps = useWorldRead(() => listSignpostMaps(world, here));
    //  No town card where nothing could take the player there.
    const canVisitTown = useWorldRead(isTeleportAvailable);
    useEffect(() => {
        if (!isAtSign) closeList();
    }, [isAtSign]);
    //  Shut with the HUD, so a map arrived at starts with it shut.
    useEffect(() => closeList, []);
    useCloseUnderMenu(closeList);
    const isBagOpen = useIsBagOpen();
    const isBookOpen = useBook(({ isOpen }) => isOpen);
    useEffect(() => {
        if (isBagOpen || isBookOpen) closeList();
    }, [isBagOpen, isBookOpen]);
    const isShown = isOpen && isAtSign;
    //  Marks the panel the list draws in, whose box takes no press away.
    const markRef = useRef<HTMLDivElement>(null);
    useEffect(
        () =>
            isShown
                ? closeOnPressOutside(
                      () => [markRef.current?.parentElement],
                      closeList,
                  )
                : undefined,
        [isShown],
    );
    if (!isShown) return null;
    return (
        <Panel
            slot={Slot.Bottom}
            className="relative w-max max-w-[calc(100vw-1rem)] flex-row flex-wrap items-stretch justify-center gap-1.5"
        >
            <PadCardRow>
                <Stack ref={markRef} className="hidden">
                    {null}
                </Stack>
                {maps.map((map, index) => (
                    <PlaceCard
                        key={map}
                        name={routeMapNames[map]}
                        picture={routePictures[map]}
                        onTravel={() =>
                            void sendCommand(world, farm.commands.travel, {
                                to: map,
                            })
                        }
                        pickAction={pickActions[index]}
                    />
                ))}
                {canVisitTown && (
                    <PlaceCard
                        name="Town"
                        picture={townPicture}
                        onTravel={openTownDoor}
                        pickAction={pickActions[maps.length]}
                    />
                )}
                <CornerClose label="Close the signpost" onPress={closeList} />
            </PadCardRow>
        </Panel>
    );
}
