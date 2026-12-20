import { SkyKind, ToneMappingMode, type LookPick } from "@spawnite/engine";
import { night } from "@spawnite/engine/looks/night";
import hour from "./beachLighting.json";
import { courtBloomThreshold } from "./courtBloom";
import { lobbyLight } from "./lobbyLight";
import { matchLight } from "./matchLight";
import { VenueScreen } from "../venue/venueScreens";

// Home and the flight course share the night rig’s light gains.
const matchLook = {
    base: night,
    //  The key stands for the light banks: about three times the engine's moon.
    sun: matchLight.flood.gain,
    //  Four banks light a ball from every side, where one key leaves the
    //  side away from it black: the fill stands for the other three, from
    //  above, and for the floodlit sand, from below.
    fill: matchLight.flood.fill,
    // At both hours this bias keeps the near cascade from streaking
    // the roof and rear panel. Larger offsets lose the cage shadow.
    sunShadows: { normalBias: 0.035 },
    daylight: {
        moonColor: matchLight.flood.color,
        nightFillColor: matchLight.skyFill,
        fillGroundColor: matchLight.bounce,
        nightExposure: matchLight.exposure,
    },
    sky: {
        kind: SkyKind.Gradient,
        topColor: matchLight.sunlit ? matchLight.zenith : "#03060f",
        horizonColor: matchLight.sunlit ? matchLight.horizon : "#0c1730",
        curve: 0.35,
        clouds: false,
    },
    //  The night look's fog closes at 90 m, which would grey the far end of
    //  a 64 m court from the chase camera: this one starts past the court
    //  and hides the far dunes.
    fog: {
        color: matchLight.sunlit ? matchLight.air : "#0b1426",
        near: 70,
        far: 420,
    },
    // The lamps bloom. The ball takes less light up close from Medium
    // up to allow for the glow that reaches the neighbouring panels.
    bloom: { intensity: 0.8, threshold: courtBloomThreshold },
    ambientOcclusion: false,
    vignette: { offset: 0.35, darkness: 0.45 },
    grading: {
        hue: 0,
        saturation: 0,
        brightness: 0,
        contrast: 0.08,
        tint: "#ffffff",
    },
} satisfies LookPick;

// Share the beach fill and exposure with the flight decks.
const beachLook = {
    ...matchLook,
    // Keep the wheel's 2.2 rim below bloom. The buggy's light bar and
    // the lamp cores still cross it, even with the evening exposure.
    bloom: { ...matchLook.bloom, threshold: 2.35 },
    daylight: {
        ...matchLook.daylight,
        nightFillColor: lobbyLight.sky.color,
        fillGroundColor: lobbyLight.sand.color,
        nightExposure: lobbyLight.exposure,
    },
    vignette: { offset: 0.35, darkness: 0.14 },
} satisfies LookPick;

// The flight deck shares the beach exposure. Keep the flight rings'
// bloom and the course sky separate from the parked car's lights.
const courseLook = {
    ...beachLook,
    bloom: matchLook.bloom,
} satisfies LookPick;

// A low sun gives the sand its relief. Keep a direct reflection off
// steel under the ball on a high return. The fill stands for the banks.
const eveningCourt = {
    ...matchLook,
    sun: hour.court.keyGain,
    sunSpecularScale: hour.court.specular,
    bloom: { ...matchLook.bloom, intensity: hour.court.bloom },
    fill: hour.court.fill,
    toneMapping: { mode: ToneMappingMode.AGX, white: hour.court.white },
    vignette: { offset: 0.35, darkness: 0.24 },
    daylight: {
        ...matchLook.daylight,
        moonColor: lobbyLight.sun.color,
        nightFillColor: hour.court.overhead,
    },
} satisfies LookPick;

/** Private setup shows the beach scenery with the light of the match. */
export function pickCourtLook(screen: VenueScreen) {
    if (screen === VenueScreen.Home) return beachLook;
    if (screen === VenueScreen.Course && matchLight.sunlit) return courseLook;
    return matchLight.sunlit ? eveningCourt : matchLook;
}
