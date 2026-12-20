// @vitest-environment node
import type { PixelTexture } from "@spawnite/engine";
import { Box3, type BufferGeometry, Triangle, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { pineNeedles } from "../../src/kits/diorama-village/painters/nature";
import { baubles } from "../../src/christmas/paint";
import {
    shapeSmallPine,
    shapeSquareTree,
    treeBulbs,
} from "../../src/christmas/shapes";

//  Every bulb and bauble hangs on the needles' outside: no needle crosses
//  its box, and a ray from each of its corners straight out from the trunk
//  meets no needle on its way, so nothing is sunk into the tree or clips
//  through it.

type Point = [number, number, number];

const hung = new Set<PixelTexture>([
    ...Object.values(treeBulbs),
    ...Object.values(baubles),
]);

const readPoints = (geometry: BufferGeometry): Point[] => {
    const position = geometry.getAttribute("position");
    return Array.from({ length: position.count }, (_, index) => [
        position.getX(index),
        position.getY(index),
        position.getZ(index),
    ]);
};

const readTriangles = (geometry: BufferGeometry): Point[][] => {
    const points = readPoints(geometry);
    const index = geometry.getIndex();
    const order = index
        ? Array.from({ length: index.count }, (_, at) => index.getX(at))
        : points.map((_, at) => at);
    const triangles: Point[][] = [];
    for (let at = 0; at + 2 < order.length; at += 3)
        triangles.push([
            points[order[at]],
            points[order[at + 1]],
            points[order[at + 2]],
        ]);
    return triangles;
};

const subtract = (a: Point, b: Point): Point => [
    a[0] - b[0],
    a[1] - b[1],
    a[2] - b[2],
];
const cross = (a: Point, b: Point): Point => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
];
const dot = (a: Point, b: Point) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** Whether a ray from `from` along `way` meets the triangle. */
function meets(from: Point, way: Point, [a, b, c]: Point[]) {
    const edge = subtract(b, a);
    const other = subtract(c, a);
    const side = cross(way, other);
    const facing = dot(edge, side);
    if (Math.abs(facing) < 1e-9) return false;
    const toFrom = subtract(from, a);
    const u = dot(toFrom, side) / facing;
    if (u < 0 || u > 1) return false;
    const across = cross(toFrom, edge);
    const v = dot(way, across) / facing;
    if (v < 0 || u + v > 1) return false;
    return dot(other, across) / facing > 0;
}

/** A box's faces are six quads of two triangles each. */
const boxCorners = 36;

/** Whether a needle crosses the box, or a ray from one of its corners
 *  straight out from the trunk meets a needle. */
function isSunk(needles: readonly Point[][], corners: readonly Point[]) {
    const box = new Box3().setFromPoints(
        corners.map((corner) => new Vector3(...corner)),
    );
    const crosses = needles.some((triangle) =>
        box.intersectsTriangle(
            new Triangle(...triangle.map((corner) => new Vector3(...corner))),
        ),
    );
    return (
        crosses ||
        corners.some((corner) => {
            const out = Math.hypot(corner[0], corner[2]);
            const way: Point = [corner[0] / out, 0, corner[2] / out];
            return needles.some((triangle) => meets(corner, way, triangle));
        })
    );
}

const readNeedles = (parts: ReturnType<typeof shapeSquareTree>) =>
    parts
        .filter(({ texture }) => texture === pineNeedles)
        .flatMap(({ geometry }) => readTriangles(geometry));

/** The middles of what hangs on the tree that sits inside its needles. */
function findSunkBoxes(parts: ReturnType<typeof shapeSquareTree>) {
    const needles = readNeedles(parts);
    const points = parts
        .filter(({ texture }) => hung.has(texture))
        .flatMap(({ geometry }) => readPoints(geometry));
    expect(needles.length).toBeGreaterThan(0);
    expect(points.length).toBeGreaterThan(0);
    const boxes = Array.from(
        { length: points.length / boxCorners },
        (_, index) =>
            points.slice(index * boxCorners, (index + 1) * boxCorners),
    );
    return boxes
        .filter((corners) => isSunk(needles, corners))
        .map((corners) =>
            new Box3()
                .setFromPoints(corners.map((corner) => new Vector3(...corner)))
                .getCenter(new Vector3()),
        );
}

describe("the trees' lights and baubles", () => {
    it("hang outside the square tree's needles", () => {
        expect(findSunkBoxes(shapeSquareTree(7))).toEqual([]);
    });

    it("counts a bulb across a tier's rim as sunk", () => {
        const needles = readNeedles(shapeSquareTree(7));
        const [x, y, z] = [0, 1.116059, 2.059857];
        const half = 0.05;
        const corners: Point[] = [-half, half].flatMap((dx) =>
            [-half, half].flatMap((dy) =>
                [-half, half].map((dz): Point => [x + dx, y + dy, z + dz]),
            ),
        );
        expect(isSunk(needles, corners)).toBe(true);
    });

    it.each([0, 3, 11, 13, 418, 907])(
        "hang outside a small pine's needles, seed %i",
        (seed) => {
            expect(findSunkBoxes(shapeSmallPine(seed))).toEqual([]);
            expect(findSunkBoxes(shapeSmallPine(seed, 2.6))).toEqual([]);
        },
    );
});

/** The middles of a tree's baubles. */
function findBaubles(parts: ReturnType<typeof shapeSquareTree>) {
    const kinds = new Set<PixelTexture>(Object.values(baubles));
    const points = parts
        .filter(({ texture }) => kinds.has(texture))
        .flatMap(({ geometry }) => readPoints(geometry));
    return Array.from({ length: points.length / boxCorners }, (_, index) =>
        new Box3()
            .setFromPoints(
                points
                    .slice(index * boxCorners, (index + 1) * boxCorners)
                    .map((corner) => new Vector3(...corner)),
            )
            .getCenter(new Vector3()),
    );
}

describe("the trees' baubles", () => {
    it.each([
        ["the square tree", shapeSquareTree(7)],
        ["a glade pine", shapeSmallPine(11, 2.6)],
    ])("never share a place on %s", (_, parts) => {
        const placed = findBaubles(parts);
        expect(placed.length).toBeGreaterThan(0);
        const shared = placed.filter((bauble, index) =>
            placed
                .slice(index + 1)
                .some(
                    (other) =>
                        Math.abs(bauble.x - other.x) < 0.18 &&
                        Math.abs(bauble.y - other.y) < 0.18 &&
                        Math.abs(bauble.z - other.z) < 0.18,
                ),
        );
        expect(shared).toEqual([]);
    });
});

describe("shapeSmallPine", () => {
    it("lights pines of one map in more than one colour", () => {
        const colours = new Set(
            [0, 3, 11, 13, 418, 907, 25, 31].map((seed) =>
                shapeSmallPine(seed)
                    .filter(({ texture }) =>
                        Object.values(treeBulbs).includes(texture),
                    )
                    .map(({ texture }) => texture.name)
                    .sort()
                    .join(" "),
            ),
        );
        expect(colours.size).toBeGreaterThan(2);
    });
});
