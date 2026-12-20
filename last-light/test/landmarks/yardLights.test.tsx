// @vitest-environment node
import { useThree } from "@react-three/fiber";
import { act, create } from "@react-three/test-renderer";
import { useEffect } from "react";
import { Vector3, type Object3D } from "three";
import { expect, vi } from "vitest";
import { GroundKind, GroundTrait, WorldProvider } from "@spawnite/engine";
import { readWritableWorld, test } from "@spawnite/engine/testing";
import { requireAuthority, setTrait } from "@spawnite/engine/core";
import {
    LandmarkYards,
    layYards,
    litFortCount,
} from "../../src/landmarks/LandmarkYards";
import { SiteState, SiteStatesTrait } from "../../src/landmarks/siteStates";
import { layCamps, litCampCount } from "../../src/landmarks/BurntCampYards";
import {
    smokeLeaveReach,
    smokeSeenReach,
} from "../../src/landmarks/smokeReach";
import {
    landmarkSites,
    listCampYards,
    listSitesOfKind,
    SiteKind,
    watchpost,
} from "../../src/landmarks/sites";

//  The yards' cost on the page: the cue lights they mount, which the
//  shading pool draws 32 of at most, and the callbacks they run each
//  frame, whatever the number of yards the map stands.

/** Every frame callback the tree runs, counted as it runs, and those the
 *  game's own code registered apart from the engine's. */
const frames = vi.hoisted(() => ({ calls: 0, game: 0 }));
vi.mock("@react-three/fiber", async (importOriginal) => {
    const fiber = await importOriginal<typeof import("@react-three/fiber")>();
    return {
        ...fiber,
        useFrame: (
            callback: Parameters<typeof fiber.useFrame>[0],
            priority?: number,
        ) => {
            //  The frame that called `useFrame`, under this wrapper's.
            const caller = new Error().stack?.split("\n")[2] ?? "";
            const isGame = caller.includes("last-light/src/");
            return fiber.useFrame((...args) => {
                frames.calls++;
                if (isGame) frames.game++;
                return callback(...args);
            }, priority);
        },
    };
});
//  A light stands as an empty group marked with whether it is a cue, so
//  the test reads where each stands; the batches, the smoke and the
//  yards' solids draw nothing this test reads.
//  The glow sprites registered and not yet taken off.
const glows = vi.hoisted(() => ({
    count: 0,
    nightShare: 0,
    positions: new Map<string, { size?: number }>(),
}));
vi.mock("@spawnite/engine", async (importOriginal) => {
    const { createElement } = await import("react");
    const engine = await importOriginal<typeof import("@spawnite/engine")>();
    return {
        ...engine,
        InstancedModel: () => null,
        //  A smoke column stands as an empty group marked with its rate.
        Emitter: ({ rateMultiplier }: { rateMultiplier?: unknown }) =>
            createElement("group", {
                userData: { isSmoke: true, rate: rateMultiplier },
            }),
        Entity: () => null,
        useLookDaylight: () => ({
            get nightShare() {
                return glows.nightShare;
            },
        }),
        registerGlowSprite: (
            ...args: Parameters<typeof engine.registerGlowSprite>
        ) => {
            glows.count++;
            const { x, y, z } = args[1].position;
            const key = [x, y, z].join(",");
            glows.positions.set(key, args[1]);
            const remove = engine.registerGlowSprite(...args);
            return () => {
                glows.count--;
                glows.positions.delete(key);
                remove();
            };
        },
        PointLight: ({ cue = false }: { cue?: boolean }) =>
            createElement("group", { userData: { isLight: true, cue } }),
    };
});
//  Each read of the lamp share, counted, so the fires' cadence reads, and
//  the share it gives, as a world with no clock reads it unless the test
//  sets the hour's.
const shades = vi.hoisted(() => ({ reads: 0, share: 1 }));
vi.mock("../../src/night/clock", async (importOriginal) => {
    const clock =
        await importOriginal<typeof import("../../src/night/clock")>();
    return {
        ...clock,
        readLampShare: (...args: Parameters<typeof clock.readLampShare>) => {
            shades.reads++;
            return args[0] ? clock.readLampShare(...args) : shades.share;
        },
    };
});
vi.mock("../../src/lantern/PaintedFlame", () => ({ PaintedFlame: () => null }));
vi.mock("../../src/landmarks/CacheYard", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../src/landmarks/CacheYard")>()),
    CacheYardCues: () => null,
}));
vi.mock("../../src/landmarks/RoadPostYards", () => ({
    RoadPostYards: () => null,
}));
vi.mock("../../src/landmarks/LandmarkGround", async (importOriginal) => {
    const { MeshBasicMaterial } = await import("three");
    return {
        ...(await importOriginal<
            typeof import("../../src/landmarks/LandmarkGround")
        >()),
        LandmarkGround: () => null,
        WorkingGround: () => null,
        //  Its painted ground draws on a canvas, which a node page has not.
        createGroundPatchMaterial: () => new MeshBasicMaterial(),
    };
});

