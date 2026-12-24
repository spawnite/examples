import {
    calculateBottlePrice,
    SocketTrait,
    PlantedTreeTrait,
    PressTrait,
    CounterTrait,
    SoldTrait,
    TreasuryTrait,
    createReceipt,
    TreePlantedEvent,
    OpeningStep,
    helpersQuery,
    helperQuery,
    findJuicery,
    readJuicery,
    isTreasuryOpenTo,
    findPressPart,
    findSocket,
    countPlantedTrees,
    readHelpers,
} from "./stations";
import {
    createQuery,
    defineCommand,
    defineSystem,
    definePlugin,
    emitEvent,
    findEntity,
    integer,
    measureLength,
    oneOf,
    maxCommandBurst,
    maxCommandsPerSecond,
    Phase,
    readCommands,
    readEach,
    readField,
    readTrait,
    addOrSetTrait,
    addTrait,
    setTrait,
    transact,
    TransformTrait,
    type AuthoritativeStep,
    type Authority,
    type Entity,
    type PlayerEntity,
    MovementTrait,
    type World,
} from "@spawnite/engine/core";
import { TutorialsTrait } from "@spawnite/engine/tutorials";
import {
    CargoRefusal,
    countCargo,
    removeCargo,
    CarrierTrait,
    setCarryCapacity,
    type CargoHandle,
    type CargoTransferCheckContext,
    type CargoTransferContext,
} from "@spawnite/engine/carrying";
import type { Vector3Like } from "three";
import {
    calculateHirePrice,
    countHired,
    HelperJob,
    HelperTraining,
    HelpersTrait,
    HopperSide,
    isPlotPicked,
    jobTrainings,
    pickerPlots,
    readTraining,
    hireSpeed,
    trainedCapacity,
    trainedSpeed,
    trainingFields,
    trainingPrices,
    findCreditedPlayer,
} from "../workers/helpers";
import {
    addContribution,
    IslandAction,
    writeIslandLog,
} from "../records/islandRecord";
import { calculateGrowthSeconds } from "../weather/weather";
import {
    findNextLevel,
    IslandFeature,
    LevelGoal,
    type LevelGoalRow,
    topLevel,
} from "../land/levels";
import {
    eastOranges,
    type Fruit,
    mangoTerrace,
    northEastLimes,
    presses,
    sockets,
    southEastPlot,
    westBare,
    westOranges,
    type Zone,
} from "../land/layout";
import { basketCapacity } from "./cargo";
import { IslandUpgrade, Recipe, fruits, bottlePrices } from "./recipes";
import {
    mostTreePrice,
    mostHirePrice,
    calculateTreePrice,
    isFruitOpen,
    JuiceryTrait,
    type Juicery,
    islandUpgrades,
    isRecipeLearned,
    isUpgradeOwned,
    readIslandLevel,
    isFeatureOpen,
    isPressOpen,
} from "./upgrades";
import { growTrees } from "./harvest";
import { countOpenPresses, pickerSockets, findHopper } from "./hoppers";
import { FruitStandTrait } from "./stationUsers";
import { holdHandles, pressFruit } from "./presses";
import {
    addSaleItem,
    creditTreasury,
    payOpeningStep,
    readTreasury,
    calculateStandPrice,
} from "./treasury";
import { pickForHelpers, landPicks, countCrate } from "./picking";

/** The plots the island buys before they stand, and the purchase that
 *  opens each; every other plot stands from the start. Keyed by zone, so
 *  a list of the layout's zones reads it as it is. */
export const plotPurchases: ReadonlyMap<Zone, IslandUpgrade> = new Map([
    [westOranges, IslandUpgrade.OrangeOrchard],
    [northEastLimes, IslandUpgrade.NorthEastLimes],
    [eastOranges, IslandUpgrade.EastOranges],
    [southEastPlot, IslandUpgrade.SouthEastPlot],
    [mangoTerrace, IslandUpgrade.MangoOrchard],
]);

/** The plots that wait for an island level rather than a purchase: the
 *  west bare plot. The west lime plot stands from level 1. */
const levelPlots: ReadonlyMap<Zone, IslandFeature> = new Map([
    [westBare, IslandFeature.WestSide],
]);

