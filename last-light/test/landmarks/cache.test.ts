// @vitest-environment node
import { describe, expect, it } from "vitest";
import { readPlayerCounts } from "../../src/board/playerCounts";
import {
    createQuery,
    createSeededRandom,
    dealDamage,
    HealthTrait,
    readEach,
    type World,
    readTickRate,
    readUnixSeconds,
    requireAuthority,
    setTrait,
    writeCommand,
    type Entity,
} from "@spawnite/engine/core";
import { LandmarkGuardTrait } from "../../src/deep/traits";
import { ShadeKind, ShadeTrait } from "../../src/night/shades";
import { addItem, countItem, removeItem } from "@spawnite/engine/inventory";
import {
    pressInteract,
    readHeldEvents,
    readWritableWorld,
    setUnixSeconds,
} from "@spawnite/engine/testing";
import {
    cacheNoticeSeconds,
    cacheWindowSeconds,
    isCacheNoticeDue,
    isCacheShown,
    isCacheTaken,
    readCacheTakenAt,
    readCacheWindowStart,
    readNextCacheSeconds,
} from "../../src/landmarks/cache";
import {
    CacheClaimsTrait,
    ChestAnsweredEvent,
    findLandmarkChest,
    isChestOffered,
} from "../../src/landmarks/chest";
import { describeCacheNotice } from "../../src/landmarks/LandmarksHud";
import { Material } from "../../src/gathering/resources";
import { GroupTrait } from "../../src/group/group";
import { groups } from "../../src/group/groups.plugin";
import { lanterns } from "../../src/lantern/lanterns.plugin";
import { findPackedLantern } from "../../src/lantern/packed";
import { rollPay, sitePay } from "../../src/landmarks/pay";
import {
    ChestRefusal,
    findLandmarkRecord,
    LandmarkTrait,
} from "../../src/landmarks/record";
import {
    placeInYard,
    pvpCache,
    type LandmarkSite,
} from "../../src/landmarks/sites";
import { openDeep, start, type DeepScene } from "../deep/scene";
import { readTestGroup } from "../group/fixtures";

//  The PvP zone's cache on its half-hour clock, shown 5 minutes ahead and
//  taken whole by its first opener, moved onto the knockout's meadow. A
//  working stands no chest, as `chest.test.ts` covers.

const cache: LandmarkSite = { ...pvpCache, middle: { x: 25, z: 25 } };

/** What the cache's record rolls for a level-1 opener: its seed's draws
 *  through the table of the first ring. */
function readCachePrize(deepScene: DeepScene, site: LandmarkSite) {
    const record = findLandmarkRecord(deepScene.world, site.id)?.get(
        LandmarkTrait,
    );
    if (!record || record.windowSeconds < 0) throw new Error("no seed");
    return rollPay(
        sitePay.cache,
        { ring: 1, level: 1 },
        createSeededRandom(record.seed),
    ).stacks;
}

/** Stands `character` beside `site`'s chest. */
function standAt(deepScene: DeepScene, character: Entity, site: LandmarkSite) {
    if (!("chest" in site)) throw new Error("no chest");
    const at = placeInYard(site, site.chest);
    deepScene.moveTo(character, at.x + 1, at.z);
}

/** Presses E on `site`'s chest for `character`, with no step. */
function press(deepScene: DeepScene, character: Entity, site: LandmarkSite) {
    const chest = findLandmarkChest(deepScene.world, site.id);
    if (!chest) throw new Error("no chest stands");
    pressInteract(readWritableWorld(deepScene.world), character, chest, {
        clicked: true,
    });
}

