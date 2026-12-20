// @vitest-environment node
import { afterEach, expect, it, onTestFinished } from "vitest";
import {
    addOrSetTrait,
    createGameWorld,
    createHeadlessGame,
    createQuery,
    createSaveSession,
    defineGame,
    dealDamage,
    destroy,
    definePrefab,
    defineTrait,
    InteractTrait,
    box,
    readEach,
    requireAuthority,
    setTrait,
    spawn,
    stepSeconds,
    TransformTrait,
    HealthTrait,
    type Entity,
    type World,
    type HeadlessGame,
} from "@spawnite/engine/core";
import { LandmarkGuardTrait } from "../../src/deep/traits";
import { countItem } from "@spawnite/engine/inventory";
import {
    addPlayer,
    pressInteract,
    readWritableWorld,
    setUnixSeconds,
    spawnBareCharacter,
    writeEachSaveRecords,
} from "@spawnite/engine/testing";
import { SaveRecordPart } from "@spawnite/schema";
import { HealItem } from "../../src/deep/heals";
import { Material } from "../../src/gathering/resources";
import { game } from "../../src/game";
import { openWorldRecord } from "../world/worldRecord";
import {
    clearChestSave,
    CacheClaimsTrait,
    campChestPrefab,
    CampChestTrait,
    findCampChest,
    findLandmarkChest,
    LandmarkChestTrait,
    landmarkChestPrefab,
} from "../../src/landmarks/chest";
import {
    ChestRefusal,
    judgeCacheOpening,
    findLandmarkRecord,
    LandmarkTrait,
    landmarkSave,
} from "../../src/landmarks/record";
import {
    readCacheTakenAt,
    readCacheWindowStart,
} from "../../src/landmarks/cache";
import {
    GuardianRecordTrait,
    guardianSave,
} from "../../src/landmarks/guardian";
import { readGuardianReturnSeconds } from "../../src/landmarks/guardianRule";
import { landmarks } from "../../src/landmarks/landmarks.plugin";
import {
    bandOneFort,
    burntCamps,
    placeInYard,
    pvpCache,
    sulfurWorkings,
    watchpost,
    type LandmarkSite,
} from "../../src/landmarks/sites";

//  A restart restores the cache's record once, who took it this half hour
//  and its seed, keeps a clear's chest with its shares, and drops each
//  daily chest an older save brought back.

/** A floor for a body to stand on by a chest, in a world with no land. */
const chestFloor = definePrefab("landmarkSaveFloor", {
    collider: { shape: box({ size: [40, 1, 40] }) },
});

const start = 1_800_000_000;
const games: HeadlessGame[] = [];
afterEach(() => {
    for (const each of games.splice(0)) each.world.destroy();
});

/** A world of the game at `nowSeconds` with `world` loaded as its
 *  record, and a read of its record as a checkpoint takes it. */
async function openWorld(
    nowSeconds: number,
    world: unknown = null,
    opened: typeof game = game,
) {
    const room = await createHeadlessGame({
        scene: () => undefined,
        game: opened,
    });
    games.push(room);
    setUnixSeconds(room.world, nowSeconds);
    const record = openWorldRecord(room.world, world);
    return { ...room, leave: () => record.read() };
}

const guardQuery = createQuery(LandmarkGuardTrait, HealthTrait);

function readCachePack(world: World) {
    const standing = new Map<number, Entity>();
    readEach(world, guardQuery, ([guard, health], entity) => {
        if (guard.site === pvpCache.id && health.current > 0)
            standing.set(guard.slot, entity);
    });
    return standing;
}

it("restores only the cache guards that still stood in the saved half hour", async () => {
    const siteGame = gameOfSites([nearCache]);
    const first = await openWorld(start, null, siteGame);
    stepSeconds(first, 1);
    const guard = readCachePack(first.world).get(0);
    expect(readCachePack(first.world).size).toBe(5);
    if (!guard) throw new Error("no cache guard");
    dealDamage(requireAuthority(first.world), guard, { amount: 10_000 });
    stepSeconds(first, 0.6);

    const restarted = await openWorld(start + 15, first.leave(), siteGame);
    stepSeconds(restarted, 1);
    expect(
        [...readCachePack(restarted.world).keys()].sort((a, b) => a - b),
    ).toEqual([1, 2, 3, 4]);
});

