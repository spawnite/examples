// @vitest-environment node
import { useFrame } from "@react-three/fiber";
import { act, create } from "@react-three/test-renderer";
import {
    GroundTrait,
    readyRendererForTest,
    TransformTrait,
    WorldProvider,
    type EntityViewProps,
} from "@spawnite/engine";
import { PieceTrait } from "@spawnite/engine/building";
import {
    addOrSetTrait,
    addTrait,
    destroy,
    removeTrait,
    requireAuthority,
    requireHeightfieldSurface,
    spawn,
    teleport,
    type Entity,
} from "@spawnite/engine/core";
import { it, setTraitForTest, setUnixSeconds } from "@spawnite/engine/testing";
import {
    BoxGeometry,
    Group,
    InstancedMesh,
    Matrix4,
    Mesh,
    MeshStandardMaterial,
    Quaternion,
    Vector3,
    Vector4,
} from "three";
import { expect, vi } from "vitest";
import {
    Footing,
    readFootingDepth,
    TownFootings,
} from "../../src/home/GroundFoot";
import {
    HomeFadePieces,
    loadFadeDraw,
    PieceSweepState,
    readDrawnPieceSweep,
    withHomeFade,
} from "../../src/home/HomeFadeViews";
import { readHomeColliders } from "../../src/home/kit";
import { cellMetres, levelMetres } from "../../src/home/layout";
import { HomePiece } from "../../src/home/pieces";
import {
    HomeFadeTrait,
    HomeGoneTrait,
    HomeHeldTrait,
} from "../../src/home/traits";
import { LanternPieceTrait } from "../../src/lantern/save";
import { at, groundY, makeSite, mustStand, site } from "./site";

const mockFadeDraw = vi.hoisted(() => ({
    warmed: 0,
    footingWearCalls: 0,
    pieceWearCalls: 0,
    isCold: false,
    lastVectors: new Map<Mesh, Vector4>(),
    listWarmParts: () => true,
    listWarmModel: (group: Group) => {
        let count = 0;
        group.traverse((child) => {
            if (child instanceof Mesh) count++;
        });
        mockFadeDraw.warmed += count;
        return count > 0;
    },
    wearTwins: (group: Group, worn: Map<Mesh, Mesh>, vector: Vector4) => {
        if (group.parent?.name === "home-footing-sweeps") {
            mockFadeDraw.footingWearCalls++;
        } else {
            mockFadeDraw.pieceWearCalls++;
        }
        if (mockFadeDraw.isCold) return;
        const originals: Mesh[] = [];
        group.traverse((child) => {
            if (child instanceof Mesh && child.userData.isFadeTwin !== true) {
                originals.push(child);
            }
        });
        for (const mesh of originals) {
            let twin = worn.get(mesh);
            if (!twin) {
                twin = new Mesh(mesh.geometry, mesh.material);
                twin.name = `${mesh.name}-twin`;
                twin.userData.isFadeTwin = true;
                twin.matrixAutoUpdate = false;
                mesh.parent?.add(twin);
                worn.set(mesh, twin);
            }
            if (mesh.matrixAutoUpdate) mesh.updateMatrix();
            twin.matrix.copy(mesh.matrix);
            twin.userData.edge = vector.clone();
            mockFadeDraw.lastVectors.set(mesh, vector.clone());
            mesh.visible = false;
            twin.visible = true;
        }
    },
}));

//  An exchange stands at once as one box, since a node page loads no model.
vi.mock("@spawnite/engine/building", async (importOriginal) => {
    const actual =
        await importOriginal<typeof import("@spawnite/engine/building")>();
    const react = await import("react");
    const three = await import("three");
    return {
        ...actual,
        PieceDrawsView: function StubPieceDrawsView({
            ref,
        }: {
            ref?: ((group: Group | null) => void) | { current: Group | null };
        }) {
            react.useLayoutEffect(() => {
                const group = new three.Group();
                group.add(
                    new three.Mesh(
                        new three.BoxGeometry(),
                        new three.MeshStandardMaterial(),
                    ),
                );
                if (typeof ref === "function") ref(group);
                else if (ref) ref.current = group;
                return () => {
                    if (typeof ref === "function") ref(null);
                    else if (ref) ref.current = null;
                };
            }, [ref]);
            return null;
        },
    };
});

vi.mock("../../src/home/HomeFadeDraw", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../src/home/HomeFadeDraw")>()),
    //  The rows' twins are warm unless a case holds them cold.
    areRowDrawsWarm: () => !mockFadeDraw.isCold,
    listWarmModel: mockFadeDraw.listWarmModel,
    listWarmParts: mockFadeDraw.listWarmParts,
    wearTwins: mockFadeDraw.wearTwins,
    WarmFadeTwins: () => null,
    SweepGrounds: () => null,
}));

await loadFadeDraw();

const chestColliders = readHomeColliders(HomePiece.Chest);
const groundMetres = 400;

function standOnGround(
    made: ReturnType<typeof makeSite>,
    {
        height = () => groundY,
        edge = Number.POSITIVE_INFINITY,
        drop = 3,
        onRead,
    }: {
        height?: () => number;
        edge?: number;
        drop?: number;
        onRead?: () => void;
    } = {},
) {
    const ground = made.world.queryFirst(GroundTrait);
    if (!ground) throw new Error("Missing ground entity");
    const groundRecord = ground.get(GroundTrait);
    if (!groundRecord) throw new Error("Missing GroundTrait");
    const surface = requireHeightfieldSurface(groundRecord.surface);
    setTraitForTest(ground, GroundTrait, {
        surface: Object.freeze({
            ...surface,
            width: groundMetres,
            depth: groundMetres,
            isGroundAt: (point: { x: number; z: number }) => point.x <= edge,
            readHeightAt: (point: { x: number; z: number }) => {
                onRead?.();
                return point.x <= edge ? height() : height() - drop;
            },
        }),
    });
}

