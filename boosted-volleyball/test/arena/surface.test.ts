// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    readArenaNumbers,
    type ArenaNumbers,
} from "../../src/arena/dimensions";
import {
    buildArenaSurface,
    measureCurveRadiusLimit,
    measureNet,
    measureShell,
    measureSurface,
    readCurveRadius,
    readSurfaceTag,
    SurfaceTag,
    type SurfaceHit,
} from "../../src/arena/surface";
import { Side } from "../../src/rules/sides";
import { tuningDefaults, tuningEntries } from "../../src/tuning/defaults";
import { pinnedCourtTuning } from "../arena/pinnedCourt";

const defaults = readArenaNumbers(pinnedCourtTuning);
const curved: ArenaNumbers = { ...defaults, curveRadius: 3 };
const half = Math.SQRT1_2;

/** The planes' bits, as the contract numbers them. */
const bit = {
    floor: 1 << 0,
    roof: 1 << 1,
    endOrange: 1 << 2,
    endBlue: 1 << 3,
    sideNear: 1 << 4,
    sideFar: 1 << 5,
    cornerOrangeNear: 1 << 6,
    bevelOrange: 1 << 10,
    netOrange: 1 << 14,
};

type Row = [
    name: string,
    side: Side,
    point: readonly [number, number, number],
    clearance: number,
    normal: readonly [number, number, number],
    feature: number,
    tag: SurfaceTag,
];

//  The defaults at a 3 m radius: a 64 by 36 m floor, a 20 m roof, 8 m
//  corner cuts, 3 m top edges and a 0.2 m net. Each point is placed by
//  hand from the core, the shell moved 3 m in, and the plane or the edge
//  of the core it projects onto.
const curvedRows: Row[] = [
    [
        "over the floor",
        Side.Orange,
        [-10, 1, 0],
        1,
        [0, 1, 0],
        bit.floor,
        SurfaceTag.Floor,
    ],
    [
        "inside the core",
        Side.Orange,
        [-10, 6, 0],
        6,
        [0, 1, 0],
        bit.floor,
        SurfaceTag.Floor,
    ],
    [
        "in the orange end wall's foot curve",
        Side.Orange,
        [-31, 1, 0],
        3 - 2 * Math.SQRT2,
        [half, half, 0],
        bit.floor | bit.endOrange,
        SurfaceTag.FootCurve,
    ],
    [
        "in the blue end wall's foot curve",
        Side.Blue,
        [31, 1, 0],
        3 - 2 * Math.SQRT2,
        [-half, half, 0],
        bit.floor | bit.endBlue,
        SurfaceTag.FootCurve,
    ],
    [
        "by the end wall",
        Side.Orange,
        [-31.5, 8, 0],
        0.5,
        [1, 0, 0],
        bit.endOrange,
        SurfaceTag.Wall,
    ],
    [
        "behind the end wall",
        Side.Orange,
        [-33, 8, 0],
        -1,
        [1, 0, 0],
        bit.endOrange,
        SurfaceTag.Wall,
    ],
    [
        "by a corner cut",
        Side.Orange,
        [-28 + 0.5 * half, 8, -14 + 0.5 * half],
        0.5,
        [half, 0, half],
        bit.cornerOrangeNear,
        SurfaceTag.CornerCut,
    ],
    [
        "in the crease of the end wall and a corner cut",
        Side.Orange,
        [-29 - 2 * 0.92388, 8, -(42 - 3 * Math.SQRT2 - 29) - 2 * 0.382683],
        1,
        [0.92388, 0, 0.382683],
        bit.endOrange | bit.cornerOrangeNear,
        SurfaceTag.Crease,
    ],
    [
        "by the net plane",
        Side.Orange,
        [-0.5, 1, 0],
        0.4,
        [-1, 0, 0],
        bit.netOrange,
        SurfaceTag.NetPlane,
    ],
    [
        "by the orange upper bevel",
        Side.Orange,
        [-30.939 + 0.5 * half, 18.939 - 0.5 * half, 0],
        0.5,
        [half, -half, 0],
        bit.bevelOrange,
        SurfaceTag.UpperBevel,
    ],
    [
        "in the curve of the end wall and the upper bevel",
        Side.Orange,
        [-29 - 2 * 0.92388, 49.879 - 3 * Math.SQRT2 - 29 + 2 * 0.382683, 0],
        1,
        [0.92388, -0.382683, 0],
        bit.endOrange | bit.bevelOrange,
        SurfaceTag.UpperBevel,
    ],
    [
        "under the roof",
        Side.Orange,
        [-10, 19.5, 0],
        0.5,
        [0, -1, 0],
        bit.roof,
        SurfaceTag.Roof,
    ],
];

