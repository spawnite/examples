import { isInLandmarkCut } from "../landmarks/sites";
import {
    graniteHeights,
    graniteModels,
    graniteRadii,
    graniteSink,
    homeStoneSink,
    placeGranite,
    type GraniteGround,
} from "./granite";
import { MathUtils, Quaternion } from "three";
import type {
    InstancePlacement,
    DeepReadonly,
    HeightfieldSurface,
} from "@spawnite/engine";
import {
    cosine,
    createSeededRandom,
    hashNumbers,
    sine,
} from "@spawnite/engine/core";
import {
    type BiomeGround,
    Landmark,
    regeneration,
    oldGrowthWiden,
    sampleNoise,
    type GranitePiece,
    type SolidTrunk,
    type StandTree,
    type LandmarkPiece,
    isUnderWater,
} from "./biome";
import {
    isYoungClearOfTrack,
    readCrownReachShare,
    readYoungModel,
    readYoungReachShare,
    type YoungModel,
    youngModels,
} from "./youngSpruce";
import { bearing } from "./region";
import { createCanopy } from "./floorLight";
import { forestEdge, handCrowns, handTrees } from "../maps/forestEdgeBiome";
import { pineCrown } from "./pineShape";
import type { CanopySource } from "./forestCanopy";
import {
    footRadius,
    liftedCrown,
    isFullGrownTree,
    markBirchGroves,
    readBirchCrownRadius,
    readDrawnHeight,
    readSeatHeight,
    readStandModel,
    standModels,
} from "./standTrees";
import {
    Band,
    isFellableStandTree,
    isValleyDeep,
    readBand,
} from "../gathering/bands";
import {
    isOutcropStone,
    listHomeStones,
    type Footprint,
} from "../gathering/homeStones";
import { gameValley, type Valley } from "../lantern/valley";
import { isBeforeFullSmoke } from "../border/darkSteps";
import { createWalkedDistance, isClearOfWalks } from "./walks";
import models from "../models.json";
import { readLogScale, readLogSpan, type PropSpot } from "./fallenLog";

//  The forest's planting: every list of copies the dressing draws, from
//  the ground and the biome's rules, with no
//  React, so a page plants it in a worker and a room in its step.

/** A point in the spawn view as the shot's frame takes it. */
const shotFromView = (right: number, ahead: number): [number, number] => {
    const [x, z] = forestEdge.fromView(right, ahead);
    return [-x, -z];
};
/** The hand trees' crowns that stand: on the valley the clearing's hand
 *  trees fall in the Pine's plaza, a landmark's cut, which keeps their
 *  trunks out, so their crowns stay out of the canopy too. */
const standingHandCrowns = handCrowns.filter(
    ({ x, z }) => !isInLandmarkCut(x, z),
);
/** The hero pine's scale (the map inputs' `handTrees`): 0.85 of its 24
 *  m, so its trunk is a tenth of the frame's width at mid height, not a
 *  seventh, and its turn. */
const heroScale = handTrees.hero.scale;
const heroTurnRadians = (-25 * Math.PI) / 180;
/** The spawn view's two framing spruces, met at 8 to 15 m: the v2 spruce
 *  with its sprays set closer, so a crown that near reads as a full mass of
 *  shoots; the right edge's on the second valley spruce's skeleton, the
 *  left one behind the hero pine with one side fuller and long low droops.
 *  Their levels are the stand's, switched with no fade. */
export const framingRight = "spruce-framing-right-v2";
export const framingLeft = "spruce-framing-left-v2";
/** The far stand's three kinds of tree past the old growth. */
export enum FarTreeKind {
    Spruce = "spruce",
    OldSpruce = "old-spruce",
    FramingSpruce = "framing-spruce",
}
export const farTreeKinds = Object.values(FarTreeKind);
/** Young spruces, 1.2 to 3.8 m, on the v2 sprays, the short ones a fuller
 *  shape scaled down: the
 *  frame's growth between ankle grass and the 30 m crowns, up the bank
 *  behind the stump and left of the character, none in the line from the
 *  character to the lake, each crown the camera's reach off the track as
 *  the walks' rule keeps all young growth. Metres right of the spot and
 *  ahead of it, scale and turn. */
export const youngGrowth: Record<string, [number, number, number, number][]> = {
    "spruce-young-c-v2": [
        [-5.5, 9.5, 1.0, 0.4],
        [-7.0, 12.5, 1.1, 2.0],
        [10.5, 17.0, 1.0, 1.2],
        [-6.0, 7.0, 0.4, 5.5],
        [10.5, 12.2, 0.37, 0.9],
    ],
    "spruce-young-b-v2": [
        [-4.1, 10.5, 1.0, 1.0],
        [-9.0, 13.5, 0.9, 3.0],
        [-8.5, 9.0, 1.0, 0.2],
        [9.1, 7.4, 0.9, 4.4],
        [10.2, 13.8, 1.1, 2.6],
        [-7.5, 11.0, 0.58, 0.7],
        [8.1, 5.7, 0.53, 3.3],
    ],
};
/** The young spruces' heights at scale 1. */
export const youngHeights: Record<string, number> = {
    "spruce-young-b-v2": models["spruce-young-b-v2"].capsule.height,
    "spruce-young-c-v2": models["spruce-young-c-v2"].capsule.height,
};
/** The heights a landmark's young growth stands at, at scale 1, tall to
 *  short, each with the model it draws: a height with none draws a young
 *  model scaled to it, by the tree's pick. */
const landmarkYoung: { height: number; name?: YoungModel }[] = [
    { height: youngHeights["spruce-young-c-v2"], name: "spruce-young-c-v2" },
    { height: youngHeights["spruce-young-b-v2"], name: "spruce-young-b-v2" },
    { height: 1.244 },
];
/** The height of every third tree of a landmark's group at scale 1, a
 *  sapling's, which draws a young model scaled to it. */