const makeRecord = (
    piece: HomePiece,
    [x, y, z]: readonly [number, number, number],
    isStored = false,
    quarterTurns = 0,
) =>
    PieceTrait({
        piece,
        x,
        y,
        z,
        quarterTurns,
        variant: "",
        placedBy: "",
        isStored,
        storedBy: "",
    });

function findBatch(root: Group, footing: Footing): InstancedMesh {
    const found = root.getObjectByName(`home-footing-${footing}`);
    if (!(found instanceof InstancedMesh)) {
        throw new Error(`Expected InstancedMesh home-footing-${footing}`);
    }
    return found;
}

function listSweepMeshes(root: Group): {
    twins: Mesh[];
    originals: Mesh[];
} {
    const sweepGroup = root.getObjectByName("home-footing-sweeps");
    const twins: Mesh[] = [];
    const originals: Mesh[] = [];
    if (!sweepGroup) return { twins, originals };
    sweepGroup.traverse((child) => {
        if (!(child instanceof Mesh) || !child.visible) return;
        if (child.userData.isFadeTwin === true) twins.push(child);
        else originals.push(child);
    });
    return { twins, originals };
}

function spyMatrixUploads(batch: InstancedMesh): { count: number } {
    const tracker = { count: 0 };
    const attribute = batch.instanceMatrix;
    Object.defineProperty(attribute, "needsUpdate", {
        configurable: true,
        set(value: boolean) {
            if (value) tracker.count++;
        },
        get() {
            return false;
        },
    });
    return tracker;
}

const testBoxGeometry = new BoxGeometry(1, 1, 1);
const testMaterial = new MeshStandardMaterial();

/** Runs the frame's clock on, as a page's renderer does and the test
 *  renderer does not, so each frame reads as a new one. */
function ClockTick() {
    useFrame((three) => {
        three.clock.elapsedTime += 1 / 60;
    });
    return null;
}

/** Fading piece view whose mesh spans `extentZ` along +z so an open gate or
 *  oversized model exercises a `Box3` reach wider than its collider box. */
function createExtendedFadingView(extentZ: number) {
    function Body({ entity }: EntityViewProps) {
        const position = entity.get(TransformTrait)?.position;
        return (
            <group
                position={
                    position ? [position.x, position.y, position.z] : [0, 0, 0]
                }
            >
                <mesh
                    geometry={testBoxGeometry}
                    material={testMaterial}
                    position={[0, 0.5, extentZ / 2]}
                    scale={[0.4, 1, extentZ]}
                />
            </group>
        );
    }
    return withHomeFade(Body);
}

//  --- readFootingDepth cache & ground tests ---

it("reads a chest's footing once while its home stands idle, and again when a floor under it comes or goes", ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    const writer = requireAuthority(made.world);
    const cell = at(70, 1, 70);
    const placeY = cell[1] * levelMetres;
    const chest: Entity = spawn(writer, {
        position: [site.x, placeY, site.z],
        traits: [makeRecord(HomePiece.Chest, cell)],
    });
    made.step();
    let reads = 0;
    standOnGround(made, { onRead: () => reads++ });
    const drop = Math.max(-2, Math.min(0, groundY - placeY));
    const readsOf = (read: () => number) => {
        const before = reads;
        const depth = read();
        return { depth, reads: reads - before };
    };
    const first = readsOf(() =>
        readFootingDepth(made.world, chest, chestColliders),
    );
    expect(first.depth).toBeCloseTo(drop);
    expect(first.reads).toBeGreaterThan(0);
    for (let step = 0; step < 3; step++) {
        made.step();
        expect(
            readsOf(() => readFootingDepth(made.world, chest, chestColliders)),
        ).toEqual({ depth: first.depth, reads: 0 });
    }
    const floor = spawn(writer, {
        position: [site.x, placeY, site.z],
        traits: [makeRecord(HomePiece.Floor, cell)],
    });
    made.step();
    expect(readFootingDepth(made.world, chest, chestColliders)).toBe(0);
    const floorRecord = floor.get(PieceTrait);
    if (!floorRecord) throw new Error("Missing floor PieceTrait");
    addOrSetTrait(writer, floor, PieceTrait, {
        ...floorRecord,
        isStored: true,
    });
    made.step();
    expect(readFootingDepth(made.world, chest, chestColliders)).toBeCloseTo(
        drop,
    );
});

it("reads a chest's footing again after a move whose numbers would cancel in a sum", ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    standOnGround(made);
    const writer = requireAuthority(made.world);
    const high = at(70, 10, 70);
    spawn(writer, {
        position: [site.x, high[1] * levelMetres, site.z],
        traits: [makeRecord(HomePiece.Floor, high)],
    });
    const chest: Entity = spawn(writer, {
        position: [site.x, high[1] * levelMetres, site.z],
        traits: [makeRecord(HomePiece.Chest, high, false, 3)],
    });
    made.step();
    expect(readFootingDepth(made.world, chest, chestColliders)).toBe(0);
    const low = at(71, 1, 71);
    const placeY = low[1] * levelMetres;
    const chestRecord = chest.get(PieceTrait);
    if (!chestRecord) throw new Error("Missing chest PieceTrait");
    addOrSetTrait(writer, chest, PieceTrait, {
        ...chestRecord,
        x: low[0],
        y: low[1],
        z: low[2],
        quarterTurns: 0,
    });
    teleport(writer, chest, {
        position: { x: site.x + cellMetres, y: placeY, z: site.z + cellMetres },
    });
    made.step();
    expect(chest.get(TransformTrait)?.position.x).toBeCloseTo(
        site.x + cellMetres,
    );
    expect(readFootingDepth(made.world, chest, chestColliders)).toBeCloseTo(
        Math.max(-2, groundY - placeY),
    );
});

it("reads a chest's footing again after the ground is replaced", ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    const writer = requireAuthority(made.world);
    const cell = at(70, 1, 70);
    const placeY = cell[1] * levelMetres;
    const chest: Entity = spawn(writer, {
        position: [site.x, placeY, site.z],
        traits: [makeRecord(HomePiece.Chest, cell)],
    });
    standOnGround(made);
    made.step();
    expect(readFootingDepth(made.world, chest, chestColliders)).toBeLessThan(
        -0.1,
    );
    standOnGround(made, { height: () => placeY });
    made.step();
    expect(readFootingDepth(made.world, chest, chestColliders)).toBe(0);
});

