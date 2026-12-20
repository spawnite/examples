import {
    bakeMapImage,
    type MapGroundSample,
    type MapImage,
    type MapPixel,
} from "@spawnite/engine";
import type { World } from "@spawnite/engine/core";
import { MathUtils } from "three";
import { findForestCanopy } from "../forest/forestCanopy";
import {
    Band,
    bandStarts,
    readDepthPastLine,
    type DeepBand,
} from "../gathering/bands";
import { mapHalfSize } from "../lantern/claims";
import {
    createCrownMask,
    drawCrown,
    isCrownOn,
    readCrownWood,
    readCrowns,
    type CrownMask,
} from "./mapCrowns";

//  The valley's ground as the map draws it, a painted survey map over the
//  engine's bake: the meadow ochre, the woods deep green, the water slate
//  blue with a pale shore, a contour every 5 m with a stronger one every
//  25 m, and the Deep's four depths stepping darker and colder past the
//  line. Arc Raiders draws its maps from height data as a topographic plan
//  (its map artist's page, read 2026-11-08), and Valheim colours its map by
//  biome; the depths are this game's own, so where the forest is reads
//  before anything else. The bowl's woods are `mapCrowns.ts`'s crowns.
//  `homeGround.ts` bakes the same paint sharper round the home.

/** Pixels across the baked map: 2 m a pixel over the valley's 2.4 km. */
export const mapPixels = 1200;

/** Metres the canopy's cover is averaged over, so the bowl's lone pines
 *  read as a share of wood. */
const canopyRadius = 10;

/** A colour's three channels, 0 to 255. */
type Rgb = Pick<MapPixel, "r" | "g" | "b">;

/** How a band of the Deep draws: its colour, and the share of it the
 *  ground there takes, so the land's own shape still shows. */
interface BandLook {
    color: Rgb;
    share: number;
}

/** What a pixel's paint reads beside its sample. */
export interface GroundPaint {
    /** Metres past the line, negative inside it. */
    depth: number;
    /** The share of the woods' green it takes, 0 to 1, and that green's
     *  light. */
    wood: number;
    woodLight?: number;
}

/** Each kind of ground's colour on the map, by its material: the meadow's
 *  grasses ochre, each a step apart, the sand paler, the rock grey, the
 *  forest floor a brown olive. A material not named keeps the engine's
 *  colour. */
const groundColors: Readonly<Record<string, Rgb>> = {
    "short-grass": { r: 186, g: 168, b: 118 },
    "herb-lawn": { r: 178, g: 166, b: 114 },
    "wild-grass": { r: 178, g: 158, b: 108 },
    "tall-grass": { r: 168, g: 150, b: 100 },
    "flower-verge": { r: 194, g: 170, b: 118 },
    "edge-grass": { r: 162, g: 146, b: 98 },
    //  The road draws over it as a line, so the trail's 4 m cells stay
    //  under the meadow rather than stepping along it.
    trail: { r: 178, g: 158, b: 108 },
    "lake-sand": { r: 218, g: 198, b: 148 },
    "wet-sand": { r: 186, g: 168, b: 122 },
    shore: { r: 178, g: 162, b: 114 },
    "granite-face": { r: 152, g: 146, b: 134 },
    "forest-ground": { r: 130, g: 120, b: 78 },
    "needle-duff": { r: 124, g: 110, b: 72 },
    "deep-duff": { r: 112, g: 102, b: 70 },
    "thicket-litter": { r: 118, g: 112, b: 72 },
    "lake-bed": { r: 154, g: 144, b: 112 },
};
/** The bowl's woods, the green a closed canopy is pulled to, and the
 *  cover at which a wood starts and is whole. */
const wood: Rgb = { r: 52, g: 70, b: 42 };
const woodFrom = 0.12;
const woodWhole = 0.55;
const woodShare = 0.8;
/** The water at the shore and at depth, the metres to the deepest, and the
 *  pale line at the shore and the depth it reaches. */
