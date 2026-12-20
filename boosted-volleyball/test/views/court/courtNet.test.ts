// @vitest-environment node
import { measureEndStands } from "../../../src/views/court/standLayout";
import type { BufferGeometry } from "three";
import { describe, expect, it } from "vitest";
import {
    readArenaNumbers,
    type ArenaNumbers,
} from "../../../src/arena/dimensions";
import { tuningDefaults, tuningEntries } from "../../../src/tuning/defaults";
import {
    buildNetPlane,
    buildNetTrim,
    numberArith,
    postOut,
    readStandReach,
    readNetOpacity,
    tapeHeight,
} from "../../../src/views/court/courtNetLook";
import { buildNetWall, measureArea } from "../../../src/views/court/courtShape";

const defaults = readArenaNumbers(tuningDefaults);
it.each([-1, 1])("fades the net near the ball camera on side %i", (sign) => {
    expect(readNetOpacity(0, true)).toBe(0);
    expect(readNetOpacity(sign, true)).toBeLessThan(0.5);
    expect(readNetOpacity(sign * 2, true)).toBeGreaterThan(0.5);
    expect(readNetOpacity(sign * 4, true)).toBe(1);
    expect(readNetOpacity(sign, false)).toBe(1);
});

function readEnd(end: "min" | "max"): ArenaNumbers {
    return {
        length: tuningEntries.arenaLength[end],
        width: tuningEntries.arenaWidth[end],
        netHeight: tuningEntries.netHeight[end],
        roofHeight: tuningEntries.roofHeight[end],
        cornerCut: tuningEntries.cornerCut[end],
        topEdge: tuningEntries.topEdge[end],
        netThickness: tuningEntries.netThickness[end],
        curveRadius: tuningEntries.curveRadius[end],
    };
}

const shapes: [string, ArenaNumbers][] = [
    ["the defaults", defaults],
    ["every slider at its least", readEnd("min")],
    ["every slider at its most", readEnd("max")],
    ["a curved court", { ...defaults, curveRadius: 2.56 }],
    [
        "a low roof with deep top edges over a tall net",
        { ...defaults, roofHeight: 10, topEdge: 6, netHeight: 6 },
    ],
    ["the shortest net", { ...defaults, netHeight: 1 }],
    ["the most curved court", { ...defaults, curveRadius: 6 }],
    [
        "the shortest net on a curved court",
        { ...defaults, netHeight: 1, curveRadius: 2.56 },
    ],
];

/** Every vertex of `geometry` as x, y, z. */
function readPoints(geometry: BufferGeometry) {
    const position = geometry.getAttribute("position");
    return Array.from({ length: position.count }, (_, i) => ({
        x: position.getX(i),
        y: position.getY(i),
        z: position.getZ(i),
    }));
}

describe("the net's trim", () => {
    it.each(shapes)(
        "keeps to the net wall's collider inside the glass, for %s",
        (_name, numbers) => {
            {
                const trim = buildNetTrim(numbers);
                if (!trim) throw new Error("no trim");
                //  The glass and in from it: the posts stand past it.
                const inside = readPoints(trim).filter(
                    (p) => Math.abs(p.z) <= numbers.width / 2 + 0.05,
                );
                expect(inside.length).toBeGreaterThan(0);
                //  Nothing a car or the ball could seem to meet stands
                //  past the collider: no higher than the net's top, no
                //  thicker than the wall.
                for (const p of inside) {
                    expect(p.y).toBeLessThanOrEqual(numbers.netHeight + 1e-6);
                    expect(Math.abs(p.x)).toBeLessThanOrEqual(
                        numbers.netThickness / 2 + 0.006,
                    );
                }
                //  The top tape's top is the height a ball clears.
                const top = Math.max(...inside.map((p) => p.y));
                expect(top).toBeCloseTo(numbers.netHeight, 6);
                trim.dispose();
            }
        },
    );

    it.each(shapes)(
        "stands a post outside the glass on each side, above the net, for %s",
        (_name, numbers) => {
            {
                const trim = buildNetTrim(numbers);
                if (!trim) throw new Error("no trim");
                const points = readPoints(trim);
                for (const side of [-1, 1]) {
                    const post = points.filter(
                        (p) => side * p.z > numbers.width / 2 + 0.1,
                    );
                    expect(post.length).toBeGreaterThan(0);
                    expect(
                        Math.max(...post.map((p) => side * p.z)),
                    ).toBeLessThan(numbers.width / 2 + postOut + 0.3);
                    //  It rises past the net's top and stands in the sand.
                    expect(Math.max(...post.map((p) => p.y))).toBeGreaterThan(
                        numbers.netHeight,
                    );
                    expect(Math.min(...post.map((p) => p.y))).toBeLessThan(0);
                }
                trim.dispose();
            }
        },
    );
});

