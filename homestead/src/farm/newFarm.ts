import { runAlone } from "./alone";
import {
    addOrSetTrait,
    addTrait,
    defineCommand,
    definePlugin,
    defineSystem,
    defineTrait,
    findCharacter,
    findTimeOfDay,
    findWalletHolder,
    HealthTrait,
    pauseDayClock,
    Phase,
    readCommands,
    reloadScene,
    removeTrait,
    setTimeOfDay,
    setTrait,
    spendCoins,
    teleport,
    WalletTrait,
    yawToQuaternion,
    type AuthoritativeStep,
    type Entity,
} from "@spawnite/engine/core";
import { countItem, inventory, removeItem } from "@spawnite/engine/inventory";
import {
    findHomePlot,
    GuideTrait,
    TrackedGoodTrait,
    TrackedStepTrait,
} from "./guide";
import { FarmItem } from "./items";
import { MomentsTrait } from "./moments";
import { markMapLeft, SavedLandTrait } from "./save";
import { SleptAtTrait, wakeHour } from "./sleep";
import { DayTallyTrait, NightReportTrait } from "./tally";
import { AreaCoinsTrait } from "./areaCoins";
import { BakeryCustomersTrait } from "./customers";
import { FarmCalendarTrait } from "./weather";
import { ArrivalReportTrait } from "./arrival";
import { WelcomeBackTrait } from "./closedTime";
import { LastHereTrait } from "./lastHere";
import { CartTrait } from "./cart";
import { UpgradesTrait } from "./upgrades";
import { FarmMap, FarmMapTrait } from "./maps";
import { MineMilestoneTrait } from "./mine";
import { MineFindsTrait } from "./mineFinds";
import { BestOrderTrait } from "./bestOrder";
import { QuayHandLoadTrait } from "./quay";
import { ForgedTrait } from "./forged";
import { AxePulledTrait } from "./AxeInStump";
import { HoeTrait } from "./hoe";
import { FelledOaksTrait } from "./gladeGoals";
import { SwordCraftedTrait } from "./benchWeapons";
import { DodgeShowingTrait } from "./dodgeShowing";
import { DummyTrainingTrait } from "./dummyTraining";
import { PostTrainingTrait } from "./postTraining";
import { resetEnemyGroups } from "../combat/enemyGroups";
import { TownParcelTrait } from "./townDoor";
import { gladePlaces } from "../maps/gladePlaces";
import { Quaternion } from "three";

//  Stardew Valley starts a new farm from its title screen and deletes a
//  save from its load list after "Really delete file?"; Hay Day and Animal
//  Crossing keep one save the game never wipes. A page played alone here
//  has no title screen, so the menu's New farm starts the farm over in
//  place: the farm's own world traits back to their defaults, the wallet
//  and the bag emptied, and the scene mounted again, so every plot, patch
//  and workshop spawns as a new farm's does and the next save keeps it.

/** The world traits the farm's own setup adds, which a new farm holds at
 *  their defaults. */
const farmWorldTraits = [
    SavedLandTrait,
    GuideTrait,
    TrackedGoodTrait,
    TrackedStepTrait,
    MomentsTrait,
    FarmCalendarTrait,
    DayTallyTrait,
    AreaCoinsTrait,
    BakeryCustomersTrait,
    CartTrait,
    NightReportTrait,
    SleptAtTrait,
    FarmMapTrait,
    AxePulledTrait,
    HoeTrait,
    FelledOaksTrait,
    SwordCraftedTrait,
    UpgradesTrait,
    ForgedTrait,
    MineMilestoneTrait,
    MineFindsTrait,
    ArrivalReportTrait,
    WelcomeBackTrait,
    LastHereTrait,
    QuayHandLoadTrait,
    BestOrderTrait,
    PostTrainingTrait,
    DummyTrainingTrait,
    DodgeShowingTrait,
];

/** On the world from a new farm's start until its scene has spawned
 *  again: the home plot of the scene that still stands. */
const StaleFarmTrait = defineTrait(
    "staleFarm",
    { home: null as Entity | null },
    { entities: ["home"] },
);

//  Every player starts on the glade, so a
//  new farm leads there, and a reset held while the old scene stands
//  keeps leading there.
function resetFarmWorld(step: AuthoritativeStep) {
    for (const trait of farmWorldTraits) {
        removeTrait(step, step.world, trait);
        addTrait(step, step.world, trait);
    }
    resetEnemyGroups(step, step.world);
    setTrait(step, step.world, FarmMapTrait, { requested: FarmMap.Glade });
}

