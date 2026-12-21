import {
    createQuery,
    defineCommand,
    defineIdleMotion,
    defineSave,
    defineEvent,
    defineSystem,
    definePlugin,
    emitEvent,
    editList,
    EventReplication,
    EventScope,
    findEntity,
    IdleMotionKind,
    list,
    isEvery,
    maxCommandBurst,
    maxCommandsPerSecond,
    oneOf,
    Phase,
    readCommands,
    readTrait,
    readUnixSeconds,
    readWorldStanding,
    setTrait,
    WorldStanding,
    type AuthoritativeStep,
    type DeepReadonly,
    type Entity,
    type TraitRecord,
    type World,
    defineTrait,
} from "@spawnite/engine/core";
import { findCreditedPlayer } from "../workers/helpers";
import { createListTrimStep } from "../records/listSteps";
import {
    CargoRefusal,
    removeCargo,
    type CargoTransferCheckContext,
    type CargoTransferContext,
} from "@spawnite/engine/carrying";
import { countLevelGoal, countSale } from "../juice/chain";
import {
    calculateBottlePrice,
    findJuicery,
    readJuicery,
    SocketTrait,
    createReceipt,
} from "../juice/stations";
import { basketCapacity } from "../juice/cargo";
import {
    blendRecipes,
    blends,
    fruits,
    Recipe,
    type Blend,
} from "../juice/recipes";
import {
    isFeatureOpen,
    isRecipeLearned,
    JuiceryTrait,
    readBottleSeconds,
    type Juicery,
} from "../juice/upgrades";
import { countOpenPresses } from "../juice/hoppers";
import { isIslandPeopled } from "../juice/stationUsers";
import { addSaleItem, creditTreasury, readTreasury } from "../juice/treasury";
import { PlotCrop, type Fruit } from "../land/layout";
import { IslandFeature, LevelGoal } from "../land/levels";
import type { CargoHandle } from "@spawnite/engine/carrying";
import {
    addContribution,
    IslandAction,
    stampPassport,
    writeIslandLog,
} from "../records/islandRecord";
import { deckCrateSpots } from "../land/layout";
import { countFairLoad } from "./festival";

//  The dock's boat order: one boat at a time
//  sails in, asks for bottles of the island's juice, pays each one's price
//  as it is loaded and half as much again for a full load as it leaves, and
//  waits a while for it. The next comes a few minutes after it sails. Hay
//  Day's boat and Township's airplane are the precedent: each crate pays
//  as it fills, the whole load pays a bonus on departure, the boat leaves
//  on its own when its time runs out, and the next comes after a wait.

/** Where the boat is: out of sight between orders, sailing in with its
 *  order posted, or moored at the dock's end taking bottles. Sailing out
 *  is `Away` within `sailSeconds` of `leftAtSeconds`, which only pages
 *  draw. */
export enum BoatState {
    Away = "away",
    Arriving = "arriving",
    Moored = "moored",
}

/** The boat's numbers, which playtests set: the first boat ten seconds
 *  after the island's level opens the dock, so it sails in as the level's
 *  reward, a later one's six
 *  minutes at the dock and the three between boats, the seconds it sails
 *  in or out, and the share of a full load's price it pays again as it
 *  leaves. */
export const firstBoatSeconds = 10;
export const waitSeconds = 360;
export const nextBoatSeconds = 180;
export const sailSeconds = 14;
export const fullLoadBonus = 0.5;
/** The first boat's ask: four lime bottles, two harvests of the first
 *  tree, with no deadline. */
export const firstOrder = 4;
/** The standard order, the second boat's, asks for this long of the
 *  island's pressing, and no more than its trees grow in that time. */
const orderSeconds = 120;
/** The fewest bottles a later boat asks for. */
export const fewestBottles = 6;

/** What the crew may choose for a boat from the third on: the island trader's small plain
 *  shipment, Captain Rosa's larger mixed contract, or her rush order of
 *  one juice once her trust allows. Township's helicopter orders are the
 *  precedent; the offers are ours. */
