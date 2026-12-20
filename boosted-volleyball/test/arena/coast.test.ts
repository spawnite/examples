// @vitest-environment node
import { Box3, Vector3 } from "three";
import { expect, it } from "vitest";
import { readArenaNumbers } from "../../src/arena/dimensions";
import models from "../../src/models.json";
import { tuningDefaults } from "../../src/tuning/defaults";
import {
    coasterGround,
    islet,
    measureGround,
    measureRoad,
    readDinghies,
    dinghyTravel,
    moorings,
    measureWaterline,
    ranges,
    road,
    seaLevel,
    seaSide,
    worldReach,
} from "../../src/arena/coast";
import { venueLayout } from "../../src/views/venue/venueLayout";
import { createWaterMotion } from "../../src/views/venue/seaMaterial";
import {
    buildDinghy,
    readPlacementMatrix,
} from "../../src/views/venue/venueGeometry";

const numbers = readArenaNumbers(tuningDefaults);

it("stands the court and everything near it on flat ground", () => {
    for (let x = -80; x <= 80; x += 8)
        for (let z = -34; z <= 60; z += 8)
            expect(measureGround(numbers, x, z), `${x}, ${z}`).toBe(0);
});

it("keeps the waterline past a wider court's walls", () => {
    for (const width of [50, 66, 90]) {
        const wide = readArenaNumbers({ ...tuningDefaults, arenaWidth: width });
        for (let x = -90; x <= 90; x += 5)
            expect(measureWaterline(wide, x)).toBeGreaterThan(width / 2 + 5);
    }
});

it("puts the ground over the sea inland and under it offshore", () => {
    for (let x = -600; x <= 600; x += 25) {
        const line = measureWaterline(numbers, x);
        expect(
            measureGround(numbers, x, seaSide * (line - 12)),
        ).toBeGreaterThan(seaLevel);
        const out = seaSide * (line + 14);
        if (Math.hypot(x - islet.x, out - islet.z) > islet.radius)
            expect(measureGround(numbers, x, out)).toBeLessThan(seaLevel);
    }
});

it("keeps the coaster's ground level and the road's grade gentle", () => {
    const { x, z, along, deep } = coasterGround;
    for (const sx of [-1, 0, 1])
        for (const sz of [-1, 0, 1])
            expect(
                measureGround(numbers, x + sx * along, z + sz * deep),
            ).toBeLessThan(0.5);
    for (let at = -600; at < 600; at += 10) {
        const rise =
            measureGround(numbers, at + 10, measureRoad(at + 10)) -
            measureGround(numbers, at, measureRoad(at));
        expect(Math.abs(rise) / 10, `${at}`).toBeLessThan(0.2);
        expect(measureRoad(at)).toBeGreaterThan(
            -measureWaterline(numbers, at) + road.halfWidth,
        );
    }
});

it("raises a range behind each end, inside the world and off the fair", () => {
    const placed = ranges.map((place) => {
        const { min, max } = (
            models as unknown as Record<
                string,
                { bounds: { min: number[]; max: number[] } }
            >
        )[place.piece]?.bounds ?? { min: [], max: [] };
        return new Box3(new Vector3(...min), new Vector3(...max)).applyMatrix4(
            readPlacementMatrix(place, 0, place.scale),
        );
    });
    for (const side of [-1, 1])
        expect(
            placed.some(
                ({ min, max }) =>
                    Math.min(min.x * side, max.x * side) > 240 &&
                    min.z < 0 &&
                    max.z > 0 &&
                    max.y > 45,
            ),
        ).toBe(true);
    for (const { min, max } of placed) {
        expect(Math.min(Math.abs(min.x), Math.abs(max.x))).toBeGreaterThan(240);
        expect(Math.max(Math.abs(min.x), Math.abs(max.x))).toBeLessThan(
            worldReach,
        );
    }
});

