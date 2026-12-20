// @vitest-environment jsdom
import { useThree } from "@react-three/fiber";
import { act, create } from "@react-three/test-renderer";
import {
    readyRendererForTest,
    TransformTrait,
    WorldProvider,
    type EntityViewProps,
    type ModelViewProps,
} from "@spawnite/engine";
import { PieceTrait } from "@spawnite/engine/building";
import {
    addTrait,
    destroy,
    removeTrait,
    requireAuthority,
    setTrait,
    spawn,
    type Entity,
} from "@spawnite/engine/core";
import { it, setUnixSeconds } from "@spawnite/engine/testing";
import { memo, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
    Box3,
    BoxGeometry,
    Group,
    type Material,
    Mesh,
    MeshStandardMaterial,
    type Vector4,
} from "three";
import { expect, vi } from "vitest";
import { game } from "../../src/game";
import { DoorTrait } from "../../src/home/doors";
import {
    HomeFadeTrait,
    homeFadeAfterSeconds,
    homeFadeSeconds,
} from "../../src/home/fade";
import { fadeKey } from "../../src/home/fadeLook";
import {
    areRowDrawsWarm,
    dressSweepMaterial,
    readListedRowWarmKeys,
    readPendingRowWarmCount,
    resetRowWarmStateForTest,
} from "../../src/home/HomeFadeDraw";
import {
    HomeFadePieces,
    loadFadeDraw,
    PieceSweepState,
    readDrawnPieceSweep,
    readRowReach,
    WarmFadeTwins,
    withHomeFade,
} from "../../src/home/HomeFadeViews";
import {
    listRowWarmDraws,
    readRowDrawWarmKey,
} from "../../src/home/pieceDraws";
import { Facing, HomePiece } from "../../src/home/pieces";
import { TableTier } from "../../src/home/table";
import {
    HomeHeldTrait,
    RoofOwnerTrait,
    TableTierTrait,
} from "../../src/home/traits";
import { LanternPieceTrait } from "../../src/lantern/save";
import "../../src/models";

//  Track active hidePieceDraws holds and mounted PieceDrawsView exchanges so
//  each frame boundary (cold warm gate, Whole -> Sweeping -> Gone -> Sweeping
//  -> Whole, late join while held across Door/Torch/Chest, forward exchange
//  first frame, cold replacement on a mounted exchange, and cached rim reach)
//  proves zero whole-row flashes and zero split live-part handoffs.
const spyState = vi.hoisted(() => ({
    /** Whether the page's first list of draws to warm comes back empty, so
     *  a draw stays cold until a piece asks for it. */
    initialWarmEmpty: false,
    deferExchangeMount: false,
    activeHides: new Map<Entity, number>(),
    mountedExchanges: new Map<
        Entity,
        { group: Group; mesh: Mesh; plainMat: Material; dressedMat: Material }
    >(),
    hideLog: [] as string[],
    flushListeners: new Set<() => void>(),
    loadingHolds: new Map<string, boolean>(),
    blockedWarmModels: new Set<string>(),
}));

vi.mock("@spawnite/engine", async (importOriginal) => {
    const engine = await importOriginal<typeof import("@spawnite/engine")>();
    const { BoxGeometry: ThreeBox, MeshStandardMaterial: ThreeMat } =
        await import("three");
    const box = new ThreeBox();
    const materials = new Map<string, InstanceType<typeof ThreeMat>>();
    return {
        ...engine,
        //  The rows' warm copies load no model file in jsdom.
        InstancedModel: () => null,
        useLoadingHold: (name: string, isHeld: boolean) => {
            spyState.loadingHolds.set(name, isHeld);
        },
        ModelView: ({ name, material }: ModelViewProps) => {
            if (spyState.blockedWarmModels.has(name)) return null;
            let source = materials.get(name);
            if (!source) {
                source = Object.assign(new ThreeMat(), { name });
                materials.set(name, source);
            }
            const worn =
                typeof material === "function"
                    ? material(source)
                    : (material ?? source);
            return <mesh geometry={box} material={worn} />;
        },
    };
});

vi.mock("../../src/home/pieceDraws", async (importOriginal) => {
    const actual =
        await importOriginal<typeof import("../../src/home/pieceDraws")>();
    return {
        ...actual,
        listRowWarmDraws: () =>
            spyState.initialWarmEmpty ? [] : actual.listRowWarmDraws(),
    };
});

vi.mock("@spawnite/engine/building", async (importOriginal) => {
    const actual =
        await importOriginal<typeof import("@spawnite/engine/building")>();
    return {
        ...actual,
        hidePieceDraws: (world: unknown, entity: Entity) => {
            void world;
            const prev = spyState.activeHides.get(entity) ?? 0;
            spyState.activeHides.set(entity, prev + 1);
            spyState.hideLog.push(`hide:${entity.id()}`);
            let released = false;
            return () => {
                if (released) return;
                released = true;
                const cur = spyState.activeHides.get(entity) ?? 0;
                if (cur <= 1) spyState.activeHides.delete(entity);
                else spyState.activeHides.set(entity, cur - 1);
                spyState.hideLog.push(`release:${entity.id()}`);
            };
        },
        PieceDrawsView: function MockPieceDrawsView({
            entity,
            dressMaterial,
            ref,
        }: {
            entity: Entity;
            dressMaterial?: (worn: Material) => Material;
            ref?: ((group: Group | null) => void) | { current: Group | null };
        }) {
            const groupRef = useRef<Group | null>(null);
            const [flushTick, setFlushTick] = useState(0);
            useEffect(() => {
                const bump = () => setFlushTick((tick) => tick + 1);
                spyState.flushListeners.add(bump);
                return () => {
                    spyState.flushListeners.delete(bump);
                };
            }, []);
            useLayoutEffect(() => {
                if (spyState.deferExchangeMount) return;
                const group = new Group();
                group.name = `exchange-${entity.id()}`;
                const tier = entity.get(TableTierTrait)?.tier;
                const plainMat = Object.assign(new MeshStandardMaterial(), {
                    name: tier ? `home-crafting-table-${tier}` : "home-wall",
                });
                const dressedMat = dressMaterial
                    ? dressMaterial(plainMat)
                    : plainMat;
                const mesh = new Mesh(new BoxGeometry(), dressedMat);
                mesh.name = plainMat.name;
                group.add(mesh);
                groupRef.current = group;
                spyState.mountedExchanges.set(entity, {
                    group,
                    mesh,
                    plainMat,
                    dressedMat,
                });
                spyState.hideLog.push(`mount-exchange:${entity.id()}`);
                if (typeof ref === "function") ref(group);
                else if (ref) ref.current = group;
                return () => {
                    spyState.mountedExchanges.delete(entity);
                    spyState.hideLog.push(`unmount-exchange:${entity.id()}`);
                    if (typeof ref === "function") ref(null);
                    else if (ref) ref.current = null;
                    groupRef.current = null;
                };
            }, [entity, dressMaterial, ref, flushTick]);
            return null;
        },
    };
});

