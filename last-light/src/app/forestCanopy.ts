import { DataTexture, HalfFloatType, LinearFilter, RGFormat } from "three";
import { readCrownCover } from "../forest/biome";
import {
    type CanopyKept,
    type CanopyTexelsResult,
    type CellRect,
    grid,
    indexMetres,
    indexSquares,
    type KeptPlanting,
    type MirroredCrown,
    mirroredStride,
    raiseStrip,
    readConeAt,
    readConeCells,
    readFloorCrownAt,
    strip,
    writeCanopyTexels,
    writeTexelRow,
} from "../forest/canopyTexels";
import {
    fillForestCanopy,
    type CanopySource,
    type FelledTree,
} from "../forest/forestCanopy";
import {
    isInClearing,
    readClearingCells,
    type Clearing,
} from "../gathering/clearing";

//  The forest's canopy, which only a page draws: the page's entry imports
//  this module and fills the dressing's slot with it, and a room, which
//  loads the scene alone, never loads it, so a room builds no canopy.

/** Every crown the planting stands, felled or not, in its cones' order. */
const plantedCrowns: MirroredCrown[] = [];
/** The trees the canopy's crowns stand on, as the lake mirrors them: the
 *  planting's crowns but the felled ones. */
const canopyCrowns: MirroredCrown[] = [];
const canopyTexture = new DataTexture(
    new Uint16Array(grid.texels * grid.texels * 2),
    grid.texels,
    grid.texels,
    RGFormat,
    HalfFloatType,
);
canopyTexture.magFilter = LinearFilter;
canopyTexture.minFilter = LinearFilter;
/** Whether a whole write waits for the renderer's upload. A texture with
 *  update ranges uploads them alone, so a fell before that upload adds
 *  none: the whole upload carries its texels. */
let isWholeUploadPending = false;
//  three's renderer calls it once it uploads the texture.
canopyTexture.onUpdate = () => {
    isWholeUploadPending = false;
};

/** The planting the canopy was last written from, none before the first
 *  write. */
let keptPlanting: KeptPlanting | undefined;
/** The cones felled now, by their index in the kept planting. */
let felledCones = new Set<number>();
/** The cones whose texels wait to be written again, a few a frame, in the
 *  order they changed. */
const queuedCones = new Set<number>();

/** The cones a gather last found, in their order, `gatheredCount` of them,
 *  and the gather each cone was last found by, so a cone over two squares
 *  is gathered once. */
let gathered = new Uint32Array(0);
let gatheredCount = 0;
let gatheredStamps = new Uint32Array(0);
let gatherStamp = 0;

/** Gathers the kept planting's cones over the cells from `fromRow` to
 *  `toRow` and `fromColumn` to `toColumn`, but the felled, into
 *  `gathered`, in their order. */
function gatherCones(
    planting: KeptPlanting,
    { fromRow, toRow, fromColumn, toColumn }: CellRect,
) {
    const coneCount = planting.feet.length;
    if (gatheredStamps.length < coneCount) {
        gathered = new Uint32Array(coneCount);
        gatheredStamps = new Uint32Array(coneCount);
        gatherStamp = 0;
    }
    gatherStamp++;
    gatheredCount = 0;
    const square = (cell: number) =>
        Math.min(indexSquares - 1, Math.max(0, Math.floor(cell / indexMetres)));
    for (let row = square(fromRow); row <= square(toRow); row++)
        for (
            let column = square(fromColumn);
            column <= square(toColumn);
            column++
        ) {
            const at = row * indexSquares + column;
            for (
                let entry = planting.starts[at];
                entry < planting.starts[at + 1];
                entry++
            ) {
                const index = planting.cones[entry];
                if (gatheredStamps[index] === gatherStamp) continue;
                gatheredStamps[index] = gatherStamp;
                if (!felledCones.has(index)) gathered[gatheredCount++] = index;
            }
        }
    gathered.subarray(0, gatheredCount).sort();
}

/** Shows a canopy `writeCanopyTexels` wrote from the planting `kept`, the
 *  trees at `felled` left out: its texels in the texture, its crowns in
 *  the lake's mirror, and what a fell re-bakes from. */
