// @vitest-environment node
import { Mesh, Raycaster, Vector3 } from "three";
import { afterAll, expect, it } from "vitest";
import { fruitSpots } from "../../../src/market/grove/anchors";
import { createOrangeTree } from "../../../src/market/grove/orangeCrown";
import { woodworkMaterial } from "../../../src/views/woodwork";

const angle = (40 * Math.PI) / 180;
const spots = fruitSpots(false);
const trees = [0, 1, 2].map((variant) => createOrangeTree({ variant, spots }));
afterAll(() => trees.forEach((tree) => tree.dispose()));

it.each([0, 1, 2])(
    "keeps the picker's face above the crown at the south walk limit (tree %s)",
    (variant) => {
        const vertices = trees[variant].getAttribute("position");
        const slope = 1 / Math.tan(angle);
        const chin = 5.1 - 1.4 * slope;
        let nearest = Infinity;
        for (let vertex = 0; vertex < vertices.count; vertex++)
            nearest = Math.min(
                nearest,
                5.7 + vertices.getZ(vertex) - vertices.getY(vertex) * slope,
            );
        expect(nearest).toBeGreaterThan(chin);
        expect(vertices.count / 3).toBeLessThan(1500);
    },
);

it.each([0, 1, 2])(
    "hangs every orange clear of the leaves from the market camera (tree %s)",
    (variant) => {
        const tree = new Mesh(trees[variant], woodworkMaterial);
        const towardCamera = new Vector3(0, Math.sin(angle), Math.cos(angle));
        const across = new Vector3(1, 0, 0);
        const up = new Vector3().crossVectors(towardCamera, across);
        const hidden = spots.filter((spot) => {
            // The middle and four points partway to the edge.
            const covered = [
                [0, 0],
                [0.15, 0],
                [-0.15, 0],
                [0, 0.15],
                [0, -0.15],
            ].filter(([x, y]) => {
                const from = new Vector3(...spot)
                    .addScaledVector(across, x)
                    .addScaledVector(up, y)
                    .addScaledVector(towardCamera, 0.24);
                return (
                    new Raycaster(from, towardCamera, 0, 9).intersectObject(
                        tree,
                    ).length > 0
                );
            });
            return covered.length > 0;
        });
        expect(hidden).toEqual([]);
    },
);

it("gives each orange tree leaves of its own", () => {
    const [first, second, third] = trees.map((tree) =>
        Array.from(tree.getAttribute("position").array).join(),
    );
    expect(new Set([first, second, third]).size).toBe(3);
});
