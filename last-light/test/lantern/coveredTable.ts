import {
    createQuery,
    findCharacter,
    readEach,
    readLocalPlayer,
    requireAuthority,
    spawn,
    writeCommand,
    type Entity,
} from "@spawnite/engine/core";
import {
    closeStorage,
    inventory,
    openStorage,
    StorageTrait,
} from "@spawnite/engine/inventory";
import type { WritableWorld } from "@spawnite/engine/testing";
import { PieceTrait } from "@spawnite/engine/building";
import { homePieces } from "../../src/home/kit";
import { readPieceCentre, type PlacedPiece } from "../../src/home/layout";
import { Facing, HomePiece } from "../../src/home/pieces";
import { TableShelterTrait } from "../../src/home/tables";
import { TableRecordTrait } from "../../src/home/traits";
import { LanternPieceTrait } from "../../src/lantern/save";

//  A crafting table under a floor of its home, for a test that crafts:
//  every recipe but a bandage and the pick is made at a covered table of
//  the group, so a player stands at one as a player builds one. The pieces
//  are spawned as the building kit places them, linked to `lantern`, with
//  no walls to hold the floor: the table's rule reads the cover alone.

/** Spawns `piece` at `cell`, linked to `lantern`, as the kit places it. */
function spawnPiece(
    world: WritableWorld,
    lantern: Entity,
    piece: HomePiece,
    cell: PlacedPiece["cell"],
    placedBy: string,
    traits: readonly ReturnType<typeof TableShelterTrait>[] = [],
) {
    const placed: PlacedPiece = { piece, cell, quarterTurns: 0 };
    return spawn(requireAuthority(world), homePieces[piece], {
        position: readPieceCentre(placed),
        traits: [
            PieceTrait({
                piece,
                x: cell[0],
                y: cell[1],
                z: cell[2],
                quarterTurns: 0,
                variant: Facing.Wood,
                placedBy,
                isStored: false,
                storedBy: "",
            }),
            LanternPieceTrait({ lantern }),
            ...traits,
        ],
    });
}

/** A table on the cell `x`, `z` at level 0 under a floor 3 m up, both of
 *  `lantern`'s home and placed by `placedBy`, the table's shelter kept as
 *  covered for a page. The default cell's middle stands 3 m east and 1 m
 *  south of the post, within the table's reach of a player 2 m east of the
 *  post. */
export function spawnCoveredTable(
    world: WritableWorld,
    lantern: Entity,
    {
        x = 1,
        z = 0,
        placedBy = "",
    }: { x?: number; z?: number; placedBy?: string } = {},
) {
    const floor = spawnPiece(
        world,
        lantern,
        HomePiece.Floor,
        [x - 1, 6, z],
        placedBy,
    );
    const table = spawnPiece(
        world,
        lantern,
        HomePiece.CraftingTable,
        [x, 0, z],
        placedBy,
        [TableShelterTrait({ shelter: "" })],
    );
    return { table, floor };
}

/** Takes everything that stands ready on each crafting table into the
 *  local player's bag, as a member opens the table and Shift-clicks each
 *  stack: what a table makes waits there until taken. */
export function takeTableReady(world: WritableWorld, step: () => void) {
    const player = readLocalPlayer(world);
    const character = player && findCharacter(world, player);
    if (!player || !character) return;
    const writer = requireAuthority(world);
    const tables: Entity[] = [];
    readEach(world, readyTables, (_traits, table) => {
        tables.push(table);
    });
    for (const table of tables) {
        const stacks = table.get(StorageTrait)?.stacks ?? [];
        if (!stacks.some((stack) => stack !== null)) continue;
        if (!openStorage(writer, character, table)) continue;
        stacks.forEach((stack, slot) => {
            if (!stack) return;
            writeCommand(writer, player, {
                command: inventory.commands.transfer,
                payload: {
                    holder: table,
                    slot,
                    target: character,
                    count: 0,
                    targetSlot: -1,
                },
                entity: character,
            });
            step();
        });
        closeStorage(writer, character);
        step();
    }
}

const readyTables = createQuery(TableRecordTrait, StorageTrait);
