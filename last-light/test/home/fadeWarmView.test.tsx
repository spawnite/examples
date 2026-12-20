// @vitest-environment jsdom
import { useFrame } from "@react-three/fiber";
import { act, create } from "@react-three/test-renderer";
import {
    readyRendererForTest,
    useTrait,
    WorldProvider,
    type EntityViewProps,
    type ModelViewProps,
} from "@spawnite/engine";
import { PieceTrait } from "@spawnite/engine/building";
import {
    addTrait,
    createGroundSurface,
    destroy,
    GroundTrait,
    requireAuthority,
    spawn,
    type Entity,
} from "@spawnite/engine/core";
import {
    it,
    removeTraitForTest,
    setTraitForTest,
    setUnixSeconds,
    type WritableWorld,
} from "@spawnite/engine/testing";
import { useMemo } from "react";
import {
    BoxGeometry,
    MeshStandardMaterial,
    SphereGeometry,
    Vector4,
    type Material,
    type Mesh,
    type Object3D,
} from "three";
import { expect, onTestFinished, vi } from "vitest";
import {
    HomeFadeTrait,
    homeFadeAfterSeconds,
    homeFadeSeconds,
    readFadeEdge,
    readGroundEdge,
} from "../../src/home/fade";
import { arrival, departure } from "../../src/night/arrival";
import { readWarmParts } from "../../src/home/HomeFadeDraw";
import { listRowWarmDraws } from "../../src/home/pieceDraws";
import {
    HomeFadePieces,
    HomeFadeViews,
    loadFadeDraw,
    WarmFadeTwins,
    withHomeFade,
} from "../../src/home/HomeFadeViews";
import { fadeKey } from "../../src/home/fadeLook";
import { createFlameCard } from "../../src/lantern/PaintedFlame";
import { LanternPieceTrait } from "../../src/lantern/save";
import { Facing } from "../../src/home/pieces";
import { HomeHeldTrait, KilnInput, KilnTrait } from "../../src/home/traits";
import { groundLightsKey } from "../../src/night/groundMaterial";
import { spawnTestLantern } from "../group/fixtures";

/** Each loading hold's name and whether it holds, as its views last set
 *  it. */
const holds = vi.hoisted(() => new Map<string, boolean>());

/** The chest's stand-in, as a case sets it: a geometry no earlier mount
 *  listed, and a load the model waits on until the case lets it land. */
/** The props of each warm copy of a row the rows' warm mounts. */
const rowCopies = vi.hoisted(() => [] as Record<string, unknown>[]);

/** The loads the rows' warm copies wait on, by model, until the case
 *  lets each land. */
const rowLoads = vi.hoisted(() => new Map<unknown, Promise<void>>());

const chest = vi.hoisted(() => ({
    geometry: undefined as unknown,
    load: undefined as Promise<void> | undefined,
}));

//  A model's stand-in: one box in a material named for the model, so the
//  warm-up's copies of a first home's models hold a mesh without a GLB.
vi.mock("@spawnite/engine", async (importOriginal) => {
    const engine = await importOriginal<typeof import("@spawnite/engine")>();
    const { BoxGeometry, MeshStandardMaterial } = await import("three");
    const { use } = await import("react");
    const box = new BoxGeometry();
    const materials = new Map<
        string,
        InstanceType<typeof MeshStandardMaterial>
    >();
    return {
        ...engine,
        useLoadingHold: (name: string, isHolding: boolean) => {
            holds.set(name, isHolding);
        },
        //  The rows' warm copies load no model file in jsdom: each is kept
        //  as its props, and draws one box once its load lands.
        InstancedModel: (props: Record<string, unknown>) => {
            rowCopies.push(props);
            const load = rowLoads.get(props.model);
            if (load) use(load);
            return <mesh geometry={box} />;
        },
        ModelView: ({ name, material }: ModelViewProps) => {
            //  The lantern's post stands in as its glass pane, so the
            //  view's own glass override shows.
            const own = name === "lantern-post" ? "lantern-glass" : name;
            let source = materials.get(own);
            if (!source) {
                source = Object.assign(new MeshStandardMaterial(), {
                    name: own,
                });
                materials.set(own, source);
            }
            const worn = material ? material(source) : source;
            const isChest = name === "home-chest";
            if (isChest && chest.load) use(chest.load);
            const geometry =
                isChest && chest.geometry
                    ? (chest.geometry as InstanceType<typeof BoxGeometry>)
                    : box;
            return <mesh geometry={geometry} material={worn} />;
        },
    };
});

//  The pieces draw their twins once the sweep's drawing code has landed,
//  as the loading screen waits for on a page.
await loadFadeDraw();

//  The warm-up hears a kiln's flame that mounts once it lights, from the
//  mounted piece view, so its sweep twin compiles before any bell.

const stone = new BoxGeometry();
const flame = new SphereGeometry();

/** A kiln's stand-in view: its stone always, and its flame while its
 *  queue burns, each in a material of its own, as the kiln's view draws
 *  them. */
