// @vitest-environment node
import { useFrame, useThree } from "@react-three/fiber";
import { act, create } from "@react-three/test-renderer";
import {
    createGroundSurface,
    DayClockTrait,
    GroundTrait,
    readyRendererForTest,
    TransformTrait,
    WorldProvider,
    type EntityViewProps,
    type PointLightObject,
    type PointLightProps,
} from "@spawnite/engine";
import {
    building,
    movePiece,
    PieceStorage,
    PieceTrait,
    placePiece,
    storePiece,
} from "@spawnite/engine/building";
import {
    addTrait,
    destroy,
    removeTrait,
    requireAuthority,
    setTrait,
    spawn,
    type Entity,
} from "@spawnite/engine/core";
import {
    it,
    runAuthoritativeSystemForTest,
    setTraitForTest,
    setUnixSeconds,
    type CreateTestWorldResult,
} from "@spawnite/engine/testing";
import { heightfieldMapSchema } from "@spawnite/schema";
import { createContext } from "react";
import { Object3D, Quaternion, Vector3 } from "three";
import { expect, vi } from "vitest";
import {
    HomeFadePieces,
    PieceSweepState,
    readDrawnPieceSweep,
    withHomeFade,
} from "../../src/home/HomeFadeViews";
import { homePieces } from "../../src/home/kit";
import { pieceModels } from "../../src/home/PieceViews";
import { HomePiece } from "../../src/home/pieces";
import {
    HomeFadeTrait,
    HomeGoneTrait,
    HomeHeldTrait,
} from "../../src/home/traits";
import {
    HomeStoreyFills,
    readHomeStoreyFills,
} from "../../src/home/StoreyFills";
import { readFloorsUnder } from "../../src/home/storeyFloors";
import { LanternPieceTrait } from "../../src/lantern/save";
import forestEdgeMap from "../../src/maps/forest-edge.json";
import { readCycleHour } from "../../src/night/clock";
import { noonSecond } from "../../src/scenes/forestLooks";

const drawn = vi.hoisted(() => ({
    lights: [] as {
        name?: string;
        cue?: boolean;
        distance?: number;
        handle: Object3D & { intensity: number; distance: number };
    }[],
}));

const SunDirectionContext = createContext<Vector3 | null>(null);

vi.mock("@spawnite/engine", async (importOriginal) => {
    const { use, useEffect, useImperativeHandle, useRef } =
        await import("react");
    const { Object3D: ThreeObject3D } = await import("three");
    const engine = await importOriginal<typeof import("@spawnite/engine")>();
    return {
        ...engine,
        useLookDaylight: () => {
            const daylight = engine.useLookDaylight();
            const sunDirection = use(SunDirectionContext);
            return sunDirection ? { ...daylight, sunDirection } : daylight;
        },
        ModelView: () => null,
        PointLight: ({
            name,
            cue,
            intensity = 1,
            distance,
            position,
            ref,
        }: PointLightProps) => {
            const lightRef = useRef<
                | (InstanceType<typeof ThreeObject3D> & {
                      intensity: number;
                      distance: number;
                  })
                | null
            >(null);
            if (!lightRef.current) {
                lightRef.current = Object.assign(new ThreeObject3D(), {
                    intensity,
                    distance: distance ?? 0,
                });
            }
            useEffect(() => {
                const handle = lightRef.current;
                if (!handle) return;
                const entry = {
                    name,
                    cue,
                    distance,
                    handle,
                };
                drawn.lights.push(entry);
                return () => {
                    const at = drawn.lights.indexOf(entry);
                    if (at >= 0) drawn.lights.splice(at, 1);
                };
            }, [name, cue, distance]);
            useImperativeHandle(
                ref,
                () => lightRef.current as unknown as PointLightObject,
            );
            return <primitive object={lightRef.current} position={position} />;
        },
    };
});

const heldAt = (hourAtTick: number) =>
    DayClockTrait({
        atSeconds: 0,
        hourAtTick,
        dayLengthSeconds: 1680,
        pausedAtSeconds: 0,
    });

const noonClock = Math.round(readCycleHour(noonSecond) * 1e4) / 1e4;
const nightClock = 19.7143;
const ground = createGroundSurface(heightfieldMapSchema.parse(forestEdgeMap));
const eye = new Vector3(0, 0, 5);
const noonSunDirection = new Vector3(
    0,
    Math.sin((50 * Math.PI) / 180),
    Math.cos((50 * Math.PI) / 180),
);

const makePiece = (piece: HomePiece, isStored = false) =>
    PieceTrait({
        piece,
        x: 0,
        y: 0,
        z: 0,
        quarterTurns: 0,
        variant: "",
        placedBy: "",
        isStored,
        storedBy: "",
    });

