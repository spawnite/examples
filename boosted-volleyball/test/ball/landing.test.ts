// @vitest-environment node
import { Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { readPathAhead, type PathSample } from "../../src/ball/landing";

//  The path the ball's flight takes from now: where it meets the floor, the
//  first wall it bounces off and the arc's points, read from samples of the
//  flight alone.

const tick = 1 / 60;
const gravity = -9.8;
const radius = 0.9;

/** A ball from `from` at `velocity`, bouncing off a wall at x 5 with
 *  `bounce` of its speed and landing at y = radius, stepped tick by tick as
 *  a flight steps. */
function createFlight(from: Vector3, velocity: Vector3, bounce = 1) {
    const states: PathSample[] = [];
    const at = from.clone();
    const speed = velocity.clone();
    let landedAtSeconds: number | null = null;
    for (let index = 0; index < 600; index++) {
        states.push({
            position: at.clone(),
            velocity: speed.clone(),
            landedAtSeconds,
        });
        if (landedAtSeconds !== null) continue;
        speed.y += gravity * tick;
        at.addScaledVector(speed, tick);
        if (at.x > 5 - radius) {
            at.x = 5 - radius - (at.x - (5 - radius)) * bounce;
            speed.x = -speed.x * bounce;
        }
        if (at.y <= radius) {
            at.y = radius;
            speed.set(0, 0, 0);
            landedAtSeconds = (index + 1) * tick;
        }
    }
    return (seconds: number) =>
        states[Math.min(states.length - 1, Math.round(seconds / tick))] ?? null;
}

describe("readPathAhead", () => {
    it("finds the landing and the wall the ball bounces off first", () => {
        const sample = createFlight(new Vector3(0, 3, 0), new Vector3(8, 4, 1));
        const path = readPathAhead(sample, 0, {
            stepSeconds: tick,
            horizonSeconds: 4,
        });
        expect(path.landing).not.toBeNull();
        expect(path.landing?.y).toBeCloseTo(radius, 9);
        //  Back off the wall at x 5, short of it.
        expect(path.landing?.x).toBeLessThan(5 - radius);
        expect(path.wall?.x).toBeCloseTo(5 - radius, 0);
        expect(path.wallSeconds).toBeLessThan(path.landingSeconds ?? 0);
    });

    it("marks a wall that takes all the ball's speed across it", () => {
        const sample = createFlight(
            new Vector3(0, 3, 0),
            new Vector3(8, 4, 1),
            0,
        );
        const path = readPathAhead(sample, 0, {
            stepSeconds: tick,
            horizonSeconds: 4,
        });
        expect(path.wall?.x).toBeCloseTo(5 - radius, 6);
        expect(path.wallSeconds).toBeLessThan(path.landingSeconds ?? 0);
    });

    it("lands where the ball meets the floor, and reads nothing for a landed ball", () => {
        const sample = createFlight(
            new Vector3(0, 1.2, 0),
            new Vector3(1, 0, 0),
        );
        const path = readPathAhead(sample, 0, {
            stepSeconds: tick,
            horizonSeconds: 4,
        });
        expect(path.wall).toBeNull();
        expect(path.landing?.y).toBeCloseTo(radius, 9);
        const landed = readPathAhead(sample, 2, {
            stepSeconds: tick,
            horizonSeconds: 4,
        });
        expect(landed.landing).toBeNull();
        expect(landed.wall).toBeNull();
    });

    it("reads the arc only where asked, and stops it at the landing", () => {
        const sample = createFlight(
            new Vector3(0, 1.2, 0),
            new Vector3(1, 0, 0),
        );
        const without = readPathAhead(sample, 0, {
            stepSeconds: tick,
            horizonSeconds: 4,
        });
        expect(without.arc).toHaveLength(0);
        const path = readPathAhead(sample, 0, {
            stepSeconds: tick,
            horizonSeconds: 4,
            arcSeconds: 1.5,
        });
        expect(path.arc.length).toBeGreaterThan(2);
        expect(path.arc.at(-1)?.y).toBeCloseTo(radius, 9);
        const long = readPathAhead(
            createFlight(new Vector3(0, 3, 0), new Vector3(2, 9, 0)),
            0,
            { stepSeconds: tick, horizonSeconds: 4, arcSeconds: 0.51 },
        );
        //  The arc's first point and one a tick to 0.5 s.
        expect(long.arc).toHaveLength(31);
    });
});