/** Whether `plot` stands: its level reached, and bought, or never for
 *  sale, as every zone of the layout but a plot for sale is. */
export function isPlotOpen(juicery: Juicery | undefined, plot: Zone) {
    const feature = levelPlots.get(plot);
    if (feature && !isFeatureOpen(juicery, feature)) return false;
    const purchase = plotPurchases.get(plot);
    return !purchase || (!!juicery && isUpgradeOwned(juicery, purchase));
}

/** Whether the island may plant socket `socket`: its plot stands and its
 *  fruit is open. */
export function isSocketOpen(juicery: Juicery | undefined, socket: number) {
    const { plot, fruit } = sockets[socket];
    return isPlotOpen(juicery, plot) && isFruitOpen(juicery, fruit);
}

/** Why the room refuses a tree the shop asked for. */
export enum PlantRefusal {
    /** The socket opens planted, or a tree stands in it. */
    Taken = "taken",
    /** The treasury holds less than the tree's price. */
    TooPoor = "too-poor",
    /** The next tree's price is no longer the one the player agreed to,
     *  as when a crewmate bought a tree first. */
    PriceChanged = "price-changed",
    /** A visitor on a player's island helps but never spends its
     *  treasury. */
    Visitor = "visitor",
    /** The socket's plot or its fruit is not open: its purchase waits in
     *  the shop. */
    Locked = "locked",
}

/** A tree planted in `socket` by `planter`. */
export interface PlantedOptions {
    socket: number;
    planter: PlayerEntity;
}

/** Says a tree was planted, bought or from a cutting: the event, and the
 *  planter's `PlantedTreeTrait` where this is the planter's first tree of
 *  the visit in the tutorials' run, which the walk step points beside. */
export function notePlanted(step: AuthoritativeStep, options: PlantedOptions) {
    const { planter, socket } = options;
    emitEvent(step, TreePlantedEvent, options);
    const run = readTrait(planter, TutorialsTrait)?.run ?? 0;
    const latched = readTrait(planter, PlantedTreeTrait);
    if (latched?.run === run) return;
    addOrSetTrait(step, planter, PlantedTreeTrait, { socket, run });
}

/** Plants each tree the shop buys, in one transaction against the
 *  treasury, at the next tree's price. */
function plantTrees(step: AuthoritativeStep) {
    const now = calculateGrowthSeconds(step.world);
    for (const command of readCommands(step, chain.commands.plantTree)) {
        const { socket: index, price: agreed } = command.payload;
        const { fruit } = sockets[index];
        const tree = findSocket(step.world, index);
        const socket = tree && readTrait(tree, SocketTrait);
        const held = readTreasury(step.world);
        const price = calculateTreePrice(countPlantedTrees(step.world));
        if (!isTreasuryOpenTo(step.world, command.player))
            command.refuse(PlantRefusal.Visitor);
        else if (!tree || !socket || socket.planted)
            command.refuse(PlantRefusal.Taken);
        else if (!isSocketOpen(readJuicery(step.world), index))
            command.refuse(PlantRefusal.Locked);
        else if (agreed !== price) command.refuse(PlantRefusal.PriceChanged);
        else if (!held || held.coins < price)
            command.refuse(PlantRefusal.TooPoor);
        else {
            const { treasury, coins } = held;
            transact(step, () => {
                setTrait(step, treasury, TreasuryTrait, {
                    coins: coins - price,
                });
                setTrait(step, tree, SocketTrait, {
                    planted: true,
                    fruit,
                    growStartedAtSeconds: now,
                });
                notePlanted(step, { socket: index, planter: command.player });
                writeIslandLog(step, step.world, {
                    player: command.player,
                    action: IslandAction.Planted,
                    thing: fruit,
                });
                payOpeningStep(step, step.world, OpeningStep.TreePlanted);
            });
            command.accept();
        }
    }
}

/** Why the room refuses a press upgrade the shop asked for. */
export enum IslandUpgradeRefusal {
    /** The island owns it already. */
    Owned = "owned",
    /** It needs an upgrade the island does not own yet. */
    Locked = "locked",
    /** The treasury holds less than its price. */
    TooPoor = "too-poor",
    /** A visitor on a player's island helps but never spends its
     *  treasury. */
    Visitor = "visitor",
    /** A blend waits for the recipe board, which the second boat opens
     *  as it casts off. */
    BoardClosed = "board-closed",
    /** The island's level does not sell it yet. */
    Level = "level",
}

