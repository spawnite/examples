import {
    createQuery,
    defineEvent,
    definePlugin,
    defineSave,
    defineSystem,
    defineTrait,
    editList,
    emitEvent,
    EventReplication,
    EventScope,
    findEntity,
    list,
    Phase,
    PlayerTrait,
    readEvents,
    readPlayerId,
    readTrait,
    readUnixSeconds,
    setTrait,
    transact,
    WhenAbsent,
    type AuthoritativeStep,
    type Authority,
    type DeepReadonly,
    type Entity,
    type PlayerEntity,
    type World,
} from "@spawnite/engine/core";
import { findCreditedPlayer } from "../workers/helpers";
import { createListTrimStep } from "../records/listSteps";
import {
    addCargo,
    CargoRefusal,
    countCargo,
    defineCargo,
    moveCargo,
    readCargo,
    removeCargo,
    type CargoHandle,
    type CargoItem,
    type CargoTransferCheckContext,
    type CargoTransferContext,
} from "@spawnite/engine/carrying";
import { BoatSailedEvent } from "../dock/boat";
import { isSale } from "../juice/bottleBook";
import { isPlotOpen, isSocketOpen, notePlanted } from "../juice/chain";
import {
    findJuicery,
    isTreasuryOpenTo,
    readJuicery,
    SocketTrait,
} from "../juice/stations";
import { mangroveCooler } from "../juice/cargo";
import { blends, Recipe } from "../juice/recipes";
import { JuiceryTrait, isFeatureOpen } from "../juice/upgrades";
import { IslandFeature } from "../land/levels";
import { islandDaySeconds } from "../weather/dayClock";
import { IslandAction, writeIslandLog } from "../records/islandRecord";
import { type Fruit, PlotCrop, sockets } from "../land/layout";
import { islanders } from "../systems/islanders";
import { calculateGrowthSeconds } from "../weather/weather";

//  The mangrove trail: a boardwalk out
//  over the south-west shallows whose finds a full boat lays in tides. A
//  search reveals what a hiding place holds, a find is a good in the
//  carry from its laying to its coming home, a cutting plants a tree of
//  its fruit, and the three pages filed at a press teach Mangrove Cooler.
//  The journal keeps who found each find and who brought it home.

/** The trail's hiding places, each a spot in the layout. */
export enum HidingPlace {
    CrabPot = "crab-pot",
    HollowRoot = "hollow-root",
    HeronNest = "heron-nest",
    Crate = "crate",
    Rowboat = "rowboat",
    Bottle = "bottle",
}

/** The sandbar's wild trees, each holding a cutting in plain view. */
export enum WildTree {
    Lime = "wild-lime",
    Orange = "wild-orange",
}

/** Every find is a good of one of these kinds, tagged as a find, so the
 *  carry keeps it from a hire and the island crate. */
const findTag = "trail-find";
export const limeCutting = defineCargo("lime-cutting", {
    model: "cutting-lime",
    tags: [findTag, "cutting"],
});
export const orangeCutting = defineCargo("orange-cutting", {
    model: "cutting-orange",
    tags: [findTag, "cutting"],
});
export const recipePage = defineCargo("recipe-page", {
    model: "recipe-page",
    tags: [findTag, "page"],
});
export const trailKinds = [limeCutting, orangeCutting, recipePage];

/** A find's kind by its good's name. */
function requireTrailKind(cargo: string): CargoHandle {
    const kind = trailKinds.find(({ name }) => name === cargo);
    if (!kind) throw new Error(`trail.ts: ${cargo} is no find's kind.`);
    return kind;
}

/** The fruit a cutting's tree bears, by the cutting's good. */
const cuttingFruits = new Map<string, Fruit>([
    [limeCutting.name, PlotCrop.Lime],
    [orangeCutting.name, PlotCrop.Orange],
]);

/** The fruit of the tree a good of `cargo` plants, or undefined for any
 *  good but a cutting. */
export function readCuttingFruit(cargo: string) {
    return cuttingFruits.get(cargo);
}

export interface TrailDiscovery {
    /** Kept in a good's data and in the record, so never renamed or
     *  reused. */
    id: string;
    name: string;
    cargo: CargoHandle;
    /** Its picture under the HUD's `assets/ui`. */
    picture: string;
    /** Where its tide lays it. */
    at: HidingPlace | WildTree;
    /** A page's text, which hints where the next page lies. */
    text?: string;
}

