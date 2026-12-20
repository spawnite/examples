import type {
    GameplayLightMaskOptions,
    GroundFogOptions,
    LightMaskBackgroundOptions,
    LightMaskBandOptions,
    LightMaskSharedOptions,
} from "@spawnite/engine";
import { Band, readBand } from "../gathering/bands";
import {
    Color,
    DataTexture,
    LinearFilter,
    MathUtils,
    RGBAFormat,
    UnsignedByteType,
    type ColorRepresentation,
} from "three";
import { cycleSeconds, readNightShare, type NightClock } from "../night/clock";
import { lineRadius, pine } from "../night/dark";
import { mixViewClocks, type ViewClocks } from "../night/firstDusk";
import {
    dayRingIntensity,
    homeRings,
    nightRingIntensity,
} from "../night/rings";
import {
    ForestDark,
    nightScreenExposure,
    paintedDawn,
    readDuskShare,
} from "./forestLooks";

//  The dark the forest edge draws over the night's light mask. Past the
//  line the Deep is dark at every hour (`src/night/dark.ts`), and by day
//  the day's circle fills the line, so the mask's dark is the Deep alone:
//  its values by day are the Deep's, and they give way to the night's as
//  the dark pours in from the line. A sun map keeps each band's own share
//  of the sun or the moon past the line at every hour: less of the sun
//  band by band under the thickening smoke, and more of the moon, since
//  the fire that burned the Deep burned hotter deeper
//  (`src/deep/burn.ts`).

/** What the dark is painted from at one moment. */
export interface PaintDarkOptions {
    /** The night's own mask, which the scene paints over. */
    mask: GameplayLightMaskOptions;
    /** How far the dark has risen, 0 by day to 1 at night. */
    rise: number;
    /** How far the dusk's dark stands, 1 through the pour to 0 as the
     *  night settles. */
    duskShare: number;
    /** How far the light past the line has handed each band's share of
     *  the sun to its share of the moon, as `readDeepMoonShare` reads it,
     *  mixed over the clocks the camera stands under. */
    moonShare: number;
    /** The share of a claim's pool of amber, the lamp share
     *  (`readLampShare` in `src/night/clock.ts`). */
    pool: number;
    dark: ForestDark;
    /** Forward view depth of the closed fog in the dedicated Deep look. */
    deepViewDepth: number;
    /** Where each band lies past the line, as `createDeepSunMap` makes it. */
    sunMap: DataTexture;
}

/** The night's dark as this scene draws it, over the night's own mask.
 *  By day the Deep past the line: its sun and sky light cut by band, its
 *  air a warm smoke, so the line reads from either side. At night the
 *  ordinary dark keeps all of the moon, so the woodland past the pool reads
 *  blue-black and walkable, and the pool's line is the step from its amber
 *  to moonlight, with a low band of extra dark along it. No body of fog
 *  lies past the line: the step of light and the band at the line are the
 *  rule, and the burn's air is the look volumes' (`src/deep/DeepAir.tsx`). The
 *  Deep's own look keeps a sliver of the moon and lies as a body of air on
 *  the ground to a moonlit top, with the band and a curtain at a lamp's
 *  line. Every part stands at every hour, so no step of the pour builds a
 *  program. */
