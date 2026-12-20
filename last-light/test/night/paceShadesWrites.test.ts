// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import {
    ChaseTrait,
    HealthTrait,
    spawn,
    type Entity,
} from "@spawnite/engine/core";
import { runAuthoritativeSystemForTest } from "@spawnite/engine/testing";
import {
    createShadeTraits,
    paceShades,
    readKindSpeed,
    readShadeScale,
    ShadeKind,
    ShadeTrait,
} from "../../src/night/shades";
import { cycleSeconds, nightSeconds } from "../../src/night/clock";
import { openNight } from "./scene";

//  What the step that paces the shades writes: only the speeds that
//  change, with no writing pass over every shade. Counted
//  by wrapping the engine's passes and writes, so its own file, since it
//  mocks a module.

const counted = vi.hoisted(() => ({
    isOn: false,
    passVisits: 0,
    written: new Set<unknown>(),
    shadeTrait: null as unknown,
    watched: new Set<unknown>(),
}));

vi.mock("@spawnite/engine/core", async (importOriginal) => {
    const core = await importOriginal<typeof import("@spawnite/engine/core")>();
    return {
        ...core,
        //  Each visit of a writing pass over the shades.
        updateEach: ((writer: never, query: never, callback: never) => {
            const parameters = (query as { parameters?: unknown[] }).parameters;
            if (!counted.isOn || parameters?.[0] !== counted.shadeTrait)
                return core.updateEach(writer, query, callback);
            return core.updateEach(writer, query, ((...args: unknown[]) => {
                counted.passVisits++;
                return (callback as (...args: unknown[]) => unknown)(...args);
            }) as never);
        }) as typeof core.updateEach,
        setTrait: ((...args: unknown[]) => {
            if (counted.isOn && counted.watched.has(args[1]))
                counted.written.add(args[1]);
            return (core.setTrait as (...args: unknown[]) => unknown)(...args);
        }) as typeof core.setTrait,
    };
});

describe("the shades' pace", () => {
    it("writes only the shade whose speed changes, with no writing pass", async () => {
        counted.shadeTrait = ShadeTrait;
        const night = await openNight({
            second: cycleSeconds - nightSeconds + 60,
        });
        let shades: Entity[] = [];
        runAuthoritativeSystemForTest(
            { world: night.world, step: () => night.step(1 / 20) },
            (step) => {
                shades = [0, 1, 2, 3, 4].map((index) =>
                    spawn(step, {
                        position: [40 + 10 * index, 0, 40],
                        scale: readShadeScale(ShadeKind.Shade),
                        traits: [
                            ...createShadeTraits(ShadeKind.Shade, null),
                            HealthTrait({ current: 30, maximum: 30 }),
                            ChaseTrait,
                        ],
                    }),
                );
            },
        );
        counted.watched = new Set(shades);
        let paced: (number | undefined)[] = [];
        //  Paces the shades, the third kept at `kept` where one is given,
        //  and reads their speeds as it left them.
        const pace = (kept?: number) => {
            counted.passVisits = 0;
            counted.written.clear();
            runAuthoritativeSystemForTest(
                { world: night.world, step: () => night.step(1 / 20) },
                (step) => {
                    counted.isOn = true;
                    try {
                        paceShades(step, undefined, (shade) =>
                            shade === shades[2] ? kept : undefined,
                        );
                    } finally {
                        counted.isOn = false;
                    }
                    paced = shades.map((shade) => shade.get(ChaseTrait)?.speed);
                },
            );
            return {
                passVisits: counted.passVisits,
                written: [...counted.written],
            };
        };
        //  Every shade at its kind's speed first.
        pace();
        expect(pace()).toEqual({ passVisits: 0, written: [] });
        //  The third kept at another: its speed alone.
        expect(pace(1)).toEqual({ passVisits: 0, written: [shades[2]] });
        const speed = readKindSpeed(ShadeKind.Shade);
        expect(paced).toEqual(
            shades.map((_, index) => (index === 2 ? 1 : speed)),
        );
    }, 120_000);
});
