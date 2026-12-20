import {
    SkyKind,
    ToneMappingMode,
    agxLooks,
    calculateDaylight,
    type DayLook,
    type LookBackground,
    type LookDistanceFog,
    type LookPick,
    type MoonPath,
} from "@spawnite/engine";
import { dusk } from "@spawnite/engine/looks/dusk";
import { morning } from "@spawnite/engine/looks/morning";
import { night } from "@spawnite/engine/looks/night";
import { noon } from "@spawnite/engine/looks/noon";
import {
    createForestMoonPath,
    cycleSeconds,
    dawnSeconds,
    daySeconds,
    nightSeconds,
    readCycleHour,
    twilightSeconds,
} from "../night/clock";
import { readSceneSetting, SceneTime } from "./sceneTime";

//  Last Light's register on the forest edge, set D's lighter and simpler
//  painted look: a hard noon sun, a light cool shade and blue air that lies
//  on the valley's lake by day, a golden low sun at
//  dusk, amber against a moonlit blue-black at night. The values were
//  tuned on the forest edge's map from the game's camera, beside the
//  anchor frames.

/** The sun's path turned toward the spawn's view, so the valley below it
 *  is lit across, shared by every hour so the sun never jumps as the look
 *  follows the cycle. */
const northOffsetRadians = (-154.5 * Math.PI) / 180;

/** The golden hour warms toward this sun color at dusk. */
const sunColor = "#ffcf86";

/** A warm noon sun with enough blue light to keep grey-brown bark
 *  distinct from the field's yellow-green. Unreal and Unity default to
 *  white sunlight. */
const noonSunColor = "#ffd49c";

/** The moon's cool light keeps the ground blue with green fronds still visible. */
const moonColor = "#98a8d8";
/** How high the ordinary night's moon stands at its peak: its light
 *  about 18 to 21 degrees up all night. From the painted disc's 5.3
 *  degrees the light lay along the ground into the view, so every grass
 *  blade and crown between the camera and the moon glowed through and
 *  every trunk took its rim; from 20 the field takes the moon from above,
 *  as Arc Raiders' moon stands well over its rooftops. The light
 *  keeps the disc's bearing over the lake and leaves its height. */
const moonPeakRadians = 0.37;
/** How high the Deep's moon stands at its peak: its light about 4.8 to
 *  5.5 degrees up, at the painted disc's 5.3 (`scripts/sky/hour.py`), low
 *  over the far shore so it rims the trunks past the lamp's pool. */
const deepMoonPeakRadians = 0.096;

const nightFillColor = "#4a5c88";
const nightLookExposure = 1.4;
const nightExposure = 0.86;
/** The exposure on the screen once the sun is past twilight, the night's
 *  look's, which every hour's `nightExposure` keeps, so the exposure holds
 *  as one hour's look gives way to the next in the dark. */
export const nightScreenExposure = nightExposure * nightLookExposure;

//  No light a player can see round a character without a source, such
//  as a rim or a halo.
//  At night a camera-side fill of 2.6 read as a wide light round the
//  woodsman, against the premise that light is the claim's, so the dawn,
//  the dusk and the night light a character by the sun, the moon, the sky
//  and the lanterns alone. A soft fill that only lifts a character out of
//  the sky's shade is allowed.
/** No light on characters but the scene's. */
const noCharacterLight = false;

//  By day the noon's look gives characters such a fill from beside the
//  camera, a light on characters alone, as Unreal's lighting channels,
//  Unity's rendering layers and Godot's light cull mask let a game give
//  one. Under the sky alone the held gun's faces toward the aim camera
//  stand in shade, and every finish read as one navy. It fades in over
//  the morning and out over the golden hour, none once the dusk's look is
//  whole with the sun 5.6 degrees up.
/** The fill's strength on the screen at the noon's hour, where the
 *  engine's noon gives 1. */
const dayCharacterFill = 0.3;

/** The lighting hour the noon look was tuned at, the spawn frame's light
 *  across the valley, the sun 50 degrees up for the long pools of sun
 *  between trunks: where the scene's sunlit bounce lights are whole. */
export const noonHour = 12.8;

/** The cycle's second the sun stands at the noon look's 50 degrees, past
 *  its peak, on the sun's path: where a scene opened by day opens. */
export const noonSecond = 680;

/** The hour every look gives the rig: past sunset, where the engine's sky
 *  light stands at its floor of 0.7 and the sun's at none. The rig lays a
 *  look's environment and character light at the sky's light now over the
 *  sky's at the look's hour, and dims its height fog by the ground's light
 *  now over the ground's there, so looks of different hours stepped those
 *  three as one hour handed over to the next: the environment by 60% at
 *  the golden hour's start. One hour for all
 *  keeps the scale one curve, and each look's own strengths carry it. */
const referenceHour = 20.5;

/** The share of the sky's light at the noon's hour over the reference's,
 *  which the noon look's environment was tuned under. */
const noonSkyShare =
    calculateDaylight(noonHour).skyIntensity /
    calculateDaylight(referenceHour).skyIntensity;

/** The noon's exposure under the engine's AgX curve: 1.75 under ACES
 *  Filmic, raised by the 0.46 stop that draws mid-grey where ACES drew it,
 *  which lands the spawn's mean luma at 119 against ACES's 120 at this
 *  head. AgX keeps the highlights lower (p90 172 against 184), and the
 *  field's sunlit value comes from the sun's strength, not from more
 *  exposure. */
const noonExposure = 2.4;