it("reads a footing from the corners with ground under them, and none where no corner has", ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    const writer = requireAuthority(made.world);
    const cell = at(70, 1, 70);
    const placeY = cell[1] * levelMetres;
    const chest: Entity = spawn(writer, {
        position: [site.x, placeY, site.z],
        traits: [makeRecord(HomePiece.Chest, cell)],
    });
    standOnGround(made, { edge: site.x });
    made.step();
    expect(readFootingDepth(made.world, chest, chestColliders)).toBeCloseTo(
        groundY - placeY,
    );
    standOnGround(made, { edge: site.x - 5 });
    made.step();
    expect(readFootingDepth(made.world, chest, chestColliders)).toBe(0);
});

//  --- TownFootings batching, growth, warmup & sweep tests ---

it("batches stone, timber, crafting table and rotated two-post gate footings and warms both materials", async ({
    createTestWorld,
}) => {
    mockFadeDraw.warmed = 0;
    const made = makeSite(createTestWorld);
    standOnGround(made);
    const writer = requireAuthority(made.world);
    const placeY = groundY + 0.5;

    spawn(writer, {
        position: [site.x, placeY, site.z],
        traits: [makeRecord(HomePiece.Kiln, at(70, 1, 70))],
    });
    spawn(writer, {
        position: [site.x + 4, placeY, site.z],
        traits: [makeRecord(HomePiece.CraftingTable, at(72, 1, 70))],
    });
    spawn(writer, {
        position: [site.x + 6, placeY, site.z],
        traits: [makeRecord(HomePiece.GardenBed, at(73, 1, 70))],
    });
    spawn(writer, {
        position: [site.x + 8, placeY, site.z],
        rotation: [0, Math.PI / 2, 0],
        traits: [makeRecord(HomePiece.Gate, at(74, 1, 70), false, 1)],
    });
    made.step();

    await readyRendererForTest();
    const renderer = await create(
        <WorldProvider world={made.world}>
            <TownFootings />
        </WorldProvider>,
    );
    await act(async () => {
        await Promise.resolve();
        await renderer.advanceFrames(1, 1 / 60);
    });

    const root = renderer.scene.instance as unknown as Group;
    const stone = findBatch(root, Footing.Stone);
    const timber = findBatch(root, Footing.Timber);
    expect(stone.count).toBe(1);
    expect(stone.visible).toBe(true);
    expect(stone.castShadow).toBe(true);
    expect(stone.receiveShadow).toBe(true);
    //  1 crafting table + 1 garden bed + 2 gate posts = 4 timber footing boxes.
    expect(timber.count).toBe(4);
    expect(timber.visible).toBe(true);
    expect(timber.castShadow).toBe(true);
    expect(timber.receiveShadow).toBe(true);
    //  Both Stone and Timber materials warmed via listWarmModel.
    expect(mockFadeDraw.warmed).toBeGreaterThanOrEqual(2);

    //  Verify rotated gate's two post boxes sit along world x (posts are
    //  along local z, rotated 90 deg about y).
    const gateXPositions: number[] = [];
    const matrix = new Matrix4();
    const position = new Vector3();
    for (let index = 2; index < 4; index++) {
        timber.getMatrixAt(index, matrix);
        position.setFromMatrixPosition(matrix);
        expect(position.z).toBeCloseTo(site.z, 2);
        gateXPositions.push(position.x - (site.x + 8));
    }
    gateXPositions.sort((left, right) => left - right);
    expect(gateXPositions[0]).toBeLessThan(-1);
    expect(gateXPositions[1]).toBeGreaterThan(1);

    await act(() => renderer.unmount());
});

it("keeps a hidden copy of each footing's batch in the warm copies, so the first footing placed builds no program", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    await readyRendererForTest();
    const renderer = await create(
        <WorldProvider world={made.world}>
            <TownFootings />
        </WorldProvider>,
    );
    await act(async () => {
        await Promise.resolve();
        await renderer.advanceFrames(1, 1 / 60);
    });
    const root = renderer.scene.instance as unknown as Group;
    const warm = root.getObjectByName("warm copies");
    for (const footing of [Footing.Stone, Footing.Timber]) {
        const batch = findBatch(root, footing);
        //  The batch itself draws nothing yet, so no compile lists it.
        expect(batch.visible).toBe(false);
        const copies: InstancedMesh[] = [];
        warm?.traverse((object) => {
            if (
                object instanceof InstancedMesh &&
                object.material === batch.material
            )
                copies.push(object);
        });
        expect(
            copies.map((copy) => ({
                geometry: copy.geometry === batch.geometry,
                count: copy.count,
                castShadow: copy.castShadow,
                receiveShadow: copy.receiveShadow,
            })),
        ).toEqual([
            { geometry: true, count: 1, castShadow: true, receiveShadow: true },
        ]);
    }
    await act(() => renderer.unmount());
});

