import { registerMaps } from "@spawnite/engine";
import {
    defineGame,
    defineRoom,
    definePhysics,
    OutOfWorldEffect,
} from "@spawnite/engine/core";
import { characters } from "@spawnite/engine/characters";
import { cameras } from "@spawnite/engine/cameras";
import { MarketIslander } from "./market/controls/MarketIslander";
import { islandSettings } from "./records/save";
import { marketSaves } from "./market/records";
import { markets } from "./market/markets";

registerMaps(import.meta.glob("./maps/*.json"));

export const game = defineGame({
    stylizedWater: true,
    name: "juice-island",
    start: "island",
    room: defineRoom({ play: "own", noun: "island" }),
    physics: definePhysics({ killBelowHeight: -3 }),
    worlds: {
        playerWorlds: "private",
        trialWorlds: true,
        automaticWorlds: true,
        settings: islandSettings,
    },
    // A place on the old island can be dry land beyond the market fence.
    saves: { position: false },
    worldSaves: marketSaves,
    plugins: [
        cameras(),
        characters({
            view: MarketIslander,
            autoSpawn: true,
            touch: false,
            keys: { jump: [], crouch: [] },
            jumpMaxCount: 0,
            diagonalGraceSeconds: 0,
            collidesWithCharacters: false,
            outOfWorld: OutOfWorldEffect.Respawn,
        }),
        markets,
    ],
});
