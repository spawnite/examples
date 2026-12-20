// @vitest-environment node
import { describe, expect, it } from "vitest";
import { Band, bandStarts } from "../../src/gathering/bands";
import { lineRadius, pinePosition } from "../../src/lantern/claims";
import { readBedBand, bandBeds } from "../../src/sound/beds";

//  The Deep's beds: one for each band past the line, darker deeper, read
//  from where the player stands along the ground, so a jump or a camera
//  above changes nothing. The fourth band, the grove's, plays the third's.

/** A place `depth` metres past the line, due east of the Pine. */
const pastLine = (depth: number, y = 0) => ({
    x: pinePosition.x + lineRadius + depth,
    y,
    z: pinePosition.z,
});

describe("the bed a place plays", () => {
    it("plays no band's bed inside the line", () => {
        expect(readBedBand(pastLine(-5))).toBe(Band.Woods);
    });

    it("plays each band's bed past the line, the third's from the third band on", () => {
        expect(readBedBand(pastLine(1))).toBe(Band.First);
        expect(readBedBand(pastLine(bandStarts[Band.Second] + 1))).toBe(
            Band.Second,
        );
        expect(readBedBand(pastLine(bandStarts[Band.Third] + 1))).toBe(
            Band.Third,
        );
        expect(readBedBand(pastLine(bandStarts[Band.Fourth] + 50))).toBe(
            Band.Third,
        );
    });

    it("reads the ground, never the height", () => {
        expect(readBedBand(pastLine(1, 80))).toBe(Band.First);
    });
});

describe("the band beds", () => {
    it("has one bed for each of the three bands, each its own file", () => {
        const files = bandBeds.map(({ url }) => url);
        expect(bandBeds.map(({ band }) => band)).toEqual([
            Band.First,
            Band.Second,
            Band.Third,
        ]);
        expect(new Set(files).size).toBe(3);
    });
});
