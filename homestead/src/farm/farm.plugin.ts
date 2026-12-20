import { runAlone } from "./alone";
import {
    addTrait,
    isPlayingAlone,
    teleportPlayers,
    TeleportRoomMode,
    anchorIfPresent,
    boolean,
    defineCommand,
    definePlugin,
    emitEvent,
    findCharacter,
    integer,
    InteractChoiceTrait,
    oneOf,
    pageAction,
    readCommands,
    readEvents,
    readPlayerId,
    readPlayers,
    PlayersTeleportedEvent,
    type AuthoritativeStep,
    type PlayerEntity,
    defineSystem,
    onTraitAdd,
    Phase,
} from "@spawnite/engine/core";
import { farmPadButtons } from "./padLayout";
import { behaviours } from "@spawnite/engine/behaviours";
import { inventory } from "@spawnite/engine/inventory";
import { orders } from "@spawnite/engine/orders";
import { weather } from "@spawnite/engine/weather";
import {
    debris,
    gatherables,
    residences,
    sleeps,
    townsfolk,
    workshops,
} from "../kits/diorama-village";
import { layAtDawn, takeBarnPresses } from "./barn";
import { regrowOrchard, showOrchardFruit, takeOrchardPresses } from "./orchard";
import { CropChoice } from "./crops";
import { readPlotCrop } from "./fieldsJob";
import {
    advanceGuide,
    GuideStep,
    GuideTrait,
    TrackedGoodTrait,
    TrackedStepTrait,
} from "./guide";
import { FarmItem, itemMaxStack } from "./items";
import { endDoneStepTrack, endHeldTrack, trackGood, trackStep } from "./track";
import {
    advanceMoments,
    CueEndRefusal,
    endCue,
    endWelcome,
    GuideMoment,
    LessonsRefusal,
    MomentsTrait,
    readShownMoments,
    setLessonReplay,
    WelcomeChoice,
} from "./moments";
import { takeHomePresses, takeHomeSignPresses } from "./home";
import { takeHillPresses } from "./hill";
import { takeHousePresses } from "./houses";
import { takeCraftStreetPresses } from "./craftStreet";
import { ForgeRefusal, forgeTool, pourWideCan } from "./forge";
import {
    markDriftCrossed,
    markMinerHired,
    markMouthSeams,
    MineMilestoneTrait,
} from "./mine";
import { MineFindsTrait } from "./mineFinds";
import {
    placeGeodesAtDawn,
    regrowVeinAtDawn,
    takeCachePresses,
    takeGlowcapPresses,
    takeRubblePresses,
    takeShelfPresses,
    takeTorchPresses,
} from "./mineInside";
import { takeMouthPresses } from "./mineMouthPresses";
import { QuayHandLoadTrait, settleQuays, takeQuayPresses } from "./quay";
import { BestOrderTrait } from "./bestOrder";
import { buyUpgrade, PurchaseRefusal } from "./shops";
import { sprinklePlots } from "./sprinklers";
import { mostUpgradeSteps, Upgrade, UpgradesTrait } from "./upgrades";
import { takeLarderPresses } from "./larder";
import { BakeryCustomersTrait, serveBakeryCustomers } from "./customers";
import { holdSeats } from "./seats";
import { giveJobWork, takeCratePresses, takeJobPresses } from "./villagerJobs";
import {
    chooseSignCrop,
    CropSignTrait,
    takeCropSignPresses,
    takePatchSignPresses,
    playDueActs,
    takeFarmPresses,
} from "./plot";
import { isLandRestoring } from "./keptLand";
import {
    endLoadCheckpoint,
    landTraits,
    restoreLandPart,
    resumeHour,
    resumeSavedJob,
    SavedLandTrait,
} from "./save";
import { markBedtime, SleptAtTrait, takeDoorPresses, wakeFarm } from "./sleep";
import { ArrivalReportTrait, endArrivalReport } from "./arrival";
import {
    endWelcomeBack,
    isLoadUntallied,
    WelcomeBackTrait,
} from "./closedTime";
import { FarmMap, FarmMapTrait } from "./maps";
import {
    travelBySignpost,
    travelByMap,
    MapTravelRefusal,
    TravelRefusal,
    TownTripRefusedEvent,
} from "./signposts";
import { room } from "../room";
import {
    armRoads,
    countNightsAway,
    openVillage,
    returnPastShutGate,
    takeOutLeftPresses,
    takeRoads,
    uncountClockHeld,
} from "./travel";
import { DayTallyTrait, NightReportTrait, tallyTheDay } from "./tally";
import { AreaCoinsTrait, creditEventCoins } from "./areaCoins";
import { CartTrait, runCart, setTobinDay, takeCartPresses } from "./cart";
import { settleLoadedMaps } from "./keptRun";
import { takeHarbourOrder } from "./harbourRoad";
import { openMine } from "./mineRoad";
import { FarmCalendarTrait, rainOnPlots, turnWeather } from "./weather";
import { takeSeedBinPresses } from "./woodlot";
import { AxePulledTrait } from "./AxeInStump";
import { takeToolPulls } from "./toolPull";
import { growLessonWatering } from "./farmLesson";
import { HoeTrait } from "./hoe";
import { countGladeFells, FelledOaksTrait } from "./gladeGoals";
import { gatherForCheer, setVillagersWorking } from "./work";
import { ForgeTool, ForgedTrait } from "./forged";

