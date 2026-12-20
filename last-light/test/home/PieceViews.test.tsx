// @vitest-environment node
import { act, create } from "@react-three/test-renderer";
import {
    createGroundSurface,
    DayClockTrait,
    GroundTrait,
    readyRendererForTest,
    WorldProvider,
    type EntityViewProps,
    type ModelViewProps,
    type PointLightObject,
    type PointLightProps,
} from "@spawnite/engine";
import { PieceTrait } from "@spawnite/engine/building";
import {
    requireAuthority,
    setTrait,
    spawn,
    type Entity,
} from "@spawnite/engine/core";
import { it, type CreateTestWorldResult } from "@spawnite/engine/testing";
import { heightfieldMapSchema } from "@spawnite/schema";
import { createContext, type ComponentType } from "react";
import { Mesh, MeshBasicMaterial, MeshStandardMaterial, Vector3 } from "three";
import { expect, onTestFinished, vi } from "vitest";
import { DoorTrait } from "../../src/home/doors";
import { homePieces } from "../../src/home/kit";
import { pieceModels } from "../../src/home/PieceViews";
import {
    HomePieceWarmCopies,
    PieceWarmModels,
} from "../../src/home/PieceWarmth";
import { Facing, HomePiece } from "../../src/home/pieces";
import { HomeStoreyFills } from "../../src/home/StoreyFills";
import forestEdgeMap from "../../src/maps/forest-edge.json";
import { readCycleHour } from "../../src/night/clock";
import { noonSecond } from "../../src/scenes/forestLooks";

//  A home's pieces stand still, so each model a piece's view draws takes
//  the piece's entity, whose fixed body stands it in the sun's cached
//  shadow: a level with no live cascade, such as Low, shades a home's
//  inside from that map alone. A door's or a gate's leaf swings, so it
//  takes none and keeps casting live. A roof, and a floor a storey up,
//  carries the day's fill under it, a cue, so every level lights the
//  storey under it alike, whole at noon and out at night.

/** What the piece being drawn drew: each model by its name with the entity
 *  it took, and each light with its reach. */
const drawn = vi.hoisted(() => ({
    models: new Map<string, unknown>(),
    /** Each model's material, where the view gave one. */
    materials: new Map<string, unknown>(),
    /** The name of each model standing, once for each, so a piece that
     *  draws one model three times shows three. */
    standing: [] as string[],
    /** Each model standing with the material it wears, once for each. */
    wearing: [] as { name: string; material: unknown }[],
    /** Whether the crafting table's models are registered, which the
     *  table's view asks to pick its model or its stand-in. */
    isTableBaked: true,
    lights: [] as {
        cue?: boolean;
        distance?: number;
        handle: import("three").Object3D & { intensity: number };
    }[],
}));

const SunDirectionContext = createContext<Vector3 | null>(null);

vi.mock("@spawnite/engine", async (importOriginal) => {
    const { use, useEffect, useImperativeHandle, useRef } =
        await import("react");
    const { Object3D } = await import("three");
    const engine = await importOriginal<typeof import("@spawnite/engine")>();
    return {
        ...engine,
        useLookDaylight: () => {
            const daylight = engine.useLookDaylight();
            const sunDirection = use(SunDirectionContext);
            return sunDirection ? { ...daylight, sunDirection } : daylight;
        },
        readModel: (name: Parameters<typeof engine.readModel>[0]) => {
            if (!name.startsWith("home-crafting-table"))
                return engine.readModel(name);
            if (!drawn.isTableBaked) throw new Error(`No model ${name}`);
            return `/models/${name}.glb`;
        },
        ModelView: ({ name, entity, material }: ModelViewProps) => {
            drawn.models.set(name, entity);
            drawn.materials.set(name, material);
            useEffect(() => {
                drawn.standing.push(name);
                return () => {
                    drawn.standing.splice(drawn.standing.indexOf(name), 1);
                };
            }, [name]);
            useEffect(() => {
                const worn = { name, material };
                drawn.wearing.push(worn);
                return () => {
                    drawn.wearing.splice(drawn.wearing.indexOf(worn), 1);
                };
            }, [name, material]);
            return null;
        },
        //  A light only a Game's light pool draws: an object placed where
        //  the light stands, whose intensity a frame writes.
        PointLight: ({
            cue,
            intensity = 1,
            distance,
            position,
            ref,
        }: PointLightProps) => {
            //  Made once a mount, and listed as it is made.
            const lightRef = useRef<
                (InstanceType<typeof Object3D> & { intensity: number }) | null
            >(null);
            if (!lightRef.current) {
                lightRef.current = Object.assign(new Object3D(), {
                    intensity,
                });
                drawn.lights.push({
                    cue,
                    distance,
                    handle: lightRef.current,
                });
            }
            //  The fill writes the intensity and reads the world position
            //  alone, which the stand-in holds; a pool's light needs a Game.
            useImperativeHandle(
                ref,
                () => lightRef.current as unknown as PointLightObject,
            );
            return <primitive object={lightRef.current} position={position} />;
        },
    };
});