export interface TrailTide {
    /** Kept in the record, so a later version adds a tide after the
     *  last. */
    id: string;
    discoveries: readonly TrailDiscovery[];
}

/** The tides, in the order full boats lay them. */
export const trailTides: readonly TrailTide[] = [
    {
        id: "tide-1",
        discoveries: [
            {
                id: "wild-lime-cutting",
                name: "Wild Lime Cutting",
                cargo: limeCutting,
                picture: "lime-cutting",
                at: WildTree.Lime,
            },
            {
                id: "wild-orange-cutting",
                name: "Wild Orange Cutting",
                cargo: orangeCutting,
                picture: "orange-cutting",
                at: WildTree.Orange,
            },
            {
                id: "page-1",
                name: "Recipe Page 1",
                cargo: recipePage,
                picture: "recipe-page",
                at: HidingPlace.Crate,
                text: "When the tide turns again, look where the heron sleeps.",
            },
        ],
    },
    {
        id: "tide-2",
        discoveries: [
            {
                id: "page-2",
                name: "Recipe Page 2",
                cargo: recipePage,
                picture: "recipe-page",
                at: HidingPlace.HeronNest,
                text: "The last page waits under something that floats.",
            },
            {
                id: "page-3",
                name: "Recipe Page 3",
                cargo: recipePage,
                picture: "recipe-page",
                at: HidingPlace.Rowboat,
                text: "One lime and one orange, pressed slow: Mangrove Cooler.",
            },
        ],
    },
];

export const trailDiscoveries: readonly TrailDiscovery[] = trailTides.flatMap(
    (tide) => tide.discoveries,
);

export function findTrailDiscovery(id: string) {
    return trailDiscoveries.find((discovery) => discovery.id === id);
}

/** Mangrove Cooler's row learns by these pages, each a find above. */
const coolerLearning = blends[Recipe.MangroveCooler].learn;
const coolerPages = "pages" in coolerLearning ? coolerLearning.pages : [];
for (const page of coolerPages)
    if (!findTrailDiscovery(page))
        throw new Error(
            `trail.ts: Mangrove Cooler learns by page ${page}, which no tide lays; add it to a tide in trailTides.`,
        );

/** The journal's entries, in the book panel's order: each find, then
 *  Mangrove Cooler's first sale. */
export const trailJournal: readonly string[] = [
    ...trailDiscoveries.map(({ id }) => id),
    Recipe.MangroveCooler,
];

/** A tide laid, and the wall-clock second it laid. */
export interface TideLaid {
    tide: string;
    atSeconds: number;
}

/** Who took a find from its hiding place or its tree, and when. */
export interface TrailCredit {
    discovery: string;
    playerId: string;
    name: string;
    atSeconds: number;
}

/** A journal entry filled: who found its find, who brought it home or
 *  sold the first bottle, and when. An entry nobody found, such as a
 *  bottle's, has an empty finder. */
export interface TrailEntry {
    entry: string;
    finderId: string;
    finderName: string;
    playerId: string;
    name: string;
    atSeconds: number;
    /** Whether a cutting came home filed at the board as a specimen,
     *  where no socket could take it, rather than planted. */
    isSpecimen: boolean;
}

export const TrailTrait = defineTrait(
    "islandTrail",
    {
        tides: list(
            (): TideLaid => ({ tide: "", atSeconds: 0 }),
            trailTides.length,
        ),
        /** The hiding places searched in the current tide. */
        searched: list(
            (): HidingPlace => HidingPlace.CrabPot,
            Object.values(HidingPlace).length,
        ),
        found: list(
            (): TrailCredit => ({
                discovery: "",
                playerId: "",
                name: "",
                atSeconds: 0,
            }),
            trailDiscoveries.length,
        ),
        journal: list(
            (): TrailEntry => ({
                entry: "",
                finderId: "",
                finderName: "",
                playerId: "",
                name: "",
                atSeconds: 0,
                isSpecimen: false,
            }),
            trailJournal.length,
        ),
        /** The second the journal filled whole and the heron was carved,
         *  or 0. */
        awardedAtSeconds: 0,
    },
    { types: { awardedAtSeconds: "uint32" } },
);

