// @vitest-environment node
import { act, create } from "@react-three/test-renderer";
import { WorldProvider } from "@spawnite/engine";
import { useFrame } from "@react-three/fiber";
import {
    createQuery,
    destroy,
    readUnixSeconds,
    Relevance,
    requireAuthority,
    spawn,
    TransformTrait,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import { setTraitForTest, setUnixSeconds } from "@spawnite/engine/testing";
import {
    BoxGeometry,
    Group,
    InstancedMesh,
    Mesh,
    MeshBasicMaterial,
    MeshStandardMaterial,
} from "three";
import type { ReactNode, Ref } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { EmberCoalView } from "../../src/deep/EmberCoalView";
import { EmberCoalTrait } from "../../src/deep/traits";
import { RoadPostYards } from "../../src/landmarks/RoadPostYards";
import { roadPosts, type RoadPostSite } from "../../src/landmarks/sites";
import { ClaimRing } from "../../src/lantern/ClaimRing";
import { LanternView } from "../../src/lantern/LanternView";
import { PackLantern } from "../../src/lantern/PackLantern";
import { LanternTrait, readLanternLight } from "../../src/lantern/lantern";
import { readLampShareAt } from "../../src/night/firstDusk";
import {
    SiegeStage,
    SiegeTrait,
    type SiegeRecord,
} from "../../src/night/siege";
import { openNight, type NightScene } from "../night/scene";

//  Every lantern view and claim ring on a page reads the bells' columns
//  once a frame, and each answers as its own walk would on every frame.

//  The entities holding `visits.trait` walked while `visits.isOn`: each
//  visit by `readEach` or `findEntity`, and each one `world.query` lists
//  outside them, as the rest test counts siege records.
const visits = vi.hoisted(() => ({
    isOn: false,
    count: 0,
    trait: undefined as unknown,
    /** The walks running, inside which a world's `query` is the walk's. */
    depth: 0,
}));

vi.mock("@spawnite/engine/core", async (importOriginal) => {
    const core = await importOriginal<typeof import("@spawnite/engine/core")>();
    type Call = (...args: unknown[]) => unknown;
    /** `walk` with each call of its callback counted on the entity the
     *  callback is handed at `entityAt`, when it holds a siege's record. */
    const counted =
        (walk: Call, entityAt: number): Call =>
        (...args) => {
            const callback = args[2] as Call | undefined;
            if (visits.isOn && callback)
                args[2] = (...given: unknown[]) => {
                    const held = given[entityAt] as {
                        has: (trait: unknown) => boolean;
                    };
                    if (visits.trait && held.has(visits.trait)) visits.count++;
                    return callback(...given);
                };
            visits.depth++;
            try {
                return walk(...args);
            } finally {
                visits.depth--;
            }
        };
    return {
        ...core,
        readEach: counted(core.readEach as Call, 1) as typeof core.readEach,
        findEntity: counted(
            core.findEntity as Call,
            0,
        ) as typeof core.findEntity,
    };
});

//  Each lamp share a view reads from the frame's columns, beside the
//  answer its own walk of the sieges gives at the same moment.
const shares = vi.hoisted(
    () =>
        [] as {
            x: number;
            z: number;
            shared: number;
            walked: number;
            sharedClocks: unknown;
            walkedClocks: unknown;
        }[],
);

vi.mock("../../src/night/frameSieges", async (importOriginal) => {
    const frame =
        await importOriginal<typeof import("../../src/night/frameSieges")>();
    const dusk = await import("../../src/night/firstDusk");
    const { useWorld } =
        await vi.importActual<typeof import("@spawnite/engine")>(
            "@spawnite/engine",
        );
    const { useMemo } = await import("react");
    /** A copy of a view's clocks, which the read writes in place. */
    const copy = (clocks: ReturnType<typeof dusk.readViewClocksAt>) =>
        clocks && { ...clocks };
    return {
        ...frame,
        useFrameSieges: () => {
            const world = useWorld();
            const shared = frame.useFrameSieges();
            return useMemo(
                () => ({
                    ...shared,
                    readLampShareAt: (x: number, z: number) => {
                        const answer = shared.readLampShareAt(x, z);
                        const dusks = shared.readFirstDusks();
                        const wasOn = visits.isOn;
                        visits.isOn = false;
                        try {
                            shares.push({
                                x,
                                z,
                                shared: answer,
                                walked: dusk.readLampShareAt(world, x, z),
                                sharedClocks: copy(
                                    dusk.readViewClocksAt(
                                        world,
                                        x,
                                        z,
                                        undefined,
                                        dusks,
                                    ),
                                ),
                                walkedClocks: copy(
                                    dusk.readViewClocksAt(world, x, z),
                                ),
                            });
                        } finally {
                            visits.isOn = wasOn;
                        }
                        return answer;
                    },
                }),
                [world, shared],
            );
        },
    };
});

//  The flame a plain card; a node test has no image to load its atlas.
vi.mock("../../src/lantern/PaintedFlame", async (importOriginal) => ({
    ...(await importOriginal<
        typeof import("../../src/lantern/PaintedFlame")
    >()),
    PaintedFlame: () => <mesh name="flame" />,
}));

//  The lamp's light a bare light object: its pool is the Game's, which a
//  view test does not mount.
vi.mock("@spawnite/engine", async (importOriginal) => {
    const engine = await importOriginal<typeof import("@spawnite/engine")>();
    return {
        ...engine,
        //  No model drawn: the test reads the flame and the ring, and the
        //  coal's painted crust loads an image a node test cannot.
        ModelView: () => null,
        //  The pack's hook on no character: its lantern hangs at the
        //  carrier's place, as the rest of its frame reads.
        SocketAttachment: ({ children }: { children?: ReactNode }) => (
            <group>{children}</group>
        ),
        PointLight: ({
            ref,
        }: {
            ref?: Ref<InstanceType<typeof engine.PointLightObject>>;
        }) => <primitive ref={ref} object={new engine.PointLightObject()} />,
    };
});

const post = new Group().add(
    new Mesh(
        new BoxGeometry(0.29, 0.29, 0.29),
        new MeshBasicMaterial({ name: "lantern-glass" }),
    ),
);
const stone = new Group().add(
    new Mesh(new BoxGeometry(0.5, 0.4, 0.5), new MeshStandardMaterial()),
);
vi.mock("@react-three/fiber", async (importOriginal) =>
    (await import("@spawnite/testing/fiber")).fakeLoader(
        importOriginal,
        (_loader, url) => ({
            scene: String(url).includes("lantern-post") ? post : stone,
        }),
    ),
);

let unmount: (() => Promise<void>) | undefined;
afterEach(async () => {
    await unmount?.();
    unmount = undefined;
    visits.isOn = false;
    shares.length = 0;
});

//  Past the morning, so a first bell's column darkens its lamps.
const noon = 600;
const lanternRecords = createQuery(LanternTrait);
const sieges = createQuery(SiegeTrait);
const flat = { readHeightAt: () => 0 };

//  Six lanterns 30 m apart on the meadow, each with three sieges that put
//  nothing out: held, retreated and running.
const spots = [
    [-30, -15],
    [0, -15],
    [30, -15],
    [-30, 15],
    [0, 15],
    [30, 15],
] as const;
const standing = [SiegeStage.Held, SiegeStage.Retreat, SiegeStage.Wave];
//  A road post, an ember coal and a keeper carrying a pack lantern beside
//  the fourth lantern, where the first bell falls, so their lamp shares
//  move under its column.
const roadPost: RoadPostSite = { ...roadPosts[0], middle: { x: -24, z: 15 } };
const coalAt = [-34, 0, 15] as const;
const carrierAt = [-30, 0, 19] as const;

/** A siege record of `lantern` at its foot, as a page holds one, with
 *  `fields` over a standing night's. */
function spawnRecord(
    world: NightScene["world"],
    lantern: Entity,
    fields: Partial<SiegeRecord>,
) {
    const at = lantern.get(TransformTrait)?.position;
    return spawn(requireAuthority(world), {
        position: [at?.x ?? 0, 0, at?.z ?? 0],
        relevance: Relevance.Always,
        traits: [SiegeTrait({ lantern, night: 1, ...fields })],
    });
}

/** A frame callback at the default priority, mounted before every view as
 *  the engine's step is, that runs the write `step` holds inside the
 *  frame, as a page's step writes the siege it receives. */
function StepStandIn({ step }: { step: { write: (() => void) | null } }) {
    useFrame(() => {
        step.write?.();
        step.write = null;
    });
    return null;
}

/** Whether `lantern` is lit: a lost night leaves its light on. */
function isLitByScan(world: World, lantern: Entity) {
    return !!readLanternLight(world, lantern)?.isLit;
}

/** The entities holding `trait` that `advance` walks, as `visits` counts
 *  them: the siege records where left out. */
async function countVisits(
    advance: () => Promise<void> | void,
    trait: unknown = SiegeTrait,
) {
    visits.trait = trait;
    visits.count = 0;
    visits.isOn = true;
    try {
        await advance();
    } finally {
        visits.isOn = false;
    }
    return visits.count;
}

/** The six lanterns and their sieges at noon, and a view and a ring drawn
 *  for each, after the frames that commit the rings. */
async function openViews() {
    const night = await openNight({ second: noon, lanterns: spots });
    const world = night.world;
    const lanterns = world.query(lanternRecords);
    expect(lanterns).toHaveLength(spots.length);
    for (const lantern of lanterns)
        for (const stage of standing) spawnRecord(world, lantern, { stage });
    const coal = spawn(requireAuthority(world), {
        position: [...coalAt],
        traits: [EmberCoalTrait({ count: 1, expiresAtSeconds: 1e12 })],
    });
    const carrier = spawn(requireAuthority(world), {
        position: [...carrierAt],
    });
    const step: { write: (() => void) | null } = { write: null };
    const renderer = await create(
        <WorldProvider world={world}>
            <StepStandIn step={step} />
            {lanterns.map((lantern, index) => (
                <group key={`lantern-${index}`} name={`lantern-${index}`}>
                    <LanternView entity={lantern} />
                </group>
            ))}
            {spots.map(([x, z], index) => (
                <group key={`ring-${index}`} name={`ring-${index}`}>
                    <ClaimRing at={{ x, z }} surface={flat} />
                </group>
            ))}
            <EmberCoalView entity={coal} />
            <PackLantern entity={carrier} />
            <RoadPostYards sites={[roadPost]} readHeight={() => 0} />
        </WorldProvider>,
    );
    unmount = () => renderer.unmount();
    /** Whether each named group's flame shows, or its ring's pools glow. */
    const readShown = (name: string) => {
        const group = renderer.scene.find((node) => node.instance.name === name)
            .instance as Group;
        let shown: boolean | undefined;
        group.traverse((node) => {
            if (node.name === "flame") {
                shown = node.visible;
                node.traverseAncestors((parent) => {
                    shown &&= parent.visible;
                });
            }
            //  The ring's embers, which burn by day as its flame does; its
            //  pools follow the lamp's share.
            if (node instanceof InstancedMesh && node.name === "ringEmbers")
                shown = node.visible;
        });
        if (shown === undefined) throw new Error(`${name} draws nothing.`);
        return shown;
    };
    const advance = () => renderer.advanceFrames(1, 1 / 60);
    //  A frame reads which lantern stands at each ring's spot, React
    //  commits the rings, and a second frame writes their glow.
    await advance();
    await act(() => Promise.resolve());
    /** One frame: the entities holding `trait` it walked, the siege
     *  records where left out, and each view's and ring's answer. */
    const readFrame = async (trait?: unknown) => {
        shares.length = 0;
        const reads = await countVisits(advance, trait);
        await act(() => Promise.resolve());
        return {
            reads,
            views: lanterns.map((_, index) => [
                readShown(`lantern-${index}`),
                readShown(`ring-${index}`),
            ]),
            shares: [...shares],
        };
    };
    /** The frame's answers beside the scan's: each view's and ring's light,
     *  and each lamp share and clock beside its own walk's. */
    const expectScan = async () => {
        const frame = await readFrame();
        expect(frame.views).toEqual(
            lanterns.map((lantern) => {
                const isLit = isLitByScan(world, lantern);
                return [isLit, isLit];
            }),
        );
        //  A view and a ring a lantern, the coal, the post and the pack.
        expect(frame.shares.length).toBeGreaterThanOrEqual(
            2 * lanterns.length + 3,
        );
        for (const share of frame.shares) {
            expect(share.shared).toBe(share.walked);
            expect(share.sharedClocks).toEqual(share.walkedClocks);
        }
        return frame;
    };
    return {
        world,
        lanterns,
        advance,
        readFrame,
        expectScan,
        /** Runs `write` inside the next frame, before every view reads. */
        writeInFrame: (write: () => void) => {
            step.write = write;
        },
        /** Unmounts every view and ring, and keeps the canvas. */
        unmountViews: () =>
            renderer.update(
                <WorldProvider world={world}>
                    <StepStandIn step={step} />
                </WorldProvider>,
            ),
    };
}

/** The lamp share the frame read at `at`. */
function readShareAt(
    frame: { shares: readonly { x: number; z: number; shared: number }[] },
    at: { x: number; z: number } | undefined,
) {
    const share = frame.shares.find(
        (read) => read.x === at?.x && read.z === at?.z,
    );
    if (!share) throw new Error("No view read the lantern's lamp share.");
    return share.shared;
}

it("answers as a walk of every siege does on every frame, the frames a siege is lost, a first bell's column falls, and the lost siege goes among them", async () => {
    const { world, lanterns, expectScan, writeInFrame } = await openViews();
    const first = await expectScan();
    expect(first.views.flat().every(Boolean)).toBe(true);
    //  The fourth lantern's, the coal's, the post's and the pack's lamp
    //  share.
    const readShares = (frame: typeof first) =>
        [
            lanterns[3].get(TransformTrait)?.position,
            { x: coalAt[0], z: coalAt[2] },
            roadPost.middle,
            { x: carrierAt[0], z: carrierAt[2] },
        ].map((at) => readShareAt(frame, at));
    const noonShares = readShares(first);
    //  The running siege at the second lantern is lost in the frame's
    //  step, before any view reads.
    const running = world
        .query(sieges)
        .find(
            (siege) =>
                siege.get(SiegeTrait)?.lantern === lanterns[1] &&
                siege.get(SiegeTrait)?.stage === SiegeStage.Wave,
        );
    const record = running?.get(SiegeTrait);
    if (!running || !record) throw new Error("No running siege.");
    writeInFrame(() =>
        setTraitForTest(running, SiegeTrait, {
            ...record,
            stage: SiegeStage.Lost,
        }),
    );
    expect((await expectScan()).views[1]).toEqual([true, true]);
    //  A first bell rings at the fourth lantern in the frame's step,
    //  and its column comes in over its first seconds.
    writeInFrame(() =>
        spawnRecord(world, lanterns[3], {
            stage: SiegeStage.Ready,
            duskAtSeconds: readUnixSeconds(world),
        }),
    );
    expect((await expectScan()).views[1]).toEqual([true, true]);
    writeInFrame(() => setUnixSeconds(world, readUnixSeconds(world) + 6));
    const dusk = await expectScan();
    readShares(dusk).forEach((share, index) =>
        expect(share).toBeGreaterThan(noonShares[index]),
    );
    //  The day's step takes the lost siege away, and its lantern stays
    //  lit in the same frame.
    writeInFrame(() => destroy(requireAuthority(world), running));
    expect((await expectScan()).views.flat().every(Boolean)).toBe(true);
}, 30_000);

it("walks the siege records once a frame for every view and ring, where each used to walk them for itself", async () => {
    const { world, lanterns, readFrame } = await openViews();
    const records = world.query(sieges).length;
    expect(records).toBe(spots.length * standing.length);
    //  The walks each view and each ring ran a frame for its own
    //  lantern, counted as the frame is.
    const before = await countVisits(async () => {
        for (const lantern of [...lanterns, ...lanterns]) {
            const light = readLanternLight(world, lantern);
            if (!light) continue;
            readLampShareAt(world, light.position.x, light.position.z);
        }
    });
    const { reads: after } = await readFrame();
    console.info(
        `siege records a frame visits, ${lanterns.length} views and ${lanterns.length} rings over ${records} sieges: ${before} by a walk each, ${after} shared`,
    );
    expect(before).toBe(2 * lanterns.length * records);
    expect(after).toBe(records);
}, 30_000);

it("walks no siege record on a frame once every view and ring is gone", async () => {
    const { readFrame, advance, unmountViews } = await openViews();
    expect((await readFrame()).reads).toBeGreaterThan(0);
    await unmountViews();
    expect(await countVisits(advance)).toBe(0);
}, 30_000);
