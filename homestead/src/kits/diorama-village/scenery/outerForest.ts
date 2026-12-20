import { measureLength, createSeededRandom } from "@spawnite/engine";
import { MathUtils } from "three";
import { LeafColor, TreeSpecies } from "../objects/tree";
import {
    MapSide,
    outerGroundProportions,
    readFractalNoise,
    turnFromRidge,
    turnToRidge,
} from "./outerGround";

const { smoothstep, clamp } = MathUtils;

/** What the forest past a map `width` by `depth`, centred on the origin,
 *  is rolled from. */
export interface OuterForestOptions {
    width: number;
    depth: number;
    seed: number;
    /** The side the ridge rises behind; the forest's regions turn with
     *  it. @defaultValue `MapSide.North` */
    ridge?: MapSide;
    /** Metres kept clear past the edge opposite the ridge, the camera's
     *  side. @defaultValue 5 */
    frontGap?: number;
    /** Metres the ground reaches past each edge: no tree stands past
     *  it. @defaultValue 170 */
    reach?: number;
    /** Points the forest keeps clear of, each by its own metres, such as
     *  the map's trees near its edge and trees placed by hand. */
    clearOf?: readonly { x: number; z: number; radius: number }[];
}

/** One tree of the forest, in the map's metres. */
export interface ForestTree {
    x: number;
    z: number;
    species: TreeSpecies;
    leaves: LeafColor;
    height: number;
    seed: number;
    /** The side it stands past: the forest merges by side, so the camera's
     *  frustum drops a whole side at once. */
    side: MapSide;
}

//  Luminati's border forest, its numbers rebuilt (slice 3's notes): 5,200
//  candidates over the map and 34 m past each side, 44 m behind and 20 m
//  in front, kept by a blob noise and a pull toward the map, thinned to
//  15% from 24 to 34 m out, each claiming 0.95 to 1.5 m, so neighbours
//  stand 1.9 to 3 m apart. Unity's and Unreal's foliage painters place by
//  a brush and a density; this places by rule, so every map gets one.
export const outerForestProportions = {
    //  Emberfall's 5,200 over its 116 by 104.4 m domain.
    candidatesPerSquareMetre: 0.4294,
    sides: 34,
    behind: 44,
    before: 20.4,
    clearOfEdge: 0.6,
    blob: { frequency: 0.075, offset: [11, -4], floor: 0.42, gain: 2.6 },
    near: { from: 4, to: 30, behind: 0.35, before: 0.75 },
    thinning: { from: 24, to: 34, share: 0.85 },
    claim: [0.95, 1.5],
    cell: 1.35,
    pineStand: { frequency: 0.09, above: 0.55 },
    heights: { pine: 5.8, other: 5.2, scale: [0.85, 1.35] },
};

/** A kind by its region, as [species, leaves, share] rolled in order. */
type KindShares = readonly [TreeSpecies, LeafColor, number][];
const { Oak, Birch, Pine } = TreeSpecies;
const { Green, Autumn } = LeafColor;
const northKinds: KindShares = [
    [Pine, Green, 0.5],
    [Oak, Green, 0.32],
    [Birch, Green, 0.18],
];
const groveKinds: KindShares = [
    [Oak, Autumn, 0.3],
    [Oak, Green, 0.4],
    [Pine, Green, 0.14],
    [Birch, Green, 0.16],
];
const standKinds: KindShares = [
    [Pine, Green, 0.6],
    [Oak, Green, 0.4],
];
const otherKinds: KindShares = [
    [Oak, Green, 0.62],
    [Pine, Green, 0.2],
    [Birch, Green, 0.11],
    [Oak, Autumn, 0.07],
];

function pickKind(kinds: KindShares, roll: number) {
    let sum = 0;
    for (const [species, leaves, share] of kinds) {
        sum += share;
        if (roll < sum) return { species, leaves };
    }
    const [species, leaves] = kinds[kinds.length - 1];
    return { species, leaves };
}

/** The side of a map `width` by `depth` a point past it stands past. */
export function findMapSide(
    { width, depth }: Pick<OuterForestOptions, "width" | "depth">,
    { x, z }: { x: number; z: number },
) {
    return z < -depth / 2
        ? MapSide.North
        : z > depth / 2
          ? MapSide.South
          : x < 0
            ? MapSide.West
            : MapSide.East;
}

/** The forest past the map's edges, every tree with its kind, its height,
 *  its seed and its side. */
