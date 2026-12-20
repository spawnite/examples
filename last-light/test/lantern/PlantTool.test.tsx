// @vitest-environment node
import { act, create } from "@react-three/test-renderer";
import {
    CoreLayers,
    GroundTrait,
    WorldProvider,
    type GroundPosition,
} from "@spawnite/engine";
import {
    box,
    castRay,
    createGroundSurface,
    requireAuthority,
    spawn,
} from "@spawnite/engine/core";
import { addPlayer, it } from "@spawnite/engine/testing";
import type { PropsWithChildren } from "react";
import {
    Mesh,
    MeshBasicMaterial,
    PerspectiveCamera,
    Vector3,
    type BufferGeometry,
} from "three";
import { expect, vi } from "vitest";
import { PlantTool } from "../../src/lantern/PlantTool";
import { LanternRefusal } from "../../src/lantern/claims";
import { usePlantTool } from "../../src/lantern/toolStore";
import { spawnTestLantern } from "../group/fixtures";

vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    InCanvas: ({ children }: PropsWithChildren) => children,
    Hud: () => null,
    isCursorCaptured: () => false,
}));

function readCoverage(geometry: BufferGeometry) {
    const { start, count } = geometry.drawRange;
    if (!Number.isFinite(count)) return undefined;
    const index = geometry.getIndex();
    if (!index) throw new Error("The ring needs indexed triangles.");
    const segments = geometry.getAttribute("position").count / 2;
    const drawn = new Set<number>();
    for (let offset = start; offset < start + count; offset += 3) {
        const [a, b, c] = [0, 1, 2].map((corner) =>
            Math.floor(index.getX(offset + corner) / 2),
        );
        const lowest = Math.min(a, b, c);
        const highest = Math.max(a, b, c);
        drawn.add(lowest === 0 && highest === segments - 1 ? highest : lowest);
    }
    const ordered = [...drawn].sort((a, b) => a - b);
    let gaps = 0;
    let longestBlank = ordered.length === 0 ? segments : 0;
    for (const [index, segment] of ordered.entries()) {
        const next = ordered[index + 1] ?? ordered[0] + segments;
        const blank = next - segment - 1;
        if (blank > 0) gaps++;
        longestBlank = Math.max(longestBlank, blank);
    }
    return {
        isClosed: drawn.size === segments,
        gaps,
        blankShare: longestBlank / segments,
    };
}

it("colors the ghost and both ground rings by the planting verdict", async ({
    createTestWorld,
}) => {
    const { world } = createTestWorld();
    usePlantTool.setState({ isHolding: true, isAimed: true, refusal: null });
    const renderer = await create(
        <WorldProvider world={world}>
            <PlantTool />
        </WorldProvider>,
    );
    const readPreview = () =>
        renderer.scene
            .findAll((node) => node.instance instanceof Mesh)
            .map(({ instance }) => {
                if (!(instance instanceof Mesh)) throw new Error("No mesh");
                const { material, geometry } = instance;
                if (!(material instanceof MeshBasicMaterial))
                    throw new Error("No preview material");
                return {
                    hsl: material.color.getHSL({ h: 0, s: 0, l: 0 }),
                    geometry,
                    coverage: readCoverage(geometry),
                };
            });
    try {
        const valid = readPreview();
        await act(async () => {
            usePlantTool.setState({ refusal: LanternRefusal.OthersLand });
        });
        const refused = readPreview();

        expect(valid).toHaveLength(3);
        expect(refused).toHaveLength(3);
        //  The ghost stands as tall as the built post and reaches out
        //  over the lamp on the same side, toward negative x.
        const post = valid[0].geometry;
        post.computeBoundingBox();
        const bounds = post.boundingBox;
        expect(bounds?.min.y).toBeCloseTo(0);
        expect(bounds?.max.y).toBeCloseTo(2.39);
        expect(bounds?.min.x).toBeCloseTo(-0.62);
        //  The lamp hangs below the brace, clear of the post.
        const points = post.getAttribute("position");
        let hasLamp = false;
        for (let i = 0; i < points.count; i++)
            if (points.getX(i) < -0.4 && points.getY(i) < 1.6) hasLamp = true;
        expect(hasLamp).toBe(true);
        expect(valid[0].coverage).toBeUndefined();
        expect(refused[0].coverage).toBeUndefined();
        for (const { coverage } of valid.slice(1))
            expect(coverage).toEqual({
                isClosed: true,
                gaps: 0,
                blankShare: 0,
            });
        for (const { coverage } of refused.slice(1)) {
            expect(coverage?.isClosed).toBe(false);
            expect(coverage?.gaps).toBeGreaterThan(1);
            expect(coverage?.blankShare).toBeLessThan(1 / 8);
        }
        for (const { hsl } of valid) {
            expect(hsl.s).toBeGreaterThan(0.4);
            expect(hsl.h).toBeGreaterThan(0.25);
            expect(hsl.h).toBeLessThan(0.48);
        }
        for (const { hsl } of refused) {
            expect(hsl.s).toBeGreaterThan(0.4);
            expect(hsl.h).toBeLessThan(0.08);
        }
    } finally {
        await renderer.unmount();
        usePlantTool.setState(usePlantTool.getInitialState());
    }
});

it("lays all four planting and neighbour rings on terrain below a collider", async ({
    createTestWorld,
}) => {
    const { world, step } = createTestWorld();
    const readHeightAt = ({ x }: GroundPosition) => 2 + x / 16;
    world.spawn(
        GroundTrait({ surface: { ...createGroundSurface(), readHeightAt } }),
    );
    addPlayer(world, { name: "Visitor" });
    spawnTestLantern(world, {
        position: [30, readHeightAt({ x: 30, z: 0 }), 0],
    });
    spawn(requireAuthority(world), {
        position: [0, 7.5, 0],
        collider: {
            shape: box({ size: [200, 1, 200] }),
            collisionLayer: CoreLayers.ground,
        },
    });
    step();
    const camera = new PerspectiveCamera();
    camera.position.set(0, 12, 0);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();
    const collision = castRay(world, {
        from: camera.position,
        direction: camera.getWorldDirection(new Vector3()),
        maxDistance: 30,
        collisionMask: [CoreLayers.ground],
    });
    expect(collision?.point.y).toBeCloseTo(8);
    usePlantTool.setState({ isHolding: true });
    const page = await create(
        <WorldProvider world={world}>
            <PlantTool />
        </WorldProvider>,
        { camera },
    );
    try {
        // The first frame aims the ghost and reads the neighbour's plot.
        await act(() => page.advanceFrames(1, 1 / 60));
        // The next frame lays the newly mounted neighbour rings.
        await act(() => page.advanceFrames(1, 1 / 60));
        const rings = page.scene.findAll(
            (node) =>
                node.instance instanceof Mesh &&
                node.instance.renderOrder === 2 &&
                node.instance.visible,
        );
        expect(rings).toHaveLength(4);
        const point = new Vector3();
        for (const { instance } of rings) {
            if (!(instance instanceof Mesh))
                throw new Error("The ring is missing.");
            const vertices = instance.geometry.getAttribute("position");
            for (const vertex of [
                0,
                1,
                vertices.count / 2,
                vertices.count / 2 + 1,
            ]) {
                instance.localToWorld(
                    point.fromBufferAttribute(vertices, vertex),
                );
                expect(point.y - readHeightAt(point)).toBeCloseTo(0.06);
            }
        }
    } finally {
        await page.unmount();
        usePlantTool.setState(usePlantTool.getInitialState());
    }
});
