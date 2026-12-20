// @vitest-environment node
import { afterAll, expect, vi } from "vitest";
import { it } from "@spawnite/engine/testing";
import { pineTrunk } from "../../src/forest/pineShape";
import { readPineFightPlaces, readPineRise } from "../../src/pine/locations";
import { pineBossTree } from "../../src/pine/bossRules";

vi.hoisted(() => vi.stubEnv("SCENE_GAME_MAP", "valley"));
afterAll(() => vi.unstubAllEnvs());

// The real first gate stands on the open-plaza fallback's road. Move it
// to another road and distance so the fixture distinguishes the sources.
vi.mock(import("../../src/pine/fortLayout"), async (importOriginal) => {
    const layout = await importOriginal();
    const [first, ...otherSides] = layout.pineFortSides;
    return {
        ...layout,
        pineFortSides: [
            {
                roadBearing: Math.PI / 2,
                yawRadians: 0,
                gateway: { ...first.gateway, x: 0, z: 25 },
            },
            ...otherSides,
        ],
    };
});

it("places the rise with one road open at the first gateway's centre", ({
    createTestWorld,
}) => {
    const { world } = createTestWorld();
    expect(readPineRise(world, 40, 0, 1).position).toEqual({
        x: 0,
        y: 0,
        z: 25,
    });
});

it("places the marked Warden arrival along the gateway's bearing", ({
    createTestWorld,
}) => {
    const { world } = createTestWorld();
    const { boss } = readPineFightPlaces(world);
    expect(boss.x).toBeCloseTo(0);
    expect(boss.z).toBeCloseTo(pineTrunk.solidRadius + pineBossTree.footing);
});
