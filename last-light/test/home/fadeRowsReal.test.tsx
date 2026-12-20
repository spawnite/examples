// @vitest-environment jsdom
import { useThree } from "@react-three/fiber";
import { act, create } from "@react-three/test-renderer";
import {
    readModelMaterial,
    readWornMaterials,
    readyRendererForTest,
    WorldProvider,
    type EntityViewProps,
    type ModelName,
    type ModelViewProps,
} from "@spawnite/engine";
import { PieceTrait } from "@spawnite/engine/building";
import {
    addTrait,
    removeTrait,
    requireAuthority,
    setTrait,
    spawn,
    type Entity,
} from "@spawnite/engine/core";
import { it, setUnixSeconds } from "@spawnite/engine/testing";
import type { ReactNode } from "react";
import { BoxGeometry, Group, Mesh, MeshStandardMaterial, Vector4 } from "three";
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
    dressSweepMaterial,
    resetRowWarmStateForTest,
} from "../../src/home/HomeFadeDraw";
import {
    HomeFadePieces,
    loadFadeDraw,
    PieceSweepState,
    readDrawnPieceSweep,
    WarmFadeTwins,
    withHomeFade,
} from "../../src/home/HomeFadeViews";
import { homeBuilding, homePieces } from "../../src/home/kit";
import { readRowDrawWarmKey } from "../../src/home/pieceDraws";
import { Facing, HomePiece } from "../../src/home/pieces";
import { TableTier } from "../../src/home/table";
import { HomeHeldTrait, TableTierTrait } from "../../src/home/traits";
import { LanternPieceTrait } from "../../src/lantern/save";
import "../../src/models";

