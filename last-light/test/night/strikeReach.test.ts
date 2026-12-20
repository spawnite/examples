// @vitest-environment node
import { expect, it } from "vitest";
import { keeperCapsule } from "../../src/movement/keeperBody";
import {
    measureStandOff,
    measureStrikeReach,
    shadeCapsules,
    ShadeKind,
} from "../../src/night/shades";
import {
    ashenStrikeReach,
    biteRange,
    biteStandOff,
} from "../../src/night/claw";

//  A creature's stand-off and blow are measured from the keeper's surface,
//  so a narrower keeper is struck from as far off his coat as before: the
//  numbers below are the ones a 0.35 m keeper met.

const surface = keeperCapsule.radius;

it("plants a common 1.32 m and stands a breaker 1.62 m off the keeper's coat", () => {
    expect(measureStandOff(ShadeKind.Shade) - surface).toBeCloseTo(1.32, 6);
    expect(measureStandOff(ShadeKind.Breaker) - surface).toBeCloseTo(1.62, 6);
});

it("lands the common's hand 4 cm from the keeper's coat", () => {
    expect(biteStandOff - surface - ashenStrikeReach).toBeCloseTo(0.04, 6);
});

it("bites across 2.17 m between the two bodies from its plant, whatever the keeper's girth", () => {
    expect(biteRange).toBeCloseTo(2.17, 6);
    expect(
        measureStrikeReach(ShadeKind.Shade) -
            shadeCapsules[ShadeKind.Shade].radius -
            surface,
    ).toBeCloseTo(biteRange, 6);
});
