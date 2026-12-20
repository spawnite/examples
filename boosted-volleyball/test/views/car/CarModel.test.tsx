// @vitest-environment node
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act, create } from "@react-three/test-renderer";
import { createRef, type RefObject } from "react";
import {
    Box3,
    DataTexture,
    type Material,
    Mesh,
    MeshStandardMaterial,
    Object3D,
    SkinnedMesh,
    Vector3,
} from "three";
import type { Node } from "three/webgpu";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { afterEach, beforeAll, expect, it, vi } from "vitest";
//  The car's module first, as the game loads it: the views it reaches
//  read the bodies once that module has run.
import { carSize } from "../../../src/car/car";
import {
    CarBody,
    readCarBodyShape,
    readCarSeat,
} from "../../../src/views/car/carBodies";
import { placeParkedWheels } from "../../../src/views/car/carParts";
import { readRest } from "../../../src/car/sprung";
import { tuningDefaults } from "../../../src/tuning/defaults";
import { addStageSway, deckHeight } from "../../../src/views/lobby/lobbyStage";
import { decalMaterial } from "../../../src/views/car/carFinish";
import { CarModel, type CarModelParts } from "../../../src/views/car/CarModel";
import { apexGt } from "../../../src/views/carEffects/carSkins";
import { readDrawnUniforms, readNodeSlots } from "../programKeys";

/** The shipped scenes the mocked loader hands the model, by file name,
 *  and the path it was last asked for. */
const file = vi.hoisted(() => ({
    scenes: new Map<string, Object3D>(),
    path: "",
    preloaded: new Set<string>(),
    after: new Set<() => void>(),
}));

vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<object>()),
    runAfterLoadingScreen: (start: () => void) => {
        file.after.add(start);
        return () => file.after.delete(start);
    },
    useModel: Object.assign(
        (path: string) => {
            file.path = path;
            return { scene: file.scenes.get(path.split("/").at(-1) ?? "") };
        },
        {
            preload: (path: string) => file.preloaded.add(path),
        },
    ),
}));

/** The shipped file with its images left out, which node cannot decode:
 *  the draws depend on the meshes and their materials alone. */
function withoutImages(glb: Buffer) {
    const length = glb.readUInt32LE(12);
    const json = JSON.parse(
        glb.subarray(20, 20 + length).toString("utf8"),
        (key, value: unknown) =>
            key.endsWith("Texture") ||
            ["images", "textures", "samplers"].includes(key)
                ? undefined
                : value,
    ) as { extensionsRequired?: string[]; extensionsUsed?: string[] };
    for (const list of [json.extensionsRequired, json.extensionsUsed])
        list?.splice(
            0,
            list.length,
            ...list.filter((name) => !name.includes("texture")),
        );
    const text = Buffer.from(JSON.stringify(json));
    const padded = Buffer.concat([
        text,
        Buffer.alloc((4 - (text.length % 4)) % 4, 0x20),
    ]);
    const rest = glb.subarray(20 + length);
    const header = Buffer.alloc(20);
    header.write("glTF", 0);
    header.writeUInt32LE(2, 4);
    header.writeUInt32LE(20 + padded.length + rest.length, 8);
    header.writeUInt32LE(padded.length, 12);
    header.writeUInt32LE(0x4e4f534a, 16);
    const out = Buffer.concat([header, padded, rest]);
    return out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength);
}

/** A shipped model's scene, read as the game's loader reads it. */
async function loadScene(name: string) {
    const glb = readFileSync(
        join(import.meta.dirname, "../../../public/assets", name),
    );
    await MeshoptDecoder.ready;
    const gltf = await new GLTFLoader()
        .setMeshoptDecoder(MeshoptDecoder)
        .parseAsync(withoutImages(glb), "");
    return gltf.scene;
}

const skins = [
    [CarBody.NightTide, "rally-buggy-night-tide.glb", false],
    [CarBody.ApexGt, "rally-buggy-apex-gt.glb", true],
] as const;

beforeAll(async () => {
    for (const name of ["rally-buggy.glb", ...skins.map(([, name]) => name)])
        file.scenes.set(name, await loadScene(name));
});