//  The torch's flame loads its atlas, which a node page has no image for.
vi.mock("../../src/lantern/PaintedFlame", () => ({
    PaintedFlame: () => null,
    torchFlame: {},
}));

/** The models whose own motion keeps them out of the cached shadow. */
const swinging = new Set(["home-door-leaf", "home-gate-leaf"]);

/** The pieces whose models draw their live part too: a door's and a
 *  gate's leaf. */
const modelsWithLeaf = new Set<HomePiece>([HomePiece.Door, HomePiece.Gate]);

/** Each piece as a page draws it, as one view: its models, which its rows
 *  stand as, and the live part the kit mounts beside them. */
const placedViews = Object.fromEntries(
    Object.values(HomePiece).map((piece) => {
        const Models = pieceModels[piece];
        const Live = modelsWithLeaf.has(piece) ? null : homePieces[piece].view;
        function PlacedPiece({ entity }: EntityViewProps) {
            return (
                <>
                    <Models entity={entity} />
                    {Live ? <Live entity={entity} /> : null}
                </>
            );
        }
        return [piece, PlacedPiece];
    }),
) as Record<HomePiece, ComponentType<EntityViewProps>>;

/** Draws each piece's view of `entity` alone, and hands what it drew to
 *  `read`. */
async function drawEachPiece(
    world: CreateTestWorldResult["world"],
    entity: Entity,
    read: (piece: HomePiece) => void,
) {
    await readyRendererForTest();
    for (const piece of Object.values(HomePiece)) {
        drawn.models.clear();
        drawn.lights.length = 0;
        const View = placedViews[piece];
        const renderer = await create(
            <WorldProvider world={world}>
                <View entity={entity} />
            </WorldProvider>,
        );
        read(piece);
        await act(() => renderer.unmount());
    }
}

it("hands every still model of every piece its entity, and no swinging leaf", async ({
    createTestWorld,
}) => {
    const { world } = createTestWorld();
    const entity = spawn(requireAuthority(world), { traits: [] });
    const models = new Map<string, unknown>();
    await drawEachPiece(world, entity, (piece) => {
        //  Every piece draws a model of its own or a variant's.
        expect([piece, drawn.models.size > 0]).toEqual([piece, true]);
        for (const [name, taken] of drawn.models) models.set(name, taken);
    });
    for (const [name, taken] of models)
        expect([name, taken]).toEqual([
            name,
            swinging.has(name) ? undefined : entity,
        ]);
});

it("draws the crafting table's model for its tier once registered, else a stand-in of boards", async ({
    createTestWorld,
}) => {
    const { world } = createTestWorld();
    const entity = spawn(requireAuthority(world), { traits: [] });
    const View = placedViews[HomePiece.CraftingTable];
    await readyRendererForTest();
    const draw = async () => {
        drawn.models.clear();
        const renderer = await create(
            <WorldProvider world={world}>
                <View entity={entity} />
            </WorldProvider>,
        );
        let meshes = 0;
        renderer.scene.instance.traverse((object) => {
            if (object instanceof Mesh) meshes++;
        });
        const models = new Map(drawn.models);
        await act(() => renderer.unmount());
        return { models, meshes };
    };
    //  An entity with no place reads tier I.
    expect(await draw()).toEqual({
        models: new Map([["home-crafting-table", entity]]),
        meshes: 0,
    });
    drawn.isTableBaked = false;
    onTestFinished(() => {
        drawn.isTableBaked = true;
    });
    //  The top, four legs and the back board.
    expect(await draw()).toEqual({ models: new Map(), meshes: 6 });
});