/** Sets each island upgrade the shop buys, in one transaction against the
 *  treasury. */
function buyIslandUpgrades(step: AuthoritativeStep) {
    for (const command of readCommands(step, chain.commands.buyIslandUpgrade)) {
        const { field, price, needs, needsBoard, feature } =
            islandUpgrades[command.payload.upgrade];
        const juicery = findJuicery(step.world);
        const owned = juicery && readTrait(juicery, JuiceryTrait);
        const held = readTreasury(step.world);
        if (!isTreasuryOpenTo(step.world, command.player))
            command.refuse(IslandUpgradeRefusal.Visitor);
        else if (!juicery || !owned || owned[field])
            command.refuse(IslandUpgradeRefusal.Owned);
        else if (!isFeatureOpen(owned, feature))
            command.refuse(IslandUpgradeRefusal.Level);
        else if (needs && !isUpgradeOwned(owned, needs))
            command.refuse(IslandUpgradeRefusal.Locked);
        else if (needsBoard && !owned.recipeBoard)
            command.refuse(IslandUpgradeRefusal.BoardClosed);
        else if (!held || held.coins < price)
            command.refuse(IslandUpgradeRefusal.TooPoor);
        else {
            const { treasury, coins } = held;
            transact(step, () => {
                setTrait(step, treasury, TreasuryTrait, {
                    coins: coins - price,
                });
                setTrait(step, juicery, JuiceryTrait, { [field]: true });
                writeIslandLog(step, step.world, {
                    player: command.player,
                    action: IslandAction.Bought,
                    thing: command.payload.upgrade,
                });
            });
            command.accept();
        }
    }
}

/** Why the room refuses an "Upgrade island" the shop asked for. */
export enum LevelRefusal {
    /** The island stands at that level already, or the table holds no
     *  higher one. */
    Reached = "reached",
    /** The level asked for is not the next one. */
    NotNext = "not-next",
    /** The level before has not met its goal yet. */
    Goal = "goal",
    TooPoor = "too-poor",
    Visitor = "visitor",
}

/** How far the island has come toward its next level's goal: the count
 *  so far, capped at the goal's, and the goal's count. Null at the top
 *  level. */
export function readLevelProgress(world: World) {
    const progress = readGoalProgress(readJuicery(world));
    return progress && { done: progress.done, goal: progress.count };
}

/** What the island's next level's goal counts, the count so far, capped
 *  at the goal's, and the goal's count. Null at the top level. */
export function readGoalProgress(juicery: Juicery | undefined) {
    const goal = findNextLevel(readIslandLevel(juicery))?.goal;
    if (!goal) return null;
    const done = Math.min(juicery?.goalCount ?? 0, goal.count);
    return { kind: goal.kind, done, count: goal.count };
}

/** Counts `count` of `kind` toward the island's next level's goal, when
 *  that goal counts `kind`; any other is not the level's to count. */
export function countLevelGoal(
    writer: Authority,
    world: World,
    { kind, count }: LevelGoalRow,
) {
    const juicery = findJuicery(world);
    const owned = juicery && readTrait(juicery, JuiceryTrait);
    if (!juicery || !owned || count <= 0) return;
    if (findNextLevel(owned.level)?.goal?.kind !== kind) return;
    setTrait(writer, juicery, JuiceryTrait, {
        goalCount: owned.goalCount + count,
    });
}

/** Whether the island's next level's goal is met, so "Upgrade island"
 *  is for sale. False at the top level. */
export function isLevelGoalMet(world: World) {
    const progress = readLevelProgress(world);
    return !!progress && progress.done >= progress.goal;
}

/** Raises the island a level for each "Upgrade island" the shop buys, in
 *  one transaction against the treasury, once its goal is met. */
