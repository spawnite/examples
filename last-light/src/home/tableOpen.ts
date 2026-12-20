import {
    InteractedEvent,
    readEvents,
    type AuthoritativeStep,
} from "@spawnite/engine/core";
import { openStorage, StorageTrait } from "@spawnite/engine/inventory";
import { OpenRefusal, tellOpenRefused } from "../inventory/openRefused";
import { canOpenHomeStorage } from "./chest";
import { TableRecordTrait } from "./traits";

/** Opens each crafting table a player's character pressed E on, to that
 *  player, where its home's rule lets them, as a chest opens: its window
 *  holds what it makes and what stands ready on it. */
export function openPressedTables(step: AuthoritativeStep) {
    for (const { entity, record } of readEvents(step, InteractedEvent))
        if (
            entity?.has(TableRecordTrait) &&
            entity.has(StorageTrait) &&
            record.by &&
            !openStorage(step, record.by, entity)
        )
            tellOpenRefused(step, entity, {
                by: record.by,
                reason: canOpenHomeStorage(step.world, record.by, entity)
                    ? OpenRefusal.OutOfRange
                    : OpenRefusal.NotKeeper,
            });
}
