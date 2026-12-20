// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    edgeTests,
    isLegalLanding,
    latticeMetres,
    listLandings,
    nearTests,
    pickLanding,
    pickWholeLanding,
    readSliceSide,
    sliceTests,
    type LandingPoint,
    type LandingRegion,
} from "../../src/night/landing";

//  The order the arena's hold tries its landings in, over the legal area,
//  each tick. The room tests in test/night/arena.room.test.tsx land a
//  character among real solids.

const out: LandingPoint[] = [];
const anywhere = () => true;

/** A stranger kept out of a 32 m wall at the origin, its limit 2 cm out,
 *  sampled 8 m past it. */
const keptOut: LandingRegion = {
    anyOf: [],
    allOf: [{ x: 0, z: 0, radius: 32.02, isInside: false }],
    bands: [],
    clear: 2,
    edges: [{ x: 0, z: 0, radius: 32.02 }],
    areas: [{ x: 0, z: 0, from: 32.02, to: 40.02 }],
};

/** A defender of a standing 32 m wall at the origin. */
const defending: LandingRegion = {
    anyOf: [{ x: 0, z: 0, radius: 32 }],
    allOf: [],
    bands: [],
    clear: 2,
    edges: [{ x: 0, z: 0, radius: 31.98 }],
    areas: [{ x: 0, z: 0, from: 0, to: 32 }],
};

/** The same wall rising: 2 m clear of its line, either side. */
const rising: LandingRegion = {
    ...defending,
    bands: [{ x: 0, z: 0, radius: 32 }],
    edges: [
        { x: 0, z: 0, radius: 30 },
        { x: 0, z: 0, radius: 34 },
    ],
};

/** The ticks a slice takes to come round for `region`. */
const readPeriod = (region: LandingRegion) => readSliceSide(region) ** 2;

/** The tick a character at `at(tick)` first lands in `region`, and
 *  where, trying from tick 0 for one period; null where it never does. */
function landWithin(
    region: LandingRegion,
    at: (tick: number) => { x: number; z: number },
    isClear: (x: number, z: number) => boolean,
) {
    for (let tick = 0; tick < readPeriod(region); tick++) {
        const { x, z } = at(tick);
        const point = pickLanding(region, x, z, tick, isClear, out);
        if (point) return { tick, x: point.x, z: point.z };
    }
    return null;
}

/** Whether `x`, `z` lies within `metres` of `to`. */
const isNear = (x: number, z: number, to: [number, number], metres: number) =>
    Math.hypot(x - to[0], z - to[1]) <= metres;

