// @vitest-environment node
import {
    createGroundSurface,
    loadMap,
    readMap,
    requireHeightfieldMap,
} from "@spawnite/engine";
import { afterAll, beforeAll, expect, it } from "vitest";
import models from "../../src/models.json";
import { listLandColliders } from "../../src/scenes/LandBoulders";
import {
    isOnLawn,
    readDressingPlants,
    readDressingRocks,
} from "../../src/views/IslandDressing";
import { expansionLand, isInZone, plots } from "../../src/land/layout";
import { mountIslandGround } from "./ground";

//  The island's map loads when its Landscape mounts; these cases read it
//  without one.
await loadMap("island");

//  Below the hill, which dresses its own rock steps, a flowering or berry
//  bush stands on the lawn the map paints, never on the sand.

let ground: Awaited<ReturnType<typeof mountIslandGround>>;
beforeAll(async () => {
    ground = await mountIslandGround();
}, 30_000);
afterAll(() => ground.remove());

/** The hill's foot, in metres: the dressing's own band. */
const hillFoot = 1.5;

it("reads the main path as sand and the ground just past a plot's fence as lawn", () => {
    expect(isOnLawn(ground.world, { x: 0, z: 0 })).toBe(false);
    expect(isOnLawn(ground.world, { x: -16, z: 5.5 })).toBe(true);
});

it("stands every flowering and berry bush below the hill on the lawn", () => {
    const plants = readDressingPlants(ground.world);
    for (const model of ["flower-bush", "berry-bush"]) {
        const placements = plants.get(model) ?? [];
        expect(placements.length).toBeGreaterThan(0);
        const offLawn = placements
            .filter(({ position: [, height] }) => height < hillFoot)
            .map(({ position: [x, , z] }) => [x, z])
            .filter(([x, z]) => !isOnLawn(ground.world, { x, z }));
        expect(offLawn).toEqual([]);
    }
});

/** The largest scale a low tuft takes: a shrub drawn smaller is one. */
const tuftLargest = 0.95;

/** Each low tuft below the hill: the shrub drawn small. */
function listTufts(world: typeof ground.world) {
    return (readDressingPlants(world).get("leafy-shrub") ?? [])
        .filter(
            ({ position: [, height], scale }) =>
                height < hillFoot &&
                typeof scale === "number" &&
                scale < tuftLargest,
        )
        .map(({ position: [x, , z] }): [number, number] => [x, z]);
}

it("stands every low tuft below the hill on the lawn, off the expansion land and a plot's edge", () => {
    const offLawn = listTufts(ground.world).filter(
        ([x, z]) =>
            !isOnLawn(ground.world, { x, z }) &&
            !expansionLand.some((zone) => isInZone(zone, x, z)) &&
            !plots.some((plot) => isInZone(plot, x, z, 1)),
    );
    expect(offLawn).toEqual([]);
});

it("lines each plot's fence with low tufts outside it", () => {
    const tufts = listTufts(ground.world);
    for (const plot of plots) {
        const alongFence = tufts.filter(
            ([x, z]) => isInZone(plot, x, z, 1) && !isInZone(plot, x, z),
        );
        expect(
            alongFence.length,
            `the plot at ${plot.centre.join(", ")}`,
        ).toBeGreaterThanOrEqual(20);
    }
});

it("stands each expansion land boulder's collider as tall as the rock drawn over it", () => {
    const colliders = listLandColliders(
        createGroundSurface(requireHeightfieldMap(readMap("island"), "island")),
    );
    const rocks = [...readDressingRocks(ground.world)].flatMap(
        ([model, placements]) =>
            placements.map((placement) => ({ model, placement })),
    );
    expect(colliders.length).toBeGreaterThan(0);
    for (const { x, z, base, height } of colliders) {
        const rock = rocks.find(
            ({ placement: { position } }) =>
                position[0] === x && position[2] === z,
        );
        expect(rock, `the boulder at ${x}, ${z}`).toBeDefined();
        const { model, placement } = rock!;
        const scaleY = Array.isArray(placement.scale) ? placement.scale[1] : 1;
        const top =
            placement.position[1] +
            //  A scatter keys its batches by any model's name, so the
            //  manifest's key is read back from a string.
            models[model as keyof typeof models].bounds.max[1] * scaleY;
        expect(base + height).toBeCloseTo(top, 5);
    }
});