const shallowWater = { r: 96, g: 128, b: 134 };
const deepWater = { r: 40, g: 64, b: 78 };
const deepWaterMetres = 7;
const shoreLine = { r: 196, g: 214, b: 206 };
const shoreDepth = 0.35;
/** Metres of height between contours, every fifth an index contour, the
 *  half width of a line in metres on the ground, and the light each keeps. */
const contourMetres = 5;
const indexEvery = 5;
const contourHalfWidth = 0.9;
const contourLight = 0.86;
const indexLight = 0.74;
/** How much a contour lifts the Deep's dark ground, against how much it
 *  darkens the bowl's. */
const deepContourLift = 1.6;
/** The rise over run past which only the index contours draw. */
const steepSlope = 0.9;
/** Each band of the Deep's colour and its share of it, band 1 to 4: each
 *  a clear step darker and colder than the one inside it. The test holds
 *  the step. */
const bandLooks: Readonly<Record<DeepBand, BandLook>> = {
    [Band.First]: { color: { r: 46, g: 62, b: 46 }, share: 0.8 },
    [Band.Second]: { color: { r: 30, g: 47, b: 45 }, share: 0.85 },
    [Band.Third]: { color: { r: 17, g: 33, b: 40 }, share: 0.89 },
    [Band.Fourth]: { color: { r: 7, g: 17, b: 28 }, share: 0.93 },
};
/** The light a closed crown takes of the Deep's ground. */
const deepWoodShade = 0.3;
/** The meadow a road's corridor paints as, the bowl's commonest grass. */
const roadMeadow = "wild-grass";
/** Metres over which the bowl's meadow fades into band 1 at the line, so
 *  the forest's edge reads as a soft treeline rather than a ruled ring. */
const edgeFade = 24;

/** The band past the line at `depth` metres, as `readBand` places it. */
function readBandAt(depth: number): DeepBand {
    if (depth < bandStarts[Band.Second]) return Band.First;
    if (depth < bandStarts[Band.Third]) return Band.Second;
    if (depth < bandStarts[Band.Fourth]) return Band.Third;
    return Band.Fourth;
}

/** Mixes `pixel` toward `color` by `share`, 0 to 1. */
function mixPixel(pixel: MapPixel, color: Rgb, share: number) {
    pixel.r += (color.r - pixel.r) * share;
    pixel.g += (color.g - pixel.g) * share;
    pixel.b += (color.b - pixel.b) * share;
}

/** Scales `pixel`'s light by `light`. */
function lightPixel(pixel: MapPixel, light: number) {
    pixel.r *= light;
    pixel.g *= light;
    pixel.b *= light;
}

/** The light a contour leaves at a sample: the index's or a contour's on
 *  a line, else 1. Flat ground draws none, since a line there would be
 *  as wide as the flat. */
function readContourLight(height: number, slope: number) {
    if (slope < 0.02) return 1;
    const steps = height / contourMetres;
    const nearest = Math.round(steps);
    //  Metres along the ground to the nearest contour's height.
    const across = (Math.abs(steps - nearest) * contourMetres) / slope;
    if (across > contourHalfWidth) return 1;
    if (nearest % indexEvery === 0) return indexLight;
    //  On a cliff the 5 m lines would run together: the index alone.
    return slope > steepSlope ? 1 : contourLight;
}

/** Where the bake found the lake and the bowl's highest ground, from the
 *  samples it coloured, for the names the map writes there. */
interface FeatureSums {
    waterX: number;
    waterZ: number;
    water: number;
    ridge: { x: number; z: number; height: number } | null;
}

let features: FeatureSums = {
    waterX: 0,
    waterZ: 0,
    water: 0,
    ridge: null,
};

/** Forgets the features read, before a bake reads them afresh. */
export function resetValleyFeatures() {
    features = { waterX: 0, waterZ: 0, water: 0, ridge: null };
}

/** The lake's middle, the mean of its water, and the highest ground
 *  inside the line, as the last bake read them; null for either it found
 *  none of. */
export function readValleyFeatures() {
    const { water, waterX, waterZ, ridge } = features;
    return {
        lake:
            water > 0
                ? {
                      x: Math.round(waterX / water),
                      z: Math.round(waterZ / water),
                  }
                : null,
        ridge: ridge ? { x: ridge.x, z: ridge.z } : null,
    };
}

