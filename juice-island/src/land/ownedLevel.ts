import {
    createQuery,
    defineSystem,
    definePlugin,
    defineTrait,
    findEntity,
    Phase,
    Reach,
    readTrait,
    readUnixSeconds,
    removeTrait,
    setTrait,
    type AuthoritativeStep,
    type World,
} from "@spawnite/engine/core";
import { PieceTrait } from "@spawnite/engine/building";
import { plotPurchases } from "../juice/chain";
import {
    CounterTrait,
    findCounter,
    findSocket,
    readHelpers,
    SocketTrait,
} from "../juice/stations";
import { IslandUpgrade } from "../juice/recipes";
import {
    islandUpgrades,
    isUpgradeOwned,
    JuiceryTrait,
    readIslandLevel,
    type Juicery,
} from "../juice/upgrades";
import { HelperTraining } from "../workers/helpers";
import { sockets, westBare } from "./layout";
import {
    findNextLevel,
    findOpeningLevel,
    IslandFeature,
    LevelGoal,
} from "./levels";
import { readPavilion } from "../juice/pavilion";
import { readBrand } from "../brand/brandRecord";
import { Palette } from "../brand/palettes";
import { readBottleBook } from "../juice/bottleBook";
import { calculateFairWindow, readFestival } from "../dock/festival";
import { readTrail } from "../trail/trail";
import { findStand, StandTrait } from "../juice/stand";

//  An island saved before it reached a level, such as one saved before
//  the levels, loads at the level its holdings need, so nothing it owns
//  stands hidden. Nothing in play owns a part before its level, so on a
//  later load this changes nothing.

/** On the Juicery from its spawn until the island's first step, which
 *  raises its level to what its holdings need. Kept by no save. */
export const LevelUnsettledTrait = defineTrait(
    "islandLevelUnsettled",
    {},
    { reach: Reach.Authority },
);

/** Whether the island planted a tree in the west bare plot. */
function hasWestBareTree(world: World) {
    return sockets.some((socket, index) => {
        const entity = socket.plot === westBare && findSocket(world, index);
        return !!entity && !!readTrait(entity, SocketTrait)?.planted;
    });
}

/** Whether the island hired, trained or kept a worker. */
function hasWorkers(world: World) {
    const helpers = readHelpers(world);
    if (!helpers) return false;
    return (
        helpers.workers > 0 ||
        helpers.pickedPlots > 0 ||
        helpers.pressers > 0 ||
        helpers.bottlers > 0 ||
        helpers.pickerTraining !== HelperTraining.None ||
        helpers.presserTraining !== HelperTraining.None ||
        helpers.bottlerTraining !== HelperTraining.None
    );
}

const pieceQuery = createQuery(PieceTrait);

/** Whether `fair` is the one the clock holds now, so its count goes on;
 *  an expired one's marks count through the festival's own lists. */
function isFairOn(world: World, fair: { number: number } | null) {
    const window = calculateFairWindow(readUnixSeconds(world));
    return !!fair && window.isOpen && fair.number === window.number;
}

function readStand(world: World) {
    const stand = findStand(world);
    return stand && readTrait(stand, StandTrait);
}

/** Whether the island holds any part of the north terrace and the shore
 *  that no upgrade's row names: the Mangrove Cooler the trail's pages
 *  teach, the pavilion begun or a bottle delivered to it, the brand set,
 *  the book, the fair on now or a fair's marks, a stand's rush, the
 *  trail walked, or a palm. */
function hasShore(world: World, juicery: Juicery) {
    const brand = readBrand(world);
    const festival = readFestival(world);
    const trail = readTrail(world);
    const pavilion = readPavilion(world);
    const stand = readStand(world);
    return (
        juicery.mangroveCooler ||
        (!!pavilion &&
            (pavilion.built > 0 ||
                pavilion.delivered.some((count) => count > 0))) ||
        (stand?.rushes ?? 0) > 0 ||
        (!!brand &&
            (brand.name !== "" ||
                brand.signature !== "" ||
                brand.palette !== Palette.Classic)) ||
        (readBottleBook(world)?.filled.length ?? 0) > 0 ||
        (!!festival &&
            (isFairOn(world, festival.fair) ||
                festival.plaques.length > 0 ||
                festival.labels.length > 0 ||
                festival.pennants.length > 0)) ||
        (!!trail && (trail.tides.length > 0 || trail.found.length > 0)) ||
        !!findEntity(world, pieceQuery)
    );
}

