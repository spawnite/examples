import { findToolTier, toolTiers } from "./resources";
import { Tool } from "./tool";

/** What a swing node's prompt shows on the player's page. */
export interface SwingPrompt {
    word: string;
    /** The hotbar key that takes the tool in hand, or null for none. */
    key: string | null;
}

/** What `readSwingPrompt` reads. */
export interface SwingPromptOptions {
    /** The tool the node takes. */
    tool: Tool;
    /** The tool ready to swing, or null. */
    inHand: Tool | null;
    /** The hotbar's stacks, one a position, null where empty. */
    hotbar: readonly ({ item: string } | null)[];
    /** The selected hotbar position, where the player already asked
     *  to equip its tool. */
    selectedHotbarSlot?: number | null;
    /** The bag's stacks. */
    bag: readonly ({ item: string } | null)[];
    /** The key the player presses for a hotbar position. */
    keyOf: (hotbarSlot: number) => string;
}

const toolNames: Record<Tool, { name: string; article: string }> = {
    [Tool.Axe]: { name: "axe", article: "an" },
    [Tool.Pick]: { name: "pick", article: "a" },
};

/** Where `item` stands among `tool`'s tiers, or -1 for another item. */
function readToolRank(tool: Tool, item: string | undefined) {
    const tier = item ? findToolTier(item) : undefined;
    return tier?.tool === tool ? toolTiers.indexOf(tier) : -1;
}

/** The hotbar position that holds `tool`'s best tier, the first of equals,
 *  or -1 where the hotbar holds none. */
export function findBestToolSlot(
    tool: Tool,
    hotbar: readonly ({ item: string } | null | undefined)[],
): number {
    let best = -1;
    for (let slot = 0; slot < hotbar.length; slot++)
        if (
            readToolRank(tool, hotbar[slot]?.item) >
            readToolRank(tool, hotbar[best]?.item)
        )
            best = slot;
    return best;
}

/** A swing node's prompt: the tool to take, with the hotbar key of its
 *  best tier, or null where its tool is in hand or on its way there. The
 *  tracker's wood step teaches the click that swings it, so a node the
 *  player can already strike says nothing.
 *  The prompt only names; the interact key and a tap press nothing. */
export function readSwingPrompt({
    tool,
    inHand,
    hotbar,
    selectedHotbarSlot,
    bag,
    keyOf,
}: SwingPromptOptions): SwingPrompt | null {
    if (inHand === tool) return null;
    if (
        selectedHotbarSlot != null &&
        readToolRank(tool, hotbar[selectedHotbarSlot]?.item) >= 0
    )
        return null;
    const { name, article } = toolNames[tool];
    const best = findBestToolSlot(tool, hotbar);
    if (best >= 0) return { word: `Equip ${name}`, key: keyOf(best) };
    if (bag.some((stack) => readToolRank(tool, stack?.item) >= 0))
        return { word: `Put the ${name} on the hotbar`, key: null };
    return { word: `Needs ${article} ${name}`, key: null };
}
