import {
    arcCosine,
    cosine,
    hashNumbers,
    measureLength,
    sine,
} from "@spawnite/engine/core";
import { MathUtils, type Vector3 } from "three";
import models from "../models.json";
import { readLogScale, readLogSpan, type PropSpot } from "./fallenLog";

//  The forest edge's biome: the rules that stand its trees, rocks, dead
//  wood, plants and ground, in the map's own metres (x and z as
//  `forest-edge.json` writes them), so the same rules dress any map of
//  this ground. One openness field decides groves against meadows and
//  granite, and the trees, the rocks and the ground's paint all read it.
//  The rules' numbers live here; what makes one map's forest its own, its
//  seed, the offset of every noise, the authored regions and the line,
//  are the map's inputs (`BiomeOptions`), and `createBiome` reads them.

/** The ground a rule reads: heights and slopes (rise over run) by place,
 *  and the map's half size. */
export interface BiomeGround {
    readHeight(x: number, z: number): number;
    readSlope(x: number, z: number): number;
    /** The ground's up at a point, written into `out`, which a face's
     *  boulder leans to; read from the heights either side where left
     *  out. */
    readNormal?(x: number, z: number, out: Vector3): Vector3;
    half: number;
}

/** Metres over the map's sea a piece's foot must stand: a tree, a rock, a
 *  plant or a gathering site the rules lay lower stands in the lake. */
export const shoreClearance = 0.3;

/** Whether ground at `height` lies under the map's `sea`, or too close
 *  over it to stand a piece on. */
export const isUnderWater = (height: number, sea: number) =>
    height < sea + shoreClearance;

/** A smooth value noise in [0, 1] over square cells `size` metres wide. */
export function sampleNoise(x: number, z: number, size: number) {
    const column = Math.floor(x / size);
    const row = Math.floor(z / size);
    const across = MathUtils.smoothstep(x / size - column, 0, 1);
    const along = MathUtils.smoothstep(z / size - row, 0, 1);
    const top = MathUtils.lerp(
        hashNumbers(column, row),
        hashNumbers(column + 1, row),
        across,
    );
    const bottom = MathUtils.lerp(
        hashNumbers(column, row + 1),
        hashNumbers(column + 1, row + 1),
        across,
    );
    return MathUtils.lerp(top, bottom, along);
}

/** `Math.atan2(across, along)` on the engine's exact arc cosine, which a
 *  game's lint asks for: radians from +along toward +across, 0 at the
 *  origin. */
function measureAngle(across: number, along: number) {
    const length = measureLength(across, along);
    if (length === 0) return 0;
    return (
        (across < 0 ? -1 : 1) *
        arcCosine(MathUtils.clamp(along / length, -1, 1))
    );
}
/** Degrees right of straight ahead in the spawn view, from the spot. */
export const bearing = (right: number, ahead: number) =>
    (measureAngle(right, ahead) * 180) / Math.PI;

/** A map point, x and z in metres. */
export type MapPoint = readonly [x: number, z: number];

/** Where an authored region stands: its anchor on the map and the turn of
 *  its own axes, radians left of the map's +z, so its shape reads as
 *  metres right of the anchor and ahead of it. */
export interface RegionAnchor {
    anchor: MapPoint;
    yawRadians: number;
}

/** An ellipse round its anchor: metres across, right and left, and along,
 *  ahead and behind. */
export interface Ellipse extends RegionAnchor {
    across: number;
    along: number;
}

/** The noises the rules read, each its own field. */
export enum BiomeNoise {
    /** The openness field at three scales. */
    Groves = "groves",
    Glades = "glades",
    Edges = "edges",
    /** A granite knob in a meadow. */
    Knobs = "knobs",
    /** A stand's age. */
    Ages = "ages",
    /** The clearing's ragged edge and the cut's. */
    ClearingEdge = "clearing-edge",
    CutEdge = "cut-edge",
    /** The closed view's ragged edge. */
    ClosedEdge = "closed-edge",
    /** The track's margin and its worn edge. */
    Margin = "margin",
    TrackEdge = "track-edge",
    /** The drip line's jitter. */
    Drip = "drip",
    /** The tall meadow's patches. */
    TallMeadow = "tall-meadow",
    /** The litter patches on a grove's open ground. */
    GroundPatches = "ground-patches",
    /** The herb colonies, at two scales. */
    Colonies = "colonies",
    ColonyEdges = "colony-edges",
    /** Where the landmarks gather and where they leave gaps. */
    Landmarks = "landmarks",
    /** Where the floor's plants gather, at two scales. */
    Understory = "understory",
    UnderstoryEdges = "understory-edges",
}

/** The seeded draws of each rule, each its own key of the hash. */
export enum BiomeDraw {
    Stand = "stand",
    DeadWood = "dead-wood",
    Granite = "granite",
    Landmarks = "landmarks",
    Regeneration = "regeneration",
    Understory = "understory",
}

/** A sector of the land a view looks down that the openness field
 *  never opens: between two bearings from its anchor, degrees right of
 *  ahead, from `from` to `to` metres out, its edges ragged over
 *  `ragged` metres, so the stand runs unbroken there. A cliff still
 *  opens to granite. */
export interface ClosedView extends RegionAnchor {
    left: number;
    right: number;
    from: number;
    to: number;
    ragged: number;
    /** Whether its crowns close over the floor, standing at
     *  `cohorts.closedApart`, where a far slope seen across the valley must
     *  read as one canopy; a view kept open enough to show what lies past
     *  it, such as a lake, leaves it out. */
    isCanopyClosed?: boolean;
}

/** What makes one map's forest its own: the inputs the rules read. The map
 *  file cannot hold them yet, so a game keeps them beside its map. */
/** A stand tree set by hand in the spawn view: metres right of the spot
 *  and ahead of it, its height, and the hash that picks its kind and turn. */
export interface HandStandTree {
    right: number;
    ahead: number;
    height: number;
    pick: number;
}

export interface BiomeOptions {
    /** The spawn view: the spot the player first stands on and the turn
     *  of the way they first look from the map's +z. The hand-placed
     *  regions and the camera's backdrop are laid out in it, as metres
     *  right of the spot and ahead of it. */
    spawn: RegionAnchor;
    /** Old trees set by hand in the spawn view, stood with the stand's own
     *  and read as its trees by everything that reads the stand. */
    handStand?: readonly HandStandTree[];
    /** Shifts every noise and every draw: 0 draws the forest as its
     *  offsets and keys stand; any other seed, another forest of the same
     *  rules. */
    seed: number;
    /** Each noise's offset in metres, x and z. */
    noise: Record<BiomeNoise, MapPoint>;
    /** Each rule's key of the hash. */
    draws: Record<BiomeDraw, number>;
    /** The hero clearing, the one place set by hand: an ellipse, its edge
     *  ragged by `ragged` metres, and the glades the woodsman thinned at
     *  its edge, which the trees, rocks and dead wood stay out of. */
    clearing: Ellipse & { ragged: number; glades: Ellipse[] };
    /** The woodsman's cut: the land he felled between two bearings from
     *  its anchor and out to `reach` metres, no tree within `bare`, only
     *  regrowth no older than `regrowth` past it, and
     *  the seed trees he left standing at full height, metres right of
     *  its anchor and ahead of it, with their ages. */
    cut: RegionAnchor & {
        left: number;
        right: number;
        reach: number;
        bare: number;
        regrowth: number;
        ragged: number;
        seedTrees: readonly (readonly [
            right: number,
            ahead: number,
            age: number,
        ])[];
    };
    /** The sectors the openness field never opens, each a `ClosedView`;
     *  where two overlap, the more closed holds. */
    closedViews: readonly ClosedView[];
    /** The worn track: its middle line as points in its anchor's axes. */
    track: RegionAnchor & { points: readonly MapPoint[] };
    /** Last Light's line: the light holds within `radius` metres of
     *  `centre`, and past it is the dark. `rampWidth` is the metres over
     *  which a rule and the light mask cross from lit to dark, the line at
     *  the middle. `drawn` false keeps the field and the mask but lets
     *  no rule draw the dark: no dark floor, no more dead wood past it. */
    line: {
        centre: MapPoint;
        radius: number;
        rampWidth: number;
        drawn: boolean;
    };
    /** A tree's crown radius as a share of its height, from its model's
     *  bounds: the young stand's spruces and the old growth's, before the
     *  old growth's widening. */
    crowns: { young: number; old: number };
}

/** Each turn's cosine and sine, as `cosine` and `sine` give them: the
 *  dressing's placement turns a map point into a region's axes hundreds of
 *  thousands of times over a few turns, and the exact trigonometry took
 *  about 0.2 s of its 1.1 s (measured 2026-10-21). */
const turnAxes = new Map<number, readonly [cosine: number, sine: number]>();
function readTurnAxes(turn: number) {
    let axes = turnAxes.get(turn);
    if (axes === undefined) {
        axes = [cosine(turn), sine(turn)];
        turnAxes.set(turn, axes);
    }
    return axes;
}

/** A map point in an anchor's axes: metres right of it and ahead of it. */
export function toRegion(
    { anchor, yawRadians: turn }: RegionAnchor,
    x: number,
    z: number,
): [number, number] {
    const dx = x - anchor[0];
    const dz = z - anchor[1];
    const [turnCosine, turnSine] = readTurnAxes(turn);
    return [-dx * turnCosine + dz * turnSine, dx * turnSine + dz * turnCosine];
}

/** A point in an anchor's axes as the map's x and z. */
export function fromRegion(
    { anchor, yawRadians: turn }: RegionAnchor,
    right: number,
    ahead: number,
): [number, number] {
    const [turnCosine, turnSine] = readTurnAxes(turn);
    return [
        anchor[0] - right * turnCosine + ahead * turnSine,
        anchor[1] + right * turnSine + ahead * turnCosine,
    ];
}

/** The openness field: groves some 60 to 120 m across, broken by meadows
 *  with ragged 10 m edges. */
const openness = { from: 0.62, to: 0.72 };
/** Ground less open than this, outside the clearing and the cut, is a
 *  grove's own ground between its crowns, so only a meadow, the cut and
 *  the clearing keep a lawn in the sun. */
const forestGroundBelow = 0.5;

/** Metres the worn soil runs either side of the track's middle, a line
 *  0.7 m wide, and the short-grass margin past it, 0.25 to 0.45 m, by a
 *  noise along its length: the lawn reaches the line, as reference-2's. */
export const track = {
    half: 0.35,
    margin: { min: 0.25, max: 0.45 },
};

/** The ground's cover by substrate and light, as the map's paint takes
 *  it. */
