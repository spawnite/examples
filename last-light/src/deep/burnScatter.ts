import type { GroundPosition } from "@spawnite/engine";
import { hashNumbers, measureLength } from "@spawnite/engine/core";
import { Band, isValleyDeep, readValleyBand } from "../gathering/bands";
import type { Valley } from "../lantern/valley";
import { isInLandmarkCut } from "../landmarks/sites";
import {
    Burn,
    charFloor,
    lineFloors,
    readBandBurn,
    readBurnFloorAt,
    readBurnFloorCell,
    type BurnFloorCells,
} from "./burn";

//  What the fire left lying on the Deep's floor, and where its embers
//  still glow: charred limbs and sooted stones scattered over each band,
//  thicker where the floor burned to char, and ember glints in the char
//  and along the limbs. Each piece stands where the floor reads it, so
//  the debris follows the line wherever the floor does. Unreal's and
//  Unity's foliage tools scatter such debris by a layer's weight in the
//  same way (from memory).

/** What a piece of debris is. */
export enum Debris {
    /** A fallen limb burnt to charcoal. */
    Limb = "limb",
    /** A forked branch burnt to charcoal. */
    Branch = "branch",
    /** A stone sooted and cracked by the heat. */
    Stone = "stone",
}

/** One piece on the floor: where its foot stands, its turn and its size,
 *  a multiple of its model's. */
export interface DebrisPiece {
    kind: Debris;
    x: number;
    z: number;
    yawRadians: number;
    scale: number;
}

/** The ground's height at `x`, `z`, as the ground's surface reads it. */
export type GroundHeightReader = (x: number, z: number) => number;

/** A char pool where fuel burned out: where it lies, its width in metres,
 *  how much longer than wide it is, and its turn. */
export interface CharPool {
    x: number;
    z: number;
    width: number;
    stretch: number;
    yawRadians: number;
}

/** The debris, the char pools and the ember glints `listBurnScatter`
 *  lays. */
export interface BurnScatterResult {
    debris: DebrisPiece[];
    pools: CharPool[];
    glints: EmberGlint[];
}

/** One ember glint: where it glows, and how bright of the whole. */
export interface EmberGlint {
    x: number;
    z: number;
    /** Metres above the ground: on the floor, or on a limb's top. */
    lift: number;
    brightness: number;
}

/** Each kind's chance a ground cell holds one, by the band's burn: limbs
 *  lie thicker the hotter the band burned, as a crown fire drops more of
 *  the canopy (estimates, read from the game's camera at eye height). */
const debrisChances: Readonly<
    Record<Exclude<Burn, Burn.None>, Readonly<Record<Debris, number>>>
> = {
    [Burn.Foot]: {
        [Debris.Limb]: 0.18,
        [Debris.Branch]: 0.08,
        [Debris.Stone]: 0.05,
    },
    [Burn.Whole]: {
        [Debris.Limb]: 0.26,
        [Debris.Branch]: 0.12,
        [Debris.Stone]: 0.07,
    },
    [Burn.Heart]: {
        [Debris.Limb]: 0.3,
        [Debris.Branch]: 0.14,
        [Debris.Stone]: 0.09,
    },
};
/** How many times its chance a char cell holds each kind: the char is
 *  where the fuel lay thickest and burned longest. */
const charDebrisShare = 1.8;

/** Each kind's size range, a multiple of its model: a limb 1.4 to 2.2 m of
 *  the 2.75 m fallen log, a branch 1.2 to 1.9 m of the 4.8 m deadfall, a
 *  stone 0.3 to 0.5 m of the small rocks' cluster, smaller than a stone
 *  chunk a player gathers. */
const debrisScales: Readonly<Record<Debris, readonly [number, number]>> = {
    [Debris.Limb]: [0.5, 0.8],
    [Debris.Branch]: [0.25, 0.4],
    [Debris.Stone]: [0.3, 0.55],
};

/** Salts that give each kind and each draw its own field of the hash. */
const salts = {
    [Debris.Limb]: 101,
    [Debris.Branch]: 211,
    [Debris.Stone]: 307,
    glint: 503,
    pool: 601,
    limbPool: 607,
} as const;

/** A hash of a cell and a salt, 0 to 1. */
const pick = (column: number, row: number, salt: number, draw = 0) =>
    hashNumbers(column, row, salt, draw);

/** What the fire left on `valley`'s Deep, read on its ground's `cell`
 *  metres in one walk of the map, cell by cell as `layBurnCell` lays
 *  each. The page lays the same in tiles with `createScatterSlices`. */