const it = test;

/** The most lights the engine's shading pool draws, cues among them
 *  (`shadingLightCapacity`, which the engine keeps to itself). */
const poolLights = 32;

const flat = () => 0;

/** Stands the page's camera at `at`, looking down the map. */
function CameraAt({ at }: { at: { x: number; z: number } }) {
    const camera = useThree((state) => state.camera);
    useEffect(() => {
        camera.position.set(at.x, 2, at.z);
        camera.updateMatrixWorld();
    }, [camera, at]);
    return null;
}

/** Each light mounted, or each cue alone, as where it stands on the
 *  ground. */
function listCues(root: Object3D, isCueOnly = true) {
    root.updateMatrixWorld(true);
    const cues: { x: number; z: number }[] = [];
    root.traverse((node) => {
        if (!node.userData.isLight || (isCueOnly && !node.userData.cue)) return;
        const at = node.getWorldPosition(new Vector3());
        cues.push({ x: at.x, z: at.z });
    });
    return cues;
}

/** Where each smoke column mounted stands on the ground. */
function listSmoke(root: Object3D) {
    root.updateMatrixWorld(true);
    const smoke: { x: number; z: number }[] = [];
    root.traverse((node) => {
        if (!node.userData.isSmoke) return;
        const at = node.getWorldPosition(new Vector3());
        smoke.push({ x: at.x, z: at.z });
    });
    return smoke;
}

/** The camps within `reach` of `at` on the ground. */
function within(
    points: readonly (readonly [number, number, number])[],
    at: { x: number; z: number },
    reach: number,
) {
    return points.filter(([x, , z]) => Math.hypot(x - at.x, z - at.z) <= reach);
}

/** The `count` points nearest `at`, by their distance on the ground. */
function nearest(
    points: readonly (readonly [number, number, number])[],
    at: { x: number; z: number },
    count: number,
) {
    return [...points]
        .sort(
            (a, b) =>
                Math.hypot(a[0] - at.x, a[2] - at.z) -
                Math.hypot(b[0] - at.x, b[2] - at.z),
        )
        .slice(0, count);
}