const landmarkSaplingHeight = 1.746;
/** The small growth the planting draws, each a kind a swing refuses as too
 *  small to fell, beside the full-grown trees of `fullGrownTrees` in
 *  `standTrees.ts`, which a player fells. A kind cut from the planting
 *  leaves this list with it. */
export const smallGrowth = youngModels;
/** A kind of the planting's small growth. */
export type SmallGrowthKind = (typeof smallGrowth)[number];
/** A landmark boulder's scale: about 1 to 2.5 m high above the ground,
 *  between a stone and the outcrops' 1.6 to 4. */
const landmarkRockScale = { min: 0.7, max: 1.5 };
/** The lifted-crown old spruces' turns, by hand. */
const liftedTurns = { liftedNear: 1.1, liftedFar: 3.9 };
const liftedCrowns = (["liftedNear", "liftedFar"] as const).map(
    (name): [number, number, number, number] => {
        const { right, ahead, scale } = handTrees[name];
        return [right, ahead, scale, liftedTurns[name]];
    },
);
/** The backdrop past the map's edge: the stand's far kinds at their far
 *  level alone, from the edge out to 600 m from the spot toward the lake,
 *  where the panorama's far shore takes over. It is not walkable ground,
 *  so it is fitted to the spawn view as the panorama is: no crown rises
 *  over the lake's line. Low keeps it to `lowFar`. */
const backdrop = {
    far: 600,
    fadeFrom: 520,
    lowFar: 290,
    lowFadeFrom: 200,
    /** Degrees right of straight ahead between which it stands. */
    left: -4,
    right: 80,
    /** Its share of a full-grown height, as the far shore's trees are
     *  drawn in the panorama. */
    heightShare: 0.65,
};
/** Metres the ground keeps falling for each metre past the map's edge. */
const pastEdgeFall = 0.08;
/** The highest a tree past the map's edge stands: the valley floor's level
 *  at the edge in `forest-edge.json`. */
const pastEdgeFloor = -24;

/** The lake's window from the camera, for the backdrop alone: degrees
 *  right of the camera's view between which a backdrop crown tops out
 *  under the lake's line, `under` degrees under the eye, rising to 1.2
 *  degrees, the painted near shore's, past 220 to 320 m. */
const lakeWindow = {
    left: 4,
    right: 42,
    under: 4.5,
    farUnder: 1.2,
    farFrom: 220,
    farTo: 320,
    minShare: 0.55,
    spreadDegrees: 4,
};
/** Each far kind's height at scale 1. */
const farTreeHeights: Record<FarTreeKind, number> = {
    [FarTreeKind.Spruce]: 24,
    [FarTreeKind.OldSpruce]: 24,
    [FarTreeKind.FramingSpruce]: 24,
};
/** The camera's spawn place in the spawn view, metres right of the spot
 *  and ahead of it, and its eye over the spot's ground. */
const cameraAt: [number, number] = [0.6, -6.35];
const eyeRise = 3.3;

/** A stand trunk index, 8 m cells, to keep a placed piece off every solid
 *  trunk by `clear` metres past its bark. */
export function createTrunkIndex(trunks: SolidTrunk[]) {
    const bucket = 8;
    const cells = new Map<string, SolidTrunk[]>();
    const cellKey = (x: number, z: number) =>
        `${Math.floor(x / bucket)},${Math.floor(z / bucket)}`;
    for (const trunk of trunks) {
        const key = cellKey(trunk.x, trunk.z);
        cells.set(key, [...(cells.get(key) ?? []), trunk]);
    }
    return (x: number, z: number, clear: number) => {
        for (let dx = -1; dx <= 1; dx++)
            for (let dz = -1; dz <= 1; dz++)
                for (const trunk of cells.get(
                    cellKey(x + dx * bucket, z + dz * bucket),
                ) ?? [])
                    if (
                        Math.hypot(trunk.x - x, trunk.z - z) <
                        0.02 * trunk.height + clear
                    )
                        return false;
        return true;
    };
}
type TrunkIndex = ReturnType<typeof createTrunkIndex>;

/** Thickets of young spruce at the stand's edges, where a forest's edge
 *  regrows densest: on a `step` metre grid, where the crowns' cover is
 *  between `cover.min` and `cover.max` (under the drip line, in its light)
 *  and a `size` metre field passes `from`, four to seven young spruces of
 *  1.3 to 5 m within `reach` metres, the tallest at the middle. */
const thickets = {
    step: 9,
    cover: { min: 0.12, max: 0.6 },
    size: 30,
    from: 0.58,
    count: { min: 4, max: 7 },
    reach: 3.2,
    height: { min: 1.3, max: 5 },
    /** Metres from the spot inside which none stands, the spawn frame's
     *  slope, and from the track. */
    clearOfSpawn: 30,
    offTrack: 3.5,
    /** Rise over run past which no young spruce takes root. */
    steeperThan: 0.6,
};
export function listThickets(
    ground: BiomeGround,
    readCanopy: (x: number, z: number) => number,
    isClear: TrunkIndex,
) {
    const trees: { x: number; z: number; height: number; pick: number }[] = [];
    const cells = Math.floor((ground.half - 2) / thickets.step);
    for (let column = -cells; column < cells; column++)
        for (let row = -cells; row < cells; row++) {
            const draw = (salt: number) =>
                hashNumbers(column, row, 4711 + salt);
            const x = (column + draw(1)) * thickets.step;
            const z = (row + draw(2)) * thickets.step;
            const cover = readCanopy(x, z);
            if (cover < thickets.cover.min || cover > thickets.cover.max)
                continue;
            if (sampleNoise(x + 907, z - 211, thickets.size) < thickets.from)
                continue;
            if (Math.hypot(x, z) < thickets.clearOfSpawn) continue;
            if (forestEdge.readClearing(x, z) > 0.1) continue;
            if (forestEdge.readCut(x, z) > 0.3) continue;
            if (forestEdge.readTrackDistance(x, z) < thickets.offTrack)
                continue;
            if (ground.readSlope(x, z) > thickets.steeperThan) continue;
            const count =
                thickets.count.min +
                Math.floor(
                    draw(3) * (thickets.count.max - thickets.count.min + 1),
                );
            for (let index = 0; index < count; index++) {
                const angle = draw(10 + index) * Math.PI * 2;
                const out = thickets.reach * Math.sqrt(draw(20 + index));
                const treeX = x + Math.cos(angle) * out;
                const treeZ = z + Math.sin(angle) * out;
                //  Each tree on ground the thicket's own middle passed.
                if (!isClear(treeX, treeZ, 0.6)) continue;
                if (ground.readSlope(treeX, treeZ) > thickets.steeperThan)
                    continue;
                if (forestEdge.readClearing(treeX, treeZ) > 0.1) continue;
                const fromTrack = forestEdge.readTrackDistance(treeX, treeZ);
                if (fromTrack < thickets.offTrack) continue;
                //  Tallest at the middle, shorter to the thicket's rim.
                const middle = 1 - out / thickets.reach;
                const height = MathUtils.lerp(
                    thickets.height.min,
                    thickets.height.max,
                    0.35 * draw(30 + index) + 0.65 * middle * draw(40 + index),
                );
                if (!isYoungClearOfTrack(fromTrack, height)) continue;
                trees.push({
                    x: treeX,
                    z: treeZ,
                    height,
                    pick: draw(50 + index),
                });
            }
        }
    return trees;
}