it("grows stone and timber batches past 64 instances and preserves transforms through removal", async ({
    createTestWorld,
}) => {
    mockFadeDraw.warmed = 0;
    const made = makeSite(createTestWorld);
    standOnGround(made);
    const writer = requireAuthority(made.world);
    const placeY = groundY + 0.5;

    const kilns: Entity[] = [];
    const chests: Entity[] = [];
    for (let index = 0; index < 65; index++) {
        const offsetX = (index % 13) * 4;
        const offsetZ = Math.floor(index / 13) * 4;
        kilns.push(
            spawn(writer, {
                position: [site.x + offsetX, placeY, site.z + offsetZ],
                traits: [makeRecord(HomePiece.Kiln, at(70 + index * 2, 1, 70))],
            }),
        );
        chests.push(
            spawn(writer, {
                position: [site.x + offsetX, placeY, site.z + 30 + offsetZ],
                traits: [
                    makeRecord(HomePiece.Chest, at(70 + index * 2, 1, 85)),
                ],
            }),
        );
    }
    made.step();

    await readyRendererForTest();
    const renderer = await create(
        <WorldProvider world={made.world}>
            <TownFootings />
        </WorldProvider>,
    );
    await act(async () => {
        await Promise.resolve();
        await renderer.advanceFrames(1, 1 / 60);
    });

    const root = renderer.scene.instance as unknown as Group;
    const stone = findBatch(root, Footing.Stone);
    const timber = findBatch(root, Footing.Timber);
    expect(stone.count).toBe(65);
    expect(stone.instanceMatrix.count).toBe(128);
    expect(stone.visible).toBe(true);
    expect(stone.castShadow).toBe(true);
    expect(stone.receiveShadow).toBe(true);
    expect(timber.count).toBe(65);
    expect(timber.instanceMatrix.count).toBe(128);
    expect(timber.visible).toBe(true);
    expect(timber.castShadow).toBe(true);
    expect(timber.receiveShadow).toBe(true);
    expect(mockFadeDraw.warmed).toBeGreaterThanOrEqual(2);

    //  Verify first and 65th transforms survived capacity doubling.
    const matrix = new Matrix4();
    const position = new Vector3();
    stone.getMatrixAt(0, matrix);
    position.setFromMatrixPosition(matrix);
    expect(position.x).toBeCloseTo(site.x, 2);
    stone.getMatrixAt(64, matrix);
    position.setFromMatrixPosition(matrix);
    expect(position.x).toBeCloseTo(site.x + (64 % 13) * 4, 2);
    expect(position.z).toBeCloseTo(site.z + Math.floor(64 / 13) * 4, 2);

    timber.getMatrixAt(64, matrix);
    position.setFromMatrixPosition(matrix);
    expect(position.x).toBeCloseTo(site.x + (64 % 13) * 4, 2);
    expect(position.z).toBeCloseTo(site.z + 30 + Math.floor(64 / 13) * 4, 2);

    //  Remove 10 stone and 10 timber pieces and verify counts drop cleanly.
    for (let index = 0; index < 10; index++) {
        destroy(writer, kilns[index]);
        destroy(writer, chests[index]);
    }
    made.step();
    await act(() => renderer.advanceFrames(1, 1 / 60));
    expect(findBatch(root, Footing.Stone).count).toBe(55);
    expect(findBatch(root, Footing.Timber).count).toBe(55);

    await act(() => renderer.unmount());
});

it("dissolves open-gate and rim footings in exact lockstep with HomeFadePieces across sweeps, overlaps, cold arrival and held pieces", async ({
    createTestWorld,
}) => {
    mockFadeDraw.warmed = 0;
    mockFadeDraw.isCold = false;
    mockFadeDraw.lastVectors.clear();
    const made = makeSite(createTestWorld);
    standOnGround(made);
    const writer = requireAuthority(made.world);
    const placeY = groundY + 0.5;

    const lantern = spawn(writer, {
        position: [site.x, groundY, site.z],
        traits: [],
    });

    //  An open gate near the 20 m sweep rim whose extended leaf gives a 5 m
    //  Box3 reach (much wider than its ~2 m closed collider), so rim stretch
    //  would diverge if footings recomputed reach from colliders.
    const gate = spawn(writer, {
        position: [site.x + 17.5, placeY, site.z],
        traits: [
            makeRecord(HomePiece.Gate, at(78, 1, 70)),
            LanternPieceTrait({ lantern }),
        ],
    });
    const OpenGateView = createExtendedFadingView(5);
    made.step();

    //  Two overlapping sweeps on the same lantern: fadeA leads, fadeB trails.
    const fadeA = spawn(writer, {
        traits: [
            HomeFadeTrait({
                siege: null,
                lantern,
                x: site.x,
                y: groundY,
                z: site.z,
                radius: 20,
                outAtSeconds: 100,
                backAtSeconds: -1,
                backForSeconds: 5,
            }),
        ],
    });
    spawn(writer, {
        traits: [
            HomeFadeTrait({
                siege: null,
                lantern,
                x: site.x,
                y: groundY,
                z: site.z,
                radius: 20,
                outAtSeconds: 101.5,
                backAtSeconds: -1,
                backForSeconds: 5,
            }),
        ],
    });

    setUnixSeconds(made.world, 102);
    await readyRendererForTest();
    const renderer = await create(
        <WorldProvider world={made.world}>
            <ClockTick />
            <HomeFadePieces />
            <OpenGateView entity={gate} />
            <TownFootings />
        </WorldProvider>,
    );
    await act(async () => {
        await Promise.resolve();
        await renderer.advanceFrames(1, 1 / 60);
    });

    //  The rows hand a piece to its exchange, and back, over the frames
    //  that warm, mount and attach it, each committed in its own act.
    const advance = async (frames = 4) => {
        for (let frame = 0; frame < frames; frame++)
            await act(() => renderer.advanceFrames(1, 1 / 60));
    };
    const root = renderer.scene.instance as unknown as Group;
    const assertLockstep = (expected: PieceSweepState, label: string) => {
        const pieceSweep = readDrawnPieceSweep(made.world, gate);
        expect(pieceSweep?.state, `${label} piece state`).toBe(expected);
        const timber = findBatch(root, Footing.Timber);
        const { twins, originals } = listSweepMeshes(root);
        if (expected === PieceSweepState.Whole) {
            expect(timber.count, `${label} whole batch`).toBe(2);
            expect(
                twins.length + originals.length,
                `${label} whole sweep`,
            ).toBe(0);
        } else if (expected === PieceSweepState.Sweeping) {
            expect(timber.count, `${label} sweeping batch`).toBe(0);
            if (mockFadeDraw.isCold) {
                expect(originals.length, `${label} cold originals`).toBe(2);
                expect(twins.length, `${label} cold twins`).toBe(0);
            } else {
                expect(twins.length, `${label} sweeping twins`).toBe(2);
                expect(originals.length, `${label} sweeping originals`).toBe(0);
                for (const twin of twins) {
                    const edge = twin.userData.edge as Vector4 | undefined;
                    expect(edge?.z, `${label} exact rim edge`).toBeCloseTo(
                        pieceSweep?.vector.z ?? Number.NaN,
                        5,
                    );
                }
            }
        } else {
            expect(timber.count, `${label} gone batch`).toBe(0);
            expect(twins.length + originals.length, `${label} gone sweep`).toBe(
                0,
            );
        }
    };

    //  Before arrival.home (t = 102, edge = 0): Whole.
    assertLockstep(PieceSweepState.Whole, "t=102 whole");

    //  Cold arrival at the rim (t = 105.0, edge crosses gate): the rows
    //  keep the piece whole until its twins warm, and its footing with it.
    mockFadeDraw.isCold = true;
    setUnixSeconds(made.world, 105.0);
    await advance();
    assertLockstep(PieceSweepState.Whole, "t=105.0 cold whole");

    //  Twins finish warming on next frame: swaps onto twins with exact rim edge.
    mockFadeDraw.isCold = false;
    setUnixSeconds(made.world, 105.2);
    await advance();
    assertLockstep(PieceSweepState.Sweeping, "t=105.2 warm sweeping");

    //  Past the rim (t = 107.0): Gone in both piece and footing.
    setUnixSeconds(made.world, 107.0);
    await advance();
    assertLockstep(PieceSweepState.Gone, "t=107.0 gone");

    //  Sweep back (fadeA starts returning at 107.5; fadeB also returns).
    setTraitForTest(fadeA, HomeFadeTrait, {
        siege: null,
        lantern,
        x: site.x,
        y: groundY,
        z: site.z,
        radius: 20,
        outAtSeconds: 100,
        backAtSeconds: 107.5,
        backForSeconds: 5,
    });
    //  Find fadeB and return it together so the outermost edge draws back.
    for (const entity of made.world.query(HomeFadeTrait)) {
        if (entity === fadeA) continue;
        setTraitForTest(entity, HomeFadeTrait, {
            siege: null,
            lantern,
            x: site.x,
            y: groundY,
            z: site.z,
            radius: 20,
            outAtSeconds: 101.5,
            backAtSeconds: 107.5,
            backForSeconds: 5,
        });
    }
    setUnixSeconds(made.world, 108.1);
    await advance();
    assertLockstep(PieceSweepState.Sweeping, "t=108.1 sweep-back rim");

    //  Fully returned at t = 113.0: Whole again.
    setUnixSeconds(made.world, 113.0);
    await advance();
    assertLockstep(PieceSweepState.Whole, "t=113.0 restored");

    //  Held piece hides its footing immediately even with no active sweep.
    addTrait(writer, gate, HomeHeldTrait);
    await advance(1);
    expect(findBatch(root, Footing.Timber).count).toBe(0);
    removeTrait(writer, gate, HomeHeldTrait);
    await advance(1);
    expect(findBatch(root, Footing.Timber).count).toBe(2);

    await act(() => renderer.unmount());
});