async function mountStoreyFills(
    world: CreateTestWorldResult["world"],
    {
        piece,
        x = 6,
        z = -2,
        over,
        floors = [],
        hourAtTick,
    }: {
        piece: HomePiece;
        x?: number;
        z?: number;
        over: number;
        floors?: readonly number[];
        hourAtTick: number;
    },
) {
    const writer = requireAuthority(world);
    spawn(writer, { traits: [heldAt(hourAtTick)] });
    world.spawn(GroundTrait({ surface: ground }));
    const base = ground.readHeightAt({ x, z });
    for (const floor of floors)
        spawn(writer, {
            position: [x, base + floor, z],
            traits: [makePiece(HomePiece.Floor)],
        });
    spawn(writer, {
        position: [x, base + over, z],
        traits: [makePiece(piece)],
    });
    drawn.lights.length = 0;
    await readyRendererForTest();
    const sunElevationRadians =
        ((hourAtTick === nightClock ? -20 : 50) * Math.PI) / 180;
    const sunDirection = new Vector3(
        0,
        Math.sin(sunElevationRadians),
        Math.cos(sunElevationRadians),
    );
    const renderer = await create(
        <WorldProvider world={world}>
            <SunDirectionContext value={sunDirection}>
                <HomeStoreyFills />
            </SunDirectionContext>
        </WorldProvider>,
    );
    await act(() => renderer.advanceFrames(1, 1 / 60));
    const round = (value: number) => Math.round(value * 100) / 100;
    const lights = drawn.lights.map(({ name, cue, distance, handle }) => {
        const place = handle.getWorldPosition(new Vector3());
        return {
            name,
            cue,
            intensity: round(handle.intensity),
            height: round(place.y - base),
            distance: distance === undefined ? undefined : round(distance),
            fromEye: place.distanceTo(eye),
        };
    });
    await act(() => renderer.unmount());
    return lights;
}

it("mounts no per-piece PointLight from the floor's, roof's or gable roof's models", async ({
    createTestWorld,
}) => {
    const { world } = createTestWorld();
    const writer = requireAuthority(world);
    world.spawn(GroundTrait({ surface: ground }));
    await readyRendererForTest();
    for (const [piece, View] of [
        [HomePiece.Floor, pieceModels[HomePiece.Floor]],
        [HomePiece.Roof, pieceModels[HomePiece.Roof]],
        [HomePiece.GableRoof, pieceModels[HomePiece.GableRoof]],
    ] as const) {
        expect(homePieces[piece]).toBeDefined();
        drawn.lights.length = 0;
        const entity = spawn(writer, {
            position: [6, ground.readHeightAt({ x: 6, z: -2 }) + 3, -2],
            traits: [makePiece(piece)],
        });
        const renderer = await create(
            <WorldProvider world={world}>
                <View entity={entity} />
            </WorldProvider>,
        );
        await act(() => renderer.advanceFrames(1, 1 / 60));
        expect(drawn.lights.length, `${piece} view lights`).toBe(0);
        await act(() => renderer.unmount());
    }
});

it("matches SunFill heights, reach, noon/night intensity, and mounts PointLights only within 20 m", async ({
    createTestWorld,
}) => {
    for (const piece of [HomePiece.Roof, HomePiece.GableRoof]) {
        for (const [hourAtTick, intensity] of [
            [noonClock, 6],
            [nightClock, 0],
        ]) {
            const [fill, ...rest] = await mountStoreyFills(
                createTestWorld().world,
                { piece, over: 3, hourAtTick },
            );
            expect([
                piece,
                rest,
                fill?.name,
                fill?.cue,
                fill?.intensity,
            ]).toEqual([piece, [], "homeFill", true, intensity]);
            expect([fill?.height, fill?.distance]).toEqual([2.8, 4.5]);
        }
    }

    const tall = await mountStoreyFills(createTestWorld().world, {
        piece: HomePiece.GableRoof,
        over: 6.5,
        floors: [0.5],
        hourAtTick: noonClock,
    });
    expect(tall.map(({ height, distance }) => [height, distance])).toEqual([
        [3.3, 7.5],
    ]);

    const up = await mountStoreyFills(createTestWorld().world, {
        piece: HomePiece.Floor,
        over: 3,
        hourAtTick: noonClock,
    });
    expect(up.map(({ intensity, height }) => [intensity, height])).toEqual([
        [6, 2.55],
    ]);
    expect(
        await mountStoreyFills(createTestWorld().world, {
            piece: HomePiece.Floor,
            over: 0.5,
            hourAtTick: noonClock,
        }),
    ).toEqual([]);

    const readAtDistance = async (metres: number) => {
        let z = eye.z - metres;
        for (let pass = 0; pass < 6; pass++) {
            const rise = ground.readHeightAt({ x: 0, z }) + 2.8 - eye.y;
            z = eye.z - Math.sqrt(metres * metres - rise * rise);
        }
        return mountStoreyFills(createTestWorld().world, {
            piece: HomePiece.GableRoof,
            x: 0,
            z,
            over: 3,
            hourAtTick: noonClock,
        });
    };
    const at15 = await readAtDistance(15);
    const at175 = await readAtDistance(17.5);
    const at21 = await readAtDistance(21);
    expect([Math.round(at15[0]?.fromEye ?? 0), at15[0]?.intensity]).toEqual([
        15, 6,
    ]);
    expect([Math.round(at175[0]?.fromEye ?? 0), at175[0]?.intensity]).toEqual([
        18, 3,
    ]);
    expect(at21).toEqual([]);
});

