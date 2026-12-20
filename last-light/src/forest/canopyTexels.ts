import { DataUtils } from "three";
import { canopy, cohorts, type CanopyCrown } from "./biome";
import type { CanopySource } from "./forestCanopy";
import { gameValley } from "../lantern/valley";
import { forestEdge, handCrowns, handTrees } from "../maps/forestEdgeBiome";
import { pineCrown } from "./pineShape";
import { isInLandmarkCut } from "../landmarks/sites";
import models from "../models.json";

//  The forest canopy's texels and crowns, written from a planting with no
//  texture and no page: the page's canopy writes them on the page, and the
//  forest's worker writes them beside its planting and hands them over.

/** The most texels the canopy keeps along each side: the forest edge's
 *  600 m at 1 m a texel, the 2.4 km valley at 2 m. On the valley's floor
 *  500 m out, 2 m read as 1 m from the walk's camera, for a quarter of
 *  1 m's 23 MB and a third of its 2.4 s write. */
const canopyMaxTexels = 1200;

/** The canopy's texture over a map: its texels along each side, the whole
 *  metres each spans, and the metres it spans along each side. */
interface CanopyGrid {
    texels: number;
    metresPerTexel: number;
    size: number;
}

/** The canopy's texture over a map `mapSize` metres across: a texel a
 *  metre up to `canopyMaxTexels` a side, and whole metres a texel past it,
 *  so each texel sums whole cells of the floor's 1 m cover. */
function readCanopyGrid(mapSize: number): CanopyGrid {
    const metresPerTexel = Math.max(1, Math.ceil(mapSize / canopyMaxTexels));
    const texels = Math.ceil(mapSize / metresPerTexel);
    return { texels, metresPerTexel, size: texels * metresPerTexel };
}

/** The crowns' cover over the whole map the rules read, centred on its
 *  middle, the first texel the map's -x, -z corner and rows along +z, and
 *  their top's height times the cover: the canopy the scene's light reads,
 *  so a grove's crowns and floor take its shade and fill under the crowns'
 *  tops. It is written from the same field the floor and the paint read,
 *  once the dressing has planted the ground; the scene hands it to the
 *  landscape. */
export const grid = readCanopyGrid(2 * gameValley.halfSize);

/** A crown on its trunk, as the lake's mirror reads it: its map point,
 *  radius, the heights of its lowest boughs and its top, and its trunk's
 *  radius. The engine's canopy type could replace this one when it exposes
 *  its crown shape. */
export interface MirroredCrown {
    center: readonly [x: number, z: number];
    radius: number;
    bottom: number;
    top: number;
    trunkRadius: number;
}

/** The share of a spruce's height its crown starts at: the cone the
 *  canopy's top follows, from the apex down to its widest there. */
const crownBase = 0.15;

/** A crown as the canopy's top reads it: a cone from its tree's apex down
 *  to its widest at `crownBase` of its height, level out to its drip line.
 *  Its tree's map point and height, and the crown's radius. */
interface CrownCone {
    x: number;
    z: number;
    height: number;
    radius: number;
}

/** The clearing's hand trees that stand, each with its crown: on the
 *  valley they fall in the Pine's plaza, a landmark's cut, which keeps
 *  them out of the dressing, so they stay out of the canopy too. */
const standingHands = Object.values(handTrees).flatMap((tree, index) =>
    isInLandmarkCut(handCrowns[index].x, handCrowns[index].z)
        ? []
        : [{ tree, crown: handCrowns[index] }],
);

/** The standing hand trees' crowns, then the Pine's, as the dressing's
 *  canopy reads them after the planting's. */
const sceneHandCrowns: CanopyCrown[] = [
    ...standingHands.map(({ crown }) => crown),
    pineCrown,
];

/** The standing hand trees and the Pine as cones, at their crowns'
 *  points. */
const handCones: CrownCone[] = [
    ...standingHands.map(({ tree, crown }) => ({
        x: crown.x,
        z: crown.z,
        height: models[tree.model].capsule.height * tree.scale,
        radius: crown.radius,
    })),
    pineCrown,
];

/** A stand tree's cone as the write last read it, rewritten by each read
 *  so the write makes no object a crown. */
const treeCone: CrownCone = { x: 0, z: 0, height: 0, radius: 0 };

/** The cells a cone's drip line reaches: its centre, in cells from the
 *  grid's corner, its drip line's radius, and the first and last row and
 *  column it reaches, clamped to the grid. */
interface ConeCells {
    centreColumn: number;
    centreRow: number;
    drip: number;
    fromRow: number;
    toRow: number;
    fromColumn: number;
    toColumn: number;
}

