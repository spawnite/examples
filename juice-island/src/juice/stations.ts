import {
    createQuery,
    defineEvent,
    defineSave,
    defineTrait,
    EventReplication,
    EventScope,
    findEntity,
    readEach,
    readField,
    readHeldWorld,
    readTrait,
    readWorldStanding,
    PlayerTrait,
    Reach,
    addTrait,
    removeTrait,
    setTrait,
    TransformTrait,
    WorldStanding,
    type AuthoritativeStep,
    type DeepReadonly,
    type Entity,
    type PlayerEntity,
    type TraitRecord,
    WhenAbsent,
    type World,
} from "@spawnite/engine/core";
import { type CargoHandle, type CargoItem } from "@spawnite/engine/carrying";
import {
    HelpersTrait,
    RestoredHelpersTrait,
    UnsettledTrait,
    allChores,
    workersBeforePurchase,
    HelperTrait,
    type Helpers,
    findCreditedPlayer,
} from "../workers/helpers";
import { isGolden } from "./golden";
import { IslandAction, writeIslandLog } from "../records/islandRecord";
import { findHeat } from "../weather/weather";
import { readBrand } from "../brand/brandRecord";
import { Palette } from "../brand/palettes";
import { type Fruit, PlotCrop, sockets } from "../land/layout";
import { basketCapacity, readBottleDress } from "./cargo";
import { Recipe, fruits, bottlePrices, blendJuices } from "./recipes";
import {
    harvestRampSeconds,
    JuiceryTrait,
    type Juicery,
    type JuiceryFlag,
    isUpgradeOwned,
    levelBeforeLevels,
    dressBottle,
} from "./upgrades";

/** The upgrade that labels each fruit's bottles, by the fruit's name. */
const labelUpgrades = new Map(
    Object.values(fruits).map((row) => [row.fruit.name, row.labels]),
);

/** What a bottle of `juice` pressed from `fruit` wears: a fruit's labels
 *  once bought, never on a blend, which wears its own; and the premium
 *  glass. */
export function chooseDress(
    world: World,
    juicery: Juicery | undefined,
    fruit: string,
    juice: CargoHandle,
) {
    const isBlend = blendJuices.has(juice.name);
    const labels = isBlend ? undefined : labelUpgrades.get(fruit);
    return dressBottle({
        labelled:
            juicery !== undefined &&
            labels !== undefined &&
            isUpgradeOwned(juicery, labels),
        premium: juicery?.premiumBottles === true,
        isBlend,
        palette: readBrand(world)?.palette ?? Palette.Classic,
    });
}

/** A golden bottle sells for this many times the same bottle. */
export const goldenMultiplier = 10;

/** What a bottle sells for: its juice's price, one more for its label
 *  and one more for the premium glass, then 1.5 times, rounded half up,
 *  for the juice a hot afternoon raises, and ten times that for a golden
 *  bottle; or undefined for no bottle. */
export function calculateBottlePrice(
    world: World,
    item: CargoItem,
): number | undefined {
    const price = bottlePrices.get(item.cargo);
    if (price === undefined) return undefined;
    const { labelled, premium } = readBottleDress(item.data);
    const dressed = price + (labelled ? 1 : 0) + (premium ? 1 : 0);
    const heat = findHeat(world);
    const heated =
        heat && fruits[heat.fruit].juice.name === item.cargo
            ? Math.round(dressed * heat.multiplier)
            : dressed;
    return isGolden(item.data) ? heated * goldenMultiplier : heated;
}

/** A tree's pick while its fruit falls: who shook it, how many fruit the
 *  shake let fall, and the game seconds they land in the picker's basket. The
 *  room's alone, so a restart leaves the fruit on the tree. */
export const PickTrait = defineTrait(
    "islandPick",
    { picker: (): Entity | null => null, count: 0, landsAtSeconds: 0 },
    {
        types: { count: "uint8", landsAtSeconds: "float64" },
        entities: ["picker"],
        reach: Reach.Authority,
    },
);