export function paintDark({
    mask,
    rise,
    duskShare,
    moonShare,
    pool,
    dark,
    deepViewDepth,
    sunMap,
}: PaintDarkOptions): GameplayLightMaskOptions {
    const { boundary } = mask;
    const isDeep = dark === ForestDark.Deep;
    const toNight = readDayHandover(rise);
    return {
        ...mask,
        //  The Deep's sky light by day, under the stand's one canopy; the
        //  poured dark inside the line comes in with it and takes the sky
        //  back as it rises.
        sky: isDeep ? 1 : MathUtils.lerp(deepDay.sky, 1, toNight),
        //  Keep the low sun at the start of the pour and fade into
        //  moonlight through twilight. The sun map handles the Deep.
        sun: isDeep ? deepMoon : 1 - duskDark * rise * duskShare,
        //  The pools outshine the moon as the dark pours, whole sun by day.
        litSun: 1 + (pooledSun - 1) * rise,
        //  Each band's share as uniforms over a map written once, so a
        //  step of the pour writes no texel: rewriting the 512 by 512 map
        //  on the CPU at each step cost a 30 to 40 ms frame at the bell.
        sunMap,
        sunMapRegionShares: readDeepSunShare(moonShare, dark),
        //  A pool's own light rises with the dark and goes with its lamp,
        //  so the dusk's lantern is just lit and the low sun keeps the
        //  clearing: at full from the dusk's first second it lit the home
        //  and the ground one orange, and at the rise itself the dusk's
        //  first quarter laid the night's amber on a sunlit clearing.
        ...(mask.irradiance && {
            irradiance: {
                ...mask.irradiance,
                intensity:
                    (mask.irradiance.intensity ?? 1) * pool * poolAmbientShare,
            },
        }),
        fog: isDeep
            ? { tint: "#ffffff", density: 1 }
            : {
                  tint: mixColor(deepDay.fogTint, "#ffffff", toNight),
                  density: MathUtils.lerp(deepDay.fogDensity, 1, toNight),
              },
        boundary: {
            rampWidth: boundary.rampWidth,
            blendWidth: 0.12,
            band: isDeep ? deepBand : mixBand(deepDay.band, nightBand, toNight),
            //  Waist to chest high, so the Deep's dark stands as a body at
            //  a lamp's line from the shoulder camera; the engine's 2.5
            //  reads as a wall. None by day: the sun's step and the mist
            //  carry the line, and a curtain round the whole line costs
            //  about 420,000 triangles more in the frame's render targets.
            ...(isDeep && {
                curtain: { height: 2, color: "#060c10", opacity: 0.95 },
            }),
            //  Faint by day, clear as the dark rises.
            rings: {
                ...homeRings,
                intensity: MathUtils.lerp(
                    dayRingIntensity,
                    nightRingIntensity,
                    rise,
                ),
            },
        },
        ...(isDeep && {
            groundFog: readDeepNightFog({ rise, duskShare, deepViewDepth }),
        }),
        //  The sky over the open stand, seen through the Deep's air from
        //  past the line by day, fading in over the sun map's ramp as the
        //  camera crosses; none once the day hands over, so a pool's cut
        //  of the moon turns no sky at night.
        background: {
            color: deepDay.background.color,
            amount: isDeep
                ? 0
                : MathUtils.lerp(deepDay.background.amount, 0, toNight),
        },
    };
}

/** The Deep's dark as a body in its own night look: near-black air lying
 *  on the ground to a top just under a standing woodsman's hip, which
 *  rises with the pour, swells slowly, and takes a lamp's amber on its
 *  face. Thin enough that the ground past the lamp's pool shows through
 *  it: at 0.45 the view down from the shoulder camera crossed about 2.6 m
 *  of it and kept under a third of the ground, and at 0.2 the floor past
 *  the pool still read black. None before the dark has risen. */
function readDeepNightFog({
    rise,
    duskShare,
    deepViewDepth,
}: Pick<
    PaintDarkOptions,
    "rise" | "duskShare" | "deepViewDepth"
>): GroundFogOptions {
    if (rise === 0)
        return { height: darkTop, density: 0, viewDepthLimit: deepViewDepth };
    return {
        height: darkTop * rise,
        density: 0.1,
        viewDepthLimit: deepViewDepth,
        //  Blended by the dusk's share, so the colour turns over the
        //  twilight rather than at its middle.
        color: mixColor(darkColors.night, darkColors.dusk, duskShare),
        topColor: mixColor(darkTops.night, darkTops.dusk, duskShare),
        albedo: "#3a3a3a",
        topBlendWidth: 0.08 * rise,
        noise: {
            amplitude: 0.15 * rise,
            size: 5,
            velocity: [0.25, 0.1],
        },
    };
}

/** How far the Deep's day values have given way to the night's, 0 by day
 *  to 1 a quarter into the rise. The mask's dark is one set of values, so
 *  as the pour carries it inside the line the poured land takes them too:
 *  over the whole rise, the dusk's golden bowl read grey-green by the
 *  pour's middle. The sun map keeps the Deep's own share after it. */
function readDayHandover(rise: number) {
    return Math.min(rise / dayHandoverRise, 1);
}

/** The rise by which the Deep's day values have handed over. */
const dayHandoverRise = 0.25;

/** The Deep by day, as the mask draws it past the line. */
const deepDay = {
    /** The share of the sky's light it keeps. */
    sky: 0.42,
    /** The air past the line, the noon's blue air turned toward the burn's
     *  warm grey smoke. */
    fogTint: "#8a8274",
    fogDensity: 3,
    band: { width: 1.8, darkness: 0.6, fogDensity: 2, height: 2 },
    /** Tint the sky toward the burn's smoke while keeping its gradient. */
    background: { color: "#8a7a66", amount: 0.55 },
} satisfies {
    sky: number;
    fogTint: ColorRepresentation;
    fogDensity: number;
    band: LightMaskBandOptions;
    background: LightMaskBackgroundOptions;
};

/** The ordinary night's band along a pool's line. */
const nightBand: LightMaskBandOptions = {
    width: 1.2,
    darkness: 0.5,
    fogDensity: 1,
    height: 1,
};

/** The band along a lamp's line in the Deep's own night look. */
const deepBand: LightMaskBandOptions = {
    width: 1.8,
    darkness: 0.9,
    fogDensity: 3,
    height: 2,
};