//  Godot 4.6's `tonemap_agx_contrast` defaults to 1.25 and Unity 6.7's AgX
//  Contrast to 1; Sobotka's Punchy look is a power of 1.35, and the
//  engine's finished frame 1.2.
/** The noon's AgX step: a power of 1.3 for the value depth the grade's
 *  contrast gave. Under the grade's contrast of 0.15 the crowns' deep shade
 *  at `walk` read 0.69 saturated against set E's 0.41, since that contrast
 *  stretches a dark pixel's channels apart; the shaded ground's darkest
 *  tenth reads a luma of 38 against 35, the field's value as before. */
const noonToneMapping = {
    ...agxLooks.default,
    mode: ToneMappingMode.AGX,
    contrast: 1.3,
};

/** Where the darks end for every hour's `grading.shadows`, in the light
 *  after the exposure: over Unreal's `ColorCorrectionShadowsMax` of 0.09,
 *  under which `closest-crown`'s darker crown stayed 0.52 to 0.55
 *  saturated at any noon value, against set E's 0.41 to 0.48. */
const shadowsMaxLuminance = 0.15;

/** The darks' own saturation left as it is, named on each hour beside the
 *  noon's so the blend moves it over the hour. */
const unchangedShadows = { saturation: 0, maxLuminance: shadowsMaxLuminance };

/** Noon: a hard warm sun over the field, a light cool shade, a deep blue
 *  sky pale at the horizon, and a dark blue-teal air from 100 m that lays the
 *  stand past the lake back as a dark blue-green forest, with gentle
 *  shafts and no bloom. */
export const paintedNoon = {
    base: noon,
    hour: referenceHour,
    northOffsetRadians,
    //  Set D's hard noon, a step over the 3.4 tuned under ACES against the
    //  2.4 fill, so the sunlit field and bark stand a step over the shade:
    //  the sunlit field at `spawn` reads a value of 0.59 against `pick-b`'s
    //  0.70, from 0.56 at 3.4.
    sun: 4,
    //  Unity's and Unreal's auto exposure would settle a scene this bright
    //  lower; a fixed exposure keeps every shot alike, as the engine's
    //  looks do.
    exposure: noonExposure,
    toneMapping: noonToneMapping,
    environment: { intensity: 0.8 / noonSkyShare },
    //  The sky's light into the shade. AgX lifts the darks that ACES Filmic
    //  pressed toward black, so the 3.8 tuned under ACES left the frame's
    //  darkest tenth at a luma of 58 against `pick-b`'s 46; at 2.4 it reads
    //  48, and a near crown's darkest tenth 37 to 49, over the 29 to 39 it
    //  read under ACES at 3.8, where 3 had laid the undersides near black.
    fill: 2.4,
    //  A blue sky over a grey-green bounce, so the shade reads cool and
    //  light under a sunlit wood; set C's grey `#aab0ac` over `#4a4e44`
    //  read as a dull wood under the brighter sun.
    daylight: {
        sunColor: noonSunColor,
        //  No reddening at noon: the golden hour's look brings its own as
        //  the noon's gives way to it.
        horizonSunColor: noonSunColor,
        //  A grey-blue sky light in the shade, as the locked noon (set E's
        //  `pick-b` and `pick-d`) keeps the stand's shade cool grey-green
        //  under warm sun pools: under the grey-green `#a8bec8` the crowns'
        //  deep shade at `walk` read a hue of 118 against set E's 167, and
        //  under this one 127; the blue `#aec4e4` laid the shade blue, and a
        //  stronger `#6f9be8` turned the crowns' mid-tones teal.
        fillSkyColor: "#90b0d8",
        //  The field's light thrown up into the shade, a grey-green: the
        //  olive `#7c7a3e`, near half saturated, laid the shaded side of
        //  every trunk and rock orange.
        fillGroundColor: "#646c58",
        moonColor,
        nightFillColor: "#a8bec8",
        nightExposure: nightScreenExposure / noonExposure,
    },
    sky: {
        kind: SkyKind.Gradient,
        topColor: "#2c64cc",
        horizonColor: "#a6c6ee",
        sunsetColor: "#f2c878",
        curve: 0.12,
        span: 0.22,
        clouds: false,
    },
    //  Where the height fog does not draw, as when a deployed build refuses
    //  it, the plain fog lays the same air past the stand: clear to 100 m
    //  and about half by 600 m, as the height fog is. The panorama carries
    //  its own haze at every level.
    fog: { color: "#365e80", near: 100, far: 1100 },
    heightFog: {
        color: "#365e80",
        density: 0.004,
        //  At the valley's lake, so the air over the water stays the lake's
        //  depth of haze and thins up the slopes: at 0 the lake, 40 m
        //  under it, lay in the fog's thickest layer, a pale sheet.
        height: -34,
        falloff: 0.02,
        //  From 100 m, at most 0.6, in a dark blue-teal the air turns from
        //  to a deeper blue by 500 m, so the stand past the lake reads as a
        //  dark blue-green forest under air, as `pick-b`'s far slope does,
        //  and its far rows lay back into the panorama's blue. Under the
        //  teal `#3e6a64`, with the trees of pass 8, `far-stand`'s far slope
        //  read 137/0.23/0.34 (HSV of sRGB) against `pick-b`'s 202/0.46/0.50,
        //  a green wash; now 184/0.26/0.33, and the spawn's far shore 200
        //  against `pick-b`'s 205. A grey-blue `#7090ae` from 150 m at most
        //  0.35 read as a pale olive wash over the slope's sparse trees, and
        //  the far canopy's own colour barely moves it: 40% darker crowns
        //  moved it 0.01.
        //  Unreal's exponential height fog starts at 0 m and Unity HDRP's
        //  at 0 m; this frame wants its near wood clear.
        start: 100,
        maxOpacity: 0.6,
        sunScatter: 0.3,
        farColor: "#3a5e86",
        farDistance: 500,
    },
    //  Saturation under the engine noon's 0.1: with the field's warm ramp
    //  the walk's field read 0.74 saturated at 0.1 and 0.68 at 0, against
    //  the reference frames' 0.49 to 0.58.
    grading: {
        hue: 0,
        //  A step richer for the locked noon's sunlit yellow-green field
        //  and deep blue sky, beside `pick-b`: at 0 the field read a dull
        //  olive and the sky a pale haze (checkpoint 4).
        saturation: 0.06,
        brightness: 0,
        //  Under the dusk's 0.12: the engine's contrast works on the encoded
        //  channels, so it saturates the darks, and the noon's value depth
        //  comes from AgX's own step in `noonToneMapping` instead; with
        //  none here the walk crown's mid-tones rose to 38% of its foliage.
        contrast: 0.08,
        //  Unreal's Shadows saturation is 1 by default, which is 0 here.
        //  The crowns' deep hearts take the warm key, so their shade read
        //  0.64 saturated at `walk` against set E's 0.41 while the field
        //  read 0.53, and every whole-frame saturation moved both. Under
        //  the crowns' olive atlas, the shade reads 0.43 at `walk`
        //  and `spawn` and 0.45 at `closest-crown` at High, with the
        //  field's 0.53 held; -0.48 left it at 0.52 to 0.56.
        shadows: { saturation: -0.62, maxLuminance: shadowsMaxLuminance },
        //  None: the wood's grade drains no glow. Named on every hour, so
        //  the Deep's volume, which sets it, has a value to mix into.
        vividProtection: 0,
        //  A faint warmth: the sun carries the warmth, and the `#fff4e2`
        //  tuned under the gold sun added it again to the shade.
        tint: "#fffaf0",
    },
    //  The engine's noon: at 0.5 the corners took the shaded duff to
    //  black.
    vignette: { offset: 0.35, darkness: 0.25 },
    bloom: false,
    //  Set D's gentle shafts: a little under the engine's 0.2, a noon sun
    //  high over the pines.
    godRays: { intensity: 0.14, groundFadeHeight: 3 },
    //  A third of the engine's 2: a painted frame keeps its shade lit
    //  between the bushes, and High's shade reads as Low's, which draws
    //  none.
    ambientOcclusion: { radius: 2, intensity: 0.5 },
    //  The engine's noon's colour and place beside the camera, its strength
    //  laid at the look's hour as the environment's is.
    characterLight: { intensity: dayCharacterFill / noonSkyShare },
    wind: { speed: 3, gust: 0.5 },
} satisfies LookPick;