/** The island crate's count of the goods the recovery store holds, which
 *  the room alone keeps, so every page can draw it. */
export const IslandCrateTrait = defineTrait(
    "islandCrate",
    { count: 0 },
    { types: { count: "uint32" } },
);

/** A tree socket: whether a tree stands in it, the fruit it bears, the
 *  wall-clock second its next harvest began to grow, and the fruit it has
 *  grown. An orchard's tree bears its plot's fruit, and a bought tree the
 *  fruit chosen when it was planted. */
export const SocketTrait = defineTrait(
    "islandSocket",
    {
        socket: 0,
        planted: false,
        fruit: (): Fruit => PlotCrop.Lime,
        growStartedAtSeconds: 0,
        grown: 0,
    },
    {
        types: {
            socket: "uint8",
            growStartedAtSeconds: "float64",
            grown: "uint32",
        },
    },
);

/** On a player entity: the socket of the first tree the player planted
 *  this visit in the tutorials' current run, `run`, which the walk step
 *  points beside, so the hand stays by that tree as it bears, as a
 *  crewmate plants, and as the player plants again mid-walk, and moves to
 *  the next planting after Show tutorials again. Not saved: a player who
 *  rejoins mid-step is pointed beside the nearest sapling instead. */
export const PlantedTreeTrait = defineTrait(
    "islandPlantedTree",
    { socket: 0, run: 0 },
    { types: { socket: "uint8", run: "uint32" }, reach: Reach.Owner },
);

/** A press's west hopper, which holds its stamp: the press's index, the
 *  wall-clock second its current bottle began, or 0 while it waits for
 *  fruit or for room, the recipe the crew set it to, and the blend its
 *  vat holds, which it pours before a new recipe applies. It also keeps
 *  the wall-clock second its bottle ends at the rate it runs now, or 0,
 *  which a page reads for the press's countdown: the room alone knows
 *  how far a held handle has run the bottle ahead. */
export const PressTrait = defineTrait(
    "islandPress",
    {
        press: 0,
        startedAtSeconds: 0,
        endsAtSeconds: 0,
        recipe: (): Recipe => Recipe.Plain,
        batchRecipe: (): Recipe => Recipe.Plain,
    },
    {
        types: {
            press: "uint8",
            startedAtSeconds: "float64",
            endsAtSeconds: "float64",
        },
    },
);

export type Press = TraitRecord<typeof PressTrait>;

/** A press's vat, by the press's index: a store of the fruit of the
 *  blend batch it is pouring, a bottle a fruit. */
export const VatTrait = defineTrait(
    "islandVat",
    { press: 0 },
    { types: { press: "uint8" } },
);

/** A press's east hopper, the crate across the stall from its west
 *  hopper, by the press's index. The press takes from the fuller of the
 *  two. */
export const EastHopperTrait = defineTrait(
    "islandEastHopper",
    { press: 0 },
    { types: { press: "uint8" } },
);

/** A press's spout crate, by the press's index. */
export const SpoutTrait = defineTrait(
    "islandSpout",
    { press: 0 },
    { types: { press: "uint8" } },
);

/** A press's handle and the character holding it, one at a time. The
 *  room's lock alone, so a restart drops it. */
export const HandleTrait = defineTrait(
    "islandHandle",
    { press: 0, holder: (): Entity | null => null },
    { types: { press: "uint8" }, entities: ["holder"] },
);

/** The dock's counter: the bottles it has sold, and those among them the
 *  boat's deckhand has carried off in crates, which pays nothing more. */
export const CounterTrait = defineTrait(
    "islandCounter",
    { sold: 0, fetched: 0 },
    { types: { sold: "uint32", fetched: "uint32" } },
);

export type Counter = TraitRecord<typeof CounterTrait>;

/** The most crates of sold bottles that stand by the counter for the
 *  deckhand, so an island that sold for days shows a pile, not a wall. */
export const counterCrateCap = 3;

/** The crates of sold bottles standing by the counter: a twelve each, up
 *  to the cap. */