export enum BoatOffer {
    Trader = "trader",
    Contract = "contract",
    Rush = "rush",
}

/** An offer's terms: how long its boat waits at the dock, and its size
 *  against the standard order, in press time for the trader's and the
 *  contract's and in bottles for the rush's. */
export interface OfferTerms {
    waitSeconds: number;
    size: number;
}

export const offerTerms: Record<BoatOffer, OfferTerms> = {
    [BoatOffer.Trader]: { waitSeconds: 360, size: 0.6 },
    [BoatOffer.Contract]: { waitSeconds: 540, size: 1.5 },
    [BoatOffer.Rush]: { waitSeconds: 180, size: 0.5 },
};
/** The share of its bottles' base price a chosen boat's full load pays
 *  again as it leaves. */
export const offerBonus = 0.75;
/** The most bottles the trader asks for: two crates, so a crew of one can
 *  fill it however many presses stand. */
const mostTraderBottles = 24;
/** The marks of Rosa's trust, one a full contract, that open her rush. */
export const trustForRush = 3;
/** The boats before the first the crew chooses: the opening's two. */
const openingBoats = 2;
/** The share of a later boat's ask that is lime, boat by boat, so the
 *  next one asks differently. */
const limeShares = [0.5, 2 / 3, 1 / 3];

/** A product a boat asks for: its bottle, its picture under the game's
 *  `assets/ui`, its name, its base price, and the blend it is, if one. */
export interface BoatRow {
    juice: CargoHandle;
    picture: string;
    label: string;
    bottlePrice: number;
    /** The fruit a plain juice's row is pressed from. */
    fruit?: Fruit;
    blend?: Blend;
}

function readFruitRow(fruit: Fruit, label: string): BoatRow {
    const { juice, bottlePrice } = fruits[fruit];
    return { juice, picture: `${fruit}-labels`, label, bottlePrice, fruit };
}

function readBlendRow(blend: Blend): BoatRow {
    const { juice, name, bottlePrice } = blends[blend];
    return { juice, picture: blend, label: name, bottlePrice, blend };
}

/** The products by their saved id, the place a boat's saved `asks`,
 *  `loaded` and `loose` index them. A new product takes the next id and
 *  no row moves, so a boat moored across the change reads its record as
 *  it was saved. */
export const boatRows: BoatRow[] = [
    readFruitRow(PlotCrop.Lime, "Lime juice"),
    readFruitRow(PlotCrop.Orange, "Orange juice"),
    readBlendRow(Recipe.CitrusTwist),
    readBlendRow(Recipe.SunrisePunch),
    readBlendRow(Recipe.MangroveCooler),
    readFruitRow(PlotCrop.Mango, "Mango juice"),
    readBlendRow(Recipe.MangoTango),
];

//  A row's place is its saved id, which no type can give a record's
//  entry, so a juice the tables add without its row stops the module
//  from loading, before any boat saves an ask it cannot place.
for (const { juice } of [...Object.values(fruits), ...Object.values(blends)])
    if (boatRows.filter((row) => row.juice === juice).length !== 1)
        throw new Error(
            `boat.ts: ${juice.name} needs one row in boatRows; append it last, so no saved row moves.`,
        );

/** The place of the lime's juice, which the first boat asks for, in
 *  `boatRows`. */
const limeRow = 0;
/** The fruits a later boat's plain ask shares out past the lime's share,
 *  in the fruit table's order. Cast, since `Object.keys` widens a
 *  record's keys to strings. */
const otherFruits = (Object.keys(fruits) as Fruit[]).filter(
    (fruit) => fruit !== PlotCrop.Lime,
);

/** The place of `fruit`'s plain juice in `boatRows`. */
function findFruitRow(fruit: Fruit) {
    return boatRows.findIndex((row) => row.fruit === fruit);
}

/** One batch of a blend a contract asks for each this many bottles of
 *  its press time. */
const bottlesPerBlendBatch = 12;

/** The asks of each offer posted for the next boat, by row. */
export type PostedOffers = Partial<Record<BoatOffer, number[]>>;