/** Version 2 cuts each stored list to its most, which version 1 kept as
 *  plain arrays. */
export const trailSaves = defineSave({
    scopes: ["world"],
    each: TrailTrait,
    version: 2,
    migrations: {
        2: createListTrimStep({
            tides: 2,
            searched: 6,
            found: 5,
            journal: 6,
        }),
    },
});

/** A hiding place's entity, which holds its tide's find in its store. */
export const HidingPlaceTrait = defineTrait("trailHidingPlace", {
    place: HidingPlace.CrabPot,
});
/** A wild tree's entity, which holds its cutting in its store. */
export const WildTreeTrait = defineTrait("trailWildTree", {
    tree: WildTree.Lime,
});
/** The trailhead's board, which keeps the finds that left a carrier's
 *  workers any other way and those a player left there. */
export const TrailBoardTrait = defineTrait("trailBoard", {});
/** Where a press files a page, in front of its hut. */
export const PageSlotTrait = defineTrait("trailPageSlot", { press: 0 });

/** A hiding place searched: what a page draws its beat from. */
export const HidingPlaceSearchedEvent = defineEvent(
    "hidingPlaceSearched",
    () => ({
        place: HidingPlace.CrabPot,
        searcher: null as Entity | null,
        isFound: false,
    }),
    {
        scope: EventScope.Global,
        replication: EventReplication.Reliable,
        entities: { searcher: WhenAbsent.Null },
    },
);

const trailQuery = createQuery(TrailTrait);
const hidingPlaceQuery = createQuery(HidingPlaceTrait);
const wildTreeQuery = createQuery(WildTreeTrait);
const boardQuery = createQuery(TrailBoardTrait);

export function findTrail(world: World) {
    return findEntity(world, trailQuery);
}

export function readTrail(world: World) {
    const trail = findTrail(world);
    return (trail && readTrait(trail, TrailTrait)) || undefined;
}

export function findHidingPlace(world: World, place: HidingPlace) {
    return world
        .query(hidingPlaceQuery)
        .find((entity) => readTrait(entity, HidingPlaceTrait)?.place === place);
}

export function findWildTree(world: World, tree: WildTree) {
    return world
        .query(wildTreeQuery)
        .find((entity) => readTrait(entity, WildTreeTrait)?.tree === tree);
}

export function findTrailBoard(world: World) {
    return findEntity(world, boardQuery);
}

/** The find a good carries, by the id in its data. */
export function readDiscoveryId({ data }: DeepReadonly<CargoItem>) {
    const id = data?.discovery;
    return typeof id === "string" ? id : undefined;
}

type Trail = NonNullable<ReturnType<typeof readTrail>>;

/** Whether each find of `tide` has been taken from where it lay. */
function isTideWalked(trail: DeepReadonly<Trail>, tide: TrailTide) {
    return tide.discoveries.every(({ id }) =>
        trail.found.some((credit) => credit.discovery === id),
    );
}

/** The finds of the current tide still to take. */
export function countFindsLeft(trail: DeepReadonly<Trail> | undefined) {
    const last = trail?.tides.at(-1);
    const tide = last && trailTides.find(({ id }) => id === last.tide);
    if (!trail || !tide) return 0;
    return tide.discoveries.filter(
        ({ id }) => !trail.found.some((credit) => credit.discovery === id),
    ).length;
}

/** Whether a tide waits on the trail: laid, with a find still to take. */
export function isTideWaiting(trail: DeepReadonly<Trail> | undefined) {
    return countFindsLeft(trail) > 0;
}

/** The pages of Mangrove Cooler filed so far. */
export function countPagesFiled(world: World) {
    const journal = readTrail(world)?.journal ?? [];
    return coolerPages.filter((page) =>
        journal.some(({ entry }) => entry === page),
    ).length;
}

/** The first boat whose full load lays a tide as it casts off: the
 *  third, a rule of its own beside the level that opens the trail, which
 *  in play comes after more full boats than these, so it bites only on
 *  an island whose holdings raised its level. */
const firstTideBoat = 3;

/** Whether `place` is a hiding place rather than a wild tree. */
export function isHidingPlace(
    place: HidingPlace | WildTree,
): place is HidingPlace {
    return Object.values(HidingPlace).some((each) => each === place);
}

