import { Color } from "three";
import hour from "./beachLighting.json";

/** Keep the night comparison a build choice. The sun stays fixed in
 * world space. At night the key follows the player's end. */
export enum MatchHour {
    Night = "night",
    Dusk = "dusk",
}

const lighting = {
    [MatchHour.Night]: {
        sunlit: false,
        horizon: "#636fa8",
        seaGlow: "#996cb0",
        zenith: "#0c1730",
        air: "#9fb0d0",
        skyFill: "#9aa3b8",
        bounce: "#c2a27c",
        exposure: 0.35,
        flood: {
            color: "#fff0de",
            gain: 3,
            fill: 3,
            bearingOffsetRadians: 1.15,
            peakElevationRadians: 0.95,
        },
    },
    [MatchHour.Dusk]: {
        sunlit: true,
        horizon: hour.sky.air,
        seaGlow: hour.sky.horizon,
        zenith: hour.sky.zenith,
        air: hour.sky.air,
        // The canopies and stands cut the overhead sky seen by the court.
        // Leave the warm light coming back up from the sand independent.
        skyFill:
            "#" +
            new Color(hour.bake.sky.color)
                .lerp(new Color(hour.bake.sun.color), hour.court.warmShare)
                .multiplyScalar(hour.bake.sky.gain * hour.court.skyShare)
                .getHexString(),
        bounce: hour.bake.sand.color,
        exposure: hour.exposure.court,
        flood: hour.flood,
    },
};

export const matchLight = lighting[MatchHour.Dusk];
