import {
    InteractPrompt,
    Text,
    TransformTrait,
    useCharacter,
    useWorldRead,
    type Entity,
} from "@spawnite/engine";
import { useInventory } from "@spawnite/engine/inventory";
import { palette } from "@spawnite/ui";
import { isStruckStone } from "./bite";
import type { PlacedSite } from "./forestSites";
import { nodeGathers, nodeHealth } from "./resources";
import { GatherNodeTrait } from "./nodes";
import { isStrikeInReach } from "./strike";
import { readSlotKey } from "./hotbarKeys";
import { readSwingPrompt } from "./swingPrompt";
import { readReadySwingTool } from "./SwingClick";

/** A swing node's prompt on the player's page: the tool to take and its
 *  hotbar key (`readSwingPrompt`), or nothing while its tool is in hand.
 *  A stone's shows only where the pick's point meets its face along the
 *  bearing from the player's character, which the engine's one radius
 *  round the node is not. */
export function SwingNodePrompt({
    site,
    entity,
}: {
    site: PlacedSite;
    entity: Entity;
}) {
    const own = useCharacter();
    const inHand = useWorldRead(() => (own ? readReadySwingTool(own) : null));
    const hotbar = useInventory((state) => state.hotbarSlots);
    const selectedHotbarSlot = useInventory(
        (state) => state.selectedHotbarSlot,
    );
    const bag = useInventory((state) => state.slots);
    const isShown = useWorldRead(() => {
        if (!isStruckStone(site.kind)) return true;
        const feet = own?.get(TransformTrait)?.position;
        const health = entity.get(GatherNodeTrait)?.health ?? nodeHealth;
        return feet !== undefined && isStrikeInReach(site, health, feet);
    });
    const prompt = readSwingPrompt({
        tool: nodeGathers[site.kind].tool,
        inHand,
        hotbar,
        selectedHotbarSlot,
        bag,
        keyOf: readSlotKey,
    });
    //  A touch screen has no key: its hotbar tiles equip.
    const keyClass = `${palette.hudKey} pointer-coarse:hidden`;
    return (
        <InteractPrompt
            entity={entity}
            enabled={isShown && prompt !== null}
            //  An open card hides it, as it hides every world prompt.
            className="ll-competes"
        >
            {prompt && prompt.key !== null && (
                <Text as="span" className={keyClass}>
                    {prompt.key}
                </Text>
            )}
            {prompt?.word}
        </InteractPrompt>
    );
}
