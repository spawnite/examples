import {
    ToneMappingMode,
    type LiveWeather,
    type LookPick,
    type LookSky,
    type SeaOptions,
    WaterReflectionSource,
} from "@spawnite/engine";
import { islandDaylight, islandLook, islandSky } from "../views/look";
import { lobbyZoom } from "./lobbyLayout";
import type { LobbyCameraStand } from "./lobbyStore";

//  The lobby's own light and sea, which the island's Landscape takes while
//  the lobby shows, so the lobby's bright blue sea and pale mist
//  never touch the island's play look. The lobby's frame stands about
//  312 m off it held upright and 104 m sideways, and the camera opens at
//  `lobbyZoom.nearest` of that, so what the frame should hold the same
//  either way goes by those distances rather than by metres: the mist by
//  the frame's, so the rows stay clear at any zoom, and the glints by the
//  camera's where it opens.

/** The lobby's sea: a saturated azure a shade under the colour it reads as,
 *  since the strong sun lifts it, with lighter cut-glass facets about
 *  3 m across, a cyan band round every shore and rock, and a white ring.
 *  Its glints gather into one strip under the sun, down the screen's
 *  right edge: each flashes only within a few hundredths
 *  of a radian of the sun's mirror, leaning a little more, as a white star
 *  in a gold glow, the gold the Sail route draws too. */
const lobbySea: SeaOptions = {
    color: "#008cee",
    horizonColor: "#12a0f0",
    shallowColor: "#26d2e4",
    shallowDepth: 2.4,
    absorptionDistance: 0,
    facetSize: 3,
    facetContrast: 0.3,
    foamDepth: 0.4,
    contactFoamWidth: 1.6,
    contactShallowWidth: 4,
    //  No swell and no mirrored landscape: together they took 55% of the
    //  lobby's GPU frame on an Apple GPU, where the sea is most of the
    //  frame, and neither shows from the lobby's camera. The ripples, the
    //  facets and the glints carry the sea's motion, and the island's map
    //  lies past the 400 m the landscape's mirror reaches.
    waveHeight: 0,
    reflectionSource: WaterReflectionSource.Sky,
    directSpecularIntensity: 0.6,
    //  A flat painted turquoise: calm ripples under the facets, and the
    //  sky's mirror at under the physical strength, so the water's own
    //  colour carries the frame.
    roughness: 0.2,
    reflectionIntensity: 0.6,
    //  A wide white band at the shore, six times a thin 0.2 m line, on
    //  the island's beaches.
    shoreFoamWidth: 1.2,
    sparkleIntensity: 5,
    sparkleSpreadRadians: 0.06,
    sparkleConeHalfAngleRadians: 0.06,
    sparkleGlowIntensity: 0.6,
    sparkleGlowColor: "#ffe27a",
    sparkleGlowScale: 2,
};

/** A glint's cell in camera distances, held upright and sideways. Held
 *  upright, about 9 px on a phone's screen, with each star's glow two
 *  cells wide, so the strip holds many stars of a full star's size, as
 *  dense as a painted glitter. Held sideways, the frame's height is the phone's short side,
 *  so the cell also grows by the screen's width over its height. There
 *  the strip lies on the far sea in the top right corner, where a cell of
 *  half the size spans too few pixels to draw its star, so sideways keeps
 *  the cell twice as large. */
const glintShare = { upright: 0.006, sideways: 0.012 };

/** The lobby's sea for a frame `distance` metres off the lobby, on a
 *  screen `aspect` wide over its height. Its glints are sized for the
 *  camera where it opens, so the view a player opens on holds full-size
 *  stars. */
export function createLobbySea(distance: number, aspect: number): SeaOptions {
    const share = glintShare[aspect > 1 ? "sideways" : "upright"];
    return {
        ...lobbySea,
        sparkleSize: distance * lobbyZoom.nearest * share * Math.max(1, aspect),
    };
}

/** The mist's start and end, in camera distances: every row clear, and a
 *  soft mist over the screen's top edge alone, so the far row stays
 *  saturated. */
const mistStart = 1.1;
const mistEnd = 1.45;

/** The north offset that stands the sun straight ahead of the lobby's
 *  camera at 15:00, the hour the shots pin, with the lobby's raised arc. */
const sunAheadRadians = 1.05;
/** How far past the frame's right edge the sun stands, so its glints run
 *  down that edge rather than through the islands. */
const glintMarginRadians = (3 * Math.PI) / 180;
/** How high the sun's arc rises, held upright and sideways: held upright
 *  its glints run from mid-screen down the right edge;
 *  held sideways, the wider frame's right edge looks further off, so a
 *  lower sun puts the glints in the top right corner, where the landscape
 *  frame draws them under its horizon. */
const sunElevationRadians = { upright: 0.62, sideways: 0.4 };

//  The engine's looks map the frame with ACES, as Unreal's default does,
//  and Unity's URP and Godot offer it; its curve mixes the channels, so
//  the sea's red never falls under about 0x2f whatever its colour, and
//  an azure such as #058dc9 reads grey. The lobby takes three's
//  Neutral, Khronos PBR Neutral, which keeps hue and saturation as Unity
//  URP's own Neutral mode does; Godot offers no such curve. Its exposure
//  is 2, about 1.3 times the island's 1.55, since Neutral draws mid tones
//  darker than ACES. The island's play look keeps ACES.
const lobbyToneMapping = ToneMappingMode.NEUTRAL;
const lobbyExposure = 2;

/** The lobby's sky, which its camera never sees, looking down past the
 *  horizon: it lights the lobby through the environment the engine bakes
 *  from it. A bright azure over the mist, reached a few degrees up. */
const lobbySky = {
    ...islandSky,
    topColor: "#1a86e8",
    horizonColor: "#cfe9f2",
    curve: 0.05,
} satisfies LookSky;

/** The lobby's layer over the island's weather: its mist keeps its band,
 *  sized by the camera's distance, where the rain's fog factor would pull
 *  it in over the whole island; the rain still greys, dims and streaks the
 *  frame. */
export const lobbyWeather: Partial<LiveWeather> = { fog: 1 };

/** What the lobby's look reads of its camera: its distance off the lobby,
 *  its lens's height and the screen's width over its height. */
export interface LobbyLookOptions extends Pick<
    LobbyCameraStand,
    "distance" | "fovDegrees"
> {
    aspect: number;
}

/** The lobby's look over the island's, for its camera: the island's sun,
 *  a paler gold under the Neutral curve, turned to stand just past the
 *  frame's right edge, where the sea's glints then run, and raised so the
 *  palms' shadows stay short; a pale mist at the
 *  frame's top in place of the island's turquoise haze, as a plain fog with
 *  no height fog. */
export function createLobbyLook({
    distance,
    fovDegrees,
    aspect,
}: LobbyLookOptions): LookPick {
    const halfWidth = Math.atan(
        Math.tan((fovDegrees * Math.PI) / 360) * aspect,
    );
    return {
        ...islandLook,
        fog: {
            color: "#cfe9f2",
            near: distance * mistStart,
            far: distance * mistEnd,
        },
        heightFog: false,
        sky: lobbySky,
        toneMapping: lobbyToneMapping,
        exposure: lobbyExposure,
        northOffsetRadians: sunAheadRadians - halfWidth - glintMarginRadians,
        sunElevationRadians:
            sunElevationRadians[aspect > 1 ? "sideways" : "upright"],
        daylight: { ...islandDaylight, sunColor: "#ffd490" },
    };
}
