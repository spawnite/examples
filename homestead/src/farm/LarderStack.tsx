import {
    box,
    Entity,
    Interact,
    InteractPrompt,
    Stack,
    Text,
    useCharacter,
    useEntity,
    useTrait,
    useWorld,
    useWorldRead,
    Views,
    type Entity as EntityHandle,
    type Position,
} from "@spawnite/engine";
import { useMemo } from "react";
import { crateFields, GoalPieces, shapeCrates } from "../kits/diorama-village";
import { KitMesh } from "../kits/diorama-village/kitMesh";
import { countItemSpace } from "@spawnite/engine/inventory";
import { readCount } from "./countLooks";
import {
    listItemCounts,
    nameItemCount,
    type FarmItem,
    type FarmItemCount,
} from "./items";
import {
    isTakingBack,
    LarderKind,
    LarderTrait,
    readLarderFill,
    readLarderRules,
} from "./larder";
import {
    farmPressPromptClass,
    farmPromptClass,
    readFarmPromptHeight,
    useIsAtOtherPress,
} from "./prompt";
import { ThingTag } from "./ThingTag";

//  Anno's warehouse and Hay Day's silo show what they hold; a larder
//  here is a stack of crates by a door, filled at a press from the
//  player's bag: the village bakery's, its counts on the bakery's card,
//  and the harbour's store at the quay's warehouse, its counts over it.

/** Metres along each side of a crate of the stack. */
const crateSize = 0.8;
const larderLook = crateFields.parse({ size: crateSize, count: 3 });
const larderSeed = 47;

/** Metres over the stack's foot a store's counts stand. */
const countHeight = 2.2;

/** The goods `larder` holds, each with its count, in the order every
 *  list of stock takes, or none without a larder. */
export function useLarderGoods(
    larder: EntityHandle | undefined,
): FarmItemCount[] {
    const record = useTrait(larder, LarderTrait);
    return record ? listItemCounts(record.goods) : [];
}

/** What `LarderCounts` takes. */
export interface LarderCountsProps {
    goods: FarmItemCount[];
    /** Whose room the counts fill.
     *  @defaultValue the village bakery's */
    kind?: LarderKind;
}

/** A larder's goods' counts with the room they fill together: the
 *  bakery card's first row, or a store's card over its stack. */
export function LarderCounts({
    goods,
    kind = LarderKind.Bakery,
}: LarderCountsProps) {
    const world = useWorld();
    //  Read for its rerender: an upgrade raises the bakery's room.
    const room = useWorldRead(() => readLarderRules(world, kind).room);
    let held = 0;
    for (const { count } of goods) held += count;
    return (
        <Stack gap="xs" align="center">
            <GoalPieces
                chain={[
                    goods.map(({ item, count }) => ({
                        ...readCount(item),
                        have: count,
                    })),
                ]}
            />
            <Text size="sm" className="text-inherit">
                {`${held}/${room}`}
            </Text>
        </Stack>
    );
}

/** The stack of crates, and a store's counts over it. The bakery's
 *  counts stand on its card over the crate 1.8 m east, since two cards
 *  that close cover each other. */
function LarderLook() {
    const parts = useMemo(
        () => shapeCrates({ fields: larderLook, seed: larderSeed }),
        [],
    );
    const entity = useEntity();
    const kind = useTrait(entity, LarderTrait)?.kind ?? LarderKind.Bakery;
    const goods = useLarderGoods(entity);
    const isAtOther = useIsAtOtherPress();
    return (
        <>
            {parts.map(({ texture, geometry }) => (
                <KitMesh
                    key={texture.name}
                    texture={texture}
                    geometry={geometry}
                />
            ))}
            {kind !== LarderKind.Bakery && goods.length > 0 && !isAtOther && (
                <ThingTag
                    position={[0, countHeight, 0]}
                    className={farmPromptClass}
                >
                    <LarderCounts goods={goods} kind={kind} />
                </ThingTag>
            )}
        </>
    );
}

//  In the order the press moves them, as the store fills the dearest
//  first: a transaction, not a list of stock.
/** So many of each good, as a prompt lists them: "8 bread, 2 flour". */
const listGoods = (goods: Readonly<Partial<Record<FarmItem, number>>>) =>
    (Object.entries(goods) as [FarmItem, number][])
        .filter(([, count]) => count > 0)
        .map(([item, count]) => nameItemCount(item, count))
        .join(", ");

/** The larder's prompt, as the press reads it: the goods a press puts in
 *  from the bag, or, where it can put none in, that it gives its goods
 *  back, or what it takes while it is empty and the bag holds none. */
function LarderPrompt() {
    const world = useWorld();
    const character = useCharacter();
    const larder = useEntity();
    const prompt = useWorldRead(() => {
        const { name, goodRoom, emptyLine } = readLarderRules(
            world,
            larder.get(LarderTrait)?.kind,
        );
        const fill = character
            ? listGoods(readLarderFill(world, larder, character))
            : "";
        if (fill) return `Fill the ${name.toLowerCase()}: ${fill}`;
        const held = (
            Object.entries(larder.get(LarderTrait)?.goods ?? {}) as [
                FarmItem,
                number,
            ][]
        )
            .filter(([, count]) => count > 0)
            .map(([item]) => item);
        if (held.length === 0) return emptyLine;
        if (!character || !isTakingBack(world, larder, character))
            return `${name} holds ${goodRoom} of each good at most`;
        //  A press gives back as much as the bag has room for, which a
        //  count could promise wrongly where goods share its last slot.
        return held.some((item) => countItemSpace(character, item) > 0)
            ? `Take back the ${name.toLowerCase()}'s goods`
            : "Bag full";
    });
    return (
        <>
            <Interact prompt={prompt} radius={1.4} />
            <InteractPrompt
                className={farmPressPromptClass}
                promptHeight={readFarmPromptHeight(1.4)}
            />
        </>
    );
}

/** What `LarderStack` takes. */
export interface LarderStackProps {
    /** The stack's foot, on the ground. */
    position: Position;
    /** Which larder it is.
     *  @defaultValue the village bakery's */
    kind?: LarderKind;
}

/** A larder a press fills: the village bakery's, which the baker draws
 *  each batch from, or the harbour's store, which its villagers sell and
 *  ship from. */
export function LarderStack({
    position,
    kind = LarderKind.Bakery,
}: LarderStackProps) {
    return (
        <Entity
            name={kind === LarderKind.Bakery ? "larder" : kind}
            position={position}
            collider={{
                shape: box({ size: [crateSize * 2, crateSize, crateSize] }),
                offset: [0, crateSize / 2, 0],
            }}
            traits={[LarderTrait({ kind, goods: {} })]}
        >
            <LarderPrompt />
            <Views>
                <LarderLook />
            </Views>
        </Entity>
    );
}
