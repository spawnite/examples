import { expect, it } from "vitest";
import { readArenaNumbers } from "../../../src/arena/dimensions";
import { buildArenaSurface, measureShell } from "../../../src/arena/surface";
import { tuningDefaults } from "../../../src/tuning/defaults";
import { measureRingRise } from "../../../src/views/ball/ballRing";

const numbers = readArenaNumbers(tuningDefaults);
const surface = buildArenaSurface(numbers);
const r = surface.radius;
const side = numbers.width / 2;
const end = numbers.length / 2;

it.each([
    [0, 0, 0],
    [0, -side + r, 0],
    [end - r * 0.4, 0, r * 0.2],
    [-end + r, 0, 0],
    [0, side, r],
])("centres the ring under the ball at (%s, %s)", (x, z, rise) => {
    expect(measureRingRise(surface, { x, z })).toBeCloseTo(rise);
});

it("follows the rounded join of a side and a corner", () => {
    const x = end - numbers.cornerCut - r * (Math.SQRT2 - 1) + r * 0.3;
    const z = side - r * 0.3;
    const y = measureRingRise(surface, { x, z });
    expect(y).toBeGreaterThan(0);
    expect(measureShell(surface, { x, y, z }).clearance).toBeCloseTo(0);
});