it("zeros a live fill handle on the frame it leaves range or loses its cover", async ({
    createTestWorld,
}) => {
    await readyRendererForTest();

    const mountLiveRoof = async () => {
        const made = createTestWorld();
        const writer = requireAuthority(made.world);
        spawn(writer, { traits: [heldAt(noonClock)] });
        made.world.spawn(GroundTrait({ surface: ground }));
        const base = ground.readHeightAt({ x: 2, z: 0 });
        const roof = spawn(writer, {
            position: [2, base + 3, 0],
            traits: [makePiece(HomePiece.Roof)],
        });
        drawn.lights.length = 0;
        const cameraRef: { current: { position: Vector3 } | null } = {
            current: null,
        };
        const preCommit = {
            intensity: Number.NaN,
            positionY: Number.NaN,
            distance: Number.NaN,
            mounted: 0,
        };
        function CameraProbe() {
            cameraRef.current = useThree((state) => state.camera);
            return null;
        }
        function FrameProbe() {
            useFrame(() => {
                preCommit.mounted = drawn.lights.length;
                const first = drawn.lights[0]?.handle;
                preCommit.intensity = first?.intensity ?? -1;
                preCommit.positionY = first?.position.y ?? Number.NaN;
                preCommit.distance = first?.distance ?? Number.NaN;
            });
            return null;
        }
        const renderer = await create(
            <WorldProvider world={made.world}>
                <SunDirectionContext value={noonSunDirection}>
                    <CameraProbe />
                    <HomeStoreyFills />
                    <FrameProbe />
                </SunDirectionContext>
            </WorldProvider>,
        );
        await act(() => renderer.advanceFrames(1, 1 / 60));
        expect(drawn.lights.length).toBe(1);
        const handle = drawn.lights[0].handle;
        expect(Math.round(handle.intensity * 100) / 100).toBe(6);
        if (!cameraRef.current)
            throw new Error("CameraProbe did not capture camera");
        return {
            made,
            writer,
            roof,
            renderer,
            handle,
            preCommit,
            camera: cameraRef.current,
        };
    };

    //  1. Camera jumps past 20 m in one frame: handle must be zeroed on the
    //  same frame before unmount as well as unmounted after commit.
    {
        const { renderer, handle, preCommit, camera } = await mountLiveRoof();
        camera.position.set(0, 0, 35);
        await act(() => renderer.advanceFrames(1, 1 / 60));
        expect(preCommit.mounted).toBe(1);
        expect(preCommit.intensity).toBe(0);
        expect(handle.intensity).toBe(0);
        expect(drawn.lights.length).toBe(0);
        await act(() => renderer.unmount());
    }

    //  2. Cover entity destroyed.
    {
        const { made, writer, roof, renderer, handle, preCommit } =
            await mountLiveRoof();
        destroy(writer, roof);
        made.step();
        await act(() => renderer.advanceFrames(1, 1 / 60));
        expect(preCommit.mounted).toBe(1);
        expect(preCommit.intensity).toBe(0);
        expect(handle.intensity).toBe(0);
        expect(drawn.lights.length).toBe(0);
        await act(() => renderer.unmount());
    }

    //  3. Cover stored.
    {
        const { made, writer, roof, renderer, handle, preCommit } =
            await mountLiveRoof();
        setTrait(writer, roof, PieceTrait, {
            piece: HomePiece.Roof,
            x: 0,
            y: 0,
            z: 0,
            quarterTurns: 0,
            variant: "",
            placedBy: "",
            isStored: true,
            storedBy: "player",
        });
        made.step();
        await act(() => renderer.advanceFrames(1, 1 / 60));
        expect(preCommit.mounted).toBe(1);
        expect(preCommit.intensity).toBe(0);
        expect(handle.intensity).toBe(0);
        expect(drawn.lights.length).toBe(0);
        await act(() => renderer.unmount());
    }

    //  4. Cover held during night sweep.
    {
        const { made, writer, roof, renderer, handle, preCommit } =
            await mountLiveRoof();
        addTrait(writer, roof, HomeHeldTrait);
        made.step();
        await act(() => renderer.advanceFrames(1, 1 / 60));
        expect(preCommit.mounted).toBe(1);
        expect(preCommit.intensity).toBe(0);
        expect(handle.intensity).toBe(0);
        expect(drawn.lights.length).toBe(0);
        await act(() => renderer.unmount());
    }

    //  5. Intervening floor destroyed under an elevated roof that stays in
    //  range: handle position.y and distance update on the same frame before
    //  React commits.
    {
        const made = createTestWorld();
        const writer = requireAuthority(made.world);
        spawn(writer, { traits: [heldAt(noonClock)] });
        made.world.spawn(GroundTrait({ surface: ground }));
        const base = ground.readHeightAt({ x: 2, z: 0 });
        const middleFloor = spawn(writer, {
            position: [2, base + 3, 0],
            traits: [makePiece(HomePiece.Floor)],
        });
        const roof = spawn(writer, {
            position: [2, base + 6, 0],
            traits: [makePiece(HomePiece.Roof)],
        });
        drawn.lights.length = 0;
        const preCommit = {
            positionY: Number.NaN,
            distance: Number.NaN,
            intensity: Number.NaN,
        };
        const handlesByEntity = new Map<
            Entity,
            Object3D & { intensity: number; distance: number }
        >();
        function ProbeMove() {
            useFrame(() => {
                const roofLight = drawn.lights.find(
                    (entry) => entry.handle === handlesByEntity.get(roof),
                );
                if (!roofLight) return;
                preCommit.positionY = roofLight.handle.position.y;
                preCommit.distance = roofLight.handle.distance;
                preCommit.intensity = roofLight.handle.intensity;
            });
            return null;
        }
        const renderer = await create(
            <WorldProvider world={made.world}>
                <SunDirectionContext value={noonSunDirection}>
                    <HomeStoreyFills />
                    <ProbeMove />
                </SunDirectionContext>
            </WorldProvider>,
        );
        await act(() => renderer.advanceFrames(1, 1 / 60));
        expect(drawn.lights.length).toBe(2);
        const roofEntry = drawn.lights.find(
            (entry) =>
                Math.round((entry.handle.position.y - base) * 100) / 100 ===
                5.8,
        );
        if (!roofEntry) throw new Error("Missing elevated roof light");
        handlesByEntity.set(roof, roofEntry.handle);
        expect(Math.round(roofEntry.handle.distance * 100) / 100).toBe(4.5);

        destroy(writer, middleFloor);
        made.step();
        await act(() => renderer.advanceFrames(1, 1 / 60));
        expect(Math.round((preCommit.positionY - base) * 100) / 100).toBe(2.8);
        expect(Math.round(preCommit.distance * 100) / 100).toBe(7.5);
        expect(Math.round(preCommit.intensity * 100) / 100).toBe(6);
        expect(drawn.lights.length).toBe(1);
        await act(() => renderer.unmount());
    }
});