/** Groups of granite or fallen logs that break up a walk through the woods. */
const walkLandmarks = {
    step: 110,
    clearOfSpawn: 45,
    offTrack: 8,
    flatterThan: 0.35,
};

enum WalkPiece {
    Rock = "rock",
    Log = "log",
}

interface WalkRock extends PropSpot {
    kind: WalkPiece.Rock;
    model: number;
    scale: number;
}

interface WalkLog extends PropSpot {
    kind: WalkPiece.Log;
    scale: number;
}

interface WalkLogOptions {
    reach: number;
    yaw: number;
    scale: number;
}

function listWalkLandmarks(ground: BiomeGround, isClear: TrunkIndex) {
    const pieces: (WalkRock | WalkLog)[] = [];
    const cells = Math.ceil(ground.half / walkLandmarks.step);
    for (let column = -cells; column < cells; column++)
        for (let row = -cells; row < cells; row++) {
            const draw = (salt: number) =>
                hashNumbers(column, row, 8231 + salt);
            const x = (column + 0.2 + 0.6 * draw(1)) * walkLandmarks.step;
            const z = (row + 0.2 + 0.6 * draw(2)) * walkLandmarks.step;
            if (
                Math.abs(x) > ground.half - 12 ||
                Math.abs(z) > ground.half - 12
            )
                continue;
            if (Math.hypot(x, z) < walkLandmarks.clearOfSpawn) continue;
            if (forestEdge.readClearing(x, z) > 0.1) continue;
            if (forestEdge.readCut(x, z) > 0.2) continue;
            if (forestEdge.readTrackDistance(x, z) < walkLandmarks.offTrack)
                continue;
            if (ground.readSlope(x, z) > walkLandmarks.flatterThan) continue;
            const yaw = draw(3) * 360;
            const kind = Math.floor(draw(4) * 3);
            const group: (WalkRock | WalkLog)[] = [];
            const around = (index: number, reach: number) => {
                const angle = draw(60 + index) * Math.PI * 2;
                const out =
                    index === 0 ? 0 : reach * (0.5 + 0.5 * draw(70 + index));
                return [
                    x + Math.cos(angle) * out,
                    z + Math.sin(angle) * out,
                ] as const;
            };
            const addRock = (index: number, reach: number, scale: number) => {
                const [rockX, rockZ] = around(index, reach);
                const model = Math.floor(
                    draw(80 + index) * graniteModels.length,
                );
                if (isClear(rockX, rockZ, graniteRadii[model] * scale + 0.3))
                    group.push({
                        kind: WalkPiece.Rock,
                        model,
                        x: rockX,
                        z: rockZ,
                        yaw: draw(90 + index) * 360,
                        scale,
                    });
            };
            const addLog = (
                index: number,
                { reach, yaw, scale }: WalkLogOptions,
            ) => {
                const [logX, logZ] = around(index, reach);
                const { turn, from, to } = readLogSpan(
                    { x: logX, z: logZ, yaw },
                    scale,
                );
                const segments = Math.ceil((to - from) / 0.5);
                for (let step = 0; step <= segments; step++) {
                    const along = MathUtils.lerp(from, to, step / segments);
                    const alongX = logX + Math.cos(turn) * along;
                    const alongZ = logZ - Math.sin(turn) * along;
                    if (!isClear(alongX, alongZ, 0.4)) return;
                    if (
                        ground.readSlope(alongX, alongZ) >
                        walkLandmarks.flatterThan
                    )
                        return;
                }
                group.push({
                    kind: WalkPiece.Log,
                    x: logX,
                    z: logZ,
                    yaw,
                    scale,
                });
            };
            if (kind === 0) {
                //  A tor: one large boulder and three or four round it.
                addRock(0, 0, MathUtils.lerp(2, 2.6, draw(5)));
                const more = 3 + Math.floor(draw(6) * 2);
                for (let index = 1; index <= more; index++)
                    addRock(
                        index,
                        4.5,
                        MathUtils.lerp(0.8, 1.6, draw(110 + index)),
                    );
            } else if (kind === 1) {
                const count = 2 + Math.floor(draw(6) * 2);
                for (let index = 0; index < count; index++)
                    addLog(index, {
                        reach: 3.5,
                        yaw: yaw + (draw(120 + index) - 0.5) * 50,
                        scale: MathUtils.lerp(1.05, 1.35, draw(130 + index)),
                    });
            } else {
                for (let index = 10; index < 12; index++)
                    addLog(index, {
                        reach: 5,
                        yaw: draw(140 + index) * 360,
                        scale: 1,
                    });
            }
            if (group.length >= 2) pieces.push(...group);
        }
    return pieces;
}