/** The entity holding a find laid at `at`. */
function findHolder(world: World, at: HidingPlace | WildTree) {
    return isHidingPlace(at)
        ? findHidingPlace(world, at)
        : findWildTree(world, at);
}

/** Lays the next tide as a full boat from the third on casts off, once
 *  the last is walked and an island day has passed since it laid: each
 *  find a good in its hiding place's or its tree's store, in one
 *  transaction with the record. */
function layTides(step: AuthoritativeStep) {
    //  The trail waits for the level that opens the shore.
    if (!isFeatureOpen(readJuicery(step.world), IslandFeature.Island)) return;
    for (const { record } of readEvents(step, BoatSailedEvent)) {
        if (!record.isFull || record.sailed < firstTideBoat) continue;
        const entity = findTrail(step.world);
        const trail = entity && readTrait(entity, TrailTrait);
        if (!entity || !trail) continue;
        const tide = trailTides[trail.tides.length];
        if (!tide) continue;
        const last = trail.tides.at(-1);
        const now = readUnixSeconds(step);
        if (
            last &&
            (!isTideWalked(trail, trailTides[trail.tides.length - 1]) ||
                now - last.atSeconds < islandDaySeconds)
        )
            continue;
        transact(step, () => {
            for (const { id, cargo, at } of tide.discoveries) {
                const holder = findHolder(step.world, at);
                if (!holder)
                    throw new Error(
                        `trail.ts: no entity holds the trail's ${at}; mount it in IslandChain.`,
                    );
                addCargo(step, holder, { cargo, data: { discovery: id } });
            }
            editList(step, entity, TrailTrait.fields.tides).push({
                tide: tide.id,
                atSeconds: now,
            });
            editList(step, entity, TrailTrait.fields.searched).clear();
            writeIslandLog(step, step.world, {
                player: null,
                action: IslandAction.TideLaid,
                thing: tide.id,
            });
        });
    }
}

/** A worker at hiding place `place` searches it: once a tide, for every
 *  player, revealing what its store holds. */
export function searchPlace(
    step: AuthoritativeStep,
    place: HidingPlace,
    searcher: Entity,
) {
    const entity = findHidingPlace(step.world, place);
    const trailEntity = findTrail(step.world);
    const trail = trailEntity && readTrait(trailEntity, TrailTrait);
    if (!entity || !trailEntity || !trail || trail.tides.length === 0) return;
    if (trail.searched.includes(place)) return;
    editList(step, trailEntity, TrailTrait.fields.searched).push(place);
    emitEvent(step, HidingPlaceSearchedEvent, {
        place,
        searcher,
        isFound: countCargo(entity) > 0,
    });
}

interface HomeOptions {
    /** Who brought it home, or sold the first bottle. */
    player: PlayerEntity | null;
    entry: string;
    /** A cutting filed at the board, not planted. */
    specimen?: boolean;
}

/** Fills the journal's `entry` with its finder and `player`, unless it is
 *  filled, and carves the heron once every entry is. */
function bringHome(
    writer: Authority,
    world: World,
    { player, entry, specimen = false }: HomeOptions,
) {
    const entity = findTrail(world);
    const trail = entity && readTrait(entity, TrailTrait);
    if (!entity || !trail) return;
    if (trail.journal.some((filled) => filled.entry === entry)) return;
    const credit = trail.found.find((found) => found.discovery === entry);
    const atSeconds = readUnixSeconds(world);
    const journal = editList(writer, entity, TrailTrait.fields.journal);
    journal.push({
        entry,
        finderId: credit?.playerId ?? "",
        finderName: credit?.name ?? "",
        playerId: player ? readPlayerId(player) : "",
        name: (player && readTrait(player, PlayerTrait)?.name) || "",
        atSeconds,
        isSpecimen: specimen,
    });
    const isWhole = trailJournal.every((each) =>
        journal.items.some((filled) => filled.entry === each),
    );
    if (isWhole && trail.awardedAtSeconds === 0)
        setTrait(writer, entity, TrailTrait, { awardedAtSeconds: atSeconds });
    if (findTrailDiscovery(entry))
        writeIslandLog(writer, world, {
            player,
            action: IslandAction.BroughtHome,
            thing: entry,
        });
}