//  The preview draws a wall's first draw, unturned: a placed wall picks
//  one of its draws, and whether it stands end for end, by its cell, which
//  changes its boards and not where it stands or which way it faces. So
//  the views here draw an entity with no place, as the preview has none.
it("previews every piece as the models its view draws, as many of each, each in the preview's material, with no entity and no light", async ({
    createTestWorld,
}) => {
    const { world } = createTestWorld();
    const entity = spawn(requireAuthority(world), { traits: [] });
    const viewed = new Map<HomePiece, string[]>();
    await drawEachPiece(world, entity, (piece) =>
        viewed.set(piece, [...drawn.standing].sort()),
    );
    expect(
        viewed.get(HomePiece.LargeKiln)?.length,
        "the large kiln's three bodies",
    ).toBe(3 * (viewed.get(HomePiece.Kiln)?.length ?? 0));
    expect(
        viewed.get(HomePiece.Ramp),
        "the ramp draws the stair model",
    ).toEqual(["home-stairs"]);
    expect(
        viewed.get(HomePiece.GardenBed),
        "the garden bed draws its baked model",
    ).toEqual(["home-garden-bed"]);
    const seeThrough = new MeshStandardMaterial();
    const preview = () => seeThrough;
    const meshCounts = new Map<HomePiece, number>();
    const throatCounts = new Map<HomePiece, number>();
    for (const piece of Object.values(HomePiece)) {
        drawn.models.clear();
        drawn.materials.clear();
        drawn.lights.length = 0;
        const Models = pieceModels[piece];
        const renderer = await create(
            <WorldProvider world={world}>
                <Models preview={preview} />
            </WorldProvider>,
        );
        expect([piece, [...drawn.standing].sort()]).toEqual([
            piece,
            viewed.get(piece),
        ]);
        for (const [name, taken] of drawn.models)
            expect([piece, name, taken, drawn.materials.get(name)]).toEqual([
                piece,
                name,
                undefined,
                preview,
            ]);
        expect([piece, drawn.lights.length]).toEqual([piece, 0]);
        //  The meshes a view draws beside its models, such as a kiln's
        //  coals, wear the preview's material too, all but the kiln's
        //  throat, which stays black to show the mouth's side.
        const meshes: Mesh[] = [];
        let throats = 0;
        renderer.scene.instance.traverse((object) => {
            if (!(object instanceof Mesh)) return;
            const material = object.material;
            if (!(material instanceof MeshBasicMaterial)) {
                meshes.push(object);
                return;
            }
            //  An unlit, opaque, near-black face: the throat as placed.
            if (
                !material.transparent &&
                material.opacity === 1 &&
                material.color.getHSL({ h: 0, s: 0, l: 0 }).l < 0.05
            )
                throats++;
        });
        meshCounts.set(piece, meshes.length);
        throatCounts.set(piece, throats);
        for (const mesh of meshes)
            expect([piece, mesh.material === seeThrough]).toEqual([
                piece,
                true,
            ]);
        await act(() => renderer.unmount());
    }
    expect(meshCounts.get(HomePiece.Kiln), "the kiln's mouth").toBeGreaterThan(
        0,
    );
    expect(meshCounts.get(HomePiece.LargeKiln), "three mouths").toBe(
        3 * (meshCounts.get(HomePiece.Kiln) ?? 0),
    );
    expect(
        [
            throatCounts.get(HomePiece.Kiln),
            throatCounts.get(HomePiece.LargeKiln),
        ],
        "one black throat a kiln body",
    ).toEqual([1, 3]);
    seeThrough.dispose();
});

