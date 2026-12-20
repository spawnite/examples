import { PieceTrait } from "@spawnite/engine/building";
import { StorageSessionTrait } from "@spawnite/engine/inventory";
import {
    createQuery,
    defineTargetRule,
    defineTrait,
    findCharacter,
    findCharacterPlayer,
    measureLength,
    onTraitAdd,
    onTraitChange,
    onTraitRemove,
    readEach,
    readPlayerId,
    setTrait,
    TransformTrait,
    type AuthoritativeStep,
    type Entity,
    type PlayerEntity,
    type SetupWriter,
    type World,
} from "@spawnite/engine/core";
import type { Vector3Like } from "three";
import { LanternPieceTrait } from "../lantern/save";
import {
    readEntryPlaced,
    readFootprint,
    readLevelMetres,
    readPieceCentre,
    readPlacedRecord,
    type PlacedPiece,
} from "./layout";
import { HomePiece } from "./pieces";
import { findHomeLantern, listHomePieces } from "./rules";
import { isHomeBenchClosedForNight } from "./swept";
import {
    coverPieces,
    readTableReadiness,
    readTableTier,
    tableReach,
    TableRefusal,
    type TableCover,
    type TableFacts,
    type TableTier,
} from "./table";
import {
    DormantHomeTrait,
    HomeGoneTrait,
    TableWorkTrait,
    type DormantPiece,
} from "./traits";

//  The crafting tables in a world: the facts the ready rule reads, read
//  from the pieces, and each table's shelter, the cover and the return
//  that the room keeps on it for every page, since a page never sees which
//  pieces a night holds. The room runs the cover test when an order is
//  asked and when a home's pieces change, never each tick.

/** What a table's cover and return answer while no night runs: covered,
 *  or why not. */
export type TableShelter = "" | TableRefusal.NoCover | TableRefusal.NotBack;

/** On a crafting table: its shelter, as the room last read it after a
 *  home's pieces changed. Every page holds it. */
export const TableShelterTrait = defineTrait(
    "homeTableShelter",
    (): { shelter: TableShelter } => ({ shelter: TableRefusal.NoCover }),
);

const tables = createQuery(PieceTrait, TableShelterTrait);

/** Who may press a crafting table: a character whose player's group may
 *  use it, as a chest's keepers open one. */
export const tableUser = defineTargetRule(
    "homeTableUser",
    (world, table, candidate) => {
        const placed = readPlaced(table);
        const player = findCharacterPlayer(world, candidate);
        return (
            placed !== null &&
            player !== null &&
            findHomeLantern(world, placed, readPlayerId(player)) !== null
        );
    },
);

/** The placed piece `entity`'s record names, or null for no home piece or
 *  a stored one. */
function readPlaced(entity: Entity): PlacedPiece | null {
    const record = entity.get(PieceTrait);
    if (!record || record.isStored) return null;
    return readPlacedRecord(record);
}

/** The lantern a piece belongs to: its link, else the lantern whose land
 *  holds it, else null. */
function readPieceHome(world: World, entity: Entity, placed: PlacedPiece) {
    return (
        entity.get(LanternPieceTrait)?.lantern ??
        findHomeLantern(world, placed)?.entity ??
        null
    );
}

/** The pieces round `placed` that may cover it, as the ready rule reads
 *  them. */
function listCovers(world: World, placed: PlacedPiece): TableCover[] {
    const [x, , z] = readPieceCentre(placed);
    const covers: TableCover[] = [];
    for (const { entity, placed: other } of listHomePieces(world, x, z)) {
        if (!coverPieces.has(other.piece)) continue;
        covers.push({
            piece: other.piece,
            cells: readFootprint(other).cells,
            baseMetres: readLevelMetres(other.cell[1]),
            home: readPieceHome(world, entity, other),
            isBack: !entity.has(HomeGoneTrait),
            isAsleep: false,
        });
    }
    return covers;
}

//  The covers each record version holds, read once and shared by every
//  table and order. A fold or a wake writes a new list of entries.
const sleepingCovers = new WeakMap<readonly DormantPiece[], TableCover[]>();

const records = createQuery(DormantHomeTrait);

/** For each world, whether one of the room's own reads already found a
 *  home's record of sleeping pieces whole. It reads nothing itself, so
 *  the shelter stays outside the room's read budgets. */
const readableOn = new WeakMap<World, (record: Entity) => boolean>();

/** The record of `home`'s sleeping pieces, or null. */
function findRecord(world: World, home: Entity): Entity | null {
    let found: Entity | null = null;
    readEach(world, records, ([record], entity) => {
        if (record.lantern === home) found = entity;
    });
    return found;
}

/** The covers asleep in `home`'s record, none until one of the room's
 *  own reads has found the record whole, which marks the shelters again. */