/** The cutting `carrier` holds whose tree an empty socket of `fruit`
 *  takes, or undefined. */
function findCutting(carrier: Entity, fruit: Fruit) {
    return readCargo(carrier).find(
        ({ cargo }) => cuttingFruits.get(cargo) === fruit,
    );
}

/** Whether an empty socket that takes `fruit` is left in a plot that
 *  stands. */
export function isSocketLeft(world: World, fruit: Fruit) {
    const juicery = readJuicery(world);
    return world.query(SocketTrait).some((entity) => {
        const socket = readTrait(entity, SocketTrait);
        return (
            !!socket &&
            !socket.planted &&
            sockets[socket.socket].fruit === fruit &&
            isPlotOpen(juicery, sockets[socket.socket].plot)
        );
    });
}

/** Whether `player` at a socket with a cutting plants it there: a member
 *  or the owner, or anyone on a public island, as a tree purchase. */
export function isCuttingPlantable(world: World, player: PlayerEntity) {
    return isTreasuryOpenTo(world, player);
}

export interface PlantCuttingOptions {
    /** The empty socket's entity. */
    tree: Entity;
    carrier: Entity;
    player: PlayerEntity;
}

/** A worker at an empty socket, sent by a player who may plant, holding a
 *  cutting of the fruit the socket takes, plants it there: a bought tree
 *  that costs the treasury nothing, in one transaction with the cutting's
 *  leaving and its journal entry. Answers whether it planted. */
export function plantCutting(
    step: AuthoritativeStep,
    { tree, carrier, player }: PlantCuttingOptions,
) {
    const socket = readTrait(tree, SocketTrait);
    if (!socket || socket.planted) return false;
    const { fruit } = sockets[socket.socket];
    //  A cutting plants as a tree purchase does, in an orchard open.
    if (!isSocketOpen(readJuicery(step.world), socket.socket)) return false;
    if (!isCuttingPlantable(step.world, player)) return false;
    const cutting = findCutting(carrier, fruit);
    if (!cutting) return false;
    const discovery = readDiscoveryId(cutting);
    const now = calculateGrowthSeconds(step.world);
    transact(step, () => {
        removeCargo(step, carrier, {
            filter: { cargo: [requireTrailKind(cutting.cargo)] },
        });
        setTrait(step, tree, SocketTrait, {
            planted: true,
            fruit,
            growStartedAtSeconds: now,
        });
        notePlanted(step, { socket: socket.socket, planter: player });
        writeIslandLog(step, step.world, {
            player,
            action: IslandAction.Planted,
            thing: fruit,
        });
        if (discovery)
            bringHome(step, step.world, { player, entry: discovery });
    });
    return true;
}

export interface TendBoardOptions {
    carrier: Entity;
    /** The player the island credits for what the carrier brings. */
    player: PlayerEntity | null;
}

/** A worker at the trailhead's board: a cutting no socket can take is filed
 *  there as a pressed specimen; any other find held is left on the
 *  board; and with nothing to leave, the board gives back the find it
 *  has kept longest. */
export function tendBoard(
    step: AuthoritativeStep,
    { carrier, player }: TendBoardOptions,
) {
    const board = findTrailBoard(step.world);
    if (!board) return;
    const held = readCargo(carrier).find(
        (item) => readDiscoveryId(item) !== undefined,
    );
    if (!held) {
        moveCargo(step, { from: board, to: carrier, count: 1 });
        return;
    }
    const fruit = cuttingFruits.get(held.cargo);
    const discovery = readDiscoveryId(held);
    if (fruit && discovery && !isSocketLeft(step.world, fruit)) {
        transact(step, () => {
            removeCargo(step, carrier, {
                filter: { cargo: [requireTrailKind(held.cargo)] },
            });
            bringHome(step, step.world, {
                player,
                entry: discovery,
                specimen: true,
            });
        });
        return;
    }
    moveCargo(step, {
        from: carrier,
        to: board,
        count: 1,
        filter: { cargo: [requireTrailKind(held.cargo)] },
    });
}

const findFilter = { tags: [findTag] };

/** Moves each find that left a carrier's hands to the world's recovery,
 *  as on leaving, a disconnect or a fall, to the trailhead's board. */
