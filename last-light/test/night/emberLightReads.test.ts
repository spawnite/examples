// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import {
    createQuery,
    dealDamage,
    findCharacter,
    HealthTrait,
    readGameSeconds,
    readGameSecondsAfter,
    readTickRate,
    requireAuthority,
    spawn,
    teleport,
    TransformTrait,
    type Entity,
    type PlayerEntity,
} from "@spawnite/engine/core";
import { runAuthoritativeSystemForTest } from "@spawnite/engine/testing";
import { EmberCarryTrait, EmberDropTrait } from "../../src/night/embers";
import { readGroundHeight } from "../../src/night/ground";
import { SiegeShadeTrait, SiegeTrait } from "../../src/night/siege";
import { rosterCap } from "../../src/night/table";
import { pineWard } from "../../src/pine/rules";
import { joinPlayers, openPine, requireSiege, ring } from "../pine/pineScene";
import { type NightScene } from "./scene";
import { openWardNight, tick } from "./wardNight";

// Pine pickups need no claim-light read. A step with new drops reads it
// once for their landings, regardless of how many players take drops.

const counted = vi.hoisted(() => ({ isOn: false, calls: 0, lightReads: 0 }));

//  Each read of the claims' light, whole or for one spot.
vi.mock("../../src/pvp/light", async (importOriginal) => {
    const light = await importOriginal<typeof import("../../src/pvp/light")>();
    return {
        ...light,
        readClaimLights: ((
            ...args: Parameters<typeof light.readClaimLights>
        ) => {
            if (counted.isOn) counted.lightReads++;
            return light.readClaimLights(...args);
        }) as typeof light.readClaimLights,
        isInClaimLightAt: (
            ...args: Parameters<typeof light.isInClaimLightAt>
        ) => {
            if (counted.isOn) counted.lightReads++;
            return light.isInClaimLightAt(...args);
        },
    };
});
vi.mock("../../src/night/embers", async (importOriginal) => {
    const embers =
        await importOriginal<typeof import("../../src/night/embers")>();
    return {
        ...embers,
        tendEmbers: (...args: Parameters<typeof embers.tendEmbers>) => {
            counted.isOn = true;
            counted.calls++;
            try {
                return embers.tendEmbers(...args);
            } finally {
                counted.isOn = false;
            }
        },
    };
});

const sieges = createQuery(SiegeTrait);
const creatures = createQuery(SiegeShadeTrait, HealthTrait);

/** Counts what one tick's embers read. */
function countTick(night: NightScene) {
    counted.calls = 0;
    counted.lightReads = 0;
    tick(night);
    return { calls: counted.calls, lightReads: counted.lightReads };
}

/** A ward night at the origin with a whole roster, at its first wave. */
async function openRoster() {
    const { night, players } = await openWardNight(rosterCap);
    const siege = night.world.queryFirst(sieges);
    if (!siege) throw new Error("No siege.");
    return { night, players, siege };
}

const pineRunnerCount = 8;

async function openPineRunners() {
    const night = await openPine();
    const joined = joinPlayers(
        night,
        Array.from({ length: pineRunnerCount }, (_, index) => `runner${index}`),
    );
    ring(night, joined[0]);
    return {
        night,
        players: joined.map(({ player }) => player),
        siege: requireSiege(night),
    };
}

/** Where `standAtDrops` stands its runners. */
interface StandOptions {
    /** How many of the players run. */
    count: number;
    /** Whether the first stands in the Pine's light. */
    firstLit?: boolean;
}

/** Stands each runner at a drop that lands on the next tick. The drops
 *  lie 3 m apart outside the Pine's ward, with the first inside if
 *  `firstLit` is set. */