//  A piece's own materials first draw when it is placed, since the
//  hammer's preview wears its own, so their programs build off the frame
//  and a kiln's body showed after its coals. The warm copies build them
//  from the page's load, for each draw a log wall picks by its cell and
//  each facing.
it("keeps every model a placed piece draws warm, in each draw and facing and the material it wears placed, once, with no entity", async ({
    createTestWorld,
}) => {
    const { world } = createTestWorld();
    const writer = requireAuthority(world);
    await readyRendererForTest();
    //  Each material by the order it was first seen, so a model and the
    //  material it wears read as one line.
    const materialIds = new Map<unknown, number>();
    const readWorn = () =>
        drawn.wearing.map(({ name, material }) => {
            expect(name).toMatch(/^home-/);
            if (!materialIds.has(material))
                materialIds.set(material, materialIds.size);
            return `${name} in ${materialIds.get(material)}`;
        });
    const count = (lines: readonly string[]) => {
        const counts = new Map<string, number>();
        for (const line of lines) counts.set(line, (counts.get(line) ?? 0) + 1);
        return counts;
    };
    const warmEach: string[] = [];
    for (const piece of Object.values(HomePiece)) {
        //  The piece placed in each facing at three cells along a line,
        //  where a log wall wears each of its three draws: each model and
        //  material, as many as one placement draws.
        const placed = new Map<string, number>();
        for (const variant of Object.values(Facing))
            for (const x of [0, 1, 2]) {
                const entity = spawn(writer, {
                    traits: [
                        PieceTrait({
                            piece,
                            x,
                            y: 0,
                            z: 0,
                            quarterTurns: 0,
                            variant,
                            placedBy: "",
                            isStored: false,
                            storedBy: "",
                        }),
                    ],
                });
                const View = placedViews[piece];
                const renderer = await create(
                    <WorldProvider world={world}>
                        <View entity={entity} />
                    </WorldProvider>,
                );
                for (const [line, many] of count(readWorn()))
                    placed.set(line, Math.max(placed.get(line) ?? 0, many));
                await act(() => renderer.unmount());
            }
        const renderer = await create(
            <WorldProvider world={world}>
                <PieceWarmModels piece={piece} />
            </WorldProvider>,
        );
        const warm = readWorn();
        expect([piece, count(warm)]).toEqual([piece, placed]);
        warmEach.push(...warm);
        await act(() => renderer.unmount());
    }
    //  The page's copies hold every piece's.
    drawn.models.clear();
    const renderer = await create(
        <WorldProvider world={world}>
            <HomePieceWarmCopies />
        </WorldProvider>,
    );
    expect(readWorn().sort()).toEqual(warmEach.sort());
    for (const [name, taken] of drawn.models)
        expect([name, taken]).toEqual([name, undefined]);
    await act(() => renderer.unmount());
});

/** A day clock held at `hourAtTick`, as the look list's shots hold one. */
const heldAt = (hourAtTick: number) =>
    DayClockTrait({
        atSeconds: 0,
        hourAtTick,
        dayLengthSeconds: 1680,
        pausedAtSeconds: 0,
    });

/** The `walk` shot's noon, the day clock's hour at the noon look's, and
 *  its night 19.7143. */
const noonClock = Math.round(readCycleHour(noonSecond) * 1e4) / 1e4;
const nightClock = 19.7143;

/** The forest edge's ground, which a home stands over. */
const ground = createGroundSurface(heightfieldMapSchema.parse(forestEdgeMap));

/** The test renderer's camera. */
const eye = new Vector3(0, 0, 5);

/** A piece's view to draw and where: its piece, its block's middle, its
 *  height over the ground there, the heights over the ground of the floors
 *  of its block, and the day clock's hour. */
interface DrawnPiece {
    piece: HomePiece;
    x?: number;
    z?: number;
    over: number;
    floors?: readonly number[];
    hourAtTick: number;
}

/** Draws a piece's view standing where `drawnPiece` says, as its Entity
 *  stands it, for one frame, and hands back each light it drew: its
 *  strength, its height over the ground, its reach and its metres from the
 *  camera. */