export enum Substrate {
    /** Open, lit ground: the lawn. */
    Lawn = "lawn",
    /** Undisturbed open ground: the tall meadow. */
    Meadow = "meadow",
    /** Under a closed canopy: needle duff and moss. */
    Duff = "duff",
    /** Open ground inside a grove, between its crowns: moss, litter and
     *  low growth in the stand's shade, never a lawn. */
    ForestGround = "forest-ground",
    /** The worn track. */
    Track = "track",
    /** The track's margin, short grass. */
    Margin = "margin",
}

/** Where the canopy closes, as the cover the crowns cast: over `closed`
 *  the ground is duff, under `open` it is the open ground's, and between
 *  is the drip line, the last tufts over the first duff. A crown covers
 *  its ground whole to `inner` of its radius and none past `drip` times
 *  it. */
export const canopy = {
    closed: 0.75,
    open: 0.2,
    inner: 0.8,
    drip: 1.3,
};

/** A crown the canopy reads: its map point and its radius in metres, the
 *  radius the stand's spacing reads. */
export interface CanopyCrown {
    x: number;
    z: number;
    radius: number;
}

/** How much of the ground the crowns cover, 0 to 1, read by map point:
 *  the canopy the substrate and the floor's plants follow, from the same
 *  trees the scene draws, on a 1 m grid. */
export type CanopyRead = (x: number, z: number) => number;

/** A crown's cover at the map point `x`, `z`: whole within `canopy.inner`
 *  of its radius, easing to none at its drip line. */
export function readCrownCover(
    crown: CanopyCrown,
    x: number,
    z: number,
): number {
    const out = measureLength(x - crown.x, z - crown.z);
    return (
        1 -
        MathUtils.smoothstep(
            out,
            crown.radius * canopy.inner,
            crown.radius * canopy.drip,
        )
    );
}

/** The canopy the crowns cast. Overlapping crowns add, clamped to 1, so
 *  two crowns' drip lines meeting shade their ground as one crown's heart
 *  does. */
export function createCanopy(crowns: CanopyCrown[], half: number): CanopyRead {
    const size = Math.ceil(2 * half);
    const cover = new Float32Array(size * size);
    for (const tree of crowns) {
        const { radius } = tree;
        const outer = radius * canopy.drip;
        const fromColumn = Math.max(0, Math.floor(tree.x + half - outer));
        const toColumn = Math.min(size - 1, Math.ceil(tree.x + half + outer));
        const fromRow = Math.max(0, Math.floor(tree.z + half - outer));
        const toRow = Math.min(size - 1, Math.ceil(tree.z + half + outer));
        for (let row = fromRow; row <= toRow; row++)
            for (let column = fromColumn; column <= toColumn; column++) {
                const value = readCrownCover(
                    tree,
                    column + 0.5 - half,
                    row + 0.5 - half,
                );
                const index = row * size + column;
                cover[index] = Math.min(cover[index] + value, 1);
            }
    }
    return (x, z) => {
        const column = Math.floor(x + half);
        const row = Math.floor(z + half);
        if (column < 0 || row < 0 || column >= size || row >= size) return 0;
        return cover[row * size + column];
    };
}

/** The light that reaches the floor, 0 under a closed crown to 1 in the
 *  open: the crown over a point, or the stand round it within `reach`
 *  metres, `shade` times its mean cover, whichever shades more. A gap of a
 *  crown or two between tall spruces stays in their shade most of the day;
 *  a gap some 20 m across takes the sun at its heart, a sun pool. */
export const floorLight = { reach: 8, shade: 2 };

/** The floor's light over the whole map on the canopy's 1 m grid, read
 *  by map point: 1 past the map's edge. */
export function createFloorLight(
    readCanopy: CanopyRead,
    half: number,
): CanopyRead {
    const size = Math.ceil(2 * half);
    const cover = new Float32Array(size * size);
    for (let row = 0; row < size; row++)
        for (let column = 0; column < size; column++)
            cover[row * size + column] = readCanopy(
                column + 0.5 - half,
                row + 0.5 - half,
            );
    //  The stand's mean cover within the reach, a box blurred along the
    //  rows and then the columns.
    const blurLine = (from: Float32Array, isRow: boolean) => {
        const to = new Float32Array(size * size);
        const reach = floorLight.reach;
        for (let line = 0; line < size; line++) {
            const at = (index: number) =>
                isRow ? line * size + index : index * size + line;
            let sum = 0;
            let count = 0;
            for (let index = 0; index <= reach && index < size; index++) {
                sum += from[at(index)];
                count++;
            }
            for (let index = 0; index < size; index++) {
                to[at(index)] = sum / count;
                const enter = index + reach + 1;
                const leave = index - reach;
                if (enter < size) {
                    sum += from[at(enter)];
                    count++;
                }
                if (leave >= 0) {
                    sum -= from[at(leave)];
                    count--;
                }
            }
        }
        return to;
    };
    const stand = blurLine(blurLine(cover, true), false);
    return (x, z) => {
        const column = Math.floor(x + half);
        const row = Math.floor(z + half);
        if (column < 0 || row < 0 || column >= size || row >= size) return 1;
        const at = row * size + column;
        return (
            1 -
            MathUtils.clamp(
                Math.max(cover[at], floorLight.shade * stand[at]),
                0,
                1,
            )
        );
    };
}

/** What a walk through the stand meets about every thirty seconds, some
 *  150 m at a walk: at most one feature a cell of a `step` metre lattice
 *  over a grove's ground, its point anywhere in the cell's middle
 *  `spread`, so a straight walk passes within `reach` of one every one to
 *  two cells. `shares` pick the kind, in order. */
export enum WalkFeature {
    /** A glade the stand leaves open, 8 to 13 m round: a sun pool with
     *  grass and herbs on its floor. */
    Glade = "glade",
    /** A group of fallen logs. */
    Deadfall = "deadfall",
    /** A granite outcrop of three to five boulders, mossed. */
    Outcrop = "outcrop",
    /** A veteran spruce left from the stand before. */
    Veteran = "veteran",
}

export const walkFeatures = {
    step: 45,
    spread: 0.6,
    reach: 15,
    chance: 0.8,
    glade: { min: 8, max: 13, ragged: 2.5 },
    shares: [
        [WalkFeature.Glade, 0.4],
        [WalkFeature.Deadfall, 0.25],
        [WalkFeature.Outcrop, 0.2],
        [WalkFeature.Veteran, 0.15],
    ] as const,
};

/** A walk feature as the rules place it: its kind, map point, radius in
 *  metres (a glade's open ground, the others' reach), yaw in degrees as a
 *  map writes one, and a hash for its pieces. */
export interface WalkFeaturePiece {
    kind: WalkFeature;
    x: number;
    z: number;
    radius: number;
    yaw: number;
    pick: number;
}

/** A stand's kind, from its age field some 90 m across, so the floor
 *  follows the trees that stand on it. */
export enum StandKind {
    /** Old spruce, crowns high: duff, a moss carpet and bilberry. */
    OldGrowth = "old-growth",
    /** Mature spruce: moss and herbs, grass where the sun lands. */
    Mature = "mature",
    /** Young spruce close together: dark needle litter and little else. */
    Thicket = "thicket",
    /** Open ground: the clearing, the cut and the meadows, the lawn's. */
    Clearing = "clearing",
}

/** Where each kind starts on the stand's age, 0.5 to 1.3 of full height,
 *  and the ages over which it fades into the next. The ground more open
 *  than `clearing` is a clearing whatever its age. */
export const standKinds = {
    thicketBelow: 0.72,
    oldGrowthFrom: 1.02,
    fade: 0.06,
    clearing: 0.6,
};

/** The floor by light, under the stand's kind: no blade of grass where
 *  less than `duffBelow` of the light reaches; on a grove's open ground
 *  the grass takes over from the moss and the herbs between `grass.from`
 *  and `grass.to` of the light, an old stand's moss holding it back by
 *  `oldShift` and a thicket's litter by `thicketShift`; on open ground the
 *  lawn gives way to the grove's floor over `edge`, the canopy's edge. The
 *  duff carries moss and litter in patches some `patches.size` metres
 *  across, and an old stand's light shade bilberry in patches. */
export const floorByLight = {
    duffBelow: 0.38,
    grass: { from: 0.62, to: 0.95 },
    oldShift: 0.08,
    thicketShift: 0.3,
    edge: { from: 0.3, to: 0.7 },
    patches: { size: 5, from: 0.35, to: 0.6, most: 0.9 },
    /** The metres from its middle to its nearer edge past which one of
     *  the clearing's openings is a clearing, its floor in the sun; a
     *  smaller opening is a sun pool on the grove's floor. */
    clearingFrom: 8,
    bilberry: {
        size: 7,
        from: 0.55,
        to: 0.72,
        most: 0.6,
        /** The light it grows in: none in a crown's deep shade, most in
         *  the light shade of an old stand, less in the sun. */
        light: { from: 0.12, to: 0.4, fadeFrom: 0.7, fadeTo: 0.95 },
        /** Its share in a mature stand, against an old one's. */
        mature: 0.35,
    },
};

/** The floor at a map point: its substrate, the stand's kind and the
 *  shares of the grass, the bilberry and the moss and litter patches
 *  over the substrate's own ground, each 0 to 1. */
export interface FloorResult {
    substrate: Substrate;
    stand: StandKind;
    /** How much of the floor is the grass of the open, by the light. */
    grass: number;
    /** How much is bilberry, in an old stand's light shade. */
    bilberry: number;
    /** How much is a moss and litter patch on the duff. */
    patch: number;
    /** How much of the duff shows over the lawn at the drip line. */
    duff: number;
}

/** The lawn's herbs, clover and wild strawberry, grow in colonies some 3
 *  to 8 m across with open lawn between, as a creeping herb spreads: the
 *  share of a lawn cell's blades that are the colony's, `most` at a
 *  colony's heart and none past its edge. */
export const herbColonies = { size: 7, from: 0.58, to: 0.78, most: 0.8 };

/** Litter and bare duff in patches some 5 to 12 m across on a grove's open
 *  ground, so it reads mottled from afar, as a forest floor does, and not
 *  as one plane: the share of a cell that is litter, `most` at a patch's
 *  heart. */
export const groundPatches = { size: 9, from: 0.5, to: 0.75, most: 0.8 };

/** A tree of the stand as the rules place it: its map point, its height
 *  in metres and its age, 0.5 to 1.3 of full. */
export interface StandTree {
    x: number;
    z: number;
    height: number;
    age: number;
    /** A hash in [0, 1) for its kind and turn. */
    pick: number;
    /** Whether it stands in one of the Woods' birch groves, which the
     *  gathering's stand marks (`listBirchGroves` in `standTrees.ts`). */
    isBirch?: boolean;
}

/** Cohorts this old or older, the oldest stands and their survivors, stand
 *  as the old growth, and how much wider than its model an old-growth crown
 *  stands; every younger cohort is the narrow valley spruce, about five
 *  times as tall as wide, the frame's one silhouette. */