it("keeps one copy of the cache's record, its seed among it, through a restart, and stands no fort's chest", async () => {
    const first = await openWorld(start);
    stepSeconds(first, 0.1);
    expect(findLandmarkChest(first.world, watchpost.id)).toBeNull();
    const holder = findLandmarkRecord(first.world, pvpCache.id);
    if (!holder) throw new Error("the world has no cache record");
    const record = {
        id: pvpCache.id,
        openings: [{ player: "ada", atSeconds: start - 60 }],
        windowSeconds: start - 600,
        seed: 123_456,
        cacheGuardFalls: [],
    };
    const writer = requireAuthority(first.world);
    setTrait(writer, holder, LandmarkTrait, record);
    // A save taken in the gap before a removed prop is replaced still keeps its prize.
    const prop = findLandmarkChest(first.world, pvpCache.id);
    if (!prop) throw new Error("the world stood no cache");
    destroy(writer, prop);
    const saved = first.leave();
    expect(JSON.stringify(saved)).toContain("game.landmarks");

    const next = await openWorld(start + 300, saved);
    stepSeconds(next, 0.1);
    expect(findLandmarkChest(next.world, pvpCache.id)).not.toBeNull();
    const again = findLandmarkRecord(next.world, pvpCache.id);
    expect(again?.get(LandmarkTrait)).toEqual(record);

    //  A second restart keeps one chest a site, never two.
    const third = await openWorld(start + 400, next.leave());
    stepSeconds(third, 0.1);
    let chests = 0;
    readEach(third.world, createQuery(LandmarkTrait), () => {
        chests++;
    });
    //  The cache's alone.
    expect(chests).toBe(1);
});

it("stands a chest a restart brought back from an old spot at its landmark's spot", async () => {
    const old = placeInYard(pvpCache, { right: -3, ahead: -3.4 });
    const record = {
        id: pvpCache.id,
        openings: [{ player: "ada", atSeconds: start + 20 }],
        windowSeconds: start,
        seed: 42,
        cacheGuardFalls: [start + 10],
    };
    const next = await openWorld(start + 60, {
        each: writeEachSaveRecords(game, {
            records: {
                "1": {
                    prefab: "landmarkChest",
                    pose: [old.x, 0, old.z, 0, 0, 0, 1, 1, 1, 1],
                    parts: { "game.landmarks": record },
                },
            },
        }),
    });
    const oldProp = findLandmarkChest(next.world, pvpCache.id);
    expect(oldProp?.get(TransformTrait)?.position.x).toBeCloseTo(old.x, 2);
    expect(oldProp?.get(TransformTrait)?.position.z).toBeCloseTo(old.z, 2);
    stepSeconds(next, 0.1);
    const spot = placeInYard(pvpCache, pvpCache.chest);
    const at = findLandmarkChest(next.world, pvpCache.id)?.get(
        TransformTrait,
    )?.position;
    expect(at?.x).toBeCloseTo(spot.x, 2);
    expect(at?.z).toBeCloseTo(spot.z, 2);
    expect(oldProp?.isAlive()).toBe(false);
    const holder = findLandmarkRecord(next.world, pvpCache.id);
    expect(holder?.get(LandmarkTrait)).toEqual(record);
    expect(holder?.has(TransformTrait)).toBe(false);
    expect(
        next.world.query(createQuery(LandmarkChestTrait, InteractTrait)).length,
    ).toBe(1);
    expect(next.world.query(createQuery(LandmarkTrait)).length).toBe(1);
});

it("drops a version-1 record's rolls, keeping who opened the chest", () => {
    const migrate = landmarkSave.migrations?.[2];
    if (!migrate) throw new Error("No step to version 2.");
    const openings = [{ player: "ada", atSeconds: start - 60 }];
    expect(
        migrate({
            id: watchpost.id,
            openings,
            rolls: [
                {
                    group: "g1",
                    atSeconds: start - 60,
                    loot: { item: "revolver-charcoal-rounds", count: 24 },
                },
            ],
        }),
    ).toEqual({ id: watchpost.id, openings });
});

