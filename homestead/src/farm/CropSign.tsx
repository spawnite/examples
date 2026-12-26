import {
    Anchor,
    Button,
    ButtonVariant,
    Entity,
    Image,
    Interact,
    InteractChoiceTrait,
    InputType,
    InteractPrompt,
    Panel,
    sendCommand,
    readBoundKeys,
    Row,
    Text,
    useAction,
    useEntity,
    useMachineState,
    usePlayer,
    usePreferredInput,
    useTrait,
    useWorld,
    useWorldRead,
    Views,
    type Entity as EntityHandle,
    type PageActionHandle,
    type Position,
} from "@spawnite/engine";
import { domAnimation, LazyMotion, m } from "motion/react";
import { createRef, type RefObject } from "react";
import {
    Picker,
    useReleasePointerFocus,
    type PickerOption,
} from "../kits/diorama-village";
import { useIsBagOpen } from "./BagPanel";
import { noPicture, readCount } from "./countLooks";
import {
    cropChoices,
    CropChoice,
    cropsOnMap,
    farmCrops,
    readSownCrop,
    type FarmCrop,
} from "./crops";
import { farm } from "./farm.plugin";
import { readAutoCrop, readPlotCrop } from "./fieldsJob";
import { readStandingLand } from "./jobLand";
import { itemNames, itemPrices } from "./items";
import { FarmMap, FarmMapTrait } from "./maps";
import {
    CropSignTrait,
    isPlanted,
    PlotCropChoiceTrait,
    PlotMachine,
    PlotTrait,
} from "./plot";
import {
    farmPressPromptClass,
    farmPromptClass,
    readFarmPromptHeight,
} from "./prompt";
import { ThingTag } from "./ThingTag";
import { PadCardRow } from "./PadCardRow";

//  Hay Day opens a tray of its crops beside the field a player taps, and
//  Stardew Valley plants the seed in hand. A plot here keeps one crop,
//  set at the stake on its soil, which the player and the farmhand both
//  sow: the press moves it on, as one button reaches every choice, and
//  the picker that grows out of the stake takes a tap, a click or a key.

/** Metres in from a plot's east and south edges its stake stands, where
 *  the kit's plot draws it, on the path's side. */
export const stakeIn = { east: 0.5, south: 0.45 };

/** Metres within which a farmer's press reaches the sign, about the
 *  plot's corner by the stake, which the plot's own press points leave
 *  to it. */
const signReach = 1.3;
const pressOffset: Position = [stakeIn.east, 0, stakeIn.south];

/** Metres over the stake's foot the press's prompt stands, over the
 *  farmer's hat, and the next crop's tag. */
const promptHeight = readFarmPromptHeight(signReach);
const nextTagHeight = 1.7;

//  Over the farmer's hat stands the prompt, so the picker hangs from the
//  stake's foot, toward the camera, where a phone held upright has room
//  for its two rows.
/** Where the picker's top edge hangs from, from the stake's foot. */
const pickerAt: Position = [0, 0, 0.6];

/** The key that chooses each crop, and Auto's. */
const choiceActions: Record<CropChoice, PageActionHandle> = {
    [CropChoice.Wheat]: farm.actions.pickFirst,
    [CropChoice.Carrot]: farm.actions.pickSecond,
    [CropChoice.Corn]: farm.actions.pickThird,
    [CropChoice.Auto]: farm.actions.pickFourth,
};
const everyPlotAction = farm.actions.pickFifth;

//  The button dims a toggle that is off, which over the grass read as a
//  crop locked and hid its price; every choice is one the player can
//  take, so each draws whole and the chosen one carries the lit rim.
/** A card's look over the prompt's plate: whole whether chosen or not,
 *  the chosen one's rim lit, and a little shorter on a phone held
 *  upright, so its two rows fit. */
const cardClass =
    "opacity-100! aria-pressed:border-[#ffe08a] aria-pressed:ring-[3px] aria-pressed:ring-[#ffe08a] max-sm:py-1";

/** Each choice's card on the picker while it shows, which the guide
 *  rings. */
export const cropCards: Record<
    CropChoice,
    RefObject<HTMLButtonElement | null>
