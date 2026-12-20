// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { Vector3 } from "three";
import {
    addTrait,
    HealthTrait,
    readTickIndex,
    readWorldTick,
    requireAuthority,
    setTrait,
    type AuthoritativeStep,
    type AnySystemEntry,
    type Entity,
    type SystemDefinition,
} from "@spawnite/engine/core";
import {
    addPlayer,
    captureWorldForTest,
    restoreWorldForTest,
    spawnBareCharacter,
    WorldRole,
} from "@spawnite/engine/testing";
import * as inventory from "@spawnite/engine/inventory";
import { addItem, countItem, removeItem } from "@spawnite/engine/inventory";
import {
    readRoundItem,
    RoundKind,
    WeaponId,
    weaponIds,
} from "../../src/weapons/arms";
import {
    hasUntimedRounds,
    MagazineTrait,
    readLoaded,
} from "../../src/weapons/rules";
import { openNight, type NightScene } from "../night/scene";

let observeKeepGuns: ((run: () => void) => void) | undefined;

vi.mock("@spawnite/engine/core", async (importOriginal) => {
    const core = await importOriginal<typeof import("@spawnite/engine/core")>();
    // Forward the entry union that defineSystem's overloads list separately.
    const defineSystem = core.defineSystem as (
        entry: AnySystemEntry,
    ) => SystemDefinition;
    return {
        ...core,
        defineSystem(entry: AnySystemEntry) {
            if (
                entry.name !== "keepGuns" ||
                entry.predicted ||
                entry.runsOn !== undefined
            )
                return defineSystem(entry);
            return defineSystem({
                ...entry,
                run: (step: AuthoritativeStep) => {
                    if (observeKeepGuns) observeKeepGuns(() => entry.run(step));
                    else entry.run(step);
                },
            });
        },
    };
});

//  koota's entity methods, which every entity number reads through.
const entityMethods = Number.prototype as unknown as {
    get: (this: number, trait: unknown) => unknown;
};

/** A keeper with the revolver in the bag and its magazine kept. */
function joinKeeper(night: NightScene, name: string, x: number) {
    const character = spawnBareCharacter(night.world, {
        position: new Vector3(x, 0, 0),
        facing: 0,
        health: HealthTrait.schema,
    });
    addPlayer(night.world, { name, account: name, controlled: character });
    const authority = requireAuthority(night.world);
    addTrait(authority, character, MagazineTrait, {
        loaded: Object.fromEntries(weaponIds.map((gun) => [gun, 0])),
    });
    addItem(authority, character, { item: WeaponId.Revolver, count: 1 });
    return character;
}

/** Each holder's magazine copies in exactly one scheduled keepGuns pass. */
function countReads(
    night: NightScene,
    keepers: readonly Entity[],
    after?: () => void,
) {
    const get = entityMethods.get;
    const reads = new Map<number, number>();
    let passes = 0;
    observeKeepGuns = (run) => {
        passes++;
        const spy = vi.spyOn(entityMethods, "get").mockImplementation(function (
            this: number,
            trait: unknown,
        ) {
            if (trait === MagazineTrait) {
                const holder = Number(this);
                reads.set(holder, (reads.get(holder) ?? 0) + 1);
            }
            return get.call(this, trait);
        });
        try {
            run();
        } finally {
            spy.mockRestore();
        }
        after?.();
    };
    try {
        const tick = readTickIndex(readWorldTick(night.world));
        night.step(1 / 60);
        expect(readTickIndex(readWorldTick(night.world))).toBe(tick + 1);
        expect(passes).toBe(1);
    } finally {
        observeKeepGuns = undefined;
    }
    return keepers.map((keeper) => reads.get(keeper) ?? 0);
}