function expectHit(hit: SurfaceHit, row: Row) {
    const [, , point, clearance, normal, feature, tag] = row;
    expect(hit.clearance).toBeCloseTo(clearance, 3);
    hit.normal.forEach((v, i) => expect(v).toBeCloseTo(normal[i] ?? 0, 3));
    expect(hit.feature).toBe(feature);
    expect(hit.tag).toBe(tag);
    expect(readSurfaceTag(hit.feature)).toBe(tag);
    //  Every face of the shell holds wheels, the roof and the top edges
    //  too, as Rocket League's ceiling does: only the net blocks alone.
    expect(hit.holds).toBe(tag !== SurfaceTag.NetPlane);
    //  The nearest point lies `clearance` back along the normal.
    hit.point.forEach((v, i) =>
        expect(v).toBeCloseTo(
            (point[i] ?? 0) - (normal[i] ?? 0) * clearance,
            3,
        ),
    );
}

describe("the arena's surface at a 3 m radius", () => {
    const surface = buildArenaSurface(curved);

    it.each(curvedRows)("reads %s", (...row) => {
        const [, side, [x, y, z]] = row;
        expectHit(measureSurface(surface, side, { x, y, z }), row);
    });

    it("rounds the foot of a wall and a corner cut into one blend", () => {
        //  The core's corner where the floor, the orange end wall and a
        //  corner cut meet, and a point out from it inside all three
        //  normals' cone.
        const corner = [-29, 3, -(42 - 3 * Math.SQRT2 - 29)];
        const out = [-1 - half, -1, -half];
        const size = Math.hypot(...out);
        const [x = 0, y = 0, z = 0] = corner.map(
            (v, i) => v + ((out[i] ?? 0) / size) * 1.5,
        );
        const hit = measureSurface(surface, Side.Orange, { x, y, z });
        expect(hit.clearance).toBeCloseTo(1.5, 6);
        expect(hit.feature).toBe(
            bit.floor | bit.endOrange | bit.cornerOrangeNear,
        );
        expect(hit.tag).toBe(SurfaceTag.FootCurve);
        expect(hit.holds).toBe(true);
    });

    it("keeps the shell and the net apart for a mover that meets both", () => {
        const point = { x: -0.5, y: 8, z: -17 };
        expect(measureShell(surface, point).feature).toBe(bit.sideNear);
        expect(measureNet(surface, Side.Orange, point).clearance).toBeCloseTo(
            0.4,
            6,
        );
        //  No curve runs along the net: the side wall beside it is flat
        //  to the net plane.
        expect(measureShell(surface, point).clearance).toBeCloseTo(1, 6);
    });

    it("reuses the hit it is given", () => {
        const out = measureSurface(surface, Side.Orange, { x: 0, y: 5, z: 0 });
        const again = measureSurface(
            surface,
            Side.Orange,
            { x: -10, y: 1, z: 0 },
            out,
        );
        expect(again).toBe(out);
        expect(again.feature).toBe(bit.floor);
    });
});

describe("the arena's surface at a radius of 0", () => {
    const surface = buildArenaSurface(defaults);

    it.each([
        ["over the floor", [-10, 1, 0], 1, bit.floor],
        ["by the end wall's foot", [-31.9, 0.05, 0], 0.05, bit.floor],
        ["by the end wall", [-31.5, 8, 0], 0.5, bit.endOrange],
        ["behind the end wall", [-33, 8, 0], -1, bit.endOrange],
        ["by the net plane", [-0.5, 1, 0], 0.4, bit.netOrange],
    ] as const)(
        "describes today's flat court %s",
        (_, [x, y, z], clearance, feature) => {
            const hit = measureSurface(surface, Side.Orange, { x, y, z });
            expect(hit.clearance).toBeCloseTo(clearance, 6);
            expect(hit.feature).toBe(feature);
        },
    );

    it("is the pinned court, where the default is Rocket League's 2.56 m", () => {
        expect(defaults.curveRadius).toBe(0);
        expect(tuningDefaults.curveRadius).toBe(2.56);
    });
});

/** The smallest court with the deepest corner cuts, the lowest roof, the
 *  deepest top edges and the thickest net, at the largest radius. */
const tight: ArenaNumbers = {
    length: tuningEntries.arenaLength.min,
    width: tuningEntries.arenaWidth.min,
    netHeight: tuningEntries.netHeight.max,
    roofHeight: tuningEntries.roofHeight.min,
    cornerCut: tuningEntries.cornerCut.max,
    topEdge: tuningEntries.topEdge.max,
    netThickness: tuningEntries.netThickness.max,
    curveRadius: tuningEntries.curveRadius.max,
};