it("keeps Predator’s wing inside the tyres and the rest of the kit above the stock body’s low point", () => {
    const stock = file.scenes.get("rally-buggy.glb");
    const body = stock?.getObjectByName("body");
    const predator = file.scenes
        .get("rally-buggy-apex-gt.glb")
        ?.getObjectByName("body");
    if (!stock || !body || !predator) throw new Error("Missing buggy body");
    const tyres = new Box3().setFromObject(stock, true);
    const chassis = new Box3().setFromObject(body, true);
    const kit = new Box3().setFromObject(predator, true);
    const { seat } = readCarBodyShape(CarBody.ApexGt);
    expect(kit.min.x).toBeLessThan(chassis.min.x);
    expect(kit.max.x).toBeGreaterThan(chassis.max.x);
    expect(kit.min.x).toBeGreaterThanOrEqual(tyres.min.x);
    expect(kit.max.x).toBeLessThanOrEqual(tyres.max.x);
    expect(kit.min.z).toBeGreaterThanOrEqual(tyres.min.z);
    expect(kit.max.z).toBeLessThanOrEqual(tyres.max.z);
    expect(kit.min.y).toBeGreaterThanOrEqual(chassis.min.y);
    expect(kit.max.y + seat[1]).toBeLessThan(carSize[1] / 2);
});

let renderer: Awaited<ReturnType<typeof create>> | undefined;
afterEach(async () => {
    await act(async () => renderer?.unmount());
    renderer = undefined;
});

/** The meshes a camera on the default layer draws under the model. */
function drawn(root: Object3D) {
    const meshes: Mesh[] = [];
    root.traverseVisible((item) => {
        if (item instanceof Mesh && item.layers.test(new Object3D().layers))
            meshes.push(item);
    });
    return meshes;
}

function car(coilsMerged: boolean) {
    return (
        <CarModel
            body={CarBody.RallyBuggy}
            coilsMerged={coilsMerged}
            bodyColor="#ec5a00"
            paintColor="#ec5a00"
        />
    );
}

it("draws the rally buggy 10 times at Low, where its coils merge, and 14 above", async () => {
    renderer = await create(car(true));
    const low = renderer.scene.instance;
    expect(drawn(low)).toHaveLength(10);

    await act(async () => renderer?.update(car(false)));
    expect(drawn(renderer.scene.instance)).toHaveLength(14);
});

it.each([true, false])(
    "takes the menu car's packed vertices into the match with fresh bones and buffers (merged coils %s)",
    async (coilsMerged) => {
        renderer = await create(car(coilsMerged));
        const menu = drawn(renderer.scene.instance).filter(
            (mesh) => mesh instanceof SkinnedMesh,
        );
        expect(menu.length).toBeGreaterThan(0);
        await act(async () => renderer?.unmount());
        renderer = await create(car(coilsMerged));
        const match = drawn(renderer.scene.instance).filter(
            (mesh) => mesh instanceof SkinnedMesh,
        );
        expect(match).toHaveLength(menu.length);
        for (const [index, mesh] of match.entries()) {
            const previous = menu[index];
            expect(mesh.skeleton.bones[0]).not.toBe(previous.skeleton.bones[0]);
            const position = mesh.geometry.getAttribute("position");
            const packed = previous.geometry.getAttribute("position");
            expect(position).not.toBe(packed);
            expect(position.array === packed.array).toBe(true);
        }
    },
);

it("rebuilds the merge on a change of level and disposes the one it replaced", async () => {
    renderer = await create(car(true));
    const before = drawn(renderer.scene.instance).filter(
        (mesh) => mesh instanceof SkinnedMesh,
    );
    const disposed = before.map((mesh) => vi.spyOn(mesh.geometry, "dispose"));
    expect(before.length).toBeGreaterThan(0);

    await act(async () => renderer?.update(car(false)));
    for (const spy of disposed) expect(spy).toHaveBeenCalled();
    const after = drawn(renderer.scene.instance).filter(
        (mesh) => mesh instanceof SkinnedMesh,
    );
    for (const mesh of after) expect(before).not.toContain(mesh);
});

it("draws the hood's seams in no material of their own", async () => {
    renderer = await create(car(true));
    const names = new Set<string>();
    renderer.scene.instance.traverse((item) => {
        if (item instanceof Mesh && !Array.isArray(item.material))
            names.add((item.material as { name: string }).name);
    });
    expect(names).not.toContain("seam");
});

const reflecting = new Set([
    "paint",
    "trim",
    "gear",
    "lampRed",
    "livery",
    "weave",
    "glass",
]);

/** The tail lamps among the reflecting materials `root` draws, and the
 *  names of those the gloss map does not light. */
function readReflections(root: Object3D) {
    const missing: string[] = [];
    let lamps = 0;
    for (const mesh of drawn(root)) {
        const material = mesh.material as {
            name: string;
            setupEnvironment?: unknown;
        };
        if (!reflecting.has(material.name)) continue;
        if (material.name === "lampRed") lamps += 1;
        if (typeof material.setupEnvironment !== "function")
            missing.push(material.name);
    }
    return { lamps, missing };
}