describe("the cache's clock", () => {
    const window = readCacheWindowStart(start + 100);

    it("stands at every half hour of the wall clock, :00 and :30", () => {
        expect(cacheWindowSeconds).toBe(1_800);
        expect(window % 1_800).toBe(0);
        expect(readNextCacheSeconds(window + 1_799)).toBe(window + 1_800);
        expect(readNextCacheSeconds(window)).toBe(window + 1_800);
    });

    it("shows while it stands untaken, and from 5 minutes before the next once taken", () => {
        expect(cacheNoticeSeconds).toBe(300);
        expect(isCacheShown(-1, window + 10)).toBe(true);
        const taken = window + 60;
        expect(isCacheTaken(taken, window + 100)).toBe(true);
        expect(isCacheShown(taken, window + 100)).toBe(false);
        expect(isCacheShown(taken, window + 1_800 - 301)).toBe(false);
        expect(isCacheShown(taken, window + 1_800 - 300)).toBe(true);
        //  A room that starts at :29 stands it; at :30 a new one stands.
        expect(isCacheTaken(taken, window + 1_800)).toBe(false);
    });

    it("gives its notice in the 5 minutes before it stands again once taken, with the minutes left", () => {
        const taken = window + 60;
        expect(isCacheNoticeDue(window + 1_800 - 301)).toBe(false);
        expect(describeCacheNotice(taken, window + 1_800 - 301)).toBeNull();
        expect(describeCacheNotice(taken, window + 1_800 - 300)).toBe(
            "The PvP zone's cache stands again in 5 min.",
        );
        expect(describeCacheNotice(taken, window + 1_800 - 30)).toBe(
            "The PvP zone's cache stands again in 1 min.",
        );
        //  Untaken, it still stands: no notice that it stands again.
        expect(describeCacheNotice(-1, window + 1_500)).toBeNull();
    });
});

const cacheGuards = createQuery(LandmarkGuardTrait, ShadeTrait, HealthTrait);

function readPack(world: World) {
    const pack: { entity: Entity; slot: number; kind: ShadeKind }[] = [];
    readEach(world, cacheGuards, ([guard, { kind }, health], entity) => {
        if (guard.site === cache.id && health.current > 0)
            pack.push({ entity, slot: guard.slot, kind });
    });
    return pack.sort((a, b) => a.slot - b.slot);
}

function clearPack(deepScene: DeepScene, by: Entity) {
    deepScene.step(0.6);
    for (const { entity } of readPack(deepScene.world))
        dealDamage(requireAuthority(deepScene.world), entity, {
            amount: 10_000,
            source: by,
        });
    deepScene.step(0.6);
}