it("performs zero batch uploads on steady night frames, steady sweeping frames and worlds with no footed pieces", async ({
    createTestWorld,
}) => {
    mockFadeDraw.isCold = false;
    const made = makeSite(createTestWorld);
    standOnGround(made);
    const writer = requireAuthority(made.world);
    const placeY = groundY + 0.5;

    const sweptLantern = spawn(writer, {
        position: [site.x, groundY, site.z],
        traits: [],
    });
    const calmLantern = spawn(writer, {
        position: [site.x + 80, groundY, site.z],
        traits: [],
    });

    const sweptChest = spawn(writer, {
        position: [site.x + 8, placeY, site.z],
        traits: [
            makeRecord(HomePiece.Chest, at(74, 1, 70)),
            LanternPieceTrait({ lantern: sweptLantern }),
        ],
    });
    //  Unswept neighbour home with 10 stone + 10 timber footings.
    for (let index = 0; index < 10; index++) {
        spawn(writer, {
            position: [site.x + 80 + index * 3, placeY, site.z],
            traits: [
                makeRecord(HomePiece.Kiln, at(110 + index * 2, 1, 70)),
                LanternPieceTrait({ lantern: calmLantern }),
            ],
        });
        spawn(writer, {
            position: [site.x + 80 + index * 3, placeY, site.z + 4],
            traits: [
                makeRecord(HomePiece.Chest, at(110 + index * 2, 1, 72)),
                LanternPieceTrait({ lantern: calmLantern }),
            ],
        });
    }

    made.step();
    spawn(writer, {
        traits: [
            HomeFadeTrait({
                siege: null,
                lantern: sweptLantern,
                x: site.x,
                y: groundY,
                z: site.z,
                radius: 30,
                outAtSeconds: 200,
                backAtSeconds: -1,
                backForSeconds: 5,
            }),
        ],
    });

    const ChestFadingView = createExtendedFadingView(1);
    setUnixSeconds(made.world, 202);
    await readyRendererForTest();
    const renderer = await create(
        <WorldProvider world={made.world}>
            <ClockTick />
            <HomeFadePieces />
            <ChestFadingView entity={sweptChest} />
            <TownFootings />
        </WorldProvider>,
    );
    await act(async () => {
        await Promise.resolve();
        await renderer.advanceFrames(1, 1 / 60);
    });

    const root = renderer.scene.instance as unknown as Group;
    const stone = findBatch(root, Footing.Stone);
    const timber = findBatch(root, Footing.Timber);
    expect(stone.count).toBe(10);
    expect(timber.count).toBe(11);

    const stoneUploads = spyMatrixUploads(stone);
    const timberUploads = spyMatrixUploads(timber);

    //  1. Advance 10 frames while sweptChest is still Whole: 0 uploads.
    for (let step = 0; step < 10; step++) {
        setUnixSeconds(made.world, 202 + step * 0.05);
        await act(() => renderer.advanceFrames(1, 1 / 60));
    }
    expect(stoneUploads.count).toBe(0);
    expect(timberUploads.count).toBe(0);

    //  2. Cross into Sweeping (t = 204.3): only timber uploads ONCE. The
    //  rows hand the piece to its exchange over the frames that warm,
    //  mount and attach it.
    setUnixSeconds(made.world, 204.3);
    for (let frame = 0; frame < 4; frame++)
        await act(() => renderer.advanceFrames(1, 1 / 60));
    expect(readDrawnPieceSweep(made.world, sweptChest)?.state).toBe(
        PieceSweepState.Sweeping,
    );
    expect(timber.count).toBe(10);
    expect(stoneUploads.count).toBe(0);
    expect(timberUploads.count).toBe(1);

    //  3. Steady frames while remaining Sweeping: 0 batch uploads, and 0
    //  redundant footing wearTwins calls when the edge does not move.
    timberUploads.count = 0;
    mockFadeDraw.footingWearCalls = 0;
    for (let step = 0; step < 5; step++) {
        await act(() => renderer.advanceFrames(1, 0));
    }
    expect(stoneUploads.count).toBe(0);
    expect(timberUploads.count).toBe(0);
    expect(mockFadeDraw.footingWearCalls).toBe(0);

    //  4. Cross into Gone and hold 15 steady night frames: 0 uploads on
    //  either batch while the neighbour's 10 stone + 10 timber stay intact.
    setUnixSeconds(made.world, 208);
    await act(() => renderer.advanceFrames(1, 1 / 60));
    expect(readDrawnPieceSweep(made.world, sweptChest)?.state).toBe(
        PieceSweepState.Gone,
    );
    stoneUploads.count = 0;
    timberUploads.count = 0;
    for (let step = 0; step < 15; step++) {
        setUnixSeconds(made.world, 208.5 + step * 0.5);
        await act(() => renderer.advanceFrames(1, 1 / 60));
    }
    expect(stoneUploads.count).toBe(0);
    expect(timberUploads.count).toBe(0);
    expect(stone.count).toBe(10);
    expect(timber.count).toBe(10);

    await act(() => renderer.unmount());

    //  5. World with no footed pieces (walls only): zero idle uploads across ticks.
    const bare = makeSite(createTestWorld);
    standOnGround(bare);
    const bareWriter = requireAuthority(bare.world);
    spawn(bareWriter, {
        position: [site.x, placeY, site.z],
        traits: [makeRecord(HomePiece.Wall, at(70, 1, 70))],
    });
    bare.step();
    const bareRenderer = await create(
        <WorldProvider world={bare.world}>
            <TownFootings />
        </WorldProvider>,
    );
    await act(() => bareRenderer.advanceFrames(1, 1 / 60));
    const bareRoot = bareRenderer.scene.instance as unknown as Group;
    const bareStoneUploads = spyMatrixUploads(
        findBatch(bareRoot, Footing.Stone),
    );
    const bareTimberUploads = spyMatrixUploads(
        findBatch(bareRoot, Footing.Timber),
    );
    for (let step = 0; step < 5; step++) {
        bare.step();
        await act(() => bareRenderer.advanceFrames(1, 1 / 60));
    }
    expect(bareStoneUploads.count).toBe(0);
    expect(bareTimberUploads.count).toBe(0);
    await act(() => bareRenderer.unmount());
});

