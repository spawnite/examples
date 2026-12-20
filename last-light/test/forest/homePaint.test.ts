// @vitest-environment node
import { loadImageTexture, readWornMaterials } from "@spawnite/engine";
import { MeshStandardMaterial, Texture } from "three";
import { expect, it, vi } from "vitest";
import {
    homeProp,
    propMaterials,
    readRoofProp,
} from "../../src/forest/propMaterials";

vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    loadImageTexture: vi.fn(() => new Texture()),
}));

it("filters a gable's paint atlases when it dresses before other props", () => {
    const load = vi.mocked(loadImageTexture);
    load.mockClear();
    readWornMaterials(
        readRoofProp("#97a08c"),
        new MeshStandardMaterial({ name: "home-gable-shakes" }),
    );
    const atlases = load.mock.results.map((result) => result.value);
    expect(load.mock.calls.map(([path]) => path)).toEqual([
        "assets/props/painted-timber.webp",
        "assets/props/painted-shakes.webp",
        "assets/props/painted-moss.webp",
    ]);

    const shakes = readWornMaterials(
        homeProp,
        new MeshStandardMaterial({ name: "home-shake-wood" }),
    );
    expect(shakes).toBeInstanceOf(MeshStandardMaterial);
    const anisotropy = (shakes as MeshStandardMaterial).map!.anisotropy;
    expect(anisotropy).toBeGreaterThan(1);
    for (const atlas of atlases) expect(atlas.anisotropy).toBe(anisotropy);
});

it("paints the burnt camp's stores in the home kit's timber", () => {
    //  Each is one `home-wood` slot from `models/one_slot.py`, whose corner
    //  colours read right only under the kit's timber map.
    for (const id of [
        "watchpost-woodpile",
        "watchpost-crate",
        "watchpost-bedroll",
        "watchpost-barrel",
    ])
        expect(propMaterials[id], id).toBe(homeProp);
});
