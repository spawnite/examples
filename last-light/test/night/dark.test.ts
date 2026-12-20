// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    isInLight,
    lineRadius,
    pine,
    readLightDistance,
    type LightField,
} from "../../src/night/dark";

describe("the lit land", () => {
    //  A first bell's dusk at noon: the day holds the whole land inside the
    //  line, a column of dark 32 m round a lantern 100 m from the Pine, and
    //  the lantern's own 12 m of light inside it.
    const lantern = { x: pine.x + 100, z: pine.z };
    const field: LightField = {
        lights: [{ ...lantern, radius: 12 }],
        lamps: [],
        darks: [{ ...lantern, radius: 32 }],
        dayRadius: lineRadius,
    };

    it("lays the dark inside a dark circle the day would light, and keeps the day past it", () => {
        expect(isInLight(field, lantern.x + 20, lantern.z)).toBe(false);
        expect(readLightDistance(field, lantern.x + 20, lantern.z)).toBeCloseTo(
            -8,
        );
        expect(isInLight(field, lantern.x + 40, lantern.z)).toBe(true);
        expect(isInLight(field, pine.x, pine.z)).toBe(true);
    });

    it("keeps every light inside a dark circle lit, to its own rim", () => {
        expect(isInLight(field, lantern.x, lantern.z)).toBe(true);
        expect(readLightDistance(field, lantern.x + 11, lantern.z)).toBeCloseTo(
            1,
        );
    });

    it("lays no more dark than the night already does once the day is gone", () => {
        const night = { ...field, dayRadius: 0 };
        expect(isInLight(night, lantern.x + 40, lantern.z)).toBe(false);
        expect(isInLight(night, lantern.x + 5, lantern.z)).toBe(true);
    });
});

describe("a carried lamp", () => {
    //  A lit lamp at night 30 m from a claim's 12 m light.
    const claim = { x: pine.x + 100, z: pine.z, radius: 12 };
    const lamp = { x: claim.x + 30, z: claim.z, radius: 3 };
    const field: LightField = {
        lights: [claim],
        lamps: [lamp],
        darks: [],
        dayRadius: 0,
    };

    it("lights its own circle, and the ground between it and the claim's stays dark", () => {
        expect(isInLight(field, lamp.x + 1, lamp.z)).toBe(true);
        expect(isInLight(field, claim.x + 5, claim.z)).toBe(true);
        expect(isInLight(field, lamp.x - 10, lamp.z)).toBe(false);
    });
});