function measureDinghyReach(size: number) {
    const boat = buildDinghy(0, 0, 0, size, "#ffffff");
    const bounds = new Box3().setFromArray(boat.getAttribute("position").array);
    boat.dispose();
    return dinghyTravel + Math.max(-bounds.min.x, bounds.max.x);
}

it("keeps both boats clear of the serve views, beach, launch and island", () => {
    for (const width of [numbers.width, 66, 90]) {
        const wide = { ...numbers, width };
        const fleet = readDinghies(wide);
        expect(fleet).toHaveLength(2);
        for (const { x, z, size } of fleet) {
            const reach = measureDinghyReach(size);
            // A 90° view down the centre line from either end must
            // miss the whole sail, including the ends of its travel.
            expect(-z).toBeGreaterThan(wide.length / 2 + Math.abs(x) + reach);
            expect(Math.abs(x - moorings.launch.x)).toBeGreaterThan(reach + 2);
            expect(Math.abs(x - islet.x)).toBeGreaterThan(reach + islet.radius);
            for (const edge of [x - reach, x + reach])
                expect(-z - measureWaterline(wide, edge)).toBeGreaterThan(20);
        }
    }
});

it("updates the same water uniforms when the court or motion setting changes", () => {
    const water = createWaterMotion();
    const lanes = water.boats.map(({ z }) => z);
    const motion = water.motion;
    for (const [width, still] of [
        [90, true],
        [50, false],
    ] as const) {
        const arena = { ...numbers, width };
        water.update(arena, still);
        expect(lanes.map(({ value }) => value)).toEqual(
            readDinghies(arena).map(({ z }) => z),
        );
        expect(motion.value).toBe(still ? 0 : 1);
    }
});

it("keeps the entire run of each sail away from the lookout from the court and the beach", () => {
    const tower = venueLayout.find(({ piece }) => piece === "lookout");
    if (!tower) throw new Error("The layout has no lookout.");
    for (const eye of [
        { x: -4, z: -27 },
        { x: -10, z: -5 },
        { x: 2, z: 1 },
    ]) {
        for (const { x, z, size } of readDinghies(numbers)) {
            // Project the full boat onto the line through the tower.
            const scale = (tower.z - eye.z) / (z - eye.z);
            const gap = Math.abs(eye.x + (x - eye.x) * scale - tower.x);
            expect(gap - measureDinghyReach(size) * scale).toBeGreaterThan(4);
        }
    }
});

it("keeps the western mast below the board from the low side camera", () => {
    const boat = readDinghies(numbers).find(({ x }) => x < 0);
    if (!boat) throw new Error("No western dinghy.");
    const { size, z } = boat;
    const mesh = buildDinghy(0, seaLevel, z, size, "#ffffff");
    const at = mesh.getAttribute("position");
    const drift = mesh.getAttribute("drift");
    const eye = { y: 2.1, z: -5 };
    const distance = numbers.width / 2 + eye.z;
    let peak = 0;
    for (let i = 0; i < at.count; i++) {
        const rise = at.getY(i) + drift.getY(i) - eye.y;
        peak = Math.max(peak, eye.y + (rise * distance) / (eye.z - at.getZ(i)));
    }
    expect(peak).toBeLessThan(numbers.curveRadius);
    mesh.dispose();
});

it("gives each dinghy a rounded hull that stays immersed over the whole swell", () => {
    const hull = buildDinghy(0, 0, 0, 1, "#f55c24");
    const at = hull.getAttribute("position");
    const normal = hull.getAttribute("normal");
    const near = [];
    const far = [];
    for (let i = 0; i < at.count; i++) {
        if (at.getY(i) >= -hull.getAttribute("drift").getY(i)) continue;
        if (at.getZ(i) > 0.5) near.push(normal.getX(i));
        if (at.getZ(i) < -0.5) far.push(normal.getX(i));
    }
    for (const side of [near, far]) {
        expect(new Set(side).size).toBeGreaterThan(3);
    }
    hull.dispose();
});