it("updates a stationary sweep's twin transform when ground or piece pose changes without moving the edge", async ({
    createTestWorld,
}) => {
    mockFadeDraw.isCold = false;
    const made = makeSite(createTestWorld);
    standOnGround(made, { height: () => groundY });
    const writer = requireAuthority(made.world);
    const placeY = groundY + 0.5;

    const lantern = spawn(writer, {
        position: [site.x, groundY, site.z],
        traits: [],
    });
    const chest = spawn(writer, {
        position: [site.x + 8, placeY, site.z],
        traits: [
            makeRecord(HomePiece.Chest, at(74, 1, 70)),
            LanternPieceTrait({ lantern }),
        ],
    });
    made.step();
    spawn(writer, {
        traits: [
            HomeFadeTrait({
                siege: null,
                lantern,
                x: site.x,
                y: groundY,
                z: site.z,
                radius: 30,
                outAtSeconds: 200,
                backAtSeconds: -1,
                backForSeconds: 5,
            }),
        ],
    });

    const ChestFadingView = createExtendedFadingView(1);
    setUnixSeconds(made.world, 204.3);
    await readyRendererForTest();
    const renderer = await create(
        <WorldProvider world={made.world}>
            <ClockTick />
            <HomeFadePieces />
            <ChestFadingView entity={chest} />
            <TownFootings />
        </WorldProvider>,
    );
    //  The rows hand the piece to its exchange over the frames that warm,
    //  mount and attach it.
    for (let frame = 0; frame < 4; frame++)
        await act(async () => {
            await Promise.resolve();
            await renderer.advanceFrames(1, 1 / 60);
        });

    const root = renderer.scene.instance as unknown as Group;
    const readSweepTwinDepth = () => {
        const sweepGroup = root.getObjectByName("home-footing-sweeps");
        if (!sweepGroup) throw new Error("Missing sweep group");
        const twins: Mesh[] = [];
        sweepGroup.traverse((child) => {
            if (child instanceof Mesh && child.userData.isFadeTwin === true) {
                twins.push(child);
            }
        });
        expect(twins.length).toBe(1);
        const position = new Vector3();
        const scale = new Vector3();
        const matrix = new Matrix4().copy(twins[0].matrix);
        matrix.decompose(position, twins[0].quaternion.clone(), scale);
        return {
            depth: Math.round(Math.abs(scale.y) * 100) / 100,
            centerY: Math.round((position.y - groundY) * 100) / 100,
        };
    };

    expect(readDrawnPieceSweep(made.world, chest)?.state).toBe(
        PieceSweepState.Sweeping,
    );
    expect(readSweepTwinDepth().depth).toBeCloseTo(0.5, 2);

    //  Stationary frames with unchanged geometry perform zero wearTwins calls.
    mockFadeDraw.footingWearCalls = 0;
    for (let step = 0; step < 3; step++) {
        await act(() => renderer.advanceFrames(1, 0));
    }
    expect(mockFadeDraw.footingWearCalls).toBe(0);

    //  Lower the ground under the chest by 0.7 m while keeping the sweep edge
    //  completely stationary: the visible twin must update to the 1.2 m depth.
    standOnGround(made, { height: () => groundY - 0.7 });
    await act(() => renderer.advanceFrames(1, 0));
    expect(mockFadeDraw.footingWearCalls).toBe(1);
    expect(readSweepTwinDepth().depth).toBeCloseTo(1.2, 2);

    //  Subsequent stationary frames with no further geometry changes do zero work.
    mockFadeDraw.footingWearCalls = 0;
    for (let step = 0; step < 3; step++) {
        await act(() => renderer.advanceFrames(1, 0));
    }
    expect(mockFadeDraw.footingWearCalls).toBe(0);

    //  Raise the chest itself by 0.4 m while keeping the sweep edge stationary:
    //  the visible twin must update to 1.6 m depth.
    const currentTransform = chest.get(TransformTrait);
    if (!currentTransform) throw new Error("Missing chest TransformTrait");
    setTraitForTest(chest, TransformTrait, {
        position: new Vector3(site.x + 8, placeY + 0.4, site.z),
        rotation: new Quaternion(
            currentTransform.rotation.x,
            currentTransform.rotation.y,
            currentTransform.rotation.z,
            currentTransform.rotation.w,
        ),
        scale: new Vector3(
            currentTransform.scale.x,
            currentTransform.scale.y,
            currentTransform.scale.z,
        ),
    });
    await act(() => renderer.advanceFrames(1, 0));
    expect(mockFadeDraw.footingWearCalls).toBe(1);
    expect(readSweepTwinDepth().depth).toBeCloseTo(1.6, 2);

    await act(() => renderer.unmount());
});

