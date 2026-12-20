// @vitest-environment node
import { expect } from "vitest";
import { StorageTrait } from "@spawnite/engine/inventory";
import { it, removeTraitForTest } from "@spawnite/engine/testing";
import { needsOpenRule } from "../../src/inventory/storageMirror";

it("forgets destroyed storages rather than keeping one entry per storage ever ruled", ({
    world,
}) => {
    let held: Set<unknown> | undefined;
    const remember = WeakMap.prototype.set;
    // oxlint-disable-next-line eslint/no-extend-native -- Observe existing caches without retaining their keys in production. Restored below.
    WeakMap.prototype.set = function (key, value) {
        if (key === world && value instanceof Set) held = value;
        return remember.call(this, key, value);
    };
    try {
        for (let index = 0; index < 100; index++) {
            const storage = world.spawn(StorageTrait);
            expect(needsOpenRule(world, storage)).toBe(true);
            expect(needsOpenRule(world, storage)).toBe(false);
            storage.destroy();
        }
        expect(held?.size).toBe(0);
    } finally {
        // oxlint-disable-next-line eslint/no-extend-native -- Restore the native method after the observation.
        WeakMap.prototype.set = remember;
    }
});

it("needs a new rule for a storage removed from an entity that stays alive", ({
    world,
}) => {
    const storage = world.spawn(StorageTrait);
    expect(needsOpenRule(world, storage)).toBe(true);
    expect(needsOpenRule(world, storage)).toBe(false);
    removeTraitForTest(storage, StorageTrait);
    storage.add(StorageTrait);
    expect(needsOpenRule(world, storage)).toBe(true);
});