export const oldGrowthFrom = 1.2;
export const oldGrowthWiden = 1.25;

/** The stand as cohorts, the way an old stand grows: groups of two to
 *  four trees of one age and mixed heights, a crown or two apart, ages
 *  related within a stand and now and then a survivor older than its
 *  neighbours, in cells the openness field empties into meadows. Fewer,
 *  bigger and more varied trees than three to five of one height on 14 m
 *  cells, which read as a plantation from the spawn camera; with them
 *  the valley reads as separate spires with ground between. */
export const cohorts = {
    /** Metres between cohort cells. */
    step: 20,
    /** The share of cells left empty inside a grove, and inside the
     *  closed view, where the floor would show between crowns as bare
     *  patches from far off. */
    empty: 0.3,
    closedEmpty: 0.02,
    /** Trees a cohort adds at most inside the closed view, one more where
     *  its canopy closes, and the metres its reach grows there, so crowns
     *  meet over the floor. */
    closedMore: 3,
    canopyMore: 1,
    closedReach: 3.5,
    /** Metres round a cohort's middle its trees stand. */
    reach: 5.5,
    /** How far apart two trunks stand, as a share of their two crowns'
     *  radii added: two full-grown valley spruces stand 6.5 m apart, a
     *  sapling's pair closer and two old crowns farther, within a cohort
     *  and across two. */
    crownsApart: 0.87,
    /** The share `crownsApart` falls to inside a closed view whose canopy
     *  closes, so its crowns overlap over the floor seen across the valley,
     *  as Valheim's and Firewatch's far stands read as one canopy. */
    closedApart: 0.42,
    smallest: 2,
    largest: 3,
    /** A full-grown tree's height in metres. */
    height: 24,
    /** How far a cohort's age strays from its stand's. */
    spread: 0.08,
    /** The share of cohorts with a survivor, and its age. */
    survivors: 0.06,
    survivorAge: 1.35,
    /** Metres off the track a tree stands. */
    offTrack: 2.5,
};

/** Fallen logs keyed to the stand's trees, more frequent past the line. */
const fallenLogs = {
    perTree: 0.7,
    darkMore: 2.5,
    trunkClear: 0.4,
    trunkShare: 0.02,
    reach: { min: 0.6, max: 1.6 },
    fallToward: 60,
    fallShare: 0.7,
    fallSpread: 35,
};

/** Rise over run past which the ground is the map's granite face, as its
 *  steep rule (`steepAbove` 42 degrees) paints it. */
export const graniteFaceAbove = Math.tan((42 * Math.PI) / 180);

/** The steepest ground, as rise over run, a fallen trunk lies on: a
 *  placement takes no tilt, so on steeper ground one end would float. */
export const fallenFlatterThan = 0.3;

export interface FallenLog extends PropSpot {
    pick: number;
}

/** A granite piece: its map point, scale and its share sunk. */
export interface GranitePiece {
    x: number;
    z: number;
    scale: number;
    pick: number;
    /** Whether it breaks a face past the steep rule. */
    isFace: boolean;
}

/** Granite as landform: boulders in clusters of one to three where the
 *  ground is rocky, on a 12 m lattice, sunk a third, so steep ground and
 *  its shoulders read as outcrops and not as scattered stones. `chance` is
 *  an open cell's, times its rockiness: a few clusters that mark a place,
 *  as Firewatch's meadows hold, where 0.55 strewed the slope below the
 *  spawn as a rock garden. A face's cells all hold their cluster. The
 *  dressing, its colliders and the gathering's rock sites all read this
 *  one listing, so a boulder and its site never part. */
export const granite = {
    step: 12,
    chance: 0.19,
    scale: { min: 1.6, max: 4 },
    /** Metres of a boulder's reach from its centre at a scale of 1, the
     *  widest granite model's, `rock-painted-c`'s hull at 1.74 m, and
     *  metres of grass it keeps clear of the track past that: a cluster's
     *  boulder that would stand closer is left out, so none stands on the
     *  track, where the follow camera pulls in behind it and loses the
     *  player. */
    reachPerScale: 1.75,
    trackClearance: 1.5,
    /** A face's ledges (`listGraniteLedges`): metres between their own
     *  lattice's points, finer than the open ground's so every face along
     *  the track breaks into rock, ledges a point, and metres they spread
     *  past the first. At the 12 m lattice alone most of the face by the
     *  track held none and read as one smooth slab at 15 m. */
    faceStep: 5,
    /** The ledges are smaller than the boulders, so their reach lets
     *  them stand closer to the track, where the face is seen. */
    faceScale: { min: 0.9, max: 2.2 },
    faceCount: { min: 2, max: 3 },
    faceSpread: 3,
};

/** What a walk meets on open ground between the groves, at 1 to 5 m. */
export enum Landmark {
    /** One to three granite boulders, mossed at the foot. */
    Rocks = "rocks",
    /** A fallen trunk. */
    Deadfall = "deadfall",
    /** Two to four young spruces, 1 to 4 m. */
    Saplings = "saplings",
    /** One or two alders in a clump of tall grass. */
    Shrubs = "shrubs",
}

/** Landmarks: at most one a cell of a `step` metre lattice over the lawn,
 *  the meadows, the cut and a grove's own ground, the cell's chance from a
 *  noise field some `cluster.size` metres across, so pieces gather in
 *  groups and leave open stretches, as an old forest's rock, deadfall and
 *  regeneration lie, not on a grid. `shares` pick the kind, in order;
 *  under a crown, where a sapling or a shrub finds no light, it is rocks. */
export const landmarks = {
    step: 14,
    chance: 0.95,
    cluster: { size: 55, from: 0.35, to: 0.7 },
    shares: [
        [Landmark.Rocks, 0.3],
        [Landmark.Deadfall, 0.2],
        [Landmark.Saplings, 0.35],
        [Landmark.Shrubs, 0.15],
    ] as const,
    /** Metres off the track a landmark stands. */
    offTrack: 4,
    /** Metres a landmark's middle keeps off a trunk's bark: its group's
     *  reach. */
    trunkClear: 2.5,
};

/** Young spruces in a grove's gaps, as an old stand regrows where a tree
 *  fell: groups on a `step` metre lattice over its open ground, under no
 *  crown, `count` a group within `reach` metres, each `height` metres
 *  tall. From the spawn camera they are the darker trees a gap shows. */
export const regeneration = {
    step: 12,
    chance: 0.75,
    count: { min: 2, max: 4 },
    reach: 3,
    height: { min: 2, max: 12 },
    /** Maximum height of a spruce the regeneration draws. */
    youngMax: 4.5,
    /** Height and crown reach used by the original regeneration spacing. */
    limbedFrom: 9.7,
    reservedCrownShare: 0.3,
};

/** A young spruce's crown keeps `trackClear` metres off the track's
 *  middle, so a player on the track walks past young growth and never
 *  through it. Only saplings carry boughs low, sparse and off the paths,
 *  as PUBG's and Rust's undergrowth keeps off their trails. */
export const youngClearance = { trackClear: 2 };

/** The young spruce models, short to tall: the two fuller shapes. A bare
 *  stick of a young spruce reads as a pole, not a tree, so none is drawn. */
export const youngModels = ["spruce-young-b-v2", "spruce-young-c-v2"] as const;
export type YoungModel = (typeof youngModels)[number];

/** Metres under which a young tree draws either young model by its seeded
 *  `pick`, scaled down to its height, so the short growth keeps full boughs
 *  and neither shape clumps. */
const shortYoungHeight = 2;

/** The young spruce model a young tree `height` metres tall draws: the
 *  nearest in height from 2 m, so its sprays keep a young shoot's size,
 *  and under it either by the tree's seeded `pick`, from 0 to 1. */
export const readYoungModel = (height: number, pick: number): YoungModel =>
    height < shortYoungHeight
        ? youngModels[Math.min(Math.floor(pick * 2), 1)]
        : height < 3.4
          ? youngModels[0]
          : youngModels[1];

/** How far a model's crown reaches from its axis as a share of its height:
 *  the farthest corner of its bounds across x and z, which encloses every
 *  bough at any turn, as the map's props are checked. Its baked capsule
 *  is fitted inside the crown and reaches short of its farthest needles. */
export function readCrownReachShare(name: keyof typeof models) {
    const { min, max } = models[name].bounds;
    const reach = Math.max(
        ...[min[0], max[0]].flatMap((x) =>
            [min[2], max[2]].map((z) => measureLength(x, z)),
        ),
    );
    return reach / max[1];
}

/** The share of its height a young tree `height` metres tall may reach
 *  with its crown: the widest of the young models its height may draw. */
export const readYoungReachShare = (height: number) =>
    height < shortYoungHeight
        ? Math.max(...youngModels.map(readCrownReachShare))
        : readCrownReachShare(readYoungModel(height, 0));

/** Whether a young spruce `height` metres tall, `distance` metres from the
 *  track's middle, keeps its crown off the track, its crown reaching
 *  `crownShare` of its height: by default the widest reach of the young
 *  models a tree of its height may draw. */
export const isYoungClearOfTrack = (
    distance: number,
    height: number,
    crownShare = readYoungReachShare(height),
) => distance - crownShare * height > youngClearance.trackClear;

/** The bowl's understory, as set E's lock draws it: young pines with their
 *  boughs to the ground in clumps between the adults' trunks. An adult over `adultFrom` metres tall,
 *  `from` to `reach` metres from the map's middle, short of the Deep's far
 *  slope at 160 m, takes a clump at `drip` of its crown's radius out from
 *  its trunk, the light's edge where young growth takes, as Valheim and
 *  PUBG stand saplings at a wood's gaps: one adult in `chance`, and one in
 *  `second` a second clump on another side. Clumps stand `apart` metres apart, so a
 *  sight line crosses the bowl at eye height between them. A clump holds
 *  `count` pines `height` metres tall, the tallest at its middle, within
 *  `spread` metres of it, on ground under `steeperThan`, each crown off the
 *  track. Fallen logs lie across the slope between some clumps. */
export const bowlUnderstory = {
    from: 22,
    reach: 150,
    adultFrom: 12,
    chance: 0.8,
    second: 0.5,
    drip: { min: 0.9, max: 1.25 },
    apart: 7,
    count: { min: 2, max: 4 },
    spread: 1.9,
    height: { min: 2.2, max: 6.2 },
    steeperThan: 0.75,
    /** One clump in `logs.share` has a fallen log lying `logs.out` metres
     *  past it, away from its adult, along the slope's contour, as a
     *  windfall comes to rest across a slope rather than down it. */
    logs: { share: 0.35, out: { min: 2.2, max: 3.4 } },
};

/** A clump of the bowl's young pines: its middle's map point, the adult it
 *  stands under and its pines. */
