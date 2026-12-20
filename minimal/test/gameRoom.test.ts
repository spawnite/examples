// @vitest-environment node
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { game } from "../src/game";

//  Created with --room, the manifest names the room's scene and the game
//  declares the room, which the seat Play takes needs; created without,
//  neither does.
it("declares its room exactly where its manifest names one", () => {
    const folder = fileURLToPath(new URL("..", import.meta.url));
    const manifest = JSON.parse(
        readFileSync(join(folder, "package.json"), "utf8"),
    ) as { spawnite?: { room?: unknown } };

    expect(game.room !== undefined).toBe(manifest.spawnite?.room !== undefined);
});
