// @vitest-environment node
import {
    createGameWorld,
    declaredOwners,
    defineGame,
    defineSave,
    defineTrait,
    findEntityByPersistentId,
    requireAuthority,
    SaveHost,
} from "@spawnite/engine/core";
import {
    readEachSaveRecords,
    writeEachSaveRecords,
} from "@spawnite/engine/testing";
import { expect, it, onTestFinished } from "vitest";
import { game } from "../src/game";
import {
    countPlayerOutcome,
    readPlayerCounts,
} from "../src/board/playerCounts";
import { createPlayerSaveFixture } from "./night/saveFixture";
import { openWorldRecord } from "./world/worldRecord";

//  Each part's own save is tested beside its code; this is the list a room
//  keeps across them.
it("keeps the player's stats, wallet and lessons game-wide, the bag, what is worn, the loaded rounds, the night's rewards, the stash, the purse, the combat mark and the cache's claims in the player's record in each world, and the world's saves in a world's record", () => {
    expect(game.saves).toEqual({});
    expect(
        declaredOwners(game, { host: SaveHost.Room, holdsWorld: true }).map(
            ({ key, record }) => `${record}:${key}`,
        ),
    ).toEqual([
        "player:engine.stats",
        "player:engine.wallet",
        "player:engine.equipped",
        "player:kits.characters.respawnPoint",
        "player:kits.resources.amounts",
        //  The lessons the player was taught, in every world.
        "player:kits.lessons.seen",
        "player-world:engine.position",
        "player-world:engine.health",
        //  The bag and what is worn, so a world's goods stay in it.
        "player-world:kits.inventory.bag",
        //  The craft queue, in the bag's record, so its inputs and the bag
        //  they left are saved at one tick.
        "player-world:kits.lanterns.craftQueue",
        //  The stash, one per player in each world.
        "player-world:kits.gathering.stash",
        "player-world:kits.gathering.purse",
        "player-world:kits.gathering.bagUnits",
        //  The levels whose drop the night paid, and what the bag had no
        //  room for.
        "player-world:kits.night.rewards",
        //  The player's helped nights and Pine wins in this world.
        "player-world:kits.night.counts",
        //  When the player's next free valley respawn is ready, per world.
        "player-world:kits.deep.freeRespawn",
        //  The knockout's wait, so a leave does not skip it.
        "player-world:kits.knockout-wait.wait",
        //  The player's claims of the PvP zone's cache, toward its looks.
        "player-world:kits.landmarks.cacheClaims",
        "player-world:kits.landmarks.siteDiscoveries",
        //  The rounds loaded into each gun, in the bag's record.
        "player-world:kits.arms.magazine",
        //  The combat mark, so leaving before it clears keeps it.
        "player-world:kits.pvp.mark",
        //  Kept only by a room that holds a world.
        "world:engine.levels",
        "world:kits.inventory.loot",
        "world:kits.inventory.storage",
        "world:kits.homes.sleepPass",
        "world:kits.gathering.day",
        //  The chunks on the ground, and the falls still in the air.
        "world:kits.gathering.chunks",
        //  The gathering nodes that are not whole, by their site.
        "world:kits.gathering.nodes",
        //  The night's ledger: what is owed to players away, and the nights
        //  in flight a restart settles.
        "world:kits.night.ledger",
        //  Help credited at a hold while the helper was away.
        "world:kits.night.owedNightHelp",
        //  The game's own, one record an entity.
        "world:game.lanterns",
        "world:game.packedLanterns",
        //  Each group's record, its level and members, and its roster on
        //  the room.
        "world:game.groups",
        "world:game.groupRosters",
        "world:game.lanternDeposits",
        "world:game.pieces",
        "world:game.buildAreas",
        "world:game.lanternPieces",
        "world:game.homeDoors",
        "world:game.homeChests",
        //  Each kiln's queue and its stamp, and what it made.
        "world:game.homeKilns",
        //  Each crafting table's orders, who placed them and what it made.
        "world:game.homeTables",
        //  A sleeping home's pieces and their return progress.
        "world:game.dormantHomes",
        //  Each dropped cargo bag, with its spot and expiry.
        "world:game.cargoBags",
        //  Each ember coal a Deep kill dropped, with its spot and expiry.
        "world:game.emberCoals",
        //  The PvP cache's record, each guardian's fall, and each clear's
        //  standing chest with its shares.
        "world:game.landmarks",
        "world:game.guardians",
        "world:game.clearChests",
        //  The Pine's bell: its rests, each ringer's wait, and a running
        //  event a restart settles.
        "world:game.pineBell",
    ]);
});

it("loads old player-world records with zero counts and restores earned counts", () => {
    const older = createPlayerSaveFixture({ kits: {} });
    expect(readPlayerCounts(older.player)).toEqual({
        nightsHelped: 0,
        cachesTaken: 0,
        pineWins: 0,
    });

    const writer = requireAuthority(older.world);
    countPlayerOutcome(writer, {
        player: older.player,
        outcome: "nightsHelped",
        count: 2,
    });
    countPlayerOutcome(writer, { player: older.player, outcome: "pineWins" });
    const restored = createPlayerSaveFixture(older.read());
    expect(readPlayerCounts(restored.player)).toEqual({
        nightsHelped: 2,
        cachesTaken: 0,
        pineWins: 1,
    });
});

it("loads a world's old home fittings record without restoring an entity", () => {
    const legacyFittings = defineTrait("legacyHomeFittings", () => ({
        group: "",
        pieces: [] as string[],
    }));
    const legacyGame = defineGame({
        name: "Last Light legacy fittings",
        start: game.start,
        worlds: true,
        worldSaves: {
            homeFittings: defineSave({
                scopes: ["world"],
                each: legacyFittings,
                version: 1,
            }),
        },
    });
    const fitting = {
        prefab: "homeFittings",
        parts: { "game.homeFittings": { group: "g1", pieces: ["watch-lens"] } },
    };
    const saved = {
        each: writeEachSaveRecords(legacyGame, { records: { "1": fitting } }),
    };

    const world = createGameWorld(game);
    onTestFinished(() => world.destroy());
    const record = openWorldRecord(world, saved);

    expect(findEntityByPersistentId(world, "1")).toBeNull();
    expect(readEachSaveRecords(record.read().each)["1"]).toEqual(fitting);
});

//  A room measures each record's versions apart, as the save worker stores
//  them with the guard each moved key leaves, and refuses a record past the
//  worker's cap. The moved keys' guards are read only off the schema's
//  internal entry, which a game reaches in no file.
//  ponytail: parked until a testing read sizes a record against the cap.
it.todo(
    "keeps each record's versions room for one more owner under the save worker's cap, as a room measures them",
);
