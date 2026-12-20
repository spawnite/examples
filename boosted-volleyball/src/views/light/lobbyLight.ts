import { cosine, sine } from "@spawnite/engine/core";

import { Color } from "three";
import hour from "./beachLighting.json";

const lighting = hour.bake;

// The model bake reads the same sRGB swatches and linear gains.
function radiance(source: { color: string; gain: number }) {
    const { r, g, b } = new Color(source.color).multiplyScalar(source.gain);
    return [r, g, b] as const;
}

// Radians above the horizon and from +x toward the sea (-z).
const elevation = (lighting.sun.elevationDegrees * Math.PI) / 180;
const bearing = (lighting.sun.bearingDegrees * Math.PI) / 180;

/** The lobby sky, live lights and baked shadows share the same sun. */
export const lobbyLight = {
    sun: {
        direction: [
            cosine(elevation) * cosine(bearing),
            sine(elevation),
            -cosine(elevation) * sine(bearing),
        ],
        ...lighting.sun,
        linear: radiance(lighting.sun),
    },
    sky: { ...lighting.sky, ...hour.sky, linear: radiance(lighting.sky) },
    sand: { ...lighting.sand, linear: radiance(lighting.sand) },
    lamp: { ...lighting.lamp, linear: radiance(lighting.lamp) },
    horizon: hour.sky.horizon,
    exposure: hour.exposure.beach,
    // Contact tint for the cars on top of the ambient bounce.
    shade: hour.sky.shade,
    zenith: hour.sky.zenith,
    rail: {
        enabled: false,
        position: [-16.7, 7.6, -39.8],
        color: "#ffc587",
        pool: 0,
    },
} as const;