function standAtDrops(
    night: NightScene,
    players: readonly PlayerEntity[],
    siege: Entity,
    { count, firstLit = false }: StandOptions,
) {
    const laid: Entity[] = [];
    runAuthoritativeSystemForTest(
        { world: night.world, step: () => tick(night) },
        (step) => {
            if (count === 0) return;
            const now = readGameSeconds(step);
            const lands = readGameSecondsAfter(
                step,
                1 / readTickRate(step.world),
            );
            const center = siege.get(TransformTrait)?.position;
            if (!center) throw new Error("No siege position.");
            players.slice(0, count).forEach((player, index) => {
                const character = findCharacter(night.world, player);
                if (!character) throw new Error("No character.");
                const at =
                    firstLit && index === 0
                        ? { x: center.x + 4, z: center.z }
                        : {
                              x: center.x + pineWard.radius.start + 4,
                              z: center.z - 12 + 3 * index,
                          };
                const y = readGroundHeight(step.world, at.x, at.z);
                teleport(step, character, {
                    position: { ...at, y },
                    keepVelocity: false,
                });
                laid.push(
                    spawn(step, {
                        position: [at.x, y, at.z],
                        traits: [
                            EmberDropTrait({
                                siege,
                                landsAtSeconds: lands,
                                flashAtSeconds: now + 30,
                                goneAtSeconds: now + 40,
                            }),
                        ],
                    }),
                );
            });
        },
    );
    return laid;
}

describe("a step of the run for embers", () => {
    it.each([1, 2, pineRunnerCount])(
        "takes the Pine's drops with %i runners and no claim-light reads",
        async (runners) => {
            const { night, players, siege } = await openPineRunners();
            const laid = standAtDrops(night, players, siege, {
                count: runners,
            });
            const { calls, lightReads } = countTick(night);
            expect(calls).toBe(1);
            //  Each took the drop at its feet.
            for (const player of players.slice(0, runners))
                expect(
                    findCharacter(night.world, player)?.get(EmberCarryTrait)
                        ?.count,
                ).toBe(1);
            expect(laid.filter((drop) => drop.isAlive())).toHaveLength(0);
            expect(lightReads).toBe(0);
        },
        120_000,
    );

    it.each([0, pineRunnerCount])(
        "reads the claims' light once for the Pine's kill drops with %i runners",
        async (runners) => {
            const { night, players, siege } = await openPineRunners();
            for (let at = 0; night.world.query(creatures).length === 0; at++) {
                if (at > 600) throw new Error("No creature came out.");
                tick(night);
            }
            // Runners in both areas can pick up on the same tick that
            // checks claim light for the new kill drops.
            const laid = standAtDrops(night, players, siege, {
                count: runners,
                firstLit: true,
            });
            const before = new Set(night.world.query(EmberDropTrait));
            for (const creature of night.world.query(creatures))
                dealDamage(requireAuthority(night.world), creature, {
                    amount: 10_000,
                });
            const { calls, lightReads } = countTick(night);
            expect(calls).toBe(1);
            // The kills scatter new drops. Each runner takes the drop at
            // their feet, including the one in the Pine's light.
            const thrown = night.world
                .query(EmberDropTrait)
                .filter((drop) => !before.has(drop));
            expect(thrown.length).toBeGreaterThan(0);
            expect(laid.filter((drop) => drop.isAlive())).toHaveLength(0);
            for (const player of players.slice(0, runners))
                expect(
                    findCharacter(night.world, player)?.get(EmberCarryTrait)
                        ?.count ?? 0,
                ).toBe(1);
            expect(lightReads).toBe(1);
        },
        120_000,
    );

    it("reads nothing in a step with no runner at a drop and no kill", async () => {
        const { night, players, siege } = await openRoster();
        standAtDrops(night, players, siege, { count: 0 });
        //  A drop lying where nobody stands.
        runAuthoritativeSystemForTest(
            { world: night.world, step: () => tick(night) },
            (step) => {
                const now = readGameSeconds(step);
                spawn(step, {
                    position: [40, 0, 40],
                    traits: [
                        EmberDropTrait({
                            siege,
                            landsAtSeconds: now - 1,
                            flashAtSeconds: now + 30,
                            goneAtSeconds: now + 40,
                        }),
                    ],
                });
            },
        );
        expect(countTick(night)).toEqual({ calls: 1, lightReads: 0 });
    }, 120_000);
});