it("keeps who took the cache through a restart, so it never pays twice", async () => {
    const first = await openWorld(start);
    stepSeconds(first, 0.1);
    const cacheRecord = findLandmarkRecord(first.world, pvpCache.id);
    if (!cacheRecord) throw new Error("the world has no cache record");
    const taken = {
        id: pvpCache.id,
        openings: [{ player: "bo", atSeconds: start + 10 }],
        windowSeconds: -1,
        seed: 0,
        cacheGuardFalls: [],
    };
    setTrait(requireAuthority(first.world), cacheRecord, LandmarkTrait, taken);
    //  Inside the same half hour, a new room.
    const next = await openWorld(start + 600, first.leave());
    stepSeconds(next, 0.1);
    expect(
        findLandmarkRecord(next.world, pvpCache.id)?.get(LandmarkTrait),
    ).toEqual(taken);
    stepSeconds(next, 0.6);
    expect(readCachePack(next.world).size).toBe(0);
    //  Every page reads the cache as taken from the record the room kept.
    expect(readCacheTakenAt(next.world)).toBe(start + 10);
    //  And the rule refuses a new opener this half hour on that record.
    const kept = findLandmarkRecord(next.world, pvpCache.id)?.get(
        LandmarkTrait,
    );
    if (!kept) throw new Error("the cache's record did not come back");
    expect(
        judgeCacheOpening(kept, { player: "cy", nowSeconds: start + 600 }),
    ).toMatchObject({ refusal: ChestRefusal.CacheTaken });
});

it("drops a fort's and a working's daily chest a world saved before the daily lock went, entity and row", async () => {
    const first = await openWorld(start);
    stepSeconds(first, 0.1);
    const [working] = sulfurWorkings;
    const daily = [
        { site: watchpost, chest: watchpost.chest },
        { site: working, chest: { right: 5.6, ahead: 2.2 } },
    ];
    //  The rows an earlier build saved, written as that build stood them.
    for (const { site, chest } of daily) {
        expect(findLandmarkChest(first.world, site.id)).toBeNull();
        const at = placeInYard(site, chest);
        spawn(requireAuthority(first.world), landmarkChestPrefab, {
            position: [at.x, 0, at.z],
            traits: [
                LandmarkTrait({
                    id: site.id,
                    openings: [{ player: "ada", atSeconds: start - 60 }],
                    windowSeconds: -1,
                    seed: 0,
                }),
                LandmarkChestTrait({ site: site.id }),
            ],
        });
    }
    //  The rows come back with the world, before any step.
    const next = await openWorld(start + 300, first.leave());
    for (const { site } of daily)
        expect(findLandmarkChest(next.world, site.id)).not.toBeNull();
    stepSeconds(next, 0.1);
    for (const { site } of daily)
        expect(findLandmarkChest(next.world, site.id)).toBeNull();
    //  And the next save holds no row of them.
    const third = await openWorld(start + 400, next.leave());
    for (const { site } of daily)
        expect(findLandmarkChest(third.world, site.id)).toBeNull();
});

it("keeps a fort's chest through a restart, its credited, its taken shares and its seed, so no share earned is lost", async () => {
    const first = await openWorld(start);
    stepSeconds(first, 0.1);
    const fort = bandOneFort;
    const at = placeInYard(fort, fort.chest);
    const chest = {
        site: fort.id,
        credited: ["ada", "bo"],
        opened: ["ada"],
        seed: 4_242,
    };
    spawn(requireAuthority(first.world), {
        traits: [
            GuardianRecordTrait({
                site: fort.id,
                fellAtSeconds: start,
                clearedGroups: [],
            }),
        ],
    });
    //  Where an earlier build of the yard stood it.
    spawn(requireAuthority(first.world), campChestPrefab, {
        position: [at.x + 6, 0, at.z - 4],
        traits: [CampChestTrait(chest), LandmarkChestTrait({ site: fort.id })],
    });
    const next = await openWorld(start + 60, first.leave());
    stepSeconds(next, 0.1);
    const kept = findCampChest(next.world, fort.id);
    expect(kept?.get(CampChestTrait)).toEqual(chest);
    //  It names its landmark again, so its press and its look find it.
    expect(kept?.get(LandmarkChestTrait)?.site).toBe(fort.id);
    //  At its site's spot now, where its share is read.
    const position = kept?.get(TransformTrait)?.position;
    expect(position?.x).toBeCloseTo(at.x, 2);
    expect(position?.z).toBeCloseTo(at.z, 2);
});

