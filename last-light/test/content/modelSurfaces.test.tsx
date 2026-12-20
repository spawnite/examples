// @vitest-environment node
import { Vector3 } from "three";
import { expect, it, onTestFinished } from "vitest";
import {
    castRay,
    createGameWorld,
    InstancedModel,
    Landscape,
    mountHeadlessScene,
    readHitSurface,
    readModelSurface,
    registerMap,
    stepSeconds,
    SurfaceType,
    type MountedScene,
} from "@spawnite/engine";
import { terrainMap } from "@spawnite/schema";
import models from "../../src/models.json";
import forestEdge from "../../src/maps/forest-edge.json";
import valley from "../../src/maps/valley.json";
import { game } from "../../src/game";
import "../../src/models";

//  What a shot meets in the forest is made of: each model the game serves,
//  a trunk and a boulder the dressing plants, and the ground by the paint
//  under the point, the valley's grass and the forest edge's duff.

it("names a surface for every model the game serves", () => {
    const unnamed = Object.keys(models).filter(
        (id) => (readModelSurface(id) ?? SurfaceType.Default) === "default",
    );
    expect(unnamed).toEqual([]);
});

/** The maps whose materials a field is painted with. */
const mapMaterials = {
    valley: valley.materials,
    "forest-edge": forestEdge.materials,
};

/** A flat 32 m field painted with `map`'s own materials, `base` under all
 *  of it. */
function registerField(map: keyof typeof mapMaterials, base: string) {
    onTestFinished(
        registerMap("valley-surfaces", {
            ...terrainMap,
            size: 32,
            hills: { ...terrainMap.hills, amplitude: 0 },
            regions: {},
            paths: {},
            props: {},
            scatter: Object.fromEntries(
                Object.keys(terrainMap.scatter).map((kind) => [kind, 0]),
            ),
            materials: mapMaterials[map],
            ground: { ...valley.ground, base },
        }),
    );
}

/** The field under `base` of `map` with a valley spruce and a boulder
 *  standing on it, as the dressing plants them, stepped till they stand. */
async function withField(
    map: keyof typeof mapMaterials,
    base: string,
    run: (scene: MountedScene) => void,
) {
    registerField(map, base);
    const scene = await mountHeadlessScene(
        () => (
            <Landscape map="valley-surfaces">
                <InstancedModel
                    model="assets/forest/spruce-old-a-v2.glb"
                    instances={[{ position: [-4, 0, -6] }]}
                />
                <InstancedModel
                    model="assets/rock-painted-a.glb"
                    instances={[{ position: [4, 0, -6] }]}
                />
            </Landscape>
        ),
        createGameWorld(game),
    );
    try {
        stepSeconds(scene, 1);
        run(scene);
    } finally {
        await scene.unmount();
        scene.world.destroy();
    }
}

/** The surface a ray from `from` along `direction` meets first. */
function readSurfaceAlong(
    scene: MountedScene,
    from: Vector3,
    direction: Vector3,
) {
    const hit = castRay(scene.world, { from, direction, maxDistance: 20 });
    return hit && readHitSurface(scene.world, hit);
}

const ahead = new Vector3(0, 0, -1);
const down = new Vector3(0, -1, 0);

it("reads a valley spruce's trunk as wood and a boulder as rock", async () => {
    await withField("valley", "edge-grass", (scene) => {
        expect(readSurfaceAlong(scene, new Vector3(-4, 1.5, 0), ahead)).toBe(
            "wood",
        );
        expect(readSurfaceAlong(scene, new Vector3(4, 0.6, 0), ahead)).toBe(
            "rock",
        );
    });
});

it("reads the ground by its paint: the valley's grass, and the forest edge's duff as dirt", async () => {
    await withField("valley", "edge-grass", (scene) => {
        expect(readSurfaceAlong(scene, new Vector3(0, 3, 6), down)).toBe(
            "grass",
        );
    });
    await withField("forest-edge", "needle-duff", (scene) => {
        expect(readSurfaceAlong(scene, new Vector3(0, 3, 6), down)).toBe(
            "dirt",
        );
    });
});
