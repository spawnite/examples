// @vitest-environment node
import { describe, expect, it } from "vitest";
import { readArenaNumbers } from "../../src/arena/dimensions";
import {
    buildOpenSurface,
    makeSurfaceHit,
    measureNet,
    measureShell,
    SurfaceTag,
    traceOpen,
} from "../../src/arena/surface";
import { courseGround } from "../../src/practice/courseGround";
import { Side } from "../../src/rules/sides";
import { tuningDefaults } from "../../src/tuning/defaults";

//  The flight course's ground outdoors: the sea or the land under the car,
//  and solid boxes on it, a platform or the arena seen from outside, met
//  from any side. The net stands nowhere.

const numbers = readArenaNumbers(tuningDefaults);
const deck = { min: [-48, 0, -46], max: [-32, 1, -30] } as const;
const surface = buildOpenSurface(numbers, {
    floorAt: (_x, z) => (z < -47 ? -0.6 : 0),
    floorTop: 0,
    boxes: [deck],
});

function measure(x: number, y: number, z: number) {
    return measureShell(surface, { x, y, z });
}

describe("an open surface", () => {
    it("meets the sea under a car over the water", () => {
        const hit = measure(-60, 2, -80);
        expect(hit.clearance).toBeCloseTo(2.6, 6);
        expect(hit.normal).toEqual([0, 1, 0]);
        expect(hit.tag).toBe(SurfaceTag.Floor);
        expect(hit.holds).toBe(true);
    });

    it("meets a platform's top from above it", () => {
        const hit = measure(-40, 1.5, -38);
        expect(hit.clearance).toBeCloseTo(0.5, 6);
        expect(hit.normal).toEqual([0, 1, 0]);
        expect(hit.tag).toBe(SurfaceTag.Floor);
        expect(hit.point[1]).toBeCloseTo(1, 6);
    });

    it("meets a platform's side as a wall", () => {
        //  Nearer the deck's side than the sand under it.
        const hit = measure(-31.7, 0.5, -38);
        expect(hit.clearance).toBeCloseTo(0.3, 6);
        expect(hit.normal).toEqual([1, 0, 0]);
        expect(hit.tag).toBe(SurfaceTag.Wall);
    });

    it("pushes a point inside a platform out through its nearest face", () => {
        const hit = measure(-40, 0.8, -38);
        expect(hit.clearance).toBeCloseTo(-0.2, 6);
        expect(hit.normal).toEqual([0, 1, 0]);
    });

    it("meets the arena from outside as a solid box", () => {
        const hit = measure(0, 10, -numbers.width / 2 - 4);
        expect(hit.normal[2]).toBeCloseTo(-1, 6);
        expect(hit.tag).toBe(SurfaceTag.Wall);
        expect(hit.clearance).toBeCloseTo(4, 6);
    });

    it("keeps no net", () => {
        const hit = measureNet(surface, Side.Orange, { x: 0, y: 3, z: -60 });
        expect(hit.clearance).toBeGreaterThan(1000);
        expect(hit.holds).toBe(false);
    });
});

describe("traceOpen", () => {
    const open = { floorAt: () => 0, floorTop: 0, boxes: [deck] };
    const down = { x: 0, y: -1, z: 0 };

    it("meets a box's top at its very edge, before the floor under it", () => {
        const hit = makeSurfaceHit();
        expect(
            traceOpen(open, { x: -32.01, y: 2, z: -38 }, down, 3, hit),
        ).toBeCloseTo(1, 6);
        expect(hit.normal).toEqual([0, 1, 0]);
        expect(
            traceOpen(open, { x: -31.99, y: 2, z: -38 }, down, 3, hit),
        ).toBeCloseTo(2, 6);
    });

    it("meets a box's side where the trace enters it there, and nothing a trace leaves", () => {
        const hit = makeSurfaceHit();
        const across = { x: -1, y: 0, z: 0 };
        expect(
            traceOpen(open, { x: -31, y: 0.5, z: -38 }, across, 3, hit),
        ).toBeCloseTo(1, 6);
        expect(hit.normal).toEqual([1, 0, 0]);
        //  Started inside the box: the floor under the trace is all it meets.
        expect(
            traceOpen(open, { x: -40, y: 0.5, z: -38 }, across, 3, hit),
        ).toBe(-1);
    });

    it("meets the rock where a nearly level trace dips into it between two clear ends", () => {
        const hit = makeSurfaceHit();
        const slope = 0.001;
        const along = { x: Math.sqrt(1 - slope * slope), y: -slope, z: 0 };
        const found = traceOpen(
            courseGround,
            { x: -104.24, y: 6.234387337012704, z: -67 },
            along,
            0.48,
            hit,
        );
        expect(found).toBeGreaterThan(0);
        expect(found).toBeLessThan(0.48);
        expect(hit.tag).toBe(SurfaceTag.Floor);
    });

    it("skips the floor's search for a trace wholly over its highest point, and still meets a box", () => {
        const hit = makeSurfaceHit();
        let reads = 0;
        const counted = {
            ...open,
            floorAt: () => {
                reads++;
                return 0;
            },
        };
        expect(
            traceOpen(counted, { x: 0, y: 15, z: -100 }, down, 0.48, hit),
        ).toBe(-1);
        expect(
            traceOpen(counted, { x: -40, y: 1.3, z: -38 }, down, 0.48, hit),
        ).toBeCloseTo(0.3, 6);
        expect(reads).toBe(0);
        //  A trace that reaches the floor's height searches it.
        traceOpen(counted, { x: 0, y: 0.3, z: -100 }, down, 0.48, hit);
        expect(reads).toBeGreaterThan(0);
    });
});

describe("the course's ground", () => {
    it("rises nowhere over its floor's highest point", () => {
        let highest = -Infinity;
        for (let x = -300; x <= 300; x += 0.5)
            for (let z = -300; z <= 300; z += 0.5)
                highest = Math.max(highest, courseGround.floorAt(x, z));
        expect(highest).toBeLessThanOrEqual(courseGround.floorTop);
        expect(highest).toBeGreaterThan(courseGround.floorTop - 0.05);
    });
});