it("drops a camp's chest a restart brought back, since its guards stand again and its clear is over", async () => {
    const first = await openWorld(start);
    stepSeconds(first, 0.1);
    const [camp] = burntCamps;
    const at = placeInYard(camp, camp.chest);
    spawn(requireAuthority(first.world), campChestPrefab, {
        position: [at.x, 0, at.z],
        traits: [
            CampChestTrait({
                site: camp.id,
                credited: ["ada"],
                opened: [],
                seed: 7,
            }),
            LandmarkChestTrait({ site: camp.id }),
        ],
    });
    const next = await openWorld(start + 60, first.leave());
    stepSeconds(next, 0.1);
    expect(findCampChest(next.world, camp.id)).toBeNull();
});

//  A fort moved inside the reach a world with no land holds a body in.
const fort = { ...bandOneFort, middle: { x: 25, z: 25 } };
const nearCache = { ...pvpCache, middle: { x: 25, z: -25 } };

/** The game with `sites` for its landmarks, keeping their saves. */
function gameOfSites(sites: LandmarkSite[]) {
    return defineGame({
        name: game.name,
        start: game.start,
        worlds: true,
        plugins: game.plugins.map((plugin) =>
            plugin.name === "landmarks" ? landmarks({ sites }) : plugin,
        ),
        worldSaves: {
            landmarks: landmarkSave,
            guardians: guardianSave,
            clearChests: clearChestSave,
        },
    });
}
const fortGame = gameOfSites([fort]);

/** Seconds from the fort's fall to its guardian's return. */
const fortReturn = readGuardianReturnSeconds(fort.band);

/** Stands the fort's fall in `room`: its guardian's record at `start` and
 *  a chest for Ada and Bo. */
function standFortFall(room: { world: HeadlessGame["world"] }) {
    const at = placeInYard(fort, fort.chest);
    spawn(requireAuthority(room.world), {
        traits: [
            GuardianRecordTrait({
                site: fort.id,
                fellAtSeconds: start,
                clearedGroups: [],
            }),
        ],
    });
    return spawn(requireAuthority(room.world), campChestPrefab, {
        position: [at.x, 0, at.z],
        traits: [
            CampChestTrait({
                site: fort.id,
                credited: ["ada", "bo"],
                opened: [],
                seed: 4_242,
            }),
            LandmarkChestTrait({ site: fort.id }),
        ],
    });
}

/** A character of `name` standing `side` metres from `at`, on a floor. */
function standBy(
    room: { world: HeadlessGame["world"] },
    name: string,
    at: { x: number; z: number },
    ground: number,
    side: number,
) {
    const world = readWritableWorld(room.world);
    spawn(requireAuthority(room.world), chestFloor, {
        position: [at.x, ground - 0.5, at.z],
    });
    const character = spawnBareCharacter(world, {
        position: { x: at.x + side, y: ground + 0.1, z: at.z },
        facing: 0,
        health: { current: 100, maximum: 100 },
    });
    addPlayer(world, { name, controlled: character });
    return character;
}

it("keeps a fort's chest past its guardian's due return while nobody near stands the guardian", async () => {
    const room = await openWorld(start, null, fortGame);
    stepSeconds(room, 0.1);
    standFortFall(room);
    setUnixSeconds(room.world, start + fortReturn - 1);
    stepSeconds(room, 0.6);
    expect(findCampChest(room.world, fort.id)).not.toBeNull();
    setUnixSeconds(room.world, start + fortReturn);
    stepSeconds(room, 0.6);
    //  It goes as the guardian stands again (`guardian.test.ts`).
    expect(findCampChest(room.world, fort.id)).not.toBeNull();
});

it("drops a fort's chest whose fall no record holds", async () => {
    const room = await openWorld(start, null, fortGame);
    stepSeconds(room, 0.1);
    const at = placeInYard(fort, fort.chest);
    spawn(requireAuthority(room.world), campChestPrefab, {
        position: [at.x, 0, at.z],
        traits: [
            CampChestTrait({
                site: fort.id,
                credited: ["ada"],
                opened: [],
                seed: 7,
            }),
            LandmarkChestTrait({ site: fort.id }),
        ],
    });
    stepSeconds(room, 0.6);
    expect(findCampChest(room.world, fort.id)).toBeNull();
});

it("keeps a fort's chest a restart brings back past its guardian's return, its guardian not yet stood", async () => {
    const first = await openWorld(start, null, fortGame);
    stepSeconds(first, 0.1);
    standFortFall(first);
    const saved = first.leave();
    const next = await openWorld(start + fortReturn + 1, null, fortGame);
    //  Past the first tick, so this step's guardians' pass does not run
    //  and the restore's own check is what takes the chest.
    stepSeconds(next, 0.1);
    openWorldRecord(next.world, saved);
    expect(findCampChest(next.world, fort.id)).not.toBeNull();
    stepSeconds(next, 1 / 60);
    expect(
        findCampChest(next.world, fort.id)?.get(LandmarkChestTrait)?.site,
    ).toBe(fort.id);
});