export interface BowlClump {
    x: number;
    z: number;
    trunk: StandTree;
    pines: YoungTree[];
    /** A fallen log beside it, along the slope's contour, or none. */
    log?: FallenLog;
}

/** Point and height used by the planting's clearance checks. */
export type SolidTrunk = Pick<StandTree, "x" | "z" | "height">;

/** A young spruce of the regeneration: its map point, height in metres
 *  and a hash for its model and turn. */
export interface YoungTree {
    x: number;
    z: number;
    height: number;
    pick: number;
}

/** A landmark as the rules place it: its kind, map point, yaw in degrees
 *  as a map writes one, and a hash for its pieces. */
export interface LandmarkPiece {
    kind: Landmark;
    x: number;
    z: number;
    yaw: number;
    pick: number;
}

/** Whether a point or a fallen piece's span keeps `clear` metres off
 *  every trunk of `stand`, past each trunk's radius: an 8 m index of
 *  the trunks, built once. */
export function createTrunkCheck(stand: SolidTrunk[]) {
    const bucket = 8;
    const cells = new Map<string, SolidTrunk[]>();
    const cellKey = (x: number, z: number) =>
        `${Math.floor(x / bucket)},${Math.floor(z / bucket)}`;
    for (const tree of stand) {
        const cell = cellKey(tree.x, tree.z);
        cells.set(cell, [...(cells.get(cell) ?? []), tree]);
    }
    const isPointClear = (x: number, z: number, clear: number) => {
        for (let dx = -1; dx <= 1; dx++)
            for (let dz = -1; dz <= 1; dz++)
                for (const tree of cells.get(
                    cellKey(x + dx * bucket, z + dz * bucket),
                ) ?? [])
                    if (
                        measureLength(tree.x - x, tree.z - z) <
                        fallenLogs.trunkShare * tree.height + clear
                    )
                        return false;
        return true;
    };
    return {
        isPointClear,
        /** A fallen piece's span, as the segment from its first metre
         *  to its last, against every trunk near it. */
        isSpanClear(
            { x, z, turn, from, to }: ReturnType<typeof readLogSpan>,
            clear: number,
        ) {
            const axisX = cosine(turn);
            const axisZ = -sine(turn);
            const fromX = x + axisX * from;
            const fromZ = z + axisZ * from;
            const length = to - from;
            const toX = fromX + axisX * length;
            const toZ = fromZ + axisZ * length;
            const reach = bucket;
            for (
                let x = Math.min(fromX, toX) - reach;
                x <= Math.max(fromX, toX) + reach;
                x += bucket
            )
                for (
                    let z = Math.min(fromZ, toZ) - reach;
                    z <= Math.max(fromZ, toZ) + reach;
                    z += bucket
                )
                    for (const tree of cells.get(cellKey(x, z)) ?? []) {
                        const along = MathUtils.clamp(
                            (tree.x - fromX) * axisX + (tree.z - fromZ) * axisZ,
                            0,
                            length,
                        );
                        if (
                            measureLength(
                                tree.x - fromX - axisX * along,
                                tree.z - fromZ - axisZ * along,
                            ) <
                            fallenLogs.trunkShare * tree.height + clear
                        )
                            return false;
                    }
            return true;
        },
    };
}

/** One map's rules: every read and list of the biome, over its inputs. */
export type Biome = ReturnType<typeof createBiome>;

