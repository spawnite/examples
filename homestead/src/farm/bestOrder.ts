import {
    createQuery,
    defineTrait,
    findEntity,
    findTimeOfDay,
    Not,
    setTrait,
    type AuthoritativeStep,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import { countItem } from "@spawnite/engine/inventory";
import {
    RequestBoardTrait,
    type VillagerRequest,
} from "../kits/diorama-village";
import { isNightHour } from "./barn";
import { isGoodOpen } from "./book";
import { isFarmItem, type FarmItem } from "./items";
import { readKeptMap } from "./keptLand";
import { FarmMap, FarmMapTrait, LeftMapTrait } from "./maps";
import {
    findQuay,
    findShipOrder,
    QuayTrait,
    readOrderLeft,
    readShipPay,
    readShipPhase,
    ShipPhase,
    type DockedShip,
} from "./quay";
import { readFarmHours } from "./farmHours";
import { farmRequestsByName } from "./requests";

//  Hay Day's order board and Township's orders keep a late player busy
//  with the order worth the most, and Stardew Valley's help-wanted board
//  with the day's requests. Past the last chapter built, the plate shows
//  the best-paying order the land can fill now, as a side activity, so
//  it never goes blank.

/** What kind of order a best order is. */
export enum OrderKind {
    /** A request pinned on a map's board. */
    Request = "request",
    /** The docked ship's order at the harbour's quay. */
    Ship = "ship",
}

/** Which order: its kind, and the request's or the ship order's name. */
export interface OrderKey {
    kind: OrderKind;
    name: string;
}

/** An order the plate may show: which, the map it is filled on, the
 *  coins filling it still pays, the goods it asks and those given it
 *  already, the share of it the bag and the given goods cover, 0 to 1,
 *  whether it takes goods now, and whether the land can make every good
 *  it still asks from the buildings that stand. */
export interface OrderCandidate extends OrderKey {
    map: FarmMap;
    coins: number;
    asked: Readonly<Partial<Record<FarmItem, number>>>;
    given: Readonly<Partial<Record<FarmItem, number>>>;
    filledShare: number;
    isOpen: boolean;
    isMakeable: boolean;
}

/** On the world: the order the plate shows past the last chapter, held
 *  through the night, or null for none. */
export const BestOrderTrait = defineTrait("bestOrder", {
    held: (): OrderKey | null => null,
});

/** The goods `items` asks, as farm items with their counts. */
const readItemCounts = (items: Readonly<Record<string, number | undefined>>) =>
    Object.entries(items).flatMap(([item, count]): [FarmItem, number][] =>
        isFarmItem(item) && count ? [[item, count]] : [],
    );

/** The share of `asked` that `given` and `character`'s bag cover. */
function readFilledShare(
    character: Entity,
    asked: OrderCandidate["asked"],
    given: OrderCandidate["given"],
) {
    let covered = 0;
    let total = 0;
    for (const [item, count] of readItemCounts(asked)) {
        const done = Math.min(given[item] ?? 0, count);
        covered += done + Math.min(countItem(character, item), count - done);
        total += count;
    }
    return total > 0 ? covered / total : 1;
}

/** Whether the land can make every good `left` asks now. */
const isEveryGoodMade = (world: World, left: OrderCandidate["asked"]) =>
    readItemCounts(left).every(([item]) => isGoodOpen(world, item));

const standingBoards = createQuery(RequestBoardTrait, Not(LeftMapTrait));

/** The requests pinned on `map`'s board: its board's where it stands,
 *  else its kept land's. */
function readPinned(world: World, map: FarmMap, here: FarmMap) {
    const slots =
        map === here
            ? findEntity(world, standingBoards)?.get(RequestBoardTrait)?.slots
            : readKeptMap(world, map)?.boards[0]?.slots;
    return (slots ?? []).flatMap(({ request }) => {
        const found = request ? farmRequestsByName.get(request) : undefined;
        return found ? [found] : [];
    });
}

/** The ship at the harbour's quay: its own where the harbour stands,
 *  else its kept land's, or null. */
const readQuayShip = (world: World, here: FarmMap): DockedShip | null =>
    (here === FarmMap.Harbour
        ? findQuay(world)?.get(QuayTrait)?.ship
        : readKeptMap(world, FarmMap.Harbour)?.quay?.ship) ?? null;

/** A request pinned on a board, and the board's map. */
interface PinnedRequest {
    request: VillagerRequest;
    map: FarmMap;
}

/** `request`, pinned on `map`'s board, as a candidate for `character`. */
const readRequestCandidate = (
    world: World,
    character: Entity,
    { request, map }: PinnedRequest,
): OrderCandidate => ({
    kind: OrderKind.Request,
    name: request.name,
    map,
    coins: request.coins,
    asked: request.items,
    given: {},
    filledShare: readFilledShare(character, request.items, {}),
    //  A board takes a request's goods at any hour.
    isOpen: true,
    isMakeable: isEveryGoodMade(world, request.items),
});

/** The ship at the harbour's quay as a candidate for `character`, or
 *  none with no ship there. */
function readShipCandidate(
    world: World,
    character: Entity,
    here: FarmMap,
): OrderCandidate | undefined {
    const ship = readQuayShip(world, here);
    const order = ship && findShipOrder(ship.order);
    if (!ship || !order) return undefined;
    const now = readFarmHours(world);
    return {
        kind: OrderKind.Ship,
        name: order.name,
        map: FarmMap.Harbour,
        //  What working toward it pays from here: a part-loaded ship has
        //  paid for what it holds already.
        coins: readShipPay(ship).toCome,
        asked: order.items,
        given: ship.loaded,
        filledShare: readFilledShare(character, order.items, ship.loaded),
        isOpen:
            ship.sailedAtHours === null &&
            now < ship.sailsAtHours &&
            readShipPhase(ship, now) === ShipPhase.Berthed,
        isMakeable: isEveryGoodMade(world, readOrderLeft(order, ship.loaded)),
    };
}

/** The map the player stands on. */
const readHere = (world: World) => world.get(FarmMapTrait)?.map ?? FarmMap.Farm;

// ponytail: a short list each rules step at the chain's last step; a
// scratch pool if a profile shows its garbage in a tick.
/** Every order the plate may show now, as `character` holds goods: each
 *  board's pinned requests, then the ship at the quay. */
export function readOrderCandidates(
    world: World,
    character: Entity,
): OrderCandidate[] {
    const here = readHere(world);
    const candidates: OrderCandidate[] = [];
    for (const map of Object.values(FarmMap))
        for (const request of readPinned(world, map, here))
            candidates.push(
                readRequestCandidate(world, character, { request, map }),
            );
    const ship = readShipCandidate(world, character, here);
    if (ship) candidates.push(ship);
    return candidates;
}

/** Whether `candidate` counts: it takes goods now and the land makes
 *  every good it still asks. */
export const isOrderCounted = (candidate: OrderCandidate) =>
    candidate.isOpen && candidate.isMakeable;

/** Whether `a` beats `b` for the player on `here`: more coins, then the
 *  share nearer filled, then the order on the map the player stands on. */
export function isBetterOrder(
    a: OrderCandidate,
    b: OrderCandidate,
    here: FarmMap,
) {
    if (a.coins !== b.coins) return a.coins > b.coins;
    if (a.filledShare !== b.filledShare) return a.filledShare > b.filledShare;
    return a.map === here && b.map !== here;
}

/** The best of `candidates` that counts for a player on `here`, the
 *  first on a full tie, or none. */
export function pickBestOrder(
    candidates: readonly OrderCandidate[],
    here: FarmMap,
) {
    let best: OrderCandidate | undefined;
    for (const candidate of candidates)
        if (
            isOrderCounted(candidate) &&
            (!best || isBetterOrder(candidate, best, here))
        )
            best = candidate;
    return best;
}

/** Whether `candidate` is the order `key` names. */
const isOrder = (candidate: OrderKey, key: OrderKey | null) =>
    !!key && candidate.kind === key.kind && candidate.name === key.name;

/** Holds the order the plate shows: by day the best that counts now, and
 *  at night the one it showed at dusk while that still counts, so the
 *  plate does not jump while the player sleeps. */
export function holdBestOrder(step: AuthoritativeStep, character: Entity) {
    const { world } = step;
    const held = world.get(BestOrderTrait)?.held ?? null;
    const candidates = readOrderCandidates(world, character);
    const isNight = isNightHour(findTimeOfDay(world) ?? 12);
    if (
        isNight &&
        candidates.some(
            (candidate) =>
                isOrder(candidate, held) && isOrderCounted(candidate),
        )
    )
        return;
    const best = pickBestOrder(candidates, readHere(world));
    if (best ? isOrder(best, held) : held === null) return;
    setTrait(step, world, BestOrderTrait, {
        held: best ? { kind: best.kind, name: best.name } : null,
    });
}

/** The order the plate shows now, read fresh as `character` holds
 *  goods, or none where nothing counts, when the plate says to visit the
 *  market. Only the held order is read, by its kind and name. */
export function findShownOrder(world: World, character: Entity) {
    const held = world.get(BestOrderTrait)?.held ?? null;
    if (!held) return undefined;
    const here = readHere(world);
    if (held.kind === OrderKind.Ship) {
        const ship = readShipCandidate(world, character, here);
        return ship && isOrder(ship, held) ? ship : undefined;
    }
    for (const map of Object.values(FarmMap)) {
        const request = readPinned(world, map, here).find(
            ({ name }) => name === held.name,
        );
        if (request)
            return readRequestCandidate(world, character, { request, map });
    }
    return undefined;
}