function buyIslandLevels(step: AuthoritativeStep) {
    for (const command of readCommands(step, chain.commands.upgradeIsland)) {
        const juicery = findJuicery(step.world);
        const owned = juicery && readTrait(juicery, JuiceryTrait);
        const level = readIslandLevel(owned);
        const next = findNextLevel(level);
        const held = readTreasury(step.world);
        if (!isTreasuryOpenTo(step.world, command.player))
            command.refuse(LevelRefusal.Visitor);
        else if (!juicery || !next || command.payload.level <= level)
            command.refuse(LevelRefusal.Reached);
        else if (command.payload.level !== level + 1)
            command.refuse(LevelRefusal.NotNext);
        else if (!isLevelGoalMet(step.world)) command.refuse(LevelRefusal.Goal);
        else if (!held || held.coins < next.price)
            command.refuse(LevelRefusal.TooPoor);
        else {
            const { treasury, coins } = held;
            transact(step, () => {
                setTrait(step, treasury, TreasuryTrait, {
                    coins: coins - next.price,
                });
                setTrait(step, juicery, JuiceryTrait, {
                    level: level + 1,
                    goalCount: 0,
                });
                writeIslandLog(step, step.world, {
                    player: command.player,
                    action: IslandAction.Leveled,
                    thing: `${level + 1}`,
                });
            });
            command.accept();
        }
    }
}

/** Why the room refuses a recipe the board set on a press. */
export enum RecipeRefusal {
    /** A visitor on a player's island helps but sets none of its
     *  presses. */
    Visitor = "visitor",
    /** The press does not stand yet: it waits for its purchase. */
    PressUnavailable = "press-unavailable",
    /** The island has not learned the blend. */
    Unlearned = "unlearned",
}

/** Sets each press to the recipe the board sends. The press has already
 *  pressed this step under its old recipe; a press with no batch in its
 *  vat drops the time it had run on a plain bottle not yet poured, so no
 *  plain time counts toward a blend. */
function setPressRecipes(step: AuthoritativeStep) {
    for (const command of readCommands(step, chain.commands.setPressRecipe)) {
        const { press: index, recipe } = command.payload;
        const juicery = readJuicery(step.world);
        const press = findHopper(step.world, {
            press: index,
            side: HopperSide.West,
        });
        const vat = findPressPart(step.world, { part: "vat", press: index });
        if (!isTreasuryOpenTo(step.world, command.player))
            command.refuse(RecipeRefusal.Visitor);
        else if (!press || !vat || !isPressOpen(juicery, index))
            command.refuse(RecipeRefusal.PressUnavailable);
        else if (!isRecipeLearned(juicery, recipe))
            command.refuse(RecipeRefusal.Unlearned);
        else {
            if (readField(press, PressTrait, "recipe") !== recipe) {
                setTrait(step, press, PressTrait, {
                    recipe,
                    ...(countCargo(vat) === 0 && { startedAtSeconds: 0 }),
                });
                writeIslandLog(step, step.world, {
                    player: command.player,
                    action: IslandAction.SetRecipe,
                    thing: `${index}:${recipe}`,
                });
            }
            command.accept();
        }
    }
}

/** Why the room refuses a hire the shop asked for. */
export enum HireRefusal {
    /** Every place the job works has its islander. */
    Full = "full",
    /** The next hire's price is no longer the one the player agreed to,
     *  as when a crewmate hired first. */
    PriceChanged = "price-changed",
    /** The treasury holds less than the hire's price. */
    TooPoor = "too-poor",
    /** A visitor on a player's island helps but never spends its
     *  treasury. */
    Visitor = "visitor",
    /** The island's level does not sell workers yet. */
    Level = "level",
}

/** Why the room refuses a training the shop asked for. */
export enum TrainingRefusal {
    /** The island has hired none of the job yet. */
    NotHired = "not-hired",
    /** The training is not one the job takes. */
    WrongJob = "wrong-job",
    /** The job took its training already. */
    Trained = "already-trained",
    /** The treasury holds less than the training's price. */
    TooPoor = "too-poor",
    /** A visitor on a player's island helps but never spends its
     *  treasury. */
    Visitor = "visitor",
}

/** Hires each islander the shop asks for, in one transaction against the
 *  treasury, at the next hire's price, for the place the next one takes. */