describe("the net's trim on a short net", () => {
    it("keeps its band tape over its bottom cord and its pad under its antenna", () => {
        const numbers = { ...defaults, netHeight: 1 };
        const trim = buildNetTrim(numbers);
        if (!trim) throw new Error("no trim");
        const points = readPoints(trim);
        //  Every part of the net inside the glass stands on or above the
        //  sand, so no band sinks into it.
        const inside = points.filter(
            (p) => Math.abs(p.z) <= numbers.width / 2 + 0.05,
        );
        expect(Math.min(...inside.map((p) => p.y))).toBeGreaterThanOrEqual(0);
        //  The band's foot tape still runs between the sand and the top
        //  tape.
        expect(
            inside.some(
                (p) =>
                    p.y > 0.25 && p.y < numbers.netHeight - tapeHeight - 0.01,
            ),
        ).toBe(true);
        //  The pad, the post's widest part, stops under the net's top.
        const pad = points.filter(
            (p) =>
                Math.abs(p.z) > numbers.width / 2 + 0.2 &&
                Math.hypot(p.x, Math.abs(p.z) - (numbers.width / 2 + postOut)) >
                    0.15,
        );
        expect(Math.max(...pad.map((p) => p.y))).toBeLessThan(
            numbers.netHeight,
        );
        trim.dispose();
    });
});

describe("the net's mesh", () => {
    it.each(shapes)(
        "covers the net wall's outline on its middle plane, with its shade on the sand, for %s",
        (_name, numbers) => {
            const plane = buildNetPlane(numbers);
            if (!plane) throw new Error("no plane");
            const onSand = plane.getAttribute("onSand");
            const all = readPoints(plane);
            const points = all.filter((_, i) => onSand.getX(i) === 0);
            for (const p of points) expect(p.x).toBe(0);
            //  The shade lies on the sand either side of the net's foot.
            const sand = all.filter((_, i) => onSand.getX(i) === 1);
            expect(sand.length).toBe(6);
            for (const p of sand) {
                expect(p.y).toBeGreaterThanOrEqual(0);
                expect(p.y).toBeLessThan(0.01);
            }
            //  It spans the net's whole foot along z, out on both halves.
            const foot = points.filter((p) => p.y < 1e-6).map((p) => p.z);
            const zs = sand.map((p) => p.z);
            expect(Math.min(...zs)).toBeCloseTo(Math.min(...foot), 2);
            expect(Math.max(...zs)).toBeCloseTo(Math.max(...foot), 2);
            expect(Math.min(...sand.map((p) => p.x))).toBeLessThan(-1);
            expect(Math.max(...sand.map((p) => p.x))).toBeGreaterThan(1);
            let shade = 0;
            for (let i = 0; i + 2 < sand.length; i += 3) {
                const [a, b, c] = [sand[i], sand[i + 1], sand[i + 2]];
                if (!a || !b || !c) continue;
                shade +=
                    Math.abs(
                        (b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x),
                    ) / 2;
            }
            const span = Math.max(...foot) - Math.min(...foot);
            const reach =
                Math.max(...sand.map((p) => p.x)) -
                Math.min(...sand.map((p) => p.x));
            expect(shade).toBeCloseTo(span * reach, 1);
            //  Its two triangles tile the strip: every point of it lies in
            //  exactly one, so none is darkened twice or left out.
            const triangles = [sand.slice(0, 3), sand.slice(3, 6)];
            const left = Math.min(...sand.map((p) => p.x));
            const low = Math.min(...zs);
            for (let i = 0; i < 12; i++)
                for (let j = 0; j < 12; j++) {
                    const x = left + (reach * (i + 0.37)) / 12;
                    const z = low + (span * (j + 0.61)) / 12;
                    const covering = triangles.filter((corners) => {
                        const sides = corners.map((a, k) => {
                            const b = corners[(k + 1) % 3];
                            if (!b) return 0;
                            return Math.sign(
                                (b.x - a.x) * (z - a.z) -
                                    (b.z - a.z) * (x - a.x),
                            );
                        });
                        return (
                            sides.every((v) => v >= 0) ||
                            sides.every((v) => v <= 0)
                        );
                    });
                    expect(covering.length).toBe(1);
                }
            let area = 0;
            for (let i = 0; i + 2 < points.length; i += 3) {
                const [a, b, c] = [points[i], points[i + 1], points[i + 2]];
                if (!a || !b || !c) continue;
                area +=
                    Math.abs(
                        (b.y - a.y) * (c.z - a.z) - (b.z - a.z) * (c.y - a.y),
                    ) / 2;
            }
            expect(area).toBeCloseTo(measureArea(buildNetWall(numbers)), 3);
            plane.dispose();
        },
    );
});