/** Each band's share of the sun and the moon past the line, from band 1
 *  out. By day the smoke thickens band by band and keeps more of the sun
 *  out, from a share band 1's floor still reads under, a step over the old
 *  Deep's 0.18, whose dark litter read as a void, to Deep 4's, under which
 *  the smoke stays lighter than a creature or a keeper standing against it.
 *  At night the moonlight is what
 *  parts the Deep's night from the bowl's, as the design page decides: band
 *  1 lies a step under the moonlit bowl, and the moon rises band by band on
 *  the ash floors, so the black trunks stand against them, where at
 *  0.35 to 0.52 every band's floor read near black. Estimates the play
 *  check tunes. */
const bandSuns = {
    day: [0.24, 0.21, 0.18, 0.16],
    night: [0.45, 0.55, 0.62, 0.68],
} as const;

/** How far the light past the line has handed each band's share of the
 *  sun to its share of the moon on `clock`: none by day and through the
 *  dusk's pour, while the low sun still shines, then in step with the
 *  dusk's dark lifting once the sun is down, whole at settled night, and
 *  back to none over the dawn. Taken in step with the rise, the moon's
 *  larger share lit the dusk floor brighter than the noon's. */
export function readDeepMoonShare(clock: NightClock): number {
    return readNightShare(clock) * (1 - readDuskShare(clock.cycleSecond));
}

/** The handover where a view stands under `clocks`: each clock's read on
 *  its own, then mixed by the column's weight. The product of the mixed
 *  rise and dusk strays from both clocks' handovers. */
export function readViewMoonShare(clocks: ViewClocks): number {
    return mixViewClocks(clocks, readDeepMoonShare);
}

/** Each band's share of the sun or the moon past the line, from band 1
 *  out, which the mask gives the sun map's regions, `moonShare` of the way
 *  from the day's to the night's. The Deep's own look darkens the whole
 *  frame already, so it keeps the whole share. */
export function readDeepSunShare(
    moonShare: number,
    dark: ForestDark,
): [number, number, number, number] {
    const read = (band: number) =>
        dark === ForestDark.Deep
            ? 1
            : MathUtils.lerp(
                  bandSuns.day[band],
                  bandSuns.night[band],
                  moonShare,
              );
    return [read(0), read(1), read(2), read(3)];
}

/** Texels along each side of the sun map: about 1.3 m a texel over the
 *  forest edge's mask, 4.7 m over the valley's. */
const sunMapTexels = 512;

/** Metres past the line over which the sun map falls to the Deep's
 *  share, inside the band's dark. */
const sunMapRampWidth = 3;

/** The sun map over `mask`'s area, as the mask's regions: each texel's
 *  channel for its band past the line holds how far past the line it
 *  lies, over a short ramp just past it so the bowl keeps its whole sun to
 *  the line, and the other channels 0. The mask's `sunMapRegionShares` give each
 *  band its share of the sun at the hour, so the map is written once. */
export function createDeepSunMap({
    size,
    center,
}: Pick<LightMaskSharedOptions, "size" | "center">): DataTexture {
    const texels = sunMapTexels;
    const deepness = readDeepness({ size, center }, sunMapRampWidth);
    const bands = readTexelBands({ size, center });
    const data = new Uint8Array(texels * texels * 4);
    for (let index = 0; index < deepness.length; index++)
        data[index * 4 + bands[index]] = Math.round(deepness[index] * 255);
    const texture = new DataTexture(
        data,
        texels,
        texels,
        RGBAFormat,
        UnsignedByteType,
    );
    texture.magFilter = LinearFilter;
    texture.minFilter = LinearFilter;
    texture.needsUpdate = true;
    return texture;
}

/** Per texel of a `sunMapTexels` map over the area, how far past the
 *  line it lies, 0 inside to 1 at `rampWidth` metres past. */
function readDeepness(
    {
        size: [sizeX, sizeZ],
        center: [centerX, centerZ] = [0, 0],
    }: Pick<LightMaskSharedOptions, "size" | "center">,
    rampWidth: number,
) {
    const texels = sunMapTexels;
    const deepness = new Float32Array(texels * texels);
    for (let row = 0; row < texels; row++) {
        const z = centerZ + ((row + 0.5) / texels - 0.5) * sizeZ;
        for (let column = 0; column < texels; column++) {
            const x = centerX + ((column + 0.5) / texels - 0.5) * sizeX;
            const past = Math.hypot(x - pine.x, z - pine.z) - lineRadius;
            deepness[row * texels + column] = Math.min(
                Math.max(past / rampWidth, 0),
                1,
            );
        }
    }
    return deepness;
}

/** Per texel of a `sunMapTexels` map over the area, its band past the
 *  line less one, as `readBand` reads its middle: 0 for band 1 and for
 *  the woods, whose deepness is 0. */
