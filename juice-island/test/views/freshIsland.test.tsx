// @vitest-environment node
import { create } from "@react-three/test-renderer";
import { createQuery, requireAuthority, setTrait } from "@spawnite/engine/core";
import {
    Landscape,
    loadMap,
    readyRendererForTest,
    WorldProvider,
} from "@spawnite/engine";
import {
    Box3,
    InstancedMesh,
    Matrix4,
    Mesh,
    Vector3,
    type Object3D,
} from "three";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
//  Registers the models the islanders wear, as the island's scene does.
import "../../src/models";
import {
    findHelpers,
    findJuicery,
    readJuicery,
} from "../../src/juice/stations";
import { JuiceryTrait, readIslandLevel } from "../../src/juice/upgrades";
import {
    dockZone,
    isInZone,
    presses,
    toolRackZone,
    type Zone,
} from "../../src/land/layout";
import { HelpersTrait, IslandWorkerTrait } from "../../src/workers/helpers";
import {
    findOpeningLevel,
    IslandFeature,
    topLevel,
} from "../../src/land/levels";
import { IslandChain } from "../../src/scenes/IslandChain";
import { Islanders } from "../../src/scenes/Islanders";
import { DockDressing } from "../../src/views/DockDressing";
import { HelperGear } from "../../src/views/HelperGear";
import { IslandBuildings } from "../../src/views/IslandBuildings";
import { IslandStructures } from "../../src/views/IslandStructures";
import { ToolRackView } from "../../src/views/ToolRackView";
import {
    openBareIsland,
    renderIsland,
    settleAtLevel,
    step,
    stepRendered,
    type World,
} from "../island";

//  A fresh island at level 1 shows nothing of what a later level opens:
//  no press at any press's site, no dock, no tool rack, and no worker.
//  The same views on an island at its top level draw each, and the
//  scene spawns a worker once one is bought, so each check can fail.

const renderers: {
    renderer: Awaited<ReturnType<typeof create>>;
    world: World;
}[] = [];

//  The views' registered models, which a node test does not load; their
//  own geometry still draws.
beforeEach(() => vi.stubEnv("GAME_ENGINE_VIEWS", "off"));
beforeAll(() => loadMap("island"));

afterEach(async () => {
    vi.unstubAllEnvs();
    for (const { renderer, world } of renderers.splice(0))
        await renderIsland(world, () => renderer.unmount());
});

/** The views that draw the presses, the dock and the workers' gear, as
 *  the island's scene mounts them. */
function LaterViews() {
    return (
        <>
            <IslandStructures />
            <IslandBuildings />
            <DockDressing />
            <ToolRackView />
            <HelperGear />
        </>
    );
}

/** The world box of each mesh the views draw, one an instance. */
async function readDrawnBoxes(world: World) {
    await readyRendererForTest();
    let renderer!: Awaited<ReturnType<typeof create>>;
    await renderIsland(world, async () => {
        renderer = await create(
            <WorldProvider world={world}>
                <LaterViews />
            </WorldProvider>,
        );
    });
    renderers.push({ renderer, world });
    const root: Object3D = renderer.scene.instance;
    root.updateMatrixWorld(true);
    const boxes: Box3[] = [];
    const instance = new Matrix4();
    root.traverse((object) => {
        if (!(object instanceof Mesh)) return;
        const { geometry } = object;
        geometry.computeBoundingBox();
        if (!geometry.boundingBox) return;
        if (object instanceof InstancedMesh)
            for (let index = 0; index < object.count; index++) {
                object.getMatrixAt(index, instance);
                boxes.push(
                    geometry.boundingBox
                        .clone()
                        .applyMatrix4(instance.premultiply(object.matrixWorld)),
                );
            }
        else
            boxes.push(
                geometry.boundingBox.clone().applyMatrix4(object.matrixWorld),
            );
    });
    return boxes;
}

/** Whether `box` stands centred on `zone`'s ground, seen from above, as
 *  a piece of what stands there does; a mesh merged from pieces across
 *  the island, such as the fences, centres elsewhere. */
const centre = new Vector3();
function isOnZone(box: Box3, zone: Zone) {
    box.getCenter(centre);
    return isInZone(zone, centre.x, centre.z);
}

const laterZones: [name: string, zone: Zone][] = [
    ...presses.map((zone, index): [string, Zone] => [`press ${index}`, zone]),
    ["dock", dockZone],
    ["tool rack", toolRackZone],
];

it("draws no press, dock or workers' gear on a fresh island", async () => {
    const { world } = await openBareIsland();
    step(world);
    expect(readIslandLevel(readJuicery(world))).toBe(1);
    const boxes = await readDrawnBoxes(world);
    for (const [name, zone] of laterZones)
        expect(
            boxes.filter((box) => isOnZone(box, zone)),
            name,
        ).toEqual([]);
});

it("draws each at the top level once the presses are bought", async () => {
    const { world } = await openBareIsland();
    settleAtLevel(world, topLevel);
    setTrait(requireAuthority(world), findJuicery(world)!, JuiceryTrait, {
        secondPress: true,
        thirdPress: true,
    });
    step(world);
    const boxes = await readDrawnBoxes(world);
    for (const [name, zone] of laterZones)
        expect(
            boxes.some((box) => isOnZone(box, zone)),
            name,
        ).toBe(true);
});

/** The island's ground with the chain's stations and the islanders, as
 *  the island's scene mounts them. */
function IslandersScene() {
    return (
        <Landscape map="island">
            <IslandChain />
            <Islanders />
        </Landscape>
    );
}

const workerQuery = createQuery(IslandWorkerTrait);

it("spawns no worker on a fresh island, and one once the island buys it", async () => {
    const { world } = await openBareIsland(
        null,
        undefined,
        undefined,
        undefined,
        {
            scene: IslandersScene,
        },
    );
    await stepRendered(world);
    expect(readIslandLevel(readJuicery(world))).toBe(1);
    expect(world.query(workerQuery)).toHaveLength(0);

    settleAtLevel(world, findOpeningLevel(IslandFeature.Workers));
    setTrait(requireAuthority(world), findHelpers(world)!, HelpersTrait, {
        workers: 1,
    });
    await stepRendered(world);
    expect(world.query(workerQuery)).toHaveLength(1);
});