function FakeKiln({ entity }: EntityViewProps) {
    const name = useTrait(entity, PieceTrait)?.piece ?? "";
    const queue = useTrait(entity, KilnTrait)?.queue.length ?? 0;
    const stoneMaterial = useMemo(
        () =>
            Object.assign(new MeshStandardMaterial(), {
                name: `${name} stone`,
            }),
        [name],
    );
    const flameMaterial = useMemo(
        () =>
            Object.assign(new MeshStandardMaterial(), {
                name: `${name} flame`,
            }),
        [name],
    );
    return (
        <group>
            <mesh geometry={stone} material={stoneMaterial} />
            {queue > 0 && <mesh geometry={flame} material={flameMaterial} />}
        </group>
    );
}

const FadingKiln = withHomeFade(FakeKiln);

/** Runs the frame's clock on, as a page's renderer does and the test
 *  renderer does not, so each frame reads as a new one. */
function ClockTick() {
    useFrame((three) => {
        three.clock.elapsedTime += 1 / 60;
    });
    return null;
}

it("lists a kiln's flame for the warm-up once the mounted kiln lights", async ({
    createTestWorld,
}) => {
    await readyRendererForTest();
    const { world } = createTestWorld();
    const kiln = spawn(requireAuthority(world), {
        position: [0, 0, 0],
        traits: [
            PieceTrait({
                piece: "warmViewKiln",
                x: 0,
                y: 0,
                z: 0,
                quarterTurns: 0,
                variant: Facing.Wood,
                placedBy: "",
                isStored: false,
                storedBy: "",
            }),
            KilnTrait({ queue: [], startedAtSeconds: 0 }),
        ],
    });
    const renderer = await create(
        <WorldProvider world={world}>
            <HomeFadePieces />
            <FadingKiln entity={kiln} />
        </WorldProvider>,
    );
    await renderer.advanceFrames(2, 1 / 60);
    const idle = readWarmParts().length;
    await act(async () => {
        setTraitForTest(kiln, KilnTrait, {
            queue: [KilnInput.Wood],
            startedAtSeconds: 1,
        });
    });
    await renderer.advanceFrames(3, 1 / 60);
    expect(readWarmParts().length).toBe(idle + 1);
    await act(() => renderer.unmount());
});

/** The meshes under `root` drawn now, by their materials' names, a
 *  sweep's twin under its own name. */
function readDrawn(root: Object3D) {
    const names: string[] = [];
    root.traverseVisible((object) => {
        const mesh = object as Mesh;
        if (mesh.isMesh)
            names.push(
                mesh.userData.homeFadeTwin
                    ? `twin of ${mesh.name}`
                    : (mesh.material as { name: string }).name,
            );
    });
    return names;
}

it("keeps a flame lit as the edge crosses its kiln in its own look until its twin has warmed", async ({
    createTestWorld,
}) => {
    await readyRendererForTest();
    const { world } = createTestWorld();
    const writer = requireAuthority(world);
    const lantern = spawn(writer, { traits: [] });
    const kiln = spawn(writer, {
        position: [5, 0, 0],
        traits: [
            PieceTrait({
                piece: "warmGateKiln",
                x: 0,
                y: 0,
                z: 0,
                quarterTurns: 0,
                variant: Facing.Wood,
                placedBy: "",
                isStored: false,
                storedBy: "",
            }),
            LanternPieceTrait({ lantern }),
            KilnTrait({ queue: [], startedAtSeconds: 0 }),
        ],
    });
    //  An edge at 5 m of its 10 m, halfway out, on the kiln.
    setUnixSeconds(world, 100 + homeFadeAfterSeconds + homeFadeSeconds / 2);
    spawn(writer, {
        traits: [
            HomeFadeTrait({
                siege: null,
                lantern,
                x: 0,
                y: 0,
                z: 0,
                radius: 10,
                outAtSeconds: 100,
                backAtSeconds: -1,
            }),
        ],
    });
    const renderer = await create(
        <WorldProvider world={world}>
            <ClockTick />
            <HomeFadePieces />
            <FadingKiln entity={kiln} />
        </WorldProvider>,
    );
    //  Frames a tenth of a millisecond long: the edge stands on the kiln.
    const step = async (frames: number) => {
        for (let frame = 0; frame < frames; frame++)
            await renderer.advanceFrames(1, 1e-4);
    };
    await step(6);
    const root: Object3D = renderer.scene.instance;
    expect(readDrawn(root)).toEqual(["twin of  sweep"]);
    await act(async () => {
        setTraitForTest(kiln, KilnTrait, {
            queue: [KilnInput.Wood],
            startedAtSeconds: 1,
        });
    });
    await step(1);
    //  The flame draws as it is while its warm copy compiles.
    expect(readDrawn(root)).toContain("warmGateKiln flame");
    await step(5);
    expect(readDrawn(root)).not.toContain("warmGateKiln flame");
    expect(
        readDrawn(root).filter((name) => name.startsWith("twin")),
    ).toHaveLength(2);
    await act(() => renderer.unmount());
});

/** A kiln's stand-in view whose flame is the kiln's own painted card,
 *  a material of its own each time it lights, as the kiln's view mounts
 *  it. */
