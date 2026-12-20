import { findToolTier, ToolItem } from "../gathering/kinds";
import { Tool } from "../gathering/tool";

//  The finish each tool tier wears in the keeper's hand: the starter's own
//  file, and the Deep's two woods over the same mesh, as the trunks wear
//  them. `toolLooks.ts` draws each.

/** A tool tier's look in the hand. */
export enum ToolFinish {
    /** The tool's own file. */
    Starter = "starter",
    /** Glossy black wood with an ember-warm edge. */
    Blackwood = "blackwood",
    /** Pale bone wood with red veins. */
    Heartwood = "heartwood",
}

const finishes: Readonly<Record<Tool | ToolItem, ToolFinish>> = {
    [Tool.Axe]: ToolFinish.Starter,
    [Tool.Pick]: ToolFinish.Starter,
    [ToolItem.BlackwoodAxe]: ToolFinish.Blackwood,
    [ToolItem.BlackwoodPick]: ToolFinish.Blackwood,
    [ToolItem.HeartwoodAxe]: ToolFinish.Heartwood,
    [ToolItem.HeartwoodPick]: ToolFinish.Heartwood,
};

/** The finish of the tool tier `item` holds, the starter's for an item
 *  that is no tool. */
export function readToolFinish(item: string | null | undefined): ToolFinish {
    const tier = item ? findToolTier(item) : undefined;
    return tier ? finishes[tier.item] : ToolFinish.Starter;
}

/** A finish a page saw a tool wear while it was carried. */
export interface SeenFinish {
    tool: Tool;
    finish: ToolFinish;
}

/** What `readShownFinish` reads: the hotbar's item in his right hand, the
 *  tool his hand shows, whether that tool is on its way back, and the
 *  finish the page last saw a carried tool wear, if any. */
export interface ShownFinishInput {
    rightItem: string | null;
    shownTool: Tool;
    isReturning: boolean;
    seen: SeenFinish | null;
}

/** The finish the tool in his hand wears: the tier the hotbar names while
 *  he carries that tool, and through its return the one the page saw it
 *  wear before, whatever the hotbar names by then. Null for a return
 *  whose tool the page never saw carried. */
export function readShownFinish({
    rightItem,
    shownTool,
    isReturning,
    seen,
}: ShownFinishInput): ToolFinish | null {
    if (!isReturning) {
        const tier = rightItem ? findToolTier(rightItem) : undefined;
        if (tier?.tool === shownTool) return readToolFinish(rightItem);
    }
    return seen?.tool === shownTool ? seen.finish : null;
}