it("pays its share at a press past the guardian's due return, the guardian not yet stood", async () => {
    const room = await openWorld(start, null, fortGame);
    stepSeconds(room, 0.1);
    const chest = standFortFall(room);
    stepSeconds(room, 0.1);
    const at = placeInYard(fort, fort.chest);
    const ground = chest.get(TransformTrait)?.position.y ?? 0;
    const ada = standBy(room, "ada", at, ground, 1);
    stepSeconds(room, 1.1);
    setUnixSeconds(room.world, start + fortReturn);
    pressInteract(readWritableWorld(room.world), ada, chest, { clicked: true });
    stepSeconds(room, 1 / 60);
    expect(countItem(ada, Material.Ember)).toBeGreaterThan(0);
});

it("names a fort's chest a load brings back after the world's first step, and drops one that names no site", async () => {
    const first = await openWorld(start, null, fortGame);
    stepSeconds(first, 0.1);
    standFortFall(first);
    const at = placeInYard(fort, fort.chest);
    spawn(requireAuthority(first.world), campChestPrefab, {
        position: [at.x + 4, 0, at.z],
        traits: [
            CampChestTrait({
                site: "",
                credited: ["ada"],
                opened: [],
                seed: 7,
            }),
        ],
    });
    const saved = first.leave();
    const next = await openWorld(start + 60, null, fortGame);
    stepSeconds(next, 0.1);
    openWorldRecord(next.world, saved);
    stepSeconds(next, 1 / 60);
    expect(
        findCampChest(next.world, fort.id)?.get(LandmarkChestTrait)?.site,
    ).toBe(fort.id);
    expect(findCampChest(next.world, "")).toBeNull();
});

it("pays a restored fort chest's untaken share at its spot, once, and nothing to the player who took theirs", async () => {
    const first = await openWorld(start, null, fortGame);
    stepSeconds(first, 0.1);
    const at = placeInYard(fort, fort.chest);
    //  The fall the chest stands for, so its guardian stays down.
    spawn(requireAuthority(first.world), {
        traits: [
            GuardianRecordTrait({
                site: fort.id,
                fellAtSeconds: start,
                clearedGroups: [],
            }),
        ],
    });
    spawn(requireAuthority(first.world), campChestPrefab, {
        position: [at.x + 6, 0, at.z - 4],
        traits: [
            CampChestTrait({
                site: fort.id,
                credited: ["ada", "bo"],
                opened: ["ada"],
                seed: 4_242,
            }),
            LandmarkChestTrait({ site: fort.id }),
        ],
    });
    const next = await openWorld(start + 60, first.leave(), fortGame);
    stepSeconds(next, 0.1);
    const world = readWritableWorld(next.world);
    const chest = findCampChest(next.world, fort.id);
    if (!chest) throw new Error("the fort's chest did not come back");
    const ground = chest.get(TransformTrait)?.position.y ?? 0;
    spawn(requireAuthority(next.world), chestFloor, {
        position: [at.x, ground - 0.5, at.z],
    });
    const stand = (name: string, side: number) => {
        const character = spawnBareCharacter(world, {
            position: { x: at.x + side, y: ground + 0.1, z: at.z },
            facing: 0,
            health: { current: 100, maximum: 100 },
        });
        addPlayer(world, { name, controlled: character });
        return character;
    };
    const ada = stand("ada", 1);
    const bo = stand("bo", -1);
    //  The offers' pass, once a second.
    stepSeconds(next, 1.1);
    const press = (character: typeof ada) => {
        pressInteract(world, character, chest, { clicked: true });
        stepSeconds(next, 1 / 60);
    };
    press(ada);
    expect(countItem(ada, Material.Ember)).toBe(0);
    press(bo);
    expect(countItem(bo, Material.Ember)).toBe(24);
    expect(countItem(bo, HealItem.Bandage)).toBe(1);
    expect(chest.get(CampChestTrait)?.opened).toEqual(["ada", "bo"]);
    stepSeconds(next, 1.1);
    press(bo);
    expect(countItem(bo, Material.Ember)).toBe(24);
});