function PaintedKiln({ entity }: EntityViewProps) {
    const queue = useTrait(entity, KilnTrait)?.queue.length ?? 0;
    return (
        <group>
            <mesh geometry={stone} material={paintedStone} />
            {queue > 0 && <LitCard />}
        </group>
    );
}

const paintedStone = Object.assign(new MeshStandardMaterial(), {
    name: "paintedKiln stone",
});

function LitCard() {
    const card = useMemo(() => createFlameCard(), []);
    return <primitive object={card} />;
}

const FadingPaintedKiln = withHomeFade(PaintedKiln);

it("warms each row a home piece can draw as the kit's rows draw it: one static copy in its paint, casting where the row casts and concealing nothing", async ({
    createTestWorld,
}) => {
    await readyRendererForTest();
    const { world } = createTestWorld();
    rowCopies.length = 0;
    const renderer = await create(
        <WorldProvider world={world}>
            <WarmFadeTwins />
        </WorldProvider>,
    );
    const draws = listRowWarmDraws();
    expect(
        rowCopies.map(
            ({ model, material, castShadow, decoration, collider }) => ({
                model,
                material,
                castShadow,
                decoration,
                collider,
            }),
        ),
    ).toEqual(
        draws.map((draw) => ({
            model: draw.model,
            material: draw.material,
            castShadow: draw.castShadow,
            decoration: true,
            collider: false,
        })),
    );
    await renderer.unmount();
});

it("holds the loading screen until every row's warm copy holds its draws, and a frame past them", async ({
    createTestWorld,
}) => {
    await readyRendererForTest();
    const { world } = createTestWorld();
    //  Two models whose loads land apart, the second last of all.
    const models = [...new Set(listRowWarmDraws().map((draw) => draw.model))];
    expect(models.length).toBeGreaterThan(1);
    const lands = models.slice(0, 2).map((model) => {
        let land = () => undefined as void;
        const load = new Promise<void>((done) => (land = done));
        rowLoads.set(model, load);
        return async () => {
            land();
            await load;
        };
    });
    onTestFinished(() => rowLoads.clear());
    const renderer = await create(
        <WorldProvider world={world}>
            <WarmFadeTwins />
        </WorldProvider>,
    );
    const hold = "home row programs";
    const frame = () => act(() => renderer.advanceFrames(1, 1 / 60));
    for (let at = 0; at < 3; at++) await frame();
    expect(holds.get(hold)).toBe(true);
    await act(lands[0]);
    for (let at = 0; at < 3; at++) await frame();
    expect(holds.get(hold)).toBe(true);
    await act(lands[1]);
    //  The frame that finds every draw standing lets go only on the next.
    await frame();
    expect(holds.get(hold)).toBe(true);
    await frame();
    expect(holds.get(hold)).toBe(false);
    await act(() => renderer.unmount());
});

it("warms a kiln's throat and coals before play, each under its own name", async ({
    createTestWorld,
}) => {
    await readyRendererForTest();
    const { world } = createTestWorld();
    const renderer = await create(
        <WorldProvider world={world}>
            <WarmFadeTwins />
        </WorldProvider>,
    );
    //  Its mouth mounts only with a standing kiln's view, beside its rows,
    //  and its unnamed materials once took a warm another part had keyed.
    const kinds = readWarmParts().map((part) => part.kind);
    expect(kinds).toEqual(
        expect.arrayContaining([
            "kiln throat",
            "kiln coal",
            "kiln coal alight",
        ]),
    );
    await renderer.unmount();
});

it("warms a kiln's flame before play, so one lit as the edge crosses draws its twin at once", async ({
    createTestWorld,
}) => {
    await readyRendererForTest();
    const { world } = createTestWorld();
    const writer = requireAuthority(world);
    const lantern = spawn(writer, { traits: [] });
    const kiln = spawn(writer, {
        position: [5, 0, 0],
        traits: [
            PieceTrait({
                piece: "paintedKiln",
                x: 0,
                y: 0,
                z: 0,
                quarterTurns: 0,
                variant: Facing.Wood,
                placedBy: "",
                isStored: false,
                storedBy: "",
            }),
            LanternPieceTrait({ lantern }),
            KilnTrait({ queue: [], startedAtSeconds: 0 }),
        ],
    });
    const renderer = await create(
        <WorldProvider world={world}>
            <ClockTick />
            <WarmFadeTwins />
        </WorldProvider>,
    );
    //  Listed before any kiln lights or any piece's view mounts.
    expect(readWarmParts().some((part) => part.kind === "painted-flame")).toBe(
        true,
    );
    const step = async (frames: number) => {
        for (let frame = 0; frame < frames; frame++)
            await renderer.advanceFrames(1, 1e-4);
    };
    await step(6);
    setUnixSeconds(world, 100 + homeFadeAfterSeconds + homeFadeSeconds / 2);
    spawn(writer, {
        traits: [
            HomeFadeTrait({
                siege: null,
                lantern,
                x: 0,
                y: 0,
                z: 0,
                radius: 10,
                outAtSeconds: 100,
                backAtSeconds: -1,
            }),
        ],
    });
    await act(async () => {
        await renderer.update(
            <WorldProvider world={world}>
                <ClockTick />
                <HomeFadePieces />
                <WarmFadeTwins />
                <FadingPaintedKiln entity={kiln} />
            </WorldProvider>,
        );
    });
    await step(6);
    await act(async () => {
        setTraitForTest(kiln, KilnTrait, {
            queue: [KilnInput.Wood],
            startedAtSeconds: 1,
        });
    });
    await step(1);
    //  The flame lit on the edge wears its twin in the frame it shows,
    //  drawn where the scene shows it, not in the hidden warm copy.
    const shown: string[] = [];
    renderer.scene.instance.traverseVisible((object: Object3D) => {
        const mesh = object as Mesh;
        if (mesh.isMesh)
            shown.push(
                mesh.userData.homeFadeTwin
                    ? `twin of ${mesh.name}`
                    : (mesh.material as { name: string }).name,
            );
    });
    expect(shown.some((name) => name.startsWith("twin of flame"))).toBe(true);
    expect(shown).not.toContain("painted-flame");
    await act(() => renderer.unmount());
});

