import { registerMaps } from "@spawnite/engine";
import { behaviours } from "@spawnite/engine/behaviours";
import { cameras } from "@spawnite/engine/cameras";
import { characters } from "@spawnite/engine/characters";
import { cooldowns } from "@spawnite/engine/cooldowns";
import { defineGame, defineSave } from "@spawnite/engine/core";
import { machines } from "@spawnite/engine/machines";
import { matches } from "@spawnite/engine/matches";
import { z } from "@spawnite/schema";
import { kicks } from "./behaviours/kicks.plugin";
import { runs, readRunsWon, setRunsWon } from "./behaviours/runs.plugin";

//  Every map file under src/maps, each by its file name, for the page, the
//  room and spawnite simulate alike, which all load this module. `add_map`
//  writes a new map there.
registerMaps(import.meta.glob("./maps/*.json"));

/** The page and the room use the same plugins and player save. */
export const game = defineGame({
    stylizedWater: true,
    name: "example",
    start: "lobby",
    plugins: [
        cameras(),
        characters(),
        cooldowns(),
        behaviours(),
        machines(),
        matches(),
        kicks(),
        runs(),
    ],
    playerState: defineSave({
        scopes: ["player"],
        version: 1,
        schema: z.object({ runsWon: z.int().check(z.nonnegative()) }),
        read: ({ player }) => ({ runsWon: readRunsWon(player) }),
        restore: ({ writer, player }, saved) =>
            setRunsWon(writer, player, saved.runsWon),
    }),
});