describe("the PvP zone's cache", () => {
    it("arms with four commons and one heavy even with no player nearby", async () => {
        const deepScene = await openDeep({ sites: [cache] });
        deepScene.step(1);
        expect(readPack(deepScene.world).map(({ kind }) => kind)).toEqual([
            ShadeKind.Shade,
            ShadeKind.Shade,
            ShadeKind.Shade,
            ShadeKind.Shade,
            ShadeKind.Breaker,
        ]);
    });

    it("refuses a press until all five guards fall", async () => {
        const deepScene = await openDeep({ sites: [cache] });
        const { character } = deepScene.join("ada", 0, 0);
        deepScene.step(1);
        standAt(deepScene, character, cache);
        press(deepScene, character, cache);
        deepScene.step(1 / 60);
        expect(
            readHeldEvents(deepScene.world, ChestAnsweredEvent).at(-1)?.refusal,
        ).toBe("cache-guarded");
        clearPack(deepScene, character);
        press(deepScene, character, cache);
        deepScene.step(1 / 60);
        expect(
            readHeldEvents(deepScene.world, ChestAnsweredEvent).at(-1)?.stacks
                .length,
        ).toBeGreaterThan(0);
    });

    it("keeps a defeated pack down for the whole half hour", async () => {
        const deepScene = await openDeep({ sites: [cache] });
        const { character } = deepScene.join("ada", 0, 0);
        deepScene.step(1);
        clearPack(deepScene, character);
        deepScene.jumpUnix(600);
        deepScene.step(1);
        expect(readPack(deepScene.world)).toHaveLength(0);
        deepScene.jumpUnix(1_200);
        deepScene.step(1);
        expect(readPack(deepScene.world)).toHaveLength(5);
    });

    it("goes whole to the first of two openers in one room step, and to nobody else that half hour", async () => {
        const deepScene = await openDeep({ sites: [cache] });
        const ada = deepScene.join("ada", 0, 0);
        const bo = deepScene.join("bo", 0, 0);
        standAt(deepScene, ada.character, cache);
        standAt(deepScene, bo.character, cache);
        clearPack(deepScene, ada.character);
        expect(isChestOffered(deepScene.world, ada.character, cache.id)).toBe(
            true,
        );
        const pressedAt = readUnixSeconds(deepScene.world);
        press(deepScene, ada.character, cache);
        press(deepScene, bo.character, cache);
        deepScene.step(1 / 60);
        const answers = readHeldEvents(deepScene.world, ChestAnsweredEvent);
        const paid = answers.filter((answer) => answer.stacks.length > 0);
        const refused = answers.filter(
            (answer) => answer.refusal === ChestRefusal.CacheTaken,
        );
        expect([paid.length, refused.length]).toEqual([1, 1]);
        const prize = readCachePrize(deepScene, cache);
        expect(paid[0]?.stacks).toEqual(prize);
        //  Its sum is 120 to 160, or three times that.
        const embers = prize[0]?.count ?? 0;
        expect(prize[0]?.item).toBe(Material.Ember);
        expect(
            (embers >= 120 && embers <= 160) ||
                (embers >= 360 && embers <= 480),
        ).toBe(true);
        for (const { item, count } of prize) {
            expect(countItem(ada.character, item)).toBe(count);
            expect(countItem(bo.character, item)).toBe(0);
        }
        //  One claim toward the zone's earned looks, on the taker alone.
        expect(ada.player.get(CacheClaimsTrait)?.count).toBe(1);
        expect(bo.player.has(CacheClaimsTrait)).toBe(false);
        expect(readPlayerCounts(ada.player).cachesTaken).toBe(1);
        expect(readPlayerCounts(bo.player).cachesTaken).toBe(0);
        const takenAt = readCacheTakenAt(deepScene.world);
        expect(takenAt).toBeGreaterThanOrEqual(pressedAt);
        expect(takenAt).toBeLessThanOrEqual(readUnixSeconds(deepScene.world));
        expect(isChestOffered(deepScene.world, bo.character, cache.id)).toBe(
            false,
        );
    });

    it("refuses a full pack and leaves the same prize: a refused claim never rolls again", async () => {
        const deepScene = await openDeep({ sites: [cache] });
        const ada = deepScene.join("ada", 0, 0);
        const writer = requireAuthority(deepScene.world);
        while (
            addItem(writer, ada.character, {
                item: Material.Ore,
                count: 999,
            }) > 0
        );
        clearPack(deepScene, ada.character);
        standAt(deepScene, ada.character, cache);
        press(deepScene, ada.character, cache);
        deepScene.step(1 / 60);
        expect(
            readHeldEvents(deepScene.world, ChestAnsweredEvent).at(-1),
        ).toMatchObject({ refusal: ChestRefusal.BagFull });
        const prize = readCachePrize(deepScene, cache);
        expect(isChestOffered(deepScene.world, ada.character, cache.id)).toBe(
            true,
        );
        removeItem(writer, ada.character, {
            item: Material.Ore,
            count: countItem(ada.character, Material.Ore),
        });
        press(deepScene, ada.character, cache);
        deepScene.step(1 / 60);
        expect(
            readHeldEvents(deepScene.world, ChestAnsweredEvent).at(-1),
        ).toMatchObject({ refusal: "", stacks: prize });
        expect(readCachePrize(deepScene, cache)).toEqual(prize);
    });

    it("stands again for anyone at the next half hour", async () => {
        const deepScene = await openDeep({ sites: [cache] });
        const ada = deepScene.join("ada", 0, 0);
        clearPack(deepScene, ada.character);
        standAt(deepScene, ada.character, cache);
        press(deepScene, ada.character, cache);
        deepScene.step(1 / 60);
        expect(isChestOffered(deepScene.world, ada.character, cache.id)).toBe(
            false,
        );
        setUnixSeconds(
            readWritableWorld(deepScene.world),
            readNextCacheSeconds(start),
        );
        deepScene.step(0.1);
        expect(isChestOffered(deepScene.world, ada.character, cache.id)).toBe(
            true,
        );
    });
});