function returnLostFinds(step: AuthoritativeStep) {
    if (countCargo(step.world, findFilter) === 0) return;
    const board = findTrailBoard(step.world);
    if (board)
        moveCargo(step, { from: step.world, to: board, filter: findFilter });
}

/** Whether `item` is one of the trail's finds. */
function isFind(item: DeepReadonly<CargoItem>) {
    return trailKinds.some(({ name }) => name === item.cargo);
}

/** A find goes only to a player's hands, and never from the island
 *  crate, since a lost one goes back to the trailhead's board. */
export function checkTrailFind({
    world,
    from,
    to,
    carrier,
    item,
}: CargoTransferCheckContext) {
    if (!isFind(item) || !carrier || to !== carrier) return null;
    if (!findCreditedPlayer(world, carrier))
        return {
            refusal: CargoRefusal.Refused,
            detail: "A find is for the crew's workers.",
        };
    if (from === null)
        return {
            refusal: CargoRefusal.Refused,
            detail: "A lost find goes back to the trailhead's board.",
        };
    return null;
}

/** Credits a find taken from its hiding place or its tree to the player
 *  who took it, logs it, and files each page walked into a press, which
 *  teaches Mangrove Cooler with the last. Fills the journal's Mangrove
 *  Cooler entry with its first bottle sold. */
export function commitTrailTransfer({
    writer,
    world,
    from,
    to,
    carrier,
    items,
}: CargoTransferContext) {
    const player = (carrier && findCreditedPlayer(world, carrier)) || null;
    if (from && (from.has(HidingPlaceTrait) || from.has(WildTreeTrait)))
        creditFinds(writer, world, player, items);
    if (to?.has(PageSlotTrait)) fileFinds(writer, world, player, to, items);
    if (
        to &&
        isSale(to) &&
        items.some(({ cargo }) => cargo === mangroveCooler.name)
    )
        bringHome(writer, world, { player, entry: Recipe.MangroveCooler });
    return null;
}

function creditFinds(
    writer: Authority,
    world: World,
    player: PlayerEntity | null,
    items: readonly DeepReadonly<CargoItem>[],
) {
    const entity = findTrail(world);
    const trail = entity && readTrait(entity, TrailTrait);
    if (!entity || !trail || !player) return;
    const found = editList(writer, entity, TrailTrait.fields.found);
    for (const item of items) {
        const discovery = readDiscoveryId(item);
        if (
            !discovery ||
            found.items.some((each) => each.discovery === discovery)
        )
            continue;
        found.push({
            discovery,
            playerId: readPlayerId(player),
            name: readTrait(player, PlayerTrait)?.name ?? "",
            atSeconds: readUnixSeconds(world),
        });
        writeIslandLog(writer, world, {
            player,
            action: IslandAction.Found,
            thing: discovery,
        });
    }
}

function fileFinds(
    writer: Authority,
    world: World,
    player: PlayerEntity | null,
    slot: Entity,
    items: readonly DeepReadonly<CargoItem>[],
) {
    removeCargo(writer, slot, { count: items.length });
    for (const item of items) {
        const discovery = readDiscoveryId(item);
        if (discovery) bringHome(writer, world, { player, entry: discovery });
    }
    const journal = readTrail(world)?.journal ?? [];
    const juicery = findJuicery(world);
    const isTaught = coolerPages.every((page) =>
        journal.some(({ entry }) => entry === page),
    );
    if (!juicery || !isTaught || readJuicery(world)?.mangroveCooler) return;
    setTrait(writer, juicery, JuiceryTrait, { mangroveCooler: true });
    writeIslandLog(writer, world, {
        player,
        action: IslandAction.Learned,
        thing: Recipe.MangroveCooler,
    });
}

export const mangroveTrail = definePlugin(() => ({
    name: "mangrove-trail",
    systems: [
        defineSystem({
            name: "lay",
            phase: Phase.Rules,
            after: [islanders.systems.castOff],
            description:
                "Lays the trail's next tide of finds as a full boat from the third on casts off.",
            run: layTides,
        }),
        defineSystem({
            name: "return",
            phase: Phase.Rules,
            description:
                "Moves each find that left a carrier's hands from recovery to the trailhead's board.",
            run: returnLostFinds,
        }),
    ],
}))();