it("lights every reflecting material it draws from the gloss map, its own tail lamps included", async () => {
    renderer = await create(car(true));
    const { lamps, missing } = readReflections(renderer.scene.instance);
    expect(lamps).toBeGreaterThan(0);
    expect(missing).toEqual([]);
});

/** A model of `body`, its parts read through `ref`. */
function skinned(
    body: CarBody,
    ref: RefObject<CarModelParts | null>,
    coilsMerged = true,
) {
    return (
        <CarModel
            body={body}
            coilsMerged={coilsMerged}
            bodyColor="#ec5a00"
            paintColor="#ec5a00"
            ref={ref}
        />
    );
}

it.each(skins)(
    "mounts %s from its own file, with the stock car's parts and reflections",
    async (body, name, hasExhausts) => {
        const ref = createRef<CarModelParts>();
        renderer = await create(skinned(body, ref));
        expect(file.path.endsWith(`/${name}`)).toBe(true);
        expect(Object.values(ref.current?.wheels ?? {})).toHaveLength(4);
        expect(ref.current?.booster).toBeInstanceOf(Object3D);
        expect(ref.current?.thruster).toBeInstanceOf(Object3D);
        expect(ref.current?.exhausts !== undefined).toBe(hasExhausts);
        const { lamps, missing } = readReflections(renderer.scene.instance);
        expect(lamps).toBeGreaterThan(0);
        expect(missing).toEqual([]);
    },
);

it("selects the shipped Predator's lime cells on the body and all four rims", () => {
    const car = file.scenes.get("rally-buggy-apex-gt.glb");
    if (!car) throw new Error("Missing Predator");
    const { minU, maxU, v, core, edge } = apexGt.heatPalette;
    const shades = new Set<number>();
    const lit = new Set<string>();
    for (const mesh of drawn(car)) {
        if (Array.isArray(mesh.material) || mesh.material.name !== "trim")
            continue;
        const uv = mesh.geometry.getAttribute("uv1");
        for (let i = 0; i < uv.count; i++) {
            const x = uv.getX(i);
            const y = uv.getY(i);
            // The model reserves the last two cells of its 8 by 8
            // palette for heat. The tail lamp core has its own cell.
            const heated = x >= 6 / 8 && y < 1 / 8;
            const selected = x >= minU && x <= maxU && y === v;
            if (heated !== selected)
                throw new Error(`Unexpected heat at ${x}, ${y}`);
            if (selected) shades.add(x);
            if (selected && mesh.parent) lit.add(mesh.parent.name);
        }
    }
    expect(shades.has(core)).toBe(true);
    expect(shades.has(edge)).toBe(true);
    expect(lit).toEqual(
        new Set([
            "body",
            "wheelFrontLeft",
            "wheelFrontRight",
            "wheelRearLeft",
            "wheelRearRight",
        ]),
    );
});

it("uses the reduced brake gain only on the match Predator", async () => {
    const match = createRef<CarModelParts>();
    const preview = createRef<CarModelParts>();
    renderer = await create(
        <>
            {skinned(CarBody.ApexGt, match)}
            <CarModel
                body={CarBody.ApexGt}
                isShowroom
                bodyColor="#ec5a00"
                paintColor="#ec5a00"
                ref={preview}
            />
        </>,
    );
    expect(match.current?.tailLampGlow).toBe(0.7);
    expect(preview.current?.tailLampGlow).toBe(2);
});

