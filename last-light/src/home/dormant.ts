import { Quaternion } from "three";
import { z } from "@spawnite/schema";
import {
    createQuery,
    defineSave,
    destroy,
    onTraitChange,
    onTraitRemove,
    readEach,
    setTrait,
    spawn,
    TransformTrait,
    transact,
    type Authority,
    type EachSaveDeclaration,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import { PieceTrait, rescopePieces } from "@spawnite/engine/building";
import { LanternPieceTrait } from "../lantern/save";
import {
    ChestTrait,
    DormantHomeTrait,
    emptyWaitCounts,
    KilnTrait,
    TableRecordTrait,
    ReturnWait,
    type DormantPart,
    type DormantPiece,
} from "./traits";
import { emptyChest, readChestStacks } from "./chest";
import { doorLeafCollider, gateLeafCollider } from "./doors";
import { emptyKilnStorage, readKilnStacks, takeKilnMoves } from "./kiln";
import { clearTable, isTableLoaded, readTableRecord } from "./tableWork";
import { homePieces } from "./kit";
import { readPieceCentre, type PlacedPiece } from "./layout";
import {
    findFacingRow,
    HomePiece,
    isHomePiece,
    readSavedFacing,
    retiredPieceNames,
} from "./pieces";
import { homeSaves } from "./save";

//  A sleeping home's pieces, folded into one record kept on the room alone
//  with no prefab, so nothing of them is left to collide, draw, stream or
//  count. Each entry holds what a restart restores of its piece: the
//  prefab, the pose and each saved part under its own save key and
//  version. A piece is exactly one of a standing entity or an entry at
//  every tick. A fold is one transaction. A wake consumes its entries
//  only after materializing them and running their restore hooks, in
//  the same synchronous step.

export { DormantHomeTrait, type DormantPart, type DormantPiece };

/** Each sleeping home in the world's record, one record a home. A game
 *  lists it on `defineGame`'s `worldSaves`, under `dormantHomes`. */
/** The most entries a sleeping record holds, a home's most pieces today.
 *  A record longer than this reads as unreadable, so lowering it strands
 *  every longer sleeping home: raise it, or migrate the records first. */
export const dormantPieceMost = 150;

export const dormantHomeSave = defineSave({
    scopes: ["world"],
    each: DormantHomeTrait,
    version: 1,
});

//  The parts a piece sleeps with. Its link to its lantern is the record's
//  own, so it is laid again from there.
type PartKey = Exclude<keyof typeof homeSaves, "lanternPieces">;
const partSaves: readonly [PartKey, EachSaveDeclaration][] = Object.entries(
    homeSaves,
).filter(([key]) => key !== "lanternPieces") as [
    PartKey,
    EachSaveDeclaration,
][];

function isPartKey(key: string): key is PartKey {
    return key !== "lanternPieces" && Object.hasOwn(homeSaves, key);
}

const dormantHomes = createQuery(DormantHomeTrait);

/** The record of `lantern`'s sleeping home on `world`, or null. */
export function findDormantHome(world: World, lantern: Entity): Entity | null {
    let found: Entity | null = null;
    readEach(world, dormantHomes, ([record], entity) => {
        if (record.lantern === lantern) found = entity;
    });
    return found;
}

/** How many homes sleep on `world`. */
export function countSleepingHomes(world: World): number {
    let count = 0;
    readEach(world, dormantHomes, () => {
        count++;
    });
    return count;
}

/** How many pieces sleep on `world`, in every home. */
export function countSleepingPieces(world: World): number {
    let count = 0;
    readEach(world, dormantHomes, ([record], entity) => {
        if (!Array.isArray(record.pieces)) {
            markUnreadable(world, entity);
            reportUnreadableHome(
                world,
                entity,
                `malformed pieces container at dormantHomes version ${dormantHomeSave.version}`,
            );
            return;
        }
        count += record.pieces.length;
    });
    return count;
}

/** A deep copy of `value`, a saved record of plain data. It reads through
 *  a development world's guarded trait reads, which `structuredClone`
 *  refuses. */
function copyRecord<Value>(value: Value): Value {
    if (Array.isArray(value)) return value.map(copyRecord) as Value;
    if (value === null || typeof value !== "object") return value;
    const copy: Record<string, unknown> = {};
    for (const [key, each] of Object.entries(value))
        copy[key] = copyRecord(each);
    return copy as Value;
}

/** The entry `entity`, a standing home piece, sleeps as. */
function foldEntry(entity: Entity, id: number): DormantPiece {
    const transform = entity.get(TransformTrait)!;
    const { position, rotation, scale } = transform;
    const parts: Record<string, DormantPart> = {};
    for (const [key, save] of partSaves) {
        const record = entity.get(save.each) as Record<string, unknown>;
        if (record === undefined) continue;
        const copy = copyRecord(record);
        //  A keeper can change storage between its last saved copy and
        //  this fold. Transfer the stock as it stands now.
        const stacks =
            key === "homeChests"
                ? readChestStacks(entity)
                : key === "homeKilns"
                  ? readKilnStacks(entity)
                  : key === "homeTables"
                    ? readTableRecord(entity).stacks
                    : null;
        if (stacks) copy.stacks = copyRecord(stacks);
        //  A table with nothing on it folds with no part, so its entry
        //  reads the same in a build that knows no such part.
        if (key === "homeTables" && !isTableLoaded(copy)) continue;
        parts[key] = { version: save.version, record: copy };
    }
    return {
        id,
        piece: entity.get(PieceTrait)!.piece,
        pose: [
            position.x,
            position.y,
            position.z,
            rotation.x,
            rotation.y,
            rotation.z,
            rotation.w,
            scale.x,
            scale.y,
            scale.z,
        ],
        parts,
    };
}

/** Folds standing `pieces` into `lantern`'s record up to the home cap.
 *  Each folded entity goes in the same transaction that saves its entry.
 *  Any pieces beyond the record's remaining room stay standing. */
export function foldPieces(
    writer: Authority,
    world: World,
    lantern: Entity,
    pieces: readonly Entity[],
    nowSeconds: number,
): Entity {
    const done = transact(writer, () => {
        const record =
            findDormantHome(world, lantern) ??
            spawn(writer, {
                traits: [
                    DormantHomeTrait({
                        lantern,
                        sleptAtSeconds: nowSeconds,
                        pieces: [],
                        nextPieceId: 0,
                        waits: [],
                        finishedWaits: emptyWaitCounts(),
                    }),
                ],
            });
        const kept = record.get(DormantHomeTrait)!;
        const entries = [...kept.pieces];
        let nextPieceId = kept.nextPieceId;
        for (const piece of pieces) {
            if (entries.length >= dormantPieceMost) break;
            //  What a member moved this step is the queue's before the entry
            //  copies it.
            if (piece.has(KilnTrait)) takeKilnMoves(writer, piece, nowSeconds);
            entries.push(foldEntry(piece, nextPieceId++));
            //  The entry now owns the stock. Clear its source before the
            //  inventory destroy hook can drop the same stacks as loot.
            if (piece.has(ChestTrait)) emptyChest(writer, piece);
            else if (piece.has(KilnTrait)) emptyKilnStorage(writer, piece);
            else if (piece.has(TableRecordTrait)) clearTable(writer, piece);
            destroy(writer, piece);
        }
        setTrait(writer, record, DormantHomeTrait, {
            ...kept,
            pieces: entries,
            nextPieceId,
            waits: [...kept.waits],
            finishedWaits: { ...kept.finishedWaits },
        });
        return record;
    });
    if (!done.isApplied) throw done.error;
    return done.value;
}

/** `part`'s record brought to `save`'s version by its own steps, as a
 *  restart's load brings a standing piece's.
 *  ponytail: the engine runs a save's migrations only inside its load, so
 *  the home runs them here; an engine call that migrates one kept record
 *  would replace it. */
export function migratePart(
    save: EachSaveDeclaration,
    part: DormantPart,
): Record<string, unknown> {
    if (
        !Number.isInteger(part.version) ||
        part.version < 1 ||
        part.version > save.version
    )
        throw new Error("Unsupported saved part version");
    let record: unknown = copyRecord(part.record);
    for (let version = part.version + 1; version <= save.version; version++) {
        const step = save.migrations?.[version];
        if (step) record = step(record);
    }
    return record as Record<string, unknown>;
}

const stackSchema = z.object({
    item: z.string(),
    count: z.int().check(z.positive()),
    data: z.optional(z.record(z.string(), z.unknown())),
});
const stacksSchema = z.array(z.nullable(stackSchema));
const partSchema = z.object({
    version: z.int().check(z.positive()),
    record: z.record(z.string(), z.unknown()),
});
const entrySchema = z.object({
    id: z.int().check(z.nonnegative()),
    piece: z.string(),
    pose: z.array(z.number()).check(z.length(10)),
    parts: z.record(z.string(), z.unknown()),
});

//  Allow rounding when a pose has made a trip through the room's floats.
const poseTolerance = 0.0001;
//  Y and W of the building kit's four yaw rotations.
const savedTurns = [
    [0, 1],
    [Math.SQRT1_2, Math.SQRT1_2],
    [1, 0],
    [Math.SQRT1_2, -Math.SQRT1_2],
] as const;

/** Whether a pose describes the same unscaled kit piece as its slot.
 *  A stored piece has no slot, but still needs a usable transform. */
function isSavedPoseUsable(
    pose: readonly number[],
    placed: PlacedPiece | null,
) {
    if (!pose.every(Number.isFinite)) return false;
    const [x, y, z, qx, qy, qz, qw, sx, sy, sz] = pose;
    const isNear = (left: number, right: number) =>
        Math.abs(left - right) <= poseTolerance;
    if (
        !isNear(sx, 1) ||
        !isNear(sy, 1) ||
        !isNear(sz, 1) ||
        !isNear(Math.sqrt(qx * qx + qy * qy + qz * qz + qw * qw), 1)
    )
        return false;
    if (!placed) return true;
    const [px, py, pz] = readPieceCentre(placed);
    const [turnY, turnW] = savedTurns[placed.quarterTurns & 3];
    const sign = qy * turnY + qw * turnW < 0 ? -1 : 1;
    return (
        isNear(x, px) &&
        isNear(y, py) &&
        isNear(z, pz) &&
        isNear(qx, 0) &&
        isNear(qy * sign, turnY) &&
        isNear(qz, 0) &&
        isNear(qw * sign, turnW)
    );
}

export const dormantPieceRecordSchema = z.object({
    piece: z.string(),
    x: z.int(),
    y: z.int(),
    z: z.int(),
    quarterTurns: z.int().check(z.gte(0), z.lte(3)),
    variant: z.string(),
    placedBy: z.string(),
    isStored: z.boolean(),
    storedBy: z.string(),
});
export const dormantChestSchema = z.object({ stacks: stacksSchema });
//  As a restart's restore takes a kiln: an input no recipe names and one
//  past the queue's length read here, and the kiln's restore and the pack
//  treat them as they treat a standing kiln's.
export const dormantKilnSchema = z.object({
    stacks: stacksSchema,
    queue: z.array(z.string()),
    startedAtSeconds: z.number(),
    laneOffsetsSeconds: z.array(z.number()),
    heldAtSeconds: z.number(),
});
//  An order of an item the bench no longer makes reads here too: the
//  table gives it back, as it does on a standing one.
export const dormantTableSchema = z.object({
    stacks: stacksSchema,
    orders: z.array(
        z.object({
            id: z.int().check(z.positive()),
            item: z.string(),
            count: z.int().check(z.positive()),
            made: z.int().check(z.positive()),
            placedBy: z.string(),
            startedAtSeconds: z.number(),
            cost: z.record(z.string(), z.int().check(z.nonnegative())),
            carried: z.int().check(z.nonnegative()),
            traded: z.nullable(z.string()),
        }),
    ),
    nextId: z.int().check(z.positive()),
    heldAtSeconds: z.number(),
});
//  Each saved part's check, and the pieces that keep it beside `pieces`.
//  Typed by the home's saves, so a new saved part needs both to compile.
const partSchemas: Readonly<
    Record<PartKey, z.ZodMiniType<Record<string, unknown>>>
> = {
    pieces: dormantPieceRecordSchema,
    homeDoors: z.object({
        isOpen: z.boolean(),
        leaf: z.int().check(z.nonnegative()),
    }),
    homeChests: dormantChestSchema,
    homeKilns: dormantKilnSchema,
    homeTables: dormantTableSchema,
};
const partPieces: Readonly<
    Record<Exclude<PartKey, "pieces">, readonly HomePiece[]>
> = {
    homeDoors: [HomePiece.Door, HomePiece.Gate],
    homeChests: [HomePiece.Chest],
    homeKilns: [HomePiece.Kiln, HomePiece.LargeKiln],
    homeTables: [HomePiece.CraftingTable],
};
//  The parts a piece may sleep without: an empty table keeps none, and
//  one folded before tables kept anything has none.
const optionalParts: ReadonlySet<string> = new Set<PartKey>(["homeTables"]);
const waitsSchema = z.array(
    z.object({
        pieceId: z.int().check(z.nonnegative()),
        reason: z.enum([
            ReturnWait.Room,
            ReturnWait.HomeFull,
            ReturnWait.InTheWay,
            ReturnWait.Unheld,
        ]),
    }),
);

const unreadableOn = new WeakMap<World, Set<Entity>>();
const countSchema = z.int().check(z.nonnegative());
const finishedWaitsSchema = z.object({
    room: countSchema,
    "home-full": countSchema,
    "in-the-way": countSchema,
    unheld: countSchema,
});

/** Reports a sleeping record once in the room's life, without touching
 *  it. Only a failed read of the record itself is kept as a verdict, by
 *  `markUnreadable`: a failed placement, spawn or restore tries again. */
export function reportUnreadableHome(
    world: World,
    record: Entity,
    kind: string,
) {
    let seen = unreadableOn.get(world);
    if (!seen) unreadableOn.set(world, (seen = new Set()));
    if (seen.has(record)) return;
    seen.add(record);
    const held = record.get(DormantHomeTrait);
    console.error(
        `Sleeping home ${held?.lantern?.id()} record ${record.id()} unreadable: ${kind}.`,
    );
}

interface EntryCheck {
    entries: DormantPiece[];
    ids: Set<number>;
}

interface SavedFailure {
    kind: string;
}

function checkRecord(kept: ReturnType<typeof readDormantRecord>) {
    if (
        !kept?.lantern?.isAlive() ||
        !Array.isArray(kept.pieces) ||
        kept.pieces.length > dormantPieceMost ||
        !Number.isInteger(kept.nextPieceId) ||
        kept.nextPieceId < 0
    )
        throw new Error("Missing home or entries");
    const waits = waitsSchema.parse(copyRecord(kept.waits));
    finishedWaitsSchema.parse(copyRecord(kept.finishedWaits));
    const waitIds = new Set(waits.map((wait) => wait.pieceId));
    if (
        waitIds.size !== waits.length ||
        waits.some((wait) => wait.pieceId >= kept.nextPieceId)
    )
        throw new Error("Invalid wait identity");

    return kept;
}

function readDormantRecord(record: Entity) {
    return record.get(DormantHomeTrait);
}

function readDormantEntry(
    kept: NonNullable<ReturnType<typeof readDormantRecord>>,
    check: EntryCheck,
    index: number,
    failure: SavedFailure,
): DormantPiece {
    failure.kind = "malformed entry (version unknown)";
    const entry = entrySchema.parse(kept.pieces[index]);
    if (check.ids.has(entry.id) || entry.id >= kept.nextPieceId)
        throw new Error("Invalid piece identity");
    check.ids.add(entry.id);
    const isRetired = retiredPieceNames.includes(entry.piece);
    const homePiece = isHomePiece(entry.piece) ? entry.piece : null;
    if (!isRetired && (!homePiece || !Object.hasOwn(homePieces, homePiece)))
        throw new Error("Unknown piece");
    const parts: Record<string, DormantPart> = {};
    for (const [key, raw] of Object.entries(entry.parts)) {
        const version =
            raw &&
            typeof raw === "object" &&
            "version" in raw &&
            typeof raw.version === "number"
                ? raw.version
                : "unknown";
        const partName = isPartKey(key) ? key : "unknown";
        failure.kind = `saved part validation failed for ${partName} at version ${version}`;
        const part = partSchema.parse(raw);
        if (isRetired) {
            parts[key] = part;
            continue;
        }
        if (!isPartKey(key)) throw new Error("Unknown part");
        const save = homeSaves[key];
        const schema = partSchemas[key];
        failure.kind = `migration failed for ${key} at version ${part.version}`;
        const upgraded = migratePart(save, part);
        failure.kind = `migrated part validation failed for ${key} at version ${save.version}`;
        parts[key] = {
            version: save.version,
            record: schema.parse(upgraded),
        };
    }
    if (isRetired || !homePiece) return { ...entry, parts };
    //  The parts the piece keeps: its placement, and each part whose map
    //  names the piece. Every saved key is a known part, so with none
    //  missing, an equal count means the same set.
    const ownParts = (
        Object.keys(partPieces) as (keyof typeof partPieces)[]
    ).filter(
        (key) =>
            partPieces[key].includes(homePiece) &&
            (!optionalParts.has(key) || parts[key] !== undefined),
    );
    const missing = !parts.pieces
        ? "pieces"
        : (ownParts.find((key) => !parts[key]) ?? null);
    if (missing) {
        failure.kind = `missing required part ${missing} (version unavailable)`;
        throw new Error("Missing saved part");
    }
    failure.kind = `saved placement validation failed for pieces at version ${parts.pieces?.version ?? "unknown"}`;
    const piece = dormantPieceRecordSchema.parse(parts.pieces?.record);
    const facing = readSavedFacing(piece.variant);
    if (
        piece.piece !== entry.piece ||
        facing === null ||
        !findFacingRow(homePiece, facing) ||
        Object.keys(parts).length !== 1 + ownParts.length
    )
        throw new Error("Missing saved part");
    if (
        !isSavedPoseUsable(
            entry.pose,
            piece.isStored
                ? null
                : {
                      piece: homePiece,
                      cell: [piece.x, piece.y, piece.z],
                      quarterTurns: piece.quarterTurns,
                  },
        )
    )
        throw new Error("Saved pose does not match the piece's placement");
    if (facing !== piece.variant)
        parts.pieces = {
            ...parts.pieces,
            record: { ...piece, variant: facing },
        };
    //  A restart restores any leaf index a door saved. A sleeping one wakes
    //  with its prefab's leaf, so a prefab whose colliders moved still
    //  opens the right one.
    const leaf =
        entry.piece === HomePiece.Door ? doorLeafCollider : gateLeafCollider;
    if (ownParts.includes("homeDoors") && parts.homeDoors.record.leaf !== leaf)
        parts.homeDoors = {
            ...parts.homeDoors,
            record: { ...parts.homeDoors.record, leaf },
        };
    return { ...entry, parts };
}

function makeEntryCheck(): EntryCheck {
    return { entries: [], ids: new Set() };
}

/** Validates the whole record for a synchronous pack or fold. */
export function readDormantEntries(
    world: World,
    record: Entity,
): DormantPiece[] | null {
    const failure = { kind: "malformed record (version unknown)" };
    try {
        const kept = checkRecord(readDormantRecord(record));
        const check = makeEntryCheck();
        return kept.pieces.map((_, index) =>
            readDormantEntry(kept, check, index, failure),
        );
    } catch {
        markUnreadable(world, record);
        reportUnreadableHome(world, record, failure.kind);
        return null;
    }
}

const wakeChecksOn = new WeakMap<World, Map<Entity, EntryCheck>>();
//  The records the last read found unreadable, and the entries each record
//  last read whole, both kept while the record is unchanged. A restart
//  starts both empty.
const failedOn = new WeakMap<World, Set<Entity>>();
const readableOn = new WeakMap<World, Map<Entity, readonly unknown[]>>();

/** Keeps a validated prefix for unchanged records. A fold, consumption,
 *  diagnostic write or load invalidates the prepared reads. */
export function watchDormantEntries(world: World) {
    const checks = new Map<Entity, EntryCheck>();
    const failed = new Set<Entity>();
    const readable = new Map<Entity, readonly unknown[]>();
    wakeChecksOn.set(world, checks);
    failedOn.set(world, failed);
    readableOn.set(world, readable);
    const forget = (record: Entity) => {
        checks.delete(record);
        failed.delete(record);
    };
    const stopChange = onTraitChange(world, DormantHomeTrait, forget);
    const stopRemove = onTraitRemove(world, DormantHomeTrait, (record) => {
        forget(record);
        readable.delete(record);
    });
    return () => {
        stopChange();
        stopRemove();
        wakeChecksOn.delete(world);
        failedOn.delete(world);
        readableOn.delete(world);
    };
}

/** Whether the last read of `record`, unchanged since, found it
 *  unreadable: the wake and the sleep pass read it again only once it
 *  changes or the room restarts. A pack reads it every time. */
export function isKnownUnreadable(world: World, record: Entity): boolean {
    return failedOn.get(world)?.has(record) ?? false;
}

function markUnreadable(world: World, record: Entity) {
    failedOn.get(world)?.add(record);
}

/** Whether `record` reads whole, read once for each set of entries it
 *  holds. A fold marks the entries it writes, which it took from pieces
 *  that stood, so the next step of the same fold reads nothing. */
export function isRecordReadable(world: World, record: Entity): boolean {
    if (isRecordKnownReadable(world, record)) return true;
    if (isKnownUnreadable(world, record)) return false;
    if (!readDormantEntries(world, record)) return false;
    markRecordReadable(world, record);
    return true;
}

/** Whether a read already found `record`'s current entries whole. Reads
 *  nothing, so a caller outside the room's read budgets may ask it. */
export function isRecordKnownReadable(world: World, record: Entity): boolean {
    const pieces = readDormantRecord(record)?.pieces;
    return (
        pieces !== undefined && readableOn.get(world)?.get(record) === pieces
    );
}

const readableListeners = new WeakMap<World, () => void>();

/** Calls `listener` each time a read finds a record of `world` whole,
 *  until the return is called. */
export function watchRecordsReadable(world: World, listener: () => void) {
    readableListeners.set(world, listener);
    return () => {
        readableListeners.delete(world);
    };
}

/** Marks `record`'s entries as read whole, after a read or a write that
 *  took them from entries read whole. */
export function markRecordReadable(world: World, record: Entity) {
    const pieces = readDormantRecord(record)?.pieces;
    const readable = readableOn.get(world);
    if (pieces === undefined || !readable || readable.get(record) === pieces)
        return;
    readable.set(record, pieces);
    readableListeners.get(world)?.();
}

export function dropWakeEntries(world: World, record: Entity) {
    wakeChecksOn.get(world)?.delete(record);
}

export interface WakeReadBudget {
    entries: number;
}

/** Preflights each waking record across as many turns as it needs. A
 *  validation failure drops the prefix so subsequent attempts reread it.
 *  Neither an incomplete read nor a refusal writes to the stored home. */
export function readWakeEntries(
    world: World,
    record: Entity,
    budget: WakeReadBudget,
    most: number,
): readonly DormantPiece[] | null | undefined {
    if (isKnownUnreadable(world, record)) return null;
    const checks = wakeChecksOn.get(world);
    let check = checks?.get(record);
    const failure = { kind: "malformed record (version unknown)" };
    try {
        const kept = readDormantRecord(record);
        if (!check) {
            if (budget.entries === 0) return undefined;
            checkRecord(kept);
            check = makeEntryCheck();
            checks?.set(record, check);
        }
        const size = kept!.pieces.length;
        const stop = Math.min(
            size,
            check.entries.length + Math.min(budget.entries, most),
        );
        while (check.entries.length < stop) {
            budget.entries--;
            check.entries.push(
                readDormantEntry(kept!, check, check.entries.length, failure),
            );
        }
        if (check.entries.length < size) return undefined;
        markRecordReadable(world, record);
        return check.entries;
    } catch {
        checks?.delete(record);
        markUnreadable(world, record);
        reportUnreadableHome(world, record, failure.kind);
        return null;
    }
}

/** The prefab `entry` stands as, or null for a piece the home no longer
 *  builds, which leaves its record and stands nowhere. */
function readEntryPrefab(entry: DormantPiece) {
    if (retiredPieceNames.includes(entry.piece)) return null;
    return homePieces[entry.piece as HomePiece] ?? null;
}

/** Stands `entry` again as a piece of `lantern`'s home, as a restart
 *  restores it. Answers the piece and its saves, whose restore hooks run
 *  once the batch's transaction applied, since a hook may set state a
 *  transaction cannot put back, such as a collider. */
function standEntry(
    writer: Authority,
    lantern: Entity,
    entry: DormantPiece,
    handle: NonNullable<ReturnType<typeof readEntryPrefab>>,
): Standing {
    const [px, py, pz, qx, qy, qz, qw, sx, sy, sz] = entry.pose;
    const restored: {
        key: string;
        save: EachSaveDeclaration;
        record: Record<string, unknown>;
    }[] = [];
    for (const [key, save] of partSaves) {
        const part = entry.parts[key];
        if (part) restored.push({ key, save, record: copyRecord(part.record) });
    }
    const entity = spawn(writer, handle, {
        position: [px, py, pz],
        rotation: new Quaternion(qx, qy, qz, qw),
        scale: [sx, sy, sz],
        traits: [
            LanternPieceTrait({ lantern }),
            ...restored.map(({ save, record }) => save.each(record)),
        ],
    });
    return { entity, saves: restored };
}

/** A piece a batch stood, and the saves it was restored with. */
interface Standing {
    entity: Entity;
    saves: readonly { key: string; save: EachSaveDeclaration }[];
}

/** How a batch of a sleeping home stands. */
export interface StandOptions {
    /** Whether the entry at `index` may stand now, asked just before it
     *  stands, so it meets the pieces the batch stood before it. A refused
     *  entry stays asleep. */
    canStand?: (entry: DormantPiece, index: number) => boolean;
    /** The most pieces the batch stands. */
    most?: number;
    /** The whole record already validated by the wake's placement pass. */
    prepared?: readonly DormantPiece[];
}

interface StandResult {
    stood: Entity[];
    isStopped: boolean;
    /** Attempts consume the step's budget even if their batch is put back. */
    spent: number;
    isUnreadable?: boolean;
}
/** Stands entries in order, up to `most`, and consumes them in this step
 *  only after their restore hooks succeed. A hook runs outside the spawn
 *  transaction and a failure destroys every new piece without changing
 *  the saved record. No checkpoint runs inside this synchronous call. */
export function standPieces(
    writer: Authority,
    world: World,
    record: Entity,
    order: Iterable<number>,
    { canStand, most = Infinity, prepared }: StandOptions = {},
): StandResult {
    const entries = prepared ?? readDormantEntries(world, record);
    if (!entries)
        return { stood: [], isStopped: false, spent: 0, isUnreadable: true };
    let spent = 0;
    let failure = "placement check failed (part and version unknown)";
    const done = transact(writer, () => {
        const kept = record.get(DormantHomeTrait)!;
        const lantern = kept.lantern!;
        const leaving = new Set<number>();
        const stood: Standing[] = [];
        let isStopped = false;
        for (const index of order) {
            const entry = entries[index];
            const handle = readEntryPrefab(entry);
            if (!handle) {
                leaving.add(index);
                continue;
            }
            if (stood.length >= most) {
                isStopped = true;
                break;
            }
            failure = "placement check failed (part and version unknown)";
            if (canStand && !canStand(entry, index)) continue;
            leaving.add(index);
            spent++;
            failure = `spawn failed for piece ${entry.id}, parts ${Object.entries(
                entry.parts,
            )
                .map(([key, part]) => `${key} version ${part.version}`)
                .join(", ")}`;
            const standing = standEntry(writer, lantern, entry, handle);
            // The next placement judges the real slots and count, not the
            // index from the start of this system.
            rescopePieces(writer, [standing.entity]);
            stood.push(standing);
        }
        return { stood, isStopped, leaving };
    });
    if (!done.isApplied) {
        reportUnreadableHome(world, record, failure);
        return { stood: [], isStopped: false, spent, isUnreadable: true };
    }
    const { stood, isStopped, leaving } = done.value;
    const entities = stood.map((each) => each.entity);
    try {
        for (const { entity, saves } of stood)
            for (const { key, save } of saves) {
                if (!save.onEntityRestore) continue;
                failure = `restore hook failed for ${key} at version ${save.version}`;
                save.onEntityRestore({ entity, world, writer });
            }
        if (leaving.size > 0) {
            failure = "record consumption failed at dormantHomes version 1";
            const consumed = transact(writer, () => {
                const kept = record.get(DormantHomeTrait)!;
                const left = kept.pieces.filter(
                    (_, index) => !leaving.has(index),
                );
                if (left.length === 0) destroy(writer, record);
                else
                    setTrait(writer, record, DormantHomeTrait, {
                        ...kept,
                        pieces: left,
                        waits: [...kept.waits],
                        finishedWaits: { ...kept.finishedWaits },
                    });
            });
            if (!consumed.isApplied) throw consumed.error;
            //  The entries left were read whole for this batch.
            if (record.isAlive()) markRecordReadable(world, record);
        }
    } catch {
        // Restore hooks may write colliders, which can't be journalled.
        // The only entities they touched are the new batch. Put the
        // whole batch back by destroying them, leaving the original
        // record and every existing piece alone.
        const removed = transact(writer, () => {
            for (const entity of entities) destroy(writer, entity);
        });
        if (!removed.isApplied) throw removed.error;
        rescopePieces(writer, entities);
        reportUnreadableHome(world, record, failure);
        return { stood: [], isStopped: false, spent, isUnreadable: true };
    }
    return { stood: entities, isStopped, spent };
}