/** A sweep at `lantern`'s foot, the origin, 10 m out, gone out at `out`
 *  and back at `back`, or still out at -1. */
function spawnSweep(
    world: WritableWorld,
    lantern: Entity,
    out: number,
    back = -1,
    radius = 10,
) {
    return spawn(requireAuthority(world), {
        traits: [
            HomeFadeTrait({
                siege: null,
                lantern,
                x: 0,
                y: 0,
                z: 0,
                radius,
                outAtSeconds: out,
                backAtSeconds: back,
            }),
        ],
    });
}

it("draws each sweep's ash at its own edge when two share a lantern", async ({
    createTestWorld,
}) => {
    await readyRendererForTest();
    const { world } = createTestWorld();
    const writer = requireAuthority(world);
    const floor = spawn(writer, { position: [0, 0, 0], traits: [] });
    addTrait(writer, floor, GroundTrait, { surface: createGroundSurface() });
    const lantern = spawn(writer, { traits: [] });
    //  A held night running back, its ground halfway in at 5 m, and a
    //  night rung again over it, its ground just setting out at about
    //  2 m: both at the same foot.
    setUnixSeconds(world, 1000);
    spawnSweep(world, lantern, 100, 1000 - homeFadeSeconds * 0.6);
    spawnSweep(
        world,
        lantern,
        1000 -
            arrival.ground.from -
            (arrival.ground.to - arrival.ground.from) * 0.3,
    );
    const renderer = await create(
        <WorldProvider world={world}>
            <ClockTick />
            <HomeFadeViews />
        </WorldProvider>,
    );
    await renderer.advanceFrames(2, 1e-4);
    const edges: number[] = [];
    renderer.scene.instance.traverse((object: Object3D) => {
        if (object.name === "home-sweep-ground")
            edges.push((object.userData[fadeKey] as Vector4).z);
    });
    expect(edges).toHaveLength(2);
    expect(Math.abs(edges[0] - edges[1])).toBeGreaterThan(1);
    await act(() => renderer.unmount());
});

it("dissolves a piece two sweeps of its lantern cross along the outermost edge", async ({
    createTestWorld,
}) => {
    await readyRendererForTest();
    const { world } = createTestWorld();
    const writer = requireAuthority(world);
    const lantern = spawn(writer, { traits: [] });
    const kiln = spawn(writer, {
        position: [5, 0, 0],
        traits: [
            PieceTrait({
                piece: "twoSweepKiln",
                x: 0,
                y: 0,
                z: 0,
                quarterTurns: 0,
                variant: Facing.Wood,
                placedBy: "",
                isStored: false,
                storedBy: "",
            }),
            LanternPieceTrait({ lantern }),
            KilnTrait({ queue: [], startedAtSeconds: 0 }),
        ],
    });
    //  Both edges on the kiln, a quarter metre apart: the first spawned
    //  the nearer. The rim stands far past the stand-in's reach, which
    //  reads its mesh at the origin.
    setUnixSeconds(world, 1000);
    spawnSweep(
        world,
        lantern,
        1000 - homeFadeAfterSeconds - homeFadeSeconds * 0.32,
        -1,
        20,
    );
    spawnSweep(
        world,
        lantern,
        1000 - homeFadeAfterSeconds - homeFadeSeconds * 0.335,
        -1,
        20,
    );
    const renderer = await create(
        <WorldProvider world={world}>
            <ClockTick />
            <HomeFadePieces />
            <FadingKiln entity={kiln} />
        </WorldProvider>,
    );
    for (let frame = 0; frame < 6; frame++)
        await renderer.advanceFrames(1, 1e-4);
    const edges: number[] = [];
    renderer.scene.instance.traverse((object: Object3D) => {
        if (object.userData.homeFadeTwin)
            edges.push((object.userData[fadeKey] as Vector4).z);
    });
    expect(edges.length).toBeGreaterThan(0);
    const sweeps: number[] = [];
    for (const fade of world.query(HomeFadeTrait))
        sweeps.push(readFadeEdge(fade.get(HomeFadeTrait)!, 1000));
    //  The frame's clock runs a few frames past the room's.
    for (const edge of edges) expect(edge).toBeCloseTo(Math.max(...sweeps), 1);
    expect(Math.max(...sweeps) - Math.min(...sweeps)).toBeGreaterThan(0.2);
    await act(() => renderer.unmount());
});