/** Buys the next step of each upgrade a player asks for at its shop. */
function takeUpgradePurchases(step: AuthoritativeStep) {
    for (const command of readCommands(step, farm.commands.buyUpgrade)) {
        const buyer = findCharacter(step.world, command.player);
        const refusal = buyer
            ? buyUpgrade(step, { buyer, ...command.payload })
            : PurchaseRefusal.NoCharacter;
        if (refusal) command.refuse(refusal);
        else command.accept();
    }
}

/** Forges each tool a player asks for at the forge. */
function takeForgings(step: AuthoritativeStep) {
    for (const command of readCommands(step, farm.commands.forgeTool)) {
        const buyer = findCharacter(step.world, command.player);
        const refusal = buyer
            ? forgeTool(step, { buyer, ...command.payload })
            : ForgeRefusal.NoCharacter;
        if (refusal) command.refuse(refusal);
        else command.accept();
    }
}

/** Sets the crop of the plot at whose sign each choosing player stands,
 *  or of every plot with a sign. */
function takeCropChoices(step: AuthoritativeStep) {
    for (const command of readCommands(step, farm.commands.chooseCrop)) {
        const sign = command.player.get(InteractChoiceTrait)?.interactable;
        if (!sign?.has(CropSignTrait)) {
            command.refuse("no-sign");
            continue;
        }
        chooseSignCrop(step, sign, command.payload);
        command.accept();
    }
}

/** Takes each player who picks a map at a signpost to that map's
 *  signpost, and the map left's presses out of play on the same step. */
function takeTravels(step: AuthoritativeStep) {
    for (const command of readCommands(step, farm.commands.travel)) {
        const refusal = travelBySignpost(step, {
            player: command.player,
            to: command.payload.to,
        });
        if (refusal) {
            command.refuse(refusal);
            continue;
        }
        takeOutLeftPresses(step);
        command.accept();
    }
    for (const command of readCommands(step, farm.commands.travelByMap)) {
        const refusal = travelByMap(step, command.payload.to);
        if (refusal) {
            command.refuse(refusal);
            continue;
        }
        takeOutLeftPresses(step);
        command.accept();
    }
}

//  Palia's and Animal Crossing's trips to a shared place leave from a
//  fixed spot at home, and Roblox's games add a menu button beside it:
//  here from any signpost or the menu, by Play's own pick of a town, a
//  friend's first.
/** Sends each player who picks the town, at a signpost or in the menu,
 *  into a town room, wearing the outfit they wear. The page saves as it
 *  leaves, and the town keeps nothing, so the player comes back to the
 *  farm as it was. */
function takeTownTrips(step: AuthoritativeStep) {
    for (const command of readCommands(step, farm.commands.goToTown)) {
        startTownTrip(step, command.player);
        command.accept();
    }
}

/** Sends `player` into a town room, a friend's first: a trip from a
 *  signpost, the menu, or the door once its load is on its way. */
export function startTownTrip(step: AuthoritativeStep, player: PlayerEntity) {
    teleportPlayers(step, [player], {
        kind: room.kinds!.town,
        mode: TeleportRoomMode.FriendsFirst,
    });
}

/** Tells each player whose trip to town the platform refused, such as
 *  to a full town, why: the player stays where they stood. */
function hearTownRefusals(step: AuthoritativeStep) {
    for (const { record } of readEvents(step, PlayersTeleportedEvent)) {
        if (record.reason === null) continue;
        for (const player of readPlayers(step.world)) {
            const id = readPlayerId(player);
            const character = findCharacter(step.world, player);
            if (!character || !record.playerIds.includes(id)) continue;
            const reason =
                record.refused.find((each) => each.playerId === id)?.reason ??
                record.reason;
            emitEvent(
                step,
                TownTripRefusedEvent,
                { by: character, reason },
                { entity: character, to: player },
            );
        }
    }
}

/** Stands the welcome-back card down at each close of it. */
function takeWelcomeBackEnds(step: AuthoritativeStep) {
    for (const command of readCommands(step, farm.commands.endWelcomeBack)) {
        endWelcomeBack(step, step.world);
        command.accept();
    }
}

/** Tracks or clears each good its player pressed a track icon on, then
 *  clears the track once the bag holds enough; leads to or stops each
 *  Route step pressed, then marks it done once each of its steps is. */
function takeTrackPresses(step: AuthoritativeStep) {
    //  In the order the room took them, so the latest press holds the
    //  marker whichever kind it is.
    for (const command of readCommands(step, [
        farm.commands.trackGood,
        farm.commands.trackStep,
    ])) {
        if (command.key === "trackStep") {
            const refusal = trackStep(step, command.payload.step);
            if (refusal) command.refuse(refusal);
            else command.accept();
            continue;
        }
        const character = findCharacter(step.world, command.player);
        if (!character) {
            command.refuse("no-character");
            continue;
        }
        trackGood(step, character, command.payload);
        command.accept();
    }
    endHeldTrack(step);
    endDoneStepTrack(step);
}

/** Ends each cue its player closed, or whose screen they opened, then
 *  takes the welcome card's choice and each press of the menu's replay
 *  row. */