function installCanopy(
    written: CanopyTexelsResult,
    kept: CanopyKept,
    felled: readonly FelledTree[],
    clearings: readonly Clearing[] = [],
) {
    canopyTexture.image.data = written.texels;
    plantedCrowns.length = 0;
    const { mirrored } = written;
    for (let at = 0; at < mirrored.length; at += mirroredStride)
        plantedCrowns.push({
            center: [mirrored[at], mirrored[at + 1]],
            radius: mirrored[at + 2],
            bottom: mirrored[at + 3],
            top: mirrored[at + 4],
            trunkRadius: mirrored[at + 5],
        });
    //  Ranges a fell left that no upload took yet would cut this upload
    //  down to them.
    canopyTexture.clearUpdateRanges();
    canopyTexture.needsUpdate = true;
    isWholeUploadPending = true;
    keptPlanting = {
        ...kept,
        feet: written.feet,
        starts: written.starts,
        cones: written.cones,
    };
    //  Filed now, so a first home's land reads only the crowns near it.
    readYoungCells(keptPlanting);
    felledCones = new Set();
    queuedCones.clear();
    canopyCrowns.length = 0;
    for (const crown of plantedCrowns) canopyCrowns.push(crown);
    //  The whole texture uploads, re-baked texels and all, so they need no
    //  range of their own.
    setFelledCones(felled, clearings);
}

/** Writes the canopy's texture and its crowns from the trees the dressing
 *  planted, the trees at `felled` and the young trees on `clearings` left
 *  out. */
function writeCanopy(
    source: CanopySource,
    felled: readonly FelledTree[],
    clearings: readonly Clearing[] = [],
) {
    //  All but the floor's cover, 23 MB on the valley, which the page
    //  never reads again.
    const { ground, isDry, trees, crowns, youngFrom, youngTo, half } = source;
    installCanopy(
        writeCanopyTexels(source),
        { ground, isDry, trees, crowns, youngFrom, youngTo, half },
        felled,
        clearings,
    );
}

/** The floor's cover over the cell at `cellX`, `cellZ`, summed as
 *  `createCanopy` sums it from the cones `gatherCones` last gathered, so
 *  a cell no felled crown reaches reads as the planting's floor did. */
function sumFloorCover(planting: KeptPlanting, cellX: number, cellZ: number) {
    const { half } = planting;
    const size = Math.ceil(2 * half);
    const column = Math.floor(cellX + 0.5 - grid.size / 2 + half);
    const row = Math.floor(cellZ + 0.5 - grid.size / 2 + half);
    if (column < 0 || row < 0 || column >= size || row >= size) return 0;
    let cover = 0;
    for (let at = 0; at < gatheredCount; at++)
        cover = Math.fround(
            Math.min(
                cover +
                    readCrownCover(
                        readFloorCrownAt(planting, gathered[at]),
                        column + 0.5 - half,
                        row + 0.5 - half,
                    ),
                1,
            ),
        );
    return cover;
}

/** Cells round a crown's own a re-bake gathers cones over too, so a cone
 *  whose floor cell sits a part of a metre off its canopy cell is read. */
const gatherMargin = 2;

/** The floor's cover over the cells of one row of texels a re-bake
 *  writes, row by row from the first cell's. */
let patch = new Float32Array(0);

/** Writes again the texels the drip line of the cone at `index` reaches,
 *  from the cones over them but the felled, and answers which texels. */
function rebakeCone(planting: KeptPlanting, index: number): CellRect | null {
    const { metresPerTexel } = grid;
    const reach = readConeCells(readConeAt(planting, index), grid.size);
    if (reach.fromRow > reach.toRow || reach.fromColumn > reach.toColumn)
        return null;
    const texelRect: CellRect = {
        fromRow: Math.floor(reach.fromRow / metresPerTexel),
        toRow: Math.floor(reach.toRow / metresPerTexel),
        fromColumn: Math.floor(reach.fromColumn / metresPerTexel),
        toColumn: Math.floor(reach.toColumn / metresPerTexel),
    };
    const fromCellColumn = texelRect.fromColumn * metresPerTexel;
    const toCellColumn = (texelRect.toColumn + 1) * metresPerTexel - 1;
    gatherCones(planting, {
        fromRow: texelRect.fromRow * metresPerTexel - gatherMargin,
        toRow: (texelRect.toRow + 1) * metresPerTexel - 1 + gatherMargin,
        fromColumn: fromCellColumn - gatherMargin,
        toColumn: toCellColumn + gatherMargin,
    });
    const width = toCellColumn - fromCellColumn + 1;
    if (patch.length < width * metresPerTexel)
        patch = new Float32Array(width * metresPerTexel);
    const band: CellRect = {
        fromRow: 0,
        toRow: 0,
        fromColumn: fromCellColumn,
        toColumn: toCellColumn,
    };
    const readCover = (cellX: number, cellZ: number) =>
        patch[(cellZ - band.fromRow) * width + cellX - fromCellColumn];
    for (let row = texelRect.fromRow; row <= texelRect.toRow; row++) {
        band.fromRow = row * metresPerTexel;
        band.toRow = band.fromRow + metresPerTexel - 1;
        for (let cellRow = 0; cellRow < metresPerTexel; cellRow++) {
            strip.fill(
                -Infinity,
                cellRow * grid.size + fromCellColumn,
                cellRow * grid.size + toCellColumn + 1,
            );
            for (let column = 0; column < width; column++)
                patch[cellRow * width + column] = sumFloorCover(
                    planting,
                    fromCellColumn + column,
                    band.fromRow + cellRow,
                );
        }
        for (let at = 0; at < gatheredCount; at++)
            raiseStrip(planting, gathered[at], band);
        writeTexelRow(
            planting,
            row,
            texelRect,
            readCover,
            canopyTexture.image.data as Uint16Array,
        );
    }
    return texelRect;
}