/** The dusk's exposure under the engine's AgX curve: 1.6 under ACES
 *  Filmic. AgX keeps the low sun's highlights lower, so the dusk's frames
 *  drew 5 to 7 of 255 darker at 1.6; at 1.8 `spawn-dusk`, `walk-dusk`,
 *  `busiest` and `shore-sun-dusk` land within 2 of their ACES means. */
const duskExposure = 1.8;

/** Dusk: a golden light over the valley in the spawn's view, the day's
 *  held shadows toward the player, the sky's warm cast on every
 *  shaded surface, mist lying on the lake, and the lantern just lit and
 *  faint, before the dark pours. */
export const paintedDusk = {
    base: dusk,
    hour: referenceHour,
    northOffsetRadians,
    //  The golden hour's sun as pass 2 set it, the noon's on the screen at
    //  the old handover: the sun's own fall from 17 to 3 degrees up over
    //  the golden hour still dims it as the noon's look gives way.
    sun: 4.7,
    exposure: duskExposure,
    //  The engine's AgX values, named so the noon's blend into the dusk
    //  moves them over the hour rather than at the handover.
    toneMapping: agxLooks.default,
    //  Strong enough that the shade past the pool still reads as a wood as
    //  the sun goes: at 5.5 the stand past the pool fell near black in the
    //  dusk's last minute, and at 1.3 the spruces read as black cutouts.
    fill: 10,
    daylight: {
        sunColor,
        //  The sun reddens to a deep gold as it falls, so the last of it
        //  lays an orange on the field and the trunks, as Firewatch's dusk
        //  and set D's moods sheet (row B) do; Unity's and Unreal's skies
        //  redden the key through their atmosphere, which a look's arc has
        //  none of.
        horizonSunColor: "#ff8c40",
        //  The sky's warm cast in the shade: a dusky rose over the warm
        //  ground, so the shaded field and the trunks take the sunset's
        //  colour; the slate `#66768c` laid the golden hour's shade grey.
        fillSkyColor: "#a88478",
        //  Past sunset the dusk's last seconds turn to the night's fill
        //  and exposure, so the night takes over from a blue twilight.
        nightFillColor,
        nightExposure: nightScreenExposure / duskExposure,
        moonColor,
        fillGroundColor: "#4a3a26",
    },
    sky: {
        kind: SkyKind.Gradient,
        topColor: "#3a4866",
        horizonColor: "#d88a48",
        sunsetColor: "#ffb050",
        curve: 0.1,
        span: 0.3,
        clouds: false,
    },
    fog: { color: "#3e3448", near: 30, far: 320 },
    //  The valley's mist, thin: a warm glow toward the low sun and a
    //  violet that deepens with distance, so the far shore and the stand's
    //  far rows stay dark against the sky, as the dusk target's far trees
    //  (89, 57, 59 sRGB) and Firewatch's dusk silhouettes read. The rose
    //  `#7a5a58` at 0.34 from 20 m laid the far stand at (211, 149, 98), one
    //  pink haze with the sky (checkpoint 3).
    heightFog: {
        color: "#5a4658",
        density: 0.006,
        height: -34,
        falloff: 0.04,
        start: 40,
        maxOpacity: 0.2,
        //  A small tight glow toward the low sun: at 0.25 and an exponent
        //  of 8 the glow lit the whole stand past the lake, which read as
        //  one tan card against the sky where set D's dusk keeps it dark
        //  silhouettes; with no glow at all the stand read so.
        sunScatter: 0.08,
        sunScatterExponent: 16,
        farColor: "#4c4870",
        farDistance: 260,
        skyDistance: 400,
    },
    //  A little warmer and richer than the noon, as a golden hour reads; at
    //  0.1 the track under the low gold read a deep red.
    grading: {
        hue: 0,
        saturation: 0.05,
        brightness: 0,
        contrast: 0.12,
        shadows: unchangedShadows,
        vividProtection: 0,
        tint: "#fff0e2",
    },
    //  The engine dusk's, set here so an hour blending into it reads it.
    environment: { intensity: 0.5 },
    vignette: { offset: 0.3, darkness: 0.55 },
    godRays: { intensity: 0.2, groundFadeHeight: 2.2 },
    //  The noon's: the engine's 2 laid the home's inside near black.
    ambientOcclusion: { radius: 2, intensity: 0.6 },
    //  Bloom on the flame and the lit resin alone: past the threshold only
    //  an emissive surface reaches. Under the AgX exposure of 1.8 the sky
    //  round the sun crossed 0.6 and bloomed into a halo.
    bloom: { intensity: 1, threshold: 0.85 },
    characterLight: noCharacterLight,
    wind: { speed: 2, gust: 0.4 },
} satisfies LookPick;