> = {
    [CropChoice.Wheat]: createRef(),
    [CropChoice.Carrot]: createRef(),
    [CropChoice.Corn]: createRef(),
    [CropChoice.Auto]: createRef(),
};

/** A crop's seconds from sowing to ripe. */
const readRipeSeconds = (crop: FarmCrop) =>
    Object.values(farmCrops[crop].growSeconds).reduce(
        (sum, seconds) => sum + seconds,
        0,
    );

/** Whether the map's plots take a choice: more than one crop grows there. */
export const isChoosingMap = (map: FarmMap) => cropsOnMap[map].length > 1;

/** Each choice `map`'s signs offer: each crop with what one sells for and
 *  its seconds to ripe, then Auto, named for what it does, with the crop
 *  it sows now. */
function readChoiceOptions(
    map: FarmMap,
    autoCrop: FarmCrop,
): PickerOption<CropChoice>[] {
    const crops = cropsOnMap[map].map((crop) => {
        const { item } = farmCrops[crop];
        return {
            id: cropChoices[crop],
            ...readCount(item),
            detail: `${itemPrices[item] ?? 0} coins · ${readRipeSeconds(crop)} s`,
            action: choiceActions[cropChoices[crop]],
        };
    });
    const { item } = farmCrops[autoCrop];
    return [
        ...crops,
        {
            id: CropChoice.Auto,
            label: "Most needed",
            image: readCount(item).image,
            detail: itemNames[item].many,
            action: choiceActions[CropChoice.Auto],
        },
    ];
}

/** What `CropPicker` takes. */
export interface CropPickerProps {
    /** The sign it opens from. */
    sign: EntityHandle;
    /** The plot whose crop it sets. */
    plot: EntityHandle;
}

/** While the player stands at `sign`, each crop the plot takes, its
 *  choice lit, growing out of the stake: a tap, a click or a key chooses
 *  for this plot, and All plots sets every plot with a sign to it. */
export function CropPicker({ sign, plot }: CropPickerProps) {
    const world = useWorld();
    const map = useTrait(world, FarmMapTrait)?.map ?? FarmMap.Farm;
    const isAtSign =
        useTrait(usePlayer(), InteractChoiceTrait)?.interactable === sign;
    const choice = useTrait(plot, PlotCropChoiceTrait)?.choice;
    //  It steps aside while the bag is open, as the bag's panel fills
    //  the screen.
    const isBagOpen = useIsBagOpen();
    //  Read only while it shows: Auto's read scans the board and the
    //  bakery.
    const autoCrop = useWorldRead(() =>
        isAtSign && !isBagOpen
            ? readSownCrop(map, readAutoCrop(readStandingLand(world)))
            : null,
    );
    if (!isAtSign || !choice || isBagOpen || !autoCrop) return null;
    const choose = (chosen: CropChoice, every = false) =>
        void sendCommand(world, farm.commands.chooseCrop, {
            choice: chosen,
            every,
        });
    return (
        <Panel
            anchor={Anchor.Above}
            keepOnScreen
            //  Its top edge on the point, where Above stands its foot.
            className="mt-2 translate-y-0"
        >
            <LazyMotion features={domAnimation}>
                <m.div
                    initial={{ scale: 0 }}
                    animate={{ scale: 1 }}
                    transition={{ type: "spring", duration: 0.3, bounce: 0.3 }}
                    //  A row of five, three across on a phone held upright.
                    className="pointer-events-auto grid origin-top grid-cols-5 gap-1.5 max-sm:grid-cols-3 max-sm:gap-1"
                >
                    <PadCardRow>
                        <Picker
                            options={readChoiceOptions(map, autoCrop)}
                            chosen={choice}
                            cardRefs={cropCards}
                            onChoose={(chosen) => choose(chosen)}
                            className={`${farmPromptClass} ${cardClass}`}
                        />
                        <EveryPlotButton onPress={() => choose(choice, true)} />
                    </PadCardRow>
                </m.div>
            </LazyMotion>
        </Panel>
    );
}

/** What `EveryPlotButton` takes. */
interface EveryPlotButtonProps {
    onPress: () => void;
}

