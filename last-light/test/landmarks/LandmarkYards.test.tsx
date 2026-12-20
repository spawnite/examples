// @vitest-environment node
import { act, create } from "@react-three/test-renderer";
import { expect, vi } from "vitest";
import {
    GroundKind,
    GroundTrait,
    WorldProvider,
    type InstancePlacement,
} from "@spawnite/engine";
import { test } from "@spawnite/engine/testing";
import models from "../../src/models.json";
import { layCacheYard } from "../../src/landmarks/CacheYard";
import { pvpCache } from "../../src/landmarks/sites";
import { LandmarkYards, layYards } from "../../src/landmarks/LandmarkYards";
import { layCamps, layWorkings } from "../../src/landmarks/BurntCampYards";
import {
    landmarkSites,
    listCampYards,
    listSitesOfKind,
    SiteKind,
} from "../../src/landmarks/sites";

//  Each file draws in one batch across the camps, workings and watchposts.
//  Solid copies use their file's baked collider.

/** Each instanced mount the yards rendered, in order. */
const rendered = vi.hoisted(
    () =>
        [] as {
            model: string;
            instances: readonly InstancePlacement[];
            collider?: unknown;
            cue?: true;
            conceals?: true;
        }[],
);
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    InstancedModel: (props: (typeof rendered)[number]) => {
        rendered.push(props);
        return null;
    },
    PointLight: () => null,
}));
//  The camps' solids, ground and smoke, the posts and the ground patches
//  draw nothing this test reads.
vi.mock("../../src/landmarks/BurntCampYards", async (importOriginal) => ({
    ...(await importOriginal<
        typeof import("../../src/landmarks/BurntCampYards")
    >()),
    BurntCampYards: () => null,
    FittedYardColliders: () => null,
}));
vi.mock("../../src/landmarks/CacheYard", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../src/landmarks/CacheYard")>()),
    CacheYardCues: () => null,
}));
vi.mock("../../src/landmarks/RoadPostYards", () => ({
    RoadPostYards: () => null,
}));
vi.mock("../../src/landmarks/LandmarkGround", () => ({
    LandmarkGround: () => null,
    WorkingGround: () => null,
}));

const it = test;

/** A copy as a key, every field of it, its heading and tint among them,
 *  so a copy that keeps its values counts as itself however it was
 *  copied. */
const keyOf = (copy: InstancePlacement) =>
    JSON.stringify(Object.entries(copy).sort(([a], [b]) => a.localeCompare(b)));

const sortedKeys = (copies: readonly InstancePlacement[]) =>
    copies.map(keyOf).sort();

it("mounts each file the yards stand once, with exactly that file's copies from every yard, using baked colliders for solid copies", async ({
    createTestWorld,
}) => {
    const { world } = createTestWorld();
    const flat = () => 0;
    world.spawn(
        GroundTrait({
            surface: {
                kind: GroundKind.Heightfield,
                size: 100_000,
                readHeightAt: flat,
            } as never,
        }),
    );
    rendered.length = 0;
    const page = await create(
        <WorldProvider world={world}>
            <LandmarkYards />
        </WorldProvider>,
    );
    //  What the yards lay of each file, each yard on its own.
    const camps = layCamps(listCampYards(landmarkSites), flat);
    const workings = layWorkings(
        listSitesOfKind(landmarkSites, SiteKind.SulfurWorking),
        flat,
    );
    const watchposts = layYards(
        listSitesOfKind(landmarkSites, SiteKind.WatchFort),
        flat,
    );
    const laid = new Map<string, InstancePlacement[]>();
    const lay = (model: string, copies: readonly InstancePlacement[]) =>
        laid.set(model, [...(laid.get(model) ?? []), ...copies]);
    for (const [model, copies] of camps.props) lay(model, copies);
    for (const [model, copies] of workings.props) lay(model, copies);
    lay("watchpost-palisade", watchposts.runs);
    lay("watchpost-palisade", watchposts.fallen);
    for (const [model, copies] of watchposts.props) lay(model, copies);
    for (const [model, copies] of layCacheYard(pvpCache, flat).props)
        lay(model, copies);
    for (const [model, copies] of laid)
        if (copies.length === 0) laid.delete(model);
    //  The camps and the watchposts share files, so the fold has work.
    expect(camps.props.some(([model]) => model === "watchpost-palisade")).toBe(
        true,
    );
    expect(watchposts.runs.length).toBeGreaterThan(0);

    const yardMounts = rendered.filter(({ model }) => laid.has(model));
    expect(yardMounts.map(({ model }) => model).sort()).toEqual(
        [...laid.keys()].sort(),
    );
    const solid = new Set([
        "rock-painted-e",
        "spruce-valley-a-v2-snag",
        "watchpost-palisade",
        "log-fallen",
        "rock-painted-b",
        "working-hoist",
        "watchpost-woodpile",
        "watchpost-crate",
        "watchpost-barrel",
    ]);
    for (const mount of yardMounts) {
        expect(Object.hasOwn(models, mount.model), mount.model).toBe(true);
        expect(sortedKeys(mount.instances), mount.model).toEqual(
            sortedKeys(laid.get(mount.model) ?? []),
        );
        if (mount.model === "watchpost-fire") {
            expect(mount.cue).toBe(true);
            expect(mount.conceals).toBeUndefined();
        }
        expect(mount.collider, mount.model).toBe(
            solid.has(mount.model) ? undefined : false,
        );
    }
    await act(async () => page.unmount());
});