/** The dawn's exposure under the engine's AgX curve: 1.45 under ACES
 *  Filmic; at 1.65 `spawn-dawn` lands within 2 of its ACES mean. */
const dawnExposure = 1.65;

/** Dawn: a cool pale morning, the dark just withdrawn, ground fog lying in
 *  the valley and among the stand's feet, and a low sun from behind the
 *  spawn lighting the mist's top and the far ridges, as set D's moods
 *  sheet (row D). Its light is the day's held light, so the shadows hold
 *  as the noon's look takes over. */
export const paintedDawn = {
    base: morning,
    hour: referenceHour,
    northOffsetRadians,
    //  As bright on the screen as the noon's sun at the same height, so the
    //  light holds as the noon's look takes over.
    sun: (paintedNoon.sun * paintedNoon.exposure) / dawnExposure,
    exposure: dawnExposure,
    //  The engine's AgX values, named so the dawn's blend into the noon
    //  moves them over the hour rather than at the handover.
    toneMapping: agxLooks.default,
    environment: { intensity: 0.8 },
    //  Cool sky light over dew keeps dawn dimmer than noon.
    fill: 3.5,
    daylight: {
        sunColor: "#ffd4a8",
        horizonSunColor: "#ffb488",
        fillSkyColor: "#a8b4d0",
        fillGroundColor: "#5c6450",
        moonColor,
        //  Before sunrise the fill keeps the night's, which the night's
        //  look hands over.
        nightFillColor,
        nightExposure: nightScreenExposure / dawnExposure,
    },
    sky: {
        kind: SkyKind.Gradient,
        topColor: "#6c88bc",
        horizonColor: "#e4d4d4",
        sunsetColor: "#f4c8a8",
        curve: 0.12,
        span: 0.3,
        clouds: false,
    },
    fog: { color: "#c8ccd8", near: 15, far: 220 },
    //  The fog thins as it rises from lake level, leaving the ridges
    //  and the tops of distant trees visible.
    heightFog: {
        color: "#b4c0d4",
        density: 0.022,
        height: -34,
        falloff: 0.14,
        start: 30,
        maxOpacity: 0.55,
        sunScatter: 0.4,
        farColor: "#c8ccdc",
        farDistance: 260,
        skyDistance: 400,
    },
    //  A cool cast, a little under the noon's colour, so the valley keeps
    //  its greens and blues through the thinner fog.
    grading: {
        hue: 0,
        saturation: -0.05,
        brightness: 0,
        contrast: 0.08,
        shadows: unchangedShadows,
        vividProtection: 0,
        tint: "#eef0f8",
    },
    vignette: { offset: 0.35, darkness: 0.25 },
    bloom: { intensity: 0.6, threshold: 0.8 },
    godRays: { intensity: 0.1, groundFadeHeight: 3 },
    ambientOcclusion: { radius: 2, intensity: 0.5 },
    characterLight: noCharacterLight,
    wind: { speed: 1.5, gust: 0.3 },
} satisfies LookPick;

/** Night: a moonlit blue-black woodland a player walks freely by a dim
 *  cool moon over the lake in the spawn's view, the lantern's pool and the
 *  resin the only warm things and the brightest. No body of fog: the air
 *  is a thin blue that lays the far rows back. */