function takeCueEnds(step: AuthoritativeStep) {
    for (const command of readCommands(step, farm.commands.endCue)) {
        const refusal = endCue(step, command.payload.moment);
        if (refusal) command.refuse(refusal);
        else command.accept();
    }
    for (const command of readCommands(step, farm.commands.endWelcome)) {
        const refusal = endWelcome(step, command.payload.choice);
        if (refusal) command.refuse(refusal);
        else command.accept();
    }
    for (const command of readCommands(step, farm.commands.replayLessons)) {
        const refusal = setLessonReplay(step, command.payload.isReplaying);
        if (refusal) command.refuse(refusal);
        else command.accept();
    }
}

const layAtDawnSystem = defineSystem({
    name: "layAtDawn",
    phase: Phase.Rules,
    description:
        "At the dawn that ends a night, each fed barn's hens lay and its cow gives milk.",
    after: [sleeps.systems.stepSleep],
    run: runAlone(layAtDawn),
});

//  After the barn's dawn, whose eggs the report lists, and before the
//  kit's night systems, so it reads what their waits finish before
//  they run them on.
const wakeFarmSystem = defineSystem({
    name: "wakeFarm",
    phase: Phase.Rules,
    description:
        "Runs the farm's own timers through a night slept, files the night's report with its bed's price, and wakes the sleeper at the door they slept at, facing the path.",
    after: [sleeps.systems.stepSleep, layAtDawnSystem],
    before: [
        workshops.systems.advanceThroughNight,
        anchorIfPresent(gatherables.systems.advanceThroughNight),
    ],
    run: runAlone(wakeFarm),
});

const countNightsAwaySystem = defineSystem({
    name: "countNightsAway",
    phase: Phase.Rules,
    description:
        "Counts each night slept toward the time away of every map the player has left.",
    after: [sleeps.systems.stepSleep],
    run: runAlone(countNightsAway),
});

const uncountClockHeldSystem = defineSystem({
    name: "uncountClockHeld",
    phase: Phase.Rules,
    description:
        "Takes the seconds a sleep held the day clock out of the time away of every map the player has left, once the clock runs again.",
    after: [sleeps.systems.stepSleep],
    run: runAlone(uncountClockHeld),
});

//  After the nights are counted, so a trip due through a sleep's jump runs
//  Hazel's job on by the seconds the clock jumped.
const runCartSystem = defineSystem({
    name: "runCart",
    phase: Phase.Rules,
    description:
        "Runs Tobin's cart by the farm's clock, once the land is whole: each trip loads the farm crate's bread at its hour, what Hazel baked by it off the farm included, or is missed with why, and unloads into the village larder an hour on.",
    after: [countNightsAwaySystem, uncountClockHeldSystem],
    run: runAlone((step) => {
        if (!isLandRestoring(step.world)) runCart(step);
    }),
});

//  After the cart's trips, so each trip of a load's closed time has
//  settled the map it reads to its hour first.
const settleLoadedMapsSystem = defineSystem({
    name: "settleLoadedMaps",
    phase: Phase.Rules,
    description:
        "Settles every map the player left at a load, once the map the load opened on has run its closed time, paying their villagers' sales to the land's player and counting them on the welcome-back card.",
    after: [runCartSystem],
    run: runAlone(settleLoadedMaps),
});

/** The farm: a press on a plot sows it with the crop its sign sets or
 *  cuts it into the presser's bag, the plot's machine grows it on that
 *  crop's seconds between, a press or a choice at a plot's stake sets its
 *  crop, a press at
 *  a stall sells what is carried for coins and one at its seed bin buys a
 *  tree seed, a press at the barn's trough feeds its animals wheat for
 *  the next dawn's eggs and milk, a locked plot opens at a press of its sign for its price,
 *  and the land a save kept comes back onto each plot, patch, piece and
 *  workshop as it spawns. */