it.each([
    ["merged", true],
    ["apart", false],
])(
    "keys two Predators' heated trims as one program, each lit by its own heat, coils %s",
    async (_, coilsMerged) => {
        const a = createRef<CarModelParts>();
        const b = createRef<CarModelParts>();
        renderer = await create(
            <>
                {skinned(CarBody.ApexGt, a, coilsMerged)}
                {skinned(CarBody.ApexGt, b, coilsMerged)}
            </>,
        );
        const gains = [a.current?.heatGain, b.current?.heatGain];
        if (!gains[0] || !gains[1]) throw new Error("Missing a car's heat");
        expect(gains[0]).not.toBe(gains[1]);
        const heats = [0.3, 0.8];
        gains[0].value = 0.3;
        gains[1].value = 0.8;
        const [first, second] = renderer.scene.instance.children;
        const trims = [first, second].map((car) =>
            drawn(car).filter((mesh) => readMaterial(mesh).name === "trim"),
        );
        const [left, right] = trims.map((meshes) => readMaterial(meshes[0]));
        expect(right).not.toBe(left);
        expect(readNodeSlots(right)).toEqual(readNodeSlots(left));
        expect(readNodeSlots(left).length).toBeGreaterThan(0);
        for (const [at, meshes] of trims.entries()) {
            expect(meshes.length).toBeGreaterThan(0);
            for (const mesh of meshes) {
                const emissive = (readMaterial(mesh) as { emissiveNode?: Node })
                    .emissiveNode;
                expect(readDrawnUniforms(emissive, mesh)).toContain(heats[at]);
                //  A faded draw swaps the mesh's material for a masked copy:
                //  the car's own heat still reaches it.
                const own = mesh.material;
                mesh.material = readMaterial(mesh).clone();
                try {
                    expect(readDrawnUniforms(emissive, mesh)).toContain(
                        heats[at],
                    );
                } finally {
                    mesh.material = own;
                }
            }
        }
    },
);

it("swaps a mounted car for a skin's own copy and disposes the one it replaced", async () => {
    const ref = createRef<CarModelParts>();
    renderer = await create(skinned(CarBody.RallyBuggy, ref));
    const before = ref.current;
    const disposed = drawn(renderer.scene.instance)
        .filter((mesh) => mesh instanceof SkinnedMesh)
        .map((mesh) => vi.spyOn(mesh.geometry, "dispose"));
    expect(disposed.length).toBeGreaterThan(0);

    await act(async () => renderer?.update(skinned(CarBody.ApexGt, ref)));
    expect(file.path.endsWith("/rally-buggy-apex-gt.glb")).toBe(true);
    expect(ref.current?.booster).not.toBe(before?.booster);
    expect(ref.current?.exhausts).toBeDefined();
    for (const spy of disposed) expect(spy).toHaveBeenCalled();
});

it("warms the skins after the loading screen without waiting for the Shop", async () => {
    await import("../../../src/hud/carPreview/ShowroomCar");
    for (const [, name] of skins)
        expect(file.preloaded.has(`assets/${name}`)).toBe(false);
    vi.stubGlobal("fetch", async () => new Response("glb"));
    try {
        for (const start of file.after) start();
        await vi.waitFor(() => {
            for (const [, name] of skins)
                expect(file.preloaded.has(`assets/${name}`)).toBe(true);
        });
    } finally {
        vi.unstubAllGlobals();
    }
});

/** Gives the file's paint and decal sheet the map its left out images
 *  would give them, and returns what takes it away again. */
function giveMaps(scene: Object3D) {
    const map = new DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    const given = new Set<MeshStandardMaterial>();
    scene.traverse((item) => {
        if (
            item instanceof Mesh &&
            item.material instanceof MeshStandardMaterial &&
            ["paint", decalMaterial].includes(item.material.name)
        )
            given.add(item.material);
    });
    for (const material of given) material.map = map;
    return () => {
        for (const material of given) material.map = null;
        map.dispose();
    };
}

/** The stock file with a second decal mesh hung on the front left flap,
 *  so the sheet merges into one draw as the paint does. Every shipped
 *  file keeps its sheet on one mesh, which draws apart. */
function withMergedDecal(scene: Object3D) {
    const copy = scene.clone(true);
    let decal: Mesh | undefined;
    copy.traverse((item) => {
        if (
            item instanceof Mesh &&
            (item.material as MeshStandardMaterial).name === decalMaterial
        )
            decal = item;
    });
    if (!decal) throw new Error("The stock car has no decal sheet");
    copy.getObjectByName("flapFrontLeft")?.add(decal.clone());
    return copy;
}

/** Two stock cars in different paints, marks and numbers. */
const pair = (
    <>
        <CarModel
            body={CarBody.RallyBuggy}
            coilsMerged
            bodyColor="#ec5a00"
            paintColor="#ec5a00"
            markColor="#1d4ed8"
            number={7}
        />
        <CarModel
            body={CarBody.RallyBuggy}
            coilsMerged
            bodyColor="#2a6cff"
            paintColor="#2a6cff"
            markColor="#f5d90a"
            number={42}
        />
    </>
);

/** A car mesh's material, with the colour node three's types leave out:
 *  no part of the car draws with a list of materials. */
function readMaterial(mesh: Mesh) {
    return mesh.material as Material & { colorNode?: Node | null };
}

/** What each visible mesh drawn in `name` draws as its own: whether it is
 *  a merged draw, and the uniforms its colour node reads for it. */