it("keeps readDrawnPieceSweep read-only with one draw per piece across both callback orders and remounts", async ({
    createTestWorld,
}) => {
    mockFadeDraw.isCold = false;
    const made = makeSite(createTestWorld);
    standOnGround(made);
    const writer = requireAuthority(made.world);
    const placeY = groundY + 0.5;

    const lantern = spawn(writer, {
        position: [site.x, groundY, site.z],
        traits: [],
    });
    const chest = spawn(writer, {
        position: [site.x + 8, placeY, site.z],
        traits: [
            makeRecord(HomePiece.Chest, at(74, 1, 70)),
            LanternPieceTrait({ lantern }),
        ],
    });
    made.step();
    spawn(writer, {
        traits: [
            HomeFadeTrait({
                siege: null,
                lantern,
                x: site.x,
                y: groundY,
                z: site.z,
                radius: 30,
                outAtSeconds: 200,
                backAtSeconds: -1,
                backForSeconds: 5,
            }),
        ],
    });

    const ChestFadingView = createExtendedFadingView(1);
    setUnixSeconds(made.world, 204.3);
    await readyRendererForTest();

    //  Case 1: TownFootings mounted BEFORE HomeFadePieces so TownFootings reads
    //  readDrawnPieceSweep ahead of HomeFadePieces on every frame.
    const beforeRenderer = await create(
        <WorldProvider world={made.world}>
            <ClockTick />
            <TownFootings />
            <HomeFadePieces />
            <ChestFadingView entity={chest} />
        </WorldProvider>,
    );
    //  The rows hand the piece to its exchange over the frames that warm,
    //  mount and attach it.
    for (let frame = 0; frame < 3; frame++)
        await act(async () => {
            await Promise.resolve();
            await beforeRenderer.advanceFrames(1, 1 / 60);
        });
    mockFadeDraw.pieceWearCalls = 0;
    mockFadeDraw.footingWearCalls = 0;
    await act(() => beforeRenderer.advanceFrames(1, 1 / 60));
    expect(mockFadeDraw.pieceWearCalls).toBe(1);
    expect(mockFadeDraw.footingWearCalls).toBe(1);
    expect(readDrawnPieceSweep(made.world, chest)?.state).toBe(
        PieceSweepState.Sweeping,
    );
    //  Extra direct calls to readDrawnPieceSweep cause zero wearTwins calls.
    mockFadeDraw.pieceWearCalls = 0;
    for (let call = 0; call < 3; call++) {
        expect(readDrawnPieceSweep(made.world, chest)?.state).toBe(
            PieceSweepState.Sweeping,
        );
    }
    expect(mockFadeDraw.pieceWearCalls).toBe(0);

    //  Advance another frame with a moving edge: still exactly 1 draw per piece.
    setUnixSeconds(made.world, 204.5);
    await act(() => beforeRenderer.advanceFrames(1, 1 / 60));
    expect(mockFadeDraw.pieceWearCalls).toBe(1);
    await act(() => beforeRenderer.unmount());

    //  Case 2: HomeFadePieces mounted BEFORE TownFootings, then remount
    //  TownFootings mid-sweep.
    const afterRenderer = await create(
        <WorldProvider world={made.world}>
            <ClockTick />
            <HomeFadePieces />
            <ChestFadingView entity={chest} />
            <TownFootings key="first" />
        </WorldProvider>,
    );
    setUnixSeconds(made.world, 204.35);
    for (let frame = 0; frame < 3; frame++)
        await act(async () => {
            await Promise.resolve();
            await afterRenderer.advanceFrames(1, 1 / 60);
        });
    mockFadeDraw.pieceWearCalls = 0;
    await act(() => afterRenderer.advanceFrames(1, 1 / 60));
    expect(readDrawnPieceSweep(made.world, chest)?.state).toBe(
        PieceSweepState.Sweeping,
    );
    expect(mockFadeDraw.pieceWearCalls).toBe(1);

    await act(async () => {
        await afterRenderer.update(
            <WorldProvider world={made.world}>
                <ClockTick />
                <HomeFadePieces />
                <ChestFadingView entity={chest} />
                <TownFootings key="remounted" />
            </WorldProvider>,
        );
        await Promise.resolve();
    });
    mockFadeDraw.pieceWearCalls = 0;
    setUnixSeconds(made.world, 204.4);
    await act(() => afterRenderer.advanceFrames(1, 1 / 60));
    expect(readDrawnPieceSweep(made.world, chest)?.state).toBe(
        PieceSweepState.Sweeping,
    );
    expect(mockFadeDraw.pieceWearCalls).toBe(1);
    const remountRoot = afterRenderer.scene.instance as unknown as Group;
    expect(findBatch(remountRoot, Footing.Timber).count).toBe(0);
    await act(() => afterRenderer.unmount());
});