function hireHelpers(step: AuthoritativeStep) {
    for (const command of readCommands(step, chain.commands.hireHelper)) {
        const { job, place: asked, price: agreed } = command.payload;
        const entity = findEntity(step.world, helpersQuery);
        const helpers = entity && readTrait(entity, HelpersTrait);
        const place = isHirePlace(step.world, job, asked) ? asked : null;
        const held = readTreasury(step.world);
        const price = calculateHirePrice(job, countHired(helpers, job));
        if (!isTreasuryOpenTo(step.world, command.player))
            command.refuse(HireRefusal.Visitor);
        else if (!isFeatureOpen(readJuicery(step.world), IslandFeature.Workers))
            command.refuse(HireRefusal.Level);
        else if (!entity || !helpers || place === null)
            command.refuse(HireRefusal.Full);
        else if (agreed !== price) command.refuse(HireRefusal.PriceChanged);
        else if (!held || held.coins < price)
            command.refuse(HireRefusal.TooPoor);
        else {
            const { treasury, coins } = held;
            transact(step, () => {
                setTrait(step, treasury, TreasuryTrait, {
                    coins: coins - price,
                });
                setTrait(
                    step,
                    entity,
                    HelpersTrait,
                    job === HelperJob.Picker
                        ? { pickedPlots: helpers.pickedPlots | (1 << place) }
                        : job === HelperJob.Presser
                          ? { pressers: helpers.pressers + 1 }
                          : { bottlers: helpers.bottlers + 1 },
                );
                writeIslandLog(step, step.world, {
                    player: command.player,
                    action: IslandAction.Hired,
                    thing: job,
                });
            });
            command.accept();
        }
    }
}

/** Trains each job the shop asks for, in one transaction against the
 *  treasury, at the job's price. */
function buyHelperTrainings(step: AuthoritativeStep) {
    for (const command of readCommands(
        step,
        chain.commands.buyHelperTraining,
    )) {
        const { job, training } = command.payload;
        const entity = findEntity(step.world, helpersQuery);
        const helpers = entity && readTrait(entity, HelpersTrait);
        const held = readTreasury(step.world);
        const price = trainingPrices[job];
        if (!isTreasuryOpenTo(step.world, command.player))
            command.refuse(TrainingRefusal.Visitor);
        else if (!entity || !helpers || countHired(helpers, job) === 0)
            command.refuse(TrainingRefusal.NotHired);
        else if (!jobTrainings[job].includes(training))
            command.refuse(TrainingRefusal.WrongJob);
        else if (readTraining(helpers, job) !== HelperTraining.None)
            command.refuse(TrainingRefusal.Trained);
        else if (!held || held.coins < price)
            command.refuse(TrainingRefusal.TooPoor);
        else {
            const { treasury, coins } = held;
            transact(step, () => {
                setTrait(step, treasury, TreasuryTrait, {
                    coins: coins - price,
                });
                setTrait(step, entity, HelpersTrait, {
                    [trainingFields[job]]: training,
                });
                writeIslandLog(step, step.world, {
                    player: command.player,
                    action: IslandAction.Trained,
                    thing: `${job}:${training}`,
                });
            });
            command.accept();
        }
    }
}

/** Gives each hire its job's carry and walk, trained or not, where it
 *  stands, so a training bought mid-trip keeps the hire's goods and
 *  route. A capacity lowered under a load keeps the load. */
function equipHelpers(step: AuthoritativeStep) {
    const helpers = readHelpers(step.world);
    readEach(step.world, helperQuery, ([helper], hire) => {
        const training = readTraining(helpers, helper.job);
        const capacity =
            training === HelperTraining.Capacity
                ? trainedCapacity
                : basketCapacity;
        const speed =
            training === HelperTraining.Speed ? trainedSpeed : hireSpeed;
        const carrier = readTrait(hire, CarrierTrait);
        if (carrier && carrier.capacity !== capacity)
            setCarryCapacity(step, hire, capacity);
        if (readField(hire, MovementTrait, "speed") !== speed)
            setTrait(step, hire, MovementTrait, { speed });
    });
}

/** The place the next hire of `job` takes, or null where none has work: a
 *  picker the first of `pickerPlots` with a tree and no picker, and a
 *  presser or a bottler the next press that stands. */