describe("the cache's opener whose home is packed", () => {
    /** A level-7 home's group has opened depth 3's kit. */
    const level = 7;

    /** What seed 1 pays an opener at depth 3 and level 7: depth 1 pays
     *  wood and hot rounds on the same seed. */
    const depthThree = [
        { item: Material.Ember, count: 435 },
        { item: "rifle-heart-charcoal-rounds", count: 6 },
        //  6 heartwood before the heartwood's unit.
        { item: Material.Heartwood, count: 48 },
    ];

    /** Opens the cache as `character` on seed 1, and answers what it
     *  paid. */
    function openOnSeedOne(deepScene: DeepScene, character: Entity) {
        clearPack(deepScene, character);
        const holder = findLandmarkRecord(deepScene.world, cache.id);
        const record = holder?.get(LandmarkTrait);
        if (!holder || !record) throw new Error("no cache record");
        setTrait(requireAuthority(deepScene.world), holder, LandmarkTrait, {
            ...structuredClone(record),
            windowSeconds: readCacheWindowStart(
                readUnixSeconds(deepScene.world),
            ),
            seed: 1,
        });
        standAt(deepScene, character, cache);
        press(deepScene, character, cache);
        deepScene.step(1 / readTickRate(deepScene.world));
        return readHeldEvents(deepScene.world, ChestAnsweredEvent).at(-1);
    }

    it("pays a player whose home was packed by hand at the home's depth", async () => {
        const deepScene = await openDeep({ sites: [cache] });
        const home = deepScene.plant(-40, 40, "ada", { level, isLit: false });
        const group = readTestGroup(home);
        const ada = deepScene.join("ada", -30, -30);
        writeCommand(requireAuthority(deepScene.world), ada.player, {
            command: lanterns.commands.pack,
            payload: {},
        });
        deepScene.step(1 / readTickRate(deepScene.world));
        expect(home.isAlive()).toBe(false);
        expect(findPackedLantern(deepScene.world, group)).not.toBeNull();
        expect(openOnSeedOne(deepScene, ada.character)?.stacks).toEqual(
            depthThree,
        );
        expect(countItem(ada.character, Material.Heartwood)).toBe(48);
    });

    it("pays a player whose dry home the room packed at the home's depth", async () => {
        const deepScene = await openDeep({ sites: [cache] });
        const home = deepScene.plant(-40, 40, "ada", { level, isLit: false });
        const group = readTestGroup(home);
        //  Nobody of its group is in the world, so the room packs it.
        deepScene.step(3);
        expect(home.isAlive()).toBe(false);
        expect(findPackedLantern(deepScene.world, group)).not.toBeNull();
        const ada = deepScene.join("ada", -30, -30);
        expect(openOnSeedOne(deepScene, ada.character)?.stacks).toEqual(
            depthThree,
        );
        expect(countItem(ada.character, Material.Heartwood)).toBe(48);
    });

    it("pays a solo player who left their own group at the depth of the home that waits for them", async () => {
        const deepScene = await openDeep({ sites: [cache] });
        const home = deepScene.plant(-40, 40, "ada", { level });
        const group = readTestGroup(home);
        const ada = deepScene.join("ada", -30, -30);
        writeCommand(requireAuthority(deepScene.world), ada.player, {
            command: groups.commands.leave,
            payload: {},
        });
        deepScene.step(1 / readTickRate(deepScene.world));
        //  The home waits packed for Ada, and no group lists her.
        expect(group.get(GroupTrait)?.members).toEqual([]);
        expect(findPackedLantern(deepScene.world, group)).not.toBeNull();
        expect(openOnSeedOne(deepScene, ada.character)?.stacks).toEqual(
            depthThree,
        );
        expect(countItem(ada.character, Material.Heartwood)).toBe(48);
        expect(countItem(ada.character, Material.Wood)).toBe(0);
    });
});