//  Zero mocks on `@spawnite/engine/building`: the real kit draws its rows.
const modelLoad = vi.hoisted(() => {
    return {
        pending: undefined as Promise<void> | undefined,
        cold: [] as string[],
        /** Live passthrough observation of real `createModelInstances` rows:
         *  tracks each `(entity, model, isVisible)` copy written by real
         *  `<BuildingView>` / `<PieceRows>`. */
        rowsByEntity: new Map<
            Entity,
            Map<string, { model: string; visible: boolean }>
        >(),
        /** Actual fixture source materials created by the mocked `<ModelView>`
         *  so material identity assertions compare against the real source
         *  material's twin rather than a tautology. */
        sourceMaterials: new Map<string, MeshStandardMaterial>(),
    };
});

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
        let mat = modelLoad.sourceMaterials.get(name);
        if (!mat) {
            mat = Object.assign(new ThreeMat(), { name });
            modelLoad.sourceMaterials.set(name, mat);
        }
        return mat;
    };
    let nextGroupId = 1;
    return {
        ...engine,
        //  The rows' warm copies load no model file in jsdom.
        InstancedModel: () => null,
        InCanvas: ({ children }: { children?: ReactNode }) => children,
        useLoadingHold: () => undefined,
        createModelInstances: (
            ...args: Parameters<typeof engine.createModelInstances>
        ): ReturnType<typeof engine.createModelInstances> => {
            const real = engine.createModelInstances(...args);
            const model = String(args[1]);
            const groupId = nextGroupId++;
            const handleToEntity = new Map<unknown, Entity>();
            return {
                ...real,
                add: (matrix, options) => {
                    const res = real.add(matrix, options);
                    if (res.ok && options?.entity) {
                        const key = `${groupId}:${String(res.handle)}`;
                        handleToEntity.set(res.handle, options.entity);
                        let map = modelLoad.rowsByEntity.get(options.entity);
                        if (!map) {
                            map = new Map();
                            modelLoad.rowsByEntity.set(options.entity, map);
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
                        ? modelLoad.rowsByEntity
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
                        modelLoad.rowsByEntity
                            .get(entity)
                            ?.delete(`${groupId}:${String(handle)}`);
                        handleToEntity.delete(handle);
                    }
                    return res;
                },
                dispose: () => {
                    real.dispose();
                    for (const [handle, entity] of handleToEntity) {
                        modelLoad.rowsByEntity
                            .get(entity)
                            ?.delete(`${groupId}:${String(handle)}`);
                    }
                    handleToEntity.clear();
                },
            };
        },
        useModel: Object.assign(
            (urls: unknown) => {
                const asked = JSON.stringify(urls);
                if (
                    modelLoad.pending &&
                    modelLoad.cold.some((name) => asked.includes(name))
                ) {
                    throw modelLoad.pending;
                }
                const scene = new ThreeGroup();
                scene.add(new ThreeMesh(box, readSourceMat(asked)));
                return { scene, animations: [] };
            },
            { preload: () => undefined },
        ),
        ModelView: ({ name, material }: ModelViewProps) => {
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

function holdModelLoads(...models: string[]) {
    let release = () => undefined as void;
    modelLoad.cold = models;
    modelLoad.pending = new Promise<void>((done) => {
        release = () => {
            modelLoad.pending = undefined;
            modelLoad.cold = [];
            done();
        };
    });
    return async () => {
        await act(async () => {
            release();
            await Promise.resolve();
        });
    };
}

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

function readVisibleRowModels(entity: Entity): string[] {
    const map = modelLoad.rowsByEntity.get(entity);
    if (!map) return [];
    const out: string[] = [];
    for (const entry of map.values()) {
        if (entry.visible) out.push(entry.model);
    }
    return out;
}

function findVisibleMeshesByName(root: Group, name: string): Mesh[] {
    const found: Mesh[] = [];
    root.traverse((obj) => {
        if (!(obj instanceof Mesh) || obj.name !== name) return;
        let visible = obj.visible;
        for (let p = obj.parent; p && visible; p = p.parent) {
            visible = p.visible;
        }
        if (visible) found.push(obj);
    });
    return found;
}

it("exercises real BuildingView rows and PieceDrawsView exchange across held-to-sweeping deferred commit, live door sync, and tier change while held", async ({
    createTestWorld,
}) => {
    await readyRendererForTest();
    resetRowWarmStateForTest();
    modelLoad.rowsByEntity.clear();

    const made = createTestWorld({ plugins: game.plugins });
    const writer = requireAuthority(made.world);
    const startUnix = 4_000;
    const backStart = startUnix + 20;
    //  Retreating sweep edge stands right on the door & table at 10 m.
    setUnixSeconds(made.world, backStart + homeFadeSeconds * 0.25);

    const lantern = spawn(writer, { position: [0, 0, 0] });
    spawn(writer, {
        traits: [
            HomeFadeTrait({
                siege: null,
                lantern,
                x: 0,
                y: 0,
                z: 0,
                radius: 20,
                outAtSeconds: startUnix,
                backAtSeconds: backStart,
                backForSeconds: homeFadeSeconds,
            }),
        ],
    });

    //  Late-joined Door and Tier II CraftingTable, both already HomeHeldTrait.
    const door = spawn(writer, homePieces[HomePiece.Door], {
        position: [10, 0, 0],
        traits: [
            LanternPieceTrait({ lantern }),
            PieceTrait({
                piece: HomePiece.Door,
                x: 5,
                y: 0,
                z: 0,
                quarterTurns: 0,
                variant: Facing.Wood,
                placedBy: "ada",
                isStored: false,
                storedBy: "",
            }),
            HomeHeldTrait(),
        ],
    });
    const table = spawn(writer, homePieces[HomePiece.CraftingTable], {
        position: [10, 0, 2],
        traits: [
            LanternPieceTrait({ lantern }),
            PieceTrait({
                piece: HomePiece.CraftingTable,
                x: 5,
                y: 0,
                z: 1,
                quarterTurns: 0,
                variant: Facing.Wood,
                placedBy: "ada",
                isStored: false,
                storedBy: "",
            }),
            TableTierTrait({ tier: TableTier.Two }),
            HomeHeldTrait(),
        ],
    });

    const leafGeo = new BoxGeometry(0.1, 2.2, 1.2);
    const leafMat = Object.assign(new MeshStandardMaterial(), {
        name: "home-door-leaf",
    });
    function MockDoorLive({ entity }: EntityViewProps) {
        void entity;
        return (
            <group position={[10, 0, 0]}>
                <mesh
                    name="door-live-leaf"
                    geometry={leafGeo}
                    material={leafMat}
                />
            </group>
        );
    }
    const FadingDoorLive = withHomeFade(MockDoorLive);

    const BuildingView = homeBuilding.component;
    const stepRef: { current: (() => void) | null } = { current: null };
    const renderer = await create(
        <WorldProvider world={made.world}>
            <ClockDriver stepRef={stepRef} />
            {BuildingView ? <BuildingView /> : null}
            <WarmFadeTwins />
            <HomeFadePieces />
            <FadingDoorLive entity={door} />
        </WorldProvider>,
    );

    //  Advance past `warmFrames` BEFORE removing HomeHeldTrait so only the
    //  deferred model load (never the warm gate) holds the exchange off.
    await advanceClock(renderer, stepRef, 8);
    expect(
        areRowDrawsWarm([
            {
                key: readRowDrawWarmKey("home-doorway"),
                model: "home-doorway",
                castShadow: true,
            },
            {
                key: readRowDrawWarmKey("home-crafting-table-3"),
                model: "home-crafting-table-3",
                castShadow: true,
            },
        ]),
    ).toBe(true);

    //  While held: real rows are hidden, exchange has zero meshes, and live
    //  door leaf is hidden.
    const root = renderer.scene.instance as unknown as Group;
    expect(readVisibleRowModels(door)).toEqual([]);
    expect(readVisibleRowModels(table)).toEqual([]);
    expect(findVisibleMeshesByName(root, "home-doorway")).toHaveLength(0);
    expect(findVisibleMeshesByName(root, "home-crafting-table-2")).toHaveLength(
        0,
    );
    expect(findVisibleMeshesByName(root, "door-live-leaf")).toHaveLength(0);

    //  Upgrade table from Tier II -> Tier III WHILE HELD.
    await act(async () => {
        setTrait(writer, table, TableTierTrait, { tier: TableTier.Three });
    });
    await advanceClock(renderer, stepRef, 1);

    //  Hold model loads suspended for doorway and tier III table, then remove
    //  HomeHeldTrait while the retreating edge crosses both pieces.
    const releaseLoads = holdModelLoads(
        "home-doorway",
        "home-crafting-table-3",
    );
    await act(async () => {
        removeTrait(writer, door, HomeHeldTrait);
        removeTrait(writer, table, HomeHeldTrait);
    });
    await advanceClock(renderer, stepRef, 2);

    //  BEFORE deferred commit:
    //  - Real building rows MUST STILL be hidden (no whole-row flash!)
    //  - Real `<PieceDrawsView>` MUST STILL be suspended (0 exchange meshes)
    //  - Door live leaf MUST STILL be hidden (never returns ahead of frame!)
    //  - Dependent views (footings, storey fills) MUST STILL read Gone!
    expect(readVisibleRowModels(door)).toEqual([]);
    expect(readVisibleRowModels(table)).toEqual([]);
    expect(findVisibleMeshesByName(root, "home-doorway")).toHaveLength(0);
    expect(findVisibleMeshesByName(root, "home-crafting-table-3")).toHaveLength(
        0,
    );
    expect(findVisibleMeshesByName(root, "door-live-leaf")).toHaveLength(0);
    expect(readDrawnPieceSweep(made.world, door)?.state).toBe(
        PieceSweepState.Gone,
    );
    expect(readDrawnPieceSweep(made.world, table)?.state).toBe(
        PieceSweepState.Gone,
    );

    //  Resolve deferred loads -> `<PieceDrawsView>` + `<HoldExchange>` commit!
    //  Inspect the scene IMMEDIATELY after the deferred commit, BEFORE
    //  advancing another frame, proving the commit itself shows the exchange
    //  with exact source-material twins and zero blank or duplicate frames.
    await releaseLoads();

    expect(readVisibleRowModels(door)).toEqual([]);
    expect(readVisibleRowModels(table)).toEqual([]);
    expect(readDrawnPieceSweep(made.world, door)?.state).toBe(
        PieceSweepState.Sweeping,
    );
    expect(readDrawnPieceSweep(made.world, table)?.state).toBe(
        PieceSweepState.Sweeping,
    );
    const readExpectedTwin = (modelName: ModelName) => {
        const source = modelLoad.sourceMaterials.get(modelName);
        if (!source)
            throw new Error(`missing source material for ${modelName}`);
        const worn = readWornMaterials(readModelMaterial(modelName), source);
        const primary = Array.isArray(worn) ? worn[0] : worn;
        if (!primary) throw new Error(`missing worn material for ${modelName}`);
        return dressSweepMaterial(primary);
    };
    const doorwayMeshes = findVisibleMeshesByName(root, "home-doorway");
    expect(doorwayMeshes).toHaveLength(1);
    expect(doorwayMeshes[0]?.userData[fadeKey]).toBeInstanceOf(Vector4);
    expect(doorwayMeshes[0]?.material).toBe(readExpectedTwin("home-doorway"));

    const table3Meshes = findVisibleMeshesByName(root, "home-crafting-table-3");
    expect(table3Meshes).toHaveLength(1);
    expect(table3Meshes[0]?.userData[fadeKey]).toBeInstanceOf(Vector4);
    expect(findVisibleMeshesByName(root, "home-crafting-table-2")).toHaveLength(
        0,
    );
    expect(table3Meshes[0]?.material).toBe(
        readExpectedTwin("home-crafting-table-3"),
    );
    expect(table3Meshes[0]?.material).not.toBe(
        readExpectedTwin("home-doorway"),
    );

    //  Live leaf twin is mounted & visible under the door live group right at commit.
    let liveTwinVisible = false;
    root.traverse((obj) => {
        if (obj instanceof Mesh && obj.userData.homeFadeTwin) {
            let visible = obj.visible;
            for (let p = obj.parent; p && visible; p = p.parent) {
                visible = p.visible;
            }
            if (visible) liveTwinVisible = true;
        }
    });
    expect(liveTwinVisible).toBe(true);

    //  Also verify steady frame after commit keeps rows hidden and exchanges visible.
    await advanceClock(renderer, stepRef, 1);
    expect(readVisibleRowModels(door)).toEqual([]);
    expect(readVisibleRowModels(table)).toEqual([]);
    expect(findVisibleMeshesByName(root, "home-doorway")).toHaveLength(1);
    expect(findVisibleMeshesByName(root, "home-crafting-table-3")).toHaveLength(
        1,
    );

    //  Advance sweep past Whole: exchange unmounts, real rows restore cleanly!
    setUnixSeconds(
        made.world,
        backStart + homeFadeAfterSeconds + homeFadeSeconds + 2,
    );
    await advanceClock(renderer, stepRef, 2);
    expect(findVisibleMeshesByName(root, "home-doorway")).toHaveLength(0);
    expect(findVisibleMeshesByName(root, "home-crafting-table-3")).toHaveLength(
        0,
    );
    expect(readVisibleRowModels(door)).toEqual(["home-doorway"]);
    expect(readVisibleRowModels(table)).toEqual(["home-crafting-table-3"]);

    //  Hold again to verify clean re-hide and unmount.
    await act(async () => {
        addTrait(writer, door, HomeHeldTrait, {});
    });
    await advanceClock(renderer, stepRef, 1);
    expect(readVisibleRowModels(door)).toEqual([]);

    await act(() => renderer.unmount());
});
