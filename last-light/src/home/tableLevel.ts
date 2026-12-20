import { readLocalPlayer, readPlayerId } from "@spawnite/engine";
import { PieceTrait } from "@spawnite/engine/building";
import type { Entity, World } from "@spawnite/engine/core";
import { isHomePiece } from "./pieces";
import { findHomeLantern, readBuildLevel } from "./rules";

/** The lantern level a crafting table's tier follows: its home's for a
 *  placed table, `entity`, or the local player's home's where there is no
 *  table, as for the hammer's placement ghost, since the table it places
 *  stands in that home. 0 where neither has a lantern. */
export function readTableLevel(world: World, entity: Entity | undefined) {
    if (!entity) {
        const player = readLocalPlayer(world);
        return player ? readBuildLevel(world, readPlayerId(player)) : 0;
    }
    const record = entity.get(PieceTrait);
    if (!record || !isHomePiece(record.piece)) return 0;
    const land = findHomeLantern(world, {
        piece: record.piece,
        cell: [record.x, record.y, record.z],
        quarterTurns: record.quarterTurns,
    });
    return land?.level ?? 0;
}
