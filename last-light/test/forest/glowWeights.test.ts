// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { setExposureWeight } from "@spawnite/engine";
import { MeshStandardMaterial } from "three";
import {
    propMaterials,
    readHandLanternMaterial,
} from "../../src/forest/propMaterials";
import { createFlameCard } from "../../src/lantern/PaintedFlame";
import { createLanternCore } from "../../src/lantern/LanternCore";
import { createCoalGroundGlow } from "../../src/deep/EmberCoalView";

//  Every glow the game tuned under the night's exposure takes the engine's
//  exposure weight, so the noon's exposure no longer washes it pale. The
//  engine reads the weight back only inside, so the call is watched here:
//  `vi.mock` runs before the imports above.

//  One watcher across a reload of the modules, so the test below reads the
//  calls a fresh load of the game's materials made.
const weigh = vi.hoisted(() => vi.fn());
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<Record<string, unknown>>()),
    setExposureWeight: weigh,
}));

describe("the game's glows", () => {
    it("each hold through the frame's exposure at weight 0", async () => {
        //  Loaded afresh under the mock, since the module weighs its glows
        //  as it loads, and vitest 5 may load it before the mock stands.
        vi.resetModules();
        await import("../../src/forest/propMaterials");
        const weighed = new Map(
            vi
                .mocked(setExposureWeight)
                .mock.calls.map(([material, weight]) => [
                    material.name,
                    weight,
                ]),
        );
        for (const name of [
            "coal-glow",
            "rune-glow",
            "rune-halo",
            "seam-glow",
            "seam-halo",
            "sack-glow",
            "gun-resin",
        ])
            expect(weighed.get(name), name).toBe(0);
        //  The scope's lens is unlit dark glass, which takes the frame's
        //  exposure as any surface does.
        expect(weighed.has("gun-lens")).toBe(false);
    });

    it("hold a carried lantern's glass", () => {
        readHandLanternMaterial();
        const glasses = vi
            .mocked(setExposureWeight)
            .mock.calls.filter(
                ([material]) => material.name === "lantern-glass",
            );
        expect(glasses.map(([, weight]) => weight)).toEqual([0]);
    });

    it("hold a carried lantern's core and a coal's ground glow", () => {
        const core = createLanternCore().material;
        const ground = createCoalGroundGlow();
        for (const material of [core, ground])
            expect(
                vi
                    .mocked(setExposureWeight)
                    .mock.calls.some(
                        ([weighed, weight]) =>
                            weighed === material && weight === 0,
                    ),
                material.name,
            ).toBe(true);
    });

    it("hold the rucksack's lit vents, the emission of its one slot", () => {
        const pack = propMaterials["pack-rucksack"](
            new MeshStandardMaterial({ name: "pack-canvas" }),
        );
        expect(
            vi
                .mocked(setExposureWeight)
                .mock.calls.some(
                    ([weighed, weight]) => weighed === pack && weight === 0,
                ),
        ).toBe(true);
    });

    it("leave a post's cut flame exposed", () => {
        const card = createFlameCard().material;
        expect(
            vi
                .mocked(setExposureWeight)
                .mock.calls.some(([weighed]) => weighed === card),
        ).toBe(false);
    });
});
