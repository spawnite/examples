import {
    cosine,
    hashNumbers,
    measureLength,
    sine,
} from "@spawnite/engine/core";
import {
    granite,
    isUnderWater,
    type BiomeGround,
    type GranitePiece,
    type StandTree,
} from "../forest/biome";
import { readGraniteRadius } from "../forest/granite";
import { readStandModel } from "../forest/standTrees";
import { forestEdge } from "../maps/forestEdgeBiome";
import {
    readValleyRoadDistance,
    roadClearance,
    roadHalfWidth,
} from "../lantern/land";
import { reservationRadius } from "../lantern/land";
import {
    designValley,
    isClearOfRoundBorder,
    type Valley,
} from "../lantern/valley";
import { isInLandmarkCut } from "../landmarks/sites";
import { Band, readValleyBand, listDeepSites } from "./bands";

//  The stones by new homes and the ore outcrops. The flat floor round the
//  Pine holds almost no granite, so these lone boulders, now and then two
//  or three together, stand from the plaza's edge to the line, and past
//  the line one boulder a cell where its cell holds ore. Ore stands at one
//  rate through the whole valley and at twice it in the Deep, on the first stone of a share of the lattice's
//  cells; every other stone, like the forest's granite, is scenery. The
//  dressing draws and solidifies each as it does the granite, and the
//  gathering makes each ore stone an outcrop, so a boulder and its
//  outcrop never part.

/** The stones' rule. A lattice of `step` metres over the map, from where
 *  a home's lantern first stands past the plaza: each cell holds one
 *  stone, none for an `emptyShare` of them, and inside the line a group
 *  of two or three for a `groupShare`. A stone stands anywhere inside its
 *  cell's middle `jitter` share, its place drawn again up to `tries`
 *  times where the first is kept clear. Past the line a cell holds its
 *  outcrop alone, or nothing. */
export const homeStones = {
    step: 50,
    jitter: 0.8,
    tries: 8,
    emptyShare: 0.08,
    groupShare: 0.2,
    /** The boulders' scale, under the granite's own 1.6 to 4: stones a
     *  player walks round inside a 4 m room. */
    scale: { min: 0.5, max: 0.8 },
    /** The widest stone's reach from its middle, at the widest model. */
    widest: 1.4,
    /** Rise over run past which no stone stands: the valley floor's. */
    steepest: 0.35,
    /** Metres kept between a stone's reach and a trunk's foot. */
    gap: 1,
    /** Metres a group's stone stands past the first's reach and its own. */
    groupGap: 1.2,
    seed: 14_590,
};

/** The share of the lattice's cells, of those not left empty, whose first
 *  stone is an ore outcrop: inside the line, and past it twice that, so
 *  about one outcrop every 6,000 m² of the valley and every 3,000 m² of
 *  the Deep. Guesses the economy run reads. */
export const outcropShares = { inside: 0.45, past: 0.9 };

/** A stone: a granite piece, the cell of the lattice it stands in, and
 *  whether it is an ore outcrop. */
export interface HomeStone extends GranitePiece {
    cell: readonly [column: number, row: number];
    isOre: boolean;
}

/** Whether `stone` stands as an ore rock and not as granite: an ore stone
 *  clear of a round map's border reserve, which the gathering makes an
 *  outcrop and the dressing leaves out, so one place never stands both. */
export function isOutcropStone(
    stone: Pick<HomeStone, "isOre" | "x" | "z">,
    valley: Valley,
) {
    return stone.isOre && isClearOfRoundBorder(valley, stone.x, stone.z);
}

/** Metres a stone keeps from a Deep node's place: its trunk's foot
 *  and a step round it. */
const deepNodeGap = 1.5;

/** Metres a stone reaches from its middle, at the widest granite model:
 *  what it keeps clear of a trunk, a road and another stone. */
export function readStoneRadius(stone: Pick<GranitePiece, "scale">) {
    return granite.reachPerScale * stone.scale;
}

/** Metres a side of the cells the granite is indexed by, and the trunks
 *  and the Deep's nodes: a cell near the widest reach, so a check reads
 *  its own cell and its neighbours. */
const graniteCell = 24;
const trunkCell = 8;

/** A footprint: where a piece stands and its radius. */
export interface Footprint {
    x: number;
    z: number;
    radius: number;
}

/** Footprints by square cell of `size` metres a side, with the widest
 *  footprint's radius, which sets how many cells a check searches. */
export interface FootprintIndex {
    size: number;
    cells: Map<string, Footprint[]>;
    widest: number;
}