const moonlitNight = {
    base: night,
    hour: referenceHour,
    //  The day's turn: the moon's own path over the lake is the scene's
    //  `moonPath`, so the sun and the moon keep one arc's turn all day.
    northOffsetRadians,
    //  The moon is the key, a cool sliver of the sun's light: it shapes
    //  the field and lays the trunks' shadows, and the sky's fill carries
    //  most of the night, as Hunt: Showdown's and Arc Raiders' nights do.
    //  At 26 the moon on the screen stood at half the noon's sun, which lit
    //  a clearing's grass end to end and laid the trees' rim toward it:
    //  the clearing's field's brightest tenth read 48 of 255 at
    //  22:00, and at 5.5 read 35, under a home lantern's pool at 71. At 4
    //  two cold reads found the field flat, with no moon's direction left
    //  in its shadows. The moon's own path lights it whole all night, where
    //  the old arc's moon gave a quarter of its light at 11 degrees up: 1.28
    //  lays at 22:00 the light 5.5 laid then, 0.233 of it.
    sun: 1.28,
    //  The moon casts its shadows at every quality level, from the day's
    //  cascades: a character's shadow is a cue, so a level without it would
    //  show one player more (the art rule's parity). Valheim's and Sea of
    //  Thieves' moons cast shadows (memory of play); Unity's and Unreal's
    //  directional moon casts as their sun does.
    environment: { intensity: 0.8 },
    //  A blue-black shade, a step under the 6 the moon of 26 stood over,
    //  so the floor 10 m past the pool reads dark and walkable: the spawn's
    //  far ground reads a mean of 11 of 255 at 22:00, against 13 before; at
    //  4.5 under a moon of 4 it read 9, and two cold reads lost the logs at
    //  10 m in it. At
    //  4.6 under `#2a5490` the masses past the pool held little value inside
    //  them.
    fill: 5,
    daylight: {
        moonColor,
        fillSkyColor: nightFillColor,
        fillGroundColor: "#0c1424",
        nightFillColor,
        //  The engine's night keeps a quarter of the day's exposure; a
        //  player works this night, so it keeps most.
        nightExposure,
    },
    //  A blue-black sky, a step lighter at the horizon, so the crowns stand
    //  black against it where the stand opens.
    sky: {
        kind: SkyKind.Gradient,
        topColor: "#0e2040",
        horizonColor: "#2c4c80",
        sunsetColor: "#2c4c80",
        curve: 0.12,
        span: 0.25,
        clouds: false,
    },
    exposure: nightLookExposure,
    //  The far fog leaves the lake and its opposite shore visible.
    fog: { color: "#16264a", near: 12, far: 320 },
    //  Delay the blue haze so distant trees recede while figures in front
    //  of the moonlit bank keep their outlines.
    heightFog: {
        color: "#22345a",
        density: 0.02,
        height: 0,
        falloff: 0.08,
        start: 18,
        maxOpacity: 0.4,
        skyDistance: 300,
        farColor: "#24406c",
        farDistance: 200,
    },
    //  A little under the engine's saturation, so the green left in the
    //  moonlit fronds settles toward the shade's blue-black; lifted 0.12,
    //  the blue read as a filter.
    grading: {
        hue: 0,
        //  -0.25 rather than -0.15, so the field's green settles into the
        //  blue-black under the moon rather than reading as a lawn by day.
        saturation: -0.12,
        //  None at night: the engine's contrast, as Godot's, stretches the
        //  screen's values about mid-grey and clips everything under half
        //  its amount to black, where Unity's and Unreal's keep black. The
        //  moonlit field reads 10 to 20 of 255, so 0.14, clipping under 18,
        //  read it at 2 to 3 with its flowers as bright points on black.
        contrast: 0,
        brightness: 0,
        //  None at night: the night frame lies under the range, so a
        //  value here would grey the whole moonlit field.
        shadows: unchangedShadows,
        vividProtection: 0,
        tint: "#dadee8",
    },
    bloom: { intensity: 1.3, threshold: 0.85 },
    //  The moon lights him from over the lake, and a claim's light where
    //  he stands in one; the night's mask holds his carried lantern to a
    //  claim's light.
    characterLight: noCharacterLight,
    wind: { speed: 2, gust: 0.4 },
    //  Under the engine night's 2: the occlusion only Medium and High draw
    //  stood a character out against the dark at those levels, a parity
    //  fault of 9 to 10 steps of 255 against Minimum and Low; at
    //  0.6, with the grass's own fix, the night reads 60, 57, 58 and 60
    //  across the levels (measured by the parity workstream, pass 6).
    //  Set here so an hour blending into it reads it.
    ambientOcclusion: { radius: 2, intensity: 0.6 },
    vignette: { offset: 0.25, darkness: 0.7 },
    //  No shafts by moonlight.
    godRays: { intensity: 0, groundFadeHeight: 3 },
} satisfies LookPick;

/** The ordinary night: the moonlit wood under the moon of
 *  `forestMoonPaths`. */
export const paintedNight = moonlitNight;

/** The Deep's night look uses a low moon and green-black fog to
 *  define the route past the lamp's pool. */
export const deepNight: ForestLook = {
    ...moonlitNight,
    //  Low moonlight rims the trunks past the lamp's pool.
    sun: 4.43,
    //  Keep enough sky light to see trunks and bushes along the route.
    fill: 6,
    daylight: {
        moonColor: "#b0bccc",
        nightExposure,
        fillSkyColor: "#2c3830",
        nightFillColor: "#2c3830",
        fillGroundColor: "#081010",
    },
    //  Green-black air a step lighter than the trunks, so each trunk stands
    //  as a silhouette against the air behind it, as the Deep's frame
    //  draws it.
    sky: {
        kind: SkyKind.Gradient,
        topColor: "#040a0c",
        horizonColor: "#10222a",
        sunsetColor: "#10222a",
        curve: 0.12,
        span: 0.25,
        clouds: false,
    },
    fog: { color: "#283830", near: 10, far: 120 },
    //  From 10 m and at most 0.65, so the trunks 10 to 30 m off stand as
    //  silhouettes against it rather than under it; a grey-green, since
    //  the teal `#264c40` laid the whole stand one teal.
    heightFog: {
        color: "#34443a",
        density: 0.03,
        height: 0,
        falloff: 0.08,
        start: 10,
        maxOpacity: 0.65,
        skyDistance: 300,
    },
    characterLight: noCharacterLight,
    //  The night's bloom, past only the flame: at 1.6
    //  over 0.4 the bloom Medium and High draw washed the moonlit ground
    //  round a character and stood him out 9 to 13 steps of 255 over
    //  Minimum and Low at the spawn.
};