function readTexelBands({
    size: [sizeX, sizeZ],
    center: [centerX, centerZ] = [0, 0],
}: Pick<LightMaskSharedOptions, "size" | "center">) {
    const texels = sunMapTexels;
    const bands = new Uint8Array(texels * texels);
    for (let row = 0; row < texels; row++) {
        const z = centerZ + ((row + 0.5) / texels - 0.5) * sizeZ;
        for (let column = 0; column < texels; column++) {
            const x = centerX + ((column + 0.5) / texels - 0.5) * sizeX;
            bands[row * texels + column] = Math.max(
                readBand(x, z) - Band.First,
                0,
            );
        }
    }
    return bands;
}

function mixColor(
    from: ColorRepresentation,
    to: ColorRepresentation,
    share: number,
) {
    return `#${new Color(from).lerp(new Color(to), share).getHexString()}`;
}

function mixBand(
    from: LightMaskBandOptions,
    to: LightMaskBandOptions,
    share: number,
): LightMaskBandOptions {
    return {
        width: MathUtils.lerp(from.width, to.width, share),
        darkness: MathUtils.lerp(
            from.darkness ?? 0.5,
            to.darkness ?? 0.5,
            share,
        ),
        fogDensity: MathUtils.lerp(
            from.fogDensity ?? 1,
            to.fogDensity ?? 1,
            share,
        ),
        height: MathUtils.lerp(from.height ?? 0, to.height ?? 0, share),
    };
}

/** The share of the sun's light the dusk's poured dark takes from the land
 *  outside a light: half, so the dark reads as it comes; the night's dark
 *  keeps all of the moon, and the pools keep `pooledSun` of it. */
const duskDark = 0.5;

/** The share of a pool's ambient light the night draws: the mask lays it
 *  on every face inside the pool alike, so it lit the cabin's roof as
 *  warm as the ground, where set D's night-walk frame keeps the roof under
 *  the sky's cool. At 0.65 the roof reads 46 of 255 at 0.32 saturation
 *  against set D's 48 at 0.35 (51 at 0.44 before) and the walls 18
 *  against 14 (24), with the pool's amber on the path and the figure and
 *  the pickup in it reading as before (`walk-night`, `night-read`, pass
 *  9); at 0.5 the home read as a dark block. */
const poolAmbientShare = 0.65;

/** The share of the moon a lamp's pool keeps once the dark has poured: a
 *  third, so the pool reads amber to its line while the wood past it keeps
 *  the whole moon. */
const pooledSun = 0.3;

/** The share of the moon the Deep's own look keeps: most of it, so the
 *  trunks past the lamp's pool catch a rim and stand as a route, while
 *  the Deep stays a step darker than the moonlit night. With none, its
 *  frame at eye level was one teal mass; at half, the trunks 5 to 20 m off
 *  stood black. */
const deepMoon = 0.8;

/** The Deep's own colour by the hour: a slate mist a step lighter than the
 *  unlit ground under it, so it reads as a body lying on the ground, violet
 *  under the dusk's sky and the Deep look's green-black at night. The teal
 *  `#15252a` under a `#2a4048` top laid a teal sheet over the floor past
 *  the pool, hue 190, where the Deep's fill and air are green-black; these
 *  read it green-grey at the same value (`deep-lantern-night`, 25.8 and
 *  25.6 of 255 in the floor 5 m ahead). */
const darkColors = { dusk: "#2a3048", night: "#1c2420" };

/** The moonlight on the Deep's top by the hour, over its upper third: a
 *  step lighter than its body, so it reads as smoke with a surface and an
 *  edge against the trunks. */
const darkTops = { dusk: "#464a70", night: "#36423c" };

/** Metres the dark's top stands above the ground once it has risen. */
const darkTop = 1.1;

/** The cycle's second the dawn's twilight starts, from which a claim's
 *  pool holds its night brightness on the screen. */
const dawnTwilightSecond = cycleSeconds - 120;
/** The second the golden hour starts, by which every pool is out. */
const goldenHourSecond = 895;

/** The share of a claim's pool kept at `second` under the screen's
 *  `exposure`, so the pool keeps the brightness it had at night on the
 *  screen while the dawn's twilight lifts the exposure: a pool whole
 *  until sunrise grew a third brighter under it, and a cold read found the
 *  claim's hillside lit gold under a night sky. Held to the sunrise's
 *  exposure after it, and none at dusk, whose pools the exposure's fall
 *  was tuned under. */
export function readPoolExposureHold(second: number, exposure: number) {
    const at = ((second % cycleSeconds) + cycleSeconds) % cycleSeconds;
    if (at < dawnTwilightSecond && at >= goldenHourSecond) return 1;
    return Math.min(
        1,
        nightScreenExposure / Math.min(exposure, paintedDawn.exposure),
    );
}
