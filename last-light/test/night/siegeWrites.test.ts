// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { createQuery } from "@spawnite/engine/core";
import { SiegeShadeTrait, SiegeTrait } from "../../src/night/siege";
import { openWardNight, tick } from "./wardNight";

//  How often a ward night's step writes its siege's record while its wave
//  stands and brings out no creature: never, since a write of
//  the record as it stands changes nothing. Counted by wrapping the
//  engine's writes, so its own file, since it mocks a module.

const counted = vi.hoisted(() => ({ writes: 0, siegeTrait: null as unknown }));

vi.mock("@spawnite/engine/core", async (importOriginal) => {
    const core = await importOriginal<typeof import("@spawnite/engine/core")>();
    return {
        ...core,
        setTrait: ((...args: unknown[]) => {
            if (args[2] === counted.siegeTrait) counted.writes++;
            return (core.setTrait as (...args: unknown[]) => unknown)(...args);
        }) as typeof core.setTrait,
    };
});

const creatures = createQuery(SiegeShadeTrait);

describe("a ward night's standing wave", () => {
    it("writes no siege record while it brings out no creature", async () => {
        counted.siegeTrait = SiegeTrait;
        const { night } = await openWardNight(1);
        //  Out to the cap: the count of creatures stops growing.
        let standing = -1;
        for (let at = 0; at < 1200; at++) {
            tick(night);
            if (at % 60 !== 59) continue;
            const now = night.world.query(creatures).length;
            if (now === standing && now > 0) break;
            standing = now;
        }
        const siege = night.world.queryFirst(SiegeTrait);
        const before = siege?.get(SiegeTrait);
        expect(standing).toBeGreaterThan(0);
        counted.writes = 0;
        const counts: number[] = [];
        for (let at = 0; at < 20; at++) {
            tick(night);
            counts.push(night.world.query(creatures).length);
        }
        //  The same creatures stood through the 20 steps, and the wave
        //  stood as it was.
        expect(new Set(counts)).toEqual(new Set([standing]));
        expect(siege?.get(SiegeTrait)).toEqual(before);
        expect(counted.writes).toBe(0);
    }, 180_000);
});