it("mounts cue lights for the nearest camps and forts only, and runs a few frame callbacks however many yards stand", async ({
    createTestWorld,
}) => {
    const { world } = createTestWorld();
    world.spawn(
        GroundTrait({
            surface: {
                kind: GroundKind.Heightfield,
                size: 100_000,
                readHeightAt: flat,
            } as never,
        }),
    );
    const camps = layCamps(listCampYards(landmarkSites), flat);
    const forts = layYards(
        listSitesOfKind(landmarkSites, SiteKind.WatchFort),
        flat,
    );
    const first = { x: camps.embers[0][0], z: camps.embers[0][2] };
    glows.count = 0;
    const page = await create(
        <WorldProvider world={world}>
            <CameraAt at={first} />
            <LandmarkYards />
        </WorldProvider>,
    );
    await act(async () => page.advanceFrames(2, 0.6));
    //  Every fort's lamp and hut lantern glows, lit or not, from one
    //  registration each, and each Heart's hollow while its warden stands.
    expect(glows.count).toBe(
        forts.lamps.length +
            forts.hutLanterns.length +
            listSitesOfKind(landmarkSites, SiteKind.Heart).length,
    );
    frames.calls = 0;
    frames.game = 0;
    await act(async () => page.advanceFrames(1, 0.016));
    const { calls, game } = frames;
    const scene: Object3D = page.scene.instance;
    const cues = listCues(scene);
    console.log(
        `yards: ${camps.embers.length} camps and workings, ${forts.lamps.length} forts; cue lights ${cues.length}, frame callbacks ${game} of the game's, ${calls} in all`,
    );

    //  The pool draws 32 at most, and the crowd's 10 carried lamps rank
    //  ahead of every other cue, so the yards leave the homes some.
    expect(cues.length).toBe(litCampCount + litFortCount * 2);
    expect(cues.length).toBeLessThanOrEqual(poolLights - 10 - 4);
    //  A fort's ember lights with its lamp alone, so every light mounted
    //  stands at a lit yard.
    expect(listCues(scene, false)).toHaveLength(cues.length + litFortCount);
    const key = ({ x, z }: { x: number; z: number }) =>
        `${x.toFixed(2)},${z.toFixed(2)}`;
    const want = [
        ...nearest(camps.embers, first, litCampCount),
        ...nearest(forts.lamps, first, litFortCount),
        ...nearest(forts.hutLanterns, first, litFortCount),
    ].map(([x, , z]) => key({ x, z }));
    expect(cues.map(key).sort()).toEqual(want.sort());
    //  Smoke stands at the camps a player can see from here alone.
    const smoke = listSmoke(scene).map(key).sort();
    const seen = within(camps.embers, first, smokeSeenReach);
    expect(smoke).toEqual(seen.map(([x, , z]) => key({ x, z })).sort());
    expect(smoke.length).toBeLessThan(camps.embers.length / 3);
    // Shared yard updates, plus one flame and one halo for each nearby fort.
    expect(game).toBeLessThanOrEqual(5 + 2 * litFortCount);

    //  The clock's share is read at most once a frame, however many halos
    //  and fires stand: every reader takes the frame's shared share.
    shades.reads = 0;
    await act(async () => page.advanceFrames(3, 0.05));
    expect(shades.reads).toBeLessThanOrEqual(3);
    await act(async () => page.advanceFrames(2, 0.1));
    expect(shades.reads).toBeLessThanOrEqual(5);

    //  Walked to another camp just after a pick, the 1.57 s so far having
    //  picked at 0 s and 1.2 s, the lights hold for the rest of the second
    //  and follow within it.
    await act(async () => page.advanceFrames(1, 0.05));
    const before = listCues(scene).map(key).sort();
    const last = camps.embers[camps.embers.length - 1];
    const far = { x: last[0], z: last[2] };
    await act(async () =>
        page.update(
            <WorldProvider world={world}>
                <CameraAt at={far} />
                <LandmarkYards />
            </WorldProvider>,
        ),
    );
    await act(async () => page.advanceFrames(2, 0.1));
    expect(listCues(scene).map(key).sort()).toEqual(before);
    await act(async () => page.advanceFrames(3, 0.5));
    const moved = listCues(scene).map(key).sort();
    expect(moved).toEqual(
        [
            ...nearest(camps.embers, far, litCampCount),
            ...nearest(forts.lamps, far, litFortCount),
            ...nearest(forts.hutLanterns, far, litFortCount),
        ]
            .map(([x, , z]) => key({ x, z }))
            .sort(),
    );
    //  The smoke follows: every camp seen from there smokes, and none past
    //  the leave reach stands.
    const smokeThere = listSmoke(scene).map(key);
    for (const [x, , z] of within(camps.embers, far, smokeSeenReach))
        expect(smokeThere).toContain(key({ x, z }));
    for (const at of listSmoke(scene))
        expect(Math.hypot(at.x - far.x, at.z - far.z)).toBeLessThanOrEqual(
            smokeLeaveReach,
        );
    await act(async () => page.unmount());
    expect(glows.count).toBe(0);
});