/** The island's boat and its order, which the island's record keeps: its
 *  state, the wall-clock second it starts sailing in, or did, and the one
 *  it last cast off, the seconds left of its wait while it is moored, or 0
 *  for none, the boats that sailed, and the bottles of each row's juice
 *  it asks for and holds, those not yet in a crate on its deck, and
 *  the crates of them the deckhand has set on its deck. From the third boat on, also the offer the boat in or the
 *  last to leave took, the offers posted for the next while the dock is
 *  empty, the crew's choice among them, and Rosa's trust: her contracts
 *  loaded in full. */
export const BoatTrait = defineTrait(
    "islandBoat",
    {
        state: BoatState.Away,
        arrivesAtSeconds: 0,
        leftAtSeconds: 0,
        waitLeftSeconds: 0,
        sailed: 0,
        asks: list(0, boatRows.length),
        loaded: list(0, boatRows.length),
        loose: list(0, boatRows.length),
        stacked: 0,
        order: (): BoatOffer => BoatOffer.Trader,
        chosen: (): BoatOffer => BoatOffer.Trader,
        offers: (): PostedOffers => ({}),
        trust: 0,
    },
    {
        types: {
            arrivesAtSeconds: "float64",
            leftAtSeconds: "float64",
            waitLeftSeconds: "uint16",
            sailed: "uint32",
            stacked: "uint8",
            trust: "uint32",
        },
    },
);

/** The boat's record, as a step reads it. */
export type Boat = DeepReadonly<TraitRecord<typeof BoatTrait>>;

/** `counts` by row less `taken` bottles, drawn from the first rows, as
 *  no load order is kept. */
function takeFirstBottles(counts: readonly number[], taken: number) {
    return boatRows.map((_, row) => {
        const count = counts[row] ?? 0;
        const take = Math.min(count, taken);
        taken -= take;
        return count - take;
    });
}

/** Version 2 keeps the loose bottles by row: version 1 kept no load
 *  order, so its loose bottles are the loaded less the crates' twelves.
 *  Version 3 keeps every bottle not yet in a laid crate: version 2 kept
 *  only the open part, so the twelves still to lay join it. Version 4
 *  cuts each stored count to a row each, which version 3 kept as a plain
 *  array. */
export const boatSaves = defineSave({
    scopes: ["world"],
    each: BoatTrait,
    version: 4,
    migrations: {
        2: (saved: Pick<Boat, "loaded">) => {
            const loaded = saved.loaded ?? [];
            const total = loaded.reduce((sum, count) => sum + count, 0);
            return {
                ...saved,
                loose: takeFirstBottles(
                    loaded,
                    total - (total % basketCapacity),
                ),
            };
        },
        3: (saved: Pick<Boat, "loaded" | "loose" | "stacked">) => {
            const open = saved.loose ?? [];
            const unlaid = takeFirstBottles(
                boatRows.map(
                    (_, row) => (saved.loaded?.[row] ?? 0) - (open[row] ?? 0),
                ),
                (saved.stacked ?? 0) * basketCapacity,
            );
            return {
                ...saved,
                loose: unlaid.map((count, row) => count + (open[row] ?? 0)),
            };
        },
        4: createListTrimStep({ asks: 7, loaded: 7, loose: 7 }),
    },
});

const boatQuery = createQuery(BoatTrait);

export function findBoat(world: World) {
    return findEntity(world, boatQuery);
}

/** Whether the opening's two boats, whose orders are fixed, have sailed.
 *  It is a rule of its own beside the level table, not a level's goal:
 *  it opens the dock's board in the middle of the level that opens the
 *  dock, once the opening's boats have taught the trade, and it holds
 *  the pavilion, the tasting stand and the recipe board's flag until
 *  then on an island whose holdings raised its level past them. In play
 *  the level after the dock's needs more full boats than these two. */
export function hasOpeningSailed(world: World) {
    return readBoatsSailed(world) >= openingBoats;
}

/** The boats that have sailed from the island. */
export function readBoatsSailed(world: World) {
    const boat = findBoat(world);
    return (boat && readTrait(boat, BoatTrait)?.sailed) ?? 0;
}