export function listBurnScatter(
    valley: Valley,
    cell: number,
): BurnScatterResult {
    const result: BurnScatterResult = { debris: [], pools: [], glints: [] };
    const cells = Math.round((2 * valley.halfSize) / cell);
    for (let row = 0; row < cells; row++) {
        const z = (row + 0.5) * cell - valley.halfSize;
        for (let column = 0; column < cells; column++) {
            const x = (column + 0.5) * cell - valley.halfSize;
            layBurnCell(result, {
                valley,
                cell,
                column,
                row,
                floor: readBurnFloorAt(valley, x, z),
            });
        }
    }
    return result;
}

/** What `layBurnCell` takes: the valley, its ground cell, the cell's
 *  column and row on the map, and the floor its centre reads. */
export interface BurnCellOptions {
    valley: Valley;
    cell: number;
    column: number;
    row: number;
    floor: string | undefined;
}

/** Lays one ground cell's share into `result`, from the `floor` its
 *  centre reads. A cell past the scorched grass holds each kind of debris
 *  by its band's chance, a char pool by its band's chance, and a char
 *  cell its ember glints, at places, turns and sizes the cell's hash
 *  picks. A pool lies beside each limb, a glint in each pool, and a glint
 *  on a share of the limbs and branches. None inside the line, none on
 *  the singed and scorched grass where the fire stopped, and none in a
 *  landmark's cut, which the stand's own dead wood keeps clear. Every
 *  draw is keyed by the cell and a piece's place in it, so a cell lays
 *  the same whatever order the cells are walked in. */
export function layBurnCell(
    result: BurnScatterResult,
    { valley, cell, column, row, floor }: BurnCellOptions,
) {
    if (floor === undefined || isLineGrass(floor)) return;
    const x = (column + 0.5) * cell - valley.halfSize;
    const z = (row + 0.5) * cell - valley.halfSize;
    if (isInLandmarkCut(x, z)) return;
    const band = readValleyBand(valley, x, z);
    if (band === Band.Woods) return;
    const burn = readBandBurn(band) as Exclude<Burn, Burn.None>;
    const isChar = floor === charFloor;
    const share = isChar ? charDebrisShare : 1;
    const pieces: DebrisPiece[] = [];
    for (const kind of Object.values(Debris)) {
        if (pick(column, row, salts[kind]) >= debrisChances[burn][kind] * share)
            continue;
        const [least, most] = debrisScales[kind];
        pieces.push({
            kind,
            x: x + (pick(column, row, salts[kind], 1) - 0.5) * cell,
            z: z + (pick(column, row, salts[kind], 2) - 0.5) * cell,
            yawRadians: pick(column, row, salts[kind], 3) * Math.PI * 2,
            scale: least + (most - least) * pick(column, row, salts[kind], 4),
        });
    }
    const pools: CharPool[] = [];
    const poolRoll = (part: number) => pick(column, row, salts.pool, part);
    if (poolRoll(0) < poolChances[burn] * (isChar ? charPoolShare : 1))
        pools.push(
            createPool(
                x + (poolRoll(1) - 0.5) * cell,
                z + (poolRoll(2) - 0.5) * cell,
                poolRoll,
            ),
        );
    //  A pool beside each limb, where the log burned on the ground.
    pieces.forEach((piece, index) => {
        if (piece.kind !== Debris.Limb) return;
        const roll = (part: number) =>
            pick(column, row, salts.limbPool, index * 8 + part);
        if (roll(0) >= limbPoolShare) return;
        const side = piece.yawRadians + Math.PI / 2;
        pools.push(
            createPool(
                piece.x + Math.cos(side) * 0.8,
                piece.z - Math.sin(side) * 0.8,
                roll,
            ),
        );
    });
    if (isChar) layGlints(result.glints, x, z, column, row, cell);
    //  A glint in each pool, off its middle.
    pools.forEach((pool, index) => {
        const roll = (part: number) =>
            pick(column, row, salts.glint, 40 + index * 8 + part);
        result.glints.push({
            x: pool.x + (roll(0) - 0.5) * pool.width * 0.4,
            z: pool.z + (roll(1) - 0.5) * pool.width * 0.4,
            lift: 0,
            brightness: 0.5 + 0.5 * roll(2),
        });
    });
    pieces.forEach((piece, index) => {
        if (piece.kind === Debris.Stone) return;
        const roll = pick(column, row, salts.glint, 60 + index);
        if (roll >= limbGlintShare) return;
        result.glints.push({
            x: piece.x,
            z: piece.z,
            lift: limbGlintLift * piece.scale,
            brightness: 0.6 + 0.4 * (roll / limbGlintShare),
        });
    });
    for (const piece of pieces) {
        if (
            piece.kind === Debris.Stone &&
            isValleyDeep(piece.x, piece.z, valley) &&
            readValleyBand(valley, piece.x, piece.z) >= Band.Second
        )
            continue;
        result.debris.push(piece);
    }
    result.pools.push(...pools);
}