describe("the net's mask over the stands", () => {
    const stand = measureEndStands(defaults);
    const { front, railTop, middle, outerBlocks } = stand;
    type Point = [number, number, number];
    /** The mask for the eye's ray from `eye` through `through`. */
    const reach = (eye: Point, through: Point) => {
        const [x, y, z] = through.map((value, axis) => value - eye[axis]);
        const span = Math.hypot(x, y, z);
        return readStandReach(
            numberArith,
            { x: eye[0], y: eye[1], z: eye[2] },
            { x: x / span, y: y / span, z: z / span },
            stand,
        );
    };
    /** The same ray seen from the other end, or across the middle line. */
    const flipX = ([x, y, z]: Point): Point => [-x, y, z];
    const flipZ = ([x, y, z]: Point): Point => [x, y, -z];
    const meets: [string, Point, Point][] = [
        [
            "the middle block's first rows",
            [-18, 1.56, 0],
            [front + 1, railTop - 0.5, 0],
        ],
        [
            "the middle block's back wall",
            [-18, 1.56, 0],
            [middle.back - 0.3, middle.top - 0.5, 0],
        ],
        //  Over the front's rail and past the outer back's width, it
        //  meets the outer block's third riser across its side.
        [
            "an outer block seen across its side",
            [-36, 1.56, -0.775],
            [0, 3.9, 8.225],
        ],
        //  Along the edge where the middle block meets an outer one.
        [
            "the stand along the middle block's side",
            [-30, 1.56, middle.half],
            [0, 4, middle.half],
        ],
    ];
    const misses: [string, Point, Point][] = [
        ["the sky over an outer block", [-18, 1.56, 0], [0, 4.6, 5.5]],
        ["the sky well over the stand", [-18, 1.56, 0], [0, 8, 0]],
        ["the sand short of the stand", [-10, 1.56, 0], [0, 0.5, 0]],
        [
            "the ground past the stand's side",
            [-18, 1.56, 0],
            [front + 2, railTop - 1, outerBlocks.half + 3],
        ],
        ["along the end wall", [-18, 1.56, 0], [-18, 1.56, 30]],
    ];
    it.each(meets)(
        "dims the cord over %s, from either end and side",
        (_, eye, through) => {
            for (const flip of [(p: Point) => p, flipX, flipZ]) {
                expect(reach(flip(eye), flip(through))).toBeGreaterThan(0.95);
            }
        },
    );
    it.each(misses)(
        "leaves the cord lit over %s, from either end and side",
        (_, eye, through) => {
            for (const flip of [(p: Point) => p, flipX, flipZ]) {
                expect(reach(flip(eye), flip(through))).toBeLessThan(0.05);
            }
        },
    );
});