/** Whether `x`, `z` and `radius` make a place and a reach: finite, the
 *  radius 0 or more. */
const isRealReach = (x: number, z: number, radius: number) =>
    Number.isFinite(x) &&
    Number.isFinite(z) &&
    Number.isFinite(radius) &&
    radius >= 0;

/** The most cells a check searches each way. A search spans the widest
 *  reach in cells, so a cell far narrower than its footprints would search
 *  without end; the map's own indexes search 1. */
const maxSpan = 64;

/** Puts `footprint` in its cell of `index`. */
export function addFootprint(index: FootprintIndex, footprint: Footprint) {
    if (!isRealReach(footprint.x, footprint.z, footprint.radius))
        throw new RangeError(
            `A footprint needs a finite place and a radius of 0 or more, not ${footprint.x}, ${footprint.z} at ${footprint.radius}.`,
        );
    const key = `${Math.floor(footprint.x / index.size)},${Math.floor(footprint.z / index.size)}`;
    const cell = index.cells.get(key) ?? [];
    cell.push(footprint);
    index.cells.set(key, cell);
    index.widest = Math.max(index.widest, footprint.radius);
}

/** `footprints` by cell of `size` metres. */
export function indexFootprints(
    footprints: readonly Footprint[],
    size: number,
): FootprintIndex {
    //  A search spans the widest reach in cells, so a size of no width
    //  would search without end.
    if (!(Number.isFinite(size) && size > 0))
        throw new RangeError(
            `A footprint index needs a cell size over 0, not ${size}.`,
        );
    const index: FootprintIndex = { size, cells: new Map(), widest: 0 };
    for (const footprint of footprints) addFootprint(index, footprint);
    return index;
}

/** Whether a stone of `radius` at `x`, `z` keeps `homeStones.gap` from
 *  every footprint `index` holds near it. */
export function isClearOfFootprints(
    index: FootprintIndex,
    x: number,
    z: number,
    radius: number,
): boolean {
    if (!isRealReach(x, z, radius))
        throw new RangeError(
            `A stone needs a finite place and a radius of 0 or more, not ${x}, ${z} at ${radius}.`,
        );
    const column = Math.floor(x / index.size);
    const row = Math.floor(z / index.size);
    //  The cells any footprint that could touch the stone stands in.
    const span = Math.ceil(
        (index.widest + radius + homeStones.gap) / index.size,
    );
    if (!(span <= maxSpan))
        throw new RangeError(
            `A footprint index of ${index.size} m cells would search ${span} cells each way, past ${maxSpan}: use cells nearer its footprints' reach.`,
        );
    for (let dx = -span; dx <= span; dx++)
        for (let dz = -span; dz <= span; dz++)
            for (const piece of index.cells.get(`${column + dx},${row + dz}`) ??
                [])
                if (
                    measureLength(piece.x - x, piece.z - z) <=
                    piece.radius + radius + homeStones.gap
                )
                    return false;
    return true;
}

/** The forest's granite and its faces' ledges, each with its footprint's
 *  radius, as the dressing stands them over the map. */
export function indexGranite(ground: BiomeGround) {
    const reach = ground.half * Math.SQRT2;
    return indexFootprints(
        [
            ...forestEdge.listGranite(ground, reach),
            ...forestEdge.listGraniteLedges(ground, reach),
        ].map((piece) => ({
            x: piece.x,
            z: piece.z,
            radius: readGraniteRadius(piece),
        })),
        graniteCell,
    );
}

/** Each trunk of `stand` and each Deep node's place, its foot's radius. */
function indexTrunks(
    stand: readonly StandTree[],
    half: number,
    valley: Valley,
) {
    return indexFootprints(
        [
            ...listDeepSites(
                half,
                (x, z) => readValleyBand(valley, x, z) !== Band.Fourth,
                valley,
            ).map((site) => ({
                x: site.x,
                z: site.z,
                radius: deepNodeGap,
            })),
            ...stand.map((tree) => ({
                x: tree.x,
                z: tree.z,
                radius: readStandModel(tree).radius,
            })),
        ],
        trunkCell,
    );
}

/** The stones by new homes and the ore outcrops on `ground`, round
 *  `valley`'s Pine, clear of `stand`'s trunks and the Deep's nodes: the
 *  same list on the room and every page, from the map alone. `stand` is
 *  the forest's stand as `listStand` gives it over the map, whatever a
 *  reader keeps of it. */