it("avoids depth recomputations and ground reads when HomeGoneTrait or HomeHeldTrait toggles during a night sweep", async ({
    createTestWorld,
}) => {
    mockFadeDraw.isCold = false;
    const made = makeSite(createTestWorld);
    let groundReads = 0;
    const chests: Entity[] = [];
    for (let index = 0; index < 4; index++) {
        chests.push(mustStand(made, HomePiece.Chest, at(76 + index, 0, 75)));
    }
    //  Drop the ground surface 0.5 m under the standing chests so each needs a
    //  timber footing while keeping its real physics body for fade.ts.
    standOnGround(made, {
        height: () => groundY - 0.5,
        onRead: () => groundReads++,
    });
    made.step();

    const ChestFadingView = createExtendedFadingView(1);
    await readyRendererForTest();
    const renderer = await create(
        <WorldProvider world={made.world}>
            <ClockTick />
            <HomeFadePieces />
            {chests.map((entity) => (
                <ChestFadingView key={entity} entity={entity} />
            ))}
            <TownFootings />
        </WorldProvider>,
    );
    await act(async () => {
        await Promise.resolve();
        await renderer.advanceFrames(1, 1 / 60);
    });
    const root = renderer.scene.instance as unknown as Group;
    const timber = findBatch(root, Footing.Timber);
    expect(timber.count).toBe(4);
    expect(groundReads).toBeGreaterThan(0);

    //  Step a real room sweep (fade.ts takePiece / returnPiece adds and removes
    //  HomeGoneTrait on each tick): zero ground height recomputations!
    const writer = requireAuthority(made.world);
    spawn(writer, {
        traits: [
            HomeFadeTrait({
                siege: null,
                lantern: made.lantern,
                x: site.x,
                y: groundY,
                z: site.z,
                radius: 30,
                outAtSeconds: 1_800_000_000,
                backAtSeconds: 1_800_000_020,
                backForSeconds: 5,
            }),
        ],
    });
    groundReads = 0;
    let sawGoneTrait = false;
    for (let second = 1; second <= 28; second++) {
        setUnixSeconds(made.world, 1_800_000_000 + second);
        made.step();
        if (chests.some((entity) => entity.has(HomeGoneTrait))) {
            sawGoneTrait = true;
        }
        await act(() => renderer.advanceFrames(1, 1 / 60));
    }
    expect(sawGoneTrait).toBe(true);
    expect(chests.every((entity) => !entity.has(HomeGoneTrait))).toBe(true);
    expect(timber.count).toBe(4);
    expect(groundReads).toBe(0);

    //  Toggling HomeHeldTrait hides and restores the footing without clearing
    //  cached depths or reading ground again.
    groundReads = 0;
    addTrait(writer, chests[0], HomeHeldTrait);
    await act(() => renderer.advanceFrames(1, 1 / 60));
    expect(timber.count).toBe(3);
    removeTrait(writer, chests[0], HomeHeldTrait);
    await act(() => renderer.advanceFrames(1, 1 / 60));
    expect(timber.count).toBe(4);
    expect(groundReads).toBe(0);

    await act(() => renderer.unmount());
});

it("reads the shared piece snapshot once per footings rebuild across 50 footed pieces", async ({
    createTestWorld,
}) => {
    mockFadeDraw.isCold = false;
    const made = makeSite(createTestWorld);
    standOnGround(made, { height: () => groundY - 0.5 });
    const writer = requireAuthority(made.world);

    const chests: Entity[] = [];
    for (let index = 0; index < 50; index++) {
        const cx = 60 + (index % 10) * 2;
        const cz = 60 + Math.floor(index / 10) * 2;
        chests.push(
            spawn(writer, {
                position: [
                    site.x + (index % 10) * 3,
                    groundY,
                    site.z + Math.floor(index / 10) * 3,
                ],
                traits: [makeRecord(HomePiece.Chest, at(cx, 0, cz))],
            }),
        );
    }
    made.step();

    await readyRendererForTest();
    const renderer = await create(
        <WorldProvider world={made.world}>
            <TownFootings />
        </WorldProvider>,
    );

    const querySpy = vi.spyOn(made.world, "query");
    await act(() => renderer.advanceFrames(1, 1 / 60));
    const arrivalQueries = querySpy.mock.calls.length;

    const root = renderer.scene.instance as unknown as Group;
    const timber = findBatch(root, Footing.Timber);
    expect(timber.count).toBe(50);
    //  One snapshot read (4 tracking drains + 1 ground read) for all 50
    //  footings (vs > 200 when readFootingDepth drained the snapshot per piece).
    expect(arrivalQueries).toBeLessThanOrEqual(10);

    //  Subsequent piece-change rebuild also drains the snapshot once.
    const wall = spawn(writer, {
        position: [site.x - 10, groundY, site.z - 10],
        traits: [makeRecord(HomePiece.Wall, at(50, 0, 50))],
    });
    made.step();
    querySpy.mockClear();
    await act(() => renderer.advanceFrames(1, 1 / 60));
    expect(querySpy.mock.calls.length).toBeLessThanOrEqual(10);
    expect(timber.count).toBe(50);

    //  Standalone readFootingDepth keeps immediate invalidation.
    destroy(writer, wall);
    made.step();
    expect(readFootingDepth(made.world, chests[0], chestColliders)).toBeCloseTo(
        -0.5,
        2,
    );

    querySpy.mockRestore();
    await act(() => renderer.unmount());
});
