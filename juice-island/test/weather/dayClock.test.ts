// @vitest-environment node
import { findTimeOfDay, readTickRate } from "@spawnite/engine/core";
import {
    it,
    setUnixSeconds,
    setWorldRole,
    WorldRole,
} from "@spawnite/engine/testing";
import { expect } from "vitest";
import { islandDaySeconds } from "../../src/weather/dayClock";
import { game } from "../../src/tapGame";
import { IslandScene } from "../../src/scenes/TapIsland";

const { plugins, worldSaves } = game;
/** A moment on the wall clock, partway through an island day. */
const openedAt = 1_800_000_123;
/** How long the first room runs before it restarts. */
const runSeconds = 30;

it("opens a restarted room on the hour the island's day stood at", async ({
    createTestWorld,
    scene,
}) => {
    /** A room of the island opened at `unixSeconds`. */
    const openRoom = async (unixSeconds: number) => {
        const room = createTestWorld({ plugins, worldSaves });
        setWorldRole(room.world, WorldRole.Room);
        setUnixSeconds(room.world, unixSeconds);
        await scene(IslandScene, room.world);
        return room;
    };

    const first = await openRoom(openedAt);
    const openingHour = findTimeOfDay(first.world);
    first.step(runSeconds * readTickRate(first.world));
    const restarted = await openRoom(openedAt + runSeconds);

    expect(findTimeOfDay(restarted.world)).toBeCloseTo(
        findTimeOfDay(first.world) ?? Number.NaN,
        3,
    );
    //  The wall clock's hour, not one every load shares.
    expect(openingHour).toBeCloseTo(
        ((openedAt % islandDaySeconds) / islandDaySeconds) * 24,
        6,
    );
    //  Two mounts of the island, each laying its ground and baking its
    //  navmesh: about 3 s alone and 9 s under a loaded machine.
}, 30_000);