/** Scratch for the waking place's facing. */
const wakingRotation = new Quaternion();

/** Starts each asking player's farm over. */
function startNewFarms(step: AuthoritativeStep) {
    for (const command of readCommands(step, newFarm.commands.start)) {
        const character = findCharacter(step.world, command.player);
        if (!character) {
            command.refuse("no-character");
            continue;
        }
        const wallet = findWalletHolder(step.world, character);
        spendCoins(step, wallet, wallet.get(WalletTrait)?.coins ?? 0);
        for (const item of Object.values(FarmItem)) {
            const count = countItem(character, item);
            if (count > 0) removeItem(step, character, { item, count });
        }
        //  The goods that came home from town to a full bag are the old
        //  farm's too, and so is a fight's lost health.
        if (command.player.has(TownParcelTrait))
            setTrait(step, command.player, TownParcelTrait, { goods: [] });
        const health = character.get(HealthTrait);
        if (health)
            setTrait(step, character, HealthTrait, { current: health.maximum });
        const map = step.world.get(FarmMapTrait)?.map ?? FarmMap.Farm;
        resetFarmWorld(step);
        //  The player's save keeps the place the character stands, which
        //  the glade's mount restores: the new farm's is its waking place.
        const [x, y, z] = gladePlaces.start.position;
        teleport(step, character, {
            position: { x, y, z },
            rotation: yawToQuaternion(gladePlaces.start.facing, wakingRotation),
            keepVelocity: false,
        });
        addOrSetTrait(step, step.world, StaleFarmTrait, {
            home: findHomePlot(step.world) ?? null,
        });
        //  A new farm starts on the glade: from another map, the page
        //  switches to the glade's scene as the reset's request asks, and
        //  on the glade it mounts anew. Either way the land that stands is
        //  the old farm's until then.
        markMapLeft(step, step.world);
        if (map === FarmMap.Glade) reloadScene(step);
        command.accept();
    }
}

//  A page mounts its scene again a frame or more after the step that
//  asked, and the guide reads the old sown plot meanwhile and walks on.
/** Holds the farm's world at a new farm's while the old scene stands. */
function holdStaleFarms(step: AuthoritativeStep) {
    const stale = step.world.get(StaleFarmTrait);
    if (!stale) return;
    if (stale.home !== null && findHomePlot(step.world) === stale.home)
        resetFarmWorld(step);
    else removeTrait(step, step.world, StaleFarmTrait);
}

//  Stardew Valley opens a new farm at 6 in the morning, its intro taking
//  no time off the first day, and Animal Crossing's island tour stands
//  outside its clock (from memory). The glade shows its own hour, so its
//  lessons stand outside the farm's day the same way.
/** Holds the day clock at the wake hour while the player stands on the
 *  glade, so a new farm opens on the farm in the morning, its whole first
 *  day ahead however long the lessons take. */
function holdGladeMorning(step: AuthoritativeStep) {
    if (step.world.get(FarmMapTrait)?.map !== FarmMap.Glade) return;
    const hour = findTimeOfDay(step.world);
    if (hour === undefined) return;
    if (Math.abs(hour - wakeHour) > 0.01) setTimeOfDay(step, wakeHour);
    pauseDayClock(step);
}

/** The menu's New farm: the land, the coins, the bag and the guide back to
 *  a new farm's, on the glade where a new player wakes. */
export const newFarm = definePlugin(() => ({
    name: "new-farm",
    description:
        "Starts the player's farm over: empties the wallet and the bag, puts the land, the guide and the calendar back to a new farm's, and mounts the scene again.",
    requires: [inventory],
    commands: {
        /** Starts the asking player's farm over. */
        start: defineCommand(
            {},
            { refusals: ["no-character"], perSecond: 1, burst: 1 },
        ),
    },
    systems: [
        defineSystem({
            name: "startNewFarms",
            phase: Phase.Rules,
            description:
                "Starts each asking player's farm over and mounts the scene again.",
            answers: ["start"],
            run: runAlone(startNewFarms),
        }),
        defineSystem({
            name: "holdStaleFarms",
            phase: Phase.Rules,
            description:
                "Keeps a new farm's land, guide and calendar until its scene has spawned again.",
            run: runAlone(holdStaleFarms),
        }),
        defineSystem({
            name: "holdGladeMorning",
            phase: Phase.Rules,
            description:
                "Holds the day clock at the wake hour while the player stands on the glade, so a new farm opens on the farm in the morning.",
            run: runAlone(holdGladeMorning),
        }),
    ],
}));
