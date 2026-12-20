// @vitest-environment node
import { readFileSync } from "node:fs";
import { it } from "vitest";
import { testScenesInRoom } from "@spawnite/engine/testing";

//  The room's scene alone, in a file of its own: its glob is the first of
//  the game's files to load, on modules no other scene loaded first, as the
//  room loads it, so an import loop that crashes the room on start fails
//  here. room.test.tsx mounts every scene, so another scene's modules may
//  load before the room's there.
//  Only where the game has a room: `spawnite.template.room` here and
//  `spawnite.room` in a game created with `--room`, whose scene is Run.

const { spawnite } = JSON.parse(
    readFileSync(new URL("../../package.json", import.meta.url), "utf8"),
) as { spawnite?: { room?: unknown; template?: { room?: unknown } } };

if ((spawnite?.room ?? spawnite?.template?.room) !== undefined)
    testScenesInRoom(
        import.meta.glob("../../src/scenes/Run.tsx", { eager: true }),
    );
//  A file with no case fails the run, and a game played alone has no room.
else it.skip("mounts the room's scene alone, in a game with a room");
