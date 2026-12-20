// @vitest-environment node
import { setTraitForTest } from "@spawnite/engine/testing";
import { it, expect } from "vitest";
import { GroupTrait } from "../../src/group/group";
import { LanternTrait } from "../../src/lantern/lantern";
import { readLanternLights, type LanternLight } from "../../src/night/lanterns";
import { readClaimLights, type ClaimLight } from "../../src/pvp/light";
import { openNight } from "./scene";

it("keeps each lantern light buffer independent when a lantern changes level", async () => {
    const { world } = await openNight({ second: 0, lanterns: [[0, 0]] });
    const firstOutput: LanternLight[] = [];
    const secondOutput: LanternLight[] = [];
    const [first] = readLanternLights(world, firstOutput);
    const [before] = readLanternLights(world, secondOutput);
    const group = first?.entity.get(LanternTrait)?.group;
    if (!group) throw new Error("The fixture lantern has no group.");

    setTraitForTest(group, GroupTrait, (record) => ({
        ...record,
        level: 2 as const,
    }));
    const [after] = readLanternLights(world, firstOutput);

    expect(after).toBe(first);
    expect(after.level).toBe(2);
    expect(before.level).toBe(1);
});

it("keeps a separate claim light snapshot for each output array", async () => {
    const { world } = await openNight({ second: 0, lanterns: [[0, 0]] });
    const firstOutput: ClaimLight[] = [];
    const secondOutput: ClaimLight[] = [];
    const [first] = readClaimLights(world, firstOutput);
    const [before] = readClaimLights(world, secondOutput);
    const [lantern] = readLanternLights(world);
    const group = lantern?.entity.get(LanternTrait)?.group;
    if (!group) throw new Error("The fixture lantern has no group.");
    const oldRadius = before.radius;

    setTraitForTest(group, GroupTrait, (record) => ({
        ...record,
        level: 2 as const,
    }));
    const [after] = readClaimLights(world, firstOutput);

    expect(after).toBe(first);
    expect(after.radius).toBeGreaterThan(oldRadius);
    expect(before.radius).toBe(oldRadius);
});
