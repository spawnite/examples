// @vitest-environment node
import { readFile } from "node:fs/promises";
import { beforeAll, expect, it } from "vitest";
import { SkinnedMesh, type BufferGeometry, type Object3D } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { clone } from "three/addons/utils/SkeletonUtils.js";
import { dress } from "../../../src/market/stand/wardrobe";

const outfits = ["beachgoer-a", "beachgoer-b", "beachgoer-c"];
const files = new Map<string, Object3D>();

beforeAll(async () => {
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    for (const outfit of outfits) {
        const file = await readFile(
            `${import.meta.dirname}/../../../public/assets/${outfit}.glb`,
        );
        const { scene } = await loader.parseAsync(
            Uint8Array.from(file).buffer,
            "",
        );
        files.set(outfit, scene);
    }
});

function wear(number: number, outfit = outfits[number % 3]) {
    const body = clone(files.get(outfit) as Object3D);
    dress(body, outfit, number);
    let geometry: BufferGeometry | undefined;
    body.traverse((part) => {
        if (part instanceof SkinnedMesh) geometry = part.geometry;
    });
    if (!geometry) throw new Error(`${outfit} has no body`);
    return geometry;
}

const readPaints = (geometry: BufferGeometry) => {
    const { array } = geometry.getAttribute("color");
    const paints = new Set<string>();
    for (let index = 0; index < array.length; index += 3)
        paints.add(
            [...array.slice(index, index + 3)]
                .map((share) => share.toFixed(2))
                .join(),
        );
    return paints;
};

it("dresses nine shoppers in a row in nine looks", () => {
    const worn = Array.from({ length: 9 }, (_, number) =>
        [...readPaints(wear(number))].sort().join(" "),
    );
    expect(new Set(worn).size).toBe(9);
    expect(readPaints(wear(9))).toEqual(readPaints(wear(0)));
});

it("changes each listed garment and nothing else", () => {
    for (const [number, garments] of [
        [3, 3],
        [4, 2],
        [5, 3],
    ]) {
        const plain = readPaints(wear(number - 3));
        const worn = readPaints(wear(number));
        const swapped = [...plain].filter((paint) => !worn.has(paint));
        expect(swapped).toHaveLength(garments);
    }
});

it("shares one copy between shoppers in the same look", () => {
    expect(wear(3)).toBe(wear(12));
    expect(wear(3).getAttribute("position")).toBe(
        wear(0).getAttribute("position"),
    );
});

it("leaves the crew in their uniforms", () => {
    const body = wear(0, "beachgoer-a");
    const crew = clone(files.get("beachgoer-a") as Object3D);
    dress(crew, "bottler", 5);
    crew.traverse((part) => {
        if (part instanceof SkinnedMesh) expect(part.geometry).toBe(body);
    });
});
