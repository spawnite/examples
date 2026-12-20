// @vitest-environment node
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { BufferAttribute, BufferGeometry, Float32BufferAttribute } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { expect, it } from "vitest";
import { kitScale } from "../../../src/arena/coast";
import { Fixture, gatherFixtures } from "../../../src/views/light/glowRule";
import {
    hasTriangles,
    readFixtureClass,
    readHalos,
    readLights,
    readLitFaces,
    readMeshes,
    readPlacementMatrix,
    readPlain,
} from "../../../src/views/venue/venueGeometry";
import { venueLayout } from "../../../src/views/venue/venueLayout";

it("reads no light from a face with no area", () => {
    const geometry = new BufferGeometry();
    //  A face a metre across, and 10 m off one whose corners are one point.
    geometry.setAttribute(
        "position",
        new BufferAttribute(
            new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 10, 0, 0]),
            3,
        ),
    );
    geometry.setAttribute(
        "color",
        new BufferAttribute(new Float32Array(12).fill(1), 3),
    );
    geometry.setIndex([0, 1, 2, 3, 3, 3]);
    const lights = readLights(geometry, 1);
    expect(lights).toHaveLength(1);
    expect(lights[0]).toMatchObject({ area: 0.5, color: [1, 1, 1] });
});

it("reads a gradient's whole light, whichever corner its face starts at", () => {
    const geometry = new BufferGeometry();
    geometry.setAttribute(
        "position",
        new BufferAttribute(new Float32Array([0, 0, 0, 2, 0, 0, 0, 2, 0]), 3),
    );
    geometry.setAttribute(
        "color",
        new BufferAttribute(
            new Float32Array([0.9, 0.6, 0.3, 0.3, 0.15, 0, 0, 0, 0]),
            3,
        ),
    );
    for (const turned of [
        [0, 1, 2],
        [1, 2, 0],
        [2, 0, 1],
    ]) {
        geometry.setIndex(turned);
        const [light] = readLights(geometry, 1);
        expect(light?.color[0]).toBeCloseTo(0.4);
        expect(light?.color[1]).toBeCloseTo(0.25);
        expect(light?.color[2]).toBeCloseTo(0.1);
    }
});

it("reads a soft glow from each triangle of a piece's marks", () => {
    const marks = new BufferGeometry();
    const corners = (x: number, size: number) =>
        [0, 1, 2].flatMap((k) => [
            x + size * Math.cos((k * Math.PI * 2) / 3),
            5 + size * Math.sin((k * Math.PI * 2) / 3),
            -7,
        ]);
    marks.setAttribute(
        "position",
        new Float32BufferAttribute([...corners(2, 3), ...corners(-4, 0.5)], 3),
    );
    marks.setAttribute(
        "color",
        new Float32BufferAttribute(
            [0, 1].flatMap((mark) => [0, 1, 2].flatMap(() => [mark, 0.5, 0.2])),
            3,
        ),
    );
    marks.setIndex([0, 1, 2, 3, 4, 5]);
    const halos = readHalos(marks);
    expect(halos).toHaveLength(2);
    for (const [index, x, size] of [
        [0, 2, 3],
        [1, -4, 0.5],
    ] as const) {
        const halo = halos[index];
        expect(halo?.x).toBeCloseTo(x);
        expect(halo?.y).toBeCloseTo(5);
        expect(halo?.z).toBeCloseTo(-7);
        expect(halo?.size).toBeCloseTo(size);
        expect(halo?.color[0]).toBeCloseTo(index);
    }
});

it("draws a lamp mesh only where it holds a triangle", () => {
    const empty = new BufferGeometry();
    empty.setAttribute("position", new Float32BufferAttribute([], 3));
    empty.setIndex([]);
    const face = new BufferGeometry();
    face.setAttribute(
        "position",
        new Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3),
    );
    const indexed = face.clone();
    indexed.setIndex([0, 1, 2]);
    expect([empty, face, indexed].map(hasTriangles)).toEqual([
        false,
        true,
        true,
    ]);
});

it.each(["mole", "mole-low"])(
    "reads %s's four lamps and its beacon as five glows where the layout stands it",
    async (file) => {
        //  The venue's pieces hold no images, so node reads the shipped file.
        const glb = readFileSync(
            join(
                import.meta.dirname,
                `../../../public/assets/venue/${file}.glb`,
            ),
        );
        await MeshoptDecoder.ready;
        const { scene } = await new GLTFLoader()
            .setMeshoptDecoder(MeshoptDecoder)
            .parseAsync(
                glb.buffer.slice(
                    glb.byteOffset,
                    glb.byteOffset + glb.byteLength,
                ),
                "",
            );
        const placements = venueLayout.filter(({ piece }) => piece === "mole");
        expect(placements.length).toBeGreaterThan(0);
        for (const placement of placements) {
            const matrix = readPlacementMatrix(placement, 0, kitScale);
            const fixtures = readMeshes(scene)
                .filter(({ material }) => material === "glow")
                .flatMap(({ mesh, matrix: local }) =>
                    gatherFixtures(
                        readLitFaces(
                            readPlain(
                                mesh.geometry,
                                matrix.clone().multiply(local),
                            ),
                        ),
                    ),
                );
            expect(fixtures).toHaveLength(5);
            //  Its heads' faces are a window's, and its fixtures are a
            //  harbour's lamps, whatever their size.
            const { lamp, window } = readFixtureClass("mole");
            expect(
                fixtures.map(({ isLamp }) => (isLamp ? lamp : window)),
            ).toEqual(Array(5).fill(Fixture.HarbourLamp));
        }
    },
);