/** Bottles of row `row`'s juice the order still lacks. */
export function countLacking(boat: Boat, row: number) {
    return (boat.asks[row] ?? 0) - (boat.loaded[row] ?? 0);
}

export function isLoaded(boat: Boat) {
    return boatRows.every((_, row) => countLacking(boat, row) <= 0);
}

/** Crates of bottles the deckhand lays on the deck: one for each twelve
 *  loaded, and one more for a part once the boat is due off, so the last
 *  bottle always sends him with a crate. Up to the deck's spots. */
export function countCrates(boat: Boat) {
    return Math.min(deckCrateSpots.length, countBatches(boat));
}

/** The twelves loaded, and the part once the boat is due off, past the
 *  deck's spots too. */
function countBatches(boat: Boat) {
    const loaded = boat.loaded.reduce((sum, count) => sum + count, 0);
    const round = isCastOffDue(boat) ? Math.ceil : Math.floor;
    return round(loaded / basketCapacity);
}

/** Bottles of each row loaded but not yet in a crate the deckhand has
 *  laid on the deck, a twelve he has still to fetch among them. */
export function countLooseBottles(boat: Boat) {
    return boatRows.map((_, row) => boat.loose[row] ?? 0);
}

/** `loose` less the crate the deckhand lays, up to a twelve. */
export function takeCrateBottles(loose: readonly number[]) {
    return takeFirstBottles(loose, basketCapacity);
}

/** Whether the order runs on a clock: every boat but the first. */
export function isTimedOrder(boat: Boat) {
    return boat.sailed > 0;
}

/** What the island can make, which sizes a boat's ask: its Juicery, and
 *  the fruit its trees grow in a standard order's time, by fruit. */
export interface Supply {
    juicery: Juicery | undefined;
    grown: Record<Fruit, number>;
}

/** The island's supply now. */
export function readSupply(world: World): Supply {
    const grown: Record<Fruit, number> = {
        [PlotCrop.Lime]: 0,
        [PlotCrop.Orange]: 0,
        [PlotCrop.Mango]: 0,
    };
    for (const entity of world.query(SocketTrait)) {
        const socket = readTrait(entity, SocketTrait);
        if (!socket?.planted) continue;
        const { perHarvest, growSeconds } = fruits[socket.fruit];
        grown[socket.fruit] += (perHarvest * orderSeconds) / growSeconds;
    }
    return { juicery: readJuicery(world), grown };
}

/** The standard order's bottles: about two minutes of the presses that
 *  stand, at least six, then no more than the trees grow in that time,
 *  which caps the six too. */
export function countStandardBottles({ juicery, grown }: Supply) {
    const pressed =
        (orderSeconds / readBottleSeconds(juicery)) * countOpenPresses(juicery);
    let picked = 0;
    for (const fruit of Object.values(grown)) picked += fruit;
    return Math.min(
        Math.max(fewestBottles, Math.round(pressed)),
        Math.round(picked),
    );
}

/** Splits `plain` bottles between the fruits' rows: the lime the share
 *  the boat after `sailed` takes, the other fruits the rest by what their
 *  trees grow, each no more than its trees grow in an order's time, and a
 *  fruit taking what another cannot. */
function splitPlain(
    asks: number[],
    plain: number,
    sailed: number,
    { grown }: Supply,
) {
    const limeGrown = Math.round(grown[PlotCrop.Lime]);
    const share = limeShares[sailed % limeShares.length];
    const shared = plain - Math.min(Math.round(plain * share), limeGrown);
    let othersGrown = 0;
    for (const fruit of otherFruits) othersGrown += Math.round(grown[fruit]);
    let left = shared;
    for (const fruit of otherFruits) {
        const fruitGrown = Math.round(grown[fruit]);
        const fair =
            othersGrown > 0
                ? Math.round((shared * fruitGrown) / othersGrown)
                : 0;
        const take = Math.min(fair, fruitGrown, left);
        asks[findFruitRow(fruit)] = take;
        left -= take;
    }
    for (const fruit of otherFruits) {
        const row = findFruitRow(fruit);
        const take = Math.min(left, Math.round(grown[fruit]) - asks[row]);
        asks[row] += take;
        left -= take;
    }
    asks[limeRow] = Math.min(plain - (shared - left), limeGrown);
}

