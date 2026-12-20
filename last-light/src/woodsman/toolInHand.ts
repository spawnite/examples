import { useCharacter, useTrait, type Entity } from "@spawnite/engine";
import { create } from "zustand";
import type { Tool } from "../gathering/tool";
import { ToolCarryTrait } from "./toolCarry";

/** The tool each keeper's view has mounted in his right hand on this
 *  page, by the keeper's entity, which tells two worlds' keepers apart:
 *  `WoodsmanTool` writes it as it mounts
 *  and lets go of the tool's hold. A page drawing a return behind the
 *  room keeps the tool mounted after the room clears its record. */
export const useMountedTools = create<{
    tools: ReadonlyMap<Entity, Tool>;
}>(() => ({ tools: new Map() }));

/** Writes `tool` as the one `entity`'s view has mounted, null for none. */
export function setMountedTool(entity: Entity, tool: Tool | null) {
    const { tools } = useMountedTools.getState();
    if ((tools.get(entity) ?? null) === tool) return;
    const next = new Map(tools);
    if (tool === null) next.delete(entity);
    else next.set(entity, tool);
    useMountedTools.setState({ tools: next });
}

/** Whether a tool holds `entity`'s right hand, which then holds no
 *  weapon: from its equip until its unequip lets it go, as the room's
 *  record of the tool he equipped streams to every page, and while this
 *  page's view still has the tool mounted, so a weapon never mounts in
 *  the same hand. A weapon the hotbar names waits for it, as Rust puts
 *  one item away before the next comes out. */
export function useIsToolInRightHand(entity: Entity) {
    const recorded = useTrait(entity, ToolCarryTrait)?.tool ?? null;
    const mounted = useMountedTools((state) => state.tools.has(entity));
    return recorded !== null || mounted;
}

/** Whether a tool holds the player's own keeper's right hand, as
 *  `useIsToolInRightHand` reads it; false with no keeper. */
export function useIsOwnToolInHand() {
    const character = useCharacter();
    const recorded = useTrait(character, ToolCarryTrait)?.tool ?? null;
    const mounted = useMountedTools(
        (state) => character !== undefined && state.tools.has(character),
    );
    return recorded !== null || mounted;
}