it("loads a cache record stored before its seed, keeping who took it, and reads it as having no window's seed", async () => {
    const stored = defineTrait("storedLandmarkV2", () => ({
        id: "",
        openings: [] as { player: string; atSeconds: number }[],
    }));
    const openings = [{ player: "ada", atSeconds: start + 10 }];
    const next = await openWorld(start + 60, {
        each: writeEachSaveRecords(game, {
            saves: { "game.landmarks": { version: 2, trait: stored } },
            records: {
                "1": {
                    prefab: "landmarkChest",
                    parts: { "game.landmarks": { id: pvpCache.id, openings } },
                },
            },
        }),
    });
    stepSeconds(next, 0.1);
    const kept = findLandmarkRecord(next.world, pvpCache.id)?.get(
        LandmarkTrait,
    );
    if (!kept) throw new Error("the cache's record did not come back");
    expect(kept).toEqual({
        id: pvpCache.id,
        openings,
        windowSeconds: -1,
        seed: 0,
        cacheGuardFalls: [],
    });
    //  Its half hour stays taken, and the next one's first claim draws a
    //  seed, since no window matches -1.
    expect(readCacheTakenAt(next.world)).toBe(start + 10);
    expect(
        judgeCacheOpening(kept, { player: "bo", nowSeconds: start + 60 }),
    ).toMatchObject({ refusal: ChestRefusal.CacheTaken });
    expect(
        judgeCacheOpening(kept, { player: "bo", nowSeconds: start + 3_600 }),
    ).toEqual({ refusal: ChestRefusal.CacheGuarded });
});

it("pays a press on a cache stored before its seed, at the next half hour, and writes its window and seed", async () => {
    const stored = defineTrait("storedLandmarkV2Press", () => ({
        id: "",
        openings: [] as { player: string; atSeconds: number }[],
    }));
    const siteGame = gameOfSites([nearCache]);
    const next = await openWorld(
        start + 3_600,
        {
            each: writeEachSaveRecords(siteGame, {
                saves: { "game.landmarks": { version: 2, trait: stored } },
                records: {
                    "1": {
                        prefab: "landmarkChest",
                        parts: {
                            "game.landmarks": {
                                id: nearCache.id,
                                openings: [
                                    { player: "ada", atSeconds: start + 10 },
                                ],
                            },
                        },
                    },
                },
            }),
        },
        siteGame,
    );
    stepSeconds(next, 0.1);
    const chest = findLandmarkChest(next.world, nearCache.id);
    if (!chest) throw new Error("the cache did not come back");
    const at = placeInYard(nearCache, nearCache.chest);
    const ground = chest.get(TransformTrait)?.position.y ?? 0;
    const bo = standBy(next, "bo", at, ground, 1);
    stepSeconds(next, 0.1);
    stepSeconds(next, 0.6);
    for (const guard of readCachePack(next.world).values())
        dealDamage(requireAuthority(next.world), guard, {
            amount: 10_000,
            source: bo,
        });
    stepSeconds(next, 0.1);
    pressInteract(readWritableWorld(next.world), bo, chest, { clicked: true });
    stepSeconds(next, 1 / 60);
    expect(countItem(bo, Material.Ember)).toBeGreaterThanOrEqual(120);
    const record = findLandmarkRecord(next.world, nearCache.id)?.get(
        LandmarkTrait,
    );
    expect(record?.windowSeconds).toBe(readCacheWindowStart(start + 3_600));
    expect(record?.seed).toBeGreaterThan(0);
    expect(record?.openings.at(-1)?.player).toBe("bo");
});

it("keeps a player's count of cache claims through a save and a load", () => {
    const open = (record: unknown) => {
        const world = createGameWorld(game);
        onTestFinished(() => world.destroy());
        const player = addPlayer(world, { name: "Ada" });
        const session = createSaveSession(world, {
            account: () => ({ id: "ada" }),
            record: SaveRecordPart.PlayerWorld,
        });
        session.load(record);
        session.attachPlayer(player, requireAuthority(world));
        return { world, player, session };
    };
    const first = open(null);
    addOrSetTrait(
        requireAuthority(first.world),
        first.player,
        CacheClaimsTrait,
        {
            count: 3,
        },
    );
    const read = first.session.read();
    if (!read?.ok) throw new Error("The save did not read.");
    const next = open(JSON.parse(JSON.stringify(read.record)));
    expect(next.player.get(CacheClaimsTrait)?.count).toBe(3);
});