export function findNextHire(world: World, job: HelperJob): number | null {
    const helpers = readHelpers(world);
    if (job !== HelperJob.Picker) {
        const hired = countHired(helpers, job);
        return hired < countOpenPresses(readJuicery(world)) ? hired : null;
    }
    const plot = pickerSockets.findIndex(
        (plotSockets, index) =>
            !(helpers && isPlotPicked(helpers, index)) &&
            plotSockets.some((socket) => {
                const tree = findSocket(world, socket);
                return !!tree && readField(tree, SocketTrait, "planted");
            }),
    );
    return plot === -1 ? null : plot;
}

/** Whether a hire of `job` may work `place`: a picker an unpicked plot
 *  that holds a tree, and a presser or a bottler the next press its job
 *  has, as `findNextHire` reads it. */
export function isHirePlace(world: World, job: HelperJob, place: number) {
    if (job !== HelperJob.Picker) return findNextHire(world, job) === place;
    const helpers = readHelpers(world);
    return (
        !(helpers && isPlotPicked(helpers, place)) &&
        (pickerSockets[place] ?? []).some((socket) => {
            const tree = findSocket(world, socket);
            return !!tree && readField(tree, SocketTrait, "planted");
        })
    );
}

/** A transfer into the fruit stand sells what it took, in the same
 *  transaction: the fruit goes, each one's price lands in the treasury,
 *  and the Juicery counts it toward level 2's goal. */
export function sellAtFruitStand({
    writer,
    world,
    to,
    items,
}: CargoTransferContext) {
    if (!to?.has(FruitStandTrait)) return null;
    const held = readTreasury(world);
    const juicery = findJuicery(world);
    if (!held || !juicery)
        throw new Error("chain.ts: the island has no treasury to sell into.");
    const receipt = createReceipt();
    for (const item of items) {
        const price = calculateStandPrice(world, item);
        //  checkAtFruitStand refused it before the transfer began.
        if (price === undefined)
            throw new Error(`chain.ts: the stand buys no ${item.cargo}.`);
        addSaleItem(receipt, { cargo: item.cargo, price: price });
    }
    removeCargo(writer, to, { count: items.length });
    countLevelGoal(writer, world, {
        kind: LevelGoal.FruitSold,
        count: items.length,
    });
    creditTreasury(writer, { held, receipt });
    return null;
}

/** The counter buys a bottle of each juice the fruit table prices, and
 *  leaves any other good where it is. */
export function checkAtCounter({ to, item }: CargoTransferCheckContext) {
    if (!to?.has(CounterTrait) || bottlePrices.has(item.cargo)) return null;
    return { refusal: CargoRefusal.Refused, detail: "The counter buys juice." };
}

/** Adds `count` bottles to what the player credited for `carrier`'s sale
 *  has sold since coming on, which the crew card shows; a hire's sale
 *  counts for nobody. */
export function countSale(
    writer: Authority,
    world: World,
    { carrier, count }: { carrier: Entity; count: number },
) {
    const player = findCreditedPlayer(world, carrier);
    if (!player) return;
    const sold = readTrait(player, SoldTrait);
    if (sold)
        setTrait(writer, player, SoldTrait, { bottles: sold.bottles + count });
    else addTrait(writer, player, SoldTrait, { bottles: count });
}

/** A transfer into the counter sells what it took, in the same
 *  transaction: the bottles go, and each one's price lands in the
 *  treasury. */
export function sellAtCounter({
    writer,
    world,
    to,
    carrier,
    items,
}: CargoTransferContext) {
    const counter = to && readTrait(to, CounterTrait);
    if (!to || !counter) return null;
    const held = readTreasury(world);
    if (!held)
        throw new Error("chain.ts: the island has no treasury to sell into.");
    const receipt = createReceipt();
    for (const item of items) {
        const price = calculateBottlePrice(world, item);
        //  checkAtCounter refused it before the transfer began.
        if (price === undefined)
            throw new Error(`chain.ts: the counter buys no ${item.cargo}.`);
        addSaleItem(receipt, { cargo: item.cargo, price: price });
    }
    removeCargo(writer, to, { count: items.length });
    setTrait(writer, to, CounterTrait, { sold: counter.sold + items.length });
    countLevelGoal(writer, world, {
        kind: LevelGoal.BottlesSold,
        count: items.length,
    });
    if (carrier) countSale(writer, world, { carrier, count: items.length });
    const seller = carrier && findCreditedPlayer(world, carrier);
    if (seller)
        addContribution(writer, world, seller, { bottles: items.length });
    creditTreasury(writer, { held, receipt });
    payOpeningStep(writer, world, OpeningStep.BottleSold);
    return null;
}