async function readFills(
    world: CreateTestWorldResult["world"],
    { piece, x = 6, z = -2, over, floors = [], hourAtTick }: DrawnPiece,
) {
    const writer = requireAuthority(world);
    spawn(writer, { traits: [heldAt(hourAtTick)] });
    //  The ground's surface holds typed arrays, which a spawn's copy
    //  refuses, so it is laid as a scene's Landscape lays it.
    world.spawn(GroundTrait({ surface: ground }));
    const base = ground.readHeightAt({ x, z });
    for (const floor of floors)
        spawn(writer, {
            position: [x, base + floor, z],
            traits: [
                PieceTrait({
                    piece: HomePiece.Floor,
                    x: 0,
                    y: 0,
                    z: 0,
                    quarterTurns: 0,
                    variant: "",
                    placedBy: "",
                    isStored: false,
                    storedBy: "",
                }),
            ],
        });
    const at: [number, number, number] = [x, base + over, z];
    const entity = spawn(writer, {
        position: at,
        traits: [
            PieceTrait({
                piece,
                x: 0,
                y: 0,
                z: 0,
                quarterTurns: 0,
                variant: "",
                placedBy: "",
                isStored: false,
                storedBy: "",
            }),
        ],
    });
    drawn.lights.length = 0;
    await readyRendererForTest();
    const View = placedViews[piece];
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
                <group position={at}>
                    <View entity={entity} />
                </group>
            </SunDirectionContext>
        </WorldProvider>,
    );
    await act(() => renderer.advanceFrames(1, 1 / 60));
    const round = (value: number) => Math.round(value * 100) / 100;
    const lights = drawn.lights.map(({ cue, distance, handle }) => {
        const place = handle.getWorldPosition(new Vector3());
        return {
            cue,
            //  The noon look's hour stands a hair off the clock's step.
            intensity: round(handle.intensity),
            height: round(place.y - base),
            distance: distance === undefined ? undefined : round(distance),
            fromEye: place.distanceTo(eye),
        };
    });
    await act(() => renderer.unmount());
    return lights;
}

it("lights the storey under each roof 2.8 m over the ground, whole at noon, as a cue, and not at night", async ({
    createTestWorld,
}) => {
    for (const piece of [HomePiece.Roof, HomePiece.GableRoof])
        for (const [hourAtTick, intensity] of [
            [noonClock, 6],
            [nightClock, 0],
        ]) {
            const [fill, ...rest] = await readFills(createTestWorld().world, {
                piece,
                over: 3,
                hourAtTick,
            });
            expect([piece, rest, fill?.cue, fill?.intensity]).toEqual([
                piece,
                [],
                true,
                intensity,
            ]);
            expect([fill?.height, fill?.distance]).toEqual([2.8, 4.5]);
        }
});

it("lights a room two storeys tall from where a storey's fill stands, reaching its roof", async ({
    createTestWorld,
}) => {
    const fills = await readFills(createTestWorld().world, {
        piece: HomePiece.GableRoof,
        over: 6.5,
        floors: [0.5],
        hourAtTick: noonClock,
    });
    expect(fills.map(({ height, distance }) => [height, distance])).toEqual([
        [3.3, 7.5],
    ]);
});

it("lights the storey under a floor a storey up, and nothing under a floor on the ground", async ({
    createTestWorld,
}) => {
    const up = await readFills(createTestWorld().world, {
        piece: HomePiece.Floor,
        over: 3,
        hourAtTick: noonClock,
    });
    expect(up.map(({ intensity, height }) => [intensity, height])).toEqual([
        [6, 2.55],
    ]);
    expect(
        await readFills(createTestWorld().world, {
            piece: HomePiece.Floor,
            over: 0.5,
            hourAtTick: noonClock,
        }),
    ).toEqual([]);
});

it("burns a roof's fill whole within 15 m of the camera, half at 17.5 m and not past 20 m", async ({
    createTestWorld,
}) => {
    /** The fill of a roof whose light stands `metres` from the camera,
     *  along -z from it at x 0. */
    const read = async (metres: number) => {
        let z = eye.z - metres;
        for (let pass = 0; pass < 6; pass++) {
            const rise = ground.readHeightAt({ x: 0, z }) + 2.8 - eye.y;
            z = eye.z - Math.sqrt(metres * metres - rise * rise);
        }
        const [fill] = await readFills(createTestWorld().world, {
            piece: HomePiece.GableRoof,
            x: 0,
            z,
            over: 3,
            hourAtTick: noonClock,
        });
        return fill ? [Math.round(fill.fromEye), fill.intensity] : null;
    };
    expect([await read(15), await read(17.5), await read(21)]).toEqual([
        [15, 6],
        [18, 3],
        null,
    ]);
});

