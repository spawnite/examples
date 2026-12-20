import {
    engineActions,
    InputPrompt,
    InteractPrompt,
    useWorldRead,
} from "@spawnite/engine";
import { readLocalPlayer, type Entity } from "@spawnite/engine/core";
import { findItem } from "@spawnite/engine/inventory";
import { useTableHint } from "./tableHint";
import {
    tableRefusalLines,
    TableRefusal,
    tierNames,
    type TableTier,
} from "./table";
import { readTableFor } from "./tables";
import { TableWorkTrait } from "./traits";

//  A crafting table's prompt. What stands ready on it leads, so a player who
//  walked off finds it where it was made, then why it takes no order, such
//  as a missing roof, then the first hour's step made there, else its tier.
//  E opens the table as it opens a chest, and the key shows wherever a
//  press there does something: an order can be placed, watched or
//  cancelled, or something stands ready.

/** What stands ready on a table, named: "Rifle ready", or "Rifle and 2 more
 *  ready", or null for nothing. */
export function readReadyLine(
    ready: readonly { item: string; count: number }[],
): string | null {
    const [first, ...rest] = ready;
    if (!first) return null;
    const name = findItem(first.item)?.displayName ?? first.item;
    const named = first.count > 1 ? `${name} ×${first.count}` : name;
    return rest.length === 0
        ? `${named} ready`
        : `${named} and ${rest.length} more ready`;
}

/** What the prompt at a table in reach says: what stands ready on it,
 *  `ready`, else what it waits for, else the first hour's step made there,
 *  `hint`, else its tier. */
export function readTablePromptLine(
    refusal: TableRefusal | null,
    tier: TableTier | null,
    {
        hint = null,
        ready = null,
    }: { hint?: string | null; ready?: string | null } = {},
): string {
    if (ready !== null) return ready;
    if (refusal !== null) return tableRefusalLines[refusal];
    if (hint !== null) return hint;
    return tier === null
        ? "Crafting table"
        : `Crafting table · Tier ${tierNames[tier]}`;
}

/** The prompt on one table, drawn while the engine picks it for the press.
 *  A table the player's group may not use shows none and takes no press
 *  here. */
export function TablePrompt({ entity }: { entity: Entity }) {
    const hint = useTableHint((state) => state.hint);
    const read = useWorldRead((world) => {
        const player = readLocalPlayer(world);
        const table = player ? readTableFor(world, entity, player) : null;
        const work = entity.get(TableWorkTrait);
        const ready = readReadyLine(work?.ready ?? []);
        const hasOrders = (work?.orders.length ?? 0) > 0;
        return table && { ...table, ready, hasOrders };
    });
    const line = read
        ? readTablePromptLine(read.refusal, read.tier, {
              hint,
              ready: read.ready,
          })
        : null;
    return (
        <InteractPrompt
            entity={entity}
            enabled={line !== null}
            className="ll-competes"
        >
            {(read?.refusal === null || read?.ready || read?.hasOrders) && (
                <InputPrompt input={engineActions.interact} />
            )}
            {line}
        </InteractPrompt>
    );
}