export const chain = definePlugin(() => ({
    name: "chain",
    //  ponytail: the welcome omits replicated events and game prices.
    //  Refuse a page with unknown receipts or a different opening price
    //  list before it offers a purchase the room would charge differently.
    options: { treasuryReceipts: true, openingPrices: 2 },
    commands: {
        plantTree: defineCommand(
            {
                socket: integer(0, sockets.length - 1),
                /** The price the shop showed, which the room charges only
                 *  while it is still the next tree's. */
                price: integer(0, mostTreePrice),
            },
            {
                refusals: Object.values(PlantRefusal),
                perSecond: maxCommandsPerSecond,
                burst: maxCommandBurst,
            },
        ),
        buyIslandUpgrade: defineCommand(
            { upgrade: oneOf(IslandUpgrade) },
            {
                refusals: Object.values(IslandUpgradeRefusal),
                perSecond: maxCommandsPerSecond,
                burst: maxCommandBurst,
            },
        ),
        upgradeIsland: defineCommand(
            /** The level bought, the one after the island's, so a second
             *  tap on a stale card buys nothing. */
            { level: integer(2, topLevel) },
            {
                refusals: Object.values(LevelRefusal),
                perSecond: maxCommandsPerSecond,
                burst: maxCommandBurst,
            },
        ),
        setPressRecipe: defineCommand(
            { press: integer(0, presses.length - 1), recipe: oneOf(Recipe) },
            {
                refusals: Object.values(RecipeRefusal),
                perSecond: maxCommandsPerSecond,
                burst: maxCommandBurst,
            },
        ),
        hireHelper: defineCommand(
            {
                job: oneOf(HelperJob),
                /** Where the hire works: a picker's place in
                 *  `pickerPlots`, or the press a presser or a bottler
                 *  takes, which is the next one its job has. */
                place: integer(0, pickerPlots.length - 1),
                /** The price the shop showed, which the room charges only
                 *  while it is still the next hire's. */
                price: integer(0, mostHirePrice),
            },
            {
                refusals: Object.values(HireRefusal),
                perSecond: maxCommandsPerSecond,
                burst: maxCommandBurst,
            },
        ),
        buyHelperTraining: defineCommand(
            { job: oneOf(HelperJob), training: oneOf(HelperTraining) },
            {
                refusals: Object.values(TrainingRefusal),
                perSecond: maxCommandsPerSecond,
                burst: maxCommandBurst,
            },
        ),
    },
    systems: [
        defineSystem({
            name: "grow",
            phase: Phase.Rules,
            description:
                "Grows each tree a harvest on its fruit's timer, up to three.",
            run: growTrees,
        }),
        defineSystem({
            name: "pickers",
            phase: Phase.Rules,
            description:
                "Shakes each ripe tree in a hired picker's reach while a player is on.",
            run: pickForHelpers,
        }),
        defineSystem({
            name: "land",
            phase: Phase.Rules,
            description: "Lands a shaken tree's fruit in the picker's basket.",
            run: landPicks,
        }),
        defineSystem({
            name: "plant",
            phase: Phase.Rules,
            answers: ["plantTree"],
            description: "Plants a tree the shop buys from the treasury.",
            run: plantTrees,
        }),
        defineSystem({
            name: "upgrade",
            phase: Phase.Rules,
            answers: ["buyIslandUpgrade"],
            description:
                "Sets an island upgrade the shop buys from the treasury.",
            run: buyIslandUpgrades,
        }),
        defineSystem({
            name: "level",
            phase: Phase.Rules,
            answers: ["upgradeIsland"],
            description:
                "Raises the island a level the shop buys, once its goal is met.",
            run: buyIslandLevels,
        }),
        defineSystem({
            name: "hire",
            phase: Phase.Rules,
            answers: ["hireHelper"],
            description: "Hires an islander the shop buys from the treasury.",
            run: hireHelpers,
        }),
        defineSystem({
            name: "train",
            phase: Phase.Rules,
            answers: ["buyHelperTraining"],
            description: "Trains a helper job the shop buys from the treasury.",
            run: buyHelperTrainings,
        }),
        defineSystem({
            name: "equip",
            phase: Phase.Rules,
            description:
                "Gives each hire its job's carry and walk, as its training sets them.",
            run: equipHelpers,
        }),
        defineSystem({
            name: "handles",
            phase: Phase.Rules,
            description: "Gives each press's handle to one character in reach.",
            run: holdHandles,
        }),
        defineSystem({
            name: "press",
            phase: Phase.Rules,
            description:
                "Presses each press's fruit into its own juice, or its vat's batch into a blend.",
            run: pressFruit,
        }),
        defineSystem({
            name: "recipe",
            phase: Phase.Rules,
            answers: ["setPressRecipe"],
            description:
                "Sets a press to the recipe the board sends, after the press has pressed this step.",
            run: setPressRecipes,
        }),
        defineSystem({
            name: "crate",
            phase: Phase.Rules,
            description: "Counts the island crate's goods for every page.",
            run: countCrate,
        }),
    ],
}))();