it("lays no fort, light or glow off a smaller map", async ({
    createTestWorld,
}) => {
    const { world } = createTestWorld();
    //  The forest edge's 600 m: every fort of the valley's rows stands
    //  past its 300 m half.
    world.spawn(
        GroundTrait({
            surface: {
                kind: GroundKind.Heightfield,
                size: 600,
                readHeightAt: flat,
            } as never,
        }),
    );
    glows.count = 0;
    const page = await create(
        <WorldProvider world={world}>
            <CameraAt at={{ x: 0, z: 0 }} />
            <LandmarkYards />
        </WorldProvider>,
    );
    await act(async () => page.advanceFrames(2, 0.6));
    expect(listCues(page.scene.instance, false)).toEqual([]);
    expect(glows.count).toBe(0);
    await act(async () => page.unmount());
});

it("keeps one cab's far glint by day and at dusk, and gates its dusk halo and light on the fall and return", async ({
    createTestWorld,
}) => {
    const { world } = createTestWorld();
    world.spawn(
        GroundTrait({
            surface: {
                kind: GroundKind.Heightfield,
                size: 100_000,
                readHeightAt: flat,
            } as never,
        }),
    );
    const ledger = world.spawn(SiteStatesTrait({ entries: [] }));
    const at = layYards([watchpost], flat).lamps[0];
    const [x, , z] = at;
    const key = at.join(",");
    const page = await create(
        <WorldProvider world={world}>
            <CameraAt at={watchpost.middle} />
            <LandmarkYards />
        </WorldProvider>,
    );
    const scene = page.scene.instance;
    const isCabHaloVisible = () => {
        const cab = scene
            .getObjectsByProperty("name", "lantern-core")
            .find(
                (halo) =>
                    halo
                        .getWorldPosition(new Vector3())
                        .distanceTo(new Vector3(...at)) < 0.01,
            );
        if (!cab) return false;
        for (let each: Object3D | null = cab; each; each = each.parent) {
            if (!each.visible) return false;
        }
        return true;
    };
    const advance = () => act(async () => page.advanceFrames(2, 0.6));
    const stand = () => {
        expect(listCues(scene)).toContainEqual({ x, z });
        expect(glows.positions.get(key)?.size).toBe(0.8);
    };
    glows.nightShare = 0;
    shades.share = 0;
    await advance();
    stand();
    expect(isCabHaloVisible()).toBe(false);
    glows.nightShare = 1;
    shades.share = 1;
    await advance();
    stand();
    expect(isCabHaloVisible()).toBe(true);
    const authority = requireAuthority(readWritableWorld(world));
    await act(async () =>
        setTrait(authority, ledger, SiteStatesTrait, {
            entries: [
                {
                    site: watchpost.id,
                    state: SiteState.Ready,
                    returnAtSeconds: -1,
                    guardianAtSeconds: 1234,
                },
            ],
        }),
    );
    await advance();
    expect(listCues(scene)).not.toContainEqual({ x, z });
    expect(glows.positions.has(key)).toBe(false);
    expect(isCabHaloVisible()).toBe(false);
    await act(async () =>
        setTrait(authority, ledger, SiteStatesTrait, { entries: [] }),
    );
    await advance();
    stand();
    expect(isCabHaloVisible()).toBe(true);
    await act(async () => page.unmount());
    glows.nightShare = 0;
    shades.share = 1;
});
