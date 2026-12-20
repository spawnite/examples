// @vitest-environment node
import { afterEach, describe, expect, it } from "vitest";
import {
    addTrait,
    createHeadlessGame,
    createQuery,
    createTransform,
    destroy,
    readTickIndex,
    readWorldTick,
    removeTrait,
    requireAuthority,
    setTrait,
    stepSeconds,
    TransformTrait,
    type Entity,
    type HeadlessGame,
} from "@spawnite/engine/core";
import {
    captureWorldForTest,
    restoreWorldForTest,
    setUnixSeconds,
} from "@spawnite/engine/testing";
import { GroundTrait } from "@spawnite/engine";
import { game } from "../../src/game";
import {
    cacheGuardCount,
    cacheWindowSeconds,
    PvpCacheTrait,
    readCacheTakenAt,
} from "../../src/landmarks/cache";
import {
    findLandmarkChest,
    LandmarkChestTrait,
    readChestSiteVisits,
} from "../../src/landmarks/chest";
import {
    ChestRefusal,
    findLandmarkRecord,
    judgeCacheOpening,
    LandmarkTrait,
} from "../../src/landmarks/record";
import {
    landmarkSites,
    placeInYard,
    pvpCache,
    SiteKind,
} from "../../src/landmarks/sites";

//  The chests system on the game's own sites: a step where every chest
//  stands at its spot visits no site, and each change it would have mended
//  on any step it still mends on the next. test/landmarks/save.test.ts
//  holds a restart's chests.

const start = 1_800_000_000;
const games: HeadlessGame[] = [];
afterEach(() => {
    for (const each of games.splice(0)) each.world.destroy();
});

/** A room of the game, its chests stood and settled. */
async function openRoom() {
    const room = await createHeadlessGame({ scene: () => undefined, game });
    games.push(room);
    setUnixSeconds(room.world, start);
    stepSeconds(room, 0.2);
    return room;
}

/** One step of `room`, at the game's 30 a second, so a chest the old
 *  pass mended on the next step is mended on it here. */
function step(room: HeadlessGame) {
    const before = readTickIndex(readWorldTick(room.world));
    stepSeconds(room, 1 / 30);
    expect(readTickIndex(readWorldTick(room.world))).toBe(before + 1);
}

/** A step after a repair, so the pass its own writes start runs and
 *  cannot hide a change the next mutation makes. */
function settle(room: HeadlessGame) {
    step(room);
}

/** `site`'s chest in `room`, or a throw. */
function requireChest(room: HeadlessGame, id: string): Entity {
    const chest = findLandmarkChest(room.world, id);
    if (!chest) throw new Error(`no chest stands for ${id}`);
    return chest;
}

function requireCacheRecord(room: HeadlessGame): Entity {
    const holder = findLandmarkRecord(room.world, pvpCache.id);
    if (!holder) throw new Error("The world has no cache record.");
    return holder;
}

/** Every site of the game whose chest always stands, read from the rows
 *  rather than from the plugin's own selectors: the cache, since a camp's
 *  and a fort's stands only from its clear. */
const chestSites = landmarkSites.flatMap((site) =>
    site.kind === SiteKind.PvpCache ? [site] : [],
);

/** Whether `chest` stands at `site`'s spot, as the system places it. */
function isAtSpot(
    chest: Entity,
    site: Pick<typeof pvpCache, "middle" | "gateBearing" | "chest">,
) {
    const at = placeInYard(site, site.chest);
    const position = chest.get(TransformTrait)?.position;
    return (
        !!position && Math.hypot(position.x - at.x, position.z - at.z) <= 0.05
    );
}

/** The ids of the game's chest sites whose chest does not stand at its
 *  spot in `room`. */
function listMissingChests(room: HeadlessGame) {
    return chestSites
        .filter((site) => {
            const chest = findLandmarkChest(room.world, site.id);
            return !chest || !isAtSpot(chest, site);
        })
        .map((site) => site.id);
}