/** Which dark a scene's night draws: the ordinary night inside the line,
 *  or the Deep and the dark rim past it. */
export enum ForestDark {
    Ordinary = "ordinary",
    Deep = "deep",
}

/** The dark a scene draws, the ordinary night where none is named: the
 *  page's `?dark=`, or a room's `SCENE_DARK`. The Deep's own look, over
 *  the whole frame, draws only at
 *  night; any other hour or name is refused. */
export function readForestDark(scene: string, time: SceneTime): ForestDark {
    const asked = readSceneSetting("dark", "SCENE_DARK");
    if (asked === undefined) return ForestDark.Ordinary;
    const darks = Object.values(ForestDark) as string[];
    if (!darks.includes(asked.value))
        throw new Error(
            `${scene}: ${asked.name} is no dark the scene draws; use ${darks.join(", ")}.`,
        );
    if (asked.value === ForestDark.Deep && time !== SceneTime.Night)
        throw new Error(
            `${scene}: ${asked.name} draws at night only; add ${asked.isAddress ? "?time=night" : "SCENE_TIME=night"}.`,
        );
    return asked.value as ForestDark;
}

/** The clouds painted for the far mountains, as a band of the sky from 6.1
 *  to 45.2 degrees up, lifted off the panorama they were painted into
 *  (`scripts/sky/`), so at no turn they stand where it painted them. */
const farClouds = {
    file: "/assets/forest/sky-clouds.webp",
    bottomRadians: 0.10661,
    topRadians: 0.78923,
    //  About 2.75 degrees a minute, some 37 pixels in a 30 s clip at 1080p,
    //  which reads as a slow drift, where the engine's 1 degree a minute
    //  moved 14 and read as still. HDRP's cloud layer is still at its
    //  default wind of 0.
    yawRate: 0.0008,
} as const;

/** A painted panorama of the far mountains and the lake, drawn past the
 *  map's edge in place of the engine's sky, whose light the scene takes,
 *  with the engine's sun and the drifting clouds behind its painted land. */
export const farMountains: LookBackground = {
    //  The panorama with its clouds lifted off and its far forest band laid
    //  back in blue air (`scripts/sky/`); its mask marks the painted land.
    file: "/assets/forest/sky-far-open.webp",
    skyMask: "/assets/forest/sky-mask.webp",
    //  White-gold and tight: about three times the 0.5 degrees Unreal and
    //  HDRP draw the disc, a few pixels at the play distance, as a painted
    //  sun reads. The glow tinted pale blue, so the gold key light's glow
    //  reads white over the blue sky, where it read lilac, and small: at
    //  0.3 radians and 0.6 it stood a wide halo round the disc at
    //  `into-sun`, where the noon draws no bloom.
    sun: {
        angleRadians: 0.026,
        intensity: 8,
        glow: {
            radiusRadians: 0.15,
            intensity: 0.35,
            falloff: 6,
            color: "#a8bcff",
        },
    },
    clouds: farClouds,
    //  Fixed to the world, so the painted peaks stand behind the same
    //  ridges at every hour while the day clock moves the sun: turned with
    //  the sun by `sunU` 0.6663, they swept about 150 degrees across the
    //  map over the day. The noon look's turn of that image, so the spawn
    //  frame keeps its window; the image paints no sun.
    yawRadians: -1.4736,
    //  Keeps the painted blue deep under the look's exposure: the lake's
    //  median within a few levels of reference-2's 127 and the peaks within
    //  a few of its 141 at the look's exposure of 2.5. The look's
    //  environment carries the scene's sky light.
    intensity: 0.62,
    //  The blue air over the far ridges and the lake, laid on the image so
    //  every quality level draws it: the height fog takes no sky here.
    haze: { color: "#a4bcdc", amount: 0.15, heightRadians: 0.15 },
    //  A plain equirectangular image: its window, painted to the frame's
    //  far view, stands where the frame has its peaks, shore and lake.
};

/** The far mountains at dusk, painted for it (`scripts/sky/hour.py`): the
 *  sky orange over the setting sun and violet opposite, the ridges dark
 *  violet silhouettes with a rose light on the snow, and the painted lake
 *  taking the sun's path, as set D's dusk target and Firewatch's dusks lay
 *  them. The noon's image under an amber haze read as one pink haze with
 *  the far shore washed into it (checkpoint 3: the far stand at
 *  (211,149,98) against the target's (89,57,59)). The day keys blend it
 *  in and out over a minute (`readForestDayLooks`). */
export const farMountainsDusk: LookBackground = {
    file: "/assets/forest/sky-far-dusk.webp",
    skyMask: farMountains.skyMask,
    yawRadians: farMountains.yawRadians,
    //  A small warm glow under the dusk's bloom threshold: at 1 over 0.5
    //  radians it flooded the frame's upper right, and at 0.3 over 0.45
    //  it washed the far stand under the sun to one tan card.
    sun: {
        angleRadians: 0.03,
        intensity: 8,
        glow: { radiusRadians: 0.2, intensity: 0.2 },
    },
    //  The band repainted for the low sun (`scripts/sky/dusk_clouds.py`):
    //  dusty rose bodies lit gold from below, as Firewatch's dusk clouds
    //  take the sun's colour on their undersides. The noon band under a rose
    //  tint kept its blue shade, a cloud at (117, 75, 78) beside the sky's
    //  (219, 112, 81) (checkpoint 4). Its thinnest cloud gone.
    clouds: {
        ...farClouds,
        file: "/assets/forest/sky-clouds-dusk.webp",
        coverage: 0.6,
    },
    //  No haze: the painting carries its own air, so it decodes as its file
    //  holds it, with no redraw on the sky's worker to hold the loading
    //  screen.
    intensity: 0.55,
};

