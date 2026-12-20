// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { materials } from "../../src/gathering/resources";
import {
    materialSources,
    needCardSources,
    readSparkName,
    readSparkNeed,
    readSparkSource,
} from "../../src/lantern/needSources";

//  Where each need of a rise comes from, as the rise card names it.

describe("a rise's needs", () => {
    it("names a source for every material", () => {
        for (const material of materials)
            expect(materialSources[material]).toMatch(/\w/);
        expect(materialSources.sulfur).toBe("sulfur workings");
        expect(materialSources.ember).toBe("kills, camps and forts");
        expect(materialSources.blackwood).toBe("Deep 2 trees and camp chests");
        expect(materialSources.heartwood).toBe(
            "Deep 3 trees and deeper camp chests",
        );
    });

    it("names a source for every material on the window's card, short enough for its one line", () => {
        for (const material of materials) {
            expect(needCardSources[material]).toMatch(/\w/);
            expect(needCardSources[material].length).toBeLessThanOrEqual(20);
        }
    });

    it("names both Heartwood tree depths in the valley", async () => {
        vi.stubEnv("SCENE_GAME_MAP", "valley");
        vi.resetModules();
        try {
            const { materialSources } =
                await import("../../src/lantern/needSources");
            expect(materialSources.heartwood).toBe(
                "Deep 3 and Deep 4 trees and camp chests",
            );
        } finally {
            vi.unstubAllEnvs();
            vi.resetModules();
        }
    });

    it("names watch forts and the Heart as spark sources and gives the deepest to the Heart alone", () => {
        expect(readSparkNeed(1)).toBe(
            "a Deep 1 or deeper guardian's spark, from a watch fort or the Heart",
        );
        expect(readSparkNeed(4)).toBe("a Deep 4 spark, from the Heart");
        expect(readSparkSource(3)).toBe(
            "Watch fort guardians in Deep 3 or deeper, or the Heart",
        );
        expect(readSparkSource(4)).toBe("Beat the Heart");
        expect(readSparkName(2)).toBe("Deep 2 spark");
    });
});
