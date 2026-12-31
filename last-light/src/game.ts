import { dormantHomeSave } from "./home/dormant";
import { packedLanternSave } from "./lantern/packed";
import { behaviours } from "@spawnite/engine/behaviours";
import { controls, defineGame, defineRoom } from "@spawnite/engine/core";
import { cameras } from "@spawnite/engine/cameras";
import { machines } from "@spawnite/engine/machines";
import { stats } from "@spawnite/engine/stats";
import { inventory } from "@spawnite/engine/inventory";
import { dragAndDrop } from "@spawnite/engine/dragAndDrop";
import { weapons } from "@spawnite/engine/weapons";
import { characters } from "@spawnite/engine/characters";
import { cooldowns } from "@spawnite/engine/cooldowns";
import { resources } from "@spawnite/engine/resources";
import { sprinting } from "@spawnite/engine/sprinting";
import { teams } from "@spawnite/engine/teams";
import { abilities } from "@spawnite/engine/abilities";
import { buildingSaves } from "@spawnite/engine/building";
import { registerMaps } from "@spawnite/engine";
import { lanterns } from "./lantern/lanterns.plugin";
import { groups } from "./group/groups.plugin";
import { pings } from "./map/pings.plugin";
import { KeeperView } from "./outfits/KeeperView";
import { outfits } from "./outfits/outfits.plugin";
import { border } from "./border/border.plugin";
import { signals } from "./map/signals.plugin";
import { homeBuilding } from "./home/kit";
import { homes } from "./home/home.plugin";
import { gathering } from "./gathering/gathering.plugin";
import { homeSaves } from "./home/save";
import { lanternSave } from "./lantern/save";
import { groupRosterSave, groupSave } from "./group/save";
import { lanternDepositSave } from "./night/setup";
import { night } from "./night/night.plugin";
import {
    guardianSlamBlow,
    heartSlamBlow,
    heavyClaw,
    homeThrowerBrand,
    commonBite,
    commonBiteDeep,
    pineBossSlam,
    pineThrowerBrand,
    throwerBrand,
} from "./night/claw";
import { arms } from "./weapons/arms.plugin";
//  The common Ashen's prefab, which every common spawns from, defined on
//  every page and room before a common mounts, ahead of the herd's lazy code.
import "./creatures/ashenPrefab";
import { playtest } from "./devtools/playtest.plugin";
import { quickUse } from "./quickUse/quickUse.plugin";
import { keeperSprint, keeperSprintRules } from "./movement/sprint";
import { keeperSpeeds } from "./movement/speeds";
import { keeperCapsule } from "./movement/keeperBody";
import { heardStepMetres } from "./sound/steps";
import { spawnRingRadius } from "./lantern/valley";
import { keeperPoseLevels } from "./woodsman/keeperPoseLevels";
import { deep } from "./deep/deep.plugin";
import { knockoutWait } from "./deep/knockoutWait.plugin";
import { lessons } from "./hud/lessons.plugin";
import { woodsmanDamageFeedback } from "./deep/damageFeedback";
import { emberCoals } from "./deep/emberCoals.plugin";
import { emberCoalSave } from "./deep/coal";
import { cargoBags } from "./pvp/cargoBags.plugin";
import { cargoBagSave } from "./pvp/cargo";
import { landmarks } from "./landmarks/landmarks.plugin";
import { clearChestSave } from "./landmarks/chest";
import { guardianSave } from "./landmarks/guardian";
import { landmarkSave } from "./landmarks/record";
import { pineBellSave } from "./pine/bell";
import { packs } from "./pvp/packs.plugin";
import { pvpZones } from "./pvp/pvpZones.plugin";
import { worldSettings } from "./pvp/worldSettings";
import { pvp } from "./pvp/pvp.plugin";
import {
    nightBench,
    readDeepBudgetBench,
    readShadeBench,
    readSiegeBench,
    shadeBench,
} from "./night/bench";
import {
    loadedBench,
    readBenchLoaded,
    readBenchTiers,
    tierBench,
} from "./night/benchGun";
import { interestRadius, worldPlayerCap } from "./room";
import { gameMap } from "./lantern/valley";
import { hotbar, slotGroups, startingItems } from "./inventory/hotbar";
import { keySections } from "./hud/controlsList";
import { keeperHeldPoses } from "./weapons/keeperHolds";
import { keeperToolPoses } from "./woodsman/toolPose";
import { voiceChat } from "./group/voice";
import {
    BenchVoice,
    readBenchVoice,
    voiceBench,
    voiceBenchChat,
} from "./devtools/voiceBench";

//  Every map file under src/maps, each by its file name, for the page, the
//  room and spawnite simulate alike, which all load this module.
registerMaps(import.meta.glob("./maps/*.json"));