describe("the hold's landings", () => {
    it("land on the nearest point of the line first where the floor there is clear", () => {
        expect(
            landWithin(keptOut, () => ({ x: 20.8, z: 0 }), anywhere),
        ).toEqual({ tick: 0, x: 32.02, z: 0 });
    });

    it("land where two kept-out walls cross, the nearest way out of both", () => {
        const region: LandingRegion = {
            ...keptOut,
            allOf: [
                { x: -20, z: 0, radius: 32.02, isInside: false },
                { x: 30, z: 0, radius: 32.02, isInside: false },
            ],
            edges: [
                { x: -20, z: 0, radius: 32.02 },
                { x: 30, z: 0, radius: 32.02 },
            ],
            areas: [
                { x: -20, z: 0, from: 32.02, to: 40.02 },
                { x: 30, z: 0, from: 32.02, to: 40.02 },
            ],
        };
        const landed = landWithin(region, () => ({ x: 5, z: 0 }), anywhere);
        expect(landed?.tick).toBe(0);
        expect(landed?.x).toBeCloseTo(5, 5);
        expect(Math.abs(landed?.z ?? 0)).toBeCloseTo(
            Math.sqrt(32.02 ** 2 - 25 ** 2),
            5,
        );
    });

    it("reach a stranger's one clear spot on the far side of the wall within a period", () => {
        const spot: [number, number] = [-32.3, 0];
        const landed = landWithin(
            keptOut,
            () => ({ x: 20.8, z: 0 }),
            (x, z) => isNear(x, z, spot, 0.4),
        );
        expect(landed).not.toBeNull();
        expect(isNear(landed!.x, landed!.z, [-32.02, 0], 1)).toBe(true);
    });

    it("reach a stranger's one clear spot while the stranger moves each tick", () => {
        const spot: [number, number] = [-32.3, 0];
        const landed = landWithin(
            keptOut,
            (tick) => ({ x: 20.8 + 0.3 * (tick % 10), z: 0.1 * (tick % 7) }),
            (x, z) => isNear(x, z, spot, 0.4),
        );
        expect(landed).not.toBeNull();
    });

    it("reach a defender's one clear spot between the wall and the post, off every line", () => {
        const spot: [number, number] = [
            25.98 * Math.cos(0.1),
            25.98 * Math.sin(0.1),
        ];
        const landed = landWithin(
            defending,
            () => ({ x: 34, z: 0 }),
            (x, z) => isNear(x, z, spot, 0.4),
        );
        expect(landed).not.toBeNull();
        expect(isNear(landed!.x, landed!.z, spot, 0.4)).toBe(true);
    });

    it("land a defender on a rising line beside a rock that fills the way straight in, clear of the line, on its first tick", () => {
        const isOffRock = (x: number, z: number) =>
            !(x > 22 - 0.35 && x < 30.6 + 0.35 && Math.abs(z) < 1.5 + 0.35);
        const landed = landWithin(rising, () => ({ x: 31.5, z: 0 }), isOffRock);
        expect(landed?.tick).toBe(0);
        expect(Math.hypot(landed!.x, landed!.z)).toBeLessThanOrEqual(30 + 1e-6);
        expect(Math.abs(landed!.z)).toBeGreaterThan(1.85);
    });

    it("land a stranger past a blocked arc however far round it lies", () => {
        const isPastArc = (x: number, z: number) =>
            Math.abs(Math.atan2(z, x)) > 0.8;
        const landed = landWithin(keptOut, () => ({ x: 30, z: 0 }), isPastArc);
        expect(landed).not.toBeNull();
        expect(Math.abs(Math.atan2(landed!.z, landed!.x))).toBeGreaterThan(0.8);
    });

    it("never land where nothing is clear, and never list more than the budget in a tick", () => {
        for (const region of [keptOut, defending, rising]) {
            expect(
                landWithin(
                    region,
                    () => ({ x: 31, z: 1 }),
                    () => false,
                ),
            ).toBe(null);
            for (let tick = 0; tick < readPeriod(region); tick++) {
                const listed = listLandings(region, 31, 1, tick, out);
                //  The edges' points and crossings, then the two budgets.
                expect(listed.length).toBeLessThanOrEqual(
                    edgeTests + nearTests + sliceTests,
                );
                for (const point of listed)
                    expect(isLegalLanding(region, point.x, point.z)).toBe(true);
            }
        }
    });

    it("end their slices' side and hold the budget each tick, however many areas and crossing edges the region holds", () => {
        const region: LandingRegion = {
            anyOf: [],
            allOf: [],
            bands: [],
            clear: 2,
            //  Twelve walls 2 m apart, each crossing every other.
            edges: Array.from({ length: 12 }, (_, index) => ({
                x: index * 2,
                z: 0,
                radius: 10,
            })),
            //  41 small floors, past the slices' bound at any spacing.
            areas: Array.from({ length: 41 }, (_, index) => ({
                x: index * 3,
                z: 5,
                from: 0,
                to: 1,
            })),
        };
        const side = readSliceSide(region);
        expect(Number.isFinite(side)).toBe(true);
        for (let tick = 0; tick < 8; tick++)
            expect(
                listLandings(region, 3, 0, tick, out).length,
            ).toBeLessThanOrEqual(edgeTests + nearTests + sliceTests);
    });

    it("reach a clear lattice point however far it ranks in a slice past the budget, a later period taking the next part", () => {
        const region: LandingRegion = {
            anyOf: [],
            allOf: [],
            bands: [],
            clear: 2,
            edges: [],
            //  41 floors 9 m round, 32 m apart, more than a slice holds.
            areas: Array.from({ length: 41 }, (_, index) => ({
                x: 32 * (index - 20),
                z: 8,
                from: 0,
                to: 9,
            })),
        };
        const period = readPeriod(region);
        let landed: LandingPoint | null = null;
        for (let tick = 0; tick < 8 * period && !landed; tick++)
            landed = pickLanding(
                region,
                0,
                0,
                tick,
                (x, z) => x === 640 && z === 0,
                out,
            );
        expect(landed).toMatchObject({ x: 640, z: 0 });
    });

    it("reach a clear point of a slice past the budget however the character moves between the slice's visits", () => {
        //  128 floors 1 m round on a 16 m grid, each centre in the same
        //  slice, two slices' budget of them.
        const ways = Array.from({ length: 8 }, (_, index) => 16 * (index + 1));
        const region: LandingRegion = {
            anyOf: [],
            allOf: [],
            bands: [],
            clear: 2,
            edges: [],
            areas: [...ways.map((x) => -x), ...ways].flatMap((x) =>
                [0, ...ways.slice(0, 7)].map((z) => ({ x, z, from: 0, to: 1 })),
            ),
        };
        const period = readPeriod(region);
        let landed: LandingPoint | null = null;
        //  The character crosses from one side to the other between
        //  visits, so the clear point ranks far on the visits that would
        //  take the far part, and near on the others.
        for (let visit = 0; visit < 8 && !landed; visit++)
            landed = pickLanding(
                region,
                visit % 2 === 0 ? -64 : 64,
                0,
                visit * period,
                (x, z) => x === 128 && z === 0,
                out,
            );
        expect(landed).toMatchObject({ x: 128, z: 0 });
    });

    it("reach a clear point however the region's areas change between visits", () => {
        //  Three floors 72 m round, each past half a slice's budget at the
        //  widest side a slice could page through, the clear point only in
        //  the middle one.
        const floor = (x: number) => ({ x, z: 0, from: 0, to: 72 });
        const region = (areas: LandingRegion["areas"]): LandingRegion => ({
            anyOf: [],
            allOf: [],
            bands: [],
            clear: 2,
            edges: [],
            areas,
        });
        const [west, middle, east] = [floor(-304), floor(0), floor(304)];
        //  The character comes in range of another floor between visits.
        const visits = [region([west, middle]), region([middle, east])];
        const period = readPeriod(visits[0]);
        expect(readPeriod(visits[1])).toBe(period);
        let landed: LandingPoint | null = null;
        for (let visit = 0; visit < 2 && !landed; visit++)
            landed = pickLanding(
                visits[visit % 2],
                0,
                10,
                visit * period,
                (x, z) => x === 0 && z === 0,
                out,
            );
        expect(landed).toMatchObject({ x: 0, z: 0 });
    });

    it("try every legal lattice point of the area once a period, and list the same points a period on", () => {
        for (const region of [keptOut, defending, rising]) {
            const period = readPeriod(region);
            const tried = new Set<string>();
            for (let tick = 0; tick < period; tick++)
                for (const point of listLandings(region, 31, 1, tick, out))
                    tried.add(`${point.x.toFixed(3)},${point.z.toFixed(3)}`);
            const step = latticeMetres;
            const reach = Math.floor(region.areas[0].to / step);
            for (const area of region.areas)
                for (let i = -reach; i <= reach; i++)
                    for (let j = -reach; j <= reach; j++) {
                        const x = i * step;
                        const z = j * step;
                        const away = Math.hypot(x, z);
                        if (away < area.from || away > area.to) continue;
                        if (!isLegalLanding(region, x, z)) continue;
                        expect(
                            tried.has(`${x.toFixed(3)},${z.toFixed(3)}`),
                        ).toBe(true);
                    }
            const list = (tick: number) =>
                listLandings(region, 31, 1, tick, out).map(
                    (point) => `${point.x},${point.z}`,
                );
            expect(list(period + 3)).toEqual(list(3));
        }
    });
});

//  A one-off placement, such as the bench's at its bound, tries every
//  slice of the lattice in one call.
describe("a whole search of the lattice", () => {
    const disc: LandingRegion = {
        anyOf: [{ x: 0, z: 0, radius: 2.75 }],
        allOf: [],
        bands: [],
        clear: 0,
        edges: [{ x: 0, z: 0, radius: 1 }],
        areas: [{ x: 0, z: 0, from: 0, to: 2.75 }],
    };
    //  The one clear point, which the first tick's slice leaves out.
    const isClear = (x: number, z: number) => x === -2.5 && z === 0;

    it("finds the one clear point a later slice holds", () => {
        const out: LandingPoint[] = [];
        expect(readSliceSide(disc)).toBeGreaterThan(1);
        expect(pickLanding(disc, 20, 0, 0, isClear, out)).toBeNull();
        expect({ ...pickWholeLanding(disc, 20, 0, 0, isClear, out) }).toEqual({
            x: -2.5,
            z: 0,
            distance: 22.5,
        });
        expect(pickWholeLanding(disc, 20, 0, 0, () => false, out)).toBeNull();
    });
});