/** Whether the boat after `sailed` is one of the opening's two, whose
 *  orders are fixed. */
export function isOpeningBoat(sailed: number) {
    return sailed < openingBoats;
}

/** What one of the opening's boats asks for, by row: the first four
 *  lime, the second the standard order split between the juices the
 *  island grows. */
export function calculateOrder(sailed: number, supply: Supply): number[] {
    const asks = boatRows.map(() => 0);
    if (sailed === 0) asks[limeRow] = firstOrder;
    else splitPlain(asks, countStandardBottles(supply), sailed, supply);
    return asks;
}

/** What `offer` asks the boat after `sailed` for, by row, from the
 *  trees, the presses and the recipes the island has now. */
export function calculateOffer(
    offer: BoatOffer,
    sailed: number,
    supply: Supply,
): number[] {
    const { juicery } = supply;
    const asks = boatRows.map(() => 0);
    const standard = countStandardBottles(supply);
    const { size } = offerTerms[offer];
    const learned = blendRecipes.filter((recipe) =>
        isRecipeLearned(juicery, recipe),
    );
    switch (offer) {
        case BoatOffer.Trader:
            splitPlain(
                asks,
                Math.min(
                    mostTraderBottles,
                    standard,
                    Math.max(fewestBottles, Math.round(standard * size)),
                ),
                sailed,
                supply,
            );
            return asks;
        case BoatOffer.Contract: {
            const total = Math.round(standard * size);
            let plain = total;
            if (learned.length > 0) {
                const blend = learned[sailed % learned.length];
                const { west, east, pressTimeScale } = blends[blend];
                const ask =
                    (west.count + east.count) *
                    Math.max(1, Math.round(total / bottlesPerBlendBatch));
                asks[boatRows.findIndex((row) => row.blend === blend)] = ask;
                //  A blend bottle takes `pressTimeScale` plain bottles' time.
                plain = Math.max(fewestBottles, total - ask * pressTimeScale);
            }
            splitPlain(asks, plain, sailed, supply);
            return asks;
        }
        case BoatOffer.Rush: {
            const row = findDearestRow(learned, supply);
            let bottles = Math.max(fewestBottles, Math.round(standard * size));
            const { blend, fruit } = boatRows[row];
            if (fruit)
                bottles = Math.min(bottles, Math.round(supply.grown[fruit]));
            const batch = blend
                ? blends[blend].west.count + blends[blend].east.count
                : 1;
            asks[row] = Math.ceil(bottles / batch) * batch;
            return asks;
        }
    }
}

/** The row of the dearest juice by base price, of the fruits the island
 *  grows and the blends it knows, the earlier row on a tie. */
function findDearestRow(learned: readonly Blend[], { grown }: Supply) {
    let dearest = limeRow;
    boatRows.forEach(({ blend, fruit, bottlePrice }, row) => {
        if (blend && !learned.includes(blend)) return;
        if (fruit && grown[fruit] === 0) return;
        if (bottlePrice > boatRows[dearest].bottlePrice) dearest = row;
    });
    return dearest;
}

/** Each offer the dock posts for the boat after `sailed`. */
function postOffers(sailed: number, supply: Supply) {
    const offers: PostedOffers = {};
    for (const offer of Object.values(BoatOffer))
        offers[offer] = calculateOffer(offer, sailed, supply);
    return offers;
}

/** Whether the crew may choose `offer` for the next boat: the rush only
 *  once Rosa's trust allows. */
export function isOffered(boat: Boat, offer: BoatOffer) {
    return offer !== BoatOffer.Rush || boat.trust >= trustForRush;
}

/** The bonus a full load of `asks` pays as it leaves: `share` of its
 *  bottles' base price again, known as the order posts. */