const upgrades = Object.values(IslandUpgrade);

/** The level an upgrade needs: its own part's, and that of each upgrade
 *  it needs first, so Mango Tango, a recipe that needs the mango, needs
 *  the mango's level. */
function readUpgradeLevel(upgrade: IslandUpgrade): number {
    const { feature, needs } = islandUpgrades[upgrade];
    const level = findOpeningLevel(feature);
    return needs ? Math.max(level, readUpgradeLevel(needs)) : level;
}

/** The level the island's holdings need: the highest level that opens a
 *  part it owns, an upgrade's by the upgrade's row, and its own level at
 *  least. */
export function readOwnedLevel(world: World, juicery: Juicery) {
    let level = readIslandLevel(juicery);
    for (const upgrade of upgrades)
        if (isUpgradeOwned(juicery, upgrade))
            level = Math.max(level, readUpgradeLevel(upgrade));
    if (hasShore(world, juicery))
        level = Math.max(level, findOpeningLevel(IslandFeature.Island));
    if (hasWestBareTree(world))
        level = Math.max(level, findOpeningLevel(IslandFeature.WestSide));
    if (hasWorkers(world))
        level = Math.max(level, findOpeningLevel(IslandFeature.Workers));
    return level;
}

const unsettledQuery = createQuery(JuiceryTrait, LevelUnsettledTrait);

/** The purchases of the plots that hold a tree, so an island saved
 *  before its plots were for sale, or with no Juicery record, keeps its
 *  trees standing. Nothing plants a plot before its purchase, so on a
 *  later load it names nothing new. */
function readPlantedPurchases(world: World): Partial<Juicery> {
    const bought: Partial<Juicery> = {};
    sockets.forEach(({ plot }, index) => {
        const purchase = plotPurchases.get(plot);
        const entity = purchase && findSocket(world, index);
        if (entity && readTrait(entity, SocketTrait)?.planted)
            bought[islandUpgrades[purchase].field] = true;
    });
    return bought;
}

/** The goal's count, and the counter's bottles at least at the level that
 *  opens the counter, where the next goal counts bottles sold: the
 *  counter's lifetime count has sold only toward that goal there, so the
 *  two agree but on an island saved at version 5, whose Juicery kept no
 *  count of them. A later goal of bottles keeps its own count. */
function readGoalCount(world: World, juicery: Juicery) {
    if (
        juicery.level !== findOpeningLevel(IslandFeature.Juicery) ||
        findNextLevel(juicery.level)?.goal?.kind !== LevelGoal.BottlesSold
    )
        return juicery.goalCount;
    const counter = findCounter(world);
    const sold = (counter && readTrait(counter, CounterTrait)?.sold) ?? 0;
    return Math.max(juicery.goalCount, sold);
}

/** On the island's first step, once every record of its load restored,
 *  marks each plot that holds a tree bought and raises the Juicery's
 *  level to what the island owns, its goal's count started again where
 *  it rose. */
function settleOwnedLevel(step: AuthoritativeStep) {
    const entity = findEntity(step.world, unsettledQuery);
    if (!entity) return;
    removeTrait(step, entity, LevelUnsettledTrait);
    const saved = readTrait(entity, JuiceryTrait);
    if (!saved) return;
    const bought = readPlantedPurchases(step.world);
    const juicery = { ...saved, ...bought };
    const level = readOwnedLevel(step.world, juicery);
    setTrait(
        step,
        entity,
        JuiceryTrait,
        level > saved.level
            ? { ...bought, level, goalCount: 0 }
            : { ...bought, goalCount: readGoalCount(step.world, saved) },
    );
}

export const ownedLevel = definePlugin(() => ({
    name: "owned-level",
    systems: [
        defineSystem({
            name: "settle",
            phase: Phase.Rules,
            description:
                "Raises a loaded island's level to what it owns, on its first step.",
            run: settleOwnedLevel,
        }),
    ],
}))();