/** Notes a sample toward the lake's middle and the bowl's ridge. */
function noteFeatures(sample: Readonly<MapGroundSample>, depth: number) {
    if (depth > 0) return;
    if (sample.waterDepth > 0) {
        features.waterX += sample.x;
        features.waterZ += sample.z;
        features.water += 1;
    } else if (!features.ridge || sample.height > features.ridge.height)
        features.ridge = { x: sample.x, z: sample.z, height: sample.height };
}

/** Recolours one pixel of the whole map's bake, noting the lake and the
 *  ridge on the way, as `paintValleyPixel` paints: its woods from
 *  `crowns`, or before the forest's crowns stand, from the canopy's cover. */
export function colorValleyPixel(
    sample: Readonly<MapGroundSample>,
    pixel: MapPixel,
    crowns?: CrownMask,
) {
    const depth = readDepthPastLine(sample.x, sample.z);
    noteFeatures(sample, depth);
    paintGround(sample, pixel, {
        depth,
        ...(crowns
            ? readCrownWood(crowns, sample.x, sample.z)
            : { wood: readWoodShare(sample) }),
    });
}

/** The woods' share at a sample of the whole map, from its canopy's cover
 *  averaged over `canopyRadius`, before the crowns stand. */
const readWoodShare = (sample: Readonly<MapGroundSample>) =>
    woodShare * MathUtils.smoothstep(sample.canopy, woodFrom, woodWhole);

/** Recolours one pixel of the valley's whole map. */
export function paintValleyPixel(
    sample: Readonly<MapGroundSample>,
    pixel: MapPixel,
) {
    paintGround(sample, pixel, {
        depth: readDepthPastLine(sample.x, sample.z),
        wood: readWoodShare(sample),
    });
}

/** Recolours one pixel: each kind of ground its colour, the woods their
 *  green, the water by depth with its shore, the contours, and each band
 *  of the Deep darker and colder. */
export function paintGround(
    sample: Readonly<MapGroundSample>,
    pixel: MapPixel,
    { depth, wood: woodShareHere, woodLight = 1 }: GroundPaint,
) {
    if (sample.waterDepth > 0) {
        mixPixel(pixel, shallowWater, 1);
        mixPixel(
            pixel,
            deepWater,
            Math.min(1, sample.waterDepth / deepWaterMetres),
        );
        if (sample.waterDepth < shoreDepth) mixPixel(pixel, shoreLine, 0.85);
        return;
    }
    const bowlShare = Math.min(1, Math.max(0, -depth / edgeFade + 0.5));
    //  A road's surface and its cut paint in the ground's 4 m cells, which
    //  stepped along it; the road draws as a line over meadow instead. The
    //  burnt ground steps the same way along the line, so from there out
    //  the ground is one colour, the depth's own over the edge's grass.
    const material =
        bowlShare < 1
            ? "edge-grass"
            : sample.pathDistance < roadShadeReach
              ? roadMeadow
              : sample.material;
    const ground = groundColors[material];
    if (ground) mixPixel(pixel, ground, 1);
    const dark = 1 - bowlShare;
    if (dark > 0) {
        const look = bandLooks[readBandAt(Math.max(depth, 0))];
        mixPixel(pixel, look.color, look.share * dark);
    }
    if (woodShareHere > 0) {
        mixPixel(pixel, wood, woodShareHere * bowlShare);
        //  In the Deep's dark the crowns only darken what is dark already.
        lightPixel(pixel, 1 - deepWoodShade * woodShareHere * dark);
        //  As much of the crown's light as of its green.
        lightPixel(pixel, 1 + (woodLight - 1) * woodShareHere);
    }
    const contour = readContourLight(sample.height, sample.slope);
    //  On the Deep's dark ground a contour lightens, as a night chart's
    //  lines are pale, so the shape of the land still reads past the line.
    lightPixel(
        pixel,
        1 + (1 - contour) * deepContourLift * dark - (1 - contour) * bowlShare,
    );
}

/** The share of its light a slope facing away from the north-west loses:
 *  about a quarter. */
