// @vitest-environment node
import { Mesh, Raycaster, Vector3 } from "three";
import { woodworkMaterial } from "../../../src/views/woodwork";
import { expect, it } from "vitest";
import { createTree } from "../../../src/market/grove/crown";
import { fruitSpots } from "../../../src/market/grove/anchors";
import { ripeLime } from "../../../src/market/grove/ripeFruit";

it.each([false, true])(
    "keeps the picker's face above the canopy at the south walk limit (second=%s)",
    (second) => {
        const tree = createTree(second);
        const vertices = tree.getAttribute("position");
        const slope = 1 / Math.tan((40 * Math.PI) / 180);
        const chin = 5.1 - 1.4 * slope;
        let nearest = Infinity;
        for (let vertex = 0; vertex < vertices.count; vertex++) {
            nearest = Math.min(
                nearest,
                5.7 + vertices.getZ(vertex) - vertices.getY(vertex) * slope,
            );
        }
        expect(nearest).toBeGreaterThan(chin);
        expect(vertices.count / 3).toBeLessThan(3000);
        tree.dispose();
    },
);

it("grows a lime that covers a face only on the fullest crown", () => {
    const slope = 1 / Math.tan((40 * Math.PI) / 180);
    const chin = 5.1 - 1.4 * slope;
    const skin = ripeLime.getAttribute("position");
    let reach = 0;
    for (let vertex = 0; vertex < skin.count; vertex++)
        reach = Math.max(reach, skin.getY(vertex) * slope - skin.getZ(vertex));
    const covering = fruitSpots(true).flatMap(([, y, z], index) =>
        5.7 + z - y * slope - reach < chin ? [index] : [],
    );
    expect(covering.filter((index) => index < 13)).toEqual([]);
});

it.each([false, true])(
    "keeps all upgraded co-op limes separately visible on a full crown (second=%s)",
    (second) => {
        const spots = fruitSpots(second);
        expect(spots).toHaveLength(14);
        const angle = (40 * Math.PI) / 180;
        for (const [index, [x, y, z]] of spots.entries()) {
            for (const [otherX, otherY, otherZ] of spots.slice(0, index)) {
                const across = x - otherX;
                const down =
                    (z - otherZ) * Math.sin(angle) -
                    (y - otherY) * Math.cos(angle);
                expect(Math.hypot(across, down)).toBeGreaterThan(0.47);
            }
        }
    },
);

it.each([false, true])(
    "leaves ripe fruit in front of the leaves (second=%s)",
    (second) => {
        const tree = new Mesh(createTree(second), woodworkMaterial);
        const angle = (40 * Math.PI) / 180;
        const towardCamera = new Vector3(0, Math.sin(angle), Math.cos(angle));
        const hidden = fruitSpots(second).filter(
            (spot) =>
                new Raycaster(
                    new Vector3(...spot),
                    towardCamera,
                    0.08,
                ).intersectObject(tree).length > 0,
        );
        expect(hidden).toEqual([]);
        tree.geometry.dispose();
    },
);