describe("the landmark chests system", () => {
    it("reads the cache alone among the rows as a chest that always stands", () => {
        expect(chestSites.map((site) => site.id)).toEqual([pvpCache.id]);
    });

    it("visits no chest site on a step once every chest stands", async () => {
        const room = await openRoom();
        expect(listMissingChests(room)).toEqual([]);
        const before = readChestSiteVisits();
        stepSeconds(room, 1);
        expect(readChestSiteVisits() - before).toBe(0);
        expect(listMissingChests(room)).toEqual([]);
    });

    it("stands every chest again after the world's reset", async () => {
        const room = await openRoom();
        room.world.reset();
        step(room);
        expect(listMissingChests(room)).toEqual([]);
        expect(isAtSpot(requireChest(room, pvpCache.id), pvpCache)).toBe(true);
    });

    it("moves a chest that gains a pose again off its spot back to it", async () => {
        const room = await openRoom();
        const writer = requireAuthority(room.world);
        const chest = requireChest(room, pvpCache.id);
        removeTrait(writer, chest, TransformTrait);
        step(room);
        settle(room);
        const at = placeInYard(pvpCache, pvpCache.chest);
        addTrait(
            writer,
            chest,
            TransformTrait,
            createTransform({ position: [at.x + 4, 0, at.z - 3] }),
        );
        step(room);
        expect(listMissingChests(room)).toEqual([]);
        expect(isAtSpot(chest, pvpCache)).toBe(true);
    });

    it("stands a chest whose record was taken off before it was destroyed", async () => {
        const room = await openRoom();
        const writer = requireAuthority(room.world);
        const chest = requireChest(room, pvpCache.id);
        removeTrait(writer, requireCacheRecord(room), LandmarkTrait);
        destroy(writer, chest);
        step(room);
        expect(listMissingChests(room)).toEqual([]);
    });

    it("stands a destroyed chest again at its spot", async () => {
        const room = await openRoom();
        const chest = requireChest(room, pvpCache.id);
        destroy(requireAuthority(room.world), chest);
        step(room);
        const again = requireChest(room, pvpCache.id);
        expect(again).not.toBe(chest);
        expect(isAtSpot(again, pvpCache)).toBe(true);
    });

    it.each([1, cacheGuardCount])(
        "keeps %i guard falls and the prize seed when the chest is replaced",
        async (fallen) => {
            const room = await openRoom();
            const writer = requireAuthority(room.world);
            const chest = requireChest(room, pvpCache.id);
            const record = {
                id: pvpCache.id,
                openings: [],
                windowSeconds: start,
                seed: 42,
                cacheGuardFalls: Array.from({ length: fallen }, () => start),
            };
            setTrait(writer, requireCacheRecord(room), LandmarkTrait, record);
            destroy(writer, chest);
            step(room);
            const back = requireCacheRecord(room).get(LandmarkTrait);
            expect(back).toEqual(record);
            if (!back) throw new Error("The replacement has no cache record.");
            const rule = { player: "ada", nowSeconds: start };
            if (fallen === cacheGuardCount)
                expect(judgeCacheOpening(back, rule)).toHaveProperty("record");
            else
                expect(judgeCacheOpening(back, rule)).toMatchObject({
                    refusal: ChestRefusal.CacheGuarded,
                });
            expect(
                judgeCacheOpening(back, {
                    ...rule,
                    nowSeconds: start + cacheWindowSeconds,
                }),
            ).toMatchObject({ refusal: ChestRefusal.CacheGuarded });
        },
    );

    it("stands a fresh record where the holder is destroyed, and keeps the chest", async () => {
        const room = await openRoom();
        const chest = requireChest(room, pvpCache.id);
        const holder = requireCacheRecord(room);
        destroy(requireAuthority(room.world), holder);
        step(room);
        expect(requireCacheRecord(room)).not.toBe(holder);
        expect(requireChest(room, pvpCache.id)).toBe(chest);
        expect(isAtSpot(chest, pvpCache)).toBe(true);
    });

    it("names a chest's landmark again after its mark is changed or taken off", async () => {
        const room = await openRoom();
        const chest = requireChest(room, pvpCache.id);
        const writer = requireAuthority(room.world);
        setTrait(writer, chest, LandmarkChestTrait, { site: "elsewhere" });
        step(room);
        expect(chest.get(LandmarkChestTrait)?.site).toBe(pvpCache.id);
        settle(room);
        removeTrait(writer, chest, LandmarkChestTrait);
        step(room);
        expect(chest.get(LandmarkChestTrait)?.site).toBe(pvpCache.id);
    });

    it("moves a chest a write moved back to its spot", async () => {
        const room = await openRoom();
        const chest = requireChest(room, pvpCache.id);
        const at = placeInYard(pvpCache, pvpCache.chest);
        setTrait(
            requireAuthority(room.world),
            chest,
            TransformTrait,
            createTransform({ position: [at.x + 4, 0, at.z - 3] }),
        );
        step(room);
        expect(isAtSpot(chest, pvpCache)).toBe(true);
    });

    it("keeps the cache's mark in line with its record when either changes", async () => {
        const room = await openRoom();
        const writer = requireAuthority(room.world);
        setTrait(writer, requireCacheRecord(room), LandmarkTrait, {
            id: pvpCache.id,
            openings: [{ player: "bo", atSeconds: start - 60 }],
            windowSeconds: -1,
            seed: 0,
        });
        step(room);
        expect(readCacheTakenAt(room.world)).toBe(start - 60);
        settle(room);
        const ledger = room.world.queryFirst(createQuery(PvpCacheTrait));
        if (!ledger) throw new Error("the cache's mark stands nowhere");
        setTrait(writer, ledger, PvpCacheTrait, {
            takenAtSeconds: start - 900,
        });
        step(room);
        expect(readCacheTakenAt(room.world)).toBe(start - 60);
        settle(room);
        destroy(writer, ledger);
        step(room);
        expect(readCacheTakenAt(room.world)).toBe(start - 60);
    });

    it("stands every chest after a checkpoint taken before the first step is restored", async () => {
        const room = await createHeadlessGame({
            scene: () => undefined,
            game,
        });
        games.push(room);
        setUnixSeconds(room.world, start);
        const checkpoint = captureWorldForTest(room.world);
        stepSeconds(room, 0.2);
        setTrait(
            requireAuthority(room.world),
            requireCacheRecord(room),
            LandmarkTrait,
            {
                id: pvpCache.id,
                openings: [{ player: "ada", atSeconds: start }],
                windowSeconds: start,
                seed: 42,
                cacheGuardFalls: Array(cacheGuardCount).fill(start),
            },
        );
        expect(restoreWorldForTest(room.world, checkpoint).problems).toEqual(
            [],
        );
        expect(findLandmarkChest(room.world, pvpCache.id)).toBeNull();
        step(room);
        expect(listMissingChests(room)).toEqual([]);
        expect(readCacheTakenAt(room.world)).toBe(-1);
        expect(requireCacheRecord(room).get(LandmarkTrait)).toMatchObject({
            openings: [],
            seed: 0,
        });
    });

    it("continues after a world reset from a checkpoint taken with the claimed cache chest missing", async () => {
        const first = await openRoom();
        const chest = requireChest(first, pvpCache.id);
        const writer = requireAuthority(first.world);
        const record = {
            id: pvpCache.id,
            openings: [{ player: "ada", atSeconds: start }],
            windowSeconds: start,
            seed: 42,
            cacheGuardFalls: Array(cacheGuardCount).fill(start),
        };
        setTrait(writer, requireCacheRecord(first), LandmarkTrait, record);
        destroy(writer, chest);
        // The checkpoint cannot serialize the scene's ground sampler.
        const ground = first.world.queryFirst(createQuery(GroundTrait));
        if (ground) removeTrait(writer, ground, GroundTrait);
        const checkpoint = captureWorldForTest(first.world);
        first.world.reset();
        expect(restoreWorldForTest(first.world, checkpoint).problems).toEqual(
            [],
        );
        step(first);
        expect(listMissingChests(first)).toEqual([]);
        expect(readCacheTakenAt(first.world)).toBe(start);
        expect(requireCacheRecord(first).get(LandmarkTrait)).toEqual(record);
    });

    it("holds every chest after a later checkpoint is restored, and stands a destroyed one after it", async () => {
        const room = await openRoom();
        const checkpoint = captureWorldForTest(room.world);
        const chest = requireChest(room, pvpCache.id);
        destroy(requireAuthority(room.world), chest);
        expect(restoreWorldForTest(room.world, checkpoint).problems).toEqual(
            [],
        );
        step(room);
        expect(listMissingChests(room)).toEqual([]);
        destroy(requireAuthority(room.world), requireChest(room, pvpCache.id));
        step(room);
        expect(listMissingChests(room)).toEqual([]);
    });

    it("stands a chest a restored checkpoint lacks, restored at the step it was taken at", async () => {
        const room = await openRoom();
        const whole = captureWorldForTest(room.world);
        step(room);
        //  A chest destroyed after the system's step, then a checkpoint.
        destroy(requireAuthority(room.world), requireChest(room, pvpCache.id));
        const lacking = captureWorldForTest(room.world);
        expect(restoreWorldForTest(room.world, whole).problems).toEqual([]);
        step(room);
        expect(restoreWorldForTest(room.world, lacking).problems).toEqual([]);
        expect(findLandmarkChest(room.world, pvpCache.id)).toBeNull();
        step(room);
        expect(listMissingChests(room)).toEqual([]);
    });
});
