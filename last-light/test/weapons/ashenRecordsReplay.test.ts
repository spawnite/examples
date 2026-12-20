// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import {
    dumpKey,
    dumpState,
    hash32,
    ModelTrait,
    readEach,
    createQuery,
} from "@spawnite/engine/core";
import { ShadeTrait } from "../../src/night/shades";
import { openWardNight, stepToFirstWave, tick } from "../night/wardNight";

//  The pinned records were written on a level-1 light of 12 m, so it stays
//  12 m here: the records' rules are what they guard, not the light's size.
vi.mock("../../src/lantern/land", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../src/lantern/land")>()),
    firstLightRadius: 12,
}));

//  Replays a ward night's first waves tick by tick and pins every recorded
//  creature's records each tick: its locomotion mode and anchor, its
//  one-shot play and its stride's drain and recoil, by the digest of what
//  the dump holds.

const recorded = createQuery(ShadeTrait, ModelTrait);

/** The records the Ashen's pass writes, as the dump holds them. */
const recordKeys = [
    "spawnite:locomotion",
    "spawnite:oneShotClip",
    "nightAshenStride",
] as const;

describe("the Ashen's records over a night", () => {
    it("writes the same modes, plays and strides tick by tick", async () => {
        const { night } = await openWardNight(4);
        stepToFirstWave(night);
        const rows: string[] = [];
        const modes = new Set<string>();
        const plays = new Set<string>();
        let creatures = 0;
        let strides = 0;
        for (let step = 0; step < 600; step++) {
            tick(night);
            const keys: string[] = [];
            readEach(night.world, recorded, (_, entity) => {
                keys.push(dumpKey(night.world, entity));
            });
            creatures = Math.max(creatures, keys.length);
            const { entities } = dumpState(night.world);
            for (const key of keys.sort()) {
                const state = entities[key] ?? {};
                const records = recordKeys.map((name) => state[name] ?? null);
                const [locomotion, play, stride] = records as [
                    { mode?: string } | null,
                    { name?: string } | null,
                    {
                        drainFromSeconds?: number;
                        recoilAtSeconds?: number;
                    } | null,
                ];
                //  The fields the stride keeps, whatever else it held.
                records[2] = stride && {
                    drainFromSeconds: stride.drainFromSeconds,
                    recoilAtSeconds: stride.recoilAtSeconds,
                };
                if (stride) strides++;
                if (locomotion?.mode) modes.add(locomotion.mode);
                if (play?.name) plays.add(play.name);
                rows.push(`${key}:${JSON.stringify(records)}`);
            }
        }
        expect(strides).toBeGreaterThan(0);
        expect({
            creatures,
            modes: [...modes].sort(),
            plays: [...plays].sort(),
            digest: hash32(rows.join(";")).toString(36),
        }).toEqual({
            creatures: 6,
            modes: ["prowl"],
            plays: ["lunge"],
            digest: "b1l9xm",
        });
    }, 600_000);
});