/** The cone of the stand tree standing at `tree`'s map point, or null. */
function findStandCone(planting: KeptPlanting, tree: FelledTree) {
    const cells = grid.size;
    const column = Math.floor((tree.x + cells / 2) / indexMetres);
    const row = Math.floor((tree.z + cells / 2) / indexMetres);
    if (column < 0 || row < 0 || column >= indexSquares || row >= indexSquares)
        return null;
    const at = row * indexSquares + column;
    for (
        let entry = planting.starts[at];
        entry < planting.starts[at + 1];
        entry++
    ) {
        const index = planting.cones[entry];
        const stood = planting.trees[index];
        if (
            index < planting.youngFrom &&
            stood.x === tree.x &&
            stood.z === tree.z
        )
            return index;
    }
    return null;
}

/** Hands the renderer the canopy's texels in `rect`, a range a row, two
 *  half floats a texel, with `needsUpdate`: it uploads those texels alone
 *  and clears the ranges, and the engine bakes the sea's mirror again over
 *  them alone. */
function addTexelRanges(rect: CellRect) {
    const width = rect.toColumn - rect.fromColumn + 1;
    for (let row = rect.fromRow; row <= rect.toRow; row++)
        canopyTexture.addUpdateRange(
            (row * grid.texels + rect.fromColumn) * 2,
            width * 2,
        );
    canopyTexture.needsUpdate = true;
}

/** Metres a side of the cells the young trees are filed by. */
const youngCellMetres = 16;

/** A planting's young trees by the cell they stand in, filed once. */
const youngCells = new WeakMap<
    KeptPlanting,
    Map<number, Map<number, number[]>>
>();

function readYoungCells(planting: KeptPlanting) {
    const held = youngCells.get(planting);
    if (held) return held;
    const cells = new Map<number, Map<number, number[]>>();
    for (let index = planting.youngFrom; index < planting.youngTo; index++) {
        const { x, z } = planting.trees[index];
        const column = Math.floor(x / youngCellMetres);
        const row = Math.floor(z / youngCellMetres);
        let rows = cells.get(column);
        if (!rows) cells.set(column, (rows = new Map()));
        const cell = rows.get(row);
        if (cell) cell.push(index);
        else rows.set(row, [index]);
    }
    youngCells.set(planting, cells);
    return cells;
}

/** The young trees of `planting` inside any of `clearings`, ascending:
 *  only those in the cells each clearing reaches are read. A scan of
 *  every young tree took 7 to 13 ms of a planting on the server's bench. */
function listClearedYoung(
    planting: KeptPlanting,
    clearings: readonly Clearing[],
): number[] {
    if (clearings.length === 0) return [];
    const cells = readYoungCells(planting);
    const found = new Set<number>();
    for (const clearing of clearings) {
        const [fromColumn, toColumn, fromRow, toRow] = readClearingCells(
            clearing,
            youngCellMetres,
        );
        const single = [clearing];
        for (let column = fromColumn; column <= toColumn; column++) {
            const rows = cells.get(column);
            if (!rows) continue;
            for (let row = fromRow; row <= toRow; row++)
                for (const index of rows.get(row) ?? []) {
                    const tree = planting.trees[index];
                    if (isInClearing(tree.x, tree.z, single)) found.add(index);
                }
        }
    }
    return [...found].sort((a, b) => a - b);
}