it("zeros a fill handle on a page when its mounted cover sweeps to Gone without HomeGoneTrait", async ({
    createTestWorld,
}) => {
    await readyRendererForTest();
    const made = createTestWorld();
    const writer = requireAuthority(made.world);
    spawn(writer, { traits: [heldAt(noonClock)] });
    made.world.spawn(GroundTrait({ surface: ground }));
    const base = ground.readHeightAt({ x: 2, z: 0 });

    const lantern = spawn(writer, {
        position: [0, base, 0],
        traits: [],
    });
    const roofX = 8;
    const roofBase = ground.readHeightAt({ x: roofX, z: 0 });
    const roof = spawn(writer, {
        position: [roofX, roofBase + 3, 0],
        traits: [makePiece(HomePiece.Roof), LanternPieceTrait({ lantern })],
    });
    spawn(writer, {
        traits: [
            HomeFadeTrait({
                siege: null,
                lantern,
                x: 0,
                y: base,
                z: 0,
                radius: 20,
                outAtSeconds: 200,
                backAtSeconds: 212,
                backForSeconds: 5,
            }),
        ],
    });
    const RoofFadingView = withHomeFade(function RoofStub({
        entity: _entity,
    }: EntityViewProps) {
        return (
            <group position={[roofX, roofBase + 3, 0]}>
                <mesh />
            </group>
        );
    });
    function ClockTick() {
        useFrame((state) => {
            state.clock.elapsedTime += 1 / 60;
        });
        return null;
    }

    drawn.lights.length = 0;
    setUnixSeconds(made.world, 202);
    const renderer = await create(
        <WorldProvider world={made.world}>
            <SunDirectionContext value={noonSunDirection}>
                <ClockTick />
                <HomeFadePieces />
                <RoofFadingView entity={roof} />
                <HomeStoreyFills />
            </SunDirectionContext>
        </WorldProvider>,
    );
    await act(() => renderer.advanceFrames(1, 1 / 60));
    expect(roof.has(HomeGoneTrait)).toBe(false);
    expect(drawn.lights.length).toBe(1);
    expect(Math.round(drawn.lights[0].handle.intensity * 100) / 100).toBe(6);

    //  Cover sweeps to Gone purely on the page (no HomeGoneTrait): fill zeros.
    setUnixSeconds(made.world, 208);
    await act(() => renderer.advanceFrames(1, 1 / 60));
    expect(roof.has(HomeGoneTrait)).toBe(false);
    expect(readDrawnPieceSweep(made.world, roof)?.state).toBe(
        PieceSweepState.Gone,
    );
    expect(drawn.lights[0].handle.intensity).toBe(0);

    //  Sweep back finishes: fill restores to noon intensity.
    setUnixSeconds(made.world, 220);
    await act(() => renderer.advanceFrames(1, 1 / 60));
    expect(readDrawnPieceSweep(made.world, roof)?.state).toBe(
        PieceSweepState.Whole,
    );
    expect(Math.round(drawn.lights[0].handle.intensity * 100) / 100).toBe(6);

    await act(() => renderer.unmount());
});

