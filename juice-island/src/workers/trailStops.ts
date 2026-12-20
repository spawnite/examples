import {
    measureLength,
    readField,
    type Entity,
    type PlayerEntity,
    type World,
} from "@spawnite/engine/core";
import { countCargo, readCargo } from "@spawnite/engine/carrying";
import type { Vector3Like } from "three";
import { findNearestEmptySocket } from "../juice/chain";
import { findSocket, SocketTrait, readJuicery } from "../juice/stations";
import { countOpenPresses } from "../juice/hoppers";
import {
    hidingPlaceSpots,
    pageSlotSpot,
    trailBoardCentre,
    wildTreeSpots,
    type Spot,
} from "../land/layout";
import {
    findHidingPlace,
    isHidingPlace,
    findTrailBoard,
    findWildTree,
    HidingPlace,
    isCuttingPlantable,
    readCuttingFruit,
    readTrail,
    recipePage,
    WildTree,
} from "../trail/trail";
import { readTreeStand, type WorkerOrder } from "./workplaces";

/** The places a Search order names, by its index: the hiding places,
 *  then the wild trees; the trailhead's board comes after them. */
export const trailPlaces: readonly (HidingPlace | WildTree)[] = [
    ...Object.values(HidingPlace),
    ...Object.values(WildTree),
];
export const boardIndex = trailPlaces.length;

/** The index of the Search order for `place`. */
export function findTrailIndex(place: HidingPlace | WildTree) {
    return trailPlaces.indexOf(place);
}

/** Where a Search order's place stands, at the boardwalk's height. */
export function readTrailSpot(index: number): Spot {
    return trailSpots[index] ?? trailSpots[boardIndex];
}

function placeTrailSpot(index: number): Spot {
    const place = trailPlaces[index];
    const [x, z] =
        place === undefined
            ? trailBoardCentre
            : isHidingPlace(place)
              ? hidingPlaceSpots[place]
              : wildTreeSpots[place === WildTree.Lime ? "lime" : "orange"];
    return [x, trailHeight, z];
}

/** Metres above the sea the boardwalk and the sandbar stand at, which a
 *  find's station shares. */
const trailHeight = 0.3;
/** Metres from a trail place a worker searches it or takes its find, as a
 *  player's character did from the boardwalk. */
export const findReach = 1.6;

/** Each Search order's place, by its index, the board's last. */
const trailSpots = Array.from({ length: trailPlaces.length + 1 }, (_, index) =>
    placeTrailSpot(index),
);

/** The store a Search order at `index` takes its find from. */
export function findTrailStore(world: World, index: number) {
    const place = trailPlaces[index];
    if (place === undefined) return findTrailBoard(world);
    return isHidingPlace(place)
        ? findHidingPlace(world, place)
        : findWildTree(world, place);
}

/** Whether a Search order at `index` has a find to bring home now: an
 *  unsearched hiding place once a tide is laid, or a store that holds
 *  one. */
export function isFindWaiting(world: World, index: number) {
    if (index > boardIndex) return false;
    const store = findTrailStore(world, index);
    if (store && countCargo(store) > 0) return true;
    const place = trailPlaces[index];
    const trail = readTrail(world);
    return (
        place !== undefined &&
        isHidingPlace(place) &&
        !!trail &&
        trail.tides.length > 0 &&
        !trail.searched.includes(place)
    );
}

/** Where a worker takes the find it holds: a cutting to the socket its
 *  order chose, else the board; a page to the nearest press's slot, and
 *  anything else to the board. */
export function readFindDrop(
    world: World,
    { worker, at, socket }: FindDropOptions,
): Spot {
    const [held] = readCargo(worker);
    const board = readTrailSpot(boardIndex);
    if (held && readCuttingFruit(held.cargo))
        return socket >= 0 ? readTreeStand(socket) : board;
    if (held?.cargo !== recipePage.name) return board;
    const open = countOpenPresses(readJuicery(world));
    let nearest = 0;
    for (let press = 1; press < open; press++)
        if (
            measureLength(...flatten(pageSlotSpot(press), at)) <
            measureLength(...flatten(pageSlotSpot(nearest), at))
        )
            nearest = press;
    return pageSlotSpot(nearest);
}

interface FindDropOptions {
    worker: Entity;
    at: Vector3Like;
    socket: number;
}

/** The socket a cutting held by `worker` goes to: the one its order chose
 *  while it stands empty, else the nearest empty one of its fruit from
 *  `at`, while the sender may plant; -1 for none. */
export function chooseCuttingSocket(
    world: World,
    { worker, at, order, player }: CuttingSocketOptions,
) {
    const [held] = readCargo(worker);
    const fruit = held && readCuttingFruit(held.cargo);
    if (!fruit || !player || !isCuttingPlantable(world, player)) return -1;
    const chosen = order.socket >= 0 && findSocket(world, order.socket);
    if (chosen && !readField(chosen, SocketTrait, "planted"))
        return order.socket;
    return findNearestEmptySocket(world, { from: at, fruit }) ?? -1;
}

interface CuttingSocketOptions {
    worker: Entity;
    at: Vector3Like;
    order: WorkerOrder;
    player: PlayerEntity | null;
}

/** The east and south metres from `at` to `spot`. */
function flatten([x, , z]: Spot, at: Vector3Like): [number, number] {
    return [x - at.x, z - at.z];
}