/** Leaves the stand trees at `felled` and the young trees on `clearings`
 *  out of the canopy and puts back those no longer out: the mirrored
 *  crowns at once, and the texels over each crown that changed written
 *  again, or queued for `bakeQueuedCones` where `isPaced`. Answers the
 *  rectangles of texels it wrote. */
function setFelledCones(
    felled: readonly FelledTree[],
    clearings: readonly Clearing[] = [],
    isPaced = false,
) {
    const written: CellRect[] = [];
    const planting = keptPlanting;
    if (!planting) return written;
    const now = new Set<number>();
    for (const tree of felled) {
        const index = findStandCone(planting, tree);
        if (index !== null) now.add(index);
    }
    //  The young growth a home's land cleared, in the planting's order.
    for (const index of listClearedYoung(planting, clearings)) now.add(index);
    const changed = [
        ...[...now].filter((index) => !felledCones.has(index)),
        ...[...felledCones].filter((index) => !now.has(index)),
    ];
    if (changed.length === 0) return written;
    felledCones = now;
    const isOut = new Uint8Array(plantedCrowns.length);
    for (const index of now) isOut[index] = 1;
    canopyCrowns.length = 0;
    for (let index = 0; index < plantedCrowns.length; index++)
        if (isOut[index] === 0) canopyCrowns.push(plantedCrowns[index]);
    if (isPaced) {
        for (const index of changed) queuedCones.add(index);
        return written;
    }
    for (const index of changed) {
        const rect = rebakeCone(planting, index);
        if (rect) written.push(rect);
    }
    return written;
}

/** Leaves the trees at `felled` out of a canopy already written, and
 *  queues the cones that changed for `bakeQueuedCones`, which hands the
 *  renderer their texels as update ranges, unless a whole upload still to
 *  come carries them, which takes them written at once. */
function setFelledCanopyTexels(
    felled: readonly FelledTree[],
    clearings: readonly Clearing[] = [],
) {
    //  Paced past a whole write's upload: a planting's land changes a
    //  cone for each young crown on it, 5 ms of its frame on the reference
    //  desktop when written at once.
    const written = setFelledCones(felled, clearings, !isWholeUploadPending);
    if (!isWholeUploadPending) return;
    //  A new version, so the engine's readers hear the felled texels as
    //  part of the whole write.
    if (written.length > 0) canopyTexture.needsUpdate = true;
}

/** Writes again the texels over up to `maxCones` of the queued cones, the
 *  earliest first, and hands the renderer each as update ranges, or as part
 *  of a whole upload still to come. */
function bakeQueuedCones(maxCones: number) {
    const planting = keptPlanting;
    if (!planting) return;
    let baked = 0;
    for (const index of queuedCones) {
        if (baked >= maxCones) return;
        queuedCones.delete(index);
        baked++;
        const rect = rebakeCone(planting, index);
        if (!rect) continue;
        if (isWholeUploadPending) canopyTexture.needsUpdate = true;
        else addTexelRanges(rect);
    }
}

/** What the scene hands its Landscape: the crowns' cover the dressing
 *  planted, over the whole map. */
const options = {
    texture: canopyTexture,
    size: [grid.size, grid.size] as [number, number],
    //  Twice the engine's 0.06 of pass nineteen: the light now falls off
    //  with depth under the canopy's top, so a grove's floor takes it while
    //  a crown's sunlit top keeps its own shading.
    //  Near four times that, the canopy's own grey-green, so the
    //  stand's floor at noon reads as deep shade under the crowns rather
    //  than a black pit.
    intensity: 0.3,
    color: "#d8dcc8",
    //  From 60 m, where the cached shadow hands over to the far map at
    //  every level, the floor, trunks and characters under the far crowns
    //  take the canopy's shade, and the floor a dark green between them,
    //  so the Deep's far slope reads as one stand rather than poles over
    //  lit ground.
    farShade: { near: 60, far: 160, floorColor: "#1c271c" },
    //  The crowns the dressing lists, so the lake mirrors the near bank's
    //  crowns dark on their trunks once the sea reads them.
    crowns: canopyCrowns,
};

fillForestCanopy({
    options,
    write: writeCanopy,
    install: installCanopy,
    setFelled: setFelledCanopyTexels,
    bakeQueued: bakeQueuedCones,
});