function readOwnDraws(root: Object3D, name: string) {
    return drawn(root)
        .filter((mesh) => readMaterial(mesh).name === name)
        .map((mesh) => ({
            merged: mesh instanceof SkinnedMesh,
            values: readDrawnUniforms(readMaterial(mesh).colorNode, mesh),
        }));
}

it("keys two differently painted cars' programs as one, each drawing its own coat", async () => {
    const stock = file.scenes.get("rally-buggy.glb");
    if (!stock) throw new Error("Missing the stock car");
    const takeMaps = giveMaps(stock);
    try {
        renderer = await create(pair);
        const [orange, blue] = renderer.scene.instance.children;
        const left = drawn(orange).map(readMaterial);
        const right = drawn(blue).map(readMaterial);
        expect(right.map(readNodeSlots)).toEqual(left.map(readNodeSlots));
        for (const name of ["paint", decalMaterial]) {
            const at = left.findIndex((material) => material.name === name);
            expect(right[at]).not.toBe(left[at]);
            expect(readNodeSlots(left[at]).length, name).toBeGreaterThan(0);
        }
        //  The five painted parts merge into one draw on every car.
        expect(readOwnDraws(orange, "paint")).toEqual([
            { merged: true, values: [0xec5a00] },
        ]);
        expect(readOwnDraws(blue, "paint")).toEqual([
            { merged: true, values: [0x2a6cff] },
        ]);
    } finally {
        takeMaps();
    }
});

it.each([
    ["apart, as every shipped file draws it", false],
    ["merged with a second decal mesh", true],
])(
    "draws each car's own number and mark colour on a decal sheet %s",
    async (_, isMerged) => {
        const stock = file.scenes.get("rally-buggy.glb");
        if (!stock) throw new Error("Missing the stock car");
        const takeMaps = giveMaps(stock);
        if (isMerged)
            file.scenes.set("rally-buggy.glb", withMergedDecal(stock));
        try {
            renderer = await create(pair);
            const [seven, fortyTwo] = renderer.scene.instance.children;
            const blank = 10;
            expect(readOwnDraws(seven, decalMaterial)).toEqual([
                { merged: isMerged, values: [7, blank, 0x1d4ed8] },
            ]);
            expect(readOwnDraws(fortyTwo, decalMaterial)).toEqual([
                { merged: isMerged, values: [2, 4, 0xf5d90a] },
            ]);
        } finally {
            file.scenes.set("rally-buggy.glb", stock);
            takeMaps();
        }
    },
);

it.each([
    [CarBody.RallyBuggy, "rally-buggy.glb"],
    ...skins.map(([body, name]) => [body, name] as const),
] as const)(
    "keeps every %s tire on the timber through idle sway",
    async (body, name) => {
        const ref = createRef<CarModelParts>();
        renderer = await create(skinned(body, ref));
        const parts = ref.current;
        const model = file.scenes.get(name);
        if (!parts || !model) throw Error("Missing car");
        const rest = readRest(tuningDefaults);
        const seat = readCarSeat(body);
        const tire = new Vector3();
        const offset = new Vector3(...seat);
        const samples = [0, 0.4, 1.4, 2.2, 3.4, 4.6];
        for (const seconds of samples) {
            const turn = rest.attitude.clone();
            if (seconds) addStageSway(turn, 3, seconds);
            const height = placeParkedWheels(parts, {
                seat,
                attitude: turn,
                floor: deckHeight,
            });
            for (const wheel of Object.values(parts.wheels)) {
                // The original tire mesh still has the vertices which the
                // draw batches into a single skinned mesh at load time.
                wheel.updateMatrix();
                const source = model.getObjectByName(wheel.name);
                if (!source) throw Error(wheel.name);
                source.updateWorldMatrix(true, true);
                const local = source.matrixWorld.clone().invert();
                let bottom = Infinity;
                source.traverse((item) => {
                    if (!(item instanceof Mesh)) return;
                    const positions = item.geometry.getAttribute("position");
                    for (let index = 0; index < positions.count; index++) {
                        tire.fromBufferAttribute(positions, index)
                            .applyMatrix4(item.matrixWorld)
                            .applyMatrix4(local)
                            .applyMatrix4(wheel.matrix)
                            .add(offset)
                            .applyQuaternion(turn);
                        bottom = Math.min(bottom, height + tire.y);
                    }
                });
                expect(bottom).toBeGreaterThanOrEqual(0.024);
                expect(bottom).toBeLessThan(0.027);
            }
        }
    },
);
