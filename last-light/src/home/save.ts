import { scaleStoredStacks } from "../gathering/unitScale";
import {
    defineSave,
    destroy,
    InteractTrait,
    readUnixSeconds,
    setCollider,
    setTrait,
    type EachRestoreContext,
    type EachSaveDeclaration,
} from "@spawnite/engine/core";
import { buildingSaves, PieceTrait } from "@spawnite/engine/building";
import { lanternPieceSave } from "../lantern/save";
import { retiredPieceNames } from "./pieces";
import { restoreTable } from "./tableWork";
import { ChestTrait, KilnRecordTrait, TableRecordTrait } from "./traits";
import { DoorTrait, doorPrompts } from "./doors";
import { setChestStacks } from "./chest";
import { restoreKiln } from "./kiln";
import { dropRetiredRounds } from "../weapons/arms";
import { dropRetiredItems } from "../gathering/kinds";

//  What the world keeps of each home beside the building kit's record of
//  every piece, `buildingSaves`: the piece's link to its lantern,
//  as the lantern's own save designed it, a door's or a gate's state, a
//  chest's stacks, a kiln's queue and stacks, and a crafting table's. One record a
//  piece, so a checkpoint reads again only the pieces that changed. The game lists `homeSaves`
//  on `defineGame`'s `worldSaves`, beside the lantern's saves.

const doorSave = defineSave({
    scopes: ["world"],
    each: DoorTrait,
    version: 1,
    //  An open leaf's collider is a trigger, and its prompt says Close.
    onEntityRestore: ({ entity, writer }) => {
        const door = entity.get(DoorTrait);
        const interact = entity.get(InteractTrait);
        if (!door?.isOpen || !interact) return;
        setTrait(writer, entity, InteractTrait, { prompt: doorPrompts.open });
        setCollider(writer, entity, { trigger: true }, { index: door.leaf });
    },
});

const chestSave = defineSave({
    scopes: ["world"],
    each: ChestTrait,
    version: 2,
    migrations: {
        //  Version 1 kept the stacks before each material took its unit.
        2: ({
            stacks,
            ...fields
        }: {
            stacks: ({ item: string; count: number } | null)[];
        }) => ({ ...fields, stacks: scaleStoredStacks(stacks) }),
    },
    //  The storage the window moves stacks in takes the kept stacks back,
    //  the retired rounds and items left out as nothing.
    onEntityRestore: ({ entity, writer }) =>
        setChestStacks(
            writer,
            entity,
            dropRetiredItems(
                dropRetiredRounds(entity.get(ChestTrait)?.stacks ?? []),
            ),
        ),
});

//  A kiln's stacks and its queue with its stamp in one record, so a room
//  that opens later lays all it burnt meanwhile.
//  ponytail: one save, not two, since a page's record caps its owners'
//  versions at 1,024 bytes. An engine save-size read would replace these figures.
const kilnSave = defineSave({
    scopes: ["world"],
    each: KilnRecordTrait,
    version: 3,
    migrations: {
        //  Version 2 adds the offsets of the inputs a large kiln burns
        //  beside its first; every version-1 kiln burnt one at a time.
        2: (record: Record<string, unknown>) => ({
            ...record,
            laneOffsetsSeconds: [],
        }),
        //  Version 2 kept the stacks before each material took its unit:
        //  its outputs count as they did, and raw inputs it gave back
        //  take their unit. The queue keeps inputs by kind, not count.
        3: ({
            stacks,
            ...fields
        }: {
            stacks: ({ item: string; count: number } | null)[];
        }) => ({ ...fields, stacks: scaleStoredStacks(stacks) }),
    },
    onEntityRestore: ({ entity, writer }) => restoreKiln(writer, entity),
});

//  A crafting table's READY stacks and its orders, each with what it took
//  and who placed it, so a room that opens later lays all it made
//  meanwhile. A table saved before this record keeps none and stands empty.
const tableSave = defineSave({
    scopes: ["world"],
    each: TableRecordTrait,
    version: 1,
    onEntityRestore: ({ entity, world, writer }) =>
        restoreTable(
            writer,
            entity,
            dropRetiredItems(
                dropRetiredRounds(entity.get(TableRecordTrait)?.stacks ?? []),
            ),
            readUnixSeconds(world),
        ),
});

/** The building kit's record of each piece, under its own key, with a
 *  piece the home no longer builds taken out as it restores, before the
 *  room reads its cell or measures the world. Such a record comes back
 *  bare, with no prefab to stand as.
 *  ponytail: the kit offers no hook for a retired piece at load, so the
 *  game wraps its save; a kit list of retired pieces would lift it. */
const pieceSave: EachSaveDeclaration<typeof PieceTrait> = Object.freeze({
    ...buildingSaves.pieces,
    onEntityRestore: (context: EachRestoreContext) => {
        const piece = context.entity.get(PieceTrait)?.piece;
        if (piece !== undefined && retiredPieceNames.includes(piece)) {
            destroy(context.writer, context.entity);
            return;
        }
        buildingSaves.pieces.onEntityRestore?.(context);
    },
});

/** The home's saves, which a world lists after the building kit's own,
 *  since it keeps the kit's `pieces` key, and beside the lantern's:
 *  `defineGame({ worldSaves: { ...buildingSaves, ...homeSaves,
 *  lanterns: lanternSave } })`. */
export const homeSaves = {
    pieces: pieceSave,
    lanternPieces: lanternPieceSave,
    homeDoors: doorSave,
    homeChests: chestSave,
    homeKilns: kilnSave,
    homeTables: tableSave,
};