/** The cells `readConeCells` last read, rewritten by each read. */
const coneCells: ConeCells = {
    centreColumn: 0,
    centreRow: 0,
    drip: 0,
    fromRow: 0,
    toRow: 0,
    fromColumn: 0,
    toColumn: 0,
};

/** Reads the cells a cone's drip line reaches on a grid `cells` metres a
 *  side into `coneCells`. */
export function readConeCells(cone: CrownCone, cells: number): ConeCells {
    const drip = cone.radius * canopy.drip;
    const centreColumn = cone.x + cells / 2;
    const centreRow = cone.z + cells / 2;
    coneCells.centreColumn = centreColumn;
    coneCells.centreRow = centreRow;
    coneCells.drip = drip;
    coneCells.fromRow = Math.max(0, Math.floor(centreRow - drip));
    coneCells.toRow = Math.min(cells - 1, Math.ceil(centreRow + drip));
    coneCells.fromColumn = Math.max(0, Math.floor(centreColumn - drip));
    coneCells.toColumn = Math.min(cells - 1, Math.ceil(centreColumn + drip));
    return coneCells;
}

/** What a re-bake reads of the planting the canopy was last written from:
 *  the planting but the floor's cover, which a felled crown's cells sum
 *  again from the crowns over them, and each cone's foot. */
export interface KeptPlanting extends Omit<CanopySource, "readFloorCanopy"> {
    feet: Float64Array;
    /** The cones over each square of the index, by cone, `indexMetres` a
     *  side: square `at`'s run from `starts[at]` to `starts[at + 1]`. */
    starts: Uint32Array;
    cones: Uint32Array;
}

/** Metres a side of a square of the cones' index: a re-bake reads the
 *  cones over the few squares a crown's drip line reaches, rather than
 *  every cone. */
export const indexMetres = 16;

/** Squares of the index along each side. */
export const indexSquares = Math.ceil(grid.size / indexMetres);

/** The cone at `index` of a planting: a stand tree's from its crown, then
 *  the clearing's hand trees'. */
export function readConeAt(
    { trees, crowns }: Pick<CanopySource, "trees" | "crowns">,
    index: number,
): CrownCone {
    if (index >= trees.length) return handCones[index - trees.length];
    const tree = trees[index];
    treeCone.x = tree.x;
    treeCone.z = tree.z;
    treeCone.height = tree.height;
    treeCone.radius = crowns[index].radius;
    return treeCone;
}

/** The crown the floor's cover sums for the cone at `index`, in the same
 *  order as the cones. */
export function readFloorCrownAt(
    { trees, crowns }: Pick<CanopySource, "trees" | "crowns">,
    index: number,
): CanopyCrown {
    return index >= trees.length
        ? sceneHandCrowns[index - trees.length]
        : crowns[index];
}

/** The index of a planting's cones by the squares their drip lines reach,
 *  each square's cones in their order. */
function indexCones(
    planting: Pick<CanopySource, "trees" | "crowns">,
    coneCount: number,
): Pick<KeptPlanting, "starts" | "cones"> {
    const starts = new Uint32Array(indexSquares * indexSquares + 1);
    const forEachSquare = (index: number, visit: (square: number) => void) => {
        const reach = readConeCells(readConeAt(planting, index), grid.size);
        if (reach.fromRow > reach.toRow || reach.fromColumn > reach.toColumn)
            return;
        const fromColumn = Math.floor(reach.fromColumn / indexMetres);
        const toColumn = Math.floor(reach.toColumn / indexMetres);
        const toRow = Math.floor(reach.toRow / indexMetres);
        for (
            let row = Math.floor(reach.fromRow / indexMetres);
            row <= toRow;
            row++
        )
            for (let column = fromColumn; column <= toColumn; column++)
                visit(row * indexSquares + column);
    };
    for (let index = 0; index < coneCount; index++)
        forEachSquare(index, (square) => starts[square + 1]++);
    for (let square = 0; square < indexSquares * indexSquares; square++)
        starts[square + 1] += starts[square];
    const cones = new Uint32Array(starts[indexSquares * indexSquares]);
    const placed = starts.slice(0, indexSquares * indexSquares);
    for (let index = 0; index < coneCount; index++)
        forEachSquare(index, (square) => {
            cones[placed[square]++] = index;
        });
    return { starts, cones };
}

/** The canopy's top over each metre of one row of texels: the highest
 *  crown surface over it. Its rounding to 32 bits keeps the highest
 *  whatever order the cones raise it in, so a texel reads as it would
 *  from a top over the whole map, a scratch a row of texels tall rather
 *  than the map's 23 MB on the valley. */
export const strip = new Float32Array(grid.metresPerTexel * grid.size);