//  Load the real sweep dissolve drawing code so `dressSweepMaterial` returns
//  real dissolve twins and `stampSweepVector` stamps `fadeKey` from `fadeLook`.
await loadFadeDraw();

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

function resetSpies() {
    spyState.initialWarmEmpty = false;
    spyState.deferExchangeMount = false;
    spyState.activeHides.clear();
    spyState.mountedExchanges.clear();
    spyState.hideLog.length = 0;
    spyState.loadingHolds.clear();
    spyState.blockedWarmModels.clear();
}

it("keeps a cold row piece whole until WarmFadeTwins lists every eligible (model, paint) pair, unmounts its source models, and opens the warm gate (order-independent)", async ({
    createTestWorld,
}) => {
    await readyRendererForTest();
    resetSpies();
    //  Isolate the warm registry so this cold-start check passes regardless of
    //  test execution order (`--sequence.shuffle`).
    resetRowWarmStateForTest();

    const made = createTestWorld({ plugins: game.plugins });
    const writer = requireAuthority(made.world);
    const startUnix = 500;
    const lantern = spawn(writer, { position: [0, 0, 0] });
    const wall = spawn(writer, {
        position: [10, 0, 0],
        traits: [
            LanternPieceTrait({ lantern }),
            PieceTrait({
                piece: HomePiece.Wall,
                x: 5,
                y: 0,
                z: 0,
                quarterTurns: 0,
                variant: Facing.Blackwood,
                placedBy: "ada",
                isStored: false,
                storedBy: "",
            }),
        ],
    });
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
                backAtSeconds: -1,
                backForSeconds: homeFadeSeconds,
            }),
        ],
    });
    setUnixSeconds(
        made.world,
        startUnix + homeFadeAfterSeconds + homeFadeSeconds * 0.5,
    );

    //  Before WarmFadeTwins has warmed this paint, the warm gate leaves rows
    //  whole (no exchange mounts, no hide hold, and committed sweep state
    //  stays Whole so footings and fills stay in sync with the visible body).
    const stepRef: { current: (() => void) | null } = { current: null };
    const renderer = await create(
        <WorldProvider world={made.world}>
            <ClockDriver stepRef={stepRef} />
            <HomeFadePieces />
        </WorldProvider>,
    );
    await advanceClock(renderer, stepRef, 2);
    expect(readDrawnPieceSweep(made.world, wall)?.state).toBe(
        PieceSweepState.Whole,
    );
    expect(spyState.mountedExchanges.has(wall)).toBe(false);
    expect(spyState.activeHides.has(wall)).toBe(false);

    //  Mount WarmFadeTwins: on frame 1 twins list (still inside warmFrames),
    //  then once warmFrames elapse EVERY eligible (model, paint) pair is listed,
    //  all source WarmRowDrawModel copies unmount (pending === 0), and the
    //  wall's exchange mounts.
    await act(async () => {
        await renderer.update(
            <WorldProvider world={made.world}>
                <ClockDriver stepRef={stepRef} />
                <WarmFadeTwins />
                <HomeFadePieces />
            </WorldProvider>,
        );
    });
    await advanceClock(renderer, stepRef, 1);
    expect(spyState.mountedExchanges.has(wall)).toBe(false);
    await advanceClock(renderer, stepRef, 6);

    const eligibleKeys = new Set(listRowWarmDraws().map((draw) => draw.key));
    expect(eligibleKeys.size).toBe(33);
    expect(readListedRowWarmKeys()).toEqual(eligibleKeys);
    expect(readPendingRowWarmCount()).toBe(0);
    expect(spyState.mountedExchanges.has(wall)).toBe(true);

    await act(() => renderer.unmount());
});