/** One young tree of a landmark's group: its model's name, map point,
 *  scale, turn and height in metres. */
export interface LandmarkGrowth {
    name: YoungModel;
    x: number;
    z: number;
    scale: number;
    turnRadians: number;
    height: number;
    /** Metres its crown reaches from its axis, from its model's bounds. */
    crownReach: number;
}

/** What the young growth is listed from: the ground, the stand as the
 *  dressing stands it, the canopy over that stand, and whether a map point
 *  is dry ground. */
export interface YoungGrowthOptions {
    ground: BiomeGround;
    stand: StandTree[];
    readCanopy: (x: number, z: number) => number;
    isDry: (x: number, z: number) => boolean;
}

/** Young growth and walk features, using the original spacing of the planting. */
export function listYoungGrowth({
    ground,
    stand,
    readCanopy,
    isDry,
}: YoungGrowthOptions) {
    const readWalkedDistance = createWalkedDistance({
        track: forestEdge.trackPoints,
        isDry,
        litRadius: forestEdge.options.line.radius,
    });
    const isYoungClear = (x: number, z: number, crownReach: number) =>
        isDry(x, z) && isClearOfWalks(readWalkedDistance(x, z), crownReach);
    const readYoungReach = (height: number) =>
        readYoungReachShare(height) * height;
    //  Keep the original clearance for regeneration sites.
    const regenerationSites = forestEdge
        .listRegeneration(ground, readCanopy)
        .filter((tree) =>
            tree.height >= regeneration.limbedFrom
                ? isDry(tree.x, tree.z)
                : isYoungClear(
                      tree.x,
                      tree.z,
                      tree.height > regeneration.youngMax
                          ? regeneration.reservedCrownShare * tree.height
                          : readYoungReach(tree.height),
                  ),
        );
    // Reserve the tall regeneration sites in the original spacing calculation.
    // The granite and young growth use that layout, and only kept trees shade the map.
    const spacing = forestEdge.listPlantingSpacing(stand, regenerationSites);
    const landmarks = forestEdge
        .listLandmarks(ground, readCanopy, spacing)
        .map((piece) => ({
            piece,
            growth:
                piece.kind === Landmark.Saplings
                    ? listLandmarkGrowth(piece).filter(
                          (tree) =>
                              isYoungClear(tree.x, tree.z, tree.crownReach) &&
                              canKeepYoungGrowth(tree),
                      )
                    : [],
        }));
    const trunks = createTrunkIndex(spacing);
    const bowlClumps = forestEdge.listBowlUnderstory(ground, stand);
    const bowlPines = bowlClumps
        .flatMap((clump) => clump.pines)
        .filter(
            (tree) =>
                isYoungClear(tree.x, tree.z, readYoungReach(tree.height)) &&
                canKeepYoungGrowth(tree),
        );
    //  The thickets stand where the stand's and the regeneration's crowns
    //  let light in under the drip line, so they read those crowns alone.
    const thicketTrees = listThickets(
        ground,
        createCanopy(
            [
                ...listCanopyCrowns([...stand, ...regenerationSites]),
                ...standingHandCrowns,
                pineCrown,
            ],
            ground.half,
        ),
        trunks,
    ).filter(
        (tree) =>
            isYoungClear(tree.x, tree.z, readYoungReach(tree.height)) &&
            canKeepYoungGrowth(tree),
    );
    return {
        regenerationTrees: regenerationSites.filter(
            (tree) =>
                tree.height <= regeneration.youngMax &&
                canKeepYoungGrowth(tree),
        ),
        trunks,
        landmarks,
        bowlClumps,
        bowlPines,
        thicketTrees,
    };
}

// Keep only growth that stays below a crouching keeper in Depth 1.
const lowGrowthHeight = 0.6;
const canKeepYoungGrowth = ({
    x,
    z,
    height,
}: {
    x: number;
    z: number;
    height: number;
}) =>
    !isValleyDeep(x, z) ||
    (height <= lowGrowthHeight && readBand(x, z) === Band.First);

/** A sapling landmark's young growth, two to four young spruces round its
 *  middle, every third a sapling's height, each whose crown keeps off the
 *  track: the group's middle stands off it, and its reach could carry a
 *  tree onto it. */
export function listLandmarkGrowth(piece: LandmarkPiece): LandmarkGrowth[] {
    const turn = (-piece.yaw * Math.PI) / 180;
    const draw = (index: number) => (piece.pick * 7919 * index) % 1;
    const count = 2 + Math.floor(draw(3) * 3);
    const growth: LandmarkGrowth[] = [];
    for (let index = 0; index < count; index++) {
        const young =
            landmarkYoung[Math.floor(draw(index + 21) * landmarkYoung.length)];
        const angle = draw(index + 1) * Math.PI * 2;
        const out = index === 0 ? 0 : 3 * (0.4 + 0.6 * draw(index + 11));
        const x = piece.x + Math.cos(angle) * out;
        const z = piece.z + Math.sin(angle) * out;
        const isSapling = index % 3 === 1;
        const height =
            (isSapling ? landmarkSaplingHeight : young.height) *
            (0.9 + 0.4 * draw(index + 31));
        const name =
            !isSapling && young.name
                ? young.name
                : readYoungModel(height, draw(index + 41));
        const share = readCrownReachShare(name);
        if (
            !isYoungClearOfTrack(
                forestEdge.readTrackDistance(x, z),
                height,
                share,
            )
        )
            continue;
        growth.push({
            name,
            x,
            z,
            scale: height / youngHeights[name],
            turnRadians: turn + index * 1.7,
            height,
            crownReach: share * height,
        });
    }
    return growth;
}

/** What the planting hands the page's canopy write, released once written:
 *  its floor cover reads a grid over the whole map, 23 MB on the valley,
 *  which the planting would otherwise keep for the scene's life. */