export function calculateBonus(asks: readonly number[], share: number) {
    let base = 0;
    boatRows.forEach(({ bottlePrice }, row) => {
        base += bottlePrice * (asks[row] ?? 0);
    });
    return Math.round(base * share);
}

/** The share of its base price the boat after `sailed` pays again for a
 *  full load. */
export function readBonusShare(sailed: number) {
    return isOpeningBoat(sailed) ? fullLoadBonus : offerBonus;
}

/** The boat takes a bottle of a juice its order still lacks while it is
 *  moored, and leaves any other good where it is. */
export function checkAtBoat({ to, item, accepted }: CargoTransferCheckContext) {
    const boat = to && readTrait(to, BoatTrait);
    if (!boat) return null;
    if (boat.state !== BoatState.Moored)
        return { refusal: CargoRefusal.Refused, detail: "No boat is in." };
    if (isCastOffDue(boat))
        return {
            refusal: CargoRefusal.Refused,
            detail: "The boat is casting off.",
        };
    const row = boatRows.findIndex(({ juice }) => juice.name === item.cargo);
    if (row < 0)
        return {
            refusal: CargoRefusal.Refused,
            detail: "The boat takes juice.",
        };
    const taking = accepted.filter(({ cargo }) => cargo === item.cargo).length;
    if (countLacking(boat, row) - taking > 0) return null;
    return {
        refusal: CargoRefusal.Refused,
        detail: "The boat has all the bottles of that juice it asked for.",
    };
}

/** A transfer onto the boat loads what it took, in the same transaction:
 *  the bottles go into its order, and each one's price lands in the
 *  treasury. The loader's passport takes the island's stamp. */
export function loadBoat({
    writer,
    world,
    to,
    carrier,
    items,
}: CargoTransferContext) {
    const boat = to && readTrait(to, BoatTrait);
    if (!to || !boat) return null;
    const held = readTreasury(world);
    if (!held)
        throw new Error("boat.ts: the island has no treasury to pay into.");
    const loaded = boatRows.map((_, row) => boat.loaded[row] ?? 0);
    const loose = boatRows.map((_, row) => boat.loose[row] ?? 0);
    const receipt = createReceipt();
    for (const item of items) {
        const row = boatRows.findIndex(
            ({ juice }) => juice.name === item.cargo,
        );
        const price = calculateBottlePrice(world, item);
        //  checkAtBoat refused it before the transfer began.
        if (row < 0 || price === undefined)
            throw new Error(`boat.ts: the boat takes no ${item.cargo}.`);
        loaded[row]++;
        loose[row]++;
        addSaleItem(receipt, { cargo: item.cargo, price: price });
    }
    removeCargo(writer, to, { count: items.length });
    editList(writer, to, BoatTrait.fields.loaded).copyFrom(loaded);
    editList(writer, to, BoatTrait.fields.loose).copyFrom(loose);
    if (carrier) countSale(writer, world, { carrier, count: items.length });
    const loader = carrier && findCreditedPlayer(world, carrier);
    countFairLoad(writer, world, { carrier, bottles: items.length });
    if (loader) {
        addContribution(writer, world, loader, { bottles: items.length });
        stampPassport(writer, world, loader);
    }
    creditTreasury(writer, { held, receipt });
    return null;
}

/** Whether the boat is done at the dock: loaded, or a later boat's wait
 *  run out. The islanders plugin casts it off once its crew stands
 *  still. */
export function isCastOffDue(boat: Boat) {
    return isLoaded(boat) || (isTimedOrder(boat) && boat.waitLeftSeconds === 0);
}

/** Sets the recipe board's flag once the opening's two boats have
 *  sailed; the board stands once the level that opens the recipes
 *  comes too. */
function openRecipeBoard(step: AuthoritativeStep, sailed: number) {
    const juicery = findJuicery(step.world);
    if (isOpeningBoat(sailed) || !juicery) return;
    if (!readTrait(juicery, JuiceryTrait)?.recipeBoard)
        setTrait(step, juicery, JuiceryTrait, { recipeBoard: true });
}