describe("the radius against the applied court", () => {
    it("is clamped so a wall face stands between the floor and the bevels", () => {
        const limit = measureCurveRadiusLimit(tight);
        expect(limit).toBeGreaterThan(1);
        expect(limit).toBeLessThan(tuningEntries.curveRadius.max);
        expect(readCurveRadius(tight)).toBe(limit);
        expect(readCurveRadius(curved)).toBe(3);
    });

    it.each([
        ["the defaults at 3 m", curved],
        ["the tightest court at its largest radius", tight],
        //  The measured volleyball maps' size, about where the court may
        //  go, at Rocket League's floor-to-side-wall fillet.
        [
            "a 76 by 50 m court under a 23.5 m roof at 2.56 m",
            {
                ...defaults,
                length: 76,
                width: 50,
                roofHeight: 23.5,
                curveRadius: 2.56,
            },
        ],
    ] as const)(
        "gives every point of a half a surface it lies on, with %s",
        (_, numbers) => {
            const surface = buildArenaSurface(numbers);
            const { length, width, roofHeight } = numbers;
            for (const side of [Side.Orange, Side.Blue]) {
                const sign = side === Side.Orange ? -1 : 1;
                for (let i = 0; i <= 12; i++)
                    for (let j = 0; j <= 12; j++)
                        for (let k = 0; k <= 8; k++) {
                            const p = {
                                x:
                                    sign *
                                    (numbers.netThickness / 2 +
                                        0.05 +
                                        ((length / 2) * i) / 12),
                                y: (roofHeight * k) / 8,
                                z: -width / 2 + (width * j) / 12,
                            };
                            const hit = measureSurface(surface, side, p);
                            expect(Math.hypot(...hit.normal)).toBeCloseTo(1, 6);
                            //  Measured again at its own nearest point,
                            //  the surface is there, with the same normal.
                            const [x, y, z] = hit.point;
                            const on = measureSurface(surface, side, {
                                x,
                                y,
                                z,
                            });
                            expect(Math.abs(on.clearance)).toBeLessThan(1e-6);
                            //  A small step moves the clearance by no more
                            //  than the step.
                            const step = measureSurface(surface, side, {
                                ...p,
                                y: p.y + 0.01,
                            });
                            expect(
                                Math.abs(step.clearance - hit.clearance),
                            ).toBeLessThanOrEqual(0.01 + 1e-9);
                        }
            }
        },
    );
});

describe("the net's slab", () => {
    //  The court a review found the first limit too loose for: the
    //  smallest court, its deepest cut and the thickest net.
    const slab: ArenaNumbers = {
        ...defaults,
        length: 32,
        width: 30,
        cornerCut: 14,
        roofHeight: 20,
        topEdge: 3,
        netThickness: 1,
        curveRadius: 6,
    };
    const surface = buildArenaSurface(slab);

    it("caps the radius so the corner cuts stay out of the slab", () => {
        //  The core's corner cut meets its side wall (√2 - 1) R nearer the
        //  net than the shell's: at the cap, right on the slab's face.
        expect(readCurveRadius(slab)).toBeCloseTo(
            (32 / 2 - 14 - 1 / 2) / (Math.SQRT2 - 1),
            9,
        );
    });

    it.each([Side.Orange, Side.Blue])(
        "keeps a hit of the shell alone on the %s half",
        (side) => {
            const sign = side === Side.Orange ? -1 : 1;
            for (const z of [16, -16, 14.6, -14.6])
                for (const y of [1, 8, 19]) {
                    const hit = measureShell(surface, {
                        x: sign * 0.6,
                        y,
                        z,
                    });
                    expect(sign * hit.point[0]).toBeGreaterThanOrEqual(
                        0.5 - 1e-9,
                    );
                }
        },
    );

    it.each([Side.Orange, Side.Blue])(
        "keeps a hit of the net alone inside the shell on the %s half",
        (side) => {
            const sign = side === Side.Orange ? -1 : 1;
            for (const x of [0, sign * 0.49])
                for (const z of [14.51, -14.51, 12, 0])
                    for (const y of [3.7, 8, 16]) {
                        const hit = measureNet(surface, side, { x, y, z });
                        const [hx, hy, hz] = hit.point;
                        expect(
                            measureShell(surface, { x: hx, y: hy, z: hz })
                                .clearance,
                        ).toBeGreaterThanOrEqual(-1e-9);
                    }
        },
    );
});

describe("a point behind both the shell and the net", () => {
    //  A net a quarter metre thick and whole metres, so the two
    //  clearances tie exactly.
    const surface = buildArenaSurface({
        ...curved,
        netThickness: 0.25,
    });

    it.each([
        ["the shell when it is deeper", [0.2, 8, 18.5], bit.sideFar, -0.5],
        ["the net when it is deeper", [0.375, 8, 18.2], bit.netOrange, -0.5],
        ["the shell on a tie", [0.375, 8, 18.5], bit.sideFar, -0.5],
    ] as const)("takes %s", (_, [x, y, z], feature, clearance) => {
        const hit = measureSurface(surface, Side.Orange, { x, y, z });
        expect(hit.feature).toBe(feature);
        expect(hit.clearance).toBeCloseTo(clearance, 9);
    });
});