it("indexes dense vertical columns, negative coordinates, neighboring cells and floor removal", ({
    createTestWorld,
}) => {
    const made = createTestWorld();
    const writer = requireAuthority(made.world);
    made.world.spawn(GroundTrait({ surface: ground }));

    //  Ten 80-storey stacks of floors (800 floors + 10 top roofs) at negative
    //  and positive coordinates.
    const stackHeight = 80;
    const baseNeg = ground.readHeightAt({ x: -8, z: -6 });
    const stackRoofs: ReturnType<typeof spawn>[] = [];
    for (let stack = 0; stack < 10; stack++) {
        const x = -8 + stack * 4;
        const z = -6;
        const groundY = ground.readHeightAt({ x, z });
        for (let storey = 0; storey < stackHeight; storey++) {
            spawn(writer, {
                position: [x, groundY + 0.5 + storey * 3, z],
                traits: [makePiece(HomePiece.Floor)],
            });
        }
        stackRoofs.push(
            spawn(writer, {
                position: [x, groundY + 0.5 + stackHeight * 3, z],
                traits: [makePiece(HomePiece.Roof)],
            }),
        );
    }

    //  Neighboring cell within < 1 m horizontally at negative coordinates.
    const nearX = -15.3;
    const nearZ = -11.4;
    const nearGround = ground.readHeightAt({ x: nearX, z: nearZ });
    const middleFloor = spawn(writer, {
        position: [-14.8, nearGround + 3, -10.9],
        traits: [makePiece(HomePiece.Floor)],
    });
    const lowerFloor = spawn(writer, {
        position: [-14.8, nearGround + 0.5, -10.9],
        traits: [makePiece(HomePiece.Floor)],
    });
    const nearRoof = spawn(writer, {
        position: [nearX, nearGround + 6, nearZ],
        traits: [makePiece(HomePiece.Roof)],
    });
    //  Floor at exact same height as roof cover must not match (strict <).
    spawn(writer, {
        position: [nearX, nearGround + 6, nearZ],
        traits: [makePiece(HomePiece.Floor)],
    });

    made.step();
    const fills = readHomeStoreyFills(made.world);
    const byEntity = new Map(fills.map((entry) => [entry.entity, entry]));

    const firstRoofFill = byEntity.get(stackRoofs[0]);
    if (!firstRoofFill) throw new Error("Missing first stack roof fill");
    expect(Math.round((firstRoofFill.y - baseNeg) * 100) / 100).toBeCloseTo(
        0.5 + stackHeight * 3 - 0.2,
        2,
    );
    expect(Math.round(firstRoofFill.distance * 100) / 100).toBe(4.5);

    const nearBefore = byEntity.get(nearRoof);
    if (!nearBefore) throw new Error("Missing neighboring-block roof fill");
    expect(Math.round((nearBefore.y - nearGround) * 100) / 100).toBe(5.8);
    expect(Math.round(nearBefore.distance * 100) / 100).toBe(4.5);

    destroy(writer, middleFloor);
    made.step();
    const nearAfter = readHomeStoreyFills(made.world).find(
        (entry) => entry.entity === nearRoof,
    );
    if (!nearAfter) throw new Error("Missing roof fill after middle removal");
    expect(Math.round((nearAfter.y - nearGround) * 100) / 100).toBe(3.3);
    expect(Math.round(nearAfter.distance * 100) / 100).toBe(7);

    destroy(writer, lowerFloor);
    made.step();
    const nearGroundOnly = readHomeStoreyFills(made.world).find(
        (entry) => entry.entity === nearRoof,
    );
    if (!nearGroundOnly) throw new Error("Missing ground-only roof fill");
    expect(Math.round((nearGroundOnly.y - nearGround) * 100) / 100).toBe(2.8);
    expect(Math.round(nearGroundOnly.distance * 100) / 100).toBe(7.5);
});

it("invalidates cached fills when a cover entity is replaced at the identical pose", ({
    createTestWorld,
}) => {
    const made = createTestWorld();
    const writer = requireAuthority(made.world);
    made.world.spawn(GroundTrait({ surface: ground }));
    const base = ground.readHeightAt({ x: 4, z: 4 });

    const roofA = spawn(writer, {
        position: [4, base + 3, 4],
        traits: [makePiece(HomePiece.Roof)],
    });
    const otherRoof = spawn(writer, {
        position: [10, ground.readHeightAt({ x: 10, z: 4 }) + 3, 4],
        traits: [makePiece(HomePiece.Roof)],
    });
    made.step();
    expect(readHomeStoreyFills(made.world).map((f) => f.entity)).toEqual([
        roofA,
        otherRoof,
    ]);

    //  Destroy roofA and spawn an identical roofB at the exact same pose
    //  before the next tick's snapshot.
    destroy(writer, roofA);
    const roofB = spawn(writer, {
        position: [4, base + 3, 4],
        traits: [makePiece(HomePiece.Roof)],
    });
    made.step();
    const entitiesAfter = readHomeStoreyFills(made.world).map((f) => f.entity);
    expect(entitiesAfter).toContain(roofB);
    expect(entitiesAfter).toContain(otherRoof);
    expect(entitiesAfter).not.toContain(roofA);

    //  Replacing a stored piece with a fresh identical standing piece also
    //  updates entity identity.
    const storedRoof = spawn(writer, {
        position: [16, ground.readHeightAt({ x: 16, z: 4 }) + 3, 4],
        traits: [makePiece(HomePiece.Roof, true)],
    });
    made.step();
    destroy(writer, storedRoof);
    const freshRoof = spawn(writer, {
        position: [16, ground.readHeightAt({ x: 16, z: 4 }) + 3, 4],
        traits: [makePiece(HomePiece.Roof, false)],
    });
    made.step();
    expect(readHomeStoreyFills(made.world).map((f) => f.entity)).toContain(
        freshRoof,
    );

    //  A floor removed or stripped of PieceTrait is never read by a roof above
    //  it, even if another non-floor piece takes its slot at the same place.
    const siteX = 24;
    const siteZ = 4;
    const siteGround = ground.readHeightAt({ x: siteX, z: siteZ });
    const upperRoof = spawn(writer, {
        position: [siteX, siteGround + 6, siteZ],
        traits: [makePiece(HomePiece.Roof)],
    });
    let floor = spawn(writer, {
        position: [siteX, siteGround + 3, siteZ],
        traits: [makePiece(HomePiece.Floor)],
    });
    made.step();
    const withFloor = readHomeStoreyFills(made.world).find(
        (entry) => entry.entity === upperRoof,
    );
    if (!withFloor) throw new Error("Missing fill with floor");
    expect(Math.round((withFloor.y - siteGround) * 100) / 100).toBe(5.8);

    destroy(writer, floor);
    spawn(writer, {
        position: [siteX, siteGround + 5, siteZ],
        traits: [makePiece(HomePiece.Wall)],
    });
    made.step();
    const afterWallSlot = readHomeStoreyFills(made.world).find(
        (entry) => entry.entity === upperRoof,
    );
    if (!afterWallSlot) throw new Error("Missing fill after slot reuse");
    expect(Math.round((afterWallSlot.y - siteGround) * 100) / 100).toBe(2.8);

    floor = spawn(writer, {
        position: [siteX, siteGround + 3, siteZ],
        traits: [makePiece(HomePiece.Floor)],
    });
    made.step();
    removeTrait(writer, floor, PieceTrait);
    made.step();
    const afterTraitRemoved = readHomeStoreyFills(made.world).find(
        (entry) => entry.entity === upperRoof,
    );
    if (!afterTraitRemoved)
        throw new Error("Missing fill after floor loses PieceTrait");
    expect(Math.round((afterTraitRemoved.y - siteGround) * 100) / 100).toBe(
        2.8,
    );
});