/** The far mountains at night, painted for it (`scripts/sky/hour.py`):
 *  stars, the moon low over the lake on the moon's own path's bearing
 *  (`night/clock.ts`), its path down the painted lake, and the ridges
 *  blue-black with moonlit snow, as set D's night targets draw them. The
 *  engine's painted sky draws no moon, so the disc is painted, held where
 *  the night's moon stands all night. The night look's gradient lights the
 *  scene's sky light. */
export const farMountainsNight: LookBackground = {
    file: "/assets/forest/sky-far-night.webp",
    skyMask: farMountains.skyMask,
    yawRadians: farMountains.yawRadians,
    //  No cloud layer: the noon's painted band read as day cloud over the
    //  stars at any tint, its edges hard against the dark.
    //  No haze, as the dusk's: the painting carries its own air.
    intensity: 0.9,
};

/** Dawn warms the horizon while the mountains and lake stay visible. */
export const farMountainsDawn: LookBackground = {
    ...farMountains,
    //  The dusk's small glow, so no halo stands round the low sun.
    sun: {
        angleRadians: 0.028,
        intensity: 8,
        glow: { radiusRadians: 0.2, intensity: 0.2 },
    },
    clouds: { ...farClouds, color: "#ffe2d4" },
    intensity: 0.42,
    haze: { color: "#f4c8b0", amount: 0.32, heightRadians: 0.35 },
};

/** The second of the cycle the dusk starts at, and the night. */
const duskStart = dawnSeconds + daySeconds;
const nightStart = cycleSeconds - nightSeconds;

/** The moon's path by the dark a scene draws, as `<Landscape moonPath>`
 *  takes it: over the lake all night, its light about 20 degrees up in the
 *  ordinary night and at the painted disc's 5 in the Deep. */
export const forestMoonPaths: Readonly<Record<ForestDark, MoonPath>> = {
    [ForestDark.Ordinary]: createForestMoonPath(moonPeakRadians),
    [ForestDark.Deep]: createForestMoonPath(deepMoonPeakRadians),
};

/** A look over one of the engine's, as each of the forest's hours is. */
type ForestLook = Extract<LookPick, { base: unknown }>;

/** The wind every hour shares: the noon's, the hour a player spends most
 *  of the cycle in. The weather owns the wind on the tick, so a day look
 *  keeps one speed, and a speed change keeps the sway's phase (the day
 *  cycle design). The dawn's calm of 1.5 and the dusk's 2 go with it. */
const forestWind = paintedNoon.wind;

/** The gradient every hour shares. The painted panoramas draw the sky and
 *  light the scene, so no frame draws the gradient, and the day looks
 *  hold a sky's gradient whole: one for every hour. */
const forestGradient = paintedNoon.sky;

/** `look` as one hour of the day keys: its own values, with the wind and
 *  the gradient every hour shares. */
const readKeyLook = (look: ForestLook): ForestLook => ({
    ...look,
    wind: forestWind,
    sky: forestGradient,
});

/** The forest edge's looks keyed by the cycle's second, which the rig
 *  blends value by value each frame on a monotone cubic, so no value steps
 *  or turns a corner at a key. The sun and the moon move on their own
 *  paths (`night/clock.ts`), and the light each look scales follows them.
 *  Valheim keys its morning, day, evening and night environments the same
 *  way, and Unity blends its volumes by weight (from memory). */
const readLookKeys = (
    nightLook: ForestLook,
): readonly (readonly [number, ForestLook])[] => [
    //  The moon's light gone, the sun not yet up.
    [dawnSeconds - 35, readBeforeSunrise(nightLook)],
    //  The sun 10 degrees up, the dawn's look whole: the night's gives way
    //  to it over the six minutes of the dawn's light.
    [dawnSeconds + 95, paintedDawn],
    //  The sun 39 degrees up, the morning past.
    [dawnSeconds + 282, paintedNoon],
    //  About 29 degrees up: the golden hour warms from here to the dusk's
    //  look, its bloom rising from the noon's none. From 17 degrees, two
    //  cold reads found the palette turned in 30 s and then held.
    [duskStart - 235, paintedNoon],
    //  5.6 degrees up, the dusk's look whole.
    [duskStart - 60, paintedDusk],
    //  Sunset as the night falls.
    [nightStart, paintedDusk],
    //  The twilight's end, the night whole under the moon.
    [nightStart + twilightSeconds, nightLook],
    //  The dawn's twilight starts as the sky pales.
    [cycleSeconds - 120, nightLook],
];

/** The dawn's look before sunrise: the night's moon strength, so the key
 *  light's strength holds while the moon fades and rises only with the
 *  sun, and the valley's mist and air still blue. Blended to the dawn's
 *  from the night's, the fading moon was lifted three times over, and the
 *  ground's light rose and then fell before sunrise. With the dawn's pale
 *  mist whole by then, the valley read as a white sheet under the night's
 *  stars (the dawn strip at Medium). */
const readBeforeSunrise = (nightLook: ForestLook): ForestLook => ({
    ...paintedDawn,
    sun: nightLook.sun,
    //  About two fifths of the way from the night's air to the dawn's.
    fog: { ...paintedDawn.fog, color: "#5e6a88" },
    heightFog: {
        ...paintedDawn.heightFog,
        color: "#5b6a8a",
        farColor: "#6c7a9c",
    },
});

/** Seconds the dusk's painted sky takes to blend into the night's. */
const nightSkyBlendSeconds = 120;

/** The cycle's second the night's painted sky stands whole from, its
 *  blend from the dusk's over. */
export const nightSkySecond =
    nightStart + twilightSeconds + nightSkyBlendSeconds / 2;

