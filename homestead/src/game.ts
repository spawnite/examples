import { controls, dragAndDrop, registerMaps } from "@spawnite/engine";
import { farmPadButtons } from "./farm/padLayout";
import { defineGame } from "@spawnite/engine/core";
import { farmWorldLayout } from "./farm/worldLayout";
import { cameras } from "@spawnite/engine/cameras";
import { characters } from "@spawnite/engine/characters";
import { behaviours } from "@spawnite/engine/behaviours";
import { inventory } from "@spawnite/engine/inventory";
import { stats } from "@spawnite/engine/stats";
import { cooldowns } from "@spawnite/engine/cooldowns";
import { machines } from "@spawnite/engine/machines";
import { npcs } from "@spawnite/engine/npcs";
import { orders } from "@spawnite/engine/orders";
import { weather } from "@spawnite/engine/weather";
//  The kit's block set and map objects, which homestead.json names,
//  declared before any map stands.
import {
    debris,
    gatherables,
    requestBoards,
    residences,
    sleeps,
    townsfolk,
    workshops,
} from "./kits/diorama-village";
import { farm } from "./farm/farm.plugin";
import { atOnceTurnRate, farmerSpeeds } from "./farm/farmer";
import { horses } from "./farm/horse.plugin";
import { walking } from "./farm/walk.plugin";
import { canMoveIn } from "./farm/houses";
import { villagerJob } from "./farm/villagerJobs";
import { debrisYields } from "./farm/gathering";
import { readSwingHits } from "./farm/forged";
import { rollMineReward } from "./farm/mineInside";
import {
    canPinRequest,
    farmRequests,
    requestSlots,
    requestWaitSeconds,
} from "./farm/requests";
import { lastHere } from "./farm/lastHere.plugin";
import { newFarm } from "./farm/newFarm";
import { FarmMapTrait } from "./farm/maps";
import { farmLand } from "./farm/save";
import { townDeposits, townDoor, townTrips } from "./farm/townDoor";
import { farmWorkshops } from "./farm/workshops";
import { CharacterView } from "./views/Characters";
import { room } from "./room";
import { town } from "./town/town.plugin";
import { breakingDummy } from "./farm/dummyBreaking";
import { farmCombat } from "./farm/combat";
import { fights } from "./farm/fights";
import { bench } from "./farm/benchWeapons";
import { dodgeShowing } from "./farm/dodgeShowing";
import { dummyTraining } from "./farm/dummyTraining";
import { postTraining } from "./farm/postTraining";
import { trades } from "./town/trade.plugin";

//  Every map file under src/maps, each by its file name, for the page and
//  spawnite simulate alike, which both load this module.
registerMaps(import.meta.glob("./maps/*.json"));

/** The engine's actions on the farm's keys, which the menu's Controls
 *  card draws too. */
export const farmKeys = {
    orbitLeft: ["KeyQ"],
    orbitRight: ["KeyE"],
    zoomIn: ["KeyZ", "WheelUp"],
    zoomOut: ["KeyX", "WheelDown"],
    interact: ["Space"],
    //  Shift dashes, so it locks no camera.
    cameraLock: [],
} as const;

/** The game: the farmer the player controls and the bag they carry, the
 *  diorama's camera, the weather, the village's people, the debris a
 *  player clears for wood and stone, the trees and boulders that regrow
 *  for more, the mill and the bakery that wood,
 *  stone and coins build, the board of the villagers' requests, the
 *  cottage a villager moves into at a reputation mark to run the farm,
 *  and the farm's rules. The coins and
 *  the bag keep in the player's record through the engine's wallet and
 *  bag saves, and the land in the world's through the farm's own.
 *  Luminati turns and zooms on Q and E and Z and X and talks on Space, so
 *  Space interacts and the character does not jump, as a farm's walk
 *  needs none. */
export const game = defineGame({
    stylizedWater: true,
    name: "homestead",
    start: "farm",
    //  Stardew Valley wakes the farmer on the map the day was saved on:
    //  the farm's maps reopen on the one the land's save names.
    resumeScene: ({ world }) => world.get(FarmMapTrait)?.map ?? null,
    room,
    plugins: [
        cameras(),
        characters({
            view: CharacterView,
            keys: { jump: [] },
            //  The farmer runs with no key held, and `walking` slows him.
            movement: { speed: farmerSpeeds.run, turnRate: atOnceTurnRate },
        }),
        behaviours(),
        stats(),
        cooldowns(),
        inventory(),
        machines(),
        npcs(),
        orders({ kinds: [villagerJob] }),
        //  The engine's interact sits on the pad's X, which gives way to the
        //  sword's swing there, so the farm's press takes A, Stardew
        //  Valley's action button on an Xbox pad (from memory). A is free:
        //  the farmer has no jump.
        //  A press plate is what the player clicks, so every plate's cap
        //  reads Click on a computer, and Space still presses it.
        controls({
            keys: farmKeys,
            gamepad: { interact: [farmPadButtons.interact] },
            interactKeyLabel: "Click",
        }),
        //  The engine's snow melts in 8 s; a farm's snowy afternoon lies
        //  white into the evening.
        weather({
            ground: { snowCover: { riseSeconds: 15, fallSeconds: 240 } },
        }),
        townsfolk,
        debris({ yields: debrisYields }),
        gatherables({ swingHits: readSwingHits, rollReward: rollMineReward }),
        workshops({ recipes: farmWorkshops }),
        requestBoards({
            requests: farmRequests,
            slots: requestSlots,
            waitSeconds: requestWaitSeconds,
            canPin: canPinRequest,
        }),
        residences({ canMoveIn }),
        sleeps(),
        farm(),
        horses(),
        walking(),
        newFarm(),
        townDoor(),
        lastHere(),
        town(),
        ...farmCombat(),
        bench(),
        postTraining(),
        breakingDummy(),
        dummyTraining(),
        dodgeShowing(),
        fights(),
        trades(),
        //  The trade window drags goods between the bag and the offer.
        dragAndDrop(),
    ],
    worldState: farmLand,
    playerState: townTrips,
    deposits: townDeposits,
    worldLayout: farmWorldLayout,
});
