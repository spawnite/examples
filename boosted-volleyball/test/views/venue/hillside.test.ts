// @vitest-environment node
import { Mesh, MeshBasicMaterial, Raycaster, Vector3 } from "three";
import { expect, it } from "vitest";
import { measureRoad } from "../../../src/arena/coast";
import { readArenaNumbers } from "../../../src/arena/dimensions";
import { tuningDefaults } from "../../../src/tuning/defaults";
import {
    scatterLights,
    scatterHillside,
} from "../../../src/views/venue/hillside";
import { buildLand } from "../../../src/views/venue/shoreGeometry";
import { readPlacementMatrix } from "../../../src/views/venue/venueGeometry";
import { hillside } from "../../../src/views/venue/venueLayout";

const numbers = readArenaNumbers(tuningDefaults);
const readTrees = (low: boolean) =>
    scatterHillside(numbers, low).filter(({ piece }) =>
        /^(grove|pine)/.test(piece),
    );

it("stands no tree out where the hills are one pale shape", () => {
    for (const low of [false, true]) {
        const trees = readTrees(low);
        expect(trees.length).toBeGreaterThan(5);
        //  The ground starts to fade into that shape 265 m from the eye.
        expect(
            Math.max(...trees.map(({ x, z }) => Math.hypot(x, z))),
        ).toBeLessThan(265);
    }
});

/** Where each trunk meets the ground in its file, whose feet are 0.4 m under
 *  its height 0 or deeper. */
const trunks = {
    grove: [
        [-3.2, -0.9],
        [1.2, 1.2],
        [4.3, -2],
    ],
    pine: [[0, 0]],
} as const;

it("has every trunk on the hills reach the ground as it is drawn", () => {
    const down = new Vector3(0, -1, 0);
    for (const [low, cells] of [
        [false, 120],
        [true, 84],
    ] as const) {
        const land = new Mesh(
            buildLand(numbers, cells),
            new MeshBasicMaterial(),
        );
        const gaps = readTrees(low).flatMap((tree) =>
            trunks[tree.piece.startsWith("grove") ? "grove" : "pine"].map(
                ([x, z]) => {
                    const foot = new Vector3(x, -0.4, z).applyMatrix4(
                        readPlacementMatrix(tree, tree.y),
                    );
                    const from = foot.clone().setY(500);
                    const [hit] = new Raycaster(from, down).intersectObject(
                        land,
                    );
                    return foot.y - (hit?.point.y ?? -Infinity);
                },
            ),
        );
        expect(gaps.length).toBeGreaterThan(5);
        expect(Math.max(...gaps)).toBeLessThan(0);
    }
});

it("roots every terrace corner in the drawn slope", () => {
    for (const [low, cells] of [
        [true, 84],
        [false, 120],
    ] as const) {
        const land = new Mesh(
            buildLand(numbers, cells),
            new MeshBasicMaterial(),
        );
        const down = new Vector3(0, -1, 0);
        const gaps = scatterHillside(numbers, low)
            .filter(({ piece }) => piece.startsWith("terrace"))
            .flatMap((row) =>
                [-12, 12].flatMap((x) =>
                    [-6, 4].map((z) => {
                        const foot = new Vector3(x, -6, z).applyMatrix4(
                            readPlacementMatrix(row, row.y),
                        );
                        const [hit] = new Raycaster(
                            foot.clone().setY(500),
                            down,
                        ).intersectObject(land);
                        return foot.y - (hit?.point.y ?? -Infinity);
                    }),
                ),
            );
        expect(Math.max(...gaps)).toBeLessThan(0);
        land.geometry.dispose();
        land.material.dispose();
    }
});

it("lays the hills' far lights 300 to 770 m out, apart from the town's lamps", () => {
    const { lamps, far } = scatterLights(numbers, false);
    expect(far).toHaveLength(hillside.lights);
    for (const { x, z } of far) {
        expect(Math.hypot(x, z)).toBeGreaterThanOrEqual(300);
        expect(Math.hypot(x, z)).toBeLessThanOrEqual(770);
    }
    expect(lamps.length).toBeGreaterThan(30);
});

it("leaves the coast road lit at sunset without dots on the hill", () => {
    const { lamps, far } = scatterLights(numbers, true);
    expect(far).toHaveLength(0);
    expect(lamps.length).toBeGreaterThan(0);
    expect(lamps.every(({ x, z }) => z === measureRoad(x) + 6)).toBe(true);
});