/** The painted sky behind each stretch of the cycle: the second its
 *  blend from the sky before is centred on, the seconds the blend takes,
 *  and the sky. Each blends while the light turns with it, so the sky
 *  never runs ahead of the ground: the night's stars into the dawn's haze
 *  over two minutes as the twilight pales the valley's mist, the dawn's
 *  into the noon's with the sun about 12 degrees up, the noon's into the
 *  dusk's as the golden hour warms, and the dusk's into the night's over
 *  two minutes round the twilight's end, where both stand dim. Over 60 s,
 *  two cold reads found the dawn's sky turned from night to day in one
 *  30 s step while the ground was still dim. The dawn's single swap
 *  stepped 26.7 to 40.9 luma of 255 in one frame. */
const skyStretches: readonly (readonly [number, number, LookBackground])[] = [
    [dawnSeconds - 70, 120, farMountainsDawn],
    [dawnSeconds + 112, 90, farMountains],
    [duskStart - 110, 90, farMountainsDusk],
    [nightStart + twilightSeconds, nightSkyBlendSeconds, farMountainsNight],
];

/** The day's sky keys: each stretch's sky held, and blended into the next
 *  round its second. */
const forestSkyKeys: readonly DayLook[] = skyStretches.flatMap(
    ([second, blendSeconds, sky], index) => {
        const before =
            skyStretches[
                (index + skyStretches.length - 1) % skyStretches.length
            ][2];
        return [
            { hour: readCycleHour(second - blendSeconds / 2), sky: before },
            { hour: readCycleHour(second + blendSeconds / 2), sky },
        ];
    },
);

/** What the forest edge draws through the day, as `<Landscape dayLooks>`
 *  takes it: each hour's look and each stretch's painted sky, keyed by
 *  the day clock's hour. */
export function readForestDayLooks(
    dark: ForestDark,
    distanceFog?: LookDistanceFog,
): readonly DayLook[] {
    const nightLook = dark === ForestDark.Deep ? deepNight : paintedNight;
    return [
        ...readLookKeys(nightLook).map(([second, look]) => ({
            hour: readCycleHour(second),
            look: {
                ...readKeyLook(look),
                ...(distanceFog && { distanceFog }),
            },
        })),
        ...forestSkyKeys,
    ];
}

/** The painted sky a page opened at `second` meets first, so it preloads
 *  that sky with the scene. */
export function readForestSky(second: number): LookBackground {
    const at = ((second % cycleSeconds) + cycleSeconds) % cycleSeconds;
    let sky = skyStretches[skyStretches.length - 1][2];
    for (const [start, , stretch] of skyStretches)
        if (at >= start) sky = stretch;
    return sky;
}

/** An ease in and out, so a change starts and ends at rest. */
const smooth = (share: number) => share * share * (3 - 2 * share);

/** The share of the moon's water the lake draws at `second`: none by day,
 *  rising over the twilight as the moon takes the light, whole through the
 *  night, and falling over the dawn's twilight as the moon's light fades.
 *  The lake's two waters blend by it, since a switch of roughness changes
 *  the sky's mirror on the water while it shows. */
export function readLakeMoonShare(second: number) {
    const at = ((second % cycleSeconds) + cycleSeconds) % cycleSeconds;
    if (at >= nightStart && at < nightStart + twilightSeconds)
        return smooth((at - nightStart) / twilightSeconds);
    if (at >= nightStart + twilightSeconds) {
        const dawn = at - (cycleSeconds - lakeDawnSeconds / 2);
        return dawn <= 0 ? 1 : 1 - smooth(dawn / lakeDawnSeconds);
    }
    if (at < lakeDawnSeconds / 2)
        return 1 - smooth((at + lakeDawnSeconds / 2) / lakeDawnSeconds);
    return 0;
}

/** Seconds the lake's moon falls over round the dawn's start, while the
 *  moon's light fades and before the sun gives any. */
const lakeDawnSeconds = 240;

/** The share of the bark's rim (`setBarkRimShare`) drawn at `second`:
 *  whole while the sun is the key light and none while the moon is, since
 *  under a moon low in the view the rim drew a pale seam down every trunk
 *  toward it, and toward each lamp a trunk stands in front of.
 *  Hunt: Showdown's and Arc Raiders' night woods draw no such line. It
 *  falls over the twilight, while the moon gives a tenth of its light,
 *  and rises over the dawn's last minute, so the sunrise finds it whole.
 *  The Deep's own look keeps it, its trunks' rims the route past the
 *  lamp's pool. */
export function readBarkRimShare(second: number, dark: ForestDark) {
    if (dark === ForestDark.Deep) return 1;
    const at = ((second % cycleSeconds) + cycleSeconds) % cycleSeconds;
    if (at >= nightStart && at < nightStart + twilightSeconds)
        return 1 - smooth((at - nightStart) / twilightSeconds);
    if (at >= dawnSeconds - rimDawnSeconds && at < dawnSeconds)
        return smooth((at - dawnSeconds + rimDawnSeconds) / rimDawnSeconds);
    return at >= nightStart || at < dawnSeconds ? 0 : 1;
}

/** Seconds before sunrise the bark's rim rises over. */
const rimDawnSeconds = 60;

/** How far the dusk's dark stands at `second`: whole through the pour and
 *  falling over the twilight, so the land outside a light loses its sun as
 *  the dark comes and takes the moon back as the night settles. */
export function readDuskShare(second: number) {
    const at = ((second % cycleSeconds) + cycleSeconds) % cycleSeconds;
    if (at >= duskStart && at < nightStart) return 1;
    if (at >= nightStart && at < nightStart + twilightSeconds)
        return 1 - smooth((at - nightStart) / twilightSeconds);
    return 0;
}
