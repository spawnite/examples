// @vitest-environment jsdom
import { useFrame, useThree } from "@react-three/fiber";
import { act, create } from "@react-three/test-renderer";
import {
    DayClockTrait,
    readyRendererForTest,
    WorldProvider,
    type EntityViewProps,
    type ModelViewProps,
} from "@spawnite/engine";
import { PieceTrait } from "@spawnite/engine/building";
import {
    addTrait,
    createGroundSurface,
    definePlugin,
    defineSystem,
    DevWorldTrait,
    Phase,
    GroundTrait,
    removeTrait,
    requireAuthority,
    setTrait,
    spawn,
    stepWorld,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import {
    it,
    setUnixSeconds,
    type CreateTestWorldResult,
} from "@spawnite/engine/testing";
import { type ReactNode, useMemo } from "react";
import {
    BoxGeometry,
    Group,
    InstancedMesh,
    Mesh,
    MeshStandardMaterial,
    Vector3,
    Vector4,
} from "three";
import { expect, vi } from "vitest";
import { game } from "../../src/game";
import {
    HomeFadeTrait,
    homeFadeAfterSeconds,
    homeFadeSeconds,
} from "../../src/home/fade";
import { fadeKey } from "../../src/home/fadeLook";
import {
    areRowDrawsWarm,
    readListedRowWarmKeys,
    resetRowWarmStateForTest,
} from "../../src/home/HomeFadeDraw";
import { TownFootings } from "../../src/home/GroundFoot";
import {
    HomeFadePieces,
    loadFadeDraw,
    PieceSweepState,
    readDrawnPieceSweep,
    StaleRowExchangeForTest,
    WarmFadeTwins,
    withHomeFade,
} from "../../src/home/HomeFadeViews";
import { homeBuilding, homePieces } from "../../src/home/kit";
import { readRowDrawWarmKey } from "../../src/home/pieceDraws";
import { Facing, HomePiece } from "../../src/home/pieces";
import { TableTier } from "../../src/home/table";
import { HomeHeldTrait, TableTierTrait } from "../../src/home/traits";
import { LanternPieceTrait } from "../../src/lantern/save";
import { HomeStoreyFills } from "../../src/home/StoreyFills";
import forestEdgeMap from "../../src/maps/forest-edge.json";
import { readCycleHour } from "../../src/night/clock";
import { noonSecond } from "../../src/scenes/forestLooks";
import { heightfieldMapSchema } from "@spawnite/schema";
import "../../src/models";

//  ZERO mocks on `@spawnite/engine/building`, so real `<BuildingView>`, real
//  `<PieceRows>`, real `planPieceRow` / `drainPieceRows`, real
//  `<PieceDrawsView>`, and real `<HoldExchange>` run end to end.
const probeEnv = vi.hoisted(() => {
    return {
        rowsByEntity: new Map<
            Entity,
            Map<string, { model: string; visible: boolean }>
        >(),
        /** Models whose row groups report `canDraw() === false` (unattached). */
        unattachedRowModels: new Set<string>(),
        /** Model names held back from `<ModelView>` so they stay cold in `WarmRowDraws`. */
        blockedModels: new Set<string>(),
        /** Source materials created by mocked `<ModelView>`. */
        sourceMaterials: new Map<string, MeshStandardMaterial>(),
        /** The context a test's `UnderGate` provides: a model read routed
         *  to a closed gate suspends until the test opens it. */
        gateContext: null as
            import("react").Context<LoadGateRoute | null> | null,
        /** Each mounted `<PointLight>`'s handle, as the storey fill writes it. */
        lights: [] as { intensity: number }[],
        /** The sun's direction `useLookDaylight` answers, where a probe sets one. */
        sunDirection: null as import("three").Vector3 | null,
    };
});

/** A pending model load the test settles by hand. */
interface LoadGate {
    isOpen: boolean;
    promise: Promise<void>;
    open: () => void;
    /** Each model list that suspended on this gate while it was closed. */
    reached: Set<string>;
}

/** The gate a model read waits on, by the model list it asks for. */
type LoadGateRoute = (asked: string) => LoadGate | null;

vi.mock("@spawnite/engine", async (importOriginal) => {
    const engine = await importOriginal<typeof import("@spawnite/engine")>();
    const {
        BoxGeometry: ThreeBox,
        Group: ThreeGroup,
        Mesh: ThreeMesh,
        MeshStandardMaterial: ThreeMat,
    } = await import("three");
    const box = new ThreeBox();
    const readSourceMat = (name: string) => {
        let mat = probeEnv.sourceMaterials.get(name);
        if (!mat) {
            mat = Object.assign(new ThreeMat(), { name });
            probeEnv.sourceMaterials.set(name, mat);
        }
        return mat;
    };
    let nextGroupId = 1;
    const react = await import("react");
    const { Object3D: ThreeObject3D } = await import("three");
    const LoadGateContext = react.createContext<LoadGateRoute | null>(null);
    probeEnv.gateContext = LoadGateContext;
    return {
        ...engine,
        //  The rows' warm copies load no model file in jsdom.
        InstancedModel: () => null,
        InCanvas: ({ children }: { children?: ReactNode }) => children,
        useLoadingHold: () => undefined,
        useLookDaylight: (
            ...args: Parameters<typeof engine.useLookDaylight>
        ): ReturnType<typeof engine.useLookDaylight> => {
            const daylight = engine.useLookDaylight(...args);
            return probeEnv.sunDirection
                ? { ...daylight, sunDirection: probeEnv.sunDirection }
                : daylight;
        },
        PointLight: ({
            intensity = 1,
            position,
            ref,
        }: import("@spawnite/engine").PointLightProps) => {
            const handle = react.useMemo(
                () =>
                    Object.assign(new ThreeObject3D(), {
                        intensity,
                        distance: 0,
                    }),
                [],
            );
            react.useEffect(() => {
                probeEnv.lights.push(handle);
                return () => {
                    const at = probeEnv.lights.indexOf(handle);
                    if (at >= 0) probeEnv.lights.splice(at, 1);
                };
            }, [handle]);
            react.useImperativeHandle(
                ref,
                () =>
                    handle as unknown as import("@spawnite/engine").PointLightObject,
            );
            return <primitive object={handle} position={position} />;
        },
        createModelInstances: (
            ...args: Parameters<typeof engine.createModelInstances>
        ): ReturnType<typeof engine.createModelInstances> => {
            const real = engine.createModelInstances(...args);
            const model = String(args[1]);
            const groupId = nextGroupId++;
            const handleToEntity = new Map<unknown, Entity>();
            return {
                ...real,
                canDraw: () => !probeEnv.unattachedRowModels.has(model),
                add: (matrix, options) => {
                    const res = real.add(matrix, options);
                    if (res.ok && options?.entity) {
                        const key = `${groupId}:${String(res.handle)}`;
                        handleToEntity.set(res.handle, options.entity);
                        let map = probeEnv.rowsByEntity.get(options.entity);
                        if (!map) {
                            map = new Map();
                            probeEnv.rowsByEntity.set(options.entity, map);
                        }
                        map.set(key, {
                            model,
                            visible: options.isVisible ?? true,
                        });
                    }
                    return res;
                },
                setVisible: (handle, isVisible) => {
                    const res = real.setVisible(handle, isVisible);
                    const entity = handleToEntity.get(handle);
                    const entry = entity
                        ? probeEnv.rowsByEntity
                              .get(entity)
                              ?.get(`${groupId}:${String(handle)}`)
                        : undefined;
                    if (entry) entry.visible = isVisible;
                    return res;
                },
                remove: (handle) => {
                    const res = real.remove(handle);
                    const entity = handleToEntity.get(handle);
                    if (entity) {
                        probeEnv.rowsByEntity
                            .get(entity)
                            ?.delete(`${groupId}:${String(handle)}`);
                        handleToEntity.delete(handle);
                    }
                    return res;
                },
                dispose: () => {
                    real.dispose();
                    for (const [handle, entity] of handleToEntity) {
                        probeEnv.rowsByEntity
                            .get(entity)
                            ?.delete(`${groupId}:${String(handle)}`);
                    }
                    handleToEntity.clear();
                },
            };
        },
        useModel: Object.assign(
            (urls: unknown) => {
                //  A real Suspense wait: `<PieceDrawsView>`'s boundary holds
                //  its meshes and its hold back until the gate opens.
                const asked = JSON.stringify(urls);
                const gate = react.use(LoadGateContext)?.(asked) ?? null;
                if (gate && !gate.isOpen) {
                    gate.reached.add(asked);
                    react.use(gate.promise);
                }
                const scene = new ThreeGroup();
                scene.add(new ThreeMesh(box, readSourceMat(asked)));
                return { scene, animations: [] };
            },
            { preload: () => undefined },
        ),
        ModelView: ({ name, material }: ModelViewProps) => {
            if (probeEnv.blockedModels.has(name)) return null;
            const source = readSourceMat(name);
            const worn =
                typeof material === "function"
                    ? material(source)
                    : (material ?? source);
            return <mesh name={name} geometry={box} material={worn} />;
        },
    };
});

await loadFadeDraw();

if (!homeBuilding.component) {
    throw new Error("homeBuilding.component is required for real probes");
}
const BuildingView = homeBuilding.component;

function ClockDriver({
    stepRef,
}: {
    stepRef: { current: (() => void) | null };
}) {
    const { clock } = useThree();
    stepRef.current = () => {
        clock.elapsedTime += 1 / 60;
    };
    return null;
}

async function advanceClock(
    renderer: Awaited<ReturnType<typeof create>>,
    stepRef: { current: (() => void) | null },
    frames: number,
) {
    for (let i = 0; i < frames; i++) {
        stepRef.current?.();
        await act(async () => {
            await renderer.advanceFrames(1, 1e-4);
        });
    }
}

function readDrawableRowModels(entity: Entity): string[] {
    const map = probeEnv.rowsByEntity.get(entity);
    if (!map) return [];
    const out: string[] = [];
    for (const entry of map.values()) {
        if (entry.visible && !probeEnv.unattachedRowModels.has(entry.model)) {
            out.push(entry.model);
        }
    }
    return out.sort();
}

function isObjectVisible(obj: { visible: boolean; parent: unknown }): boolean {
    let cur: { visible: boolean; parent: unknown } | null = obj;
    while (cur) {
        if (!cur.visible) return false;
        cur =
            (cur.parent as { visible: boolean; parent: unknown } | null) ??
            null;
    }
    return true;
}

function hasAncestorNamed(obj: { parent: unknown }, name: string): boolean {
    let cur = obj.parent as { name?: string; parent?: unknown } | null;
    while (cur) {
        if (cur.name === name) return true;
        cur =
            (cur.parent as { name?: string; parent?: unknown } | null) ?? null;
    }
    return false;
}

interface MeshSample {
    readonly name: string;
    readonly fadeZ: number | null;
}

interface FrameSample {
    readonly drawableRows: readonly string[];
    readonly exchangeMeshes: readonly MeshSample[];
    readonly frozenMeshes: readonly MeshSample[];
    readonly livePlainVisible: boolean;
    readonly liveTwinVisible: boolean;
    readonly footingSweepingCount: number;
    readonly footingTimberBatchCount: number;
    readonly committedSweep: PieceSweepState | null;
}

function sampleEntityInScene(
    world: World,
    root: Group,
    entity: Entity,
    modelPrefix: string,
    liveMeshName?: string,
): FrameSample {
    const exchangeMeshes: MeshSample[] = [];
    const frozenMeshes: MeshSample[] = [];
    let livePlainVisible = false;
    let liveTwinVisible = false;
    let footingSweepingCount = 0;
    let footingTimberBatchCount = 0;
    root.traverse((obj) => {
        if (obj.name === "home-footing-sweeps") {
            footingSweepingCount = obj.children.filter((c) => c.visible).length;
        }
        if (
            obj.name === "home-footing-timber" &&
            obj instanceof InstancedMesh
        ) {
            footingTimberBatchCount = obj.count;
        }
        if (!(obj instanceof Mesh) || !isObjectVisible(obj)) return;
        if (liveMeshName && obj.name === liveMeshName) {
            livePlainVisible = true;
            return;
        }
        if (obj.userData.homeFadeTwin) {
            liveTwinVisible = true;
            return;
        }
        if (!obj.name.startsWith(modelPrefix)) return;
        const vec = obj.userData[fadeKey] as Vector4 | undefined;
        const sample: MeshSample = {
            name: obj.name,
            fadeZ: vec ? vec.z : null,
        };
        if (hasAncestorNamed(obj, "home-fade-frozen")) {
            frozenMeshes.push(sample);
        } else {
            exchangeMeshes.push(sample);
        }
    });
    return {
        drawableRows: readDrawableRowModels(entity),
        exchangeMeshes,
        frozenMeshes,
        livePlainVisible,
        liveTwinVisible,
        footingSweepingCount,
        footingTimberBatchCount,
        committedSweep: readDrawnPieceSweep(world, entity)?.state ?? null,
    };
}

function countWholeBodies(sample: FrameSample): number {
    const wholeExchanges = sample.exchangeMeshes.filter(
        (m) => m.fadeZ !== null && m.fadeZ <= -1e3,
    ).length;
    const wholeFrozen = sample.frozenMeshes.filter(
        (m) => m.fadeZ !== null && m.fadeZ <= -1e3,
    ).length;
    return sample.drawableRows.length + wholeExchanges + wholeFrozen;
}

function countAllBodies(sample: FrameSample): number {
    return (
        sample.drawableRows.length +
        sample.exchangeMeshes.length +
        sample.frozenMeshes.length
    );
}

/** Mounted LAST inside the canvas so its priority-0 `useFrame` runs AFTER
 *  `HomeFadePieces`, `PieceRows` drain, and `PieceMeshes`, and BEFORE React
 *  flushes any microtask scheduled during the frame. */
function FrameProbe({
    world,
    entity,
    modelPrefix,
    liveMeshName,
    log,
}: {
    world: World;
    entity: Entity;
    modelPrefix: string;
    liveMeshName?: string;
    log: FrameSample[];
}) {
    const { scene } = useThree();
    useFrame(() => {
        log.push(
            sampleEntityInScene(
                world,
                scene as unknown as Group,
                entity,
                modelPrefix,
                liveMeshName,
            ),
        );
    });
    return null;
}

it("Probe A: gradual exit and long-frame exit from a mounted exchange keep one whole body, live parts, footings, and committed read in agreement in frame N and frame N+1", async ({
    createTestWorld,
}) => {
    await readyRendererForTest();
    resetRowWarmStateForTest();
    probeEnv.rowsByEntity.clear();
    probeEnv.unattachedRowModels.clear();
    probeEnv.blockedModels.clear();
    probeEnv.blockedModels.add("home-crafting-table-3");

    const made = createTestWorld({ plugins: game.plugins });
    const writer = requireAuthority(made.world);
    //  Flat ground at y = -0.5 so the Gate at y = 0 grows a real timber footing
    //  that swaps between `home-footing-timber` and `home-footing-sweeps`.
    const flatGround = createGroundSurface();
    const groundEntity = spawn(writer, { position: [0, 0, 0] });
    addTrait(writer, groundEntity, GroundTrait, {
        surface: Object.freeze({
            ...flatGround,
            width: 400,
            depth: 400,
            isGroundAt: () => true,
            readHeightAt: () => -0.5,
        }),
    });
    const startUnix = 12_000;
    const lantern = spawn(writer, { position: [0, 0, 0] });
    const gate = spawn(writer, homePieces[HomePiece.Gate], {
        position: [10, 0, 0],
        traits: [
            LanternPieceTrait({ lantern }),
            PieceTrait({
                piece: HomePiece.Gate,
                x: 5,
                y: 0,
                z: 0,
                quarterTurns: 0,
                variant: Facing.Wood,
                placedBy: "ada",
                isStored: false,
                storedBy: "",
            }),
        ],
    });
    const sweep = spawn(writer, {
        traits: [
            HomeFadeTrait({
                siege: null,
                lantern,
                x: 0,
                y: 0,
                z: 0,
                radius: 20,
                outAtSeconds: startUnix,
                backAtSeconds: -1,
                backForSeconds: homeFadeSeconds,
            }),
        ],
    });
    const leafGeo = new BoxGeometry(0.1, 2.2, 1.2);
    const leafMat = Object.assign(new MeshStandardMaterial(), {
        name: "home-gate-leaf",
    });
    function MockGateLive({ entity }: EntityViewProps) {
        void entity;
        return (
            <group position={[10, 0, 0]}>
                <mesh
                    name="gate-live-leaf"
                    geometry={leafGeo}
                    material={leafMat}
                    position={[0, 1.1, 0]}
                />
            </group>
        );
    }
    const FadingGateLive = withHomeFade(MockGateLive);

    //  Start mid-sweep (`edge ~ 10 m`). Mount BuildingView BEFORE HomeFadePieces
    //  so frame order relies on callback priority, not registration luck.
    setUnixSeconds(
        made.world,
        startUnix + homeFadeAfterSeconds + homeFadeSeconds * 0.5,
    );
    const stepRef: { current: (() => void) | null } = { current: null };
    const log: FrameSample[] = [];
    const renderer = await create(
        <WorldProvider world={made.world}>
            <ClockDriver stepRef={stepRef} />
            <BuildingView />
            <WarmFadeTwins />
            <HomeFadePieces />
            <TownFootings />
            <FadingGateLive entity={gate} />
            <FrameProbe
                world={made.world}
                entity={gate}
                modelPrefix="home-gate-posts"
                liveMeshName="gate-live-leaf"
                log={log}
            />
        </WorldProvider>,
    );
    await advanceClock(renderer, stepRef, 7);

    //  Confirm exchange, live leaf, AND footing are all actively dissolving at ~10 m.
    const activeSample = log[log.length - 1];
    expect(activeSample?.committedSweep).toBe(PieceSweepState.Sweeping);
    expect(activeSample?.drawableRows).toEqual([]);
    expect(activeSample?.exchangeMeshes).toHaveLength(1);
    expect(activeSample?.exchangeMeshes[0]?.fadeZ).toBeCloseTo(10, 0);
    expect(activeSample?.liveTwinVisible).toBe(true);
    expect(activeSample?.footingSweepingCount).toBeGreaterThan(0);
    expect(activeSample?.footingTimberBatchCount).toBe(0);

    //  Leg A1: Gradual exit via retreat past Whole.
    const backStart = startUnix + homeFadeAfterSeconds + homeFadeSeconds + 1;
    await act(async () => {
        setTrait(writer, sweep, HomeFadeTrait, {
            backAtSeconds: backStart,
            backForSeconds: homeFadeSeconds,
        });
    });
    setUnixSeconds(made.world, backStart + homeFadeSeconds * 0.55);
    await advanceClock(renderer, stepRef, 1);

    log.length = 0;
    setUnixSeconds(made.world, backStart + homeFadeSeconds + 1);
    await advanceClock(renderer, stepRef, 2);

    //  Frame N (before React flushes exchange unmount): MUST show one WHOLE
    //  body (exchange stamped whole with fadeZ <= -1e3), live leaf plain,
    //  footings back in the static batch, and committedSweep Whole.
    const gradN = log[0];
    const gradN1 = log[1];
    expect(gradN?.committedSweep).toBe(PieceSweepState.Whole);
    expect(gradN?.livePlainVisible).toBe(true);
    expect(gradN?.liveTwinVisible).toBe(false);
    expect(gradN?.footingSweepingCount).toBe(0);
    expect(gradN?.footingTimberBatchCount).toBeGreaterThan(0);
    expect(countAllBodies(gradN)).toBe(1);
    expect(countWholeBodies(gradN)).toBe(1);

    //  Frame N+1 (after unmount released HoldExchange): real building row stands.
    expect(gradN1?.committedSweep).toBe(PieceSweepState.Whole);
    expect(gradN1?.drawableRows).toEqual(["home-gate-posts"]);
    expect(gradN1?.exchangeMeshes).toEqual([]);
    expect(gradN1?.livePlainVisible).toBe(true);
    expect(gradN1?.footingSweepingCount).toBe(0);
    expect(gradN1?.footingTimberBatchCount).toBeGreaterThan(0);
    expect(countAllBodies(gradN1)).toBe(1);
    expect(countWholeBodies(gradN1)).toBe(1);

    //  Leg A2: Long-frame jump straight from mid-sweep (~10 m) to daylight!
    const sweep2Start = startUnix + 200;
    await act(async () => {
        setTrait(writer, sweep, HomeFadeTrait, {
            outAtSeconds: sweep2Start,
            backAtSeconds: -1,
            backForSeconds: homeFadeSeconds,
        });
    });
    setUnixSeconds(
        made.world,
        sweep2Start + homeFadeAfterSeconds + homeFadeSeconds * 0.5,
    );
    await advanceClock(renderer, stepRef, 2);
    expect(log[log.length - 1]?.exchangeMeshes[0]?.fadeZ).toBeCloseTo(10, 0);
    expect(log[log.length - 1]?.footingSweepingCount).toBeGreaterThan(0);

    //  Jump straight to daylight in ONE frame.
    log.length = 0;
    await act(async () => {
        setTrait(writer, sweep, HomeFadeTrait, {
            backAtSeconds: sweep2Start + homeFadeAfterSeconds + homeFadeSeconds,
            backForSeconds: 1,
        });
    });
    setUnixSeconds(
        made.world,
        sweep2Start + homeFadeAfterSeconds + homeFadeSeconds + 30,
    );
    await advanceClock(renderer, stepRef, 2);

    const jumpN = log[0];
    const jumpN1 = log[1];
    expect(jumpN?.committedSweep).toBe(PieceSweepState.Whole);
    expect(jumpN?.livePlainVisible).toBe(true);
    expect(jumpN?.liveTwinVisible).toBe(false);
    expect(jumpN?.footingSweepingCount).toBe(0);
    expect(jumpN?.footingTimberBatchCount).toBeGreaterThan(0);
    expect(countAllBodies(jumpN)).toBe(1);
    expect(countWholeBodies(jumpN)).toBe(1);

    expect(jumpN1?.committedSweep).toBe(PieceSweepState.Whole);
    expect(jumpN1?.drawableRows).toEqual(["home-gate-posts"]);
    expect(jumpN1?.exchangeMeshes).toEqual([]);
    expect(jumpN1?.footingSweepingCount).toBe(0);
    expect(jumpN1?.footingTimberBatchCount).toBeGreaterThan(0);
    expect(countAllBodies(jumpN1)).toBe(1);
    expect(countWholeBodies(jumpN1)).toBe(1);

    await act(() => renderer.unmount());
});

it("Probe B & C: long-frame exit from a frozen clone with unattached replacement row group (both without and with a pending row change) keeps one whole body in every frame through attachment", async ({
    createTestWorld,
}) => {
    await readyRendererForTest();

    const runFrozenExit = async (withPendingRowChange: boolean) => {
        resetRowWarmStateForTest();
        probeEnv.rowsByEntity.clear();
        probeEnv.unattachedRowModels.clear();
        probeEnv.blockedModels.clear();
        //  Keep Tier III cold (unwarmed) AND its row group unattached!
        probeEnv.blockedModels.add("home-crafting-table-3");
        probeEnv.unattachedRowModels.add("home-crafting-table-3");

        const made = createTestWorld({ plugins: game.plugins });
        const writer = requireAuthority(made.world);
        const startUnix = 14_000;
        const lantern = spawn(writer, { position: [0, 0, 0] });
        const table = spawn(writer, homePieces[HomePiece.CraftingTable], {
            position: [10, 0, 0],
            traits: [
                LanternPieceTrait({ lantern }),
                PieceTrait({
                    piece: HomePiece.CraftingTable,
                    x: 5,
                    y: 0,
                    z: 0,
                    quarterTurns: 0,
                    variant: Facing.Wood,
                    placedBy: "ada",
                    isStored: false,
                    storedBy: "",
                }),
                TableTierTrait({ tier: TableTier.Two }),
            ],
        });
        const sweep = spawn(writer, {
            traits: [
                HomeFadeTrait({
                    siege: null,
                    lantern,
                    x: 0,
                    y: 0,
                    z: 0,
                    radius: 20,
                    outAtSeconds: startUnix,
                    backAtSeconds: -1,
                    backForSeconds: homeFadeSeconds,
                }),
            ],
        });
        //  Start before sweep edge reaches table so old Tier II row attaches & draws.
        setUnixSeconds(made.world, startUnix);

        const stepRef: { current: (() => void) | null } = { current: null };
        const log: FrameSample[] = [];
        const renderer = await create(
            <WorldProvider world={made.world}>
                <ClockDriver stepRef={stepRef} />
                <BuildingView />
                <WarmFadeTwins />
                <HomeFadePieces />
                <FrameProbe
                    world={made.world}
                    entity={table}
                    modelPrefix="home-crafting-table"
                    log={log}
                />
            </WorldProvider>,
        );

        //  Wait for Tier II row to stand whole and warm Tier II dissolve twin.
        await advanceClock(renderer, stepRef, 7);
        expect(log[log.length - 1]?.drawableRows).toEqual([
            "home-crafting-table-2",
        ]);
        expect(
            areRowDrawsWarm([
                {
                    key: readRowDrawWarmKey("home-crafting-table-2"),
                    model: "home-crafting-table-2",
                    castShadow: true,
                },
            ]),
        ).toBe(true);
        expect(
            readListedRowWarmKeys().has(
                readRowDrawWarmKey("home-crafting-table-3"),
            ),
        ).toBe(false);

        //  Move sweep edge onto table (~10 m): Tier II exchange mounts.
        setUnixSeconds(
            made.world,
            startUnix + homeFadeAfterSeconds + homeFadeSeconds * 0.5,
        );
        await advanceClock(renderer, stepRef, 2);
        expect(log[log.length - 1]?.exchangeMeshes).toHaveLength(1);
        expect(log[log.length - 1]?.exchangeMeshes[0]?.name).toBe(
            "home-crafting-table-2",
        );

        //  Switch TableTierTrait to cold Tier III (whose row group is ALSO
        //  unattached!): Tier II freezes into FrozenClone, hide is held, and
        //  drain runs PieceRowPlan.Keep retaining old Tier II row copy.
        await act(async () => {
            setTrait(writer, table, TableTierTrait, { tier: TableTier.Three });
        });
        await advanceClock(renderer, stepRef, 1);
        expect(log[log.length - 1]?.frozenMeshes).toHaveLength(1);
        expect(log[log.length - 1]?.drawableRows).toEqual([]);

        //  Now prepare LONG-FRAME EXIT to Whole while Tier III row group is
        //  STILL unattached! In Probe C, also queue a pending row change on
        //  `table` in the exact same tick before Frame N runs!
        log.length = 0;
        await act(async () => {
            if (withPendingRowChange) {
                setTrait(writer, table, PieceTrait, { quarterTurns: 1 });
            }
            setTrait(writer, sweep, HomeFadeTrait, {
                backAtSeconds:
                    startUnix + homeFadeAfterSeconds + homeFadeSeconds,
                backForSeconds: 1,
            });
        });
        setUnixSeconds(
            made.world,
            startUnix + homeFadeAfterSeconds + homeFadeSeconds + 30,
        );

        //  Frame N (drop frame) and Frame N+1 (post-commit drain frame):
        await advanceClock(renderer, stepRef, 2);
        const frameN = log[0];
        const frameN1 = log[1];
        expect(frameN?.committedSweep).toBe(PieceSweepState.Whole);
        expect(frameN?.frozenMeshes).toEqual([]);
        expect(countAllBodies(frameN)).toBe(1);
        expect(countWholeBodies(frameN)).toBe(1);
        expect(frameN?.drawableRows).toEqual(["home-crafting-table-2"]);

        expect(frameN1?.committedSweep).toBe(PieceSweepState.Whole);
        expect(countAllBodies(frameN1)).toBe(1);
        expect(countWholeBodies(frameN1)).toBe(1);
        expect(frameN1?.drawableRows).toEqual(["home-crafting-table-2"]);

        //  Now attach the replacement row group (`home-crafting-table-3`)!
        //  Frame M and Frame M+1 swap cleanly to Tier III with 1 whole body.
        probeEnv.unattachedRowModels.delete("home-crafting-table-3");
        await advanceClock(renderer, stepRef, 2);
        const frameM = log[2];
        const frameM1 = log[3];
        expect(countAllBodies(frameM)).toBe(1);
        expect(countWholeBodies(frameM)).toBe(1);
        expect(frameM?.drawableRows).toEqual(["home-crafting-table-3"]);
        expect(countAllBodies(frameM1)).toBe(1);
        expect(frameM1?.drawableRows).toEqual(["home-crafting-table-3"]);

        await act(() => renderer.unmount());
    };

    //  Probe B: long-frame exit from FrozenClone, no pending row change.
    await runFrozenExit(false);
    //  Probe C: long-frame exit from FrozenClone WITH pending row change.
    await runFrozenExit(true);
});

it("Probe D: stale generation mounted directly in Rows, FrozenClone, and Hidden states produces no blank frame, no doubled body, and no leaked hold after unmount", async ({
    createTestWorld,
}) => {
    await readyRendererForTest();
    resetRowWarmStateForTest();
    probeEnv.rowsByEntity.clear();
    probeEnv.unattachedRowModels.clear();
    probeEnv.blockedModels.clear();
    probeEnv.blockedModels.add("home-crafting-table-3");

    const made = createTestWorld({ plugins: game.plugins });
    const writer = requireAuthority(made.world);
    const startUnix = 16_000;
    const lantern = spawn(writer, { position: [0, 0, 0] });
    const table = spawn(writer, homePieces[HomePiece.CraftingTable], {
        position: [10, 0, 0],
        traits: [
            LanternPieceTrait({ lantern }),
            PieceTrait({
                piece: HomePiece.CraftingTable,
                x: 5,
                y: 0,
                z: 0,
                quarterTurns: 0,
                variant: Facing.Wood,
                placedBy: "ada",
                isStored: false,
                storedBy: "",
            }),
            TableTierTrait({ tier: TableTier.Two }),
        ],
    });
    const sweep = spawn(writer, {
        traits: [
            HomeFadeTrait({
                siege: null,
                lantern,
                x: 0,
                y: 0,
                z: 0,
                radius: 20,
                outAtSeconds: startUnix,
                backAtSeconds: -1,
                backForSeconds: homeFadeSeconds,
            }),
        ],
    });
    setUnixSeconds(made.world, startUnix);

    const stepRef: { current: (() => void) | null } = { current: null };
    const log: FrameSample[] = [];
    const renderTree = (staleGen: number | null) => (
        <WorldProvider world={made.world}>
            <ClockDriver stepRef={stepRef} />
            <BuildingView />
            <WarmFadeTwins />
            <HomeFadePieces />
            {staleGen !== null ? (
                <StaleRowExchangeForTest entity={table} generation={staleGen} />
            ) : null}
            <FrameProbe
                world={made.world}
                entity={table}
                modelPrefix="home-crafting-table"
                log={log}
            />
        </WorldProvider>
    );
    const renderer = await create(renderTree(null));
    await advanceClock(renderer, stepRef, 7);

    //  1. Rows state (Whole): mount stale generation 999 directly!
    //     HoldExchange hides rows, stale exchange draws WHOLE (fadeZ <= -1e3):
    //     exactly 1 whole body (no blank, no doubled). Unmount -> rows return!
    log.length = 0;
    await act(async () => {
        await renderer.update(renderTree(999));
    });
    await advanceClock(renderer, stepRef, 1);
    const inRows = log[log.length - 1];
    expect(inRows?.committedSweep).toBe(PieceSweepState.Whole);
    expect(countAllBodies(inRows)).toBe(1);
    expect(countWholeBodies(inRows)).toBe(1);

    await act(async () => {
        await renderer.update(renderTree(null));
    });
    await advanceClock(renderer, stepRef, 1);
    const afterRowsUnmount = log[log.length - 1];
    expect(afterRowsUnmount?.drawableRows).toEqual(["home-crafting-table-2"]);
    expect(afterRowsUnmount?.exchangeMeshes).toEqual([]);

    //  2. FrozenClone state (Sweeping, hide held): enter Sweeping -> cold Tier III
    //     so FrozenClone stands, then mount stale generation 998 directly!
    //     Hide wins over stale exchange -> ONLY FrozenClone visible (1 body, no doubled).
    setUnixSeconds(
        made.world,
        startUnix + homeFadeAfterSeconds + homeFadeSeconds * 0.5,
    );
    await advanceClock(renderer, stepRef, 2);
    await act(async () => {
        setTrait(writer, table, TableTierTrait, { tier: TableTier.Three });
    });
    await advanceClock(renderer, stepRef, 1);
    expect(log[log.length - 1]?.frozenMeshes).toHaveLength(1);

    log.length = 0;
    await act(async () => {
        await renderer.update(renderTree(998));
    });
    await advanceClock(renderer, stepRef, 1);
    const inFrozen = log[log.length - 1];
    expect(inFrozen?.committedSweep).toBe(PieceSweepState.Sweeping);
    expect(inFrozen?.frozenMeshes).toHaveLength(1);
    expect(inFrozen?.exchangeMeshes).toEqual([]);
    expect(inFrozen?.drawableRows).toEqual([]);
    expect(countAllBodies(inFrozen)).toBe(1);

    await act(async () => {
        await renderer.update(renderTree(null));
    });
    await advanceClock(renderer, stepRef, 1);
    expect(log[log.length - 1]?.frozenMeshes).toHaveLength(1);

    //  3. Hidden state (HomeHeldTrait / Gone, hide held): mount stale generation 997!
    //     0 visible bodies while held, and after unmount + release Whole returns cleanly!
    await act(async () => {
        addTrait(writer, table, HomeHeldTrait, {});
    });
    await advanceClock(renderer, stepRef, 1);
    log.length = 0;
    await act(async () => {
        await renderer.update(renderTree(997));
    });
    await advanceClock(renderer, stepRef, 1);
    const inHidden = log[log.length - 1];
    expect(inHidden?.committedSweep).toBe(PieceSweepState.Gone);
    expect(countAllBodies(inHidden)).toBe(0);

    await act(async () => {
        await renderer.update(renderTree(null));
    });
    await act(async () => {
        removeTrait(writer, table, HomeHeldTrait);
        setTrait(writer, sweep, HomeFadeTrait, {
            backAtSeconds: startUnix + homeFadeAfterSeconds + homeFadeSeconds,
            backForSeconds: 1,
        });
    });
    setUnixSeconds(
        made.world,
        startUnix + homeFadeAfterSeconds + homeFadeSeconds + 30,
    );
    await advanceClock(renderer, stepRef, 2);
    const afterHiddenRelease = log[log.length - 1];
    expect(afterHiddenRelease?.committedSweep).toBe(PieceSweepState.Whole);
    expect(afterHiddenRelease?.drawableRows).toEqual(["home-crafting-table-3"]);
    expect(countAllBodies(afterHiddenRelease)).toBe(1);

    await act(() => renderer.unmount());
});

//  Ceiling: when a piece's old copies never drew and its new row group has
//  not attached, an exit to whole draws the piece as nothing until that
//  group attaches, as a views-arm piece draws nothing while a changed model
//  loads. The game cannot read whether a piece's replacement rows can draw;
//  an engine call that hands a piece back to its rows only once a complete
//  row body can draw would close it. Until then the probe holds what must
//  hold: never two bodies, and one whole body with no hold from the attach.
it("Probe G: a long-frame exit from a frozen clone while neither row group can draw never doubles the body, and stands one whole body with no hold once a group attaches", async ({
    createTestWorld,
}) => {
    await readyRendererForTest();
    resetRowWarmStateForTest();
    probeEnv.rowsByEntity.clear();
    probeEnv.unattachedRowModels.clear();
    probeEnv.blockedModels.clear();
    probeEnv.blockedModels.add("home-crafting-table-3");
    //  Neither tier's row group draws: the Tier II rows never stood, as for
    //  a piece held through the night's first frames.
    probeEnv.unattachedRowModels.add("home-crafting-table-2");
    probeEnv.unattachedRowModels.add("home-crafting-table-3");

    const made = createTestWorld({ plugins: game.plugins });
    const writer = requireAuthority(made.world);
    const startUnix = 18_000;
    const lantern = spawn(writer, { position: [0, 0, 0] });
    const table = spawn(writer, homePieces[HomePiece.CraftingTable], {
        position: [10, 0, 0],
        traits: [
            LanternPieceTrait({ lantern }),
            PieceTrait({
                piece: HomePiece.CraftingTable,
                x: 5,
                y: 0,
                z: 0,
                quarterTurns: 0,
                variant: Facing.Wood,
                placedBy: "ada",
                isStored: false,
                storedBy: "",
            }),
            TableTierTrait({ tier: TableTier.Two }),
        ],
    });
    const sweep = spawn(writer, {
        traits: [
            HomeFadeTrait({
                siege: null,
                lantern,
                x: 0,
                y: 0,
                z: 0,
                radius: 20,
                outAtSeconds: startUnix,
                backAtSeconds: -1,
                backForSeconds: homeFadeSeconds,
            }),
        ],
    });
    setUnixSeconds(made.world, startUnix);
    const stepRef: { current: (() => void) | null } = { current: null };
    const log: FrameSample[] = [];
    const renderer = await create(
        <WorldProvider world={made.world}>
            <ClockDriver stepRef={stepRef} />
            <BuildingView />
            <WarmFadeTwins />
            <HomeFadePieces />
            <FrameProbe
                world={made.world}
                entity={table}
                modelPrefix="home-crafting-table"
                log={log}
            />
        </WorldProvider>,
    );
    await advanceClock(renderer, stepRef, 7);
    setUnixSeconds(
        made.world,
        startUnix + homeFadeAfterSeconds + homeFadeSeconds * 0.5,
    );
    await advanceClock(renderer, stepRef, 2);
    expect(log[log.length - 1]?.exchangeMeshes).toHaveLength(1);
    await act(async () => {
        setTrait(writer, table, TableTierTrait, { tier: TableTier.Three });
    });
    await advanceClock(renderer, stepRef, 1);
    expect(log[log.length - 1]?.frozenMeshes).toHaveLength(1);

    log.length = 0;
    await act(async () => {
        setTrait(writer, sweep, HomeFadeTrait, {
            backAtSeconds: startUnix + homeFadeAfterSeconds + homeFadeSeconds,
            backForSeconds: 1,
        });
    });
    setUnixSeconds(
        made.world,
        startUnix + homeFadeAfterSeconds + homeFadeSeconds + 30,
    );
    await advanceClock(renderer, stepRef, 3);
    for (const sample of log) {
        expect(countAllBodies(sample)).toBeLessThanOrEqual(1);
        expect(sample.committedSweep).toBe(PieceSweepState.Whole);
    }

    log.length = 0;
    probeEnv.unattachedRowModels.delete("home-crafting-table-3");
    await advanceClock(renderer, stepRef, 3);
    for (const sample of log) {
        expect(countAllBodies(sample)).toBe(1);
        expect(countWholeBodies(sample)).toBe(1);
        //  Rows draw only where no exchange or hide holds them.
        expect(sample.drawableRows).toEqual(["home-crafting-table-3"]);
    }
    await act(() => renderer.unmount());
});

/** Arms a step to hold one piece, as the room does for a character inside
 *  it, so a probe can read the frame whose step wrote the hold. */
const holdInStep: { entity: Entity | null } = { entity: null };
const heldInStep = definePlugin(() => ({
    name: "test-hold-in-step",
    systems: [
        defineSystem({
            name: "holdArmedPiece",
            phase: Phase.Rules,
            run: (step) => {
                const entity = holdInStep.entity;
                if (!entity || entity.has(HomeHeldTrait)) return;
                addTrait(step, entity, HomeHeldTrait);
            },
        }),
    ],
}));

/** The engine's `<Frameloop>` (`packages/engine/src/components/Frameloop.tsx`)
 *  steps the world from a frame callback at this
 *  priority. A game's test cannot mount the loop itself (the engine's test
 *  helpers depend on this game), so `WorldStep` runs the same step there. */
const engineStepPriority = -0.25;

/** Steps `world` once a frame, every system of its plugins included, at the
 *  priority the engine's frame loop steps it. */
function WorldStep({ world }: { world: Parameters<typeof stepWorld>[0] }) {
    useFrame(() => {
        stepWorld(world);
    }, engineStepPriority);
    return null;
}

/** Records each frame whether `entity` is held, beside `FrameProbe`. */
function HeldProbe({ entity, log }: { entity: Entity; log: boolean[] }) {
    useFrame(() => {
        log.push(entity.has(HomeHeldTrait));
    });
    return null;
}

it("Probe F: a hold the world's step writes at the frame loop's priority hides the piece's rows and its live part in that same frame", async ({
    createTestWorld,
}) => {
    await readyRendererForTest();
    resetRowWarmStateForTest();
    probeEnv.rowsByEntity.clear();
    probeEnv.unattachedRowModels.clear();
    probeEnv.blockedModels.clear();
    holdInStep.entity = null;

    const made = createTestWorld({ plugins: [...game.plugins, heldInStep()] });
    const writer = requireAuthority(made.world);
    const lantern = spawn(writer, { position: [0, 0, 0] });
    const gate = spawn(writer, homePieces[HomePiece.Gate], {
        position: [10, 0, 0],
        traits: [
            LanternPieceTrait({ lantern }),
            PieceTrait({
                piece: HomePiece.Gate,
                x: 5,
                y: 0,
                z: 0,
                quarterTurns: 0,
                variant: Facing.Wood,
                placedBy: "ada",
                isStored: false,
                storedBy: "",
            }),
        ],
    });
    const leafGeo = new BoxGeometry(0.1, 2.2, 1.2);
    const leafMat = new MeshStandardMaterial();
    function MockGateLive({ entity }: EntityViewProps) {
        void entity;
        return (
            <group position={[10, 0, 0]}>
                <mesh
                    name="gate-live-leaf"
                    geometry={leafGeo}
                    material={leafMat}
                />
            </group>
        );
    }
    const FadingGateLive = withHomeFade(MockGateLive);
    const log: FrameSample[] = [];
    const held: boolean[] = [];
    const renderer = await create(
        <WorldProvider world={made.world}>
            <WorldStep world={made.world} />
            <BuildingView />
            <WarmFadeTwins />
            <HomeFadePieces />
            <FadingGateLive entity={gate} />
            <FrameProbe
                world={made.world}
                entity={gate}
                modelPrefix="home-gate-posts"
                liveMeshName="gate-live-leaf"
                log={log}
            />
            <HeldProbe entity={gate} log={held} />
        </WorldProvider>,
    );
    for (let frame = 0; frame < 4; frame++)
        await act(() => renderer.advanceFrames(1, 0.1));
    expect(log[log.length - 1]?.drawableRows).toEqual(["home-gate-posts"]);
    expect(log[log.length - 1]?.livePlainVisible).toBe(true);

    log.length = 0;
    held.length = 0;
    holdInStep.entity = gate;
    for (let frame = 0; frame < 3; frame++)
        await act(() => renderer.advanceFrames(1, 0.1));
    holdInStep.entity = null;
    //  The first frame the step held it draws neither its rows nor its leaf.
    const first = held.indexOf(true);
    expect(first).toBeGreaterThanOrEqual(0);
    for (let index = first; index < log.length; index++) {
        expect(log[index]?.drawableRows).toEqual([]);
        expect(log[index]?.livePlainVisible).toBe(false);
        expect(log[index]?.committedSweep).toBe(PieceSweepState.Gone);
    }
    await act(() => renderer.unmount());
});

function createLoadGate(): LoadGate {
    let open = () => undefined as void;
    const promise = new Promise<void>((resolve) => {
        open = resolve;
    });
    const gate: LoadGate = {
        isOpen: false,
        promise,
        open: () => {
            gate.isOpen = true;
            open();
        },
        reached: new Set(),
    };
    return gate;
}

/** Whether a read that asked for `model` reached `gate`. */
function hasReached(gate: LoadGate, model: string) {
    return [...gate.reached].some((asked) => asked.includes(model));
}

/** Holds every model read under it behind `gate`, or behind the gate
 *  `gate` routes its model list to. */
function UnderGate({
    gate,
    children,
}: {
    gate: LoadGate | LoadGateRoute | null;
    children: ReactNode;
}) {
    const Gate = probeEnv.gateContext;
    if (!Gate) throw new Error("the mocked engine sets the gate context");
    const route = useMemo<LoadGateRoute | null>(
        () => (typeof gate === "function" || gate === null ? gate : () => gate),
        [gate],
    );
    return <Gate.Provider value={route}>{children}</Gate.Provider>;
}

/** A table under a sweep, its exchanges' loads behind `exchangeGate` and a
 *  directly mounted stale exchange's behind `staleGate`, sampled each frame
 *  inside the frame. */
async function mountGatedTable(
    createTestWorld: (options: {
        plugins: typeof game.plugins;
    }) => CreateTestWorldResult,
    startUnix: number,
    exchangeGate: LoadGate | LoadGateRoute | null,
) {
    resetRowWarmStateForTest();
    probeEnv.rowsByEntity.clear();
    probeEnv.unattachedRowModels.clear();
    probeEnv.blockedModels.clear();
    const made = createTestWorld({ plugins: game.plugins });
    const writer = requireAuthority(made.world);
    const lantern = spawn(writer, { position: [0, 0, 0] });
    const table = spawn(writer, homePieces[HomePiece.CraftingTable], {
        position: [10, 0, 0],
        traits: [
            LanternPieceTrait({ lantern }),
            PieceTrait({
                piece: HomePiece.CraftingTable,
                x: 5,
                y: 0,
                z: 0,
                quarterTurns: 0,
                variant: Facing.Wood,
                placedBy: "ada",
                isStored: false,
                storedBy: "",
            }),
            TableTierTrait({ tier: TableTier.Two }),
        ],
    });
    const sweep = spawn(writer, {
        traits: [
            HomeFadeTrait({
                siege: null,
                lantern,
                x: 0,
                y: 0,
                z: 0,
                radius: 20,
                outAtSeconds: startUnix,
                backAtSeconds: -1,
                backForSeconds: homeFadeSeconds,
            }),
        ],
    });
    setUnixSeconds(made.world, startUnix);
    const stepRef: { current: (() => void) | null } = { current: null };
    const log: FrameSample[] = [];
    const tree = (stale: { gate: LoadGate; generation: number } | null) => (
        <WorldProvider world={made.world}>
            <ClockDriver stepRef={stepRef} />
            <BuildingView />
            <WarmFadeTwins />
            <UnderGate gate={exchangeGate}>
                <HomeFadePieces />
            </UnderGate>
            {stale ? (
                <UnderGate gate={stale.gate}>
                    <StaleRowExchangeForTest
                        entity={table}
                        generation={stale.generation}
                    />
                </UnderGate>
            ) : null}
            <FrameProbe
                world={made.world}
                entity={table}
                modelPrefix="home-crafting-table"
                log={log}
            />
        </WorldProvider>
    );
    const renderer = await create(tree(null));
    const advance = (frames: number) => advanceClock(renderer, stepRef, frames);
    await advance(7);
    expect(log[log.length - 1]?.drawableRows).toEqual([
        "home-crafting-table-2",
    ]);
    const toMidSweep = () =>
        setUnixSeconds(
            made.world,
            startUnix + homeFadeAfterSeconds + homeFadeSeconds * 0.5,
        );
    const jumpToDaylight = async () => {
        await act(async () => {
            setTrait(writer, sweep, HomeFadeTrait, {
                backAtSeconds:
                    startUnix + homeFadeAfterSeconds + homeFadeSeconds,
                backForSeconds: 1,
            });
        });
        setUnixSeconds(
            made.world,
            startUnix + homeFadeAfterSeconds + homeFadeSeconds + 30,
        );
    };
    return {
        made,
        writer,
        table,
        renderer,
        tree,
        log,
        advance,
        toMidSweep,
        jumpToDaylight,
    };
}

/** One body in every sampled frame, and never the meshes of `model`. */
function expectOneBodyWithout(log: readonly FrameSample[], model: string) {
    for (const sample of log) {
        expect(countAllBodies(sample)).toBe(1);
        expect(sample.exchangeMeshes.map((mesh) => mesh.name)).not.toContain(
            model,
        );
        expect(sample.frozenMeshes).toEqual([]);
    }
}

it("Probe D2: an exchange whose load is still pending keeps one body in every frame when it is cancelled to whole, superseded, or mounted late after its replacement, and leaves no hold", async ({
    createTestWorld,
}) => {
    await readyRendererForTest();

    //  1. Cancelled to whole while its load is pending: its meshes and its
    //     hold never commit, and the rows draw throughout.
    {
        const gate = createLoadGate();
        const at = await mountGatedTable(createTestWorld, 20_000, gate);
        at.log.length = 0;
        at.toMidSweep();
        await at.advance(3);
        expect(hasReached(gate, "home-crafting-table-2")).toBe(true);
        await at.jumpToDaylight();
        await at.advance(2);
        await act(async () => gate.open());
        await at.advance(3);
        for (const sample of at.log) {
            expect(sample.drawableRows).toEqual(["home-crafting-table-2"]);
            expect(sample.exchangeMeshes).toEqual([]);
            expect(countWholeBodies(sample)).toBe(1);
        }
        await act(() => at.renderer.unmount());
    }

    //  2. Superseded by a newer generation while its load is pending: the
    //     Tier II request resolves first and never takes a hold or draws,
    //     and the Tier III exchange takes over once its own load resolves.
    {
        const older = createLoadGate();
        const newer = createLoadGate();
        const at = await mountGatedTable(createTestWorld, 21_000, (asked) =>
            asked.includes("home-crafting-table-3") ? newer : older,
        );
        at.log.length = 0;
        at.toMidSweep();
        await at.advance(3);
        expect(hasReached(older, "home-crafting-table-2")).toBe(true);
        await act(async () => {
            setTrait(at.writer, at.table, TableTierTrait, {
                tier: TableTier.Three,
            });
        });
        await at.advance(3);
        expect(hasReached(newer, "home-crafting-table-3")).toBe(true);
        await act(async () => older.open());
        await at.advance(4);
        for (const sample of at.log) {
            expect(sample.exchangeMeshes).toEqual([]);
            expect(countWholeBodies(sample)).toBe(1);
        }
        expect(at.log[at.log.length - 1]?.drawableRows).toEqual([
            "home-crafting-table-3",
        ]);
        await act(async () => newer.open());
        await at.advance(6);
        expectOneBodyWithout(at.log, "home-crafting-table-2");
        const swept = at.log[at.log.length - 1];
        expect(swept?.committedSweep).toBe(PieceSweepState.Sweeping);
        expect(swept?.exchangeMeshes.map((mesh) => mesh.name)).toEqual([
            "home-crafting-table-3",
        ]);
        at.log.length = 0;
        await at.jumpToDaylight();
        await at.advance(3);
        for (const sample of at.log) expect(countWholeBodies(sample)).toBe(1);
        //  Rows draw only where no exchange or hide holds them.
        expect(at.log[at.log.length - 1]?.drawableRows).toEqual([
            "home-crafting-table-3",
        ]);
        await act(() => at.renderer.unmount());
    }

    //  3. Mounted late, after its replacement committed: the stale group
    //     attaches beside the accepted exchange and draws nothing. When the
    //     accepted exchange exits, the stale group's hold still hides the
    //     rows, so it stands whole until it unmounts and the rows return. A
    //     development page refuses a second exchange of one piece, so this
    //     runs as a shipped page does.
    {
        const staleGate = createLoadGate();
        const at = await mountGatedTable(createTestWorld, 22_000, null);
        at.made.world.remove(DevWorldTrait);
        await act(async () => {
            await at.renderer.update(
                at.tree({ gate: staleGate, generation: 777 }),
            );
        });
        at.log.length = 0;
        await at.advance(2);
        at.toMidSweep();
        await at.advance(3);
        const accepted = at.log[at.log.length - 1];
        expect(accepted?.committedSweep).toBe(PieceSweepState.Sweeping);
        expect(accepted?.exchangeMeshes).toHaveLength(1);
        expect(hasReached(staleGate, "home-crafting-table-2")).toBe(true);
        await act(async () => staleGate.open());
        await at.advance(3);
        for (const sample of at.log) expect(countAllBodies(sample)).toBe(1);
        const late = at.log[at.log.length - 1];
        expect(late?.exchangeMeshes).toHaveLength(1);
        expect(late?.exchangeMeshes[0]?.fadeZ).toBeCloseTo(10, 0);
        at.log.length = 0;
        await at.jumpToDaylight();
        await at.advance(3);
        for (const sample of at.log) {
            expect(countAllBodies(sample)).toBe(1);
            expect(countWholeBodies(sample)).toBe(1);
        }
        const standing = at.log[at.log.length - 1];
        expect(standing?.drawableRows).toEqual([]);
        expect(standing?.exchangeMeshes).toHaveLength(1);
        at.log.length = 0;
        await act(async () => {
            await at.renderer.update(at.tree(null));
        });
        await at.advance(3);
        for (const sample of at.log) {
            expect(countAllBodies(sample)).toBe(1);
            expect(countWholeBodies(sample)).toBe(1);
        }
        expect(at.log[at.log.length - 1]?.drawableRows).toEqual([
            "home-crafting-table-2",
        ]);
        await act(() => at.renderer.unmount());
    }
});

/** Records each frame the storey fill's intensity, beside `FrameProbe`. */
function FillProbe({ log }: { log: (number | null)[] }) {
    useFrame(() => {
        log.push(probeEnv.lights[0]?.intensity ?? null);
    });
    return null;
}

it("Probe A2: a roofed storey's fill light reads the same state as the roof's body in the frame of a long-frame exit and of a jump from gone to whole", async ({
    createTestWorld,
}) => {
    await readyRendererForTest();
    resetRowWarmStateForTest();
    probeEnv.rowsByEntity.clear();
    probeEnv.unattachedRowModels.clear();
    probeEnv.blockedModels.clear();
    probeEnv.lights.length = 0;
    probeEnv.sunDirection = new Vector3(
        0,
        Math.sin((50 * Math.PI) / 180),
        Math.cos((50 * Math.PI) / 180),
    );
    try {
        const made = createTestWorld({ plugins: game.plugins });
        const writer = requireAuthority(made.world);
        spawn(writer, {
            traits: [
                DayClockTrait({
                    atSeconds: 0,
                    hourAtTick:
                        Math.round(readCycleHour(noonSecond) * 1e4) / 1e4,
                    dayLengthSeconds: 1680,
                    pausedAtSeconds: 0,
                }),
            ],
        });
        const ground = createGroundSurface(
            heightfieldMapSchema.parse(forestEdgeMap),
        );
        made.world.spawn(GroundTrait({ surface: ground }));
        const base = ground.readHeightAt({ x: 0, z: 0 });
        const roofBase = ground.readHeightAt({ x: 8, z: 0 });
        const startUnix = 24_000;
        const lantern = spawn(writer, { position: [0, base, 0] });
        const roof = spawn(writer, homePieces[HomePiece.Roof], {
            position: [8, roofBase + 3, 0],
            traits: [
                LanternPieceTrait({ lantern }),
                PieceTrait({
                    piece: HomePiece.Roof,
                    x: 0,
                    y: 0,
                    z: 0,
                    quarterTurns: 0,
                    variant: Facing.Wood,
                    placedBy: "ada",
                    isStored: false,
                    storedBy: "",
                }),
            ],
        });
        const sweep = spawn(writer, {
            traits: [
                HomeFadeTrait({
                    siege: null,
                    lantern,
                    x: 0,
                    y: base,
                    z: 0,
                    radius: 20,
                    outAtSeconds: startUnix,
                    backAtSeconds: -1,
                    backForSeconds: homeFadeSeconds,
                }),
            ],
        });
        setUnixSeconds(made.world, startUnix);
        const stepRef: { current: (() => void) | null } = { current: null };
        const log: FrameSample[] = [];
        const fills: (number | null)[] = [];
        const renderer = await create(
            <WorldProvider world={made.world}>
                <ClockDriver stepRef={stepRef} />
                <BuildingView />
                <WarmFadeTwins />
                <HomeFadePieces />
                <HomeStoreyFills />
                <FrameProbe
                    world={made.world}
                    entity={roof}
                    modelPrefix="home-roof"
                    log={log}
                />
                <FillProbe log={fills} />
            </WorldProvider>,
        );
        await advanceClock(renderer, stepRef, 7);
        const lit = fills[fills.length - 1] ?? 0;
        expect(lit).toBeGreaterThan(0);
        expect(log[log.length - 1]?.drawableRows).toEqual(["home-roof"]);

        //  Mid-sweep: the roof's exchange cuts it, and its fill still burns.
        setUnixSeconds(
            made.world,
            startUnix + homeFadeAfterSeconds + homeFadeSeconds * 0.5,
        );
        await advanceClock(renderer, stepRef, 3);
        expect(log[log.length - 1]?.committedSweep).toBe(
            PieceSweepState.Sweeping,
        );
        expect(log[log.length - 1]?.exchangeMeshes).toHaveLength(1);

        //  A long-frame jump straight to daylight.
        log.length = 0;
        fills.length = 0;
        await act(async () => {
            setTrait(writer, sweep, HomeFadeTrait, {
                backAtSeconds:
                    startUnix + homeFadeAfterSeconds + homeFadeSeconds,
                backForSeconds: 1,
            });
        });
        setUnixSeconds(
            made.world,
            startUnix + homeFadeAfterSeconds + homeFadeSeconds + 30,
        );
        await advanceClock(renderer, stepRef, 2);
        for (const [frame, sample] of log.entries()) {
            expect(sample.committedSweep).toBe(PieceSweepState.Whole);
            expect(countWholeBodies(sample)).toBe(1);
            expect(fills[frame]).toBe(lit);
        }

        //  Gone: the next sweep's edge passes the whole roof, and its fill
        //  goes dark with it.
        const sweep2Start = startUnix + 200;
        await act(async () => {
            setTrait(writer, sweep, HomeFadeTrait, {
                outAtSeconds: sweep2Start,
                backAtSeconds: -1,
                backForSeconds: homeFadeSeconds,
            });
        });
        setUnixSeconds(
            made.world,
            sweep2Start + homeFadeAfterSeconds + homeFadeSeconds + 5,
        );
        await advanceClock(renderer, stepRef, 3);
        expect(log[log.length - 1]?.committedSweep).toBe(PieceSweepState.Gone);
        expect(countAllBodies(log[log.length - 1])).toBe(0);
        expect(fills[fills.length - 1]).toBe(0);

        //  A jump from gone straight to whole: body and fill come back in
        //  the same frame.
        log.length = 0;
        fills.length = 0;
        await act(async () => {
            setTrait(writer, sweep, HomeFadeTrait, {
                backAtSeconds:
                    sweep2Start + homeFadeAfterSeconds + homeFadeSeconds + 5,
                backForSeconds: 1,
            });
        });
        setUnixSeconds(
            made.world,
            sweep2Start + homeFadeAfterSeconds + homeFadeSeconds + 40,
        );
        await advanceClock(renderer, stepRef, 2);
        for (const [frame, sample] of log.entries()) {
            expect(sample.committedSweep).toBe(PieceSweepState.Whole);
            expect(countWholeBodies(sample)).toBe(1);
            expect(fills[frame]).toBe(lit);
        }
        await act(() => renderer.unmount());
    } finally {
        probeEnv.sunDirection = null;
    }
});
