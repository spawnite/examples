// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import {
    findCharacter,
    readGameSeconds,
    spawn,
    teleport,
    type AuthoritativeStep,
    type Entity,
    type PlayerEntity,
} from "@spawnite/engine/core";
import { runAuthoritativeSystemForTest } from "@spawnite/engine/testing";
import { EmberDropTrait } from "../../src/night/embers";
import { setNightKnobs } from "../../src/night/knobs";
import { SiegeTrait } from "../../src/night/siege";
import { rosterCap } from "../../src/night/table";
import { type NightScene } from "./scene";
import { openWardNight, tick } from "./wardNight";

//  What one step of the embers does with the drops lying: how many reach
//  tests the runners make, how many walks of the drops it reads and how
//  many times it asks whether a night is fought, and the order it puts
//  drops out in. Counted by wrapping the engine's reads, so its own file,
//  since it mocks modules.

const counted = vi.hoisted(() => ({
    isOn: false,
    reachTests: 0,
    dropWalks: 0,
    dropVisits: 0,
    encounterReads: 0,
    destroyed: [] as unknown[],
    outs: [] as number[],
    dropTrait: null as unknown,
    outEvent: null as unknown,
}));

vi.mock("@spawnite/engine/core", async (importOriginal) => {
    const core = await importOriginal<typeof import("@spawnite/engine/core")>();
    return {
        ...core,
        //  Each distance the embers measure: a runner's reach test.
        measureLength: (...args: Parameters<typeof core.measureLength>) => {
            if (counted.isOn) counted.reachTests++;
            return core.measureLength(...args);
        },
        //  Each walk of the drops, and the drops it visits.
        readEach: ((world: never, query: never, callback: never) => {
            const parameters = (query as { parameters?: unknown[] }).parameters;
            if (!counted.isOn || parameters?.[0] !== counted.dropTrait)
                return core.readEach(world, query, callback);
            counted.dropWalks++;
            return core.readEach(world, query, ((...args: unknown[]) => {
                counted.dropVisits++;
                return (callback as (...args: unknown[]) => unknown)(...args);
            }) as never);
        }) as typeof core.readEach,
        //  Each drop's going out, by where it lay.
        emitEvent: ((...args: unknown[]) => {
            if (counted.isOn && args[1] === counted.outEvent)
                counted.outs.push((args[2] as { x: number }).x);
            return (core.emitEvent as (...args: unknown[]) => unknown)(...args);
        }) as typeof core.emitEvent,
        //  Each destroy, in order.
        destroy: (...args: Parameters<typeof core.destroy>) => {
            if (counted.isOn) counted.destroyed.push(args[1]);
            return core.destroy(...args);
        },
    };
});
vi.mock("../../src/night/siege", async (importOriginal) => {
    const siege =
        await importOriginal<typeof import("../../src/night/siege")>();
    return {
        ...siege,
        isEncounterRunning: (
            ...args: Parameters<typeof siege.isEncounterRunning>
        ) => {
            if (counted.isOn) counted.encounterReads++;
            return siege.isEncounterRunning(...args);
        },
    };
});
vi.mock("../../src/night/embers", async (importOriginal) => {
    const embers =
        await importOriginal<typeof import("../../src/night/embers")>();
    counted.dropTrait = embers.EmberDropTrait;
    counted.outEvent = embers.EmberOutEvent;
    return {
        ...embers,
        tendEmbers: (...args: Parameters<typeof embers.tendEmbers>) => {
            counted.isOn = true;
            try {
                return embers.tendEmbers(...args);
            } finally {
                counted.isOn = false;
            }
        },
    };
});

/** Counts what one tick's embers do. */
function countTick(night: NightScene) {
    counted.reachTests = 0;
    counted.dropWalks = 0;
    counted.dropVisits = 0;
    counted.encounterReads = 0;
    counted.destroyed = [];
    counted.outs = [];
    tick(night);
    const { reachTests, dropWalks, dropVisits, encounterReads } = counted;
    const { destroyed, outs } = counted;
    return {
        reachTests,
        dropWalks,
        dropVisits,
        encounterReads,
        destroyed,
        outs,
    };
}

/** A ward night at the origin with a whole roster, at its first wave. */
async function openRoster() {
    const { night, players } = await openWardNight(rosterCap);
    const siege = night.world.queryFirst(SiegeTrait);
    if (!siege) throw new Error("No siege.");
    return { night, players, siege };
}

/** Where `layDrops` lays one drop, and its life from now. */
interface Laid {
    x: number;
    z: number;
    /** Seconds from now it goes; 0 or less is spent. */
    goneIn?: number;
    siege?: Entity | null;
}

