import {
    addOrSetTrait,
    createQuery,
    defineCommand,
    defineSystem,
    definePlugin,
    maxCommandBurst,
    maxCommandsPerSecond,
    oneOf,
    Phase,
    readCommands,
    readEach,
    readTrait,
    readUnixSeconds,
    removeTrait,
    type AuthoritativeStep,
    type Entity,
} from "@spawnite/engine/core";
import { createElement } from "react";
import { CarrierTrait, setCarryCapacity } from "@spawnite/engine/carrying";
import { basketCapacity } from "../juice/cargo";
import {
    IslandWorkerTrait,
    HeldToolTrait,
    IslandTool,
    toolSeconds,
    trainedCapacity,
} from "./helpers";
import { plateau, toolRackZone, type Spot } from "../land/layout";
import { HeldTool } from "../views/ToolRackView";

//  The tool rack beside the presses: a peg for each tool, a free loan for
//  every player on the island, visitors too. A tap at the rack lends the
//  island's workers a training's effect for three minutes, one tool at a
//  time for all of them.

/** Metres along the rack from its centre each tool's peg hangs. */
const pegOffsets: Record<IslandTool, number> = {
    [IslandTool.BigBasket]: -0.45,
    [IslandTool.PrepKnife]: 0.45,
};

/** Where a peg hangs. */
export function toolPegAt(tool: IslandTool): Spot {
    const [x, z] = toolRackZone.centre;
    return [x + pegOffsets[tool], plateau, z];
}

const heldQuery = createQuery(HeldToolTrait);

/** Sets `worker`'s carry to what `tool` lends it: the big basket's 18,
 *  or a basket's 12. A capacity lowered under a load keeps the load. */
function fitCarry(step: AuthoritativeStep, worker: Entity, tool?: IslandTool) {
    const capacity =
        tool === IslandTool.BigBasket ? trainedCapacity : basketCapacity;
    const carrier = readTrait(worker, CarrierTrait);
    if (carrier && carrier.capacity !== capacity)
        setCarryCapacity(step, worker, capacity);
}

const islandWorkerQuery = createQuery(IslandWorkerTrait);

/** Lends every worker the tool each `lendTool` names for three minutes, in
 *  place of the one they held, or the same one again from now. */
function lendTools(step: AuthoritativeStep) {
    for (const command of readCommands(step, toolRack.commands.lendTool)) {
        const { tool } = command.payload;
        const held = {
            tool,
            endsAtSeconds: readUnixSeconds(step) + toolSeconds,
        };
        readEach(step.world, islandWorkerQuery, (_traits, worker) => {
            addOrSetTrait(step, worker, HeldToolTrait, held);
            fitCarry(step, worker, tool);
        });
        command.accept();
    }
}

/** Takes `worker`'s tool back, and its carry with it. */
function returnTool(step: AuthoritativeStep, worker: Entity) {
    removeTrait(step, worker, HeldToolTrait);
    fitCarry(step, worker);
}

/** Takes each tool back once its three minutes run out. */
function returnTools(step: AuthoritativeStep) {
    const now = readUnixSeconds(step);
    readEach(step.world, heldQuery, ([held], worker) => {
        if (now >= held.endsAtSeconds) returnTool(step, worker);
    });
}

export const toolRack = definePlugin(() => ({
    name: "tool-rack",
    //  An overlay rather than a worker's own views: an `<Npc>`'s children
    //  are its behaviours, outside the character's worker.
    characterOverlay: ({ entity }) => createElement(HeldTool, { entity }),
    commands: {
        lendTool: defineCommand(
            { tool: oneOf(IslandTool) },
            { perSecond: maxCommandsPerSecond, burst: maxCommandBurst },
        ),
    },
    systems: [
        defineSystem({
            name: "lend",
            phase: Phase.Rules,
            answers: ["lendTool"],
            description: "Lends every worker the tool a tap at the rack names.",
            run: lendTools,
        }),
        defineSystem({
            name: "return",
            phase: Phase.Rules,
            description: "Takes a tool back once its three minutes run out.",
            run: returnTools,
        }),
    ],
}))();
