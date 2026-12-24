import { registerMaps } from "@spawnite/engine";
import {
    defineGame,
    definePhysics,
    defineRoom,
    OutOfWorldEffect,
} from "@spawnite/engine/core";
import { cooldowns } from "@spawnite/engine/cooldowns";
import { machines } from "@spawnite/engine/machines";
import { behaviours } from "@spawnite/engine/behaviours";
import { cameras } from "@spawnite/engine/cameras";
import { characters } from "@spawnite/engine/characters";
import { npcs } from "@spawnite/engine/npcs";
import { orders } from "@spawnite/engine/orders";
import { stats } from "@spawnite/engine/stats";
import { tutorials } from "@spawnite/engine/tutorials";
import { buildingSaves } from "@spawnite/engine/building";
import { decoration, workingPlaces } from "./land/building";
import { carryingSaves } from "@spawnite/engine/carrying";
import { boatOrders, boatSaves } from "./dock/boat";
import { bottleBook, bottleBookSaves } from "./juice/bottleBook";
import { dockBoard, dockBoardSaves } from "./dock/dockBoard";
import { festival, festivalSaves } from "./dock/festival";
import { brand } from "./brand/brand";
import { brandSaves } from "./brand/brandRecord";
import { carry } from "./juice/carry";
import { toolRack } from "./workers/tools";
import {
    choreTutorials,
    islandIntroTutorial,
    lobbyIntroTutorial,
    plantTutorial,
    levelTutorials,
    spendTutorials,
    zoomTutorial,
    walkTutorial,
} from "./controls/tutorials";
import { chain } from "./juice/chain";
import {
    counterSaves,
    juicerySaves,
    pressSaves,
    socketSaves,
    treasurySaves,
} from "./juice/stations";
import { fallDepth } from "./juice/recipes";
import { helperSaves } from "./workers/helpers";
import { pavilionProject, pavilionSaves } from "./juice/pavilion";
import { contributionSaves, islandLogSaves } from "./records/islandRecord";
import { islandSkies, islandWeather, weatherSaves } from "./weather/weather";
import { standSaves, tastingStand } from "./juice/stand";
import { islandSettings, playerState } from "./records/save";
import { lobby } from "./lobby/lobby";
import { islanders } from "./systems/islanders";
import { workerOrders, workers } from "./workers/workers";
import { ownedLevel } from "./land/ownedLevel";
import { chores } from "./workers/chores";
import { playerIslanders } from "./workers/playerIslanders";
import { mangroveTrail, trailSaves } from "./trail/trail";
import { playtest } from "./devtools/playtest";
import { IslanderView } from "./views/IslanderView";

registerMaps(import.meta.glob("./maps/*.json"));

//  Every save stays where the engine keeps it: stats and coins game-wide,
//  and the island's own records in its world.
export const game = defineGame({
    name: "juice-island",
    start: "island",
    //  Play opens the player's own island: the place the player last
    //  played first, as a friend's island the player crews on, else the
    //  island the player owns, else one Play makes, a guest's a trial one.
    room: defineRoom({ play: "own", noun: "island" }),
    //  The sea: an islander who wades under it stands again at once, with
    //  no death, as an obby's return does.
    physics: definePhysics({ killBelowHeight: fallDepth }),
    worlds: {
        playerWorlds: "private",
        //  A guest's Play makes a trial island of their own, which signing
        //  in keeps, so a guest plays before any sign-in.
        trialWorlds: true,
        automaticWorlds: true,
        settings: islandSettings,
    },
    plugins: [
        cameras(),
        //  The game spawns each islander when its player is ready.
        characters({
            //  Each player's islander in the outfit its player wears.
            view: IslanderView,
            autoSpawn: false,
            outOfWorld: OutOfWorldEffect.Respawn,
            touch: false,
        }),
        stats(),
        cooldowns(),
        behaviours(),
        carry,
        islandSkies,
        islandWeather,
        chain,
        workers,
        ownedLevel,
        chores,
        playerIslanders,
        toolRack,
        lobby,
        boatOrders,
        pavilionProject,
        tastingStand,
        dockBoard,
        festival,
        brand,
        bottleBook,
        machines(),
        npcs(),
        orders({ kinds: Object.values(workerOrders) }),
        islanders,
        mangroveTrail,
        decoration,
        workingPlaces,
        tutorials({
            // Keep the goal legible while the hand singles out its target.
            dim: 0.28,
            saves: { progress: { perWorld: true } },
            list: [
                islandIntroTutorial,
                lobbyIntroTutorial,
                plantTutorial,
                walkTutorial,
                ...Object.values(choreTutorials),
                ...Object.values(spendTutorials),
                ...[...levelTutorials.values()].slice(1),
                zoomTutorial,
            ],
        }),
        playtest(),
    ],
    playerState,
    worldSaves: {
        ...buildingSaves,
        ...carryingSaves,
        sockets: socketSaves,
        presses: pressSaves,
        counter: counterSaves,
        treasury: treasurySaves,
        juicery: juicerySaves,
        helpers: helperSaves,
        log: islandLogSaves,
        contributions: contributionSaves,
        boat: boatSaves,
        bottleBook: bottleBookSaves,
        pavilion: pavilionSaves,
        dockBoard: dockBoardSaves,
        weather: weatherSaves,
        trail: trailSaves,
        festival: festivalSaves,
        brand: brandSaves,
        stand: standSaves,
    },
});