export const farm = definePlugin(() => ({
    name: "farm",
    description:
        "Crop plots a player sows with one press with the crop each plot's sign sets, which grow through their stages on that crop's seconds and are cut into its harvest, a stall that buys the harvest for coins, and overgrown patches that open into plots once cleared.",
    requires: [
        behaviours,
        inventory,
        debris,
        workshops,
        residences,
        orders,
        sleeps,
        weather,
    ],
    commands: {
        /** Sets the crop of the plot at whose sign the player stands, or
         *  of every plot with a sign on the map. */
        chooseCrop: defineCommand(
            { choice: oneOf(CropChoice), every: boolean() },
            { refusals: ["no-sign"], perSecond: 8, burst: 8 },
        ),
        /** Takes the player from the signpost they stand at to the
         *  signpost of a map they have stood on. */
        travel: defineCommand(
            { to: oneOf(FarmMap) },
            {
                refusals: Object.values(TravelRefusal),
                perSecond: 4,
                burst: 4,
            },
        ),
        /** Takes the player from wherever they stand to the signpost of a
         *  map they have opened and stood on: the world map's boot. */
        travelByMap: defineCommand(
            { to: oneOf(FarmMap) },
            {
                refusals: Object.values(MapTravelRefusal),
                perSecond: 4,
                burst: 4,
            },
        ),
        /** Sends the player into a town every player shares, from a
         *  signpost or the menu. */
        goToTown: defineCommand({}, { perSecond: 4, burst: 4 }),
        /** Buys the next step of an upgrade at its shop on the craft
         *  street, for the step's coins. */
        buyUpgrade: defineCommand(
            { upgrade: oneOf(Upgrade), bought: integer(0, mostUpgradeSteps) },
            {
                refusals: Object.values(PurchaseRefusal),
                perSecond: 4,
                burst: 4,
            },
        ),
        /** Forges a tool at the smith's forge on the craft street, for its
         *  ore and coins. */
        forgeTool: defineCommand(
            { tool: oneOf(ForgeTool) },
            {
                refusals: Object.values(ForgeRefusal),
                perSecond: 4,
                burst: 4,
            },
        ),
        /** Ends a cue on the goal plate: its close button, or the screen
         *  it points at opened. */
        endCue: defineCommand(
            { moment: oneOf(GuideMoment) },
            {
                refusals: Object.values(CueEndRefusal),
                perSecond: 4,
                burst: 4,
            },
        ),
        /** Closes the welcome card for a returning player with its
         *  choice: the tour, or a skip. */
        endWelcome: defineCommand(
            { choice: oneOf(WelcomeChoice) },
            {
                refusals: Object.values(LessonsRefusal),
                perSecond: 4,
                burst: 4,
            },
        ),
        /** Starts a replay of every lesson, or stops the one running: the
         *  How to play card's "Replay lessons" button. */
        replayLessons: defineCommand(
            { isReplaying: boolean() },
            {
                refusals: Object.values(LessonsRefusal),
                perSecond: 4,
                burst: 4,
            },
        ),
        /** Closes the card of what the villagers did while the game stood
         *  closed. */
        endWelcomeBack: defineCommand({}, { perSecond: 4, burst: 4 }),
        /** Tracks a good, so the guide leads to its nearest source until
         *  the bag holds `until` of it, or clears it where it is tracked. */
        trackGood: defineCommand(
            { item: oneOf(FarmItem), until: integer(0, itemMaxStack) },
            { refusals: ["no-character"], perSecond: 4, burst: 4 },
        ),
        /** Leads the guide to the Route step that ends at `step`, or stops
         *  where it leads already. */
        trackStep: defineCommand(
            { step: oneOf(GuideStep) },
            { refusals: ["no-step", "step-done"], perSecond: 4, burst: 4 },
        ),
    },
    //  Stardew Valley picks a seed on its toolbar's number keys, and here
    //  every pick panel takes them while the player stands at its thing,
    //  with a click or a tap besides, so no touch button. One thing is at
    //  hand at a time, so its panel's first pick is 1 wherever it stands,
    //  and one action serves each slot, as the engine gives a key to one
    //  action only.
    actions: {
        pickFirst: pageAction({
            keys: ["Digit1"],
            description:
                "Picks the first choice of the panel at hand: wheat at a crop sign, the first card at the request board, the first offer at a counter or the forge, the first map at an open signpost, the first skill at a bench weapon.",
        }),
        pickSecond: pageAction({
            keys: ["Digit2"],
            description:
                "Picks the second choice of the panel at hand: carrots at a crop sign, the second card at the request board, the second offer at a counter or the forge, the second map at an open signpost, the second skill at a bench weapon.",
        }),
        pickThird: pageAction({
            keys: ["Digit3"],
            description:
                "Picks the third choice of the panel at hand: corn at a crop sign, the third card at the request board, the third offer at a counter or the forge, the third map at an open signpost, the third skill at a bench weapon.",
        }),
        pickFourth: pageAction({
            keys: ["Digit4"],
            description:
                "Picks the fourth choice of the panel at hand: what is most needed at a crop sign, the fourth place at an open signpost.",
        }),
        pickFifth: pageAction({
            keys: ["Digit5"],
            description: "At a crop sign, sets every plot to its plot's crop.",
        }),
        //  A pad picks a card by its place in the row rather than by a
        //  button each: the d-pad steps into the row at hand, moves along
        //  it and A presses, so no tap buys or travels by accident.
        chooseCard: pageAction({
            keys: [],
            gamepad: [...farmPadButtons.cardRow],
            description:
                "With a pad, steps into the card row at hand, a crop sign's, the request board's, a counter's, the forge's, a bench weapon's, an open signpost's or the ship's folded order, for the d-pad to move along and A to press.",
        }),
        //  Tab as Rust's and Valheim's bag, B as Stardew's Switch menu; a
        //  phone taps the bag button in the corner.
        toggleBag: pageAction({
            keys: ["Tab", "KeyB"],
            gamepad: [farmPadButtons.toggleBag],
            description: "Opens the bag, and closes it.",
        }),
        //  J as World of Warcraft's and Guild Wars 2's journal; a phone
        //  taps the book's button in the corner.
        toggleBook: pageAction({
            keys: ["KeyJ"],
            gamepad: [farmPadButtons.toggleBook],
            description:
                "Opens the production book of every good, and closes it.",
        }),
        //  M as Stardew's, Genshin's and Minecraft's map mods; the pad's
        //  View button as Breath of the Wild's and Hollow Knight's map; a
        //  phone taps the minimap.
        toggleMap: pageAction({
            keys: ["KeyM"],
            gamepad: [farmPadButtons.toggleMap],
            description: "Opens the world map, and closes it.",
        }),
    },
    setup(world, writer) {
        //  The town's room plays none of the farm: its land, its clock and
        //  its guide stay on the page.
        if (!isPlayingAlone(world)) return;
        addTrait(writer, world, SavedLandTrait);
        addTrait(writer, world, GuideTrait);
        addTrait(writer, world, TrackedGoodTrait);
        addTrait(writer, world, TrackedStepTrait);
        addTrait(writer, world, MomentsTrait);
        addTrait(writer, world, FarmCalendarTrait);
        addTrait(writer, world, DayTallyTrait);
        addTrait(writer, world, AreaCoinsTrait);
        addTrait(writer, world, BakeryCustomersTrait);
        addTrait(writer, world, CartTrait);
        addTrait(writer, world, QuayHandLoadTrait);
        addTrait(writer, world, BestOrderTrait);
        addTrait(writer, world, NightReportTrait);
        addTrait(writer, world, SleptAtTrait);
        addTrait(writer, world, FarmMapTrait);
        addTrait(writer, world, AxePulledTrait);
        addTrait(writer, world, HoeTrait);
        addTrait(writer, world, FelledOaksTrait);
        addTrait(writer, world, UpgradesTrait);
        addTrait(writer, world, ForgedTrait);
        addTrait(writer, world, MineMilestoneTrait);
        addTrait(writer, world, MineFindsTrait);
        addTrait(writer, world, ArrivalReportTrait);
        addTrait(writer, world, WelcomeBackTrait);
        const stops = landTraits.map((trait) =>
            onTraitAdd(writer, trait, (entity, authority) => {
                if (authority) restoreLandPart(authority, world, entity);
            }),
        );
        return () => {
            for (const stop of stops) stop();
        };
    },
    systems: [
        defineSystem({
            name: "takeCropChoices",
            phase: Phase.Rules,
            description:
                "Sets the crop of the plot at whose sign each player stands, or of every plot with a sign.",
            answers: ["chooseCrop"],
            run: runAlone(takeCropChoices),
        }),
        defineSystem({
            name: "takeFarmPresses",
            phase: Phase.Rules,
            description:
                "Sows or cuts each pressed plot, and sells at each pressed stall for coins.",
            run: runAlone((step) => takeFarmPresses(step, readPlotCrop)),
        }),
        defineSystem({
            name: "growLessonWatering",
            phase: Phase.Rules,
            description:
                "Ends the home plot's growing stage at the farming lesson's watering, so the crop visibly jumps on.",
            run: runAlone(growLessonWatering),
        }),
        defineSystem({
            name: "markMouthSeams",
            phase: Phase.Rules,
            description:
                "Marks the mine's first milestone at the player's first spent cave mouth seam, which the mine's chapter's first pip reads.",
            run: runAlone(markMouthSeams),
        }),
        defineSystem({
            name: "pourWideCan",
            phase: Phase.Rules,
            description:
                "Waters every thirsty plot near each plot the player pours on, once the smith has forged the wide can.",
            run: runAlone(pourWideCan),
        }),
        defineSystem({
            name: "takeToolPulls",
            phase: Phase.Rules,
            description:
                "Pulls the axe out of the glade's stump, or the hoe out of the soil by the farm's home plot, at the player's press.",
            run: runAlone(takeToolPulls),
        }),
        defineSystem({
            name: "countGladeFells",
            phase: Phase.Rules,
            description:
                "Counts the glade's oaks the player fells, which the guide's felling goal reads.",
            run: runAlone(countGladeFells),
        }),
        defineSystem({
            name: "takeSeedBinPresses",
            phase: Phase.Rules,
            description:
                "Sells a tree seed at each pressed seed bin where the wallet covers its price.",
            run: runAlone(takeSeedBinPresses),
        }),
        defineSystem({
            name: "takeBarnPresses",
            phase: Phase.Rules,
            description:
                "Gathers the morning's eggs and milk at each pressed barn trough, or feeds its animals the presser's wheat.",
            run: runAlone(takeBarnPresses),
        }),
        layAtDawnSystem,
        defineSystem({
            name: "takeOrchardPresses",
            phase: Phase.Rules,
            description:
                "Picks a pressed orchard tree's fruit into the presser's bag, leaving the tree bare.",
            run: runAlone(takeOrchardPresses),
        }),
        defineSystem({
            name: "regrowOrchard",
            phase: Phase.Rules,
            description:
                "Bears each bare orchard tree's fruit again once its regrowth has run.",
            run: runAlone(regrowOrchard),
        }),
        defineSystem({
            name: "showOrchardFruit",
            phase: Phase.Rules,
            description:
                "Shows on each orchard tree's crown the share of its fruit it holds.",
            run: runAlone(showOrchardFruit),
        }),
        defineSystem({
            name: "takePatchSignPresses",
            phase: Phase.Rules,
            description:
                "Opens a locked plot at a press of its sign where the presser's wallet covers its price, tilling its plot.",
            run: runAlone(takePatchSignPresses),
        }),
        defineSystem({
            name: "takeCropSignPresses",
            phase: Phase.Rules,
            description:
                "Moves a village plot's crop on to the next choice at a press of its sign: wheat, carrots, corn or Auto.",
            run: runAlone(takeCropSignPresses),
        }),
        defineSystem({
            name: "takeHousePresses",
            phase: Phase.Rules,
            description:
                "Raises a village or hill house's repair a stage at a press where the presser carries that stage's coins, wood and stone.",
            run: runAlone(takeHousePresses),
        }),
        defineSystem({
            name: "takeHomeSignPresses",
            phase: Phase.Rules,
            description:
                "Sells the player their house at a press of its sign where the presser's wallet covers its price.",
            run: runAlone(takeHomeSignPresses),
        }),
        defineSystem({
            name: "takeHomePresses",
            phase: Phase.Rules,
            description:
                "Raises the player's bought house's repair a stage at a press where the presser carries that stage's coins, wood and stone.",
            run: runAlone(takeHomePresses),
        }),
        defineSystem({
            name: "takeQuayPresses",
            phase: Phase.Rules,
            description:
                "Raises the harbour quay's site a stage at a press that pays one, docking the first ship at the last, and loads the ship at a press of its berth, paying the stall's price and a full ship's bonus.",
            run: runAlone(takeQuayPresses),
        }),
        defineSystem({
            name: "takeHillPresses",
            phase: Phase.Rules,
            description:
                "Raises the harbour hill's site, the fence across its bridge, a stage at a press that pays one, opening the hill at the last.",
            run: runAlone(takeHillPresses),
        }),
        defineSystem({
            name: "takeMouthPresses",
            phase: Phase.Rules,
            description:
                "Takes a board off a mine mouth at a press that pays its stage, opening its door to its room of the mine's inside at the last.",
            run: runAlone(takeMouthPresses),
        }),
        defineSystem({
            name: "takeRubblePresses",
            phase: Phase.Rules,
            description:
                "Swings the pickaxe at a seal before a cache, the workings' rubble or the gallery's cracked wall, at a player's press, clearing it once at its last hit.",
            run: runAlone(takeRubblePresses),
        }),
        defineSystem({
            name: "takeTorchPresses",
            phase: Phase.Rules,
            description:
                "Lights each of the drift's torches a player presses, for good.",
            run: runAlone(takeTorchPresses),
        }),
        defineSystem({
            name: "takeGlowcapPresses",
            phase: Phase.Rules,
            description:
                "Picks a glowcap into the presser's bag at each pressed patch in the drift's grotto not yet picked today.",
            run: runAlone(takeGlowcapPresses),
        }),
        defineSystem({
            name: "regrowVeinAtDawn",
            phase: Phase.Rules,
            description:
                "Notes the day the gallery's vein is cut out, and brings it back whole at the first dawn after.",
            run: runAlone(regrowVeinAtDawn),
        }),
        defineSystem({
            name: "placeGeodesAtDawn",
            phase: Phase.Rules,
            description:
                "Places each room's geode for the day at each dawn, keeping one cut partway, off the spot a farmer stands on.",
            run: runAlone(placeGeodesAtDawn),
        }),
        defineSystem({
            name: "takeShelfPresses",
            phase: Phase.Rules,
            description:
                "Sets a fossil from the presser's bag on the miners' fossil shelf and pays its coins, until its six places are full.",
            run: runAlone(takeShelfPresses),
        }),
        defineSystem({
            name: "markDriftCrossed",
            phase: Phase.Rules,
            description:
                "Marks the mine chapter's fourth milestone the first step the player stands on the drift's far shore.",
            run: runAlone(markDriftCrossed),
        }),
        defineSystem({
            name: "takeCachePresses",
            phase: Phase.Rules,
            description:
                "Opens a cache of the mine's inside at a player's press and pays its coins once.",
            run: runAlone(takeCachePresses),
        }),
        defineSystem({
            name: "takeCraftStreetPresses",
            phase: Phase.Rules,
            description:
                "Raises the harbour's craft street's site a stage at a press that pays one, opening its shops and the forge at the last.",
            run: runAlone(takeCraftStreetPresses),
        }),
        defineSystem({
            name: "takeJobPresses",
            phase: Phase.Rules,
            description:
                "Gives a villager their standing job with a handshake once its workplace stands, and the job stays.",
            run: runAlone(takeJobPresses),
        }),
        defineSystem({
            name: "markMinerHired",
            phase: Phase.Rules,
            description:
                "Marks the mine's fifth milestone at the handshake that hires Isla as the miner, which the mine's chapter's fifth pip reads.",
            run: runAlone(markMinerHired),
        }),
        defineSystem({
            name: "takeLarderPresses",
            phase: Phase.Rules,
            description:
                "Fills the village bakery's larder from the presser's bag with the bread, flour, eggs, milk and apples it takes, as many as fit.",
            run: runAlone(takeLarderPresses),
        }),
        defineSystem({
            name: "takeCratePresses",
            phase: Phase.Rules,
            description:
                "Takes a job crate's goods into the presser's bag, as many as fit.",
            run: runAlone(takeCratePresses),
        }),
        defineSystem({
            name: "serveBakeryCustomers",
            phase: Phase.Rules,
            description:
                "Gives each village bakery customer the day with their visit while the baker holds her job, and sells them a pastry from her crate at the stall's price as they reach it, or counts why they took none.",
            run: runAlone(serveBakeryCustomers),
        }),
        defineSystem({
            name: "holdSeats",
            phase: Phase.Rules,
            description:
                "Keeps each villager seated at the fire facing out from its bench, through its glances round and a player near it.",
            after: [townsfolk.systems.actions, townsfolk.systems.attend],
            run: runAlone(holdSeats),
        }),
        defineSystem({
            name: "playDueActs",
            phase: Phase.Rules,
            description:
                "Plays each act a villager answers with once its moment comes, such as the keeper's hand back at a sale.",
            run: runAlone(playDueActs),
        }),
        defineSystem({
            name: "setVillagersWorking",
            phase: Phase.Rules,
            description:
                "Puts the miller and the baker to work while their workshop works, and the keeper while no trade holds her.",
            run: runAlone(setVillagersWorking),
        }),
        defineSystem({
            name: "advanceGuide",
            phase: Phase.Rules,
            description:
                "Moves the first session's guide past each goal the farm has done, such as the home plot sown, once a load is whole.",
            //  A load's villagers take their jobs back a step or more
            //  after it, so a hire read before then would read unmet.
            run: runAlone((step) => {
                if (!isLandRestoring(step.world)) advanceGuide(step);
            }),
        }),
        defineSystem({
            name: "openVillage",
            phase: Phase.Rules,
            description:
                "Opens the road to the village once the mill and the bakery stand and Hazel holds the standing job, and starts the villagers' cheer.",
            run: runAlone(openVillage),
        }),
        defineSystem({
            name: "gatherForCheer",
            phase: Phase.Rules,
            description:
                "Calls the villagers who work a place to the stall to cheer the road's opening, and back to their work once its moment ends.",
            run: runAlone(gatherForCheer),
        }),
        defineSystem({
            name: "resumeSavedJob",
            phase: Phase.Rules,
            description:
                "Gives the villager back the standing job a save kept, with the goods she carried.",
            run: runAlone(resumeSavedJob),
        }),
        //  After the presses and the save's job, so a job given or brought
        //  back sends her out that step.
        defineSystem({
            name: "giveJobWork",
            phase: Phase.Rules,
            description:
                "Sends the villager who holds the standing job to its next step: bread to the crate, the bakery, the mill, or a plot.",
            run: runAlone(giveJobWork),
        }),
        defineSystem({
            name: "resumeHour",
            phase: Phase.Rules,
            description:
                "Puts the day clock at the hour a save kept, once the clock stands.",
            run: runAlone(resumeHour),
        }),

        //  Not while the save still gives back the job or the hour, as a
        //  farm read half restored shows Hazel idle mid-job.
        defineSystem({
            name: "advanceMoments",
            phase: Phase.Rules,
            //  Before the wake, which clears the door a night was slept at,
            //  so a lesson reads which door it was.
            after: [sleeps.systems.stepSleep],
            before: [wakeFarmSystem],
            answers: ["endCue", "endWelcome", "replayLessons"],
            description:
                "Ends each cue its player closed, takes the welcome card's choice and the menu's replay row, then marks each of the guide's moments due as the farm first needs it, such as a request for carrots, and done once its thing is done, once a load is whole.",
            run: runAlone((step) => {
                //  Read before the closes, so a lesson behind a cue closed
                //  this step has not been seen.
                const shown = readShownMoments(step.world);
                takeCueEnds(step);
                if (!isLandRestoring(step.world)) advanceMoments(step, shown);
            }),
        }),
        defineSystem({
            name: "turnWeather",
            phase: Phase.Rules,
            description:
                "Turns the farm's day at each dawn, draws its weather, and sets the weather the hour stands in.",
            run: runAlone(turnWeather),
        }),
        //  After the hour is back and the day turned, so a ship docks and
        //  sails by the clock a load or a wake stands at.
        defineSystem({
            name: "settleQuays",
            phase: Phase.Rules,
            description:
                "Sails the ship at the harbour quay at its hour with what was loaded, and docks the day's ship from its dock hour to its sail hour, once the land is whole.",
            run: runAlone((step) => {
                if (!isLandRestoring(step.world)) settleQuays(step);
            }),
        }),
        runCartSystem,
        //  After the cart, so a trip missed or loaded on this step sets
        //  Tobin's day on it.
        defineSystem({
            name: "setTobinDay",
            phase: Phase.Rules,
            description:
                "Keeps Tobin at the farm's crate through a missed cart trip's hours, and gives him his own day back once a trip loads.",
            after: [runCartSystem],
            run: runAlone((step) => {
                if (!isLandRestoring(step.world)) setTobinDay(step);
            }),
        }),
        settleLoadedMapsSystem,
        //  After the load's settle, in its step, so no save keeps the
        //  wallet it paid beside the loaded record of the stock and the
        //  time it spent.
        defineSystem({
            name: "endLoadCheckpoint",
            phase: Phase.Rules,
            description:
                "Stops a save writing the record a load brought back once the load's jobs and hour stand given back and every map has settled.",
            after: [settleLoadedMapsSystem],
            run: runAlone(endLoadCheckpoint),
        }),
        //  After the cart, so a trip or an unload due by now sees the crate
        //  and the larder as they stood at its hour, and not the room a
        //  purchase of this step adds. Listed here, as a system named after
        //  another pulls it forward in the list.
        defineSystem({
            name: "takeUpgradePurchases",
            phase: Phase.Rules,
            description:
                "Buys the next step of an upgrade at its shop on the craft street, where the street stands, the shop keeps its hours, the buyer stands at its counter and the wallet covers the step.",
            answers: ["buyUpgrade"],
            after: [runCartSystem],
            run: runAlone(takeUpgradePurchases),
        }),
        defineSystem({
            name: "takeForgings",
            phase: Phase.Rules,
            description:
                "Forges a tool at the harbour's forge, where the craft street stands, the smith keeps the shops' hours, the buyer stands at the anvil, the tool is not forged yet and the bag and the wallet cover its ore and coins.",
            answers: ["forgeTool"],
            run: runAlone(takeForgings),
        }),
        defineSystem({
            name: "takeCartPresses",
            phase: Phase.Rules,
            description:
                "Gives Tobin the cart's job with a handshake at a press on him, once Hazel holds the farm's job, and the job stays.",
            run: runAlone(takeCartPresses),
        }),
        defineSystem({
            name: "takeHarbourOrder",
            phase: Phase.Rules,
            description:
                "Fills the harbour merchant's large order at a press from a bag that holds it, pays it and opens the road to the harbour with its cheer, or turns the press away with what it lacks.",
            run: runAlone(takeHarbourOrder),
        }),
        defineSystem({
            name: "openMine",
            phase: Phase.Rules,
            description:
                "Opens the road to the mine once Posy and Corin hold their jobs, Isla lives on the hill, Corin has loaded a ship and the craft street stands, and starts its cheer.",
            run: runAlone(openMine),
        }),
        defineSystem({
            name: "sprinklePlots",
            phase: Phase.Rules,
            description:
                "Waters each plot's stage as its wait begins, on a map the tinker's sprinklers reach.",
            run: runAlone(sprinklePlots),
        }),
        defineSystem({
            name: "rainOnPlots",
            phase: Phase.Rules,
            description:
                "Waters every open plot while it rains, as a can does.",
            run: runAlone(rainOnPlots),
        }),
        defineSystem({
            name: "markBedtime",
            phase: Phase.Rules,
            description:
                "Marks each door to sleep at, the farmhouse's and the inn's, as offering a sleep from the evening until the morning.",
            run: runAlone(markBedtime),
        }),
        defineSystem({
            name: "takeDoorPresses",
            phase: Phase.Rules,
            description:
                "Starts a sleep at each pressed door that offers one, its price paid from the presser's wallet, or refuses a press short of it.",
            run: runAlone(takeDoorPresses),
        }),
        wakeFarmSystem,
        countNightsAwaySystem,
        uncountClockHeldSystem,
        defineSystem({
            name: "returnPastShutGate",
            phase: Phase.Rules,
            description:
                "Stands the player's character found past the map's shut road gate, as a save from before the gate reached past its posts restores one, back on the gate's near side.",
            run: runAlone(returnPastShutGate),
        }),
        defineSystem({
            name: "armRoads",
            phase: Phase.Rules,
            description:
                "Arms each road no character stands on, so a character loaded onto a road walks off it first.",
            run: runAlone(armRoads),
        }),
        defineSystem({
            name: "takeRoads",
            phase: Phase.Rules,
            description:
                "Takes the player to the map a road leads to as their character walks onto it, keeping the map they leave.",
            run: runAlone(takeRoads),
        }),
        defineSystem({
            name: "takeTravels",
            phase: Phase.Rules,
            description:
                "Takes the player from the signpost they stand at to the signpost of a map they have stood on, keeping the map they leave.",
            answers: ["travel", "travelByMap"],
            run: runAlone(takeTravels),
        }),
        defineSystem({
            name: "takeTownTrips",
            phase: Phase.Rules,
            description:
                "Sends the player who picks the town, at a signpost or in the menu, into a town every player shares.",
            answers: ["goToTown"],
            run: runAlone(takeTownTrips),
        }),
        defineSystem({
            name: "hearTownRefusals",
            phase: Phase.Rules,
            description:
                "Plays the refusal for a trip to town the platform refused, which leaves the player where they stood.",
            run: runAlone(hearTownRefusals),
        }),
        defineSystem({
            name: "takeOutLeftPresses",
            phase: Phase.Rules,
            description:
                "Takes every press of a map the player has left out of play, so nothing the page sends before its scene unmounts changes the land the save already kept.",
            run: runAlone(takeOutLeftPresses),
        }),
        defineSystem({
            name: "trackGoods",
            phase: Phase.Rules,
            answers: ["trackGood", "trackStep"],
            description:
                "Tracks or clears the good its player pressed a track icon on, and clears the track once the bag holds enough of it. Leads to or stops the Route step its player pressed, and marks it done once each of its steps is.",
            run: runAlone(takeTrackPresses),
        }),
        defineSystem({
            name: "endWelcomeBack",
            phase: Phase.Rules,
            answers: ["endWelcomeBack"],
            description:
                "Stands down the card of what the villagers did while the game stood closed at its player's close.",
            run: runAlone(takeWelcomeBackEnds),
        }),
        defineSystem({
            name: "endArrivalReport",
            phase: Phase.Rules,
            description:
                "Stands down the card of what a map ran while the player was away once its seconds have run.",
            run: runAlone(endArrivalReport),
        }),
        //  Last, so it reads every sale, fill and take this step made.
        defineSystem({
            name: "tallyTheDay",
            phase: Phase.Rules,
            description:
                "Counts each sale, request filled and item taken into the bag since the last wake, for the night's report, but a load's own catch-up, which its welcome-back card counts.",
            run: runAlone((step) => {
                if (!isLoadUntallied(step)) tallyTheDay(step);
            }),
        }),
        defineSystem({
            name: "creditEventCoins",
            phase: Phase.Rules,
            description:
                "Counts the coins of each stall sale and each request the village board filled toward the map the player stands on, for the world map's coin chip.",
            run: runAlone(creditEventCoins),
        }),
    ],
}));