function listSleepingCovers(world: World, home: Entity | null): TableCover[] {
    const isReadable = readableOn.get(world);
    if (!home || !isReadable) return [];
    const record = findRecord(world, home);
    const entries = record?.get(DormantHomeTrait)?.pieces;
    if (!record || !Array.isArray(entries) || !isReadable(record)) return [];
    let covers = sleepingCovers.get(entries);
    if (covers) return covers;
    covers = [];
    for (const entry of entries as DormantPiece[]) {
        const placed = readEntryPlaced(entry);
        if (!placed || !coverPieces.has(placed.piece)) continue;
        covers.push({
            piece: placed.piece,
            cells: readFootprint(placed).cells,
            baseMetres: readLevelMetres(placed.cell[1]),
            home,
            isBack: false,
            isAsleep: true,
        });
    }
    sleepingCovers.set(entries, covers);
    return covers;
}

/** The point a read that ignores the reach stands at. */
const origin: Vector3Like = { x: 0, y: 0, z: 0 };

/** Metres from `at` to the middle of the table's top. */
function readReach(
    placed: PlacedPiece,
    at: { x: number; y: number; z: number },
) {
    const [x, y, z] = readPieceCentre(placed);
    return measureLength(at.x - x, at.y - y, at.z - z);
}

/** What the ready rule's facts for a table at a place read beside it. */
interface TablePlaceRead {
    /** The home it belongs to, its lantern, or null. */
    home: Entity | null;
    /** Whether it stands, having returned from its home's night. */
    isBack: boolean;
    /** Where the player's character stands. */
    at: Vector3Like;
}

/** The ready rule's facts for a table at `placed`, its cover read from
 *  the pieces round it and its home's record. */
function readPlacedTableFacts(
    world: World,
    placed: PlacedPiece,
    { home, isBack, at }: TablePlaceRead,
): TableFacts {
    const [cell] = readFootprint(placed).cells;
    return {
        table: {
            cell,
            baseMetres: readLevelMetres(placed.cell[1]),
            home,
            isBack,
        },
        reachMetres: readReach(placed, at),
        isNight: home !== null && isHomeBenchClosedForNight(world, home),
        covers: [
            ...listCovers(world, placed),
            ...listSleepingCovers(world, home),
        ],
    };
}

/** The ready rule's facts for `table` and a character standing at `at`,
 *  read on the room, where the night's held pieces are known. */
export function readTableFacts(
    world: World,
    table: Entity,
    at: { x: number; y: number; z: number },
): TableFacts | null {
    const placed = readPlaced(table);
    if (!placed || placed.piece !== HomePiece.CraftingTable) return null;
    return readPlacedTableFacts(world, placed, {
        home: readPieceHome(world, table, placed),
        isBack: !table.has(HomeGoneTrait),
        at,
    });
}

/** Whether a new crafting table that the player of id `playerId` asks to
 *  place at `placed` would stand uncovered: `NoCover` where no roof, gable
 *  roof or floor of the home it joins stands, sleeps or is on its way back
 *  over it, else null. It is the ready rule's own cover test, so the
 *  hammer never builds a table that can make nothing. A table already
 *  standing keeps its place, and the system's restore skips this. */
export function findUncoveredTable(
    world: World,
    placed: PlacedPiece,
    playerId: string,
): TableRefusal.NoCover | null {
    const home = findHomeLantern(world, placed, playerId)?.entity ?? null;
    const facts = readPlacedTableFacts(world, placed, {
        home,
        isBack: true,
        at: origin,
    });
    return readTableReadiness({ ...facts, reachMetres: 0, isNight: false }) ===
        TableRefusal.NoCover
        ? TableRefusal.NoCover
        : null;
}

/** The shelter of `table`: its cover and its return alone. */
export function readShelter(world: World, table: Entity): TableShelter {
    const facts = readTableFacts(world, table, origin);
    if (!facts) return TableRefusal.NoCover;
    const refusal = readTableReadiness({
        ...facts,
        reachMetres: 0,
        isNight: false,
    });
    return refusal === TableRefusal.NoCover || refusal === TableRefusal.NotBack
        ? refusal
        : "";
}

/** A table a player stands at, its tier, and why it takes no order, or
 *  null where it does. */
export interface TableAt {
    entity: Entity;
    tier: TableTier | null;
    refusal: TableRefusal | null;
}

/** How a table's readiness is read: fresh from the pieces, as the room
 *  reads it at each order, or from the shelter the room keeps on it, as a
 *  page reads it. */
export enum TableRead {
    Fresh = "fresh",
    Kept = "kept",
}

/** The table `player` crafts at: of the tables in reach that the player's
 *  group may use, as a chest's keepers open it, the first that takes an
 *  order, else the nearest. Null where none stands in reach. */
export function findTableAt(
    world: World,
    player: PlayerEntity,
    read: TableRead,
): TableAt | null {
    const at = findCharacter(world, player)?.get(TransformTrait)?.position;
    if (!at) return null;
    const playerId = readPlayerId(player);
    let best: TableAt | null = null;
    let bestReach = Infinity;
    readEach(world, tables, ([, kept], entity) => {
        const placed = readPlaced(entity);
        if (!placed) return;
        const reach = readReach(placed, at);
        if (reach > tableReach) return;
        const land = findHomeLantern(world, placed, playerId);
        if (!land) return;
        const refusal =
            read === TableRead.Fresh
                ? readFreshRefusal(world, entity, at)
                : readKeptRefusal(world, entity, kept.shelter);
        const isBetter =
            !best ||
            (refusal === null && best.refusal !== null) ||
            ((refusal === null) === (best.refusal === null) &&
                reach < bestReach);
        if (!isBetter) return;
        best = { entity, tier: readTableTier(land.level), refusal };
        bestReach = reach;
    });
    return best;
}

