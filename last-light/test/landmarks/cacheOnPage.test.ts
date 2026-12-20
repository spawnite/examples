// @vitest-environment node
import { afterEach, expect, it } from "vitest";
import { readUnixSeconds, setTrait, type World } from "@spawnite/engine/core";
import { defineGame } from "@spawnite/engine";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test runs a room, as the room's testing entry serves it
import { startTestRoom, type TestRoom } from "@spawnite/room/testing";
import { game } from "../../src/game";
import { isCacheTaken, readCacheTakenAt } from "../../src/landmarks/cache";
import { findLandmarkChest } from "../../src/landmarks/chest";
import { landmarks } from "../../src/landmarks/landmarks.plugin";
import { findLandmarkRecord, LandmarkTrait } from "../../src/landmarks/record";
import { pvpCache, type PvpCacheSite } from "../../src/landmarks/sites";

//  The PvP zone's cache on real pages: a take in the room reaches every
//  page, one that joins after it included, so its mark hides and its
//  notice counts to the next half hour there too.

let room: TestRoom | undefined;
afterEach(async () => {
    await room?.close();
    room = undefined;
});

/** The cache beside the test room's spawn, inside its small map. */
const cache: PvpCacheSite = { ...pvpCache, middle: { x: 20, z: 20 } };

const cacheGame = defineGame({
    name: game.name,
    start: game.start,
    plugins: game.plugins.map((plugin) =>
        plugin.name === "landmarks" ? landmarks({ sites: [cache] }) : plugin,
    ),
});

it("carries the cache's take to a page that holds it and to one that joins after", async () => {
    room = await startTestRoom({ game: cacheGame });
    const opened = room;
    const ada = await opened.joinPage({ name: "Ada" });
    await opened.playUntil(
        () => findLandmarkChest(opened.world, cache.id) !== null,
    );
    expect(readCacheTakenAt(ada.world)).toBe(-1);
    let takenAt = -1;
    await opened.runAuthoritativeSystem((step) => {
        const record = findLandmarkRecord(step.world, cache.id);
        if (!record) throw new Error("The room has no cache record.");
        takenAt = readUnixSeconds(step);
        setTrait(step, record, LandmarkTrait, {
            id: cache.id,
            openings: [{ player: "someone", atSeconds: takenAt }],
            windowSeconds: -1,
            seed: 0,
        });
    });
    //  The stream carries the second to a ten-thousandth.
    const isTakenOn = (world: World) =>
        Math.abs(readCacheTakenAt(world) - takenAt) < 0.01;
    await opened.playUntil(() => isTakenOn(ada.world));
    expect(isCacheTaken(readCacheTakenAt(ada.world), takenAt + 1)).toBe(true);
    const bea = await opened.joinPage({ name: "Bea" });
    await opened.playUntil(() => isTakenOn(bea.world));
}, 60_000);