interface CanopyHandoff {
    source: CanopySource | undefined;
}

/** The dressing's placements: lists of copies, and lists and records of
 *  them. */
type PlacementTree =
    | readonly InstancePlacement[]
    | readonly PlacementTree[]
    | { readonly [key: string]: PlacementTree };

const isPlacement = (
    item: InstancePlacement | PlacementTree,
): item is InstancePlacement => "position" in item;

/** The placements with each piece whose ground is under the map's lake
 *  left out, read at its place as the gathering's sites read theirs, so
 *  the valley's water holds no trees, rocks or plants. */
function keepAboveWater<Tree extends PlacementTree>(
    isDry: (x: number, z: number) => boolean,
    tree: Tree,
): Tree {
    const kept = Array.isArray(tree)
        ? (tree as readonly (InstancePlacement | PlacementTree)[]).flatMap<
              InstancePlacement | PlacementTree
          >((item) =>
              isPlacement(item)
                  ? isDry(item.position[0], item.position[2])
                      ? [item]
                      : []
                  : [keepAboveWater(isDry, item)],
          )
        : Object.fromEntries(
              Object.entries(tree).map(([key, value]) => [
                  key,
                  keepAboveWater(isDry, value as PlacementTree),
              ]),
          );
    //  The same shape as it came, with fewer copies in its lists.
    return kept as unknown as Tree;
}

/** The ground the planting reads on `surface`, and where its copies may
 *  stand: out of the lake and out of a landmark's cut. The page's canopy
 *  reads the same two. */
export function readPlantingGround(surface: DeepReadonly<HeightfieldSurface>) {
    const ground: BiomeGround = {
        readHeight: (x, z) => surface.readHeightAt({ x, z }),
        readSlope: (x, z) => surface.readSlopeAt({ x, z }),
        half: surface.size / 2,
    };
    //  None in the lake, before the canopy reads them, as the
    //  gathering's sites keep out of it, and none in a landmark's cut: its
    //  yard, its gate's side and the track to it.
    const isOpenGround = (x: number, z: number) =>
        !isUnderWater(ground.readHeight(x, z), surface.sea) &&
        !isInLandmarkCut(x, z);
    return { ground, isOpenGround };
}

/** What `plantForest` plants: every list a quality level does not change,
 *  the backdrop at both levels, and what the page's canopy is written
 *  from. */
export type PlantedForest = ReturnType<typeof plantForest>;

const walkableTreeSlope = Math.tan((50 * Math.PI) / 180);

function hasTreeFoothold(
    x: number,
    z: number,
    radius: number,
    ground: BiomeGround,
    isDry: (x: number, z: number) => boolean,
    valley: Valley,
) {
    // Check for a foothold beside the bark on the keeper's walking slope.
    const reach = radius + 0.8;
    for (let side = 0; side < 8; side++) {
        const bearing = (side * Math.PI) / 4;
        const atX = x + reach * cosine(bearing);
        const atZ = z + reach * sine(bearing);
        if (
            isBeforeFullSmoke(valley, atX, atZ) &&
            isDry(atX, atZ) &&
            ground.readSlope(atX, atZ) <= walkableTreeSlope
        )
            return true;
    }
    return false;
}

/** Whether the gathering can take the stand tree out of the dressing. */
export function canChopStandTree(
    tree: StandTree,
    ground: BiomeGround,
    isDry: (x: number, z: number) => boolean,
    valley: Valley = gameValley,
) {
    const { x, z } = tree;
    return (
        isFellableStandTree(tree, valley) &&
        isFullGrownTree(readStandModel(tree).name) &&
        (!isValleyDeep(x, z, valley) ||
            hasTreeFoothold(
                x,
                z,
                readStandModel(tree).collider.radius,
                ground,
                isDry,
                valley,
            ))
    );
}

function* listLandmarkRocks(piece: LandmarkPiece) {
    const turn = (-piece.yaw * Math.PI) / 180;
    const draw = (index: number) => (piece.pick * 7919 * index) % 1;
    const count = 1 + Math.floor(draw(3) * 3);
    for (let index = 0; index < count; index++) {
        const angle = draw(index + 1) * Math.PI * 2;
        const out = index === 0 ? 0 : 2.2 * (0.4 + 0.6 * draw(index + 11));
        yield {
            x: piece.x + Math.cos(angle) * out,
            z: piece.z + Math.sin(angle) * out,
            kind: Math.floor(draw(index + 21) * graniteModels.length),
            scale: MathUtils.lerp(
                landmarkRockScale.min,
                landmarkRockScale.max,
                draw(index + 31) * (index === 0 ? 1 : 0.6),
            ),
            yawRadians: turn + index * 2.1,
        };
    }
}

/** The crowns of `trees` as the canopy reads them: a grove's birch at
 *  the width it draws, every other tree as the stand's spacing reads it. */
function listCanopyCrowns(
    trees: readonly (
        | StandTree
        | {
              x: number;
              z: number;
              height: number;
              age?: number;
              isBirch?: never;
          }
    )[],
) {
    return forestEdge.listCrowns([...trees]).map((crown, index) => {
        const tree = trees[index];
        return tree.isBirch
            ? { ...crown, radius: readBirchCrownRadius(tree) }
            : crown;
    });
}

/** `stand` as the canopy's cones read it: a grove's birch at the height
 *  it draws, so the lake mirrors and the floor shades the birch itself. */
const readCanopyStand = (stand: StandTree[]) =>
    stand.map((tree) =>
        tree.isBirch ? { ...tree, height: readDrawnHeight(tree) } : tree,
    );

function readStandCanopy(stand: StandTree[], half: number) {
    return createCanopy(
        [...listCanopyCrowns(stand), ...standingHandCrowns, pineCrown],
        half,
    );
}

type RockPlacement = {
    x: number;
    z: number;
    kind: number;
    scale: number;
    yawRadians: number;
};

type LogPlacement = ReturnType<typeof readLogSpan> & { scale: number };