it("turns a sweep's ash back in the frame the room sends the sweep back", async ({
    createTestWorld,
}) => {
    await readyRendererForTest();
    const { world } = createTestWorld();
    const writer = requireAuthority(world);
    const floor = spawn(writer, { position: [0, 0, 0], traits: [] });
    addTrait(writer, floor, GroundTrait, { surface: createGroundSurface() });
    const lantern = spawn(writer, { traits: [] });
    //  Out at its full 10 m since 992.5.
    setUnixSeconds(world, 1000);
    const sweep = spawnSweep(world, lantern, 990);
    const renderer = await create(
        <WorldProvider world={world}>
            <ClockTick />
            <HomeFadeViews />
        </WorldProvider>,
    );
    await renderer.advanceFrames(2, 1e-4);
    const readAsh = () => {
        let edge = Number.NaN;
        renderer.scene.instance.traverse((object: Object3D) => {
            if (object.name === "home-sweep-ground")
                edge = (object.userData[fadeKey] as Vector4).z;
        });
        return edge;
    };
    expect(readAsh()).toBeCloseTo(10, 1);
    //  The room sends it back 60% of its draw back ago, between two
    //  renders: its ground halfway in.
    setTraitForTest(sweep, HomeFadeTrait, {
        backAtSeconds: 1000 - 0.6 * homeFadeSeconds,
        backForSeconds: homeFadeSeconds,
    });
    await renderer.advanceFrames(1, 1e-4);
    expect(readAsh()).toBeCloseTo(
        readGroundEdge(sweep.get(HomeFadeTrait)!, 1000),
        1,
    );
    expect(readAsh()).toBeLessThan(9);
    await act(() => renderer.unmount());
});

/** Whether the first light slot of each sweep's ground holds a light, as
 *  its last frame wrote them. */
function readGroundLit(scene: Object3D) {
    const lit: boolean[] = [];
    scene.traverse((object: Object3D) => {
        if (object.name === "home-sweep-ground")
            lit.push(
                (object.userData[groundLightsKey] as Vector4[])[0].w === 1,
            );
    });
    return lit;
}

/** A world with a floor, one lantern at the origin whose tank runs dry at
 *  `emptyAt`, and its sweep out at its full 10 m at unix 1000. */
function spawnLitSweep(world: WritableWorld, emptyAt: number) {
    const writer = requireAuthority(world);
    const floor = spawn(writer, { position: [0, 0, 0], traits: [] });
    addTrait(writer, floor, GroundTrait, { surface: createGroundSurface() });
    setUnixSeconds(world, 1000);
    const lantern = spawnTestLantern(world, { emptyAtSeconds: emptyAt });
    spawnSweep(world, lantern, 990);
}

it("reads the lanterns again on a draw that keeps the frame's clock still", async ({
    createTestWorld,
}) => {
    await readyRendererForTest();
    const { world } = createTestWorld();
    spawnLitSweep(world, 1005);
    //  No clock tick: every frame here draws at one clock time, as a
    //  replay's seek draws before and after it restores a keyframe.
    const renderer = await create(
        <WorldProvider world={world}>
            <HomeFadeViews />
        </WorldProvider>,
    );
    await renderer.advanceFrames(1, 0);
    expect(readGroundLit(renderer.scene.instance)).toEqual([true]);
    //  The restored keyframe holds the lantern dry.
    setUnixSeconds(world, 1010);
    await renderer.advanceFrames(1, 0);
    expect(readGroundLit(renderer.scene.instance)).toEqual([false]);
    await act(() => renderer.unmount());
});

it("reads a lantern the room's update dries within the same draw", async ({
    createTestWorld,
}) => {
    await readyRendererForTest();
    const { world } = createTestWorld();
    spawnLitSweep(world, 1005);
    const dry = { now: false };
    //  Lands the room's update at the engine's own frame priority.
    function RoomUpdate() {
        useFrame(() => {
            if (dry.now) setUnixSeconds(world, 1010);
        }, -0.25);
        return null;
    }
    const renderer = await create(
        <WorldProvider world={world}>
            <RoomUpdate />
            <HomeFadeViews />
        </WorldProvider>,
    );
    await renderer.advanceFrames(1, 0);
    expect(readGroundLit(renderer.scene.instance)).toEqual([true]);
    dry.now = true;
    await renderer.advanceFrames(1, 0);
    expect(readGroundLit(renderer.scene.instance)).toEqual([false]);
    await act(() => renderer.unmount());
});

it("reads its own world's lanterns, not another's drawn at the same clock", async ({
    createTestWorld,
}) => {
    await readyRendererForTest();
    const dark = createTestWorld().world;
    spawnLitSweep(dark, 999);
    const lit = createTestWorld().world;
    spawnLitSweep(lit, 1005);
    for (const [world, isLit] of [
        [dark, false],
        [lit, true],
    ] as const) {
        const renderer = await create(
            <WorldProvider world={world}>
                <HomeFadeViews />
            </WorldProvider>,
        );
        await renderer.advanceFrames(1, 0);
        expect(readGroundLit(renderer.scene.instance)).toEqual([isLit]);
        await act(() => renderer.unmount());
    }
});