/** Lays `drops` landed, in their order, in one step. */
function layDrops(night: NightScene, siege: Entity, drops: readonly Laid[]) {
    const laid: Entity[] = [];
    runAuthoritativeSystemForTest(
        { world: night.world, step: () => tick(night) },
        (step: AuthoritativeStep) => {
            const now = readGameSeconds(step);
            for (const { x, z, goneIn = 40, siege: of = siege } of drops)
                laid.push(
                    spawn(step, {
                        position: [x, 0, z],
                        traits: [
                            EmberDropTrait({
                                siege: of,
                                landsAtSeconds: now - 1,
                                flashAtSeconds: now + goneIn - 10,
                                goneAtSeconds: now + goneIn,
                            }),
                        ],
                    }),
                );
        },
    );
    return laid;
}

/** Stands each of `players` at its place, out in the dark. */
function stand(
    night: NightScene,
    players: readonly PlayerEntity[],
    places: readonly { x: number; z: number }[],
) {
    runAuthoritativeSystemForTest(
        { world: night.world, step: () => tick(night) },
        (step) =>
            players.forEach((player, index) => {
                const character = findCharacter(night.world, player);
                if (!character) throw new Error("No character.");
                const { x, z } = places[index];
                teleport(step, character, { position: { x, y: 0, z } });
            }),
    );
}

/** `count` drops in a block of 2 m spacing from `x`, `z`. */
const block = (count: number, x: number, z: number): Laid[] =>
    Array.from({ length: count }, (_, index) => ({
        x: x + 2 * (index % 10),
        z: z + 2 * Math.floor(index / 10),
    }));

describe("a step of the embers with drops lying", () => {
    it("tests the reach only of the drops round each runner's feet", async () => {
        const { night, players, siege } = await openRoster();
        //  Every runner in the dark, 30 m from 120 drops of its night.
        stand(
            night,
            players,
            players.map((_, index) => ({ x: -30 + 3 * index, z: -20 })),
        );
        layDrops(night, siege, block(120, -20, 20));
        const { reachTests } = countTick(night);
        //  A test of every drop for every runner made 120 a runner.
        expect(reachTests).toBe(0);
    }, 120_000);

    it("walks the drops once and asks once whether their night is fought", async () => {
        const { night, players, siege } = await openRoster();
        stand(
            night,
            players,
            players.map((_, index) => ({ x: -30 + 3 * index, z: -20 })),
        );
        layDrops(night, siege, block(50, -20, 20));
        const { dropWalks, dropVisits, encounterReads } = countTick(night);
        expect({ dropWalks, dropVisits, encounterReads }).toEqual({
            dropWalks: 1,
            dropVisits: 50,
            encounterReads: 1,
        });
    }, 120_000);

    it("heals from equidistant embers in their filing order across cells", async () => {
        const { night, players, siege } = await openRoster();
        stand(night, [players[0]], [{ x: -21, z: -19 }]);
        const laid = layDrops(night, siege, [
            { x: -20, z: -19 },
            { x: -22, z: -19 },
            { x: -21, z: -18 },
            { x: -21, z: -20 },
        ]);
        const { destroyed } = countTick(night);
        expect(destroyed).toEqual(laid);
        expect(laid.every((drop) => !drop.isAlive())).toBe(true);
    }, 120_000);

    it("puts out the cap's drops first, oldest first, then the spent in lying order", async () => {
        const { night, siege } = await openRoster();
        runAuthoritativeSystemForTest(
            { world: night.world, step: () => tick(night) },
            (step) => setNightKnobs(step, { embers: { roomCap: 6 } }),
        );
        //  Nine lying against a cap of six: the three that go soonest are
        //  put out first, soonest first, then the two others spent, in
        //  the order they lie.
        const laid = layDrops(night, siege, [
            { x: 40, z: 40 },
            { x: 42, z: 40, goneIn: -1 },
            { x: 44, z: 40 },
            { x: 46, z: 40, goneIn: -3 },
            { x: 48, z: 40 },
            { x: 50, z: 40, goneIn: -2 },
            { x: 52, z: 40 },
            { x: 54, z: 40, goneIn: -5 },
            { x: 56, z: 40, goneIn: -6 },
        ]);
        const { destroyed, outs } = countTick(night);
        expect(destroyed).toEqual([
            laid[8],
            laid[7],
            laid[3],
            laid[1],
            laid[5],
        ]);
        expect(outs).toEqual([56, 54, 46, 42, 50]);
    }, 120_000);
});