export function countCounterCrates({ sold, fetched }: Counter) {
    return Math.min(
        counterCrateCap,
        Math.floor((sold - fetched) / basketCapacity),
    );
}

/** The counter's `fetched` once the deckhand picks a crate up: twelve
 *  more, and every whole crate past the cap, which never stood by the
 *  counter, so the bottles short of a crate stay for the next one. */
export function calculateFetchedBottles({ sold, fetched }: Counter) {
    const uncapped = Math.floor((sold - fetched) / basketCapacity);
    const skipped = Math.max(0, uncapped - counterCrateCap);
    return fetched + (skipped + 1) * basketCapacity;
}

/** What a character sold at the counter since it came on: the crew card's
 *  "this session", which no save keeps. */
export const SoldTrait = defineTrait(
    "islandSold",
    { bottles: 0 },
    { types: { bottles: "uint32" } },
);

/** The island's one treasury. */
export const TreasuryTrait = defineTrait(
    "islandTreasury",
    { coins: 0 },
    { types: { coins: "uint32" } },
);

/** A single payment to the island. A count of zero is the boat bonus.
 *  A mixed sale has no common cargo or unit price. */
export function createReceipt() {
    return { coins: 0, count: 0, cargo: "", unit: 0 };
}

export type TreasuryReceipt = ReturnType<typeof createReceipt>;

export const TreasuryReceiptEvent = defineEvent(
    "treasuryReceipt",
    createReceipt,
    { scope: EventScope.Global, replication: EventReplication.Reliable },
);

/** A press started a batch, for its steam: a page hears it only as the
 *  batch starts, never from a record that loads. */
export const PressStartedEvent = defineEvent(
    "pressStarted",
    () => ({ press: 0 }),
    {
        scope: EventScope.Global,
        replication: EventReplication.Cosmetic,
    },
);

/** A socket took a tree, for the planting sound, and the player who
 *  planted it, whose planting tutorial it completes. */
export const TreePlantedEvent = defineEvent(
    "treePlanted",
    (): { socket: number; planter: PlayerEntity | null } => ({
        socket: 0,
        planter: null,
    }),
    {
        scope: EventScope.Global,
        replication: EventReplication.Cosmetic,
        entities: { planter: WhenAbsent.Null },
    },
);

/** A fresh island's first steps, each of which pays the island
 *  `openingStepReward` once, as Township's opening quests do. */
export enum OpeningStep {
    TreePlanted = "tree-planted",
    BottlePressed = "bottle-pressed",
    BottleSold = "bottle-sold",
}

/** What each first step pays into the treasury, about a third of the
 *  next tree. */
export const openingStepReward = 15;

/** The Juicery flag that keeps each first step paid. */
export const openingStepFields: Record<OpeningStep, JuiceryFlag> = {
    [OpeningStep.TreePlanted]: "isFirstTreePaid",
    [OpeningStep.BottlePressed]: "isFirstBottlePaid",
    [OpeningStep.BottleSold]: "isFirstSalePaid",
};

/** The room paid the island for a first step, for the toast every page
 *  shows: reliable, since a page that missed it would never learn why its
 *  coins rose. */
export const OpeningStepPaidEvent = defineEvent(
    "openingStepPaid",
    () => ({ opening: OpeningStep.TreePlanted as OpeningStep, coins: 0 }),
    {
        scope: EventScope.Global,
        replication: EventReplication.Reliable,
    },
);

/** A tree shaken at a pick: `count` fruit begin to fall into
 *  `picker`'s basket, and it keeps `kept`, so a page draws the tree as
 *  the room holds it. No fall from a ripe tree says the basket is full. */
interface TreeShake {
    socket: number;
    picker: Entity | null;
    count: number;
    kept: number;
}

export const TreeShakenEvent = defineEvent(
    "treeShaken",
    (): TreeShake => ({ socket: 0, picker: null, count: 0, kept: 0 }),
    {
        scope: EventScope.Global,
        replication: EventReplication.Cosmetic,
        entities: { picker: WhenAbsent.Null },
    },
);