it("draws no ash for a sweep the room removed, while the other sweep of its lantern stays", async ({
    createTestWorld,
}) => {
    await readyRendererForTest();
    const { world } = createTestWorld();
    const writer = requireAuthority(world);
    const floor = spawn(writer, { position: [0, 0, 0], traits: [] });
    addTrait(writer, floor, GroundTrait, { surface: createGroundSurface() });
    const lantern = spawn(writer, { traits: [] });
    //  Two sweeps at one foot, both out at their full 10 m.
    setUnixSeconds(world, 1000);
    const ended = spawnSweep(world, lantern, 990);
    spawnSweep(world, lantern, 991);
    const renderer = await create(
        <WorldProvider world={world}>
            <ClockTick />
            <HomeFadeViews />
        </WorldProvider>,
    );
    await renderer.advanceFrames(2, 1e-4);
    const readAshes = () => {
        const drawn: Object3D[] = [];
        renderer.scene.instance.traverse((object: Object3D) => {
            if (object.name === "home-sweep-ground") drawn.push(object);
        });
        return drawn;
    };
    expect(readAshes()).toHaveLength(2);
    //  The room ends one between two renders.
    destroy(writer, ended);
    await renderer.advanceFrames(1, 1e-4);
    const left = readAshes().filter(
        (object) =>
            object.visible &&
            (object.userData[fadeKey] as Vector4 | undefined)?.z !== 0,
    );
    expect(left).toHaveLength(1);
    await act(() => renderer.unmount());
});

it("draws a piece the room holds gone for a keeper inside it as gone, with no sweep left", async ({
    createTestWorld,
}) => {
    await readyRendererForTest();
    const { world } = createTestWorld();
    const writer = requireAuthority(world);
    const lantern = spawn(writer, { traits: [] });
    //  The night's sweep has ended, and the kiln still waits gone.
    const kiln = spawn(writer, {
        position: [5, 0, 0],
        traits: [
            PieceTrait({
                piece: "heldKiln",
                x: 0,
                y: 0,
                z: 0,
                quarterTurns: 0,
                variant: Facing.Wood,
                placedBy: "",
                isStored: false,
                storedBy: "",
            }),
            LanternPieceTrait({ lantern }),
            KilnTrait({ queue: [], startedAtSeconds: 0 }),
            HomeHeldTrait(),
        ],
    });
    const renderer = await create(
        <WorldProvider world={world}>
            <ClockTick />
            <HomeFadePieces />
            <FadingKiln entity={kiln} />
        </WorldProvider>,
    );
    await renderer.advanceFrames(3, 1e-4);
    expect(readDrawn(renderer.scene.instance)).toEqual([]);
    //  Back once the room lets it return.
    await act(async () => {
        removeTraitForTest(kiln, HomeHeldTrait);
    });
    await renderer.advanceFrames(3, 1e-4);
    expect(readDrawn(renderer.scene.instance)).toContain("heldKiln stone");
    await act(() => renderer.unmount());
});

/** A wall's stand-in view, 4 m long along x, as a wall at the column's
 *  rim stands with its long axis toward the lantern. */
function FakeWall({ entity }: EntityViewProps) {
    const name = useTrait(entity, PieceTrait)?.piece ?? "";
    const material = useMemo(
        () =>
            Object.assign(new MeshStandardMaterial(), {
                name: `${name} stone`,
            }),
        [name],
    );
    return <mesh geometry={longWall} material={material} />;
}

const longWall = new BoxGeometry(4, 1, 0.2);
const FadingWall = withHomeFade(FakeWall);