export function measureOuterForest(options: OuterForestOptions): ForestTree[] {
    const {
        seed,
        ridge,
        frontGap = 5,
        reach: groundReach = outerGroundProportions.reach,
        clearOf = [],
    } = options;
    const proportions = outerForestProportions;
    //  Rolled in the ridge's frame, the ridge to the north.
    const { width, depth } = turnToRidge(options, { x: 0, z: 0 });
    const halfWidth = width / 2;
    const halfDepth = depth / 2;
    const random = createSeededRandom(seed);
    //  Each kept tree by its spacing cell, with the radius it claims.
    const cells = new Map<string, { x: number; z: number; claim: number }[]>();
    const keyOf = (column: number, row: number) => `${column}:${row}`;
    const claimAt = (x: number, z: number, claim: number) => {
        const key = keyOf(
            Math.floor(x / proportions.cell),
            Math.floor(z / proportions.cell),
        );
        cells.set(key, [...(cells.get(key) ?? []), { x, z, claim }]);
    };
    //  A reservation claims its whole radius; a tree's own claim then only
    //  needs to keep off it.
    for (const { x, z, radius } of clearOf) {
        const turned = turnToRidge(options, { x, z });
        claimAt(turned.x, turned.z, radius);
    }
    const reach = Math.max(
        proportions.cell * 2,
        ...clearOf.map(({ radius }) => radius + proportions.claim[1]),
    );
    const searchCells = Math.ceil(reach / proportions.cell);
    const candidates = Math.round(
        proportions.candidatesPerSquareMetre *
            (width + proportions.sides * 2) *
            (depth + proportions.behind + proportions.before),
    );
    const trees: ForestTree[] = [];
    for (let candidate = 0; candidate < candidates; candidate += 1) {
        const x = MathUtils.lerp(
            -halfWidth - proportions.sides,
            halfWidth + proportions.sides,
            random(),
        );
        const z = MathUtils.lerp(
            -halfDepth - proportions.behind,
            halfDepth + proportions.before,
            random(),
        );
        const keep = random();
        const claim = MathUtils.lerp(
            proportions.claim[0],
            proportions.claim[1],
            random(),
        );
        const kindRoll = random();
        const heightRoll = random();
        const past = measureLength(
            Math.max(Math.abs(x) - halfWidth, 0),
            Math.max(Math.abs(z) - halfDepth, 0),
        );
        if (past < proportions.clearOfEdge) continue;
        if (
            Math.abs(x) > halfWidth + groundReach ||
            Math.abs(z) > halfDepth + groundReach
        )
            continue;
        if (z > halfDepth && z < halfDepth + frontGap) continue;
        const { blob, near, thinning } = proportions;
        const blobValue = readFractalNoise(
            x * blob.frequency + blob.offset[0],
            z * blob.frequency + blob.offset[1],
            { octaves: 3, seed },
        );
        const pull =
            (1 - smoothstep(past, near.from, near.to)) *
            (z < -halfDepth ? near.behind : near.before);
        const chance =
            clamp((blobValue - blob.floor) * blob.gain + pull, 0, 1) *
            (1 - thinning.share * smoothstep(past, thinning.from, thinning.to));
        if (keep >= chance) continue;
        const column = Math.floor(x / proportions.cell);
        const row = Math.floor(z / proportions.cell);
        let isCrowded = false;
        for (
            let stepX = -searchCells;
            stepX <= searchCells && !isCrowded;
            stepX += 1
        )
            for (
                let stepZ = -searchCells;
                stepZ <= searchCells && !isCrowded;
                stepZ += 1
            )
                isCrowded = (
                    cells.get(keyOf(column + stepX, row + stepZ)) ?? []
                ).some(
                    (other) =>
                        measureLength(other.x - x, other.z - z) <
                        other.claim + claim,
                );
        if (isCrowded) continue;
        claimAt(x, z, claim);
        //  Luminati's regions, in its own frame: its map runs from 0 to
        //  its width and depth, north up.
        const fromWest = x + halfWidth;
        const fromNorth = z + halfDepth;
        const isStand =
            readFractalNoise(
                x * proportions.pineStand.frequency,
                z * proportions.pineStand.frequency,
                { octaves: 2, seed: seed + 82 },
            ) > proportions.pineStand.above;
        const kinds =
            fromNorth < 6
                ? northKinds
                : fromWest > 0.72 * width && fromNorth > 8
                  ? groveKinds
                  : isStand
                    ? standKinds
                    : otherKinds;
        const { species, leaves } = pickKind(kinds, kindRoll);
        const { heights } = proportions;
        const placed = turnFromRidge(ridge, { x, z });
        trees.push({
            ...placed,
            species,
            leaves,
            height:
                Math.round(
                    (species === Pine ? heights.pine : heights.other) *
                        MathUtils.lerp(
                            heights.scale[0],
                            heights.scale[1],
                            heightRoll,
                        ) *
                        10,
                ) / 10,
            seed: Math.floor(keep * 1_000_000),
            side: findMapSide(options, placed),
        });
    }
    return trees;
}
