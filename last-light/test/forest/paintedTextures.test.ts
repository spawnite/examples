// @vitest-environment node
import { readFixedAnisotropy } from "@spawnite/engine";
import {
    Color,
    ImageBitmapLoader,
    ImageLoader,
    MeshStandardMaterial,
    RepeatWrapping,
    SRGBColorSpace,
    Texture,
} from "three";
import { afterEach, expect, it, vi } from "vitest";
import {
    createGrainedMaterial,
    definePaintedTimber,
    propMaterials,
} from "../../src/forest/propMaterials";
import { createGroundPatchMaterial } from "../../src/landmarks/LandmarkGround";

afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

function holdBitmap() {
    vi.stubGlobal("createImageBitmap", () => undefined);
    vi.spyOn(ImageLoader.prototype, "load").mockReturnValue({
        width: 4,
        height: 8,
    } as HTMLImageElement);
    const bitmap = { width: 4, height: 8 } as ImageBitmap;
    let pending: (() => void) | undefined;
    const load = vi
        .spyOn(ImageBitmapLoader.prototype, "load")
        .mockImplementation((_url, onLoad) => {
            pending = () => onLoad?.(bitmap);
        });
    return { bitmap, load, arrive: () => pending?.() };
}

it("shares a timber copy by transform and marks it when the grain arrives", async () => {
    const { bitmap, load, arrive } = holdBitmap();
    const file = "assets/props/test-painted-timber.webp";
    const dress = definePaintedTimber({ bark: "#ffffff" }, { bark: file });
    const originalMap = new Texture();
    originalMap.offset.set(0.25, 0.5);
    originalMap.repeat.set(2, 3);
    originalMap.center.set(0.5, 0.5);
    originalMap.rotation = 0.125;
    originalMap.channel = 1;
    const original = new MeshStandardMaterial({
        name: "bark",
        map: originalMap,
    });
    const first = dress(original) as MeshStandardMaterial;
    const second = dress(original) as MeshStandardMaterial;
    originalMap.channel = 2;
    const differentChannel = dress(original) as MeshStandardMaterial;
    const untransformed = new MeshStandardMaterial({ name: "bark" });
    const identity = dress(untransformed) as MeshStandardMaterial;
    const direct = createGrainedMaterial(
        (material) => material.clone(),
        file,
    )(untransformed) as MeshStandardMaterial;
    try {
        expect(first.map).toBe(second.map);
        expect(load).toHaveBeenCalledTimes(1);
        expect(first.map).not.toBe(differentChannel.map);
        expect(identity.map).toBe(direct.map);
        expect(first.map?.channel).toBe(1);
        expect(first.map?.offset.toArray()).toEqual([0.25, 0.5]);
        expect(first.map?.repeat.toArray()).toEqual([2, 3]);
        expect(first.map?.center.toArray()).toEqual([0.5, 0.5]);
        expect(first.map?.rotation).toBe(0.125);
        expect(first.map?.colorSpace).toBe(SRGBColorSpace);
        expect(first.map?.version).toBe(0);

        arrive();
        await Promise.resolve();
        expect(first.map?.image).toBe(bitmap);
        expect(first.map?.version).toBe(1);
        expect(differentChannel.map?.version).toBe(1);
        expect(direct.map?.version).toBe(1);
    } finally {
        for (const material of [
            first,
            second,
            differentChannel,
            identity,
            direct,
            original,
            untransformed,
        ])
            material.dispose();
        originalMap.dispose();
    }
});

it("shares the same painted path between landmark ground materials", () => {
    const { bitmap, load, arrive } = holdBitmap();
    const first = createGroundPatchMaterial(
        "landmark-worn-way",
        new Color("white"),
    );
    const second = createGroundPatchMaterial("camp-ash", new Color("brown"));
    try {
        expect(first.map).toBe(second.map);
        expect(load).toHaveBeenCalledTimes(1);
        expect(load.mock.calls[0][0]).toBe("assets/floor/painted-path.webp");
        expect(first.map?.colorSpace).toBe(SRGBColorSpace);
        expect(first.map?.wrapS).toBe(RepeatWrapping);
        expect(first.map?.wrapT).toBe(RepeatWrapping);
        arrive();
        expect(second.map?.image).toBe(bitmap);
        expect(second.map && readFixedAnisotropy(second.map)).toBe(1);
    } finally {
        first.dispose();
        second.dispose();
    }
});

it("draws the working's hoist with the kit's painted timber grain", () => {
    const { load, arrive } = holdBitmap();
    const bakedTimber = new MeshStandardMaterial({ name: "home-wood" });
    const paint = propMaterials["working-hoist"]?.(bakedTimber);
    try {
        expect(paint).toBeInstanceOf(MeshStandardMaterial);
        expect(load.mock.calls[0]?.[0]).toBe(
            "assets/props/painted-timber.webp",
        );
        arrive();
    } finally {
        paint?.dispose();
        bakedTimber.dispose();
    }
});
