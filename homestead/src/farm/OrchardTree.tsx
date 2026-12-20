import {
    defineBehaviour,
    Entity,
    Interact,
    InteractPrompt,
    RunContext,
    TransformTrait,
    useBehaviour,
    useCharacter,
    useEntity,
    useEvent,
    useTrait,
} from "@spawnite/engine";
import { useMemo } from "react";
import {
    launchPickup,
    measureTree,
    treeFields,
    TreeFruit,
} from "../kits/diorama-village";
import { readPromptImage } from "./countLooks";
import { farm } from "./farm.plugin";
import { FarmItem } from "./items";
import {
    OrchardPickedEvent,
    orchardRules,
    OrchardTrait,
    type OrchardSpot,
} from "./orchard";
import { farmPickups } from "./Pickups";
import {
    farmPressPromptClass,
    kitPressReach,
    readFarmPromptHeight,
} from "./prompt";

export const OrchardBehaviour = defineBehaviour({
    name: "orchard",
    trait: OrchardTrait,
    plugin: farm().name,
    runsOn: RunContext.Server,
    source: "src/farm/OrchardTree.tsx",
    description:
        "An orchard tree: a press picks its apples or pears into the bag, and the bare tree bears again a day later.",
});

/** The press at the tree's foot, its prompt while it bears, and the
 *  fruit that pops from its crown into the character that picks it. */
function OrchardPress({ item, seed }: Pick<OrchardSpot, "item" | "seed">) {
    useBehaviour(OrchardBehaviour, { item });
    const entity = useEntity();
    const tree = useTrait(entity, OrchardTrait);
    const character = useCharacter();
    //  homestead.json's orchard trees stand 4 m tall.
    const { fruits } = useMemo(
        () =>
            measureTree(
                treeFields.parse({
                    height: 4,
                    fruit:
                        item === FarmItem.Pear
                            ? TreeFruit.Pear
                            : TreeFruit.Apple,
                }),
                seed,
            ),
        [item, seed],
    );
    useEvent(
        OrchardPickedEvent,
        ({ entity: picked, record: { by, picked: count, left } }) => {
            const at = picked?.get(TransformTrait)?.position;
            if (!by || by !== character || !at) return;
            //  Each fruit flies from a cluster the crown stops showing.
            for (let index = 0; index < count; index += 1) {
                const share = (left + index + 0.5) / orchardRules.fruit;
                const cluster = fruits[Math.floor(share * fruits.length)];
                if (!cluster) continue;
                const [x, y, z] = cluster.position;
                launchPickup(farmPickups[item], {
                    from: [at.x + x, at.y + y, at.z + z],
                    into: by,
                    delaySeconds: 0.2 + index * 0.15,
                });
            }
        },
        { entity },
    );
    return tree && tree.fruit > 0 ? (
        <>
            <Interact prompt="Pick" radius={kitPressReach} />
            <InteractPrompt
                className={farmPressPromptClass}
                image={readPromptImage(item)}
                promptHeight={readFarmPromptHeight(kitPressReach)}
            />
        </>
    ) : null;
}

/** An orchard tree's press as the farm's entity, at the foot of the map's
 *  tree, whose crown shows the fruit it holds. */
export function OrchardTree({ item, position, seed }: OrchardSpot) {
    return (
        <Entity name={`orchard ${item} tree`} position={position}>
            <OrchardPress item={item} seed={seed} />
        </Entity>
    );
}