describe("the step that keeps the guns to the bag", () => {
    it.each([
        { rounds: undefined, timing: undefined, selected: false },
        { rounds: 0, timing: undefined, selected: false },
        { rounds: 2, timing: undefined, selected: true },
        { rounds: 2, timing: 0, selected: false },
        { rounds: 2, timing: 300, selected: false },
    ])(
        "selects rounds $rounds with timing $timing for retry: $selected",
        ({ rounds, timing, selected }) => {
            expect(
                hasUntimedRounds(
                    { [WeaponId.Rifle]: rounds },
                    { [WeaponId.Rifle]: timing },
                ),
            ).toBe(selected);
        },
    );

    it("reconciles only the character whose inventory changed", async () => {
        const night = await openNight({
            second: 300,
            lanterns: [[80, 80]],
            role: WorldRole.Room,
        });
        const keepers = [0, 1, 2].map((index) =>
            joinKeeper(night, `k${index}`, 3 * index),
        );
        // The home system gives each keeper a hammer at one second.
        night.step(1);
        night.step(1 / 60);
        expect(countReads(night, keepers)).toEqual([0, 0, 0]);
        addItem(requireAuthority(night.world), keepers[1], {
            item: WeaponId.Rifle,
            count: 1,
        });
        let timing: number | undefined;
        // One to reconcile, one to write the rifle's timing, one to read it back.
        expect(
            countReads(night, keepers, () => {
                timing =
                    keepers[1].get(MagazineTrait)?.loadFromAtSeconds[
                        WeaponId.Rifle
                    ];
            }),
        ).toEqual([0, 3, 0]);
        expect(timing).toEqual(expect.any(Number));
        expect(readLoaded(keepers[1], WeaponId.Rifle)).toBe(0);
        expect(countReads(night, keepers)).toEqual([0, 0, 0]);
    }, 60_000);

    it("retries returning rounds while the bag has no new writes", async () => {
        const night = await openNight({
            second: 300,
            lanterns: [[80, 80]],
            role: WorldRole.Room,
        });
        const keeper = joinKeeper(night, "Ada", 0);
        const authority = requireAuthority(night.world);
        const gun = WeaponId.Revolver;
        const round = readRoundItem(gun, RoundKind.Charcoal);
        if (!round) throw new Error("No counted round for the revolver.");
        setTrait(authority, keeper, MagazineTrait, {
            loaded: { [gun]: 2 },
            kind: { [gun]: RoundKind.Charcoal },
        });
        night.step(1);
        const carried = captureWorldForTest(night.world);

        const returnRounds = vi.spyOn(inventory, "addItem").mockReturnValue(0);
        try {
            removeItem(authority, keeper, { item: gun, count: 1 });
            countReads(night, [keeper]);
            expect(returnRounds).toHaveBeenCalledExactlyOnceWith(
                expect.anything(),
                keeper,
                { item: round, count: 2 },
            );
            expect(readLoaded(keeper, gun)).toBe(2);
            expect(
                keeper.get(MagazineTrait)?.loadFromAtSeconds[gun],
            ).toBeUndefined();
            for (let retry = 0; retry < 2; retry++) {
                returnRounds.mockClear();
                expect(countReads(night, [keeper])).toEqual([1]);
                expect(returnRounds).toHaveBeenCalledExactlyOnceWith(
                    expect.anything(),
                    keeper,
                    { item: round, count: 2 },
                );
            }
        } finally {
            returnRounds.mockRestore();
        }
        const checkpoint = captureWorldForTest(night.world);
        countReads(night, [keeper]);
        expect(countItem(keeper, round)).toBe(2);
        expect(readLoaded(keeper, gun)).toBe(0);
        expect(countReads(night, [keeper])).toEqual([0]);

        const pendingTick = readTickIndex(checkpoint.tick);
        const nextTick = () => readTickIndex(readWorldTick(night.world));
        const restorePendingAndReturn = () => {
            expect(
                restoreWorldForTest(night.world, checkpoint).problems,
            ).toEqual([]);
            expect(nextTick()).toBe(pendingTick);
            expect(countItem(keeper, round)).toBe(0);
            expect(readLoaded(keeper, gun)).toBe(2);
            countReads(night, [keeper]);
            expect(countItem(keeper, round)).toBe(2);
            expect(readLoaded(keeper, gun)).toBe(0);
        };

        expect(pendingTick).toBeLessThan(nextTick());
        restorePendingAndReturn();

        expect(restoreWorldForTest(night.world, carried).problems).toEqual([]);
        while (nextTick() < pendingTick) countReads(night, [keeper]);
        expect(nextTick()).toBe(pendingTick);
        expect(countItem(keeper, gun)).toBe(1);
        restorePendingAndReturn();

        expect(restoreWorldForTest(night.world, carried).problems).toEqual([]);
        countReads(night, [keeper]);
        expect(pendingTick).toBeGreaterThan(nextTick());
        expect(countItem(keeper, gun)).toBe(1);
        restorePendingAndReturn();
    }, 60_000);
});