it("draws a wall across the column's rim as the room takes it, whole outside and gone inside", async ({
    createTestWorld,
}) => {
    await readyRendererForTest();
    const { world } = createTestWorld();
    const writer = requireAuthority(world);
    const lantern = spawn(writer, { traits: [] });
    const spawnWall = (name: string, x: number) =>
        spawn(writer, {
            position: [x, 0, 0],
            traits: [
                PieceTrait({
                    piece: name,
                    x: 0,
                    y: 0,
                    z: 0,
                    quarterTurns: 0,
                    variant: Facing.Wood,
                    placedBy: "",
                    isStored: false,
                    storedBy: "",
                }),
                LanternPieceTrait({ lantern }),
            ],
        });
    //  The sweep's 10 m reached: the room takes a piece whose centre is
    //  inside it, and leaves one at the rim or past it.
    const inner = spawnWall("innerWall", 9);
    const rim = spawnWall("rimWall", 10);
    const outer = spawnWall("outerWall", 11);
    setUnixSeconds(world, 1000);
    spawnSweep(
        world,
        lantern,
        1000 - homeFadeAfterSeconds - homeFadeSeconds * 2,
    );
    const renderer = await create(
        <WorldProvider world={world}>
            <ClockTick />
            <HomeFadePieces />
            <FadingWall entity={inner} />
            <FadingWall entity={rim} />
            <FadingWall entity={outer} />
        </WorldProvider>,
    );
    for (let frame = 0; frame < 8; frame++)
        await renderer.advanceFrames(1, 1e-4);
    expect(readDrawn(renderer.scene.instance).sort()).toEqual([
        "outerWall stone",
        "rimWall stone",
    ]);
    //  The night ends: as the edge leaves the rim, the inner wall's far
    //  end, past the rim, stays dissolved behind its own edge rather than
    //  showing at once.
    const [fade] = world.query(HomeFadeTrait);
    setTraitForTest(fade, HomeFadeTrait, (record) => ({
        ...record,
        backAtSeconds: 1000 - 0.02 - departure.home.from * 5,
        backForSeconds: 5,
    }));
    for (let frame = 0; frame < 4; frame++)
        await renderer.advanceFrames(1, 1e-4);
    const drawn = readDrawn(renderer.scene.instance);
    expect(drawn).not.toContain("innerWall stone");
    const edges: number[] = [];
    renderer.scene.instance.traverse((object: Object3D) => {
        if (object.userData.homeFadeTwin)
            edges.push((object.userData[fadeKey] as Vector4).z);
    });
    expect(edges.length).toBeGreaterThan(0);
    //  Only the inner wall wears twins, and its far end stands at 11 m.
    for (const edge of edges) expect(edge).toBeGreaterThan(11);
    await act(() => renderer.unmount());
});

it("draws a mounted piece by the lantern it is linked to now, through each change of its link", async ({
    createTestWorld,
}) => {
    await readyRendererForTest();
    const { world } = createTestWorld();
    const writer = requireAuthority(world);
    const quiet = spawn(writer, { traits: [] });
    const swept = spawn(writer, { traits: [] });
    const wall = spawn(writer, {
        position: [5, 0, 0],
        traits: [
            PieceTrait({
                piece: "relinkedWall",
                x: 0,
                y: 0,
                z: 0,
                quarterTurns: 0,
                variant: Facing.Wood,
                placedBy: "",
                isStored: false,
                storedBy: "",
            }),
            LanternPieceTrait({ lantern: quiet }),
        ],
    });
    //  The swept lantern's edge long past the wall.
    setUnixSeconds(world, 1000);
    spawnSweep(world, swept, 1000 - homeFadeAfterSeconds - homeFadeSeconds * 2);
    const renderer = await create(
        <WorldProvider world={world}>
            <ClockTick />
            <HomeFadePieces />
            <FadingWall entity={wall} />
        </WorldProvider>,
    );
    const readWall = async () => {
        for (let frame = 0; frame < 3; frame++)
            await renderer.advanceFrames(1, 1e-4);
        return readDrawn(renderer.scene.instance);
    };
    expect(await readWall()).toEqual(["relinkedWall stone"]);
    await act(async () => {
        setTraitForTest(wall, LanternPieceTrait, { lantern: swept });
    });
    expect(await readWall()).toEqual([]);
    await act(async () => {
        removeTraitForTest(wall, LanternPieceTrait);
    });
    expect(await readWall()).toEqual(["relinkedWall stone"]);
    await act(async () => {
        addTrait(writer, wall, LanternPieceTrait, { lantern: swept });
    });
    expect(await readWall()).toEqual([]);
    await act(async () => {
        setTraitForTest(wall, LanternPieceTrait, { lantern: quiet });
    });
    expect(await readWall()).toEqual(["relinkedWall stone"]);
    await act(() => renderer.unmount());
});

it("lists a first home's chest for the warm-up before any piece mounts", async ({
    createTestWorld,
}) => {
    await readyRendererForTest();
    const { world } = createTestWorld();
    const renderer = await create(
        <WorldProvider world={world}>
            <WarmFadeTwins />
        </WorldProvider>,
    );
    await renderer.advanceFrames(2, 1 / 60);
    //  What this mount holds, hidden: each model's copy and each piece's
    //  sweep twin, by its material's name.
    const held: string[] = [];
    const panes: { depthWrite: boolean; forceSinglePass: boolean }[] = [];
    renderer.scene.instance.traverse((object: Object3D) => {
        const mesh = object as Mesh;
        if (!mesh.isMesh) return;
        const material = mesh.material as Material;
        held.push(material.name);
        if (material.name === "lantern-glass")
            panes.push({
                depthWrite: material.depthWrite,
                forceSinglePass: material.forceSinglePass,
            });
    });
    expect(held).toEqual(
        expect.arrayContaining(["home-chest", "home-chest sweep"]),
    );
    //  The post's unlit glass, which writes no depth, and its lit glass,
    //  which does, each the lantern's own single-pass glass, and no twin:
    //  the lantern never sweeps.
    expect(panes).toHaveLength(2);
    expect(new Set(panes.map((pane) => pane.depthWrite))).toEqual(
        new Set([false, true]),
    );
    expect(panes.every((pane) => pane.forceSinglePass)).toBe(true);
    expect(held).not.toContain("lantern-glass sweep");
    await act(() => renderer.unmount());
});