/** Raises the strip over the row of texels whose cells run from
 *  `firstCellRow` to `lastCellRow`, from `fromColumn` to `toColumn`, to the
 *  surface of the cone at `index`. Answers false where the cone's reach
 *  ends above the row, so no later row takes it. */
export function raiseStrip(
    planting: Pick<KeptPlanting, "trees" | "crowns" | "feet">,
    index: number,
    {
        fromRow: firstCellRow,
        toRow: lastCellRow,
        fromColumn,
        toColumn,
    }: CellRect,
): boolean {
    const cells = grid.size;
    const cone = readConeAt(planting, index);
    const reach = readConeCells(cone, cells);
    if (reach.toRow < firstCellRow) return false;
    const { centreColumn, centreRow, drip } = reach;
    const apex = planting.feet[index] + cone.height;
    const base = planting.feet[index] + cone.height * crownBase;
    const toRow = Math.min(reach.toRow, lastCellRow);
    const toCellColumn = Math.min(reach.toColumn, toColumn);
    for (
        let cellRow = Math.max(reach.fromRow, firstCellRow);
        cellRow <= toRow;
        cellRow++
    )
        for (
            let column = Math.max(reach.fromColumn, fromColumn);
            column <= toCellColumn;
            column++
        ) {
            const out = Math.hypot(
                column + 0.5 - centreColumn,
                cellRow + 0.5 - centreRow,
            );
            if (out > drip) continue;
            const top = apex - (apex - base) * Math.min(out / cone.radius, 1);
            const at = (cellRow - firstCellRow) * cells + column;
            strip[at] = Math.max(strip[at], top);
        }
    return true;
}

/** A rectangle of cells or of texels: its first and last row and column. */
export interface CellRect {
    fromRow: number;
    toRow: number;
    fromColumn: number;
    toColumn: number;
}

/** Writes the texels of row `row` from `fromColumn` to `toColumn` from the
 *  strip, the floor's cover over each of their cells as `readCover` reads
 *  it by the cell's column and row. */
export function writeTexelRow(
    planting: Pick<CanopySource, "ground" | "isDry">,
    row: number,
    columns: Pick<CellRect, "fromColumn" | "toColumn">,
    readCover: (cellX: number, cellZ: number) => number,
    canopyData: Uint16Array,
) {
    const cells = grid.size;
    const { texels, metresPerTexel } = grid;
    const cellsPerTexel = metresPerTexel * metresPerTexel;
    const firstCellRow = row * metresPerTexel;
    //  Each texel sums the crowns' cover and their top times the cover
    //  over each metre it spans, so a texel of several metres keeps the
    //  crowns' share of it rather than one metre's. The ground's height
    //  and the far slope's closed stand change over tens of metres, so
    //  each texel reads them once, at its middle.
    for (
        let column = columns.fromColumn;
        column <= columns.toColumn;
        column++
    ) {
        const middleX = (column + 0.5) * metresPerTexel - cells / 2;
        const middleZ = (row + 0.5) * metresPerTexel - cells / 2;
        //  The Deep's far slope, whose crowns close as its view says,
        //  stands closed between its far crowns too, at its stand's
        //  height where no crown stands, so the canopy's far shade
        //  darkens its whole floor: its crowns cover about half of it.
        //  Not over the lake, where no tree stands.
        const closed = planting.isDry(middleX, middleZ)
            ? forestEdge.readClosedCanopy(middleX, middleZ)
            : 0;
        const foot = planting.ground.readHeight(middleX, middleZ);
        const standTop =
            closed > 0
                ? foot +
                  cohorts.height * forestEdge.readStandAge(middleX, middleZ)
                : foot;
        let coverSum = 0;
        //  From -0, so a texel of one metre holds exactly the product
        //  it sums, its sign at zero cover included.
        let topSum = -0;
        for (let cellRow = 0; cellRow < metresPerTexel; cellRow++)
            for (
                let cellColumn = 0;
                cellColumn < metresPerTexel;
                cellColumn++
            ) {
                const cellX = column * metresPerTexel + cellColumn;
                const cellZ = firstCellRow + cellRow;
                const crownTop = strip[cellRow * cells + cellX];
                const cover = Math.max(readCover(cellX, cellZ), closed);
                const top = Number.isFinite(crownTop) ? crownTop : standTop;
                coverSum += cover;
                topSum += top * cover;
            }
        const at = row * texels + column;
        canopyData[at * 2] = DataUtils.toHalfFloat(coverSum / cellsPerTexel);
        canopyData[at * 2 + 1] = DataUtils.toHalfFloat(topSum / cellsPerTexel);
    }
}

/** Numbers a mirrored crown takes in `CanopyTexelsResult`'s `mirrored`. */
export const mirroredStride = 6;

