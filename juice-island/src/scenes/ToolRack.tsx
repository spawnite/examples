import { Entity } from "@spawnite/engine";
import { IslandTool } from "../workers/helpers";
import { TapBubbleAt } from "../hud/TapBubble";
import { plateau, toolRackZone } from "../land/layout";
import { TapKind } from "../controls/tap";

//  The tool rack's place, where a tap's bubble lends the workers a tool,
//  which the room and every page mount.

/** Each tool as the rack's bubble names it. */
export const toolNames: Record<IslandTool, string> = {
    [IslandTool.BigBasket]: "Big basket",
    [IslandTool.PrepKnife]: "Prep knife",
};

export function ToolRack() {
    const [x, z] = toolRackZone.centre;
    return (
        <Entity key="tool-rack" position={[x, plateau, z]}>
            <TapBubbleAt kind={TapKind.ToolRack} index={0} />
        </Entity>
    );
}