it("holds the loading screen while the chest's model loads, and until its own sweep twin stands", async ({
    createTestWorld,
}) => {
    await readyRendererForTest();
    const { world } = createTestWorld();
    //  A chest no earlier case listed, whose model lands when the case
    //  says, so no twin stands for it before its copy lists one.
    const geometry = new BoxGeometry(2, 1, 1);
    let land = () => undefined as void;
    chest.geometry = geometry;
    chest.load = new Promise<void>((done) => (land = done));
    const readTwins = () => {
        const twins: Mesh[] = [];
        renderer.scene.instance.traverse((object: Object3D) => {
            const mesh = object as Mesh;
            if (
                mesh.isMesh &&
                mesh.geometry === geometry &&
                (mesh.material as Material).name === "home-chest sweep"
            )
                twins.push(mesh);
        });
        return twins;
    };
    const renderer = await create(
        <WorldProvider world={world}>
            <WarmFadeTwins />
        </WorldProvider>,
    );
    const hold = "home-chest sweep twins";
    const frame = () => act(() => renderer.advanceFrames(1, 1 / 60));
    for (let at = 0; at < 3; at++) await frame();
    expect(holds.get(hold)).toBe(true);
    await act(async () => {
        land();
        await chest.load;
    });
    //  Whenever it lets go, the chest's own twin already stands in the
    //  warm copies, so the compile that follows the hold lists it.
    for (let at = 0; at < 4; at++) {
        await frame();
        if (holds.get(hold) === false) expect(readTwins()).toHaveLength(1);
    }
    expect(holds.get(hold)).toBe(false);
    chest.geometry = undefined;
    chest.load = undefined;
    await act(() => renderer.unmount());
});

/** Writes the number of frame callbacks its canvas runs into `into`,
 *  each frame. */
function CountFrameCallbacks({ into }: { into: { count: number } }) {
    useFrame((three) => {
        into.count = three.internal.subscribers.length;
    });
    return null;
}

it("draws every piece's fade from one frame callback, however many pieces stand", async ({
    createTestWorld,
}) => {
    await readyRendererForTest();
    const { world } = createTestWorld();
    const writer = requireAuthority(world);
    const lantern = spawn(writer, { traits: [] });
    const kilns = Array.from({ length: 40 }, (_, index) =>
        spawn(writer, {
            position: [index % 8, 0, Math.floor(index / 8)],
            traits: [
                PieceTrait({
                    piece: `countedKiln${index}`,
                    x: 0,
                    y: 0,
                    z: 0,
                    quarterTurns: 0,
                    variant: Facing.Wood,
                    placedBy: "",
                    isStored: false,
                    storedBy: "",
                }),
                LanternPieceTrait({ lantern }),
                KilnTrait({ queue: [], startedAtSeconds: 0 }),
            ],
        }),
    );
    const callbacks = { count: 0 };
    const draw = (pieces: readonly Entity[]) => (
        <WorldProvider world={world}>
            <ClockTick />
            <HomeFadePieces />
            <CountFrameCallbacks into={callbacks} />
            {pieces.map((kiln) => (
                <FadingKiln key={kiln.id()} entity={kiln} />
            ))}
        </WorldProvider>
    );
    const renderer = await create(draw(kilns.slice(0, 1)));
    await renderer.advanceFrames(2, 1e-4);
    const withOne = callbacks.count;
    await act(async () => {
        await renderer.update(draw(kilns));
    });
    await renderer.advanceFrames(2, 1e-4);
    expect(callbacks.count).toBe(withOne);
    //  And each of them dissolves as the edge crosses it, is gone behind
    //  it, and stands whole again once the night is over.
    const stones = kilns.map((_, index) => `countedKiln${index} stone`);
    const dissolved = new Set<string>();
    setUnixSeconds(world, 1000);
    const fade = spawnSweep(world, lantern, 1000 - homeFadeAfterSeconds);
    for (let now = 1000; ; now += 0.05) {
        setUnixSeconds(world, now);
        await renderer.advanceFrames(1, 1e-4);
        //  A twin stands beside its own mesh, whose material names the
        //  kiln.
        renderer.scene.instance.traverseVisible((object: Object3D) => {
            if (!object.userData.homeFadeTwin) return;
            for (const sibling of object.parent?.children ?? []) {
                const material = (sibling as Mesh).material as
                    Material | undefined;
                if (!sibling.userData.homeFadeTwin && material)
                    dissolved.add(material.name);
            }
        });
        if (readFadeEdge(fade.get(HomeFadeTrait)!, now) >= 10) break;
    }
    await renderer.advanceFrames(2, 1e-4);
    expect([...dissolved].sort()).toEqual([...stones].sort());
    const gone = readDrawn(renderer.scene.instance);
    expect(stones.filter((name) => gone.includes(name))).toEqual([]);
    //  The room removes a sweep once it has run back.
    destroy(writer, fade);
    for (let frame = 0; frame < 3; frame++)
        await renderer.advanceFrames(1, 1e-4);
    expect(readDrawn(renderer.scene.instance).sort()).toEqual(
        [...stones].sort(),
    );
    await act(() => renderer.unmount());
});