/** A pick's fruit landed: `count` of the fruit named `fruit`, shaken from
 *  a tree into `picker`'s basket, which the dock's Pick tasks count. */
export const FruitPickedEvent = defineEvent(
    "fruitPicked",
    () => ({ picker: null as Entity | null, fruit: "", count: 0 }),
    {
        scope: EventScope.Global,
        replication: EventReplication.AuthorityOnly,
        entities: { picker: WhenAbsent.Null },
    },
);

/** A socket's record as version 1 kept it, the fields a step reads. */
interface SavedSocket {
    socket: number;
    planted: boolean;
}

/** Version 2 plants every orchard tree: version 1's island opened its
 *  west lime plot, sockets 0 to 7, with one tree and sold the rest.
 *  Version 3 keeps each tree's fruit, which before was its spot's. */
export const socketSaves = defineSave({
    scopes: ["world"],
    each: SocketTrait,
    version: 3,
    migrations: {
        2: (saved: SavedSocket) =>
            sockets[saved.socket]?.isOrchard
                ? { ...saved, planted: true }
                : saved,
        3: (saved: SavedSocket) => ({
            ...saved,
            fruit: sockets[saved.socket]?.fruit ?? PlotCrop.Lime,
        }),
    },
});
/** Version 2 keeps when the bottle ends, which a press saved before it
 *  works out again on the island's first step. */
export const pressSaves = defineSave({
    scopes: ["world"],
    each: PressTrait,
    version: 2,
    migrations: {
        2: (saved: Partial<Press>) => ({ ...saved, endsAtSeconds: 0 }),
    },
});
/** The counter stands where the scene places it: an island saved before
 *  it moved to the boat shows it there. */
export const counterSaves = defineSave({
    scopes: ["world"],
    each: CounterTrait,
    version: 1,
    restorePose: "scene",
});
/** Version 2 opens the orange orchard: version 1's island opened with
 *  orange trees planted. Version 3 sells the east side's plots, which
 *  version 2's island opened with. Version 4 sells the east press, which
 *  every island before it opened with. Version 5 adds the island's level
 *  and the fruit stand's sales. Version 6 counts every level's goal in
 *  one field. Version 7 adds the owner's welcome, which an island saved
 *  before it has had. Version 8 adds the opening's harvest ramp and paid
 *  first steps, which an island saved before it is past. */
/** The field version 5 kept that version 6 folds into `goalCount`. */
interface JuiceryFive {
    fruitSold?: number;
}