/** The table `player` orders at: the one they have open, as the room or a
 *  page reads it, else the one `findTableAt` picks. */
export function findOrderTable(
    world: World,
    player: PlayerEntity,
    read: TableRead,
): TableAt | null {
    const character = findCharacter(world, player);
    const table = findOpenTable(character);
    const placed = table && readPlaced(table);
    const at = character?.get(TransformTrait)?.position;
    const land = placed && findHomeLantern(world, placed, readPlayerId(player));
    if (!table || !at || !land) return findTableAt(world, player, read);
    return {
        entity: table,
        tier: readTableTier(land.level),
        refusal:
            read === TableRead.Fresh
                ? readFreshRefusal(world, table, at)
                : readKeptRefusal(
                      world,
                      table,
                      table.get(TableShelterTrait)?.shelter ?? "",
                  ),
    };
}

/** The table a character has open, or null. */
export function findOpenTable(character: Entity | null): Entity | null {
    const storage = character?.get(StorageSessionTrait)?.storage;
    return storage?.isAlive() && storage.has(TableWorkTrait) ? storage : null;
}

/** What a page reads on `table` for `player`: its tier and why it takes
 *  no order, as `findTableAt` reads a kept one, or null where the player's
 *  group may not use it. */
export function readTableFor(
    world: World,
    table: Entity,
    player: PlayerEntity,
): Omit<TableAt, "entity"> | null {
    const placed = readPlaced(table);
    const kept = table.get(TableShelterTrait);
    if (!placed || !kept) return null;
    const land = findHomeLantern(world, placed, readPlayerId(player));
    if (!land) return null;
    return {
        tier: readTableTier(land.level),
        refusal: readKeptRefusal(world, table, kept.shelter),
    };
}

function readFreshRefusal(
    world: World,
    table: Entity,
    at: { x: number; y: number; z: number },
) {
    const facts = readTableFacts(world, table, at);
    return facts ? readTableReadiness(facts) : TableRefusal.NoCover;
}

/** A page's read: the night as the page reads it, then the kept shelter. */
function readKeptRefusal(world: World, table: Entity, shelter: TableShelter) {
    const lantern = table.get(LanternPieceTrait)?.lantern ?? null;
    if (lantern && isHomeBenchClosedForNight(world, lantern))
        return TableRefusal.Night;
    return shelter === "" ? null : shelter;
}

/** The worlds whose tables' shelters wait to be read again. */
const changed = new WeakSet<World>();

/** Marks `world`'s shelters to be read again whenever a piece arrives,
 *  moves, links to its lantern, leaves, or is taken or returned by a
 *  night, or a home's record of sleeping pieces changes, until the return
 *  is called. `isRecordKnownReadable` says whether a read already found a
 *  record whole, and `markTableShelters` follows each new such read. */
export function watchTableShelters(
    world: World,
    writer: SetupWriter,
    isRecordKnownReadable: (record: Entity) => boolean,
) {
    readableOn.set(world, isRecordKnownReadable);
    const mark = () => {
        changed.add(world);
    };
    mark();
    const stops = [
        onTraitAdd(writer, PieceTrait, mark),
        onTraitChange(world, PieceTrait, mark),
        onTraitRemove(world, PieceTrait, mark),
        onTraitAdd(writer, LanternPieceTrait, mark),
        onTraitAdd(writer, HomeGoneTrait, mark),
        onTraitRemove(world, HomeGoneTrait, mark),
        onTraitAdd(writer, DormantHomeTrait, mark),
        onTraitChange(world, DormantHomeTrait, mark),
        onTraitRemove(world, DormantHomeTrait, mark),
    ];
    return () => {
        for (const stop of stops) stop();
        changed.delete(world);
        readableOn.delete(world);
    };
}

/** Marks `world`'s shelters to be read again, as when a read finds a
 *  home's record of sleeping pieces whole. */
export function markTableShelters(world: World) {
    changed.add(world);
}

//  Scratch, filled when the shelters are read.
const reading: Entity[] = [];

/** Reads every table's shelter again where a home's pieces changed since
 *  the last read, and writes each that moved. */
export function settleTableShelters(step: AuthoritativeStep) {
    if (!changed.has(step.world)) return;
    changed.delete(step.world);
    reading.length = 0;
    readEach(step.world, tables, (_traits, entity) => {
        reading.push(entity);
    });
    for (const table of reading) {
        const shelter = readShelter(step.world, table);
        if (table.get(TableShelterTrait)?.shelter !== shelter)
            setTrait(step, table, TableShelterTrait, { shelter });
    }
}