it("computes 1,600 arriving pieces with bounded floor candidate reads and zero idle or HomeGoneTrait rebuilds", ({
    createTestWorld,
}) => {
    const made = createTestWorld();
    const writer = requireAuthority(made.world);
    let heightReads = 0;
    const countingGround = Object.freeze({
        ...ground,
        readHeightAt: (point: { x: number; z: number }) => {
            heightReads++;
            return ground.readHeightAt(point);
        },
    });
    made.world.spawn(GroundTrait({ surface: countingGround }));

    const floorEntities = new Set<Entity>();
    for (let cellX = 0; cellX < 20; cellX++) {
        for (let cellZ = 0; cellZ < 20; cellZ++) {
            const x = cellX * 4;
            const z = cellZ * 4;
            const base = ground.readHeightAt({ x, z });
            floorEntities.add(
                spawn(writer, {
                    position: [x, base + 0.5, z],
                    traits: [makePiece(HomePiece.Floor)],
                }),
            );
            floorEntities.add(
                spawn(writer, {
                    position: [x, base + 3.5, z],
                    traits: [makePiece(HomePiece.Floor)],
                }),
            );
            spawn(writer, {
                position: [x, base + 6.5, z],
                traits: [makePiece(HomePiece.GableRoof)],
            });
            spawn(writer, {
                position: [x, base + 0.5, z],
                traits: [makePiece(HomePiece.Wall)],
            });
        }
    }
    made.step();

    //  Count actual floor candidate TransformTrait reads inside readFloorUnder:
    //  800 floors x 1,200 covers would scan 960,000 candidates unindexed,
    //  whereas the base floor index inspects only each column's own buckets.
    const firstFloor = floorEntities.values().next().value;
    if (firstFloor === undefined) throw new Error("Missing floor entity");
    const entityProto = Object.getPrototypeOf(firstFloor) as {
        get: (this: Entity, trait: unknown) => unknown;
    };
    const originalGet = entityProto.get;
    let floorCandidateReads = 0;
    const getSpy = vi.spyOn(entityProto, "get").mockImplementation(function (
        this: Entity,
        trait: unknown,
    ) {
        if (trait === TransformTrait && floorEntities.has(this)) {
            floorCandidateReads++;
        }
        return originalGet.call(this, trait);
    });

    const querySpy = vi.spyOn(made.world, "query");
    let fills: ReturnType<typeof readHomeStoreyFills>;
    heightReads = 0;
    try {
        fills = readHomeStoreyFills(made.world);
    } finally {
        getSpy.mockRestore();
    }
    const arrivalQueryCalls = querySpy.mock.calls.length;
    querySpy.mockClear();

    expect(fills.length).toBe(800);
    expect(heightReads).toBeLessThanOrEqual(1200);
    //  One snapshot refresh plus one floor-index refresh for all 1,200 covers
    //  (<= 10 tracking/ground queries vs > 1,200 when refreshing per cover).
    expect(arrivalQueryCalls).toBeLessThanOrEqual(10);
    //  800 initial index reads + <= 4 buckets x 2 floors per cover (9,600) =
    //  <= 10,400 total vs 960,000 for a nested all-piece scan (~100x smaller).
    expect(floorCandidateReads).toBeGreaterThan(800);
    expect(floorCandidateReads).toBeLessThanOrEqual(10_400);

    heightReads = 0;
    for (let step = 0; step < 3; step++) {
        made.step();
        const cached = readHomeStoreyFills(made.world);
        expect(cached.length).toBe(800);
    }
    expect(heightReads).toBe(0);

    //  Subsequent piece-change rebuild also refreshes the floor index once.
    const addedWall = spawn(writer, {
        position: [-40, 0, -40],
        traits: [makePiece(HomePiece.Wall)],
    });
    made.step();
    querySpy.mockClear();
    expect(readHomeStoreyFills(made.world).length).toBe(800);
    expect(querySpy.mock.calls.length).toBeLessThanOrEqual(10);
    destroy(writer, addedWall);
    made.step();
    expect(readHomeStoreyFills(made.world).length).toBe(800);
    querySpy.mockRestore();

    //  Room-only HomeGoneTrait must not trigger a town-wide fill rebuild.
    const firstCover = fills[0].entity;
    heightReads = 0;
    addTrait(writer, firstCover, HomeGoneTrait);
    made.step();
    expect(readHomeStoreyFills(made.world).length).toBe(800);
    removeTrait(writer, firstCover, HomeGoneTrait);
    made.step();
    expect(readHomeStoreyFills(made.world).length).toBe(800);
    expect(heightReads).toBe(0);

    //  Page-replicated HomeHeldTrait drops and restores the held cover's fill.
    addTrait(writer, firstCover, HomeHeldTrait);
    made.step();
    expect(readHomeStoreyFills(made.world).length).toBe(799);
    removeTrait(writer, firstCover, HomeHeldTrait);
    made.step();
    expect(readHomeStoreyFills(made.world).length).toBe(800);
});

