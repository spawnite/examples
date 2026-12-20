import { LookVolume } from "@spawnite/engine";
import { useMemo } from "react";
import { Color } from "three";
import { Band } from "../gathering/bands";
import { bandAirs, readAirKeys, type BandAir } from "../deep/DeepAir";
import { gameValley } from "../lantern/valley";
import { BorderSmoke } from "./BorderSmoke";
import {
    createHeldStep,
    listBorderStepStarts,
    readStepShare,
} from "./darkSteps";

//  The border: the dark closes before a round map's stop, by day and by
//  night, so the player meets no cliff and no wall they see. A volume a
//  step over band 4's air, each a ring that holds its own share of the
//  edge's smoke, so the air is whole over the last 8 m and the character
//  stops inside it. The steps stand close enough that none needs a fade in
//  time. `BorderSmoke.tsx` closes the sky with it, which no volume reaches,
//  by the step these volumes hold.

/** The edge's smoke at its full, by day and by night: a near-black smoke
 *  that hides the ground past about 20 m. The grade's brightness stays as
 *  it is, so the character stays in view in it. One table, so a fog in place
 *  of the dark changes it here alone. Estimates the play check tunes. */
export const borderAirs: Readonly<{ day: BandAir; night: BandAir }> = {
    day: {
        fog: { color: "#0b0a08", near: 1, far: 22 },
        air: "#0b0a08",
        airOpacity: 0.95,
        airStart: 1,
        airDensity: 0.08,
        saturation: -0.5,
        tint: "#d8ccc0",
        dim: 0,
        //  Depth 4's, so the step into the edge changes no grade.
        contrast: bandAirs[Band.Fourth].day.contrast,
        edge: 0.8,
    },
    night: {
        fog: { color: "#0b0a09", near: 1, far: 14 },
        air: "#0b0a09",
        airOpacity: 0.98,
        airStart: 1,
        airDensity: 0.1,
        saturation: -0.5,
        tint: "#c8beb6",
        dim: 0,
        contrast: 0,
        edge: 0.85,
    },
};

/** The active valley's steps, made once. */
const starts = listBorderStepStarts(gameValley);

/** The edge's keys, made once: the smoke scatters no sun, whose glow the
 *  noon's air would draw through it. */
export const borderKeys = readAirKeys(borderAirs.day, borderAirs.night).map(
    ({ hour, look }) => ({
        hour,
        look: {
            ...look,
            heightFog: look.heightFog && { ...look.heightFog, sunScatter: 0 },
        },
    }),
);

/** How much of depth 4's own colour its air draws by day, whose light the
 *  light mask keeps: the far ground read 84, 72, 64 where the whole colour
 *  reads 160, 148, 140. */
const dayAirShare = 0.26;

/** The smoke over the sky, from the colour of the air it closes over to the
 *  edge's, so the far ground and the sky close to one. */
const smokeColors = {
    day: {
        air: new Color(bandAirs[Band.Fourth].day.fog.color).multiplyScalar(
            dayAirShare,
        ),
        dark: new Color(borderAirs.day.air),
    },
    night: {
        air: new Color(bandAirs[Band.Fourth].night.fog.color),
        dark: new Color(borderAirs.night.air),
    },
};

/** The border's dark round the valley's circle; nothing on a square map. */
export function BorderDark() {
    const held = useMemo(() => createHeldStep(starts, gameValley.pine), []);
    return (
        <>
            {starts.map((start, step) => (
                <LookVolume
                    key={start}
                    priority={Band.Fourth + 1}
                    weight={readStepShare(step)}
                    contains={(place) => held.contains(step, place)}
                    dayLooks={borderKeys}
                    fadeInSeconds={0}
                    fadeOutSeconds={0}
                />
            ))}
            {starts.length > 0 && (
                <BorderSmoke held={held} colors={smokeColors} />
            )}
        </>
    );
}
