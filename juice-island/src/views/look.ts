import type {
    LookDaylightColors,
    LookGrading,
    LookPick,
    LookSky,
} from "@spawnite/engine";
import { SkyKind, ToneMappingMode } from "@spawnite/engine";
import { noon } from "@spawnite/engine/looks/noon";

/** The day's grade, which IslandGrade eases from at sunset and night. Its
 *  day tint stays white: Low quality draws no grade, so the day's warmth
 *  lives in the sun, where a phone sees it too. */
export const islandGrading = {
    hue: 0,
    saturation: 0.15,
    brightness: 0,
    contrast: 0.05,
    tint: "#ffffff",
} satisfies LookGrading;

/** The island's day: its sun, moon and fills. */
export const islandDaylight: LookDaylightColors = {
    sunColor: "#ffcf94",
    horizonSunColor: "#ff7a2e",
    moonColor: "#8eaeff",
    nightFillColor: "#4670ea",
    nightExposure: 0.46,
    exposureAdaptation: 1,
    fillSkyColor: "#f2dccc",
};

/** The island's painted sky: a deep blue over a grey horizon, and its
 *  cloud banks low and far. */
export const islandSky = {
    kind: SkyKind.Gradient,
    topColor: "#2a78c2",
    horizonColor: "#8fa6b8",
    sunsetColor: "#e8a050",
    curve: 0.04,
    span: 0.06,
    clouds: false,
    //  Low and far, so the few degrees of sky the tycoon camera sees hold
    //  twice the old ring's banks, inside the phone's triangle budget.
    cloudBanks: {
        color: "#d9a87e",
        shadeColor: "#6e5276",
        count: 64,
        minDistance: 480,
        maxDistance: 820,
        minHeight: 28,
        maxHeight: 60,
        maxPuffs: 7,
    },
} satisfies LookSky;

/** The island's golden hour: a gold sun 25° up at hour 17, which the
 *  sky's light is baked at, so long shadows fall west across
 *  the plots. The sun's path turns 57° east, a north offset of -1 where
 *  the engine keeps 0, as Unreal's Sun Position starts at 0 and Unity's,
 *  Godot's and Roblox's suns are aimed by the scene: unturned, the hill's
 *  face over the fall stands in its own shade, and the island's look lights
 *  it. Over `noon`, the key is 2.9 times
 *  the engine's and the exposure 1.55, since the engine dims a low sun;
 *  the exposure adapts so 10:00 is not blown out, as Unreal's and Unity's
 *  auto exposure keep a day level. The haze starts past the shelf, so only
 *  the far sea takes it: the frame's turquoise, with a narrow sun lobe
 *  at every level. The frame's gold lies
 *  on its horizon, which the tycoon camera does not see, so FarSeaGlow
 *  draws it on the far sea. The night's exposure, 0.46 of this day's, is
 *  about the old 0.72; its moon and fill rise with the day's, so the
 *  night reads a little brighter and still works on a phone after dark,
 *  as Hay Day's night does. The painted sky's deep blue top lights the
 *  shade blue, where the frame's is mauve, so a warm fill over twice
 *  noon's 0.5 carries the shade, as Unity's Gradient ambient and
 *  Godot's ambient colour beside a sky do. */
export const islandLook: LookPick = {
    base: noon,
    environment: { intensity: 0.45 },
    hour: 17,
    northOffsetRadians: -1,
    daylight: islandDaylight,
    sun: 2.9,
    fill: 1.15,
    exposure: 1.55,
    //  The island's turquoise sea and gold sand were matched under ACES
    //  Filmic, whose turn of blue toward cyan and orange toward yellow they
    //  lean on; AgX draws the sea deeper blue and the sand pinker.
    toneMapping: ToneMappingMode.ACES_FILMIC,
    fog: { color: "#5aa6bf", near: 110, far: 380 },
    //  The tycoon camera stands about 60 m off, twice a close camera's 30 m,
    //  so the streaks draw twice as wide in a box that reaches the frame's edges.
    rain: {
        size: { width: 70, height: 24, depth: 70 },
        minWidth: 0.08,
        maxWidth: 0.11,
        count: 3200,
    },
    heightFog: {
        color: "#5aa6bf",
        density: 0.0035,
        height: 0,
        falloff: 0.08,
        start: 100,
        sunScatter: 1,
        sunScatterExponent: 6,
    },
    sky: islandSky,
    grading: islandGrading,
};