/** The same rocks and logs feed the scene's draws and the node spacing. */
function listDressingSolids(
    ground: BiomeGround,
    stand: StandTree[],
    { landmarks, bowlClumps, trunks }: ReturnType<typeof listYoungGrowth>,
    isDry: (x: number, z: number) => boolean,
) {
    const rocks: RockPlacement[] = [];
    const logs: LogPlacement[] = [];
    const addLog = (spot: PropSpot, scale: number) => {
        const span = readLogSpan(spot, scale);
        const { x, z, turn, from, to, halfWidth } = span;
        if (!isDry(x, z)) return;
        const axisX = Math.cos(turn);
        const axisZ = -Math.sin(turn);
        const segments = Math.ceil((to - from) / 0.5);
        const step = (to - from) / segments;
        // Cover the full collider between probes, including both ends.
        const options = { clearance: halfWidth + step / 2 };
        for (let index = 0; index <= segments; index++) {
            const along = from + index * step;
            if (isInLandmarkCut(x + axisX * along, z + axisZ * along, options))
                return;
        }
        logs.push({ ...span, scale });
    };
    for (const log of forestEdge.listFallenLogs(ground, stand))
        addLog(log, readLogScale(log.pick));
    for (const { piece } of landmarks) {
        if (isInLandmarkCut(piece.x, piece.z)) continue;
        if (piece.kind === Landmark.Rocks)
            rocks.push(...listLandmarkRocks(piece));
        else if (piece.kind === Landmark.Deadfall)
            addLog(piece, readLogScale(0.25 * piece.pick));
    }
    for (const { log } of bowlClumps)
        if (log) addLog(log, readLogScale(log.pick));
    for (const piece of listWalkLandmarks(ground, trunks)) {
        if (piece.kind === WalkPiece.Log) addLog(piece, piece.scale);
        else
            rocks.push({
                x: piece.x,
                z: piece.z,
                kind: piece.model,
                scale: piece.scale,
                yawRadians: (-piece.yaw * Math.PI) / 180,
            });
    }
    return { rocks: rocks.filter(({ x, z }) => isDry(x, z)), logs };
}

/** Solid forest dressing that new Valley harvest sites leave open. */
export function listDressingFootprints(
    ground: BiomeGround,
    stand: StandTree[],
    isDry: (x: number, z: number) => boolean,
): Footprint[] {
    const readCanopy = readStandCanopy(stand, ground.half);
    const growth = listYoungGrowth({ ground, stand, readCanopy, isDry });
    const { rocks, logs } = listDressingSolids(ground, stand, growth, isDry);
    const footprints = rocks.map(({ x, z, kind, scale }) => ({
        x,
        z,
        radius: graniteRadii[kind] * scale,
    }));
    for (const { x, z, turn, from, to, halfWidth } of logs) {
        const sections = Math.ceil(to - from);
        const section = (to - from) / sections;
        const radius = Math.hypot(section / 2, halfWidth);
        const axisX = Math.cos(turn);
        const axisZ = -Math.sin(turn);
        for (let index = 0; index < sections; index++) {
            const along = from + (index + 0.5) * section;
            footprints.push({
                x: x + axisX * along,
                z: z + axisZ * along,
                radius,
            });
        }
    }
    return footprints;
}

/** Plants the forest on `surface`: every list a quality level does not
 *  change. */