//  A click focuses the button, and a focused button owns Space, so the
//  next Space would set every plot again rather than reach the sign's
//  press: a pointer's press lets the focus go, as the picker's cards do.
/** Sets every plot with a sign to the lit crop, on a click, a tap or its
 *  key. */
function EveryPlotButton({ onPress }: EveryPlotButtonProps) {
    useAction(everyPlotAction, { onPress });
    const releasePointerFocus = useReleasePointerFocus();
    const key = (readBoundKeys(everyPlotAction)[0] ?? "").replace(/^Digit/, "");
    const isPad = usePreferredInput() === InputType.Gamepad;

    return (
        <Button
            variant={ButtonVariant.Plain}
            label="All plots"
            {...(key && { keyShortcuts: key })}
            onPress={() => {
                onPress();
                releasePointerFocus();
            }}
            className={`${farmPromptClass} ${cardClass} px-2 py-1.5 text-sm`}
        >
            <Text className="text-inherit">All plots</Text>
            {key && !isPad && (
                <Text
                    as="kbd"
                    className="absolute top-0.5 left-1 text-[10px] text-inherit opacity-70 pointer-coarse:hidden"
                >
                    {key}
                </Text>
            )}
        </Button>
    );
}

/** What `NextCropTag` takes. */
interface NextCropTagProps {
    plot: EntityHandle;
}

/** Over the stake while the plot grows one crop and its sign is set to
 *  another, and the picker is not showing: the next one's picture, after
 *  an arrow. The stake's board shows the crop in the ground. */
function NextCropTag({ plot }: NextCropTagProps) {
    const world = useWorld();
    const record = useTrait(plot, PlotTrait);
    const next = useWorldRead(() => readPlotCrop(world, plot));
    //  The picker's lit card names the next crop while it shows.
    const isAtSign =
        useTrait(usePlayer(), InteractChoiceTrait)?.interactable ===
        useEntity();
    const isBagOpen = useIsBagOpen();
    const isPickerShown = isAtSign && !isBagOpen;
    if (!record || !isPlanted(plot) || record.crop === next || isPickerShown)
        return null;
    const { item } = farmCrops[next];
    return (
        <ThingTag
            position={[0, nextTagHeight, 0]}
            className={`${farmPromptClass} px-1.5 py-1`}
        >
            <Row gap="xs" align="center">
                <Text size="sm" aria-hidden>
                    →
                </Text>
                <Image
                    src={readCount(item).image ?? noPicture}
                    label={`Next ${itemNames[item].many.toLowerCase()}`}
                    className="size-6"
                />
            </Row>
        </ThingTag>
    );
}

/** What `CropSign` takes. */
export interface CropSignProps {
    /** The plot whose crop it sets. */
    plot: EntityHandle;
    /** The stake's foot, on the plot's soil. */
    position: Position;
}

/** The press at a plot's stake, on a map whose plots take more than one
 *  crop, once the plot stands open: a press moves its crop on, wheat,
 *  carrots, corn, then the most needed, and the picker grows out of it
 *  while the player stands there. */
export function CropSign({ plot, position }: CropSignProps) {
    const world = useWorld();
    const map = useTrait(world, FarmMapTrait)?.map ?? FarmMap.Farm;
    const state = useMachineState(PlotMachine, plot);
    if (!isChoosingMap(map) || !state || state === "wild") return null;
    return (
        <Entity
            name="crop sign"
            position={position}
            traits={[CropSignTrait({ plot })]}
        >
            <Interact
                prompt="Next crop"
                radius={signReach}
                offset={pressOffset}
            />
            <InteractPrompt
                className={farmPressPromptClass}
                promptHeight={promptHeight}
            />
            <Views>
                <NextCropTag plot={plot} />
                <group position={pickerAt}>
                    <SignPicker plot={plot} />
                </group>
            </Views>
        </Entity>
    );
}

/** The picker of the sign it mounts in. */
function SignPicker({ plot }: Pick<CropPickerProps, "plot">) {
    return <CropPicker sign={useEntity()} plot={plot} />;
}
