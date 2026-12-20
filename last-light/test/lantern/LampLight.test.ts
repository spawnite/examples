// @vitest-environment node
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { writeLampLight } from "../../src/lantern/LampLight";

//  Every lamp throws its light by the one lamp share: none by day, whole at
//  night. A lamp drawn with the engine's light straight, outside the files
//  that write the share themselves, burned at full through the noon.

describe("a lamp's light", () => {
    it("throws none by day, hidden so it holds no light slot", () => {
        const light = { intensity: 8, visible: true };
        expect(writeLampLight(light, 8, 0, -1)).toBe(0);
        expect(light).toEqual({ intensity: 0, visible: false });
    });

    it("throws its night strength by the share, and writes only a change", () => {
        const light = { intensity: 0, visible: false };
        expect(writeLampLight(light, 8, 0.5, 0)).toBe(0.5);
        expect(light).toEqual({ intensity: 4, visible: true });
        //  A flicker's write over it stays until the share moves.
        light.intensity = 4.3;
        expect(writeLampLight(light, 8, 0.5, 0.5)).toBe(0.5);
        expect(light.intensity).toBe(4.3);
        writeLampLight(light, 8, 1, 0.5);
        expect(light.intensity).toBe(8);
    });
});

/** The game's source files under `folder`, by path from the game. */
function listSources(folder: string): string[] {
    return readdirSync(folder).flatMap((name) => {
        const path = join(folder, name);
        if (statSync(path).isDirectory()) return listSources(path);
        return /\.tsx?$/.test(name) ? [path] : [];
    });
}

const gameFolder = join(__dirname, "../..");

/** The files that draw the engine's light straight, each with why: they
 *  write the lamp share themselves, or draw no lamp. */
const straightLights: Readonly<Record<string, string>> = {
    "src/lantern/LampLight.tsx": "the lamp's light itself",
    "src/lantern/PackLantern.tsx": "writes the share where its carrier walks",
    "src/lantern/LanternView.tsx": "writes the share with its feed's swell",
    "src/landmarks/RoadPostYards.tsx": "writes the share with its glass",
    "src/landmarks/BurntCampYards.tsx": "writes the share with its embers",
    "src/pine/FortBraziers.tsx": "writes the share with its bowl's glow",
    "src/forest/SunFill.tsx": "the sun's fill, no lamp",
    "src/home/StoreyFills.tsx": "the home's sun fill, no lamp",
    "src/scenes/RegisterTest.tsx": "a test scene",
};

describe("the game's lamps", () => {
    it("each throw their light by the lamp share", () => {
        const straight = listSources(join(gameFolder, "src"))
            .filter((path) =>
                /<(PointLight|SpotLight)\b/.test(readFileSync(path, "utf8")),
            )
            .map((path) => relative(gameFolder, path).replaceAll("\\", "/"))
            .sort();
        expect(straight).toEqual(Object.keys(straightLights).sort());
        for (const path of straight) {
            if (!straightLights[path].startsWith("writes the share")) continue;
            expect(readFileSync(join(gameFolder, path), "utf8"), path).toMatch(
                /readLampShareAt|readLampShare\(/,
            );
        }
    });
});