describe("a corner cut or a top edge narrower than the curve", () => {
    it.each([
        ["a corner cut wider than the curve", 1.9, bit.cornerOrangeNear],
        ["a corner cut narrower than the curve", 1.6, 0],
    ] as const)("keeps %s, or lets it vanish", (_, cornerCut, corner) => {
        const surface = buildArenaSurface({ ...curved, cornerCut });
        const hit = measureShell(surface, { x: -32, y: 8, z: -18 });
        expect(hit.feature & bit.cornerOrangeNear).toBe(corner);
        if (!corner) expect(hit.feature).toBe(bit.endOrange | bit.sideNear);
    });

    it("lets a narrow top edge vanish between the wall and the roof", () => {
        const surface = buildArenaSurface({ ...curved, topEdge: 0.25 });
        const hit = measureShell(surface, { x: -32, y: 20, z: 0 });
        expect(hit.feature).toBe(bit.endOrange | bit.roof);
        expect(hit.tag).toBe(SurfaceTag.UpperBevel);
    });

    it.each([
        ["just under", -1e-10, 0],
        ["just over", 1e-6, bit.cornerOrangeNear],
    ] as const)(
        "drops a corner cut %s its threshold from every feature",
        (_, step, corner) => {
            const surface = buildArenaSurface({
                ...curved,
                cornerCut: 3 * (2 - Math.SQRT2) + step,
            });
            const hit = measureShell(surface, { x: -32, y: 8, z: -18 });
            expect(hit.feature & bit.cornerOrangeNear).toBe(corner);
        },
    );

    it.each([
        ["just under", -1e-10, 0],
        ["just over", 1e-6, bit.bevelOrange],
    ] as const)(
        "drops a top edge %s its threshold from every feature",
        (_, step, bevel) => {
            const surface = buildArenaSurface({
                ...curved,
                topEdge: 3 * (2 * Math.SQRT2 - 2) + step,
            });
            const hit = measureShell(surface, { x: -32, y: 20, z: 0 });
            expect(hit.feature & bit.bevelOrange).toBe(bevel);
        },
    );

    it("adds no plane for a cut or an edge of 0", () => {
        const surface = buildArenaSurface({
            ...curved,
            cornerCut: 0,
            topEdge: 0,
        });
        expect(surface.core).toHaveLength(6);
    });
});

describe("the normal at a core edge", () => {
    const surface = buildArenaSurface(curved);

    it("takes the lower plane inside the core and the blend just outside", () => {
        //  On the core's edge between the floor and the near side wall,
        //  y = 3 and z = -15: half a metre from both, inside and outside.
        const inside = measureShell(surface, { x: -20, y: 3.5, z: -14.5 });
        expect(inside.feature).toBe(bit.floor);
        expect(inside.normal).toEqual([0, 1, 0]);
        const outside = measureShell(surface, { x: -20, y: 2.5, z: -15.5 });
        expect(outside.feature).toBe(bit.floor | bit.sideNear);
        expect(outside.normal[1]).toBeCloseTo(half, 6);
        expect(outside.normal[2]).toBeCloseTo(half, 6);
        //  The clearance moves no more than the step between them.
        expect(Math.abs(inside.clearance - outside.clearance)).toBeLessThan(
            Math.SQRT2 + 1e-9,
        );
    });

    it("does the same at a core vertex", () => {
        const corner = { x: -29, y: 3, z: -(42 - 3 * Math.SQRT2 - 29) };
        const inside = measureShell(surface, {
            x: corner.x + 0.001,
            y: corner.y + 0.001,
            z: corner.z + 0.003,
        });
        //  One face inside, whichever is nearest.
        expect(inside.tag).toBe(SurfaceTag.Floor);
        const outside = measureShell(surface, {
            x: corner.x - 0.001 * (1 + half),
            y: corner.y - 0.001,
            z: corner.z - 0.001 * half,
        });
        expect(outside.feature).toBe(
            bit.floor | bit.endOrange | bit.cornerOrangeNear,
        );
    });
});

describe("a point that is not a finite number", () => {
    const surface = buildArenaSurface(curved);

    it.each([
        ["the shell", () => measureShell(surface, { x: NaN, y: 1, z: 0 })],
        [
            "the net",
            () => measureNet(surface, Side.Orange, { x: 0, y: Infinity, z: 0 }),
        ],
        [
            "the half",
            () => measureSurface(surface, Side.Blue, { x: 0, y: 1, z: NaN }),
        ],
    ] as const)("is refused by %s", (_, query) => {
        expect(query).toThrow(/finite point/);
    });
});