export const juicerySaves = defineSave({
    scopes: ["world"],
    each: JuiceryTrait,
    version: 8,
    migrations: {
        2: (saved: Partial<Juicery>) => ({ ...saved, orangeOrchard: true }),
        3: (saved: Partial<Juicery>) => saved,
        4: (saved: Partial<Juicery>) => ({ ...saved, secondPress: true }),
        5: (saved: Partial<Juicery>) => ({
            ...saved,
            level: levelBeforeLevels,
        }),
        //  Version 5 counted a level 1 island's fruit sold as `fruitSold`
        //  and read a level 2 island's bottles from the counter, which the
        //  first step reads again. A version 5 record saved by a branch
        //  that took this layout early keeps its `goalCount`.
        6: ({ fruitSold, ...saved }: Partial<Juicery> & JuiceryFive) => ({
            ...saved,
            goalCount:
                saved.goalCount ?? (saved.level === 1 ? (fruitSold ?? 0) : 0),
        }),
        //  An island made before the welcome has had its owner already.
        7: (saved: Partial<Juicery>) => ({ ...saved, isOwnerWelcomed: true }),
        8: (saved: Partial<Juicery>) => ({ ...saved, ...pastOpening }),
    },
    //  A plot that holds a tree counts as bought on the island's first
    //  step, as `ownedLevel.ts` settles it.
    onEntityRestore: ({ entity, writer }) => {
        const juicery = readTrait(entity, JuiceryTrait);
        if (!juicery) return;
        //  Its record came back, level and all: the first step leaves it.
        if (entity.has(UnsettledTrait))
            removeTrait(writer, entity, UnsettledTrait);
        //  The treasury's restore ran first and wrote an old island's
        //  values over it: its own come back.
        const kept = readTrait(entity, RestoredJuiceryTrait);
        if (kept) {
            setTrait(writer, entity, JuiceryTrait, kept);
            removeTrait(writer, entity, RestoredJuiceryTrait);
        }
    },
});
export const treasurySaves = defineSave({
    scopes: ["world"],
    each: TreasuryTrait,
    version: 1,
    //  A restored treasury says the island is no fresh one, so the helpers
    //  record and the Juicery still unsettled take what every island had
    //  before it kept them, at the load, so a checkpoint taken before the
    //  first step keeps it. Restores run in the save's record order: when
    //  one of them loaded after this, its own restore puts back the values
    //  kept here, and when it loaded before, it is settled already.
    //  ponytail: keeps each record's values beside the fallback since no
    //  hook runs once every record of a load has restored; such a hook
    //  would settle the missing records in one place.
    onEntityRestore: ({ world, writer }) => {
        const helpers = findEntity(world, unsettledHelpersQuery);
        const held = helpers && readTrait(helpers, HelpersTrait);
        if (helpers && held) {
            addTrait(writer, helpers, RestoredHelpersTrait, {
                workers: held.workers,
                taughtChores: held.taughtChores,
                takenOverChores: held.takenOverChores,
            });
            setTrait(writer, helpers, HelpersTrait, {
                workers: workersBeforePurchase,
                taughtChores: allChores,
                takenOverChores: allChores,
            });
        }
        const juicery = findEntity(world, unsettledJuiceryQuery);
        const own = juicery && readTrait(juicery, JuiceryTrait);
        if (juicery && own) {
            addTrait(writer, juicery, RestoredJuiceryTrait, {
                level: own.level,
                orangeOrchard: own.orangeOrchard,
                secondPress: own.secondPress,
                isOwnerWelcomed: own.isOwnerWelcomed,
                rampHarvests: own.rampHarvests,
                isFirstTreePaid: own.isFirstTreePaid,
                isFirstBottlePaid: own.isFirstBottlePaid,
                isFirstSalePaid: own.isFirstSalePaid,
            });
            setTrait(writer, juicery, JuiceryTrait, juiceryBeforeRecord);
        }
    },
});

const unsettledHelpersQuery = createQuery(HelpersTrait, UnsettledTrait);
const unsettledJuiceryQuery = createQuery(JuiceryTrait, UnsettledTrait);

/** An island past its opening: its harvest ramp run and its first
 *  steps paid, as every island saved before the opening paid is. */
export const pastOpening = {
    rampHarvests: harvestRampSeconds.length,
    isFirstTreePaid: true,
    isFirstBottlePaid: true,
    isFirstSalePaid: true,
};

/** What every island saved before it kept a Juicery record had: level
 *  3, which opens its dock, and the orange orchard and the east press,
 *  which the record's version 2 and 4 migrations give a record that
 *  lacks them, past its opening. The first step raises the level to what
 *  it owns. */
const juiceryBeforeRecord = {
    level: levelBeforeLevels,
    orangeOrchard: true,
    secondPress: true,
    isOwnerWelcomed: true,
    ...pastOpening,
};

/** The Juicery record's own values, kept while the treasury's restore
 *  writes `juiceryBeforeRecord` over a Juicery it found unsettled: the
 *  record's restore, which runs after it when the record loaded, puts
 *  them back. Kept by no save. */
export const RestoredJuiceryTrait = defineTrait(
    "islandRestoredJuicery",
    {
        level: 1,
        orangeOrchard: false,
        secondPress: false,
        isOwnerWelcomed: false,
        rampHarvests: 0,
        isFirstTreePaid: false,
        isFirstBottlePaid: false,
        isFirstSalePaid: false,
    },
    { reach: Reach.Authority },
);