/** The rules over one map's inputs. */
export function createBiome(options: BiomeOptions) {
    const { clearing, cut, line } = options;
    //  A seed moves every field by a few kilometres and every draw to
    //  another key; seed 0 leaves the offsets and keys as written.
    const sampleBiomeNoise = (
        field: BiomeNoise,
        x: number,
        z: number,
        size: number,
    ) => {
        const [offsetX, offsetZ] = options.noise[field];
        return sampleNoise(
            x + offsetX + 7919 * options.seed,
            z + offsetZ + 6007 * options.seed,
            size,
        );
    };
    const readDrawKey = (rule: BiomeDraw) =>
        options.draws[rule] + 100_003 * options.seed;
    const trackPoints = options.track.points.map(([right, ahead]) =>
        fromRegion(options.track, right, ahead),
    );

    //  The edge's noise lies from 0 to 1, so past this many of each
    //  ellipse's own sizes from its anchor a point is out of them all.
    const clearingReach = 1 + clearing.ragged / clearing.along;
    const clearingBounds = [clearing, ...clearing.glades].map((ellipse) => ({
        anchor: ellipse.anchor,
        //  A metre over, against the rounding of the ellipse's own reading.
        radius: clearingReach * Math.max(ellipse.across, ellipse.along) + 1,
    }));
    /** Whether a map point lies past every ellipse of the clearing by more
     *  than its ragged edge can reach, so `readClearing` reads 0 there. */
    const isPastClearing = (x: number, z: number) =>
        clearingBounds.every(
            ({ anchor, radius }) =>
                (x - anchor[0]) ** 2 + (z - anchor[1]) ** 2 > radius * radius,
        );

    /** How far inside the hero clearing a map point lies: 1 inside, 0
     *  out, over its ragged edge. */
    function readClearing(x: number, z: number) {
        if (isPastClearing(x, z)) return 0;
        const readOut = (ellipse: Ellipse) => {
            const [right, ahead] = toRegion(ellipse, x, z);
            return measureLength(right / ellipse.across, ahead / ellipse.along);
        };
        const out = Math.min(
            readOut(clearing),
            ...clearing.glades.map(readOut),
        );
        const edge =
            1 +
            (clearing.ragged / clearing.along) *
                (sampleBiomeNoise(BiomeNoise.ClearingEdge, x, z, 6) - 0.5) *
                2;
        return 1 - MathUtils.smoothstep(out, edge - 0.15, edge);
    }

    /** How far inside one of the clearing's openings that is itself a
     *  clearing (`floorByLight.clearingFrom`) a map point lies, 0 to 1. */
    function readOpenClearing(x: number, z: number) {
        let inside = 0;
        for (const glade of clearing.glades) {
            if (Math.min(glade.across, glade.along) < floorByLight.clearingFrom)
                continue;
            const [right, ahead] = toRegion(glade, x, z);
            const out = measureLength(
                right / glade.across,
                ahead / glade.along,
            );
            inside = Math.max(inside, 1 - MathUtils.smoothstep(out, 0.75, 1));
        }
        return inside;
    }

    /** Metres from a map point to the cut's anchor. */
    const readFromCut = (x: number, z: number) =>
        measureLength(x - cut.anchor[0], z - cut.anchor[1]);

    /** How far inside the woodsman's cut a map point lies, 0 to 1. */
    function readCut(x: number, z: number) {
        const [right, ahead] = toRegion(cut, x, z);
        const angle = bearing(right, ahead);
        const distance = measureLength(right, ahead);
        const wobble =
            cut.ragged *
            (sampleBiomeNoise(BiomeNoise.CutEdge, x, z, 10) - 0.5) *
            2;
        const across =
            MathUtils.smoothstep(angle, cut.left - 6, cut.left) *
            (1 - MathUtils.smoothstep(angle, cut.right, cut.right + 6));
        return (
            across *
            (1 -
                MathUtils.smoothstep(
                    distance + wobble,
                    cut.reach - 10,
                    cut.reach,
                ))
        );
    }

    /** Metres from a map point to Last Light's line, positive on the lit
     *  side, inside it, and negative in the dark. */
    function readLineDistance(x: number, z: number) {
        return (
            line.radius - measureLength(x - line.centre[0], z - line.centre[1])
        );
    }

    /** How lit a map point is by the line, 0 to 1: 0.5 on the line, over
     *  its ramp, as the light mask's red reads. */
    function readLight(x: number, z: number) {
        return MathUtils.clamp(
            0.5 + readLineDistance(x, z) / line.rampWidth,
            0,
            1,
        );
    }

    /** How far into Last Light's dark a map point lies, 0 to 1, as the
     *  rules draw it: 0 everywhere while the line is not drawn. */
    const readDark = (x: number, z: number) =>
        line.drawn ? 1 - readLight(x, z) : 0;

    /** The light mask's red over a square of `size` metres round the
     *  line's centre at `texels` along each side, the first texel the -x,
     *  -z corner and rows along +z: the line as a distance ramp, 0.5 on it,
     *  as the light mask's boundary reads it. */
    function writeLightMask(size: number, texels: number) {
        const data = new Uint8Array(texels * texels);
        for (let row = 0; row < texels; row++)
            for (let column = 0; column < texels; column++) {
                const x =
                    line.centre[0] + ((column + 0.5) / texels - 0.5) * size;
                const z = line.centre[1] + ((row + 0.5) / texels - 0.5) * size;
                data[row * texels + column] = Math.round(readLight(x, z) * 255);
            }
        return data;
    }

    /** How far inside the closed view a map point lies, 0 to 1. */
    /** How far inside one closed view a map point lies, 0 to 1. */
    function readInsideView(view: ClosedView, x: number, z: number) {
        const [right, ahead] = toRegion(view, x, z);
        const angle = bearing(right, ahead);
        const distance =
            measureLength(right, ahead) +
            view.ragged *
                (sampleBiomeNoise(BiomeNoise.ClosedEdge, x, z, 10) - 0.5) *
                2;
        return (
            MathUtils.smoothstep(angle, view.left - 6, view.left) *
            (1 - MathUtils.smoothstep(angle, view.right, view.right + 6)) *
            MathUtils.smoothstep(distance, view.from - 10, view.from) *
            (1 - MathUtils.smoothstep(distance, view.to, view.to + 10))
        );
    }

    function readClosedView(x: number, z: number) {
        let closed = 0;
        for (const view of options.closedViews)
            closed = Math.max(closed, readInsideView(view, x, z));
        return closed;
    }

    /** How far inside a closed view whose canopy closes a map point lies,
     *  0 to 1. */
    function readClosedCanopy(x: number, z: number) {
        let closed = 0;
        for (const view of options.closedViews)
            if (view.isCanopyClosed)
                closed = Math.max(closed, readInsideView(view, x, z));
        return closed;
    }

    /** How open the ground is, 0 under a closed grove to 1 in a meadow:
     *  the one field the trees, the rocks and the paint read. Ground
     *  steeper than about 50 degrees opens too, as granite: no grove holds
     *  a cliff. */
    function readOpen(x: number, z: number, slope = 0) {
        const grove =
            0.62 * sampleBiomeNoise(BiomeNoise.Groves, x, z, 72) +
            0.28 * sampleBiomeNoise(BiomeNoise.Glades, x, z, 28) +
            0.1 * sampleBiomeNoise(BiomeNoise.Edges, x, z, 9);
        //  Meadows lie on benches and the valley's floor: a slope over
        //  about 20 degrees keeps its grove.
        const meadow =
            MathUtils.smoothstep(grove, openness.from, openness.to) *
            (1 - MathUtils.smoothstep(slope, 0.35, 0.7)) *
            (1 - readClosedView(x, z));
        return Math.max(meadow, MathUtils.smoothstep(slope, 1.0, 1.6));
    }

    /** Whether a map point is a grove's own ground: inside the stand's
     *  groves, outside the clearing and the cut, whatever the crowns over
     *  it cover. */
    function isForestGround(x: number, z: number, slope: number) {
        return (
            readOpen(x, z, slope) < forestGroundBelow &&
            readClearing(x, z) < 0.5 &&
            readCut(x, z) < 0.5
        );
    }

    /** How rocky the ground is, 0 to 1: granite on steep ground and its
     *  shoulders, as landform, and now and then a knob in a meadow. Steep
     *  is the map's steepest walkable hillsides, 18 to 31 degrees: the lit
     *  land holds 28, so the granite and its stone stand where the
     *  forest's cliffs stood. */
    function readGranite(x: number, z: number, slope: number) {
        const knob = sampleBiomeNoise(BiomeNoise.Knobs, x, z, 22);
        const steep = MathUtils.smoothstep(slope, 0.32, 0.6);
        return Math.max(
            steep * (0.55 + 0.45 * knob),
            readOpen(x, z, slope) * MathUtils.smoothstep(knob, 0.72, 0.85),
        );
    }

    /** A stand's age, as a share of full height, 0.5 to 1.3: ages run in
     *  stands some 90 m across, so neighbouring cohorts are related. */
    function readStandAge(x: number, z: number) {
        return MathUtils.lerp(
            0.5,
            1.3,
            sampleBiomeNoise(BiomeNoise.Ages, x, z, 90),
        );
    }

    //  The track's grid covers the valley's 2,400 m map with room for a
    //  larger one. A square lists its legs at its first read, so a square
    //  nobody reads costs only its slots. A read past the grid, or on a
    //  track whose grid would pass its budget, measures every leg.
    const trackGridHalf = 2048;
    const trackSquareSize = 32;
    const trackGridSide = (2 * trackGridHalf) / trackSquareSize;
    //  The most slots the grid may hold, one for each leg in each square,
    //  4 MB of indices: at most 128 legs in 16,384 squares.
    const trackGridBudget = 2 ** 21;
    let trackGrid: ReturnType<typeof createTrackGrid> | undefined;

    //  Each of the track's legs: where it starts, its run and its length
    //  squared, read once rather than at every point.
    const trackLegs = trackPoints.slice(1).map(([bx, bz], index) => {
        const [ax, az] = trackPoints[index];
        const dx = bx - ax;
        const dz = bz - az;
        const lengthSquared = dx * dx + dz * dz;

        function measureDistanceToLeg(x: number, z: number) {
            const along = MathUtils.clamp(
                ((x - ax) * dx + (z - az) * dz) / lengthSquared,
                0,
                1,
            );
            return measureLength(x - ax - along * dx, z - az - along * dz);
        }

        return { ax, az, dx, dz, lengthSquared, measureDistanceToLeg };
    });

    /** The grid with no square listed yet, or null where it would pass its
     *  budget or a leg would break the bound that prunes it. */
    function createTrackGrid() {
        const squares = trackGridSide * trackGridSide;
        //  Before anything is made, so a dense track costs nothing here.
        if (
            trackLegs.length === 0 ||
            squares * trackLegs.length > trackGridBudget
        )
            return null;
        //  A zero-length leg can make the whole scan return NaN. Bound
        //  the coordinates so rounding in the projection stays within
        //  the margin used to prune the grid.
        const maxTrackCoordinate = 2 ** 20;
        if (
            trackLegs.some(
                ({ ax, az, dx, dz, lengthSquared }) =>
                    !(
                        lengthSquared > 0 &&
                        Math.max(
                            Math.abs(ax),
                            Math.abs(az),
                            Math.abs(dx),
                            Math.abs(dz),
                        ) <= maxTrackCoordinate
                    ),
            )
        )
            return null;
        return {
            //  Each square's count of legs, or -1 before its first read.
            counts: new Int32Array(squares).fill(-1),
            //  Each square's legs, in a run of one slot for each leg.
            legs: new Uint16Array(squares * trackLegs.length),
            lowerBounds: new Float64Array(trackLegs.length),
        };
    }

    /** Lists the legs that may be nearest somewhere in a square: each leg
     *  whose lower bound there, its distance at the centre less half the
     *  diagonal, is at most the smallest upper bound, a leg's largest
     *  distance at the corners. */
    function indexTrackSquare(
        grid: NonNullable<typeof trackGrid>,
        square: number,
    ) {
        const { counts, legs, lowerBounds } = grid;
        const row = Math.floor(square / trackGridSide);
        const column = square - row * trackGridSide;
        const minX = column * trackSquareSize - trackGridHalf;
        const maxX = minX + trackSquareSize;
        const minZ = row * trackSquareSize - trackGridHalf;
        const maxZ = minZ + trackSquareSize;
        const halfSquare = trackSquareSize / 2;
        const halfDiagonal = measureLength(halfSquare, halfSquare);
        let bestUpper = Infinity;
        //  Distance to a segment is convex and changes by at most the
        //  distance moved, so the corners and centre bound it.
        for (let index = 0; index < trackLegs.length; index++) {
            const { measureDistanceToLeg } = trackLegs[index];
            const upper = Math.max(
                measureDistanceToLeg(minX, minZ),
                measureDistanceToLeg(maxX, minZ),
                measureDistanceToLeg(minX, maxZ),
                measureDistanceToLeg(maxX, maxZ),
            );
            bestUpper = Math.min(bestUpper, upper);
            lowerBounds[index] =
                measureDistanceToLeg(minX + halfSquare, minZ + halfSquare) -
                halfDiagonal;
        }
        const from = square * trackLegs.length;
        let count = 0;
        for (let index = 0; index < trackLegs.length; index++)
            if (lowerBounds[index] <= bestUpper + 1e-6)
                legs[from + count++] = index;
        counts[square] = count;
    }

    /** Metres from a map point to the track's middle line. */
    function readTrackDistance(x: number, z: number) {
        let nearest = Infinity;
        if (
            Number.isFinite(x) &&
            Number.isFinite(z) &&
            Math.abs(x) <= trackGridHalf &&
            Math.abs(z) <= trackGridHalf
        ) {
            if (trackGrid === undefined) trackGrid = createTrackGrid();
            if (trackGrid) {
                const column = Math.min(
                    trackGridSide - 1,
                    Math.floor((x + trackGridHalf) / trackSquareSize),
                );
                const row = Math.min(
                    trackGridSide - 1,
                    Math.floor((z + trackGridHalf) / trackSquareSize),
                );
                const square = row * trackGridSide + column;
                if (trackGrid.counts[square] < 0)
                    indexTrackSquare(trackGrid, square);
                const { counts, legs } = trackGrid;
                const from = square * trackLegs.length;
                const end = from + counts[square];
                for (let index = from; index < end; index++)
                    nearest = Math.min(
                        nearest,
                        trackLegs[legs[index]].measureDistanceToLeg(x, z),
                    );
                return nearest;
            }
        }
        for (const leg of trackLegs)
            nearest = Math.min(nearest, leg.measureDistanceToLeg(x, z));
        return nearest;
    }

    /** The substrate at a map point under a canopy cover, and how much of
     *  the duff shows over the lawn at the drip line, 0 to 1. A paint of
     *  `cell` metre cells keeps the worn line at least a cell wide, so a
     *  line narrower than a cell still runs unbroken. */
    function readSubstrate(
        x: number,
        z: number,
        slope: number,
        cover: number,
        cell = 0,
    ): { substrate: Substrate; duff: number } {
        const fromTrack = readTrackDistance(x, z);
        const half = Math.max(track.half, 0.55 * cell);
        //  The line widened to a cell takes the margin's width first.
        const margin = Math.max(
            MathUtils.lerp(
                track.margin.min,
                track.margin.max,
                sampleBiomeNoise(BiomeNoise.Margin, x, z, 3),
            ) -
                (half - track.half),
            0,
        );
        const ragged =
            0.1 * (sampleBiomeNoise(BiomeNoise.TrackEdge, x, z, 1.5) - 0.5);
        if (fromTrack < half + ragged)
            return { substrate: Substrate.Track, duff: 0 };
        const open = readOpen(x, z, slope);
        const duff = MathUtils.smoothstep(
            cover + 0.15 * (sampleBiomeNoise(BiomeNoise.Drip, x, z, 4) - 0.5),
            canopy.open,
            canopy.closed,
        );
        if (fromTrack < half + margin + ragged)
            return { substrate: Substrate.Margin, duff };
        if (duff > 0.98) return { substrate: Substrate.Duff, duff: 1 };
        if (isForestGround(x, z, slope))
            return { substrate: Substrate.ForestGround, duff };
        //  Tall meadow in the open where nothing has trodden it: patches
        //  some 20 m across, off the track's first 1.5 m.
        const isTallMeadow =
            open > 0.6 &&
            fromTrack > 1.5 &&
            sampleBiomeNoise(BiomeNoise.TallMeadow, x, z, 20) > 0.55;
        return {
            substrate: isTallMeadow ? Substrate.Meadow : Substrate.Lawn,
            duff,
        };
    }

    /** The walk features over the map, on the landmarks' draws at their
     *  own key: one a cell of the lattice, off the clearing, the track
     *  and the cut's bare ground. They depend on no ground, so the stand
     *  can read them as it stands. */
    const walkFeatureList: WalkFeaturePiece[] = (() => {
        const pieces: WalkFeaturePiece[] = [];
        const { step, spread } = walkFeatures;
        const key = readDrawKey(BiomeDraw.Landmarks) + 7;
        const cells = Math.ceil(300 / step);
        for (let column = -cells; column < cells; column++)
            for (let row = -cells; row < cells; row++) {
                const draw = (index: number) =>
                    hashNumbers(column, row, key + index);
                if (draw(0) > walkFeatures.chance) continue;
                const x = (column + 0.5 + spread * (draw(1) - 0.5)) * step;
                const z = (row + 0.5 + spread * (draw(2) - 0.5)) * step;
                if (readClearing(x, z) > 0) continue;
                if (readCut(x, z) > 0 && readFromCut(x, z) < cut.bare) continue;
                if (readTrackDistance(x, z) < landmarks.offTrack) continue;
                let left = draw(3);
                let kind: WalkFeature = WalkFeature.Veteran;
                for (const [each, share] of walkFeatures.shares) {
                    left -= share;
                    if (left < 0) {
                        kind = each;
                        break;
                    }
                }
                //  A glade only where a grove would close over it, outside
                //  the closed view the spawn looks down, which runs
                //  unbroken; there the walk meets fallen logs instead, and on
                //  open ground an outcrop.
                if (kind === WalkFeature.Glade && readClosedView(x, z) > 0)
                    kind = WalkFeature.Deadfall;
                if (
                    kind === WalkFeature.Glade &&
                    (readOpen(x, z) >= forestGroundBelow || readCut(x, z) > 0)
                )
                    kind = WalkFeature.Outcrop;
                const { glade } = walkFeatures;
                pieces.push({
                    kind,
                    x,
                    z,
                    radius:
                        kind === WalkFeature.Glade
                            ? MathUtils.lerp(glade.min, glade.max, draw(4))
                            : walkFeatures.reach / 2,
                    yaw: draw(5) * 360,
                    pick: draw(6),
                });
            }
        return pieces;
    })();

    /** How far inside a walk feature's glade a map point lies: 1 inside,
     *  0 out, over its ragged edge. */
    function readGlade(x: number, z: number) {
        let inside = 0;
        for (const piece of walkFeatureList) {
            if (piece.kind !== WalkFeature.Glade) continue;
            const out = measureLength(x - piece.x, z - piece.z);
            if (out > piece.radius + walkFeatures.glade.ragged) continue;
            const edge =
                piece.radius +
                walkFeatures.glade.ragged *
                    (sampleBiomeNoise(BiomeNoise.ClearingEdge, x, z, 5) - 0.5) *
                    2;
            inside = Math.max(
                inside,
                1 - MathUtils.smoothstep(out, edge - 2, edge),
            );
        }
        return inside;
    }

    /** The stand's kind at a map point, how far into an old stand and
     *  into a thicket it lies, and how far into an opening, each 0 to 1. A
     *  walk feature's glade and an opening the size of a clearing are
     *  clearings, and lose the stand round them. */
    function readStand(x: number, z: number, slope: number) {
        const age = readStandAge(x, z);
        const opening = Math.max(readGlade(x, z), readOpenClearing(x, z));
        const isOpen =
            opening > 0.5 ||
            readOpen(x, z, slope) > standKinds.clearing ||
            readClearing(x, z) > 0.5 ||
            readCut(x, z) > 0.5;
        const oldGrowth =
            (1 - opening) *
            MathUtils.smoothstep(
                age,
                standKinds.oldGrowthFrom - standKinds.fade,
                standKinds.oldGrowthFrom + standKinds.fade,
            );
        const thicket =
            (1 - opening) *
            (1 -
                MathUtils.smoothstep(
                    age,
                    standKinds.thicketBelow - standKinds.fade,
                    standKinds.thicketBelow + standKinds.fade,
                ));
        const kind = isOpen
            ? StandKind.Clearing
            : oldGrowth > 0.5
              ? StandKind.OldGrowth
              : thicket > 0.5
                ? StandKind.Thicket
                : StandKind.Mature;
        return { kind, oldGrowth, thicket, opening };
    }

    /** The floor at a map point under a canopy cover and the floor's
     *  light (`createFloorLight`): the substrate the light leaves, the
     *  stand's kind and the shares of what grows over it. A paint of
     *  `cell` metre cells keeps the worn line a cell wide. */
    function readFloor(
        x: number,
        z: number,
        slope: number,
        cover: number,
        light: number,
        cell = 0,
    ): FloorResult {
        const { substrate: open, duff } = readSubstrate(
            x,
            z,
            slope,
            cover,
            cell,
        );
        //  An opening takes the sun, and its stand holds no grass back.
        const stand = readStand(x, z, slope);
        light = Math.max(light, stand.opening);
        const mix: FloorResult = {
            substrate: open,
            stand: stand.kind,
            grass: 0,
            bilberry: 0,
            patch: 0,
            duff,
        };
        if (open === Substrate.Track || open === Substrate.Margin) return mix;
        //  Moss and litter in patches, read off the ground patches' field
        //  at another place, so the two never line up.
        mix.patch =
            floorByLight.patches.most *
            MathUtils.smoothstep(
                sampleBiomeNoise(
                    BiomeNoise.GroundPatches,
                    x + 311,
                    z - 77,
                    floorByLight.patches.size,
                ),
                floorByLight.patches.from,
                floorByLight.patches.to,
            );
        const { bilberry } = floorByLight;
        const bilberryLight =
            MathUtils.smoothstep(
                light,
                bilberry.light.from,
                bilberry.light.to,
            ) *
            (1 -
                MathUtils.smoothstep(
                    light,
                    bilberry.light.fadeFrom,
                    bilberry.light.fadeTo,
                ));
        mix.bilberry =
            bilberry.most *
            MathUtils.lerp(bilberry.mature, 1, stand.oldGrowth) *
            (1 - stand.thicket) *
            bilberryLight *
            MathUtils.smoothstep(
                sampleBiomeNoise(
                    BiomeNoise.Colonies,
                    x - 613,
                    z + 457,
                    bilberry.size,
                ),
                bilberry.from,
                bilberry.to,
            );
        if (open === Substrate.Duff || light < floorByLight.duffBelow) {
            mix.substrate = Substrate.Duff;
            return mix;
        }
        if (open === Substrate.ForestGround) {
            const shift =
                floorByLight.oldShift * stand.oldGrowth +
                floorByLight.thicketShift * stand.thicket;
            mix.grass = MathUtils.smoothstep(
                light,
                floorByLight.grass.from + shift,
                floorByLight.grass.to + shift,
            );
            return mix;
        }
        //  Open ground: the lawn, giving way to the grove's floor at the
        //  canopy's edge.
        mix.grass = MathUtils.smoothstep(
            light,
            floorByLight.edge.from,
            floorByLight.edge.to,
        );
        return mix;
    }

    /** How much of the lawn at a map point is a herb colony, 0 to 1. */
    function readHerbColony(x: number, z: number) {
        const field =
            0.7 *
                sampleBiomeNoise(BiomeNoise.Colonies, x, z, herbColonies.size) +
            0.3 *
                sampleBiomeNoise(
                    BiomeNoise.ColonyEdges,
                    x,
                    z,
                    herbColonies.size / 2.5,
                );
        return (
            herbColonies.most *
            MathUtils.smoothstep(field, herbColonies.from, herbColonies.to)
        );
    }

    /** How much of a grove's open ground at a map point is a litter
     *  patch, 0 to 1. */
    function readGroundPatch(x: number, z: number) {
        return (
            groundPatches.most *
            MathUtils.smoothstep(
                sampleBiomeNoise(
                    BiomeNoise.GroundPatches,
                    x,
                    z,
                    groundPatches.size,
                ),
                groundPatches.from,
                groundPatches.to,
            )
        );
    }

    /** A tree's crown radius in metres, from its height and age. */
    function readCrownRadius(height: number, age: number) {
        return age >= oldGrowthFrom
            ? options.crowns.old * height * oldGrowthWiden
            : options.crowns.young * height;
    }

    /** The crowns trees cast, each at the radius the stand's spacing
     *  reads: the stand's, and the regeneration's at a young tree's share. */
    function listCrowns(
        trees: { x: number; z: number; height: number; age?: number }[],
    ): CanopyCrown[] {
        return trees.map(({ x, z, height, age = 1 }) => ({
            x,
            z,
            radius: readCrownRadius(height, age),
        }));
    }

    /** Every tree the rules stand within `reach` metres of the map's
     *  middle, each cell its own seeded draws, so a change to one rule's
     *  numbers moves only what it decides. Two trunks stand apart by their
     *  crowns, within a cohort and across two. `emptyMore` empties more
     *  cohorts once the stand has stood, so a thinner stand keeps High's
     *  places. Past the map's edge the ground is read at the edge; `keep`
     *  decides those. */
    function listStand(
        ground: BiomeGround,
        reach: number,
        keep: (x: number, z: number) => boolean,
        emptyMore = 0,
    ): StandTree[] {
        const trees: StandTree[] = [];
        //  Every tree stood, kept or thinned, by 8 m cell, for the check
        //  across cohorts, and the widest crown among them.
        const near = new Map<string, StandTree[]>();
        const bucket = 8;
        const nearKey = (column: number, row: number) => `${column},${row}`;
        let widest = 0;
        /** How far apart two crowns stand at a point, closer inside the
         *  closed view. */
        const readApart = (x: number, z: number) =>
            MathUtils.lerp(
                cohorts.crownsApart,
                cohorts.closedApart,
                readClosedCanopy(x, z),
            );
        const isClearOfStand = (x: number, z: number, radius: number) => {
            const apart = readApart(x, z);
            const reachOut = apart * (radius + widest);
            const column = Math.floor(x / bucket);
            const row = Math.floor(z / bucket);
            const cellsOut = Math.ceil(reachOut / bucket);
            for (let dx = -cellsOut; dx <= cellsOut; dx++)
                for (let dz = -cellsOut; dz <= cellsOut; dz++)
                    for (const tree of near.get(
                        nearKey(column + dx, row + dz),
                    ) ?? [])
                        if (
                            measureLength(tree.x - x, tree.z - z) <
                            apart *
                                (radius +
                                    readCrownRadius(tree.height, tree.age))
                        )
                            return false;
            return true;
        };
        const addTree = (tree: StandTree, isThinned = false) => {
            const cell = nearKey(
                Math.floor(tree.x / bucket),
                Math.floor(tree.z / bucket),
            );
            near.set(cell, [...(near.get(cell) ?? []), tree]);
            widest = Math.max(widest, readCrownRadius(tree.height, tree.age));
            if (!isThinned) trees.push(tree);
        };
        const key = readDrawKey(BiomeDraw.Stand);
        //  The cut's seed trees stand first, and the cohorts round them.
        cut.seedTrees.forEach(([right, ahead, age], index) => {
            const [x, z] = fromRegion(cut, right, ahead);
            if (!keep(x, z)) return;
            addTree({
                x,
                z,
                age,
                height: cohorts.height * age,
                pick: hashNumbers(index, key, 17),
            });
        });
        const cells = Math.ceil(reach / cohorts.step);
        for (let column = -cells; column < cells; column++)
            for (let row = -cells; row < cells; row++) {
                const draw = (index: number) =>
                    hashNumbers(column, row, key + index);
                const middle: [number, number] = [
                    (column + draw(0)) * cohorts.step,
                    (row + draw(1)) * cohorts.step,
                ];
                if (measureLength(...middle) > reach) continue;
                if (!keep(...middle)) continue;
                const inside =
                    Math.abs(middle[0]) < ground.half &&
                    Math.abs(middle[1]) < ground.half;
                const slope = inside ? ground.readSlope(...middle) : 0;
                const emptyDraw = draw(2) - readOpen(...middle, slope);
                const closed = readClosedView(...middle);
                const empty = MathUtils.lerp(
                    cohorts.empty,
                    cohorts.closedEmpty,
                    closed,
                );
                if (emptyDraw < empty) continue;
                //  A quality that thins the stand drops whole cohorts after
                //  they stood, so the rest stand where High's do.
                const isThinned = emptyDraw < empty + emptyMore;
                const age = MathUtils.clamp(
                    readStandAge(...middle) +
                        cohorts.spread * (2 * draw(3) - 1),
                    0.5,
                    1.3,
                );
                const crown = readCrownRadius(cohorts.height * age, age);
                const count =
                    cohorts.smallest +
                    Math.floor(
                        draw(4) * (cohorts.largest - cohorts.smallest + 1),
                    ) +
                    Math.round(closed * cohorts.closedMore) +
                    Math.round(
                        readClosedCanopy(...middle) * cohorts.canopyMore,
                    );
                const survivor = draw(5) < cohorts.survivors;
                const points: [number, number][] = [];
                for (
                    let tries = 0;
                    points.length < count && tries < 40;
                    tries++
                ) {
                    const angle = draw(10 + 2 * tries) * Math.PI * 2;
                    const out =
                        (cohorts.reach + closed * cohorts.closedReach) *
                        Math.sqrt(draw(11 + 2 * tries));
                    const point: [number, number] = [
                        middle[0] + cosine(angle) * out,
                        middle[1] + sine(angle) * out,
                    ];
                    if (
                        points.every(
                            ([x, z]) =>
                                measureLength(x - point[0], z - point[1]) >=
                                readApart(...middle) * 2 * crown,
                        )
                    )
                        points.push(point);
                }
                points.forEach(([x, z], index) => {
                    if (readClearing(x, z) > 0.5) return;
                    if (readGlade(x, z) > 0.5) return;
                    if (readTrackDistance(x, z) < cohorts.offTrack) return;
                    const isInCut = readCut(x, z) > 0.5;
                    if (isInCut && readFromCut(x, z) < cut.bare) return;
                    const treeAge = isInCut
                        ? Math.min(age, cut.regrowth)
                        : survivor && index === 0
                          ? cohorts.survivorAge
                          : age;
                    const tree = {
                        x,
                        z,
                        age: treeAge,
                        height:
                            cohorts.height *
                            treeAge *
                            //  Each tree its own height, 0.65 to 1.3 of
                            //  its cohort's age.
                            (0.65 + 0.65 * draw(100 + index)),
                        pick: draw(200 + index),
                    };
                    //  A neighbouring cohort's crowns already stand here.
                    if (
                        !isClearOfStand(
                            x,
                            z,
                            readCrownRadius(tree.height, tree.age),
                        )
                    )
                        return;
                    addTree(tree, isThinned);
                });
            }
        for (const { right, ahead, height, pick } of options.handStand ?? []) {
            const [x, z] = fromRegion(options.spawn, right, ahead);
            if (keep(x, z))
                trees.push({ x, z, height, age: oldGrowthFrom + 0.05, pick });
        }
        return trees;
    }

    /** The stand and tall regeneration sites used to space young growth and granite. */
    function listPlantingSpacing(
        stand: StandTree[],
        young: YoungTree[],
    ): SolidTrunk[] {
        return [
            ...stand,
            ...young.filter((tree) => tree.height > regeneration.youngMax),
        ];
    }

    /** Keep the log rolls previously used by the longer log, at their original density. */
    function listFallenLogs(
        ground: BiomeGround,
        stand: StandTree[],
    ): FallenLog[] {
        const pieces: FallenLog[] = [];
        // The log used the third slot in this hash. Its key preserves the layout.
        const key = readDrawKey(BiomeDraw.DeadWood) + 62;
        const edge = ground.half - 1;
        const trunkCheck = createTrunkCheck(stand);
        for (const tree of stand) {
            const draw = (index: number) =>
                hashNumbers(
                    Math.round(tree.x * 10),
                    Math.round(tree.z * 10),
                    key + index,
                );
            const pick = draw(5);
            if (pick >= 0.5) continue;
            const angle = draw(0) * Math.PI * 2;
            const out =
                readCrownRadius(tree.height, tree.age) *
                MathUtils.lerp(
                    fallenLogs.reach.min,
                    fallenLogs.reach.max,
                    draw(1),
                );
            const x = tree.x + cosine(angle) * out;
            const z = tree.z + sine(angle) * out;
            if (Math.abs(x) > edge || Math.abs(z) > edge) continue;
            if (readClearing(x, z) > 0.2 || readCut(x, z) > 0.2) continue;
            if (readTrackDistance(x, z) < 2) continue;
            if (ground.readSlope(x, z) > fallenFlatterThan) continue;
            const chance =
                fallenLogs.perTree *
                (1 + (fallenLogs.darkMore - 1) * readDark(x, z));
            if (draw(2) > chance) continue;
            const yaw =
                draw(3) < fallenLogs.fallShare
                    ? fallenLogs.fallToward +
                      fallenLogs.fallSpread * (2 * draw(4) - 1)
                    : draw(4) * 360;
            const piece = { x, z, yaw, pick };
            if (
                trunkCheck.isSpanClear(
                    readLogSpan(piece, readLogScale(pick)),
                    fallenLogs.trunkClear,
                )
            )
                pieces.push(piece);
        }
        return pieces;
    }

    function listGranite(ground: BiomeGround, reach: number): GranitePiece[] {
        const pieces: GranitePiece[] = [];
        const cells = Math.ceil(reach / granite.step);
        const key = readDrawKey(BiomeDraw.Granite);
        for (let column = -cells; column < cells; column++)
            for (let row = -cells; row < cells; row++) {
                const draw = (index: number) =>
                    hashNumbers(column, row, key + index);
                const x = (column + draw(0)) * granite.step;
                const z = (row + draw(1)) * granite.step;
                if (Math.abs(x) >= ground.half || Math.abs(z) >= ground.half)
                    continue;
                if (measureLength(x, z) > reach) continue;
                if (readClearing(x, z) > 0.2) continue;
                if (readTrackDistance(x, z) < 3) continue;
                const slope = ground.readSlope(x, z);
                const rock = readGranite(x, z, slope);
                //  A face past the steep rule is outcrop: every cell holds
                //  a cluster of two to four, spread wider, so the face
                //  reads as broken rock and not as one smooth grey dome.
                const isFace = slope > graniteFaceAbove;
                if (!isFace && draw(2) > granite.chance * rock) continue;
                const count = isFace
                    ? 2 + Math.floor(draw(3) * 3)
                    : 1 + Math.floor(draw(3) * 3);
                addGraniteCluster(pieces, draw, x, z, {
                    count,
                    spread: isFace ? 4.5 : 2.5,
                    isFace,
                    scale: granite.scale,
                });
            }
        return pieces;
    }

    /** The low ledges a steep face breaks into between its boulders, on a
     *  finer lattice of their own, so a face along the track reads as
     *  broken rock and not as one smooth slope. The dressing draws them
     *  and makes them solid as it does the granite; they are no gathering
     *  site, so the rock sites stay `listGranite`'s. */
    function listGraniteLedges(
        ground: BiomeGround,
        reach: number,
    ): GranitePiece[] {
        const pieces: GranitePiece[] = [];
        const cells = Math.ceil(reach / granite.faceStep);
        const key = readDrawKey(BiomeDraw.Granite) + 7;
        for (let column = -cells; column < cells; column++)
            for (let row = -cells; row < cells; row++) {
                const draw = (index: number) =>
                    hashNumbers(column, row, key + index);
                const x = (column + draw(0)) * granite.faceStep;
                const z = (row + draw(1)) * granite.faceStep;
                if (Math.abs(x) >= ground.half || Math.abs(z) >= ground.half)
                    continue;
                if (measureLength(x, z) > reach) continue;
                if (readClearing(x, z) > 0.2) continue;
                if (ground.readSlope(x, z) <= graniteFaceAbove) continue;
                const { min, max } = granite.faceCount;
                addGraniteCluster(pieces, draw, x, z, {
                    count: min + Math.floor(draw(3) * (max - min + 1)),
                    spread: granite.faceSpread,
                    isFace: true,
                    scale: granite.faceScale,
                });
            }
        return pieces;
    }

    /** A cluster of `count` boulders round (x, z) into `pieces`, the first
     *  at its middle and the rest 2 to 2 + `spread` metres out, each kept
     *  off the track by its reach. */
    function addGraniteCluster(
        pieces: GranitePiece[],
        draw: (index: number) => number,
        x: number,
        z: number,
        cluster: {
            count: number;
            spread: number;
            isFace: boolean;
            scale: { min: number; max: number };
        },
    ) {
        for (let index = 0; index < cluster.count; index++) {
            const angle = draw(10 + index) * Math.PI * 2;
            const out = index === 0 ? 0 : 2 + cluster.spread * draw(20 + index);
            const scale = MathUtils.lerp(
                cluster.scale.min,
                cluster.scale.max,
                draw(30 + index) * (index === 0 ? 1 : 0.6),
            );
            const pieceX = x + cosine(angle) * out;
            const pieceZ = z + sine(angle) * out;
            if (
                readTrackDistance(pieceX, pieceZ) <
                granite.trackClearance + granite.reachPerScale * scale
            )
                continue;
            pieces.push({
                x: pieceX,
                z: pieceZ,
                scale,
                pick: draw(40 + index),
                isFace: cluster.isFace,
            });
        }
    }

    /** The landmarks over the map: lawn, meadow, the cut and a grove's
     *  ground, outside the hero clearing, off the track, off the granite
     *  faces and under no closed crown. */
    function listLandmarks(
        ground: BiomeGround,
        readCanopy: CanopyRead,
        trunks: SolidTrunk[],
    ): LandmarkPiece[] {
        const pieces: LandmarkPiece[] = [];
        const trunkCheck = createTrunkCheck(trunks);
        const cells = Math.floor(ground.half / landmarks.step);
        const key = readDrawKey(BiomeDraw.Landmarks);
        for (let column = -cells; column < cells; column++)
            for (let row = -cells; row < cells; row++) {
                const draw = (index: number) =>
                    hashNumbers(column, row, key + index);
                const x = (column + 0.15 + 0.7 * draw(1)) * landmarks.step;
                const z = (row + 0.15 + 0.7 * draw(2)) * landmarks.step;
                const gather = MathUtils.smoothstep(
                    sampleBiomeNoise(
                        BiomeNoise.Landmarks,
                        x,
                        z,
                        landmarks.cluster.size,
                    ),
                    landmarks.cluster.from,
                    landmarks.cluster.to,
                );
                if (draw(0) > landmarks.chance * gather) continue;
                if (readClearing(x, z) > 0.2) continue;
                if (readTrackDistance(x, z) < landmarks.offTrack) continue;
                const cover = readCanopy(x, z);
                if (cover > canopy.closed) continue;
                const slope = ground.readSlope(x, z);
                if (slope > graniteFaceAbove) continue;
                let left = draw(3);
                let kind: Landmark = Landmark.Shrubs;
                for (const [each, share] of landmarks.shares) {
                    left -= share;
                    if (left < 0) {
                        kind = each;
                        break;
                    }
                }
                //  A trunk lies only where it can lie flat, and young growth
                //  stands only where the light reaches.
                if (kind === Landmark.Deadfall && slope > fallenFlatterThan)
                    kind = Landmark.Rocks;
                const isLiving =
                    kind === Landmark.Saplings || kind === Landmark.Shrubs;
                if (isLiving && cover > canopy.open) kind = Landmark.Rocks;
                const piece = { kind, x, z, yaw: draw(4) * 360, pick: draw(5) };
                //  Clear of the stand's trunks: a group's reach round its
                //  middle, and a fallen trunk along its length.
                const isClear =
                    kind === Landmark.Deadfall
                        ? trunkCheck.isSpanClear(
                              readLogSpan(
                                  piece,
                                  readLogScale(0.25 * piece.pick),
                              ),
                              fallenLogs.trunkClear,
                          )
                        : trunkCheck.isPointClear(x, z, landmarks.trunkClear);
                if (isClear) pieces.push(piece);
            }
        return pieces;
    }

    /** The regeneration over the map: young spruces in groups in a
     *  grove's gaps, off the track, under no crown. */
    function listRegeneration(
        ground: BiomeGround,
        readCanopy: CanopyRead,
    ): YoungTree[] {
        const trees: YoungTree[] = [];
        const cells = Math.floor(ground.half / regeneration.step);
        const key = readDrawKey(BiomeDraw.Regeneration);
        for (let column = -cells; column < cells; column++)
            for (let row = -cells; row < cells; row++) {
                const draw = (index: number) =>
                    hashNumbers(column, row, key + index);
                if (draw(0) > regeneration.chance) continue;
                const x = (column + draw(1)) * regeneration.step;
                const z = (row + draw(2)) * regeneration.step;
                const count =
                    regeneration.count.min +
                    Math.floor(
                        draw(3) *
                            (regeneration.count.max -
                                regeneration.count.min +
                                1),
                    );
                for (let index = 0; index < count; index++) {
                    const angle = draw(10 + index) * Math.PI * 2;
                    const out =
                        index === 0
                            ? 0
                            : regeneration.reach *
                              (0.4 + 0.6 * draw(20 + index));
                    const treeX = x + cosine(angle) * out;
                    const treeZ = z + sine(angle) * out;
                    if (Math.abs(treeX) >= ground.half - 1) continue;
                    if (Math.abs(treeZ) >= ground.half - 1) continue;
                    const slope = ground.readSlope(treeX, treeZ);
                    if (!isForestGround(treeX, treeZ, slope)) continue;
                    if (readGlade(treeX, treeZ) > 0) continue;
                    if (slope > graniteFaceAbove) continue;
                    if (readCanopy(treeX, treeZ) > canopy.open) continue;
                    const height = MathUtils.lerp(
                        regeneration.height.min,
                        regeneration.height.max,
                        draw(30 + index) ** 1.2,
                    );
                    const fromTrack = readTrackDistance(treeX, treeZ);
                    if (fromTrack < cohorts.offTrack) continue;
                    //  Keep the original clearance for regeneration sites.
                    if (
                        height < regeneration.limbedFrom &&
                        !isYoungClearOfTrack(
                            fromTrack,
                            height,
                            height > regeneration.youngMax
                                ? regeneration.reservedCrownShare
                                : undefined,
                        )
                    )
                        continue;
                    trees.push({
                        x: treeX,
                        z: treeZ,
                        height,
                        pick: draw(40 + index),
                    });
                }
            }
        return trees;
    }

    /** The bowl's understory: the young pines' clumps at the adults' drip
     *  lines, by a hash of each adult's place.
     *  A clump that cannot keep its crowns off the track, the clearing and
     *  the steep turns to the trunk's other sides before it is left out. */
    function listBowlUnderstory(
        ground: BiomeGround,
        stand: StandTree[],
    ): BowlClump[] {
        const rule = bowlUnderstory;
        const key = readDrawKey(BiomeDraw.Understory);
        const trunks = createTrunkCheck(stand);
        const bucket = rule.apart;
        const taken = new Map<string, { x: number; z: number }[]>();
        const cellKey = (x: number, z: number) =>
            `${Math.floor(x / bucket)},${Math.floor(z / bucket)}`;
        const isApart = (x: number, z: number) => {
            for (let dx = -1; dx <= 1; dx++)
                for (let dz = -1; dz <= 1; dz++)
                    for (const other of taken.get(
                        cellKey(x + dx * bucket, z + dz * bucket),
                    ) ?? [])
                        if (measureLength(other.x - x, other.z - z) < bucket)
                            return false;
            return true;
        };
        const isInMap = (x: number, z: number) =>
            Math.abs(x) < ground.half - 1 && Math.abs(z) < ground.half - 1;
        const isPineGround = (x: number, z: number, height: number) =>
            isInMap(x, z) &&
            ground.readSlope(x, z) <= rule.steeperThan &&
            readClearing(x, z) < 0.3 &&
            readGlade(x, z) === 0 &&
            isYoungClearOfTrack(readTrackDistance(x, z), height) &&
            trunks.isPointClear(x, z, 0.4);
        /** A clump's log, `angle` the bearing from its adult, or none
         *  where the draw, the track or a trunk leaves no room. */
        const placeBowlLog = (
            x: number,
            z: number,
            angle: number,
            salt: number,
            draw: (salt: number) => number,
        ): FallenLog | undefined => {
            if (draw(salt + 120) > rule.logs.share) return undefined;
            const out = MathUtils.lerp(
                rule.logs.out.min,
                rule.logs.out.max,
                draw(salt + 121),
            );
            const logX = x + cosine(angle) * out;
            const logZ = z + sine(angle) * out;
            if (!isInMap(logX, logZ)) return undefined;
            //  Along the contour: across the ground's fall line.
            const fallX =
                ground.readHeight(logX + 1, logZ) -
                ground.readHeight(logX - 1, logZ);
            const fallZ =
                ground.readHeight(logX, logZ + 1) -
                ground.readHeight(logX, logZ - 1);
            const alongX = -fallZ;
            const alongZ = fallX;
            const flip = draw(salt + 122) < 0.5 ? 1 : -1;
            const turn = Math.atan2(-alongZ * flip, alongX * flip);
            const piece: FallenLog = {
                x: logX,
                z: logZ,
                yaw: (-turn * 180) / Math.PI,
                pick: draw(salt + 123),
            };
            const span = readLogSpan(piece, readLogScale(piece.pick));
            for (const along of [span.from, 0, span.to]) {
                const spanX = logX + cosine(turn) * along;
                const spanZ = logZ - sine(turn) * along;
                if (readTrackDistance(spanX, spanZ) < 2.5) return undefined;
                if (readClearing(spanX, spanZ) > 0.3) return undefined;
            }
            if (!trunks.isSpanClear(span, 0.3)) return undefined;
            return piece;
        };
        const clumps: BowlClump[] = [];
        for (const trunk of stand) {
            if (trunk.height < rule.adultFrom) continue;
            const fromMiddle = measureLength(trunk.x, trunk.z);
            if (fromMiddle < rule.from || fromMiddle > rule.reach) continue;
            const draw = (salt: number) =>
                hashNumbers(
                    Math.round(trunk.x * 100),
                    Math.round(trunk.z * 100),
                    key + salt,
                );
            const crown = readCrownRadius(trunk.height, trunk.age);
            //  Its clumps: a first, and now and then a second on another
            //  side.
            const clumpCount =
                (draw(2) < rule.chance ? 1 : 0) +
                (draw(3) < rule.second ? 1 : 0);
            let side = 0;
            for (let made = 0; made < clumpCount && side < 6; side++) {
                const salt = 1000 * (side + 1);
                const angle = (draw(4) + side / 6) * Math.PI * 2;
                const out =
                    crown *
                    MathUtils.lerp(rule.drip.min, rule.drip.max, draw(salt));
                const x = trunk.x + cosine(angle) * out;
                const z = trunk.z + sine(angle) * out;
                if (!isApart(x, z)) continue;
                const count =
                    rule.count.min +
                    Math.floor(
                        draw(salt + 1) * (rule.count.max - rule.count.min + 1),
                    );
                const pines: YoungTree[] = [];
                for (let index = 0; index < count; index++) {
                    const turn = draw(salt + 10 + index) * Math.PI * 2;
                    const reach =
                        index === 0
                            ? 0
                            : rule.spread *
                              (0.5 + 0.5 * draw(salt + 20 + index));
                    const pineX = x + cosine(turn) * reach;
                    const pineZ = z + sine(turn) * reach;
                    //  Tallest at the middle, shorter to the rim.
                    const middle = 1 - reach / rule.spread;
                    const height = MathUtils.lerp(
                        rule.height.min,
                        rule.height.max,
                        0.4 * draw(salt + 30 + index) +
                            0.6 * middle * draw(salt + 40 + index),
                    );
                    if (!isPineGround(pineX, pineZ, height)) continue;
                    pines.push({
                        x: pineX,
                        z: pineZ,
                        height,
                        pick: draw(salt + 50 + index),
                    });
                }
                if (pines.length < rule.count.min) continue;
                const cell = cellKey(x, z);
                taken.set(cell, [...(taken.get(cell) ?? []), { x, z }]);
                clumps.push({
                    x,
                    z,
                    trunk,
                    pines,
                    log: placeBowlLog(x, z, angle, salt, draw),
                });
                made++;
            }
        }
        return clumps;
    }

    /** A map point as metres right of the spot and ahead of it, in the
     *  spawn view. */
    const toView = (x: number, z: number) => toRegion(options.spawn, x, z);
    /** A point of the spawn view as the map's x and z. */
    const fromView = (right: number, ahead: number) =>
        fromRegion(options.spawn, right, ahead);

    return {
        options,
        toView,
        fromView,
        trackPoints,
        readClearing,
        readCut,
        readLineDistance,
        readLight,
        readDark,
        writeLightMask,
        readOpen,
        readClosedView,
        readClosedCanopy,
        isForestGround,
        readGranite,
        readStandAge,
        readTrackDistance,
        readSubstrate,
        readStand,
        readFloor,
        readGlade,
        listWalkFeatures: () => walkFeatureList,
        readHerbColony,
        readGroundPatch,
        readCrownRadius,
        listCrowns,
        listStand,
        listPlantingSpacing,
        listFallenLogs,
        listGranite,
        listGraniteLedges,
        listLandmarks,
        listRegeneration,
        listBowlUnderstory,
    };
}