/** The siege view's crowd, where the page's `?shades=` or `?elites=` and
 *  the room's `SCENE_SHADES` or `SCENE_ELITES` name one. */
const shadeBenchOptions = readShadeBench();
/** The capacity bench's sieges, where the page's `?benchSieges=` and the
 *  room's `BENCH_SIEGES` name a count. */
const siegeBenchOptions = readSiegeBench();

/** The Deep's budget a bench names, where `DEEP_CEILINGS` or
 *  `DEEP_FASTER_REFILL` does. */
const deepBudgetBench = readDeepBudgetBench();
const benchVoice = readBenchVoice(siegeBenchOptions);

/** The game, whose plugins every scene's page and the room run: the
 *  character and the engine's plugins it leans on, the lanterns, the groups
 *  that keep them, the homes built in their light, gathering and the
 *  night. Its world keeps every lantern, every group and every piece built
 *  on a lantern's land, and the gathering
 *  keeps every struck node, so what anyone planted, built or spent is
 *  there after a restart. */
export const game = defineGame({
    name: "last-light",
    // Keep the mountain lake's tuned moon path when this game is copied.
    stylizedWater: false,
    //  The scene named for the map the rules read, `valley` or
    //  `forest-edge`, so a built page, which reads no `?scene=` without
    //  `?profile`, mounts the ground its room walks its character on: the
    //  forest edge's ground stands 33 m below the valley's at the valley's
    //  spawn.
    start: gameMap,
    //  A hundred online in one world, the design page's limit, each page
    //  holding what stands within the interest radius. 20 ticks a second,
    //  the rate the fleet's benches measure: at 30 the worst night's step
    //  does not fit one thread of the launch machine. The room sends once
    //  a tick, 20 a second, and a room started at another rate sends at
    //  that rate. At 20 the room has no lower rate to step down to.
    //  Play joins one of the creator's shared worlds with a seat free, as
    //  Rust's servers are, and a friend arrives in the world of the player
    //  who sent the link.
    room: defineRoom({
        maxPlayers: worldPlayerCap,
        tickRate: 20,
        interest: { radius: interestRadius },
        play: "join",
        //  Players nearby on V and the player's group on B, as the voice
        //  design page sets for the game (`src/group/voice.ts`).
        voice: benchVoice === BenchVoice.OneKey ? voiceBenchChat : voiceChat,
    }),
    plugins: [
        cameras(),
        characters({
            //  Each keeper in the outfit its player wears.
            view: KeeperView,
            //  The engine's default, which the valley's spawn stands clear
            //  of the Pine's dark by.
            spawnRadius: spawnRingRadius,
            //  A body out of view keeps its clips' clocks, its steps and its
            //  reload's sounds, as far as they are heard.
            unposedClipDistance: heardStepMetres,
            //  His guns' held poses, numbered after the engine's on the
            //  room and every page alike (`weapons/keeperHolds.ts`).
            heldPoses: [...keeperHeldPoses, ...Object.values(keeperToolPoses)],
            //  The raised revolver stands out past his left arm's reach, so
            //  the gun slides toward the left shoulder until the left hand
            //  closes on the right; the engine's 0.08 m left it 4 cm short.
            //  With no held pose, as with empty hands and the hammer, his
            //  chest takes a fifth of the look and the head
            //  the rest, so a look down tips his head rather than swinging
            //  his hanging arms back. The engine's 0.5 tipped him 4 degrees
            //  at the camera's -8. The guns' held poses name 0.5 and the
            //  axe's and the pick's 0.3.
            animation: {
                heldItems: { supportSlideLimit: 0.12 },
                aimOffset: { loweredSpineAimShare: 0.2 },
            },
            //  C crouches while held, as Hunt's and Arc Raiders' C does,
            //  where Rust and Counter-Strike crouch on Ctrl (from memory). A
            //  browser keeps Ctrl+W, so a page cannot stop it closing the
            //  tab, and a crouch on Ctrl walks forward on W. The phone's
            //  button toggles, the engine's default.
            //  Z runs on by itself until a forward or back key, a window or
            //  a fall ends it, a key free in the game's table
            //  (`wiki/ui/style.md`).
            keys: { crouch: ["KeyC"], autoRun: ["KeyZ"] },
            //  He jogs at the jog of `movement/speeds.ts`. Under the
            //  camera's lock he side-steps at 0.7 of his jog or aimed walk
            //  and backs at 0.6 of it: 2.63 and 2.25 m/s off the jog, 1.23
            //  and 1.05 m/s off the aimed walk's 1.75. They are Fortnite's
            //  measured shares, 0.70 and 0.59.
            movement: {
                speed: keeperSpeeds.jog,
                sidewaysSpeedShare: 0.7,
                backwardSpeedShare: 0.6,
            },
            //  Cut close to his drawn body (`movement/keeperBody.ts`).
            capsule: keeperCapsule,
            poseLevels: keeperPoseLevels,
        }),
        //  The camera's lock never lets go here, so its Shift goes to the
        //  sprint. Alt held looks round without turning him or his aim, as
        //  PUBG's, DayZ's and Rust's free look does.
        //  The hammer is the home's own tool, so the building kit's tool
        //  keys go: the lantern's tool holds X, and the guns' reload R.
        controls({
            keys: {
                cameraLock: [],
                freeLook: ["AltLeft"],
                //  Enter alone, as Arc Raiders' and Rust's chat opens.
                textChat: ["Enter"],
                //  No target cycling: the creatures' casts need none.
                "abilities.cycleTarget": [],
                "building.rotate": [],
                "building.place": [],
                "building.cancel": [],
            },
            //  The Controls list in the player's words, in sections.
            keySections,
        }),
        stats(),
        cooldowns(),
        //  The abilities' costs read it; the game defines no resource.
        resources(),
        //  Shift held sprints for as long as it is held;
        //  `movement/sprint.ts` holds the values.
        sprinting(keeperSprint),
        behaviours(),
        machines(),
        //  The inventory window's drags.
        dragAndDrop(),
        //  The hotbar's weapons and tools groups beside the bag, the start
        //  kit laid on them, as `hotbar.ts` sets them. Nothing is dropped:
        //  the knockout's cargo rule is the one way a stack leaves a bag
        //  for the ground, so the window's drag out does nothing.
        //  The bag and what is worn are kept in the player's record in each
        //  world, so one world's goods never reach another: a player's
        //  first join of a world gives the start kit there.
        inventory({
            slotGroups,
            hotbar,
            startingItems,
            droppable: false,
            //  The game draws its own bar (`weapons/WeaponBar.tsx`) and its
            //  own window (`InventoryPane.tsx`).
            hud: false,
            saves: { bag: { perWorld: true } },
        }),
        //  The craft queue stays in the bag's record.
        lanterns({ saves: { craftQueue: { perWorld: true } } }),
        groups(),
        pings(),
        outfits(),
        signals(),
        border(),
        homeBuilding,
        homes(),
        gathering(),
        //  The levels whose drop the night paid and what the bag had no room
        //  for, per world beside the bag they pay into.
        night({
            ...(deepBudgetBench && { deep: deepBudgetBench }),
            saves: { rewards: { perWorld: true } },
        }),
        deep(),
        knockoutWait(),
        lessons(),
        quickUse(),
        woodsmanDamageFeedback,
        emberCoals(),
        cargoBags(),
        landmarks(),
        packs(),
        pvpZones(),
        //  The engine's hit marker and tracers, which the forest's scene
        //  draws in the guns' own look (`GunLooks.tsx`).
        weapons(),
        //  The creatures' blows, the engine's casts: the common's and the
        //  heavy's melee blows and the thrower's brand. No ability bar and
        //  no target cycling: the slots' digit keys are the palette's.
        abilities({
            kinds: [
                heavyClaw,
                commonBite,
                commonBiteDeep,
                throwerBrand,
                pineThrowerBrand,
                homeThrowerBrand,
                guardianSlamBlow,
                heartSlamBlow,
                pineBossSlam,
            ],
            keys: [],
        }),
        //  The loaded rounds stay in the bag's record.
        arms({ saves: { magazine: { perWorld: true } } }),
        keeperSprintRules(),
        //  The creator's gameplay testing, which the devtools' buttons send.
        playtest(),
        //  No player is another's ally: the PvP rule's hit rule alone says
        //  where one player's hit on another lands.
        teams({ freeForAll: true }),
        pvp(),
        ...(benchVoice === undefined ? [] : [voiceBench()]),
        ...(shadeBenchOptions ? [shadeBench(shadeBenchOptions)] : []),
        ...(siegeBenchOptions ? [nightBench(siegeBenchOptions)] : []),
        ...(readBenchLoaded() ? [loadedBench()] : []),
        ...(readBenchTiers() ? [tierBench()] : []),
    ],
    //  No player makes a world of their own.
    //  Every world is PvE with its PvP zone.
    worlds: { settings: worldSettings },
    worldSaves: {
        lanterns: lanternSave,
        packedLanterns: packedLanternSave,
        groups: groupSave,
        groupRosters: groupRosterSave,
        lanternDeposits: lanternDepositSave,
        ...buildingSaves,
        ...homeSaves,
        dormantHomes: dormantHomeSave,
        cargoBags: cargoBagSave,
        emberCoals: emberCoalSave,
        landmarks: landmarkSave,
        guardians: guardianSave,
        clearChests: clearChestSave,
        pineBell: pineBellSave,
    },
});