export function listHomeStones(
    ground: BiomeGround,
    sea: number,
    valley: Valley,
    stand: readonly StandTree[],
): HomeStone[] {
    const trunks = indexTrunks(stand, ground.half, valley);
    const boulders = indexGranite(ground);
    const lineRadius = designValley.lineRadius * valley.scale;
    const { step } = homeStones;
    const stones: HomeStone[] = [];
    //  Each stone kept by its lattice cell, so a stone is kept from the
    //  stones of its own cell and its neighbours alone.
    const placed = indexFootprints([], step);
    const isClear = (
        x: number,
        z: number,
        radius: number,
        isPastLine: boolean,
    ) => {
        if (Math.abs(x) >= ground.half - 1 || Math.abs(z) >= ground.half - 1)
            return false;
        const away = measureLength(x - valley.pine.x, z - valley.pine.z);
        if (away - radius < valley.plazaRadius + reservationRadius)
            return false;
        //  Wholly on its own side of the line.
        if (
            isPastLine
                ? away - radius <= lineRadius
                : away + radius > lineRadius
        )
            return false;
        if (
            readValleyRoadDistance(valley, x, z) - radius <
            roadHalfWidth + roadClearance
        )
            return false;
        if (
            forestEdge.readTrackDistance(x, z) - radius <
            granite.trackClearance
        )
            return false;
        if (forestEdge.readClearing(x, z) >= 0.2) return false;
        if (isInLandmarkCut(x, z)) return false;
        if (isUnderWater(ground.readHeight(x, z), sea)) return false;
        if (ground.readSlope(x, z) > homeStones.steepest) return false;
        if (!isClearOfFootprints(trunks, x, z, radius)) return false;
        if (!isClearOfFootprints(boulders, x, z, radius)) return false;
        if (!isClearOfFootprints(placed, x, z, radius)) return false;
        return true;
    };
    const keep = (stone: HomeStone) => {
        stones.push(stone);
        addFootprint(placed, {
            x: stone.x,
            z: stone.z,
            radius: readStoneRadius(stone),
        });
    };
    const cells = Math.ceil(ground.half / step);
    for (let column = -cells; column < cells; column++)
        for (let row = -cells; row < cells; row++) {
            const draw = (index: number) =>
                hashNumbers(column, row, homeStones.seed + index);
            const share = draw(0);
            if (share < homeStones.emptyShare) continue;
            const middle = measureLength(
                (column + 0.5) * step - valley.pine.x,
                (row + 0.5) * step - valley.pine.z,
            );
            const isPastLine = middle > lineRadius;
            const isOre =
                draw(50) <
                (isPastLine ? outcropShares.past : outcropShares.inside);
            //  Past the line, a cell with no ore holds nothing.
            if (isPastLine && !isOre) continue;
            const count =
                !isPastLine &&
                share < homeStones.emptyShare + homeStones.groupShare
                    ? 2 + Math.floor(draw(1) * 2)
                    : 1;
            const scaleOf = (index: number) =>
                homeStones.scale.min +
                (homeStones.scale.max - homeStones.scale.min) *
                    draw(30 + index);
            //  The group's first stone, somewhere in the cell's middle.
            let first: HomeStone | undefined;
            for (
                let attempt = 0;
                attempt < homeStones.tries && !first;
                attempt++
            ) {
                const x =
                    (column +
                        0.5 +
                        (draw(2 + attempt * 2) - 0.5) * homeStones.jitter) *
                    step;
                const z =
                    (row +
                        0.5 +
                        (draw(3 + attempt * 2) - 0.5) * homeStones.jitter) *
                    step;
                const scale = scaleOf(0);
                if (!isClear(x, z, granite.reachPerScale * scale, isPastLine))
                    continue;
                first = {
                    x,
                    z,
                    scale,
                    pick: draw(40),
                    isFace: false,
                    cell: [column, row],
                    isOre,
                };
            }
            if (!first) continue;
            keep(first);
            //  The rest round it, each a walk from the first, scenery.
            for (let index = 1; index < count; index++) {
                const scale = scaleOf(index);
                const out =
                    readStoneRadius(first) +
                    granite.reachPerScale * scale +
                    homeStones.groupGap +
                    1.5 * draw(20 + index);
                const angle = draw(10 + index) * Math.PI * 2;
                const x = first.x + cosine(angle) * out;
                const z = first.z + sine(angle) * out;
                if (!isClear(x, z, granite.reachPerScale * scale, false))
                    continue;
                keep({
                    x,
                    z,
                    scale,
                    pick: draw(40 + index),
                    isFace: false,
                    cell: [column, row],
                    isOre: false,
                });
            }
        }
    return stones;
}