/** What `writeCanopyTexels` writes, in arrays a worker hands over whole. */
export interface CanopyTexelsResult {
    /** The texture's texels: two half floats each, the crowns' cover and
     *  their top times the cover, rows along +z. */
    texels: Uint16Array;
    /** Each cone's foot, as `KeptPlanting` keeps it. */
    feet: Float64Array;
    starts: Uint32Array;
    cones: Uint32Array;
    /** Each cone's crown as the lake mirrors it, `mirroredStride` numbers
     *  a crown: its map point, radius, lowest boughs, top and trunk
     *  radius. */
    mirrored: Float64Array;
}

/** A planting as a fell re-bakes the canopy from it: all but the floor's
 *  cover. */
export type CanopyKept = Omit<CanopySource, "readFloorCanopy">;

/** The canopy's texels and crowns from the trees a planting stands, none
 *  felled: what the page's canopy shows once it installs them. */
export function writeCanopyTexels({
    readFloorCanopy,
    ...source
}: CanopySource): CanopyTexelsResult {
    const cells = grid.size;
    const { metresPerTexel } = grid;
    const texelRows = grid.texels;
    const { trees, crowns, youngFrom, ground } = source;
    //  The stand's and the young trees' cones, then the clearing's.
    const coneCount = trees.length + handCones.length;
    //  Each crown on its trunk too, as the lake mirrors it: an adult's
    //  boughs from about 4.5 m, a young spruce's to the ground, the
    //  trunk about a fiftieth of the tree's height across at its foot.
    const mirrored = new Float64Array(coneCount * mirroredStride);
    const feet = new Float64Array(coneCount);
    for (let index = 0; index < coneCount; index++) {
        const cone = readConeAt(source, index);
        const foot = ground.readHeight(cone.x, cone.z);
        feet[index] = foot;
        const isHand = index >= trees.length;
        const crown = isHand
            ? sceneHandCrowns[index - trees.length]
            : crowns[index];
        mirrored.set(
            [
                crown.x,
                crown.z,
                crown.radius,
                foot +
                    (!isHand && index >= youngFrom
                        ? 0.2
                        : Math.min(4.5, cone.height * 0.3)),
                foot + cone.height,
                Math.max(0.06, cone.height * 0.018),
            ],
            index * mirroredStride,
        );
    }
    const index = indexCones(source, coneCount);
    const planting: KeptPlanting = { ...source, feet, ...index };
    const texels = new Uint16Array(grid.texels * grid.texels * 2);

    //  The cones in the order of the first row of texels each reaches, so
    //  the rows below take them up one row at a time: `rowStarts` holds
    //  where each row's cones start in `order`. A cone that reaches no
    //  cell of the grid is left out.
    const rowStarts = new Uint32Array(texelRows + 1);
    const readFirstTexelRow = (index: number) => {
        const reach = readConeCells(readConeAt(source, index), cells);
        return reach.fromRow > reach.toRow || reach.fromColumn > reach.toColumn
            ? -1
            : Math.floor(reach.fromRow / metresPerTexel);
    };
    for (let index = 0; index < coneCount; index++) {
        const texelRow = readFirstTexelRow(index);
        if (texelRow >= 0) rowStarts[texelRow + 1]++;
    }
    for (let row = 0; row < texelRows; row++)
        rowStarts[row + 1] += rowStarts[row];
    const order = new Uint32Array(rowStarts[texelRows]);
    const placed = rowStarts.slice(0, texelRows);
    for (let index = 0; index < coneCount; index++) {
        const texelRow = readFirstTexelRow(index);
        if (texelRow >= 0) order[placed[texelRow]++] = index;
    }

    //  The cones that reach the row of texels being written.
    const active = new Uint32Array(order.length);
    let activeCount = 0;
    const band: CellRect = {
        fromRow: 0,
        toRow: 0,
        fromColumn: 0,
        toColumn: cells - 1,
    };
    const everyColumn = { fromColumn: 0, toColumn: texelRows - 1 };
    const readCover = (cellX: number, cellZ: number) =>
        readFloorCanopy(cellX + 0.5 - cells / 2, cellZ + 0.5 - cells / 2);
    for (let row = 0; row < texelRows; row++) {
        for (let at = rowStarts[row]; at < rowStarts[row + 1]; at++)
            active[activeCount++] = order[at];
        band.fromRow = row * metresPerTexel;
        band.toRow = band.fromRow + metresPerTexel - 1;
        strip.fill(-Infinity);
        let stillActive = 0;
        for (let at = 0; at < activeCount; at++) {
            const index = active[at];
            if (raiseStrip(planting, index, band))
                active[stillActive++] = index;
        }
        activeCount = stillActive;
        writeTexelRow(planting, row, everyColumn, readCover, texels);
    }
    return { texels, feet, ...index, mirrored };
}
