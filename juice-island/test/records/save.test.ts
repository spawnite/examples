// @vitest-environment node
import { readFileSync } from "node:fs";
import { join as joinPath } from "node:path";
import {
    createGameWorld,
    createSaveSession,
    definePlugin,
    defineGame,
    defineSave,
    requireAuthority,
    SaveHost,
    versionsOf,
} from "@spawnite/engine/core";
import { z } from "@spawnite/schema";
import { addPlayer } from "@spawnite/engine/testing";
import { afterEach, expect, it } from "vitest";
import { game } from "../../src/tapGame";
import { readStamps } from "../../src/records/islandRecord";

//  The island's records written before the plot upgrade left the game:
//  a player's record with its waiting upgrades, and a world's with its
//  plots.

const worlds: ReturnType<typeof createGameWorld>[] = [];
afterEach(() => {
    for (const world of worlds.splice(0)) world.destroy();
});

const stamp = { world: "w-1", name: "Mango Cay", atSeconds: 10 };

function open(saved: unknown) {
    const world = createGameWorld(game);
    worlds.push(world);
    const session = createSaveSession(world, {
        game,
        host: SaveHost.Page,
        account: () => ({ id: "ada" }),
    });
    const loaded = session.load(saved);
    if (!loaded.ok) throw new Error(loaded.message);
    return { world, session };
}

it("drops a version 2 player record's waiting plot upgrades and keeps its stamps", () => {
    const { world, session } = open({
        game: {
            version: 2,
            state: {
                pending: [{ world: "w-1", plot: "3" }],
                stamps: [stamp],
            },
        },
    });
    const player = addPlayer(world, { name: "Ada" });
    session.attachPlayer(player, requireAuthority(world));

    expect(readStamps(player)).toEqual([stamp]);
    const read = session.read();
    if (!read?.ok) throw new Error("The record did not read.");
    const stored = JSON.parse(JSON.stringify(read.record)) as {
        game: unknown;
    };
    expect(stored.game).toEqual({ version: 3, state: { stamps: [stamp] } });
});

it("opens a world record that still holds a raised plot", () => {
    const saved: unknown = JSON.parse(
        readFileSync(
            joinPath(import.meta.dirname, "../fixtures/island-with-plots.json"),
            "utf8",
        ),
    );
    expect(() => open(saved)).not.toThrow();
});

it("keeps and reopens its page record with two more saves on by default", () => {
    //  Two world saves a release could turn on for every game, their keys
    //  near the 64 characters a key takes.
    const more = Array.from({ length: 2 }, (_, index) =>
        definePlugin(() => ({
            name: `default-save-from-a-release-${index}`,
            saves: {
                [`progressOfEveryWorldKept${index}`]: defineSave({
                    scopes: ["world"],
                    version: 1,
                    schema: z.object({}),
                    read: () => ({}),
                    restore: () => undefined,
                }),
            },
        }))(),
    );
    //  The room sets the rate, which the game's descriptor also names.
    const { tickRate: _rate, ...config } = game;
    const withMore = defineGame({
        ...config,
        plugins: [...game.plugins, ...more],
    });
    const world = createGameWorld(withMore);
    worlds.push(world);
    const session = createSaveSession(world, {
        game: withMore,
        host: SaveHost.Page,
        account: () => ({ id: "ada" }),
    });
    expect(session.load(null).ok).toBe(true);
    session.attachPlayer(
        addPlayer(world, { name: "Ada" }),
        requireAuthority(world),
    );
    const read = session.read();
    if (!read?.ok) throw new Error("The record did not read.");
    const record = JSON.parse(JSON.stringify(read.record)) as Parameters<
        typeof versionsOf
    >[0];
    //  Both saves a release turned on are kept beside the game's own. That
    //  the engine resolves versions past the old 1,024 bytes is
    //  packages/engine/test/gameplay/saves/namedSession.test.ts's.
    expect(Object.keys(versionsOf(record))).toEqual(
        expect.arrayContaining(
            [0, 1].map(
                (index) =>
                    `world:kits.default-save-from-a-release-${index}.progressOfEveryWorldKept${index}`,
            ),
        ),
    );
    const again = createGameWorld(withMore);
    worlds.push(again);
    const reopened = createSaveSession(again, {
        game: withMore,
        host: SaveHost.Page,
        account: () => ({ id: "ada" }),
    });
    expect(reopened.load(record).ok).toBe(true);
});