//  The take-down draws the piece it aims at as it stands: an open door's
//  or gate's leaf swung open, never the closed leaf of an unplaced piece,
//  and still with no entity on any model, so its place is not taken twice.
it("previews an open door's and gate's leaf open when the take-down copies the aimed piece's pose", async ({
    createTestWorld,
}) => {
    const { world } = createTestWorld();
    const authority = requireAuthority(world);
    const open = spawn(authority, {
        traits: [DoorTrait({ isOpen: true, leaf: 0 })],
    });
    const shut = spawn(authority, {
        traits: [DoorTrait({ isOpen: false, leaf: 0 })],
    });
    const seeThrough = new MeshStandardMaterial();
    const preview = () => seeThrough;
    await readyRendererForTest();
    const readSwungOpen = async (piece: HomePiece, poseOf?: Entity) => {
        drawn.models.clear();
        const Models = pieceModels[piece];
        const renderer = await create(
            <WorldProvider world={world}>
                <Models preview={preview} poseOf={poseOf} />
            </WorldProvider>,
        );
        let isSwung = false;
        renderer.scene.instance.traverse((object) => {
            if (Math.abs(object.rotation.y - Math.PI / 2) < 1e-6)
                isSwung = true;
        });
        const taken = [...drawn.models.values()];
        await act(() => renderer.unmount());
        return { isSwung, taken };
    };
    for (const piece of [HomePiece.Door, HomePiece.Gate]) {
        const swung = await readSwungOpen(piece, open);
        expect([piece, swung.isSwung]).toEqual([piece, true]);
        expect(swung.taken.every((taken) => taken === undefined)).toBe(true);
        expect([piece, (await readSwungOpen(piece, shut)).isSwung]).toEqual([
            piece,
            false,
        ]);
        expect([piece, (await readSwungOpen(piece)).isSwung]).toEqual([
            piece,
            false,
        ]);
    }
});

//  The take-down's copy of an aimed door moved to another door stands at
//  that door's angle at once, and a door that opens swings there over a
//  few frames rather than snapping.
it("stands the copied leaf at the new door's angle when the aim moves, and swings a leaf that opens", async ({
    createTestWorld,
}) => {
    const { world } = createTestWorld();
    const authority = requireAuthority(world);
    const open = spawn(authority, {
        traits: [DoorTrait({ isOpen: true, leaf: 0 })],
    });
    const shut = spawn(authority, {
        traits: [DoorTrait({ isOpen: false, leaf: 0 })],
    });
    const seeThrough = new MeshStandardMaterial();
    const preview = () => seeThrough;
    await readyRendererForTest();
    const Models = pieceModels[HomePiece.Door];
    const draw = (poseOf: Entity) => (
        <WorldProvider world={world}>
            <Models preview={preview} poseOf={poseOf} />
        </WorldProvider>
    );
    const renderer = await create(draw(shut));
    const readAngle = () => {
        let most = 0;
        renderer.scene.instance.traverse((object) => {
            most = Math.max(most, object.rotation.y);
        });
        return most;
    };
    await act(() => renderer.advanceFrames(2, 1 / 60));
    expect(readAngle()).toBe(0);
    await act(() => renderer.update(draw(open)));
    expect(readAngle()).toBeCloseTo(Math.PI / 2, 6);
    await act(() => renderer.advanceFrames(1, 1 / 60));
    expect(readAngle()).toBeCloseTo(Math.PI / 2, 6);
    await act(() => renderer.update(draw(shut)));
    expect(readAngle()).toBe(0);
    await act(() => renderer.advanceFrames(1, 1 / 60));
    expect(readAngle()).toBe(0);
    //  The same door opening swings: part of the way after a frame.
    act(() => {
        setTrait(requireAuthority(world), shut, DoorTrait, {
            isOpen: true,
            leaf: 0,
        });
    });
    await act(() => renderer.advanceFrames(1, 1 / 60));
    expect(readAngle()).toBeGreaterThan(0);
    expect(readAngle()).toBeLessThan(Math.PI / 4);
    await act(() => renderer.advanceFrames(60, 1 / 60));
    expect(readAngle()).toBeCloseTo(Math.PI / 2, 6);
    await act(() => renderer.unmount());
});