/** A boat cast off: the boats sailed with it, and whether it left with
 *  its order loaded in full, which the mangrove trail's tides wait for. */
export const BoatSailedEvent = defineEvent(
    "boatSailed",
    { sailed: 0, isFull: false },
    { scope: EventScope.Global, replication: EventReplication.AuthorityOnly },
);

/** Casts the boat off: a full load pays its bonus, and a full contract
 *  gives a mark of Rosa's trust in the same write. The next boat comes
 *  `nextBoatSeconds` on, its offers posted from the second's cast-off
 *  on, and the second's cast-off, loaded or not, opens the recipe
 *  board. */
export function castOff(step: AuthoritativeStep, entity: Entity, boat: Boat) {
    const sailed = boat.sailed + 1;
    openRecipeBoard(step, sailed);
    const now = readUnixSeconds(step.world);
    const isFull = isLoaded(boat);
    if (isFull) {
        const held = readTreasury(step.world);
        if (held) {
            const receipt = createReceipt();
            receipt.coins = calculateBonus(
                boat.asks,
                readBonusShare(boat.sailed),
            );
            creditTreasury(step, { held, receipt });
        }
    }
    const isFullContract =
        isFull &&
        !isOpeningBoat(boat.sailed) &&
        boat.order === BoatOffer.Contract;
    setTrait(step, entity, BoatTrait, {
        state: BoatState.Away,
        leftAtSeconds: now,
        arrivesAtSeconds: now + nextBoatSeconds,
        waitLeftSeconds: 0,
        sailed,
        trust: boat.trust + (isFullContract ? 1 : 0),
        offers: isOpeningBoat(sailed)
            ? {}
            : postOffers(sailed, readSupply(step.world)),
    });
    //  A boat that asked nothing, as one does of an island with no trees,
    //  sails full with no load, which counts toward no level.
    if (isFull && boat.asks.some((count) => count > 0))
        countLevelGoal(step, step.world, {
            kind: LevelGoal.BoatsLoaded,
            count: 1,
        });
    emitEvent(step, BoatSailedEvent, { sailed, isFull });
}

/** Whether the dock has posted its offers for the next boat. */
function isPosted(boat: Boat) {
    return boat.offers[BoatOffer.Trader] !== undefined;
}

/** The order the next boat brings as it sails in: the opening's fixed
 *  one, or the crew's choice among the posted offers. */
function readArrivingOrder(step: AuthoritativeStep, boat: Boat) {
    if (isOpeningBoat(boat.sailed))
        return calculateOrder(boat.sailed, readSupply(step.world));
    const posted = boat.offers[boat.chosen];
    return posted
        ? [...posted]
        : calculateOffer(boat.chosen, boat.sailed, readSupply(step.world));
}

/** Runs the boat on the wall clock: the first one soon after the
 *  island's level opens the dock, its order posted as it sails in,
 *  moored once in, and its wait counted down, only while a player is on,
 *  so a crew away comes back to the boat it left. */
