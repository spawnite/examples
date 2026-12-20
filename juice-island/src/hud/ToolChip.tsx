import {
    readTrait,
    readUnixSeconds,
    Text,
    useQueryFirst,
    useWorldRead,
} from "@spawnite/engine";
import { IslandWorkerTrait, HeldToolTrait } from "../workers/helpers";
import { formatClock } from "./BoatOrderCard";
import { toolNames } from "../scenes/ToolRack";

/** The tool the workers hold from the rack and its time left, in the boat
 *  order's sheet, while it lasts. */
export function ToolChip() {
    const worker = useQueryFirst(IslandWorkerTrait);
    const held = useWorldRead((world) => {
        const tool = worker && readTrait(worker, HeldToolTrait);
        if (!tool) return null;
        const left = Math.max(0, tool.endsAtSeconds - readUnixSeconds(world));
        return { tool: tool.tool, seconds: Math.ceil(left) };
    });
    if (!held) return null;
    return (
        <Text as="div" className="island-wood flex w-max py-1 px-1.5">
            <Text
                as="span"
                tabular
                className="island-parchment whitespace-nowrap px-3 py-0.5 text-[1.1em]"
            >
                {toolNames[held.tool]} {formatClock(held.seconds)}
            </Text>
        </Text>
    );
}