//  The take-down's copy of a door aimed at while its leaf swings stands
//  where the leaf is, not at the stop it swings to.
it("stands the copied leaf where a swinging leaf is", async ({
    createTestWorld,
}) => {
    const { world } = createTestWorld();
    const authority = requireAuthority(world);
    const door = spawn(authority, {
        traits: [DoorTrait({ isOpen: false, leaf: 0 })],
    });
    const seeThrough = new MeshStandardMaterial();
    await readyRendererForTest();
    const Models = pieceModels[HomePiece.Door];
    const readAngle = (renderer: Awaited<ReturnType<typeof create>>) => {
        let most = 0;
        renderer.scene.instance.traverse((object) => {
            most = Math.max(most, object.rotation.y);
        });
        return most;
    };
    const live = await create(
        <WorldProvider world={world}>
            <Models entity={door} />
        </WorldProvider>,
    );
    act(() => {
        setTrait(requireAuthority(world), door, DoorTrait, {
            isOpen: true,
            leaf: 0,
        });
    });
    await act(() => live.advanceFrames(2, 1 / 60));
    const swinging = readAngle(live);
    expect(swinging).toBeGreaterThan(0.1);
    expect(swinging).toBeLessThan(Math.PI / 2 - 0.1);
    const copy = await create(
        <WorldProvider world={world}>
            <Models preview={() => seeThrough} poseOf={door} />
        </WorldProvider>,
    );
    expect(readAngle(copy)).toBeCloseTo(swinging, 6);
    await act(() => copy.unmount());
    await act(() => live.unmount());
});

//  In one frame loop, the copy moved onto a door whose leaf then swings
//  reads the leaf's angle as that frame stepped it, never a frame late.
it("keeps the copied leaf with a door's swing in the same frame after the aim moves onto it", async ({
    createTestWorld,
}) => {
    const { world } = createTestWorld();
    const authority = requireAuthority(world);
    const first = spawn(authority, {
        traits: [DoorTrait({ isOpen: false, leaf: 0 })],
    });
    const second = spawn(authority, {
        traits: [DoorTrait({ isOpen: false, leaf: 0 })],
    });
    const seeThrough = new MeshStandardMaterial();
    await readyRendererForTest();
    const Models = pieceModels[HomePiece.Door];
    //  The copy mounts first, so its frame callbacks come before the
    //  second door's, which mounts later.
    const draw = (poseOf: Entity, withSecond: boolean) => (
        <WorldProvider world={world}>
            <group name="first">
                <Models entity={first} />
            </group>
            <group name="copy">
                <Models preview={() => seeThrough} poseOf={poseOf} />
            </group>
            {withSecond && (
                <group name="second">
                    <Models entity={second} />
                </group>
            )}
        </WorldProvider>
    );
    const renderer = await create(draw(first, false));
    const readAngle = (name: string) => {
        let most = 0;
        renderer.scene.instance.getObjectByName(name)?.traverse((object) => {
            most = Math.max(most, object.rotation.y);
        });
        return most;
    };
    await act(() => renderer.advanceFrames(1, 1 / 60));
    await act(() => renderer.update(draw(first, true)));
    await act(() => renderer.advanceFrames(1, 1 / 60));
    await act(() => renderer.update(draw(second, true)));
    act(() => {
        setTrait(requireAuthority(world), second, DoorTrait, {
            isOpen: true,
            leaf: 0,
        });
    });
    for (let frame = 0; frame < 3; frame++) {
        await act(() => renderer.advanceFrames(1, 1 / 60));
        const live = readAngle("second");
        expect(live).toBeGreaterThan(0);
        expect(live).toBeLessThan(Math.PI / 2);
        expect(readAngle("copy")).toBeCloseTo(live, 6);
    }
    expect(readAngle("first")).toBe(0);
    await act(() => renderer.unmount());
});
