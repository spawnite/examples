// @vitest-environment node
import { createElement, type ComponentProps } from "react";
import { Vector3 } from "three";
import { expect, vi } from "vitest";
import {
    castRay,
    ColliderTrait,
    readTrait,
    TransformTrait,
    type CanopyOptions,
    type Impacts,
    type InstancedModel,
    type InstancePlacement,
    type Landscape,
} from "@spawnite/engine";
import { stepSeconds } from "@spawnite/engine/core";
import { setWorldRole, test, WorldRole } from "@spawnite/engine/testing";
import { game } from "../../src/game";
import { forestEdge } from "../../src/maps/forestEdgeBiome";
import { ForestEdge } from "../../src/scenes/ForestEdge";
import { findForestCanopy } from "../../src/forest/forestCanopy";
import { shotImpacts } from "../../src/weapons/impactSounds";

//  What the forest edge's scene hands the engine in a room, the canopy
//  `Landscape` takes, the instances the dressing plants and the table its
//  impacts play, and whether anything loads the canopy's page module,
//  which builds its crowns.
const seen = vi.hoisted(() => ({
    canopies: [] as (CanopyOptions | undefined)[],
    instances: 0,
    logs: [] as InstancePlacement[],
    models: new Set<string>(),
    impactTables: [] as unknown[],
    isPageCanopyLoaded: false,
    images: [] as string[],
}));
vi.mock("@spawnite/engine", async (importOriginal) => {
    const engine = await importOriginal<typeof import("@spawnite/engine")>();
    return {
        ...engine,
        Landscape: (props: ComponentProps<typeof Landscape>) => {
            seen.canopies.push(props.canopy);
            return createElement(engine.Landscape, props);
        },
        InstancedModel: (props: ComponentProps<typeof InstancedModel>) => {
            seen.instances += props.instances?.length ?? 0;
            if (props.instances?.length) seen.models.add(String(props.model));
            if (props.model === "assets/forest/log-fallen.glb")
                seen.logs.push(...(props.instances ?? []));
            return createElement(engine.InstancedModel, props);
        },
        loadImageTexture: (
            ...args: Parameters<typeof engine.loadImageTexture>
        ) => {
            seen.images.push(args[0]);
            return engine.loadImageTexture(...args);
        },
        Impacts: (props: ComponentProps<typeof Impacts>) => {
            seen.impactTables.push(props.surfaces);
            return createElement(engine.Impacts, props);
        },
    };
});
vi.mock("../../src/app/forestCanopy", () => {
    seen.isPageCanopyLoaded = true;
    return {};
});

const it = test.extend("plugins", () => game.plugins);

it(
    "plants the forest in a room and builds no canopy for it",
    { timeout: 120_000 },
    async ({ scene, createTestWorld }) => {
        //  The canopy's texture alone reads the closed stand's cover and
        //  age over the whole map.
        const readClosed = vi.spyOn(forestEdge, "readClosedCanopy");
        const readAge = vi.spyOn(forestEdge, "readStandAge");
        const { world } = createTestWorld({ plugins: game.plugins });
        setWorldRole(world, WorldRole.Room);
        const forest = await scene(ForestEdge, world);
        stepSeconds(forest, 0.1);

        //  The dressing planted its trees, which the room stands.
        expect(seen.instances).toBeGreaterThan(1000);
        //  A room draws nothing, so it asks for no painted map.
        expect(seen.images).toEqual([]);
        // The forest edge still uses the shared planting.
        expect(
            [...seen.models].filter((model) =>
                /\/(?:snag-[a-d]|deadfall-[ab]|spruce-pole-v2|fern-painted|pebbles-painted|stump-cut)/.test(
                    model,
                ),
            ),
        ).toEqual([]);
        expect(
            world
                .query(TransformTrait)
                .filter((entity) => readTrait(entity, ColliderTrait)).length,
        ).toBe(21);
        // A ray down at each log meets its collider above the ground.
        const readRise = ({ position, scale = 1 }: InstancePlacement) => {
            const [x, y, z] = position;
            const hit = castRay(world, {
                from: new Vector3(x, y + 10, z),
                direction: new Vector3(0, -1, 0),
                maxDistance: 20,
            });
            const height = typeof scale === "number" ? scale : scale[1];
            return ((hit ? y + 10 - hit.distance : -Infinity) - y) / height;
        };
        expect(seen.logs.length).toBeGreaterThan(100);
        for (const log of seen.logs) expect(readRise(log)).toBeGreaterThan(0.2);
        //  Nothing loaded the canopy's page module or filled its slot, so
        //  no crown list stands in the room.
        expect(seen.isPageCanopyLoaded).toBe(false);
        expect(findForestCanopy()).toBeUndefined();
        //  No texture was written.
        expect(readClosed).not.toHaveBeenCalled();
        expect(readAge).not.toHaveBeenCalled();
        //  The scene handed the room's Landscape no canopy.
        expect(seen.canopies.length).toBeGreaterThan(0);
        expect(seen.canopies.every((canopy) => canopy === undefined)).toBe(
            true,
        );
        //  Its impacts play the creatures' own bursts, which a room's page
        //  mounts and the room itself draws none of.
        expect(seen.impactTables).toContain(shotImpacts);
        readClosed.mockRestore();
        readAge.mockRestore();
    },
);
