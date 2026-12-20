import {
    CoverClearing,
    Image,
    Row,
    Text,
    useCharacter,
    useEntity,
    useTrait,
    useWorld,
    useWorldRead,
} from "@spawnite/engine";
import { countItemSpace, InventoryTrait } from "@spawnite/engine/inventory";
import { Fragment } from "react";
import {
    Gatherable,
    GatherableKind,
    GatherableTrait,
    gatherableVerbs,
} from "../kits/diorama-village";
import { readCountClass, readPromptImage } from "./countLooks";
import {
    homesteadTreeLook,
    readSpotPromptItem,
    readSpotRules,
    type GatherableSpot,
} from "./gathering";
import { AxePulledTrait } from "./gladeGoals";
import { isFarmItem } from "./items";
import { PromptKey } from "./PricedPrompt";
import {
    farmPressPromptClass,
    kitPressReach,
    readFarmPromptHeight,
} from "./prompt";

//  A stand's clearing reads by its ground: the cover parts round each
//  oak's roots and each boulder and its rubble.
/** Metres round each of a stand's sources the cover parts. */
const standClearingRadius: Record<GatherableKind, number> = {
    [GatherableKind.Tree]: 1.6,
    [GatherableKind.Boulder]: 1.5,
};

/** The picture `spot`'s prompt shows, where it names a good. */
function readSpotPromptImage(spot: GatherableSpot) {
    const item = readSpotPromptItem(spot);
    return item ? readPromptImage(item) : undefined;
}

/** What the last swing at the source gives beside its picture, such as
 *  "1–2" or "2", or a warning while the bag lacks the room for it. */
function YieldCount() {
    const record = useTrait(useEntity(), GatherableTrait);
    const character = useCharacter();
    //  Read for its rerender: the bag the room below reads.
    useTrait(character, InventoryTrait);
    if (!record || !isFarmItem(record.item)) return null;
    const { item, min, max } = record;
    //  A last swing lands only where the bag has room for what it rolls.
    const room = character ? countItemSpace(character, item) : max;
    const warning = room < min ? "Full" : room < max ? "Nearly full" : null;
    return (
        <Text
            as="span"
            className={`tabular-nums text-inherit ${warning ? readCountClass(0, 1) : ""}`}
        >
            {warning ?? (min === max ? `${min}` : `${min}–${max}`)}
        </Text>
    );
}

/** What `GatherablePrompt` takes: the press's word and its picture. */
interface GatherablePromptProps {
    word: string;
    image: string | undefined;
}

//  Stardew Valley names no yield; Hay Day's obstacle card shows what it
//  gives. Here the press's own plate carries it as a picture and a count,
//  on the plain prompts' one line, so no card stands apart from it.
/** A tree's, a boulder's or a seam's prompt on one line: the key and the
 *  word, then what the last swing gives, its picture and its count. */
function GatherablePrompt({ word, image }: GatherablePromptProps) {
    return (
        <Row gap="lg" className="items-center">
            <Row gap="xs" className="items-center">
                <PromptKey />
                {word}
            </Row>
            <Row gap="xs" className="items-center">
                {image && (
                    <Image
                        src={image}
                        label=""
                        className="size-5 [image-rendering:pixelated]"
                    />
                )}
                <YieldCount />
            </Row>
        </Row>
    );
}

/** What `GatherableStand` takes: the trees and boulders it stands. */
export interface GatherableStandProps {
    spots: readonly GatherableSpot[];
    /** Whether its trees wait for the glade's axe: until the player pulls
     *  it from its stump they stand with no prompt and take no swing.
     *  @defaultValue `false` */
    needsAxe?: boolean;
}

/** The trees, boulders and seams a map's player swings at, each with
 *  the farm's rules for it and the cover parted round it: the farm's
 *  stand, the harbour meadow's oaks and the mine's seams and quarry. */
export function GatherableStand({
    spots,
    needsAxe = false,
}: GatherableStandProps) {
    const world = useWorld();
    const isAxePulled = useWorldRead(
        () => !!world.get(AxePulledTrait)?.isPulled,
    );
    const isEnabled = !needsAxe || isAxePulled;
    return spots.map((spot) => (
        <Fragment key={spot.position.join()}>
            <Gatherable
                {...(spot.kind === GatherableKind.Tree
                    ? { ...spot, ...homesteadTreeLook }
                    : spot)}
                rules={readSpotRules(spot)}
                enabled={spot.kind !== GatherableKind.Tree || isEnabled}
                promptClassName={farmPressPromptClass}
                promptHeight={readFarmPromptHeight(kitPressReach)}
                promptChildren={
                    <GatherablePrompt
                        word={gatherableVerbs[spot.kind].prompt}
                        image={readSpotPromptImage(spot)}
                    />
                }
            />
            <CoverClearing
                center={[spot.position[0], spot.position[2]]}
                radius={standClearingRadius[spot.kind]}
            />
        </Fragment>
    ));
}
