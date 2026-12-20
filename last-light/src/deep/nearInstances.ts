//  Instances drawn only near the camera: a set's placements kept in a
//  grid of cells, and the ones within a reach of a point copied into one
//  instanced mesh's buffers, so a field of hundreds of thousands draws the
//  few hundred a player can see, in one draw. Unity's and Unreal's detail
//  layers draw grass the same way, from cells round the camera (from
//  memory).

import type { BufferAttribute } from "three";

/** A set's placements, ready to copy: each chunk's matrices and colours,
 *  and the grid that finds them by place. Chunks are added as tiles are
 *  laid, so a set grows without copying what it holds. */
export interface NearSet {
    cellSize: number;
    chunks: NearChunk[];
    /** Each grid cell's placements, two numbers each: the chunk and the
     *  placement's index in it. */
    cells: Map<string, number[]>;
}

/** A run of placements: where each stands, the box round them, and each
 *  one's matrix and colour. */
export interface NearChunk {
    minX: number;
    maxX: number;
    minZ: number;
    maxZ: number;
    xs: Float32Array;
    zs: Float32Array;
    matrices: Float32Array;
    colours: Float32Array | undefined;
}

/** An empty set whose grid cells are `cellSize` metres a side. */
export function createNearSet(cellSize: number): NearSet {
    return { cellSize, chunks: [], cells: new Map() };
}

/** Where a placement stands on the ground. */
export interface NearPlace {
    x: number;
    z: number;
}

/** What `addNearChunk` adds: the placements, their matrices, 16 numbers
 *  each, and their colours, 3 each, where the set keeps colours. */
export interface NearChunkOptions {
    places: readonly NearPlace[];
    matrices: Float32Array;
    colours?: Float32Array;
}

/** Adds a chunk of placements to `set`. */
export function addNearChunk(
    set: NearSet,
    { places, matrices, colours }: NearChunkOptions,
) {
    const chunk = set.chunks.length;
    const xs = new Float32Array(places.length);
    const zs = new Float32Array(places.length);
    const box = {
        minX: Infinity,
        maxX: -Infinity,
        minZ: Infinity,
        maxZ: -Infinity,
    };
    places.forEach(({ x, z }, index) => {
        xs[index] = x;
        zs[index] = z;
        box.minX = Math.min(box.minX, x);
        box.maxX = Math.max(box.maxX, x);
        box.minZ = Math.min(box.minZ, z);
        box.maxZ = Math.max(box.maxZ, z);
        const key = `${Math.floor(x / set.cellSize)} ${Math.floor(z / set.cellSize)}`;
        let cell = set.cells.get(key);
        if (!cell) set.cells.set(key, (cell = []));
        cell.push(chunk, index);
    });
    set.chunks.push({ ...box, xs, zs, matrices, colours });
}

/** What `hasNearChunkSince` asks: the chunks from `since` on, and the
 *  point and reach a mesh was filled round. */
export interface NearChunkQuery {
    since: number;
    at: NearPlace;
    reach: number;
}

/** Whether a chunk added since a fill lies within `reach` of its point,
 *  so a mesh refills for a tile laid in view and not for one far off. */
export function hasNearChunkSince(
    set: NearSet,
    { since, at, reach }: NearChunkQuery,
): boolean {
    for (let chunk = since; chunk < set.chunks.length; chunk++) {
        const { minX, maxX, minZ, maxZ } = set.chunks[chunk];
        const across = Math.max(minX - at.x, 0, at.x - maxX);
        const along = Math.max(minZ - at.z, 0, at.z - maxZ);
        if (across * across + along * along <= reach * reach) return true;
    }
    return false;
}

/** The cells `span` either way of the middle, nearest first, so a full
 *  buffer drops the farthest ring; made once a span. */
const cellOrders = new Map<number, [number, number][]>();
function readCellOrder(span: number): [number, number][] {
    let order = cellOrders.get(span);
    if (order) return order;
    order = [];
    for (let dx = -span; dx <= span; dx++)
        for (let dz = -span; dz <= span; dz++) order.push([dx, dz]);
    order.sort((a, b) => a[0] ** 2 + a[1] ** 2 - (b[0] ** 2 + b[1] ** 2));
    cellOrders.set(span, order);
    return order;
}

/** What `fillNear` takes: the set, the point and reach to gather round,
 *  the band at the reach's end where a piece shrinks away, and the buffers
 *  to fill, which hold `capacity` pieces. */
export interface FillNearOptions {
    set: NearSet;
    x: number;
    z: number;
    reach: number;
    /** Metres before `reach` over which a piece shrinks into its foot, as
     *  the engine's shrink cull ends low clutter, so none pops. */
    shrinkWidth: number;
    capacity: number;
    matrices: Float32Array;
    colours?: Float32Array;
}

/** Copies the placements of `set` within `reach` metres of `x`, `z` into
 *  `matrices` and `colours`, nearest cells first, those in the last
 *  `shrinkWidth` shrunk toward nothing, at most `capacity` of them, and
 *  returns how many it copied. */
export function fillNear({
    set,
    x,
    z,
    reach,
    shrinkWidth,
    capacity,
    matrices,
    colours,
}: FillNearOptions): number {
    const column = Math.floor(x / set.cellSize);
    const row = Math.floor(z / set.cellSize);
    const reachSquared = reach * reach;
    let count = 0;
    for (const [dx, dz] of readCellOrder(Math.ceil(reach / set.cellSize))) {
        const cell = set.cells.get(`${column + dx} ${row + dz}`);
        if (!cell) continue;
        for (let entry = 0; entry < cell.length; entry += 2) {
            const chunk = set.chunks[cell[entry]];
            const index = cell[entry + 1];
            const across = chunk.xs[index] - x;
            const along = chunk.zs[index] - z;
            const squared = across * across + along * along;
            if (squared > reachSquared) continue;
            const away = Math.sqrt(squared);
            if (count >= capacity) return count;
            const at = count * 16;
            matrices.set(
                chunk.matrices.subarray(index * 16, index * 16 + 16),
                at,
            );
            const shrink = Math.min(1, (reach - away) / shrinkWidth);
            if (shrink < 1)
                for (const part of [0, 1, 2, 4, 5, 6, 8, 9, 10])
                    matrices[at + part] *= shrink;
            if (colours && chunk.colours)
                colours.set(
                    chunk.colours.subarray(index * 3, index * 3 + 3),
                    count * 3,
                );
            count++;
        }
    }
    return count;
}

/** Marks the first `floats` of `buffer`, which a fill wrote, for upload:
 *  three uploads a static buffer once a write, and only those floats. */
export function markFilled(buffer: BufferAttribute, floats: number) {
    buffer.clearUpdateRanges();
    buffer.addUpdateRange(0, floats);
    buffer.needsUpdate = true;
}