export const socketQuery = createQuery(SocketTrait);
export const pickQuery = createQuery(PickTrait, SocketTrait);
export const crateQuery = createQuery(IslandCrateTrait);

/** The island crate's station, which a worker's Crate order empties. */
export function findIslandCrate(world: World) {
    return findEntity(world, crateQuery);
}
const counterQuery = createQuery(CounterTrait, TransformTrait);

/** The dock's counter, or null before the island's chain mounts. */
export function findCounter(world: World) {
    return findEntity(world, counterQuery);
}
export const pressQuery = createQuery(PressTrait);
const eastHopperQuery = createQuery(EastHopperTrait);
const spoutQuery = createQuery(SpoutTrait);
export const handleQuery = createQuery(HandleTrait);
const vatQuery = createQuery(VatTrait);
export const treasuryQuery = createQuery(TreasuryTrait);
const juiceryQuery = createQuery(JuiceryTrait);
export const helpersQuery = createQuery(HelpersTrait);
export const helperQuery = createQuery(HelperTrait);
export const playerQuery = createQuery(PlayerTrait);

export function findJuicery(world: World) {
    return findEntity(world, juiceryQuery);
}

/** The island's press upgrades, or undefined on an island with none. */
export function readJuicery(world: World): Juicery | undefined {
    const juicery = findJuicery(world);
    return (juicery && readTrait(juicery, JuiceryTrait)) || undefined;
}

/** Whether `player` spends the island's treasury: the owner and the
 *  members on a player's island, and everyone on a public island, which
 *  the game's creator owns and no player does. */
export function isTreasuryOpenTo(world: World, player: PlayerEntity) {
    return (
        readWorldStanding(player) !== WorldStanding.Visitor ||
        readHeldWorld(world)?.isCreatorOwned === true
    );
}

/** The press parts the chain finds by index: each one's query and trait. */
const pressParts = {
    eastHopper: { query: eastHopperQuery, trait: EastHopperTrait },
    spout: { query: spoutQuery, trait: SpoutTrait },
    handle: { query: handleQuery, trait: HandleTrait },
    vat: { query: vatQuery, trait: VatTrait },
};

interface FindPressPartOptions {
    part: keyof typeof pressParts;
    press: number;
}

/** Press `press`'s east hopper, spout crate or handle. */
export function findPressPart(
    world: World,
    { part, press }: FindPressPartOptions,
) {
    const { query, trait } = pressParts[part];
    return findEntity(
        world,
        query,
        (entity) => readField(entity, trait, "press") === press,
    );
}

export function findSocket(world: World, socket: number) {
    return findEntity(
        world,
        socketQuery,
        (entity) => readField(entity, SocketTrait, "socket") === socket,
    );
}

/** The trees that stand, every one bought, which price the next. */
export function countPlantedTrees(world: World): number {
    let count = 0;
    readEach(world, socketQuery, ([socket]) => {
        if (socket.planted) count++;
    });
    return count;
}

/** The entity that keeps the island's hires, workers and taught chores,
 *  or undefined before the island mounts. */
export function findHelpers(world: World) {
    return findEntity(world, helpersQuery);
}

/** The island's hires, or undefined on an island with none. */
export function readHelpers(world: World): Helpers | undefined {
    const entity = findHelpers(world);
    return (entity && readTrait(entity, HelpersTrait)) || undefined;
}

/** Logs the island's first golden fruit a player picks, once. */
export function noteFirstGolden(
    step: AuthoritativeStep,
    picker: Entity,
    fruit: Fruit,
    items: readonly DeepReadonly<CargoItem>[],
) {
    const juicery = findJuicery(step.world);
    if (!juicery || readField(juicery, JuiceryTrait, "goldenPicked")) return;
    if (!items.some((item) => isGolden(item.data))) return;
    const player = findCreditedPlayer(step.world, picker);
    if (!player) return;
    setTrait(step, juicery, JuiceryTrait, { goldenPicked: true });
    writeIslandLog(step, step.world, {
        player,
        action: IslandAction.PickedGolden,
        thing: fruit,
    });
}