it("updates readFloorsUnder on floor removal, horizontal bucket move, level change and kind change", ({
    createTestWorld,
}) => {
    const made = createTestWorld();
    const writer = requireAuthority(made.world);
    const identityRotation = new Quaternion(0, 0, 0, 1);
    const unitScale = new Vector3(1, 1, 1);

    const floorA = spawn(writer, {
        position: [2, 3, 2],
        traits: [makePiece(HomePiece.Floor)],
    });
    const floorB = spawn(writer, {
        position: [20, 3, 2],
        traits: [makePiece(HomePiece.Floor)],
    });
    made.step();

    //  Initial batch read indexes both floors in one refresh.
    expect(
        readFloorsUnder(made.world, [
            { x: 2, z: 2, cover: 8, ground: 0 },
            { x: 10, z: 2, cover: 8, ground: 0 },
            { x: 20, z: 2, cover: 8, ground: 0 },
        ]),
    ).toEqual([3, 0, 3]);

    //  1. Piece moved across horizontal 2 m buckets: leaves old bucket and
    //  appears in the new bucket on the next batch read.
    setTraitForTest(floorA, TransformTrait, {
        position: new Vector3(10, 3, 2),
        rotation: identityRotation,
        scale: unitScale,
    });
    made.step();
    expect(
        readFloorsUnder(made.world, [
            { x: 2, z: 2, cover: 8, ground: 0 },
            { x: 10, z: 2, cover: 8, ground: 0 },
        ]),
    ).toEqual([0, 3]);

    //  2. Level changed (y raised, then raised above cover): live TransformTrait
    //  read reflects both changes on the next batch read.
    setTraitForTest(floorA, TransformTrait, {
        position: new Vector3(10, 5.5, 2),
        rotation: identityRotation,
        scale: unitScale,
    });
    made.step();
    expect(
        readFloorsUnder(made.world, [{ x: 10, z: 2, cover: 8, ground: 0 }]),
    ).toEqual([5.5]);
    setTraitForTest(floorA, TransformTrait, {
        position: new Vector3(10, 8, 2),
        rotation: identityRotation,
        scale: unitScale,
    });
    made.step();
    expect(
        readFloorsUnder(made.world, [{ x: 10, z: 2, cover: 8, ground: 0 }]),
    ).toEqual([0]);

    //  3. Piece kind changed away from Floor and back via PieceTrait.
    setTrait(writer, floorB, PieceTrait, { piece: HomePiece.Wall });
    made.step();
    expect(
        readFloorsUnder(made.world, [{ x: 20, z: 2, cover: 8, ground: 0 }]),
    ).toEqual([0]);
    setTrait(writer, floorB, PieceTrait, { piece: HomePiece.Floor });
    made.step();
    expect(
        readFloorsUnder(made.world, [{ x: 20, z: 2, cover: 8, ground: 0 }]),
    ).toEqual([3]);

    //  4. Piece removed (destroyed, and stripped of PieceTrait): next batch read
    //  returns ground.
    destroy(writer, floorB);
    made.step();
    expect(
        readFloorsUnder(made.world, [{ x: 20, z: 2, cover: 8, ground: 0 }]),
    ).toEqual([0]);

    setTraitForTest(floorA, TransformTrait, {
        position: new Vector3(10, 4, 2),
        rotation: identityRotation,
        scale: unitScale,
    });
    made.step();
    expect(
        readFloorsUnder(made.world, [{ x: 10, z: 2, cover: 8, ground: 0 }]),
    ).toEqual([4]);
    removeTrait(writer, floorA, PieceTrait);
    made.step();
    expect(
        readFloorsUnder(made.world, [{ x: 10, z: 2, cover: 8, ground: 0 }]),
    ).toEqual([0]);
});