export const mapHillshade = 0.3;
/** Metres past the edge of a road's flat core, where a sample's
 *  `pathDistance` starts, within which the hills draw no shading: the
 *  road's cut steps with the ground's 4 m cells. Past it the shading
 *  returns over `roadShadeFade` metres. */
const roadShadeReach = 12;
const roadShadeFade = 4;
/** Metres past a path's flat core the bake searches paths within: past it
 *  a road neither repaints a pixel nor takes its shading, so a nearer
 *  search draws the same map and costs less. */
export const mapPathReach = roadShadeReach + roadShadeFade;

/** The hill shading's share at a sample: none along a road. */
export function readValleyHillshade(sample: Readonly<MapGroundSample>) {
    return Math.min(
        1,
        Math.max(0, (sample.pathDistance - roadShadeReach) / roadShadeFade),
    );
}
/** The baked valley, kept for the page once baked, and whether the
 *  forest's crowns stood for it. */
let baked: MapImage | undefined;
let isBakedWithCrowns = false;

/** The mark the whole map's bake sets on the page's performance timeline
 *  as it starts and as it lands, its detail `started` or `landed`, so
 *  `spawnite play profile` finds each run's own bake among its events.
 *  ponytail: the engine's bake marks nothing itself, so every game that
 *  times its bake sets its own marks.
 *  The engine's map-mark API would replace this game-side mark. */
export const mapBakeMark = "map bake";

/** The valley's map image, baked on the first ask and kept: the whole
 *  map at `mapPixels` across, under the forest's crowns where the page
 *  holds them. One baked before they stood is baked again once they do. */
export function bakeValleyMap(world: World): MapImage {
    if (baked && !isValleyMapStale()) return baked;
    resetValleyFeatures();
    const start = performance.now();
    performance.mark(mapBakeMark, { startTime: start, detail: "started" });
    const bounds = {
        minX: -mapHalfSize,
        minZ: -mapHalfSize,
        maxX: mapHalfSize,
        maxZ: mapHalfSize,
    };
    const crowns = drawValleyCrowns(bounds);
    isBakedWithCrowns = crowns !== undefined;
    baked = bakeMapImage(world, {
        width: mapPixels,
        hillshade: mapHillshade,
        hillshadeAt: readValleyHillshade,
        pathReach: mapPathReach,
        bounds,
        //  The canopy's cover is read only where no crowns stand.
        ...(!crowns && { canopyRadius, canopy: findForestCanopy()?.options }),
        colorPixel: (sample, pixel) => colorValleyPixel(sample, pixel, crowns),
    });
    const end = performance.now();
    performance.mark(mapBakeMark, { startTime: end, detail: "landed" });
    performance.measure(mapBakeMark, { start, end });
    return baked;
}

/** The forest's crowns over the whole map's `bounds`, or undefined
 *  before they stand. */
function drawValleyCrowns(bounds: MapImage["bounds"]) {
    const all = readCrowns();
    if (all.length === 0) return undefined;
    const mask = createCrownMask({
        width: mapPixels,
        height: mapPixels,
        bounds,
    });
    for (const crown of all) if (isCrownOn(mask, crown)) drawCrown(mask, crown);
    return mask;
}

/** Whether the valley was baked before the forest's crowns stood. */
export const isValleyMapBare = () => baked !== undefined && !isBakedWithCrowns;

/** Whether the valley was baked before the forest's crowns stood, and
 *  they stand now: a bake again draws them. */
export const isValleyMapStale = () =>
    isValleyMapBare() && readCrowns().length > 0;

/** The valley's map image if it is baked, else undefined. */
export function findValleyMap(): MapImage | undefined {
    return baked;
}

/** The Deep's four depths' colours, from the line out, as the legend's
 *  samples draw them. */
export const deepSwatches: readonly string[] = Object.values(bandLooks).map(
    ({ color: { r, g, b }, share }) => {
        const ground = groundColors["edge-grass"];
        const mix = (from: number, to: number) =>
            Math.round(from + (to - from) * share);
        return `rgb(${mix(ground.r, r)} ${mix(ground.g, g)} ${mix(ground.b, b)})`;
    },
);
