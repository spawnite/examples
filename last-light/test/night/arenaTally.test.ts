// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import {
    findCharacter,
    teleport,
    TransformTrait,
    type Entity,
} from "@spawnite/engine/core";
import { runAuthoritativeSystemForTest } from "@spawnite/engine/testing";
import { readLandingTally } from "../../src/night/arena";
import { readLanternLights } from "../../src/night/lanterns";
import { SiegeAccess } from "../../src/night/siege";
import { arenaPastRim } from "../../src/night/table";
import { type NightScene } from "./scene";
import { openWardNight, tick } from "./wardNight";

//  The hold's two rare branches, which no arrangement of homes reaches on
//  purpose: the landing search finds nothing in a defender's nights, or no
//  point it lists is clear. The search is stood in for so each branch runs.
const search = vi.hoisted(() => ({ isEmpty: false, isBlocked: false }));
vi.mock("../../src/night/landing", async (original) => {
    const landing = await original<typeof import("../../src/night/landing")>();
    return {
        ...landing,
        listLandings: (...args: Parameters<typeof landing.listLandings>) =>
            search.isEmpty ? [] : landing.listLandings(...args),
        pickLanding: (...args: Parameters<typeof landing.pickLanding>) =>
            search.isBlocked ? undefined : landing.pickLanding(...args),
    };
});

afterEach(() => {
    search.isEmpty = false;
    search.isBlocked = false;
});

/** Stands `entity` at `x`, `z` and steps a tick. */
function place(night: NightScene, entity: Entity, x: number, z: number) {
    runAuthoritativeSystemForTest(
        { world: night.world, step: () => tick(night) },
        (step) => teleport(step, entity, { position: { x, y: 0, z } }),
    );
}

describe("the landing tally a bench reads", () => {
    it("counts a defender held in their home's night alone, and one no clear point took, and nothing for an ordinary hold", async () => {
        const { night, players } = await openWardNight(1, undefined, {
            isInLead: true,
            access: SiegeAccess.GroupOnly,
        });
        const [light] = readLanternLights(night.world);
        const wall = light.radius + arenaPastRim;
        const defender = findCharacter(night.world, players[0]);
        if (!defender) throw new Error("No character.");
        const away = () => {
            const at = defender.get(TransformTrait)?.position;
            if (!at) throw new Error("No position.");
            return Math.hypot(at.x - light.x, at.z - light.z);
        };

        const start = readLandingTally(night.world);
        place(night, defender, light.x + wall + 1, light.z);
        expect(away()).toBeLessThan(wall);
        expect(readLandingTally(night.world)).toEqual(start);

        search.isEmpty = true;
        place(night, defender, light.x + wall + 1, light.z);
        const fellBack = readLandingTally(night.world);
        expect(fellBack.fallbacks).toBeGreaterThan(start.fallbacks);
        expect(fellBack.misses).toBe(start.misses);

        search.isEmpty = false;
        search.isBlocked = true;
        place(night, defender, light.x + wall + 1, light.z);
        expect(away()).toBeGreaterThan(wall);
        const missed = readLandingTally(night.world);
        expect(missed.misses).toBeGreaterThan(fellBack.misses);
        expect(missed.fallbacks).toBe(fellBack.fallbacks);
    }, 60_000);
});