it("transitions Whole -> Sweeping -> Gone -> Sweeping -> Whole without gaps and dresses exchanges in real twins with fadeKey", async ({
    createTestWorld,
}) => {
    await readyRendererForTest();
    resetSpies();

    const made = createTestWorld({ plugins: game.plugins });
    const writer = requireAuthority(made.world);
    const startUnix = 1_000;
    setUnixSeconds(made.world, startUnix);

    const lantern = spawn(writer, { position: [0, 0, 0] });
    const wall = spawn(writer, {
        position: [10, 0, 0],
        traits: [
            LanternPieceTrait({ lantern }),
            PieceTrait({
                piece: HomePiece.Wall,
                x: 5,
                y: 0,
                z: 0,
                quarterTurns: 0,
                variant: Facing.Blackwood,
                placedBy: "ada",
                isStored: false,
                storedBy: "",
            }),
        ],
    });
    const windowPiece = spawn(writer, {
        position: [12, 0, 0],
        traits: [
            LanternPieceTrait({ lantern }),
            PieceTrait({
                piece: HomePiece.Window,
                x: 6,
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
    const roof = spawn(writer, {
        position: [14, 0, 0],
        traits: [
            LanternPieceTrait({ lantern }),
            PieceTrait({
                piece: HomePiece.GableRoof,
                x: 7,
                y: 0,
                z: 0,
                quarterTurns: 0,
                variant: Facing.Wood,
                placedBy: "ada",
                isStored: false,
                storedBy: "",
            }),
            RoofOwnerTrait({ owner: "ada" }),
        ],
    });

    const stepRef: { current: (() => void) | null } = { current: null };
    const renderer = await create(
        <WorldProvider world={made.world}>
            <ClockDriver stepRef={stepRef} />
            <WarmFadeTwins />
            <HomeFadePieces />
        </WorldProvider>,
    );

    //  Step past warmFrames before starting the sweep.
    await advanceClock(renderer, stepRef, 7);
    expect(spyState.mountedExchanges.size).toBe(0);
    expect(readDrawnPieceSweep(made.world, wall)?.state).toBe(
        PieceSweepState.Whole,
    );
    expect(readDrawnPieceSweep(made.world, windowPiece)?.state).toBe(
        PieceSweepState.Whole,
    );
    expect(readDrawnPieceSweep(made.world, roof)?.state).toBe(
        PieceSweepState.Whole,
    );

    //  1. Sweep crosses wall at 10 m: Sweeping mounts exchange with real
    //  dissolve twin (not plainMat) and stamps real `fadeKey` from fadeLook.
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
    setUnixSeconds(
        made.world,
        startUnix + homeFadeAfterSeconds + homeFadeSeconds * 0.5,
    );
    await advanceClock(renderer, stepRef, 2);
    expect(readDrawnPieceSweep(made.world, wall)?.state).toBe(
        PieceSweepState.Sweeping,
    );
    const mounted = spyState.mountedExchanges.get(wall);
    expect(mounted).toBeDefined();
    if (!mounted) throw new Error("expected mounted exchange");
    expect(mounted.dressedMat).not.toBe(mounted.plainMat);
    expect(mounted.dressedMat).toBe(dressSweepMaterial(mounted.plainMat));
    const stamped = mounted.mesh.userData[fadeKey] as Vector4 | undefined;
    expect(stamped).toBeDefined();
    expect(stamped?.z).toBeCloseTo(10, 0);

    //  2. Edge passes wall (edge = 20 m): Gone acquires hide BEFORE exchange unmounts.
    spyState.hideLog.length = 0;
    setUnixSeconds(
        made.world,
        startUnix + homeFadeAfterSeconds + homeFadeSeconds + 1,
    );
    await advanceClock(renderer, stepRef, 2);
    expect(readDrawnPieceSweep(made.world, wall)?.state).toBe(
        PieceSweepState.Gone,
    );
    expect(spyState.activeHides.get(wall)).toBe(1);
    expect(spyState.mountedExchanges.has(wall)).toBe(false);
    expect(
        spyState.hideLog.indexOf(`hide:${wall.id()}`),
    ).toBeGreaterThanOrEqual(0);
    expect(spyState.hideLog.indexOf(`hide:${wall.id()}`)).toBeLessThan(
        spyState.hideLog.indexOf(`unmount-exchange:${wall.id()}`),
    );

    //  3. Sweep returns across wall: mount exchange BEFORE releasing hide.
    spyState.hideLog.length = 0;
    const backStart = startUnix + 20;
    setTrait(writer, sweep, HomeFadeTrait, {
        backAtSeconds: backStart,
        backForSeconds: homeFadeSeconds,
    });
    setUnixSeconds(made.world, backStart + homeFadeSeconds * 0.25);
    await advanceClock(renderer, stepRef, 2);
    expect(readDrawnPieceSweep(made.world, wall)?.state).toBe(
        PieceSweepState.Sweeping,
    );
    expect(spyState.mountedExchanges.has(wall)).toBe(true);
    expect(spyState.activeHides.has(wall)).toBe(false);
    expect(
        spyState.hideLog.indexOf(`mount-exchange:${wall.id()}`),
    ).toBeLessThan(spyState.hideLog.indexOf(`release:${wall.id()}`));

    //  4. Sweep finishes back: Whole releases everything cleanly.
    setUnixSeconds(made.world, backStart + homeFadeSeconds + 1);
    await advanceClock(renderer, stepRef, 2);
    expect(readDrawnPieceSweep(made.world, wall)?.state).toBe(
        PieceSweepState.Whole,
    );
    expect(spyState.mountedExchanges.has(wall)).toBe(false);
    expect(spyState.activeHides.has(wall)).toBe(false);

    //  5. Destroy while Gone releases hide hold without leaking.
    setTrait(writer, sweep, HomeFadeTrait, { backAtSeconds: -1 });
    setUnixSeconds(
        made.world,
        startUnix + homeFadeAfterSeconds + homeFadeSeconds + 1,
    );
    await advanceClock(renderer, stepRef, 2);
    expect(spyState.activeHides.get(wall)).toBe(1);
    destroy(writer, wall);
    await advanceClock(renderer, stepRef, 1);
    expect(spyState.activeHides.has(wall)).toBe(false);

    await act(() => renderer.unmount());
});

it("keeps late-joined Chest, Door, and Torch live parts hidden until exchange commits on return, and keeps live parts whole on forward first frame", async ({
    createTestWorld,
}) => {
    await readyRendererForTest();
    resetSpies();

    const made = createTestWorld({ plugins: game.plugins });
    const writer = requireAuthority(made.world);
    const startUnix = 2_000;
    const backStart = startUnix + 20;
    //  Retreating sweep edge stands right on the pieces at 10 m.
    setUnixSeconds(made.world, backStart + homeFadeSeconds * 0.25);

    const lantern = spawn(writer, { position: [0, 0, 0] });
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
                backAtSeconds: backStart,
                backForSeconds: homeFadeSeconds,
            }),
        ],
    });
    //  Late joiners: Chest, Door, and Torch ALREADY carry HomeHeldTrait.
    const chest = spawn(writer, {
        position: [10, 0, 0],
        traits: [
            LanternPieceTrait({ lantern }),
            PieceTrait({
                piece: HomePiece.Chest,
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
    const door = spawn(writer, {
        position: [10, 0, 2],
        traits: [
            LanternPieceTrait({ lantern }),
            PieceTrait({
                piece: HomePiece.Door,
                x: 5,
                y: 0,
                z: 1,
                quarterTurns: 0,
                variant: Facing.Wood,
                placedBy: "ada",
                isStored: false,
                storedBy: "",
            }),
            HomeHeldTrait(),
        ],
    });
    const torch = spawn(writer, {
        position: [10, 0, -2],
        traits: [
            LanternPieceTrait({ lantern }),
            PieceTrait({
                piece: HomePiece.Torch,
                x: 5,
                y: 0,
                z: -1,
                quarterTurns: 0,
                variant: Facing.Wood,
                placedBy: "ada",
                isStored: false,
                storedBy: "",
            }),
            HomeHeldTrait(),
        ],
    });
    //  A second unheld Door sitting at 18 m, spawned right before the forward
    //  exchange leg so it starts cleanly Whole.
    const forwardDoor = spawn(writer, {
        position: [18, 0, 0],
        traits: [
            LanternPieceTrait({ lantern }),
            PieceTrait({
                piece: HomePiece.Door,
                x: 9,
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

    const liveRefs = new Map<Entity, Group | null>();
    const liveMeshRefs = new Map<Entity, Mesh | null>();
    const liveGeo = new BoxGeometry(0.1, 2.2, 1.2);
    const liveMat = Object.assign(new MeshStandardMaterial(), {
        name: "home-live-part",
    });
    function MockLive({ entity }: EntityViewProps) {
        const at = entity.get(TransformTrait)?.position;
        return (
            <group
                position={[at?.x ?? 0, at?.y ?? 0, at?.z ?? 0]}
                ref={(g) => {
                    liveRefs.set(entity, g);
                }}
            >
                <mesh
                    ref={(m) => {
                        liveMeshRefs.set(entity, m);
                    }}
                    geometry={liveGeo}
                    material={liveMat}
                />
            </group>
        );
    }
    const FadingLive = withHomeFade(MockLive);

    const stepRef: { current: (() => void) | null } = { current: null };
    const renderer = await create(
        <WorldProvider world={made.world}>
            <ClockDriver stepRef={stepRef} />
            <WarmFadeTwins />
            <HomeFadePieces />
            <FadingLive entity={door} />
            <FadingLive entity={torch} />
            <FadingLive entity={forwardDoor} />
        </WorldProvider>,
    );

    //  Frame-0 late join: static rows hold hidePieceDraws AND live parts start hidden!
    expect(spyState.activeHides.get(chest)).toBe(1);
    expect(spyState.activeHides.get(door)).toBe(1);
    expect(spyState.activeHides.get(torch)).toBe(1);
    expect(liveRefs.get(door)?.parent?.visible).toBe(false);
    expect(liveRefs.get(torch)?.parent?.visible).toBe(false);

    //  Step past warmFrames BEFORE removing HomeHeldTrait so ONLY the deferred
    //  exchange commit (never the warm gate) holds the exchange off.
    await advanceClock(renderer, stepRef, 7);
    expect(
        areRowDrawsWarm([
            {
                key: readRowDrawWarmKey("home-chest"),
                model: "home-chest",
                castShadow: true,
            },
            {
                key: readRowDrawWarmKey("home-doorway"),
                model: "home-doorway",
                castShadow: true,
            },
            {
                key: readRowDrawWarmKey("home-torch"),
                model: "home-torch",
                castShadow: true,
            },
        ]),
    ).toBe(true);

    //  Remove HomeHeldTrait while deferring `<PieceDrawsView>` commit:
    //  static rows MUST stay hidden, Door/Torch live views MUST stay hidden,
    //  AND dependent views (`readDrawnPieceSweep` for footings/fills) MUST keep
    //  reading the committed `Gone` state until the exchange commits!
    spyState.deferExchangeMount = true;
    await act(async () => {
        removeTrait(writer, chest, HomeHeldTrait);
        removeTrait(writer, door, HomeHeldTrait);
        removeTrait(writer, torch, HomeHeldTrait);
    });
    await advanceClock(renderer, stepRef, 2);
    expect(readDrawnPieceSweep(made.world, chest)?.state).toBe(
        PieceSweepState.Gone,
    );
    expect(readDrawnPieceSweep(made.world, door)?.state).toBe(
        PieceSweepState.Gone,
    );
    expect(readDrawnPieceSweep(made.world, torch)?.state).toBe(
        PieceSweepState.Gone,
    );
    expect(spyState.mountedExchanges.has(chest)).toBe(false);
    expect(spyState.mountedExchanges.has(door)).toBe(false);
    expect(spyState.mountedExchanges.has(torch)).toBe(false);
    expect(spyState.activeHides.get(chest)).toBe(1);
    expect(spyState.activeHides.get(door)).toBe(1);
    expect(spyState.activeHides.get(torch)).toBe(1);
    expect(liveRefs.get(door)?.parent?.visible).toBe(false);
    expect(liveRefs.get(torch)?.parent?.visible).toBe(false);

    //  Flush `<PieceDrawsView>` commit: hide holds release, Door/Torch live
    //  views reveal wearing dissolve twins, AND `readDrawnPieceSweep` moves to
    //  `Sweeping` in the exact same commit!
    spyState.hideLog.length = 0;
    spyState.deferExchangeMount = false;
    await act(async () => {
        for (const flush of spyState.flushListeners) flush();
    });
    expect(readDrawnPieceSweep(made.world, chest)?.state).toBe(
        PieceSweepState.Sweeping,
    );
    expect(readDrawnPieceSweep(made.world, door)?.state).toBe(
        PieceSweepState.Sweeping,
    );
    expect(readDrawnPieceSweep(made.world, torch)?.state).toBe(
        PieceSweepState.Sweeping,
    );
    expect(spyState.mountedExchanges.has(chest)).toBe(true);
    expect(spyState.mountedExchanges.has(door)).toBe(true);
    expect(spyState.mountedExchanges.has(torch)).toBe(true);
    expect(spyState.activeHides.has(chest)).toBe(false);
    expect(spyState.activeHides.has(door)).toBe(false);
    expect(spyState.activeHides.has(torch)).toBe(false);
    expect(liveRefs.get(door)?.parent?.visible).toBe(true);
    expect(liveRefs.get(torch)?.parent?.visible).toBe(true);
    expect(liveMeshRefs.get(door)?.visible).toBe(false);
    expect(
        spyState.hideLog.indexOf(`mount-exchange:${chest.id()}`),
    ).toBeLessThan(spyState.hideLog.indexOf(`release:${chest.id()}`));

    //  Mid-exchange HomeHeldTrait re-acquires hide BEFORE unmounting exchange
    //  and hides live parts on the same frame.
    spyState.hideLog.length = 0;
    await act(async () => {
        addTrait(writer, chest, HomeHeldTrait, {});
        addTrait(writer, door, HomeHeldTrait, {});
    });
    await advanceClock(renderer, stepRef, 2);
    expect(spyState.activeHides.get(chest)).toBe(1);
    expect(spyState.activeHides.get(door)).toBe(1);
    expect(spyState.mountedExchanges.has(chest)).toBe(false);
    expect(spyState.mountedExchanges.has(door)).toBe(false);
    expect(liveRefs.get(door)?.parent?.visible).toBe(false);
    expect(spyState.hideLog.indexOf(`hide:${chest.id()}`)).toBeLessThan(
        spyState.hideLog.indexOf(`unmount-exchange:${chest.id()}`),
    );

    //  Release HomeHeldTrait with no remaining sweep: returns Whole cleanly.
    setUnixSeconds(
        made.world,
        backStart + homeFadeAfterSeconds + homeFadeSeconds + 2,
    );
    await act(async () => {
        removeTrait(writer, chest, HomeHeldTrait);
        removeTrait(writer, door, HomeHeldTrait);
    });
    await advanceClock(renderer, stepRef, 2);
    expect(readDrawnPieceSweep(made.world, chest)?.state).toBe(
        PieceSweepState.Whole,
    );
    expect(readDrawnPieceSweep(made.world, forwardDoor)?.state).toBe(
        PieceSweepState.Whole,
    );
    expect(spyState.activeHides.size).toBe(0);
    expect(spyState.mountedExchanges.size).toBe(0);
    expect(liveRefs.get(door)?.parent?.visible).toBe(true);
    expect(liveRefs.get(forwardDoor)?.parent?.visible).toBe(true);

    //  Forward exchange first frame (`Whole -> Sweeping` on `forwardDoor` at
    //  18 m) with deferred `<PieceDrawsView>` commit: static body, live part,
    //  AND dependent views (`readDrawnPieceSweep`) stay WHOLE until commit!
    spyState.deferExchangeMount = true;
    await act(async () => {
        setTrait(writer, sweep, HomeFadeTrait, { backAtSeconds: -1 });
    });
    setUnixSeconds(
        made.world,
        startUnix + homeFadeAfterSeconds + homeFadeSeconds * 0.81,
    );
    await advanceClock(renderer, stepRef, 1);
    expect(readDrawnPieceSweep(made.world, forwardDoor)?.state).toBe(
        PieceSweepState.Whole,
    );
    expect(spyState.mountedExchanges.has(forwardDoor)).toBe(false);
    expect(spyState.activeHides.has(forwardDoor)).toBe(false);
    expect(liveRefs.get(forwardDoor)?.parent?.visible).toBe(true);
    expect(liveMeshRefs.get(forwardDoor)?.visible).toBe(true);

    //  Commit forward exchange: exchange mounts, live leaf swaps to twin, AND
    //  `readDrawnPieceSweep` moves to `Sweeping` together!
    spyState.deferExchangeMount = false;
    await act(async () => {
        for (const flush of spyState.flushListeners) flush();
    });
    expect(readDrawnPieceSweep(made.world, forwardDoor)?.state).toBe(
        PieceSweepState.Sweeping,
    );
    expect(spyState.mountedExchanges.has(forwardDoor)).toBe(true);
    expect(liveRefs.get(forwardDoor)?.parent?.visible).toBe(true);
    expect(liveMeshRefs.get(forwardDoor)?.visible).toBe(false);

    //  Long-frame exit to Whole while a returning piece is still deferred:
    //  immediately restores Whole for rows, live parts, and dependent views.
    spyState.deferExchangeMount = true;
    await act(async () => {
        addTrait(writer, forwardDoor, HomeHeldTrait, {});
    });
    await advanceClock(renderer, stepRef, 1);
    expect(readDrawnPieceSweep(made.world, forwardDoor)?.state).toBe(
        PieceSweepState.Gone,
    );
    await act(async () => {
        removeTrait(writer, forwardDoor, HomeHeldTrait);
    });
    await advanceClock(renderer, stepRef, 1);
    expect(readDrawnPieceSweep(made.world, forwardDoor)?.state).toBe(
        PieceSweepState.Gone,
    );
    //  Jump sweep straight past Whole in one long frame while still deferred.
    setUnixSeconds(
        made.world,
        startUnix + homeFadeAfterSeconds + homeFadeSeconds + 40,
    );
    await act(async () => {
        setTrait(writer, sweep, HomeFadeTrait, {
            backAtSeconds: startUnix + homeFadeAfterSeconds + homeFadeSeconds,
            backForSeconds: 1,
        });
    });
    await advanceClock(renderer, stepRef, 1);
    expect(readDrawnPieceSweep(made.world, forwardDoor)?.state).toBe(
        PieceSweepState.Whole,
    );
    expect(spyState.activeHides.has(forwardDoor)).toBe(false);
    expect(liveRefs.get(forwardDoor)?.parent?.visible).toBe(true);

    await act(() => renderer.unmount());
});

it("holds frozen dressed draws when a mounted exchange receives a cold replacement draw, and swaps once warm", async ({
    createTestWorld,
}) => {
    await readyRendererForTest();
    resetSpies();
    resetRowWarmStateForTest();

    const made = createTestWorld({ plugins: game.plugins });
    const writer = requireAuthority(made.world);
    const startUnix = 2_500;
    const lantern = spawn(writer, { position: [0, 0, 0] });
    const table = spawn(writer, {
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
                backAtSeconds: -1,
                backForSeconds: homeFadeSeconds,
            }),
        ],
    });
    setUnixSeconds(
        made.world,
        startUnix + homeFadeAfterSeconds + homeFadeSeconds * 0.5,
    );

    //  Mount memoized WarmFadeTwins with an empty initial list so it does not
    //  pre-warm Tier III; then mount HomeFadePieces so ONLY Tier II warms for
    //  the table.
    const MemoWarmFadeTwins = memo(WarmFadeTwins);
    spyState.initialWarmEmpty = true;
    const stepRef: { current: (() => void) | null } = { current: null };
    const renderer = await create(
        <WorldProvider world={made.world}>
            <ClockDriver stepRef={stepRef} />
            <MemoWarmFadeTwins />
        </WorldProvider>,
    );
    spyState.initialWarmEmpty = false;
    await act(async () => {
        await renderer.update(
            <WorldProvider world={made.world}>
                <ClockDriver stepRef={stepRef} />
                <MemoWarmFadeTwins />
                <HomeFadePieces />
            </WorldProvider>,
        );
    });
    await advanceClock(renderer, stepRef, 7);

    //  Tier II is warm and mounted in the exchange; Tier III is still cold!
    const t3Key = readRowDrawWarmKey("home-crafting-table-3");
    expect(readListedRowWarmKeys().has(t3Key)).toBe(false);
    expect(spyState.mountedExchanges.get(table)?.mesh.name).toBe(
        "home-crafting-table-2",
    );

    const findFrozenTier2 = () => {
        let found: Mesh | null = null;
        renderer.scene.instance.traverse((obj) => {
            if (
                obj instanceof Mesh &&
                obj.name === "home-crafting-table-2" &&
                obj.userData[fadeKey] &&
                obj.visible &&
                obj.parent?.visible !== false
            ) {
                found = obj;
            }
        });
        return found as Mesh | null;
    };

    //  Switch CraftingTable from Tier II -> cold Tier III mid-dissolve!
    //  Inspect the live Three.js scene SYNCHRONOUSLY inside the trait write
    //  (BEFORE React commits the exchange unmount) to prove the frozen Tier II
    //  clone is already attached in `home-fade-frozen`, leaving ZERO blank frame.
    let frozenBeforeReactCommit: Mesh | null = null;
    await act(async () => {
        setTrait(writer, table, TableTierTrait, { tier: TableTier.Three });
        frozenBeforeReactCommit = findFrozenTier2();
    });
    expect(frozenBeforeReactCommit).not.toBeNull();
    expect(
        ((frozenBeforeReactCommit as Mesh | null)?.userData[fadeKey] as Vector4)
            ?.z,
    ).toBeCloseTo(10, 0);

    await advanceClock(renderer, stepRef, 1);

    //  Cold Tier III MUST NOT mount yet; rows MUST stay hidden; and the frozen
    //  clone of the old dressed Tier II exchange MUST stay visible in the scene
    //  with live fadeKey stamped and committed state still Sweeping!
    expect(spyState.mountedExchanges.has(table)).toBe(false);
    expect(spyState.activeHides.get(table)).toBe(1);
    expect(readDrawnPieceSweep(made.world, table)?.state).toBe(
        PieceSweepState.Sweeping,
    );
    const frozenMesh = findFrozenTier2();
    expect(frozenMesh).not.toBeNull();
    expect((frozenMesh?.userData[fadeKey] as Vector4)?.z).toBeCloseTo(10, 0);

    //  A second tier change (cold Tier I) while waiting MUST retain the
    //  existing Tier II frozen clone without blanking, then swap straight to
    //  Tier I once warm!
    const t1Key = readRowDrawWarmKey("home-crafting-table-1");
    expect(readListedRowWarmKeys().has(t1Key)).toBe(false);
    await act(async () => {
        setTrait(writer, table, TableTierTrait, { tier: TableTier.One });
    });
    expect(findFrozenTier2()).not.toBeNull();

    //  Advance past warmFrames so Tier I finishes warming: exchange swaps to
    //  Tier I (latest requested tier), frozen Tier II drops, and hide releases!
    await advanceClock(renderer, stepRef, 7);
    expect(spyState.mountedExchanges.get(table)?.mesh.name).toBe(
        "home-crafting-table-1",
    );
    expect(spyState.activeHides.has(table)).toBe(false);
    expect(findFrozenTier2()).toBeNull();

    await act(() => renderer.unmount());
});

it("caches live reach once per mount, fails if yaw is dropped, and unifies Chest, rotated GableRoof, and Door across both sweep directions", async ({
    createTestWorld,
}) => {
    await readyRendererForTest();
    resetSpies();

    const made = createTestWorld({ plugins: game.plugins });
    const writer = requireAuthority(made.world);
    const startUnix = 3_000;
    const lantern = spawn(writer, { position: [0, 0, 0] });

    //  1. Chest 19 m from a 20 m sweep: model bounds (~0.77 m) instead of grid
    //  footprint (~1.41 m).
    const chest = spawn(writer, {
        position: [19, 0, 0],
        traits: [
            LanternPieceTrait({ lantern }),
            PieceTrait({
                piece: HomePiece.Chest,
                x: 9,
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
    const chestReach = readRowReach(chest, { x: 19, y: 0, z: 0 });
    expect(chestReach).toBeCloseTo(Math.hypot(0.628, 0.452), 2);
    expect(chestReach).toBeLessThan(1.0);

    //  2. Rotated GableRoof with a non-quarter-turn yaw (45 deg) MUST expand
    //  the rotated bounding box corner radius vs yaw = 0 (catches dropped yaw).
    const roof = spawn(writer, {
        position: [10, 0, 0],
        traits: [
            PieceTrait({
                piece: HomePiece.GableRoof,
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
    const roofReach0 = readRowReach(roof, { x: 10, y: 0, z: 0 }, null, 0);
    const roofReach45 = readRowReach(
        roof,
        { x: 10, y: 0, z: 0 },
        null,
        Math.PI / 4,
    );
    expect(roofReach0).toBeCloseTo(Math.hypot(2.6, 2.515), 2);
    expect(roofReach45).toBeGreaterThan(roofReach0 + 1.2);

    //  Also verify quarterTurns yaw against an off-axis live group on a Wall:
    //  Wall spans Z [-2..2] at quarterTurns=0, X [-2..2] at quarterTurns=1.
    const offAxisGroup = new Group();
    offAxisGroup.position.set(11.2, 0, 0);
    offAxisGroup.add(new Mesh(new BoxGeometry(0.2, 1, 0.2)));
    offAxisGroup.updateMatrixWorld(true);
    const wall0 = spawn(writer, {
        position: [10, 0, 0],
        traits: [
            PieceTrait({
                piece: HomePiece.Wall,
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
    const wall1 = spawn(writer, {
        position: [10, 0, 0],
        traits: [
            PieceTrait({
                piece: HomePiece.Wall,
                x: 5,
                y: 0,
                z: 0,
                quarterTurns: 1,
                variant: Facing.Wood,
                placedBy: "ada",
                isStored: false,
                storedBy: "",
            }),
        ],
    });
    const wallReach0 = readRowReach(wall0, { x: 10, y: 0, z: 0 }, offAxisGroup);
    const wallReach1 = readRowReach(wall1, { x: 10, y: 0, z: 0 }, offAxisGroup);
    expect(wallReach0).toBeGreaterThan(wallReach1 + 0.2);

    //  3. Door near rim (19 m from 20 m sweep) with a mounted live leaf view:
    //  unified state & vector.z across both sweep directions AND live reach is
    //  measured once on mount (never re-walking Box3.setFromObject each pass).
    const door = spawn(writer, {
        position: [19, 0, 0],
        traits: [
            LanternPieceTrait({ lantern }),
            PieceTrait({
                piece: HomePiece.Door,
                x: 9,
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
    const leafMat = Object.assign(new MeshStandardMaterial(), {
        name: "home-door-leaf",
    });
    function MockDoorLive({ entity }: EntityViewProps) {
        void entity;
        return (
            <group position={[19, 0, 0]}>
                <mesh
                    geometry={leafGeo}
                    material={leafMat}
                    position={[0, 1.1, 0]}
                />
            </group>
        );
    }
    const FadingDoorLive = withHomeFade(MockDoorLive);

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
    setUnixSeconds(
        made.world,
        startUnix + homeFadeAfterSeconds + homeFadeSeconds * 0.865,
    );

    const stepRef: { current: (() => void) | null } = { current: null };
    const renderer = await create(
        <WorldProvider world={made.world}>
            <ClockDriver stepRef={stepRef} />
            <WarmFadeTwins />
            <HomeFadePieces />
            <FadingDoorLive entity={door} />
        </WorldProvider>,
    );
    await advanceClock(renderer, stepRef, 7);

    //  Verify Box3.setFromObject is NOT called again across steady sweep frames.
    const boxSpy = vi.spyOn(Box3.prototype, "setFromObject");
    await advanceClock(renderer, stepRef, 5);
    expect(boxSpy).not.toHaveBeenCalled();
    boxSpy.mockRestore();

    const chestSweep = readDrawnPieceSweep(made.world, chest);
    expect(chestSweep?.state).toBe(PieceSweepState.Sweeping);
    expect(chestSweep?.vector.z).toBeCloseTo(19.34, 1);

    const assertDoorUnified = () => {
        const doorSweep = readDrawnPieceSweep(made.world, door);
        expect(doorSweep?.state).toBe(PieceSweepState.Sweeping);
        const exchangeMesh = spyState.mountedExchanges.get(door)?.mesh;
        expect(exchangeMesh).toBeDefined();
        const rowZ = (exchangeMesh?.userData[fadeKey] as Vector4)?.z;
        expect(rowZ).toBeCloseTo(doorSweep?.vector.z ?? Number.NaN, 5);
        const liveTwinZs: number[] = [];
        renderer.scene.instance.traverse(
            (obj: { userData: Record<string, unknown> }) => {
                if (obj.userData.homeFadeTwin) {
                    const v = obj.userData[fadeKey] as Vector4 | undefined;
                    if (v) liveTwinZs.push(v.z);
                }
            },
        );
        expect(liveTwinZs.length).toBeGreaterThan(0);
        for (const z of liveTwinZs) {
            expect(z).toBeCloseTo(rowZ, 5);
        }
    };
    assertDoorUnified();

    //  Check sweep-back direction too.
    const backAt = startUnix + 30;
    await act(async () => {
        setTrait(writer, sweep, HomeFadeTrait, {
            backAtSeconds: backAt,
            backForSeconds: homeFadeSeconds,
        });
    });
    setUnixSeconds(made.world, backAt + homeFadeSeconds * 0.067);
    await advanceClock(renderer, stepRef, 2);
    assertDoorUnified();

    await act(() => renderer.unmount());
});

it("releases the loading hold after out-of-order warm completion and a mid-load WarmFadeTwins remount", async ({
    createTestWorld,
}) => {
    await readyRendererForTest();
    resetSpies();
    resetRowWarmStateForTest();

    const made = createTestWorld({ plugins: game.plugins });
    const initial = listRowWarmDraws();
    const firstDraw = initial[0];
    if (!firstDraw) throw new Error("expected initial warm draws");
    const blockedModel = firstDraw.model;
    //  Hold the FIRST model loading so all later models list and unmount first.
    spyState.blockedWarmModels.add(blockedModel);

    const stepRef: { current: (() => void) | null } = { current: null };
    const renderer = await create(
        <WorldProvider world={made.world}>
            <ClockDriver stepRef={stepRef} />
            <WarmFadeTwins key="mount-1" />
        </WorldProvider>,
    );
    await advanceClock(renderer, stepRef, 3);

    //  Later models finished and unmounted while `blockedModel` is still loading.
    expect(spyState.loadingHolds.get("home row sweep twins")).toBe(true);
    expect(readPendingRowWarmCount()).toBeGreaterThan(0);
    expect(readPendingRowWarmCount()).toBeLessThan(initial.length);

    //  Remount WarmFadeTwins mid-load: the earlier bug seeded local state only
    //  up to the first unlisted key, stranding the loading hold forever.
    await act(async () => {
        await renderer.update(
            <WorldProvider world={made.world}>
                <ClockDriver stepRef={stepRef} />
                <WarmFadeTwins key="mount-2" />
            </WorldProvider>,
        );
    });
    expect(spyState.loadingHolds.get("home row sweep twins")).toBe(true);

    //  Unblock the first model: remaining keys finish and loading MUST release.
    spyState.blockedWarmModels.delete(blockedModel);
    await act(async () => {
        await renderer.update(
            <WorldProvider world={made.world}>
                <ClockDriver stepRef={stepRef} />
                <WarmFadeTwins key="mount-2" />
            </WorldProvider>,
        );
    });
    await advanceClock(renderer, stepRef, 4);

    expect(readPendingRowWarmCount()).toBe(0);
    expect(spyState.loadingHolds.get("home row sweep twins")).toBe(false);
    await act(() => renderer.unmount());
});

it("uses one conservative gate reach covering both closed and open leaf poses across sweeps and delayed live meshes", async ({
    createTestWorld,
}) => {
    await readyRendererForTest();
    resetSpies();

    const made = createTestWorld({ plugins: game.plugins });
    const writer = requireAuthority(made.world);
    const startUnix = 4_000;
    const lantern = spawn(writer, { position: [0, 0, 0] });

    //  Gate starts CLOSED at 17 m from a 20 m sweep; open leaf swings +3.6 m
    //  sideways (~4.05 m corner reach vs ~2.02 m closed posts).
    const gate = spawn(writer, {
        position: [17, 0, 0],
        traits: [
            LanternPieceTrait({ lantern }),
            DoorTrait({ isOpen: false }),
            PieceTrait({
                piece: HomePiece.Gate,
                x: 8,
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

    //  Even with NO live mesh mounted yet (delayed live mesh) and gate closed,
    //  readRowReach already covers the open 3.6 m gate leaf (> 4.0 m).
    const conservativeReach = readRowReach(gate, { x: 17, y: 0, z: 0 }, null);
    expect(conservativeReach).toBeGreaterThan(4.0);

    //  Simulate a delayed live leaf mesh that mounts empty on sweep 1 and
    //  appears + opens 90 degrees between sweep 1 and sweep 2.
    let showLeaf = false;
    const leafGeo = new BoxGeometry(0.09, 1.4, 3.6);
    const leafMat = Object.assign(new MeshStandardMaterial(), {
        name: "home-gate-leaf",
    });
    function MockGateLive({ entity }: EntityViewProps) {
        const isOpen = entity.get(DoorTrait)?.isOpen ?? false;
        return (
            <group position={[17, 0, 0]}>
                {showLeaf ? (
                    <group
                        position={[0, 0, -1.8]}
                        rotation={[0, isOpen ? Math.PI / 2 : 0, 0]}
                    >
                        <mesh
                            geometry={leafGeo}
                            material={leafMat}
                            position={[0, 0.75, 1.8]}
                        />
                    </group>
                ) : null}
            </group>
        );
    }
    const FadingGateLive = withHomeFade(MockGateLive);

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
    //  Place edge at 13.5 m (distance 17 - reach ~4.05 - slack 1.2 = 11.75 m,
    //  which would STILL BE WHOLE if the stale closed reach ~2.02 m were used:
    //  17 - 2.02 - 1.2 = 13.78 m > 13.5 m!).
    setUnixSeconds(
        made.world,
        startUnix + homeFadeAfterSeconds + homeFadeSeconds * 0.675,
    );

    const stepRef: { current: (() => void) | null } = { current: null };
    const renderer = await create(
        <WorldProvider world={made.world}>
            <ClockDriver stepRef={stepRef} />
            <WarmFadeTwins />
            <HomeFadePieces />
            <FadingGateLive entity={gate} />
        </WorldProvider>,
    );
    await advanceClock(renderer, stepRef, 7);

    //  Sweep 1 (closed + delayed leaf): already Sweeping at 13.5 m because
    //  conservative reach covers the open pose from frame 1!
    const sweep1 = readDrawnPieceSweep(made.world, gate);
    expect(sweep1?.state).toBe(PieceSweepState.Sweeping);

    //  Open the gate between sweeps and let the delayed live leaf mesh land.
    showLeaf = true;
    await act(async () => {
        setTrait(writer, gate, DoorTrait, { isOpen: true });
        setTrait(writer, sweep, HomeFadeTrait, {
            backAtSeconds: startUnix + 20,
            backForSeconds: homeFadeSeconds,
        });
    });
    //  Return to Whole, then start a second sweep with the gate now OPEN.
    setUnixSeconds(made.world, startUnix + 20 + homeFadeSeconds + 2);
    await advanceClock(renderer, stepRef, 2);
    expect(readDrawnPieceSweep(made.world, gate)?.state).toBe(
        PieceSweepState.Whole,
    );

    const sweep2Start = startUnix + 100;
    await act(async () => {
        setTrait(writer, sweep, HomeFadeTrait, {
            outAtSeconds: sweep2Start,
            backAtSeconds: -1,
            backForSeconds: homeFadeSeconds,
        });
    });
    setUnixSeconds(
        made.world,
        sweep2Start + homeFadeAfterSeconds + homeFadeSeconds * 0.675,
    );
    await advanceClock(renderer, stepRef, 2);

    //  Sweep 2 (open gate): Sweeping cleanly with open leaf twin matching the
    //  exchange's stretched edge vector (never clipped by closed reach).
    const sweep2 = readDrawnPieceSweep(made.world, gate);
    expect(sweep2?.state).toBe(PieceSweepState.Sweeping);
    const exchangeMesh = spyState.mountedExchanges.get(gate)?.mesh;
    expect(exchangeMesh).toBeDefined();
    expect((exchangeMesh?.userData[fadeKey] as Vector4)?.z).toBeCloseTo(
        sweep2?.vector.z ?? Number.NaN,
        5,
    );

    await act(() => renderer.unmount());
});

it("reaches a gate at the rim with one sweep edge whether it stands closed or open", async ({
    createTestWorld,
}) => {
    await readyRendererForTest();

    //  The same gate at 19 m (20 m sweep, raw edge 17.5 m), closed and then
    //  open: its reach covers both poses of its leaf, so both read one edge.
    const measure = async (isOpen: boolean) => {
        resetSpies();
        const made = createTestWorld({ plugins: game.plugins });
        const writer = requireAuthority(made.world);
        const startUnix = 4_500;
        const lantern = spawn(writer, { position: [0, 0, 0] });
        const gate = spawn(writer, {
            position: [19, 0, 0],
            traits: [
                LanternPieceTrait({ lantern }),
                DoorTrait({ isOpen }),
                PieceTrait({
                    piece: HomePiece.Gate,
                    x: 9,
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
                    backAtSeconds: -1,
                    backForSeconds: homeFadeSeconds,
                }),
            ],
        });
        //  Raw edge at 17.5 m (`0.875 * 20 m`).
        setUnixSeconds(
            made.world,
            startUnix + homeFadeAfterSeconds + homeFadeSeconds * 0.875,
        );

        const leafGeo = new BoxGeometry(0.09, 1.4, 3.6);
        const mat = Object.assign(new MeshStandardMaterial(), {
            name: "home-gate-posts",
        });
        function MockGateView({ entity }: EntityViewProps) {
            const open = entity.get(DoorTrait)?.isOpen ?? false;
            return (
                <group position={[19, 0, 0]}>
                    <group
                        position={[0, 0, -1.8]}
                        rotation={[0, open ? Math.PI / 2 : 0, 0]}
                    >
                        <mesh
                            geometry={leafGeo}
                            material={mat}
                            position={[0, 0.75, 1.8]}
                        />
                    </group>
                </group>
            );
        }
        const FadingGate = withHomeFade(MockGateView);

        const stepRef: { current: (() => void) | null } = { current: null };
        const renderer = await create(
            <WorldProvider world={made.world}>
                <ClockDriver stepRef={stepRef} />
                <WarmFadeTwins />
                <HomeFadePieces />
                <FadingGate entity={gate} />
            </WorldProvider>,
        );
        await advanceClock(renderer, stepRef, 7);
        const sweep = readDrawnPieceSweep(made.world, gate);
        const result = {
            state: sweep?.state,
            edgeZ: sweep?.vector.z ?? Number.NaN,
        };
        await act(() => renderer.unmount());
        return result;
    };

    const closed = await measure(false);
    const open = await measure(true);
    expect(closed.state).toBe(PieceSweepState.Sweeping);
    expect(open.state).toBe(PieceSweepState.Sweeping);
    expect(closed.edgeZ).toBeCloseTo(open.edgeZ, 2);
});
