import {
    createQuery,
    readEach,
    readPlayerId,
    type Entity,
    type PlayerEntity,
    type World,
} from "@spawnite/engine/core";
import { PieceTrait } from "@spawnite/engine/building";
import { findPlayerGroup } from "../group/group";
import { LanternTrait } from "../lantern/lantern";
import { LanternPieceTrait } from "../lantern/save";
import { HomePiece } from "./pieces";

//  Whether a player's group has a crafting table in sight, so a recipe
//  made away from one says to stand at it. A page holds only the pieces
//  near the player, so a table not on the page says nothing of the home:
//  the line then names a table to make it at, and never claims there is
//  none.

const tables = createQuery(PieceTrait);

/** Whether `piece` was built on the land of `group`'s home: the home owns
 *  its pieces, whoever placed them and whichever group they are in now. */
export function isGroupPiece(piece: Entity, group: Entity | null): boolean {
    if (group === null) return false;
    const home = piece.get(LanternPieceTrait)?.lantern;
    return home?.get(LanternTrait)?.group === group;
}

/** Whether a crafting table of `player`'s group's home stands on the
 *  page. */
export function isGroupTableInSight(
    world: World,
    player: PlayerEntity,
): boolean {
    const group = findPlayerGroup(world, readPlayerId(player));
    let isSeen = false;
    readEach(world, tables, ([piece], entity) => {
        if (piece.piece !== HomePiece.CraftingTable || piece.isStored) return;
        if (isGroupPiece(entity, group)) isSeen = true;
    });
    return isSeen;
}