export function plantForest(surface: DeepReadonly<HeightfieldSurface>) {
    const random = createSeededRandom(7);
    const place = (
        [x, z]: [number, number],
        scale: InstancePlacement["scale"],
    ): InstancePlacement => ({
        position: [-x, surface.readHeightAt({ x: -x, z: -z }) - 0.05, -z],
        yawRadians: random() * Math.PI * 2,
        scale,
    });
    const half = surface.size / 2;
    const { ground, isOpenGround } = readPlantingGround(surface);
    //  A map point on the ground, sunk `sink` metres.
    const atMap = (
        x: number,
        z: number,
        scale: InstancePlacement["scale"],
        turn: number,
        sink = 0.05,
    ): InstancePlacement => ({
        position: [x, surface.readHeightAt({ x, z }) - sink, z],
        yawRadians: turn,
        scale,
    });
    /** The ground a boulder of the rules stands on, as `placeGranite`
     *  reads it. */
    const graniteGround: GraniteGround = {
        readHeight: (x, z) => surface.readHeightAt({ x, z }),
        readNormal: (x, z, out) => surface.readNormalAt({ x, z }, out),
    };
    /** A tree at a map point on its seat, as `seat` says, its drawn
     *  foot `radius` metres from its axis. */
    const placeTreeAtFoot = (
        x: number,
        z: number,
        scale: InstancePlacement["scale"],
        turn: number,
        radius: number,
    ): InstancePlacement => ({
        position: [
            x,
            readSeatHeight({ x, z }, radius, (atX, atZ) =>
                surface.readHeightAt({ x: atX, z: atZ }),
            ),
            z,
        ],
        yawRadians: turn,
        scale,
    });
    /** `placement`, a tree whose foot is `radius` at scale 1, moved
     *  onto its seat. */
    const seatTree = (placement: InstancePlacement, radius: number) => {
        const [x, , z] = placement.position;
        const scale = placement.scale ?? 1;
        const across = typeof scale === "number" ? scale : scale[0];
        return {
            ...placeTreeAtFoot(
                x,
                z,
                scale,
                placement.yawRadians ?? 0,
                radius * across,
            ),
            ...(placement.rotation && { rotation: placement.rotation }),
        };
    };

    //  The hero clearing, by hand. Left of the character and 6 m
    //  ahead, on the slope's rise behind the stump, so its trunk stands
    //  on the frame's left edge about a tenth of its width, as
    //  reference-2's, its root flare in view.
    const heroAt = {
        ...place(
            shotFromView(handTrees.hero.right, handTrees.hero.ahead),
            heroScale,
        ),
        yawRadians: heroTurnRadians,
    };
    //  On its seat, so its root flare dives into the slope's uphill
    //  side and stands on the ground on its downhill one.
    const hero: InstancePlacement[] = [
        seatTree(heroAt, footRadius["hero-pine"]),
    ];
    //  The clearing's two framing trees: the spruce on the left behind
    //  the hero pine, and on the right edge the broad valley spruce,
    //  whose drooping boughs frame the right edge as reference-2's do.
    const { left: leftFrame, right: rightFrame } = handTrees;
    const pines = [
        seatTree(
            place(
                shotFromView(leftFrame.right, leftFrame.ahead),
                leftFrame.scale,
            ),
            footRadius[framingLeft],
        ),
    ];
    const rightFramePlacement = [
        seatTree(
            place(
                shotFromView(rightFrame.right, rightFrame.ahead),
                rightFrame.scale,
            ),
            footRadius[framingRight],
        ),
    ];

    //  The stand, by the rules, within the map.
    const inMap = (x: number, z: number) =>
        Math.abs(x) < half - 1 && Math.abs(z) < half - 1;
    //  The same stand at every quality, since it is solid: the room
    //  stands it whole, and a page that thinned it on Low would meet a
    //  trunk it does not draw.
    const listedStand = forestEdge.listStand(ground, half * Math.SQRT2, inMap);
    //  The birch groves marked as the gathering's sites mark them, so
    //  the canopy shades each birch at its own height.
    const stand = markBirchGroves(
        listedStand.filter(
            (tree) => inMap(tree.x, tree.z) && isOpenGround(tree.x, tree.z),
        ),
        gameValley,
    );
    //  The canopy from every crown the scene draws in the map, the
    //  clearing's hand trees too, as the paint's bake reads it.
    const readCanopy = readStandCanopy(stand, half);
    //  The stand's trees by their model, as `readStandModel` chooses.
    const standTrees: Record<string, InstancePlacement[]> = Object.fromEntries(
        standModels.map((name) => [name, []]),
    );
    for (const tree of stand) {
        if (canChopStandTree(tree, ground, isOpenGround)) continue; // the gathering draws it
        const { name, yawRadians, scale, radius } = readStandModel(tree);
        standTrees[name].push(
            placeTreeAtFoot(tree.x, tree.z, scale, yawRadians, radius),
        );
    }

    //  The backdrop past the map's edge, fitted to the spawn view.
    const [cameraX, cameraZ] = shotFromView(...cameraAt);
    const eye = surface.readHeightAt({ x: -cameraX, z: -cameraZ }) + eyeRise;
    const readLakeWindowTop = (x: number, z: number, under: number) => {
        const [right, ahead] = forestEdge.toView(x, z);
        const across = right - cameraAt[0];
        const along = ahead - cameraAt[1];
        const angle = bearing(across, along);
        if (angle < lakeWindow.left || angle > lakeWindow.right)
            return Infinity;
        const distance = Math.hypot(across, along);
        const limit = Math.min(
            under,
            MathUtils.lerp(
                under,
                lakeWindow.farUnder,
                MathUtils.smoothstep(
                    distance,
                    lakeWindow.farFrom,
                    lakeWindow.farTo,
                ),
            ),
        );
        return eye - distance * Math.tan((limit * Math.PI) / 180);
    };
    const edge = half - 0.5;
    const readFarGround = (x: number, z: number) => {
        const mapX = MathUtils.clamp(x, -edge, edge);
        const mapZ = MathUtils.clamp(z, -edge, edge);
        const past = Math.hypot(x - mapX, z - mapZ);
        const ground = surface.readHeightAt({ x: mapX, z: mapZ });
        return Math.min(ground, pastEdgeFloor) - past * pastEdgeFall;
    };
    const inBackdrop = (x: number, z: number) => {
        if (inMap(x, z)) return false;
        const [right, ahead] = forestEdge.toView(x, z);
        const angle = bearing(right, ahead);
        return angle > backdrop.left && angle < backdrop.right;
    };
    //  The backdrop at a level, listed the first time a page draws that
    //  level: Low's reaches less far and thins its cohorts.
    const listFarStand = (isLow: boolean) => {
        const reach = isLow ? backdrop.lowFar : backdrop.far;
        const fadeFrom = isLow ? backdrop.lowFadeFrom : backdrop.fadeFrom;
        const farStandPlacements = Object.fromEntries(
            farTreeKinds.map((kind) => [kind, [] as InstancePlacement[]]),
        ) as Record<FarTreeKind, InstancePlacement[]>;
        for (const tree of forestEdge.listStand(
            ground,
            reach,
            inBackdrop,
            isLow ? 0.3 : 0,
        )) {
            if (!inBackdrop(tree.x, tree.z)) continue;
            const distance = Math.hypot(tree.x, tree.z);
            //  Thinner past `fadeFrom`, so the stand gives way to the
            //  painted far shore rather than ending on a line.
            if (
                (tree.pick * 7) % 1 >
                1 - 0.85 * MathUtils.smoothstep(distance, fadeFrom, reach)
            )
                continue;
            const kind =
                farTreeKinds[Math.floor(tree.pick * farTreeKinds.length)];
            const groundY = readFarGround(tree.x, tree.z);
            let size =
                (tree.height * backdrop.heightShare) / farTreeHeights[kind];
            //  Each top a further 0 to `spreadDegrees` under the line, by a
            //  hash of its place, so the tops do not make one line.
            const under =
                lakeWindow.under +
                lakeWindow.spreadDegrees * ((tree.pick * 13) % 1);
            const fit =
                (readLakeWindowTop(tree.x, tree.z, under) - groundY) /
                farTreeHeights[kind];
            if (fit < size) {
                if (fit < lakeWindow.minShare * size) continue;
                size = fit;
            }
            farStandPlacements[kind].push({
                position: [tree.x, groundY - 0.05, tree.z],
                yawRadians: tree.pick * 991 * Math.PI * 2,
                scale: [oldGrowthWiden * size, size, oldGrowthWiden * size],
            });
        }
        return keepAboveWater(isOpenGround, farStandPlacements);
    };
    //  Both levels, so a switch reads its list at once, a worker's
    //  planting included: on the valley the backdrop stands no tree.
    const farStands = { high: listFarStand(false), low: listFarStand(true) };

    const growthLayout = listYoungGrowth({
        ground,
        stand,
        readCanopy,
        isDry: isOpenGround,
    });
    const { regenerationTrees, landmarks, bowlPines, thicketTrees } =
        growthLayout;
    const { rocks, logs: solidLogs } = listDressingSolids(
        ground,
        stand,
        growthLayout,
        isOpenGround,
    );
    const logs = solidLogs.map(({ x, z, scale, turn }) =>
        atMap(x, z, scale, turn, 0.1),
    );
    const granitePlacements: InstancePlacement[][] = graniteModels.map(
        () => [],
    );
    const graniteReach = half * Math.SQRT2;
    //  The stones by new homes, which the gathering makes rocks.
    const homeStones = listHomeStones(
        ground,
        surface.sea,
        gameValley,
        listedStand,
    );
    const isHomeStone = new Set<GranitePiece>(homeStones);
    //  An ore stone stands as the gathering's ore rock, not as granite.
    for (const piece of [
        ...forestEdge.listGranite(ground, graniteReach),
        ...forestEdge.listGraniteLedges(ground, graniteReach),
        ...homeStones.filter((stone) => !isOutcropStone(stone, gameValley)),
    ]) {
        if (isInLandmarkCut(piece.x, piece.z)) continue;
        const isHome = isHomeStone.has(piece);
        //  A home stone beds deeper than the scattered granite.
        const { kind, position, scale, yawRadians, rotation } = placeGranite(
            piece,
            isHome ? homeStoneSink : graniteSink,
            graniteGround,
        );
        const placement = rotation
            ? { position, rotation: new Quaternion(...rotation), scale }
            : { position, yawRadians, scale };
        granitePlacements[kind].push(placement);
    }

    for (const { x, z, kind, scale, yawRadians } of rocks)
        granitePlacements[kind].push(
            atMap(
                x,
                z,
                scale,
                yawRadians,
                graniteSink * graniteHeights[kind] * scale,
            ),
        );

    const landmarkGrowth: Record<string, InstancePlacement[]> =
        Object.fromEntries(youngModels.map((name) => [name, []]));
    for (const { piece, growth } of landmarks) {
        if (isInLandmarkCut(piece.x, piece.z)) continue;
        for (const tree of growth) {
            const placement = atMap(
                tree.x,
                tree.z,
                tree.scale,
                tree.turnRadians,
            );
            landmarkGrowth[tree.name].push(placement);
        }
    }

    //  The regeneration in a grove's gaps, each young spruce the model
    //  nearest its height.
    const regenerationPlacements: Record<string, InstancePlacement[]> =
        Object.fromEntries(youngModels.map((name) => [name, []]));
    //  The crowns of the trees that stand shade and reflect on the page.
    const youngCrownTrees = [
        ...regenerationTrees,
        ...bowlPines,
        ...thicketTrees,
    ];
    const crownTrees = [...readCanopyStand(stand), ...youngCrownTrees];
    //  Each crown from its stand tree, whose height sizes a birch's copy.
    const crowns = listCanopyCrowns([...stand, ...youngCrownTrees]);
    const readFloorCanopy = createCanopy(
        [...crowns, ...standingHandCrowns, pineCrown],
        half,
    );
    //  What the canopy a page's light reads is written from, once the
    //  planting commits, below.
    const canopy: CanopyHandoff = {
        source: {
            ground,
            isDry: isOpenGround,
            trees: crownTrees,
            crowns,
            youngFrom: stand.length,
            youngTo: crownTrees.length,
            half,
            readFloorCanopy,
        },
    };
    for (const tree of regenerationTrees) {
        const turn = tree.pick * 983 * Math.PI * 2;
        const name = readYoungModel(tree.height, tree.pick);
        regenerationPlacements[name].push(
            atMap(tree.x, tree.z, tree.height / youngHeights[name], turn),
        );
    }

    //  Thickets of young spruce along the stand's edges, where the
    //  light reaches in under the drip line, listed above.
    for (const tree of thicketTrees) {
        const name = readYoungModel(tree.height, tree.pick);
        regenerationPlacements[name].push(
            atMap(
                tree.x,
                tree.z,
                tree.height / youngHeights[name],
                tree.pick * 991 * Math.PI * 2,
            ),
        );
    }
    for (const tree of bowlPines) {
        const name = readYoungModel(tree.height, tree.pick);
        regenerationPlacements[name].push(
            atMap(
                tree.x,
                tree.z,
                tree.height / youngHeights[name],
                tree.pick * 991 * Math.PI * 2,
            ),
        );
    }
    const placeAt = (
        [right, ahead, scale, turn]: [number, number, number, number],
        sink: number,
    ): InstancePlacement => {
        const [x, z] = shotFromView(right, ahead);
        return {
            position: [-x, surface.readHeightAt({ x: -x, z: -z }) - sink, -z],
            yawRadians: turn,
            scale,
        };
    };
    const growth = Object.fromEntries(
        Object.entries(youngGrowth).map(([name, list]) => [
            name,
            [
                ...list.map((entry) => placeAt(entry, 0.05)),
                ...(landmarkGrowth[name] ?? []),
            ],
        ]),
    );
    const lifted = liftedCrowns.map((entry) =>
        seatTree(placeAt(entry, 0), footRadius[liftedCrown]),
    );
    return {
        canopy,
        farStands,
        lists: keepAboveWater(isOpenGround, {
            rightFramePlacement,
            hero,
            lifted,
            pines,
            standTrees,
            logs,
            granitePlacements,
            growth,
            regenerationPlacements,
        }),
    };
}