it("updates readFloorsUnder and readHomeStoreyFills through the building plugin Move, Store and Retrieve verbs", ({
    createTestWorld,
}) => {
    const made = createTestWorld({
        plugins: [
            building({
                pieces: [
                    homePieces[HomePiece.Floor],
                    homePieces[HomePiece.Roof],
                ],
                cellSize: 2,
                levelHeight: 0.5,
                storage: PieceStorage.World,
            }),
        ],
    });
    const flatGround = createGroundSurface();
    made.world.spawn(GroundTrait({ surface: flatGround }));

    let floor: Entity | undefined;
    let roofAtOrigin: Entity | undefined;
    let roofAtTarget: Entity | undefined;
    runAuthoritativeSystemForTest(made, (step) => {
        floor = placePiece(step, homePieces[HomePiece.Floor], {
            cell: [1, 6, 1],
        }).entity;
        roofAtOrigin = placePiece(step, homePieces[HomePiece.Roof], {
            cell: [1, 12, 1],
        }).entity;
        roofAtTarget = placePiece(step, homePieces[HomePiece.Roof], {
            cell: [5, 12, 1],
        }).entity;
    });
    if (!floor || !roofAtOrigin || !roofAtTarget) {
        throw new Error("Expected placed floor and roofs");
    }
    const placedFloor = floor;
    made.step();

    //  2x2 floor at cell [1, 6, 1] has centre (4, 3, 4); at [5, 6, 1] has
    //  centre (12, 3, 4).
    const originX = placedFloor.get(TransformTrait)?.position.x ?? 0;
    const originZ = placedFloor.get(TransformTrait)?.position.z ?? 0;
    const targetX = roofAtTarget.get(TransformTrait)?.position.x ?? 0;
    const targetZ = roofAtTarget.get(TransformTrait)?.position.z ?? 0;
    expect(
        readFloorsUnder(made.world, [
            { x: originX, z: originZ, cover: 6, ground: 0 },
            { x: targetX, z: targetZ, cover: 6, ground: 0 },
        ]),
    ).toEqual([3, 0]);
    const originFillBefore = readHomeStoreyFills(made.world).find(
        (fill) => fill.entity === roofAtOrigin,
    );
    const targetFillBefore = readHomeStoreyFills(made.world).find(
        (fill) => fill.entity === roofAtTarget,
    );
    expect(originFillBefore?.y).toBeCloseTo(5.8, 2);
    expect(targetFillBefore?.y).toBeCloseTo(2.8, 2);

    //  1. Move verb (setTrait PieceTrait + writePiecePose/teleport) re-buckets
    //  the floor from origin to target.
    runAuthoritativeSystemForTest(made, (step) => {
        expect(movePiece(step, placedFloor, { cell: [5, 6, 1] })).toEqual({
            entity: placedFloor,
        });
    });
    made.step();
    expect(
        readFloorsUnder(made.world, [
            { x: originX, z: originZ, cover: 6, ground: 0 },
            { x: targetX, z: targetZ, cover: 6, ground: 0 },
        ]),
    ).toEqual([0, 3]);
    const originFillAfterMove = readHomeStoreyFills(made.world).find(
        (fill) => fill.entity === roofAtOrigin,
    );
    const targetFillAfterMove = readHomeStoreyFills(made.world).find(
        (fill) => fill.entity === roofAtTarget,
    );
    expect(originFillAfterMove?.y).toBeCloseTo(2.8, 2);
    expect(targetFillAfterMove?.y).toBeCloseTo(5.8, 2);

    //  2. Store verb sets PieceTrait.isStored = true: stored floor must no
    //  longer count under the roof at target.
    runAuthoritativeSystemForTest(made, (step) => {
        expect(storePiece(step, placedFloor)).toEqual({ entity: placedFloor });
    });
    made.step();
    expect(
        readFloorsUnder(made.world, [
            { x: targetX, z: targetZ, cover: 6, ground: 0 },
        ]),
    ).toEqual([0]);
    const targetFillAfterStore = readHomeStoreyFills(made.world).find(
        (fill) => fill.entity === roofAtTarget,
    );
    expect(targetFillAfterStore?.y).toBeCloseTo(2.8, 2);

    //  3. Retrieve via Move verb restores the stored floor at level 4 (y = 2).
    runAuthoritativeSystemForTest(made, (step) => {
        expect(movePiece(step, placedFloor, { cell: [5, 4, 1] })).toEqual({
            entity: placedFloor,
        });
    });
    made.step();
    expect(
        readFloorsUnder(made.world, [
            { x: targetX, z: targetZ, cover: 6, ground: 0 },
        ]),
    ).toEqual([2]);
    const targetFillAfterRetrieve = readHomeStoreyFills(made.world).find(
        (fill) => fill.entity === roofAtTarget,
    );
    expect(targetFillAfterRetrieve?.y).toBeCloseTo(4.8, 2);
    expect(targetFillAfterRetrieve?.distance).toBeCloseTo(5.5, 2);
});