const socketPlaceQuery = createQuery(SocketTrait, TransformTrait);

/** The index of the socket nearest `from` that `isWanted` takes, or
 *  null. */
function findNearestSocket(
    world: World,
    from: Pick<Vector3Like, "x" | "z">,
    isWanted: (tree: Entity) => boolean,
): number | null {
    let nearest: number | null = null;
    let nearestDistance = Infinity;
    readEach(world, socketPlaceQuery, ([socket, transform], tree) => {
        if (!isWanted(tree)) return;
        const distance = measureLength(
            transform.position.x - from.x,
            transform.position.z - from.z,
        );
        if (distance < nearestDistance) {
            nearest = socket.socket;
            nearestDistance = distance;
        }
    });
    return nearest;
}

/** Where to look for an empty socket, and the fruit its tree bears. */
export interface EmptySocketOptions {
    from: Pick<Vector3Like, "x" | "z">;
    fruit: Fruit;
}

/** The empty socket for a tree of `fruit` nearest `from` in a plot that
 *  stands, or null once every one holds a tree. */
export function findNearestEmptySocket(
    world: World,
    { from, fruit }: EmptySocketOptions,
): number | null {
    const juicery = readJuicery(world);
    return findNearestSocket(world, from, (tree) => {
        const socket = readTrait(tree, SocketTrait);
        return (
            !!socket &&
            !socket.planted &&
            sockets[socket.socket].fruit === fruit &&
            isPlotOpen(juicery, sockets[socket.socket].plot)
        );
    });
}

/** The socket of the planted tree nearest `from` that has grown no
 *  harvest yet, a sapling, or null while none stands. */
export function findNearestSapling(
    world: World,
    from: Pick<Vector3Like, "x" | "z">,
): number | null {
    return findNearestSocket(world, from, (tree) => {
        const socket = readTrait(tree, SocketTrait);
        return !!socket?.planted && socket.grown === 0;
    });
}

/** Where to look for a ripe tree, and the fruit cargo it may bear, any
 *  when left out, as a dock task's row counts it. */
export interface RipeTreeOptions {
    from: Pick<Vector3Like, "x" | "z">;
    counts?: readonly CargoHandle[];
    /** Whether the tree at a socket counts, such as one nobody picks yet. */
    isWanted?: (socket: number) => boolean;
}

/** The socket of the tree nearest `from` with fruit to pick, or null. */
export function findNearestRipeTree(
    world: World,
    { from, counts, isWanted }: RipeTreeOptions,
): number | null {
    return findNearestSocket(world, from, (tree) => {
        const socket = readTrait(tree, SocketTrait);
        return (
            !!socket?.planted &&
            countCargo(tree) > 0 &&
            (!counts ||
                counts.includes(fruits[sockets[socket.socket].fruit].fruit)) &&
            (!isWanted || isWanted(socket.socket))
        );
    });
}

/** The socket of the tree nearest `from` that stands, ripe or growing, or
 *  null before one is planted. */
export function findNearestPlantedTree(
    world: World,
    from: Pick<Vector3Like, "x" | "z">,
): number | null {
    return findNearestSocket(
        world,
        from,
        (tree) => !!readTrait(tree, SocketTrait)?.planted,
    );
}
