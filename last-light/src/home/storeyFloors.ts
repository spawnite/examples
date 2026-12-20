import { TransformTrait } from "@spawnite/engine";
import { PieceTrait } from "@spawnite/engine/building";
import {
    createAdded,
    createChanged,
    createQuery,
    onTraitChange,
    onTraitRemove,
    readEach,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import { cellMetres } from "./layout";
import { HomePiece } from "./pieces";

//  The home's floors by the lattice cell they stand in, kept for each world as pieces
//  come and go, so a storey's fill reads the floors beside it alone and
//  draws again only when its own answer changes, never at every placement
//  in the world.

/** Buckets from the origin a bucket's number holds each way: far past
 *  any map's edge. */
const bucketSpan = 1 << 15;

interface FloorIndex {
    /** The floors standing in each bucket, by its number. */
    floors: Map<number, Entity[]>;
    /** The bucket each indexed floor went into, read again as it goes. */
    bucketOf: Map<Entity, number>;
    /** Entities whose `PieceTrait` changed since the last index refresh,
     *  synced after any accompanying pose write lands. */
    pending: Set<Entity>;
}

const indexes = new WeakMap<World, FloorIndex>();

//  A piece placed since the index last read: koota's tracker keeps them
//  as the writes land, by then with their values set, where a listener on
//  a page would hear a piece before its spawn writes where it stands. A
//  piece taken away is heard as it goes, destroyed or not, before a newer
//  piece can take its slot.
function createFloorQueries() {
    const Added = createAdded();
    const Changed = createChanged();
    return {
        placed: createQuery(Added(PieceTrait)),
        movedFloors: createQuery(Changed(TransformTrait), PieceTrait),
    };
}
// Each tracking factory allocates masks in every world, even one that
// never reads the query. Wait for the first view that needs the index.
let tracked: ReturnType<typeof createFloorQueries> | undefined;
const pieces = createQuery(PieceTrait, TransformTrait);
const noFloors: readonly Entity[] = [];

function readBucket(x: number, z: number): number {
    const column = Math.floor(x / cellMetres) + bucketSpan;
    const row = Math.floor(z / cellMetres) + bucketSpan;
    return column * 2 * bucketSpan + row;
}

/** Puts `entity` in the bucket its current horizontal place stands in when it
 *  is a live, standing (non-stored) floor, moving or removing its prior bucket
 *  entry if needed. Held floors (`HomeHeldTrait`) remain indexed to keep the
 *  base's floor lookup until they return. */
function syncFloor(index: FloorIndex, entity: Entity) {
    const record = entity.isAlive() ? entity.get(PieceTrait) : undefined;
    if (!record || record.isStored || record.piece !== HomePiece.Floor) {
        removeFloor(index, entity);
        return;
    }
    const place = entity.get(TransformTrait)?.position;
    if (!place) {
        removeFloor(index, entity);
        return;
    }
    const bucket = readBucket(place.x, place.z);
    if (index.bucketOf.get(entity) === bucket) return;
    removeFloor(index, entity);
    index.bucketOf.set(entity, bucket);
    const floors = index.floors.get(bucket);
    if (floors) floors.push(entity);
    else index.floors.set(bucket, [entity]);
}

function removeFloor(index: FloorIndex, entity: Entity) {
    const bucket = index.bucketOf.get(entity);
    if (bucket === undefined) return;
    index.bucketOf.delete(entity);
    const floors = index.floors.get(bucket) ?? [];
    floors.splice(floors.indexOf(entity), 1);
    if (floors.length === 0) index.floors.delete(bucket);
}

/** `world`'s index, brought up to date with what came, moved and went since it
 *  last read, and made from its pieces on the first read. */
function readIndex(world: World): FloorIndex {
    let index = indexes.get(world);
    if (!index) {
        const made: FloorIndex = {
            floors: new Map(),
            bucketOf: new Map(),
            pending: new Set(),
        };
        readEach(world, pieces, (_traits, entity) => syncFloor(made, entity));
        //  Kept for the world's life, as the index is.
        onTraitChange(world, PieceTrait, (entity) => {
            made.pending.add(entity);
        });
        onTraitRemove(world, PieceTrait, (entity) => {
            made.pending.delete(entity);
            removeFloor(made, entity);
        });
        indexes.set(world, made);
        index = made;
    }
    const held = index;
    if (held.pending.size > 0) {
        for (const entity of held.pending) syncFloor(held, entity);
        held.pending.clear();
    }
    // oxlint-disable-next-line replay/module-state -- page-only queries, initialized on first read, never room state
    const { placed, movedFloors } = (tracked ??= createFloorQueries());
    readEach(world, placed, (_traits, entity) => syncFloor(held, entity));
    readEach(world, movedFloors, (_traits, entity) => syncFloor(held, entity));
    return index;
}

/** Where `readFloorUnder` looks: a block's place across, the height of
 *  the cover over it and the ground's under it. */
export interface FloorUnderOptions {
    x: number | undefined;
    z: number | undefined;
    cover: number;
    ground: number;
}

/** Looks up the highest indexed floor within a metre of `x`, `z` across and
 *  under `cover`, reading live `TransformTrait` positions from `index`. */
function readFloorUnderIndex(
    index: FloorIndex,
    { x, z, cover, ground }: FloorUnderOptions,
): number {
    let floor = ground;
    if (x === undefined || z === undefined) return floor;
    //  The four buckets a floor within a metre may stand in; where two are
    //  one, its floors are read twice, to the same highest.
    for (let dx = -1; dx <= 1; dx += 2)
        for (let dz = -1; dz <= 1; dz += 2)
            for (const piece of index.floors.get(readBucket(x + dx, z + dz)) ??
                noFloors) {
                const place = piece.isAlive()
                    ? piece.get(TransformTrait)?.position
                    : undefined;
                if (
                    place &&
                    Math.abs(place.x - x) < 1 &&
                    Math.abs(place.z - z) < 1 &&
                    place.y < cover
                )
                    floor = Math.max(floor, place.y);
            }
    return floor;
}

/** The height of the highest floor whose place stands within a metre of
 *  `x`, `z` across and under `cover`, or `ground` where none is higher. */
export function readFloorUnder(
    world: World,
    options: FloorUnderOptions,
): number {
    return readFloorUnderIndex(readIndex(world), options);
}

/** The height of the highest floor under each cover in `covers`, refreshing
 *  `world`'s floor index once for the whole batch. */
export function readFloorsUnder(
    world: World,
    covers: readonly FloorUnderOptions[],
): number[] {
    if (covers.length === 0) return [];
    const index = readIndex(world);
    return covers.map((options) => readFloorUnderIndex(index, options));
}