function runBoat(step: AuthoritativeStep) {
    const entity = findBoat(step.world);
    const boat = entity && readTrait(entity, BoatTrait);
    if (!entity || !boat) return;
    const now = readUnixSeconds(step.world);
    //  An island whose second boat sailed before the board existed.
    openRecipeBoard(step, boat.sailed);
    switch (boat.state) {
        case BoatState.Away:
            if (boat.arrivesAtSeconds === 0) {
                if (isFeatureOpen(readJuicery(step.world), IslandFeature.Dock))
                    setTrait(step, entity, BoatTrait, {
                        arrivesAtSeconds: now + firstBoatSeconds,
                    });
            } else if (now >= boat.arrivesAtSeconds) {
                setTrait(step, entity, BoatTrait, {
                    state: BoatState.Arriving,
                    stacked: 0,
                    order: boat.chosen,
                    offers: {},
                });
                editList(step, entity, BoatTrait.fields.asks).copyFrom(
                    readArrivingOrder(step, boat),
                );
                for (const field of [
                    BoatTrait.fields.loaded,
                    BoatTrait.fields.loose,
                ])
                    editList(step, entity, field).copyFrom(
                        boatRows.map(() => 0),
                    );
            }
            //  An island saved with its dock empty before the offers.
            else if (!isOpeningBoat(boat.sailed) && !isPosted(boat))
                setTrait(step, entity, BoatTrait, {
                    offers: postOffers(boat.sailed, readSupply(step.world)),
                });
            return;
        case BoatState.Arriving:
            if (now >= boat.arrivesAtSeconds + sailSeconds)
                setTrait(step, entity, BoatTrait, {
                    state: BoatState.Moored,
                    waitLeftSeconds: !isTimedOrder(boat)
                        ? 0
                        : isOpeningBoat(boat.sailed)
                          ? waitSeconds
                          : offerTerms[boat.order].waitSeconds,
                });
            return;
        case BoatState.Moored: {
            if (isCastOffDue(boat) || !isTimedOrder(boat)) return;
            if (!isIslandPeopled(step.world)) return;
            //  A second's countdown, written once a second.
            if (!isEvery(step, 1)) return;
            setTrait(step, entity, BoatTrait, {
                waitLeftSeconds: boat.waitLeftSeconds - 1,
            });
        }
    }
}

/** Why the room refuses an offer the boat card chose. */
export enum BoatOfferRefusal {
    /** A visitor reads the offers but chooses none, as a visitor spends
     *  nothing. */
    Visitor = "visitor",
    /** The opening's boats are fixed, and the rush waits for Rosa's
     *  trust. */
    Unoffered = "unoffered",
    /** A boat is in: the offers post as it casts off. */
    BoatIn = "boat-in",
}

/** Sets the crew's choice for the next boat, which repeats for every boat
 *  after until someone changes it. The log keeps each change. */
function chooseOffers(step: AuthoritativeStep) {
    for (const command of readCommands(
        step,
        boatOrders.commands.chooseBoatOffer,
    )) {
        const { offer } = command.payload;
        const entity = findBoat(step.world);
        const boat = entity && readTrait(entity, BoatTrait);
        if (readWorldStanding(command.player) === WorldStanding.Visitor)
            command.refuse(BoatOfferRefusal.Visitor);
        else if (!entity || !boat || boat.state !== BoatState.Away)
            command.refuse(BoatOfferRefusal.BoatIn);
        else if (isOpeningBoat(boat.sailed) || !isOffered(boat, offer))
            command.refuse(BoatOfferRefusal.Unoffered);
        else {
            if (boat.chosen !== offer) {
                setTrait(step, entity, BoatTrait, { chosen: offer });
                writeIslandLog(step, step.world, {
                    player: command.player,
                    action: IslandAction.ChoseOffer,
                    thing: offer,
                });
            }
            command.accept();
        }
    }
}

export const boatOrders = definePlugin(() => ({
    name: "boat",
    commands: {
        chooseBoatOffer: defineCommand(
            { offer: oneOf(BoatOffer) },
            {
                refusals: Object.values(BoatOfferRefusal),
                perSecond: maxCommandsPerSecond,
                burst: maxCommandBurst,
            },
        ),
    },
    systems: [
        defineSystem({
            name: "sail",
            phase: Phase.Rules,
            description:
                "Brings the next boat in with its order, and counts a later boat's wait down while a player is on.",
            run: runBoat,
        }),
        defineSystem({
            name: "choose",
            phase: Phase.Rules,
            answers: ["chooseBoatOffer"],
            description:
                "Sets the crew's choice among the offers posted for the next boat.",
            run: chooseOffers,
        }),
    ],
}))();

/** The boat's sway at anchor, a slow roll, which the moored deckhand
 *  rides: the sea's waves lift and tilt it, so it takes no rise of its
 *  own. */
export const boatSwell = defineIdleMotion({
    kind: IdleMotionKind.Float,
    periodSeconds: 4.5,
    height: 0,
    rollRadians: 0.045,
    pitchRadians: 0.015,
    pivot: [0, 0.3, 0],
    seed: 7,
});
