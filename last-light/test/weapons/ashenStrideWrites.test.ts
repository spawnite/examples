// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import {
    HealthTrait,
    spawn,
    teleport,
    type AuthoritativeStep,
    type Entity,
} from "@spawnite/engine/core";
import { AbilitiesTrait } from "@spawnite/engine/abilities";
import { runAuthoritativeSystemForTest } from "@spawnite/engine/testing";
import {
    CommonFeintTrait,
    createShadeTraits,
    readShadeScale,
    ShadeKind,
    ShadeNoticeTrait,
} from "../../src/night/shades";
import { writeAshenRecords } from "../../src/weapons/ashenRecords";
import { openNight } from "../night/scene";

//  What the Ashen's records write and read for a creature that has
//  nothing to record: its stride only where its drain changes, and for a
//  still, idle creature no write, no locomotion call and no copy of its
//  blow's settings. Counted by wrapping the engine's writes of three
//  creatures standing apart from the night's own, so its own file, since
//  it mocks a module.

const counted = vi.hoisted(() => ({
    isOn: false,
    strides: 0,
    watched: new Set<unknown>(),
    written: new Set<unknown>(),
    calls: [] as string[],
}));

/** Whether `value` is a stride record the pass writes: when the
 *  creature's drain began, and nothing of a hit's recoil. */
const isStride = (value: unknown) =>
    typeof value === "object" &&
    value !== null &&
    Object.hasOwn(value, "drainFromSeconds");

vi.mock("@spawnite/engine/core", async (importOriginal) => {
    const core = await importOriginal<typeof import("@spawnite/engine/core")>();
    /** `name`, counted on a watched creature while the count is on. */
    const wrap =
        <T>(name: string, real: T, at = 1) =>
        (...args: unknown[]) => {
            if (counted.isOn && counted.watched.has(args[at]))
                counted.calls.push(name);
            return (real as (...args: unknown[]) => unknown)(...args);
        };
    return {
        ...core,
        setTrait: ((...args: unknown[]) => {
            if (
                counted.isOn &&
                counted.watched.has(args[1]) &&
                isStride(args[3])
            ) {
                counted.strides++;
                counted.written.add(args[1]);
            }
            return wrap("setTrait", core.setTrait)(...args);
        }) as typeof core.setTrait,
        addTrait: wrap("addTrait", core.addTrait) as typeof core.addTrait,
        playClip: wrap("playClip", core.playClip) as typeof core.playClip,
        stopClip: wrap("stopClip", core.stopClip) as typeof core.stopClip,
        playLocomotion: wrap(
            "playLocomotion",
            core.playLocomotion,
            0,
        ) as typeof core.playLocomotion,
    };
});

/** Opens a night with three common Ashen standing apart from its own,
 *  and returns a pass of the records over a step that first runs
 *  `before`, which counts the pass's writes and calls. */
async function openThree() {
    const night = await openNight({ second: 100 });
    const run = (system: (step: AuthoritativeStep) => void) =>
        runAuthoritativeSystemForTest(
            { world: night.world, step: () => night.step(1 / 20) },
            system,
        );
    let creatures: Entity[] = [];
    run((step) => {
        creatures = [0, 1, 2].map((index) =>
            spawn(step, {
                position: [20 + 3 * index, 0, 20],
                scale: readShadeScale(ShadeKind.Shade),
                traits: [
                    ...createShadeTraits(ShadeKind.Shade, null),
                    HealthTrait({ current: 60, maximum: 60 }),
                ],
            }),
        );
    });
    counted.watched = new Set(creatures);
    const write = (before?: (step: AuthoritativeStep) => void) => {
        counted.strides = 0;
        counted.written.clear();
        counted.calls = [];
        run((step) => {
            before?.(step);
            counted.isOn = true;
            try {
                writeAshenRecords(step);
            } finally {
                counted.isOn = false;
            }
        });
        return counted.strides;
    };
    return { creatures, run, write };
}

describe("the Ashen's stride records", () => {
    it("writes no stride for a creature that stands or moves with no drain", async () => {
        const { creatures, write } = await openThree();
        //  The first write adds each stride, which no count reads.
        write();
        //  Standing where they stood, none writes.
        expect(write()).toBe(0);
        //  One moved: it writes no stride either, since the pass keeps no
        //  place.
        write((step) =>
            teleport(step, creatures[1], {
                position: { x: 30, y: 0, z: 25 },
            }),
        );
        expect([...counted.written]).toEqual([]);
        expect(write()).toBe(0);
    }, 120_000);

    it("passes a still, idle creature with no write, no locomotion call and no copy of its blow's settings or its stride", async () => {
        const { creatures, run, write } = await openThree();
        //  The night's own pass in the spawn's step named each creature's
        //  mode and added its stride.
        write();
        type Getter = { get(trait: unknown): unknown };
        const prototype = Number.prototype as unknown as Getter;
        const realGet = prototype.get;
        const copied = new Set<unknown>();
        for (let pass = 0; pass < 3; pass++) {
            counted.calls = [];
            run((step) => {
                const get = vi.spyOn(prototype, "get");
                counted.isOn = true;
                try {
                    writeAshenRecords(step);
                } finally {
                    counted.isOn = false;
                    for (const [index, [trait]] of get.mock.calls.entries())
                        if (
                            creatures.includes(
                                get.mock.contexts[index] as Entity,
                            )
                        )
                            copied.add(trait);
                    get.mockRestore();
                }
            });
            expect(counted.calls).toEqual([]);
        }
        for (const trait of [
            AbilitiesTrait,
            HealthTrait,
            CommonFeintTrait,
            ShadeNoticeTrait,
        ])
            expect(copied.has(trait)).toBe(false);
        //  Nor the stride, which only the pass holds.
        const isStrideTrait = (trait: unknown) =>
            isStride(realGet.call(creatures[0], trait));
        expect([...copied].filter(isStrideTrait)).toEqual([]);
        //  A later pass writes the same nothing.
        expect(write()).toBe(0);
        expect(counted.calls).toEqual([]);
    }, 120_000);
});
