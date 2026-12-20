// @vitest-environment node
import { describe, expect, it } from "vitest";
import { Color } from "three";
import { createNightMask } from "../../src/night/NightViews";
import { calculateDaylight } from "@spawnite/engine";
import {
    noonHour,
    paintedNight,
    paintedNoon,
} from "../../src/scenes/forestLooks";

/** The relative luminance of a colour's linear light. */
const readLuminance = (color: Color) =>
    0.2126 * color.r + 0.7152 * color.g + 0.0722 * color.b;

describe("the night's pool of lantern light", () => {
    //  The pool's light lands on the field from every side, so a pale
    //  field under it read as the noon: the pool laid 2.4 times the noon
    //  sun's light on the ground (checkpoint 0, claim-night).
    it("lights the ground as a lamp at night, under half the noon sun's light on the screen", () => {
        const { irradiance } = createNightMask();
        const color = new Color(irradiance?.color);
        const pool =
            (irradiance?.intensity ?? 1) *
            readLuminance(color) *
            paintedNight.exposure *
            paintedNight.daylight.nightExposure;
        const noonSun =
            paintedNoon.sun *
            //  The sun's height at the noon's hour, on the engine's arc.
            calculateDaylight(noonHour).direction.y *
            readLuminance(new Color(paintedNoon.daylight.sunColor)) *
            paintedNoon.exposure;
        expect(pool / noonSun).toBeLessThan(0.5);
    });

    //  The pool lit a birch's crown 12 m up as it lit a player, while the
    //  wood round it stayed dark: its light now ends over a home's two
    //  3 m storeys and under the crowns.
    it("lights a home's two storeys whole and is gone under a crown 12 m up", () => {
        const { height, fadeDepth } = createNightMask().irradiance ?? {};
        expect(height).toBeDefined();
        //  The engine fades it over a third of the height where the fade
        //  is left out.
        const fadeStart = height! - (fadeDepth ?? height! / 3);
        expect(fadeStart).toBeGreaterThanOrEqual(6);
        expect(height).toBeLessThan(12);
    });

    it("is warm, a lamp's amber rather than a white light", () => {
        const color = new Color(createNightMask().irradiance?.color);
        expect(color.r).toBeGreaterThan(color.g * 1.5);
        expect(color.g).toBeGreaterThan(color.b * 1.5);
    });
});