/** The singed and scorched grass at the line's edge, which no debris and
 *  no glint lies on: the fire stopped there. */
const isLineGrass = (floor: string) =>
    floor === lineFloors.singed || floor === lineFloors.scorched;

/** Glints a char cell holds at most, each at its own chance, and the
 *  share of a limb that keeps one. */
const glintsPerChar = 2;
const glintChance = 0.6;
/** Each band's chance a cell holds a char pool, about one every 5 to 8 m
 *  in bands 2 and 3, and how many times that a char cell holds one. */
const poolChances: Readonly<Record<Exclude<Burn, Burn.None>, number>> = {
    [Burn.Foot]: 0.12,
    [Burn.Whole]: 0.4,
    [Burn.Heart]: 0.45,
};
const charPoolShare = 1.5;
/** The share of fallen limbs with a pool beside them: every one, since no
 *  debris casts a shadow and the pool is what seats a limb on the ash. */
const limbPoolShare = 1;

/** A pool at `x`, `z` 1.5 to 3 m wide, up to half as long again, turned
 *  by `roll`'s draws. */
function createPool(
    x: number,
    z: number,
    roll: (part: number) => number,
): CharPool {
    return {
        x,
        z,
        width: 1.5 + 1.5 * roll(3),
        stretch: 1 + 0.5 * roll(4),
        yawRadians: roll(5) * Math.PI * 2,
    };
}

const limbGlintShare = 0.35;
/** Metres a limb's glint stands above its foot at its model's own size:
 *  on the char of its top, the fallen log's 0.37 m thickness. */
const limbGlintLift = 0.36;

/** Lays a char cell's ember glints, up to `glintsPerChar` at random so
 *  they never stand on the cells' grid. */
function layGlints(
    glints: EmberGlint[],
    x: number,
    z: number,
    column: number,
    row: number,
    cell: number,
) {
    for (let draw = 0; draw < glintsPerChar; draw++) {
        const roll = (part: number) =>
            pick(column, row, salts.glint, draw * 5 + part);
        if (roll(4) >= glintChance) continue;
        glints.push({
            x: x + (roll(0) - 0.5) * cell,
            z: z + (roll(1) - 0.5) * cell,
            lift: 0,
            brightness: 0.45 + 0.55 * roll(2),
        });
    }
}

//  The page lays the scatter after the loading screen lifts, a few hundred
//  cells a frame, so no player pays the whole walk at spawn: about 1.6 s on
//  the valley's 360,000 cells (measured 2026-11-12, under load). The map
//  is cut into square tiles, and each frame walks the cells of the tile
//  nearest the player until its budget is spent, so a respawn or a
//  teleport into the Deep lays its own tile first. A cell's draws are
//  keyed by the cell, so the tiles lay what the whole walk lays.

/** Cells along a tile's side: 160 m on the valley's 4 m cells, so a tile
 *  lays in a few frames and the debris's 70 m reach touches a few. */
export const scatterTileCells = 40;

/** A square's bounds on the ground, in metres. */
export interface TileBounds {
    minX: number;
    maxX: number;
    minZ: number;
    maxZ: number;
}

/** One square of the map's cells, laid in order, row by row. */
export interface ScatterTile extends TileBounds {
    /** The first cell's column and row on the map, and the cells along
     *  each side, fewer at the map's far edge. */
    column: number;
    row: number;
    columns: number;
    rows: number;
    /** How many of its cells are laid. */
    walked: number;
    /** What its laid cells hold. */
    result: BurnScatterResult;
}

/** The scatter's tiles and how far each is laid. */
export interface ScatterSlices {
    valley: Valley;
    cell: number;
    floors: BurnFloorCells;
    tiles: ScatterTile[];
    /** Tiles not yet laid whole. */
    left: number;
}

/** What `createScatterSlices` takes: the valley, its ground cell, each
 *  cell's floor as the paint walk read it, and the tiles' side. */
export interface ScatterSlicesOptions {
    valley: Valley;
    cell: number;
    floors: BurnFloorCells;
    tileCells?: number;
}

