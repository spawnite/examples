// @vitest-environment node
import { Matrix4, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { wheels } from "../../../src/car/sprung";
import { flipTilt } from "../../../src/views/carEffects/carBursts";
import {
    bellyGlow,
    isBellyLit,
    readBellyGlow,
    writeBellyGlowPlace,
} from "../../../src/views/carEffects/bellyGlow";

/** A fresh read of the glow, lit at `amount`. */
function readAt(age: number, tilt: number, amount = 1) {
    return readBellyGlow(
        { age, tilt, amount },
        { isShown: false, sweep: 0, down: 0, brightness: 0 },
    );
}

describe("the glow under the belly as a car flips or jumps in the air", () => {
    const rear = wheels.filter(({ isFront }) => !isFront);
    const halfTrack = Math.min(
        ...rear.map(({ hardpoint }) => Math.abs(hardpoint.x)),
    );
    const tyre = Math.min(...rear.map(({ radius }) => radius));

    it("shows from its first frame for 2 to 6 frames at 120 a second, as a dodge's belly glow does", () => {
        expect(bellyGlow.seconds).toBeGreaterThanOrEqual(2 / 120);
        expect(bellyGlow.seconds).toBeLessThanOrEqual(10 / 120);
        expect(readAt(0, 0).isShown).toBe(true);
        expect(readAt(bellyGlow.seconds, 0).isShown).toBe(false);
        expect(readAt(Number.POSITIVE_INFINITY, 0).isShown).toBe(false);
    });

    it("is brightest as it lights and fades as it goes", () => {
        const first = readAt(0, 0).brightness;
        const middle = readAt(bellyGlow.seconds / 2, 0).brightness;
        expect(first).toBeGreaterThan(middle);
        expect(middle).toBeGreaterThan(0);
    });

    it("lies wide and flat under the belly, tyre to tyre", () => {
        expect(bellyGlow.width).toBeGreaterThanOrEqual(2 * (halfTrack + tyre));
        expect(bellyGlow.height).toBeLessThanOrEqual(bellyGlow.width / 2);
    });

    it("is bright enough to read in a still taken at its press", () => {
        //  Its first frame adds six times the light a lit floor gives back
        //  in red, which the sand's own orange cannot swallow.
        expect(
            readAt(0, 0).brightness * bellyGlow.color[0],
        ).toBeGreaterThanOrEqual(6);
    });

    it("is a soft amber, not white", () => {
        const [red, green, blue] = bellyGlow.color;
        expect(green).toBeLessThan(0.7 * red);
        expect(blue).toBeLessThanOrEqual(0.3 * red);
    });

    it("lights on a first jump too, so the jump's sheet warms the tyres, and on nothing else", () => {
        expect(isBellyLit({ floor: 0, jump: 1 })).toBe(true);
        expect(isBellyLit({ floor: 1, jump: 0 })).toBe(true);
        expect(isBellyLit({ floor: 0, jump: 0 })).toBe(false);
    });

    it("sweeps back as a flip leans, and sinks straight down on a second jump", () => {
        const late = bellyGlow.seconds * 0.9;
        const flipStart = readAt(0, flipTilt);
        const flipLate = readAt(late, flipTilt);
        const jumpStart = readAt(0, 0);
        const jumpLate = readAt(late, 0);
        expect(flipLate.sweep).toBeGreaterThan(flipStart.sweep + 0.1);
        expect(jumpLate.sweep).toBeCloseTo(0, 9);
        expect(jumpLate.down).toBeGreaterThan(jumpStart.down + 0.05);
    });

    it("scales with the effect's amount, the car's motion setting, and shows none at 0", () => {
        const whole = readAt(0, 0, 1).brightness;
        expect(readAt(0, 0, 0.05).brightness).toBeCloseTo(0.05 * whole, 9);
        expect(readAt(0, 0, 2).brightness).toBeCloseTo(2 * whole, 9);
        expect(readAt(0, 0, 0).isShown).toBe(false);
    });

    it("sweeps along the floor against the flip's own direction, and a second jump's not at all", () => {
        //  A car at the origin, its thruster turned half round, as the
        //  model's is, so its +z runs toward the tail.
        const thruster = new Matrix4().makeRotationY(Math.PI);
        const at = readAt(bellyGlow.seconds * 0.9, flipTilt);
        const placeFor = (x: number, z: number) =>
            writeBellyGlowPlace(new Vector3(), {
                thruster,
                direction: new Vector3(x, 0, z),
                at,
            });
        const still = placeFor(0, 0);
        for (const [x, z] of [
            [0, -1],
            [0, 1],
            [1, 0],
            [-1, 0],
        ] as const) {
            const swept = placeFor(x, z).sub(still);
            //  Against the flip: a forward flip's sweeps back, a right
            //  flip's to the left, and the same distance each way.
            expect(swept.x).toBeCloseTo(-x * at.sweep, 9);
            expect(swept.z).toBeCloseTo(-z * at.sweep, 9);
            expect(swept.y).toBeCloseTo(0, 9);
        }
        //  Under the floor and back toward the tail, from the thruster.
        expect(still.y).toBeCloseTo(-at.down, 9);
        expect(still.z).toBeCloseTo(-bellyGlow.behind, 9);
    });
});
