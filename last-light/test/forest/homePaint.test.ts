// @vitest-environment node
import {
    loadImageTexture,
    readFixedAnisotropy,
    readWornMaterials,
} from "@spawnite/engine";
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

it("leaves the gable and shake paint atlases to the sampler", () => {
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
    if (!(shakes instanceof MeshStandardMaterial) || !shakes.map)
        throw new Error("The shakes need a paint atlas.");
    for (const atlas of [...atlases, shakes.map]) {
        expect(readFixedAnisotropy(atlas)).toBeUndefined();
        expect(atlas.anisotropy).toBe(1);
    }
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