/** `valley`'s scatter as tiles, none laid yet. */
export function createScatterSlices({
    valley,
    cell,
    floors,
    tileCells = scatterTileCells,
}: ScatterSlicesOptions): ScatterSlices {
    const tiles: ScatterTile[] = [];
    const side = floors.side;
    for (let row = 0; row < side; row += tileCells)
        for (let column = 0; column < side; column += tileCells) {
            const columns = Math.min(tileCells, side - column);
            const rows = Math.min(tileCells, side - row);
            tiles.push({
                column,
                row,
                columns,
                rows,
                minX: column * cell - valley.halfSize,
                maxX: (column + columns) * cell - valley.halfSize,
                minZ: row * cell - valley.halfSize,
                maxZ: (row + rows) * cell - valley.halfSize,
                walked: 0,
                result: { debris: [], pools: [], glints: [] },
            });
        }
    return { valley, cell, floors, tiles, left: tiles.length };
}

/** Metres from `at` to the nearest point of `bounds`: 0 inside them. */
export const measureTileDistance = (bounds: TileBounds, at: GroundPosition) =>
    measureLength(
        Math.max(bounds.minX - at.x, 0, at.x - bounds.maxX),
        Math.max(bounds.minZ - at.z, 0, at.z - bounds.maxZ),
    );

/** The unlaid tile nearest `at` within `reach` metres, or none. */
function findNearestTile(
    slices: ScatterSlices,
    at: GroundPosition,
    reach: number,
) {
    let nearest: ScatterTile | undefined;
    let nearestDistance = reach;
    for (const tile of slices.tiles) {
        if (tile.walked === tile.columns * tile.rows) continue;
        const distance = measureTileDistance(tile, at);
        if (distance < nearestDistance) {
            nearest = tile;
            nearestDistance = distance;
        }
    }
    return nearest;
}

/** What `runScatterSlice` takes: where the player stands, the frame's
 *  budget, the clock, and what to do with each cell's new pieces. */
export interface ScatterSliceOptions {
    at: GroundPosition;
    budgetMilliseconds: number;
    /** Milliseconds on any steady clock, such as `performance.now`. */
    now: () => number;
    /** Metres from `at` past which a tile waits until the player comes
     *  nearer: every tile is laid where left out. */
    reach?: number;
    /** Called after each cell past the line with its tile and the
     *  lengths of the tile's three lists before the cell, so the caller
     *  seats the new pieces inside the same budget. The lengths are
     *  scratch, read before the next cell. */
    afterCell?: (tile: ScatterTile, from: ScatterCounts) => void;
}

/** How many pieces of each part a tile's lists hold. */
export interface ScatterCounts {
    debris: number;
    pools: number;
    glints: number;
}

/** What a slice walked: its cells, those past the line among them,
 *  which are the ones that lay anything, and the tiles it finished. */
export interface ScatterSliceResult {
    cells: number;
    burntCells: number;
    finished: ScatterTile[];
}

/** Scratch a slice writes each cell's lengths into, so the walk makes
 *  no object a cell. */
const fromScratch: ScatterCounts = { debris: 0, pools: 0, glints: 0 };

/** Lays cells of the tile nearest `at`, then of the next nearest, until
 *  `budgetMilliseconds` have passed since the slice began. A cell is
 *  never split, so a slice ends at most one cell past its budget, and a
 *  slow cell ends its slice; the next slice goes on from the cell after
 *  it. A cell inside the line costs one read of its floor. Returns how
 *  many cells it walked and the tiles it finished. */
export function runScatterSlice(
    slices: ScatterSlices,
    {
        at,
        budgetMilliseconds,
        now,
        afterCell,
        reach = Infinity,
    }: ScatterSliceOptions,
): ScatterSliceResult {
    const finished: ScatterTile[] = [];
    const start = now();
    let cells = 0;
    let burntCells = 0;
    //  One a slice, its cell rewritten for each cell.
    const cellOptions: BurnCellOptions = {
        valley: slices.valley,
        cell: slices.cell,
        column: 0,
        row: 0,
        floor: undefined,
    };
    let tile = findNearestTile(slices, at, reach);
    while (tile) {
        const column = tile.column + (tile.walked % tile.columns);
        const row = tile.row + Math.floor(tile.walked / tile.columns);
        const floor = readBurnFloorCell(
            slices.floors,
            row * slices.floors.side + column,
        );
        if (floor !== undefined) {
            burntCells++;
            const { debris, pools, glints } = tile.result;
            fromScratch.debris = debris.length;
            fromScratch.pools = pools.length;
            fromScratch.glints = glints.length;
            cellOptions.column = column;
            cellOptions.row = row;
            cellOptions.floor = floor;
            layBurnCell(tile.result, cellOptions);
            afterCell?.(tile, fromScratch);
        }
        tile.walked++;
        cells++;
        if (tile.walked === tile.columns * tile.rows) {
            finished.push(tile);
            slices.left--;
            tile = findNearestTile(slices, at, reach);
        }
        if (now() - start >= budgetMilliseconds) break;
    }
    return { cells, burntCells, finished };
}
