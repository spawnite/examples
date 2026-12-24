import {
    createQuery,
    measureLength,
    readEach,
    readField,
    readTrait,
    readUnixSeconds,
    type Entity,
    type PlayerEntity,
    type World,
} from "@spawnite/engine/core";
import { CargoStoreTrait, readCargo } from "@spawnite/engine/carrying";
import { OrderTrait, WorkerTrait } from "@spawnite/engine/orders";
import { Box3, Matrix4, Plane, Vector3, Ray } from "three";
import { BoatState, BoatTrait, findBoat } from "../dock/boat";
import { IslandFeature, LevelGoal } from "../land/levels";
import { isPlotOpen, isSocketOpen } from "../juice/chain";
import {
    findIslandCrate,
    IslandCrateTrait,
    findPressPart,
    findSocket,
    isTreasuryOpenTo,
    readJuicery,
    SocketTrait,
} from "../juice/stations";
import { isFeatureOpen, isPressOpen } from "../juice/upgrades";
import { isSiteOnSale, saleSites } from "../land/forSale";
import models from "../models.json";
import { readTreeScale } from "../views/treeGrowth";
import { isDepositAvailable } from "../workers/workers";
import { isGoldenOnly, isWanted } from "../workers/workplaces";
import { boardIndex, readTrailSpot } from "../workers/trailStops";
import {
    depositStandIndex,
    isOrderWorkAvailable,
    readWorkerOrder,
    readMostIslanders,
} from "../workers/orderState";
import { OrderKind } from "../workers/helpers";
import {
    hutHeight,
    listPressTierBounds,
    readHutCentre,
} from "../views/pressHut";
import {
    boatDeck,
    boatLoadSpot,
    dockTurn,
    mooring,
    bookShelfSpot,
    counterSpot,
    counterZone,
    fruitStandZone,
    dockBoardSpot,
    fruitStandSpot,
    stallScale,
    stallTurn,
    fairStallSpot,
    pavilionCrateSpot,
    plateau,
    crateSpot,
    isInZone,
    presses,
    sockets,
    tastingStandSpot,
    toolRackZone,
    treeSpacing,
    type Spot,
} from "../land/layout";

//  What a tap on the island lands on, from where its ray meets the
//  plateau: a station a worker works or a purchase stands at. The island
//  reads its own layout rather than the meshes, so a tap that lands a
//  finger's width off a tree still takes it, as Hay Day's fields take a
//  tap near their edge.

/** The kinds of thing a tap selects. */
export enum TapKind {
    /** A socket of an open plot, planted or empty, by its index. */
    Socket = "socket",
    /** A press that stands, by its index. */
    Press = "press",
    /** Land or a press site for sale, by its place in `saleSites`. */
    Sale = "sale",
    Boat = "boat",
    Counter = "counter",
    /** The fruit stand, which buys a level 1 island's raw fruit. */
    FruitStand = "fruit-stand",
    Crate = "crate",
    /** The tool rack, whose bubble lends the workers a tool. */
    ToolRack = "tool-rack",
    /** A place on the mangrove trail or its board, by its Search order's
     *  index: a tap sends a worker to search it and bring its find home. */
    Trail = "trail",
    /** The tasting stand: a tap sends a worker with the bottles its
     *  customers ask for, and its bubble rings its bell. */
    Stand = "stand",
    /** The pavilion, whose tap sends a worker with the bottles its stage
     *  lacks, and whose bubble opens its sheet. */
    Pavilion = "pavilion",
    /** The bottle book's shelf, the dock's noticeboard and the fair's
     *  stall: a tap opens its sheet. */
    Book = "book",
    Tasks = "tasks",
    Fair = "fair",
}

/** The kinds whose tap opens a sheet rather than a bubble. */
export const sheetKinds: ReadonlySet<TapKind> = new Set([
    TapKind.Book,
    TapKind.Tasks,
    TapKind.Fair,
]);

/** The station whose bubble sells "Upgrade island" while the next
 *  level's goal counts there, which the next move and the guide send the
 *  player to: the fruit stand's fruit, the boat's loads, and the counter
 *  for the rest. */
export const levelGoalStations: Record<LevelGoal, TapKind> = {
    [LevelGoal.FruitSold]: TapKind.FruitStand,
    [LevelGoal.BottlesSold]: TapKind.Counter,
    [LevelGoal.BoatsLoaded]: TapKind.Boat,
    [LevelGoal.WorkerTrips]: TapKind.Counter,
    [LevelGoal.BlendsSold]: TapKind.Counter,
};

/** Where each sheet's thing stands. */
const sheetSpots: [TapKind, Spot, IslandFeature][] = [
    [TapKind.Book, bookShelfSpot, IslandFeature.Island],
    [TapKind.Tasks, dockBoardSpot, IslandFeature.Dock],
    [TapKind.Fair, fairStallSpot, IslandFeature.Island],
    [TapKind.Pavilion, pavilionCrateSpot, IslandFeature.Island],
];

export interface TapTarget {
    kind: TapKind;
    /** The socket, the press or the sale site; 0 for the rest. */
    index: number;
}

/** Metres from a socket's trunk, a station or the boat a tap takes it:
 *  half the 4 m between two trees for a socket, and a hull's length for
 *  the boat, whose deck lies below the plateau the ray is met on. */
export const socketTapReach = 2;
/** Metres from an empty socket's centre to the middle of the dashed ring
 *  the page draws round it, a little inside its tap reach, and the ring's
 *  width. A tap that meets the ground inside the ring takes the socket
 *  before a tree or a hut standing over it, as the ring is all of the
 *  socket a tree in front leaves the player to see. */
export const socketRingRadius = socketTapReach * 0.7;
export const socketRingWidth = 0.18;
/** Metres the ring sits over the ground, clear of its paint and the pit's
 *  rim; its reach is measured on that height, where the player sees it. */
export const socketRingLift = 0.05;
/** To the dashes' outer edge, which every ring drawn round an empty
 *  socket shares: a wider stroke, the chosen ring's or the light's, is
 *  drawn inward from it. */
export const socketRingReach = socketRingRadius + socketRingWidth / 2;
const ringPlane = new Plane(new Vector3(0, 1, 0), -(plateau + socketRingLift));
const ringHit = new Vector3();
const stationTapReach = 2.2;
const boatTapReach = 5;

function isNear([x, , z]: Spot, point: TapPoint, reach: number) {
    return measureLength(point.x - x, point.z - z) <= reach;
}

/** A point on the ground, in metres. */
export interface TapPoint {
    x: number;
    z: number;
}

/** Metres up a grown tree's trunk and crown a tap takes it, and how near
 *  the tap's ray passes that line, half the 4 m between trees. A sapling
 *  takes both at the share of its grown size the page draws it at. */
const treeHeight = 5.5;
const treeTapReach = 2;
/** Metres up a grown tree its crown's middle stands, and the crown's
 *  radius, as the page draws it: the lime tree's 1.25 m model, its crown
 *  from 35% of its height to its top, 0.95 m across, laid at about three
 *  times its size in `layOrchardTree`. A tap the crown takes goes to its
 *  tree before the ring of an empty socket behind it. */
const crownHeight = 2.7;
const crownRadius = 1.4;
/** Metres over a hidden socket the bottom of its planting mark's disc
 *  stands: halfway up a grown crown, which from the play camera's pitch
 *  stands the disc clear above the crown of the tree a row in front. The
 *  pin's tail hangs a fixed 0.7em below it on screen, onto that crown. */
export const plantMarkHeight = crownHeight + crownRadius / 2;
/** The share of its grown size at which a tree hides most of the ring of
 *  the socket a row behind it from the play camera. */
const hidingTreeShare = 0.6;
/** Each socket's neighbour a row nearer the camera, which looks north, in
 *  the same plot, or -1. */
const frontNeighbours = sockets.map(({ spot: [x, z], plot }) =>
    sockets.findIndex(
        (other) =>
            other.plot === plot &&
            other.spot[0] === x &&
            other.spot[1] === z + treeSpacing,
    ),
);

/** The planted trees one tap's ray passes nearest, each a socket or -1. */
interface TreeHits {
    /** Whose drawn crown the ray meets, nearest the eye. */
    crown: number;
    /** Within the reach the page draws the tree at. */
    drawn: number;
    /** Within its grown tree's reach, a touch target's floor for a
     *  sapling: its drawn reach is 21 to 30 px wide on a 360 px phone at
     *  the default camera, and the grown reach, with nothing beside it,
     *  45 to 53 px, over the 44 px the phone platforms give a target. */
    padded: number;
}

//  Written in place on each tap.
const ground = new Plane(new Vector3(0, 1, 0), -plateau);
const groundHit = new Vector3();
const hutHit = new Vector3();
const trunk = new Vector3();
const crown = new Vector3();
const crownMiddle = new Vector3();
const treeHits: TreeHits = { crown: -1, drawn: -1, padded: -1 };

/** The planted trees whose trunk and crown `ray` passes nearest, within
 *  the reach the page draws each at and within its grown tree's: a tap on
 *  a crown takes its tree, though the ray meets the ground a row behind.
 *  Written in place. */
function findTappedTrees(world: World, ray: Ray): TreeHits {
    treeHits.crown = -1;
    treeHits.drawn = -1;
    treeHits.padded = -1;
    let crownDistance = Infinity;
    let drawnDistance = Infinity;
    let paddedDistance = treeTapReach * treeTapReach;
    //  The whole second the tree's view reads, so the hit grows with the
    //  drawn sapling.
    const unixSeconds = Math.floor(readUnixSeconds(world));
    sockets.forEach(({ spot: [x, z] }, socket) => {
        const scale = readDrawnTreeScale(world, socket, unixSeconds);
        if (scale === 0) return;
        crownMiddle.set(x, plateau + crownHeight * scale, z);
        const radius = crownRadius * scale;
        if (ray.distanceSqToPoint(crownMiddle) < radius * radius) {
            const toEye = crownMiddle.distanceToSquared(ray.origin);
            if (toEye < crownDistance) {
                crownDistance = toEye;
                treeHits.crown = socket;
            }
        }
        trunk.set(x, plateau, z);
        crown.set(x, plateau + treeHeight * scale, z);
        const along = ray.distanceSqToSegment(trunk, crown);
        if (along < paddedDistance) {
            paddedDistance = along;
            treeHits.padded = socket;
        }
        const reach = treeTapReach * scale;
        if (along >= drawnDistance || along >= reach * reach) return;
        drawnDistance = along;
        treeHits.drawn = socket;
    });
    return treeHits;
}

/** The share of its grown size socket `socket`'s tree is drawn at, on
 *  the whole second the tree's view reads, or 0 with no tree. */
function readDrawnTreeScale(world: World, socket: number, unixSeconds: number) {
    const tree = findSocket(world, socket);
    const record = tree && readTrait(tree, SocketTrait);
    if (!tree || !record?.planted) return 0;
    const heldFruit = readTrait(tree, CargoStoreTrait)?.items.length ?? 0;
    return readTreeScale(world, record, { heldFruit, unixSeconds });
}

/** The empty sockets whose ring a tree a row in front hides from the play
 *  camera, each a planting mark's: a socket the island may plant, behind
 *  a tree drawn past `hidingTreeShare` of its grown size. None for a
 *  player who sees no ring. */
export function listHiddenSockets(
    world: World,
    { isRingShown = false }: TapTargetOptions = {},
) {
    if (!isRingShown) return [];
    const juicery = readJuicery(world);
    const unixSeconds = Math.floor(readUnixSeconds(world));
    return sockets.flatMap((_socket, socket) => {
        const front = frontNeighbours[socket];
        if (front < 0 || !isSocketOpen(juicery, socket)) return [];
        if (isSocketPlanted(world, socket)) return [];
        const scale = readDrawnTreeScale(world, front, unixSeconds);
        return scale >= hidingTreeShare ? [socket] : [];
    });
}

/** Whether socket `socket` holds a tree. */
export function isSocketPlanted(world: World, socket: number) {
    const tree = findSocket(world, socket);
    return !!tree && readField(tree, SocketTrait, "planted") === true;
}

/** The two slopes of stall-green, from its eaves to its ridge. The
 *  ground behind the canopy belongs to the crate and the lamp. */
function layCanopy(turn: number) {
    const up = new Vector3(0, 1, 0);
    const centre = new Vector3(...counterSpot);
    const [halfWidth, ridge, halfDepth] = models["stall-green"].bounds.max;
    const eave = 0.89;
    const roof = (side: number, end: number) =>
        new Vector3(
            halfWidth * side,
            side === 0 ? ridge : eave,
            halfDepth * end,
        )
            .multiplyScalar(stallScale)
            .applyAxisAngle(up, turn)
            .add(centre);
    return [-1, 1].flatMap((side) => [
        [roof(0, -1), roof(side, -1), roof(side, 1)],
        [roof(0, -1), roof(side, 1), roof(0, 1)],
    ]);
}

const standCanopy = layCanopy(0);
const counterCanopy = layCanopy(stallTurn);

function hasCrateGoods(world: World) {
    const crate = findIslandCrate(world);
    return !!crate && (readField(crate, IslandCrateTrait, "count") ?? 0) > 0;
}

/** The boat's hull and sail turn with the dock. The ray through either
 *  can meet the ground several metres beyond the pier. Keep the water
 *  beside the mast clear above the cabin. */
const toBerth = new Matrix4()
    .makeRotationY(dockTurn)
    .setPosition(mooring.centre[0], 0, mooring.centre[1])
    .invert();
const berthRay = new Ray();
const hull = new Box3(
    new Vector3(-1.6, 0, -4.2),
    new Vector3(1.6, boatDeck + 1, 4.2),
);
const sail = new Box3(
    new Vector3(-1.6, boatDeck, -1.5),
    new Vector3(1.6, 8.2, 1.5),
);

function hitsMooredBoat(world: World, ray: Ray) {
    berthRay.copy(ray).applyMatrix4(toBerth);
    if (!berthRay.intersectsBox(hull) && !berthRay.intersectsBox(sail))
        return false;
    const boat = findBoat(world);
    return !!boat && readField(boat, BoatTrait, "state") === BoatState.Moored;
}

const hut = new Box3();

/** The standing press whose hut or speed tiers `ray` passes through,
 *  nearest the eye, or -1: a tap on the roof takes the press, though the
 *  ray meets the ground beyond its footprint, and the air beside a tier
 *  stays the ground's. */
function findTappedPress(world: World, ray: Ray) {
    const juicery = readJuicery(world);
    const tiers = listPressTierBounds(juicery);
    let nearest = -1;
    let distance = Infinity;
    const take = (press: number) => {
        if (!ray.intersectBox(hut, hutHit)) return;
        const along = hutHit.distanceTo(ray.origin);
        if (along >= distance) return;
        distance = along;
        nearest = press;
    };
    presses.forEach(({ centre: [x, z], size: [width, depth] }, press) => {
        if (!isPressOpen(juicery, press)) return;
        hut.min.set(x - width / 2, plateau, z - depth / 2);
        hut.max.set(x + width / 2, plateau + hutHeight, z + depth / 2);
        take(press);
        const [hutX, hutZ] = readHutCentre(press);
        for (const { halfX, halfZ, bottom, top } of tiers) {
            hut.min.set(hutX - halfX, plateau + bottom, hutZ - halfZ);
            hut.max.set(hutX + halfX, plateau + top, hutZ + halfZ);
            take(press);
        }
    });
    return nearest;
}

/** Whether `player` sees the empty sockets' rings: a visitor the treasury
 *  does not serve plants nothing, so sees none. */
export function isRingShownTo(world: World, player: PlayerEntity | undefined) {
    return !!player && isTreasuryOpenTo(world, player);
}

/** What `findTapTarget` reads beside the ray: whether the player sees the
 *  empty sockets' rings, which take a tap before a tree only where drawn. */
export interface TapTargetOptions {
    isRingShown?: boolean;
}

/** What a tap along `ray` selects, or null on empty ground: an empty
 *  socket whose drawn ring the ray meets, unless a tree's crown stands in
 *  front of it, then a tree within the reach the page draws it at, a press, what
 *  the ground there holds, then a sapling as near as its grown tree, so a
 *  small tree is a whole touch target where nothing beside it takes the
 *  tap. The tap takes what the player sees first, and a tree's reach
 *  past its crown never hides the ring of a socket behind it. */
export function findTapTarget(
    world: World,
    ray: Ray,
    { isRingShown = false }: TapTargetOptions = {},
): TapTarget | null {
    const { crown, drawn, padded } = findTappedTrees(world, ray);
    const isOnGround = ray.intersectPlane(ground, groundHit) !== null;
    const ringed =
        isRingShown && ray.intersectPlane(ringPlane, ringHit)
            ? findEmptySocket(world, {
                  point: ringHit,
                  reach: socketRingReach,
                  isRinged: true,
              })
            : -1;
    //  Where a ring lies under the tap, a crown the ray meets is in front
    //  of it and keeps the tap; elsewhere the trees take it by their reach.
    if (ringed >= 0)
        return { kind: TapKind.Socket, index: crown >= 0 ? crown : ringed };
    if (drawn >= 0) return { kind: TapKind.Socket, index: drawn };
    const isStand = isFeatureOpen(readJuicery(world), IslandFeature.FruitStand);
    const canopy = isStand ? standCanopy : counterCanopy;
    if (
        canopy.some(([a, b, c]) =>
            ray.intersectTriangle(a, b, c, false, hutHit),
        )
    )
        return {
            kind: isStand ? TapKind.FruitStand : TapKind.Counter,
            index: 0,
        };
    const press = findTappedPress(world, ray);
    if (press >= 0) return { kind: TapKind.Press, index: press };
    if (hitsMooredBoat(world, ray)) return { kind: TapKind.Boat, index: 0 };
    const target = isOnGround ? findGroundTarget(world, groundHit) : null;
    if (target) return target;
    return padded >= 0 ? { kind: TapKind.Socket, index: padded } : null;
}

/** What `findEmptySocket` reads: the point on the plateau, the metres
 *  from a socket it reaches, and whether only a socket the page draws a
 *  ring round counts, one the island may plant now. */
interface EmptySocketOptions {
    point: TapPoint;
    reach: number;
    isRinged?: boolean;
}

/** The empty socket of an open plot nearest `point` within `reach`, or
 *  -1. A planted socket's tree takes its own taps, so the sale ring and
 *  the empty socket beside a sapling come first. */
function findEmptySocket(
    world: World,
    { point, reach, isRinged = false }: EmptySocketOptions,
) {
    const juicery = readJuicery(world);
    let nearest = -1;
    let distance = reach;
    sockets.forEach(({ spot: [x, z], plot }, socket) => {
        const along = measureLength(point.x - x, point.z - z);
        if (along > distance) return;
        const isOpen = isRinged
            ? isSocketOpen(juicery, socket)
            : isPlotOpen(juicery, plot);
        if (!isOpen) return;
        if (isSocketPlanted(world, socket)) return;
        distance = along;
        nearest = socket;
    });
    return nearest;
}

/** What a tap at `point` on the plateau selects, or null. */
export function findGroundTarget(
    world: World,
    point: TapPoint,
): TapTarget | null {
    const juicery = readJuicery(world);
    const sale = saleSites.findIndex(
        (site) =>
            !!juicery &&
            isSiteOnSale(juicery, site) &&
            isInZone(site.zone, point.x, point.z),
    );
    if (sale >= 0) return { kind: TapKind.Sale, index: sale };
    const socket = findEmptySocket(world, { point, reach: socketTapReach });
    if (socket >= 0) return { kind: TapKind.Socket, index: socket };
    const press = presses.findIndex(
        (zone, index) =>
            isPressOpen(juicery, index) && isInZone(zone, point.x, point.z),
    );
    if (press >= 0) return { kind: TapKind.Press, index: press };
    if (
        isFeatureOpen(juicery, IslandFeature.FruitStand) &&
        isInZone(fruitStandZone, point.x, point.z)
    )
        return { kind: TapKind.FruitStand, index: 0 };
    if (
        isFeatureOpen(juicery, IslandFeature.Juicery) &&
        isInZone(counterZone, point.x, point.z)
    )
        return { kind: TapKind.Counter, index: 0 };
    if (isNear(crateSpot, point, stationTapReach) && hasCrateGoods(world))
        return { kind: TapKind.Crate, index: 0 };
    //  The rest stand from the level that opens each: the dock's from
    //  the dock's, the rack from the workers', the shore's from its own.
    const isOpen = (feature: IslandFeature) => isFeatureOpen(juicery, feature);
    if (
        isOpen(IslandFeature.Workers) &&
        isInZone(toolRackZone, point.x, point.z)
    )
        return { kind: TapKind.ToolRack, index: 0 };
    if (isOpen(IslandFeature.Island)) {
        //  The trail's places stand close: the nearest within reach.
        let trail = -1;
        let trailDistance = stationTapReach;
        for (let index = 0; index <= boardIndex; index++) {
            const [x, , z] = readTrailSpot(index);
            const along = measureLength(point.x - x, point.z - z);
            if (along > trailDistance) continue;
            trailDistance = along;
            trail = index;
        }
        if (trail >= 0) return { kind: TapKind.Trail, index: trail };
        if (isNear(tastingStandSpot, point, stationTapReach))
            return { kind: TapKind.Stand, index: 0 };
    }
    for (const [kind, spot, feature] of sheetSpots)
        if (isOpen(feature) && isNear(spot, point, stationTapReach))
            return { kind, index: 0 };
    if (isOpen(IslandFeature.Dock) && isNear(boatLoadSpot, point, boatTapReach))
        return { kind: TapKind.Boat, index: 0 };
    return null;
}

/** Whether the moored boat wants a bottle at press `press`'s spout. */
export function isSpoutWantedByBoat(world: World, press: number) {
    const spout = findPressPart(world, { part: "spout", press });
    return !!spout && isWanted(world, OrderKind.Load, readCargo(spout));
}

/** The order a tap on `target` sends, when it has work for a worker now:
 *  the fruit `carrier`, the player's own islander, holds into the fruit
 *  stand or a press, a ripe tree's pick, a press's bottles to the counter or else its
 *  handle held while it runs, the moored boat's load, or the island
 *  crate emptied. A delivery whose only asked bottles are golden is sent
 *  too, so the room's refusal says why. Null where a tap only opens the
 *  bubble. */
export function findTapOrder(
    world: World,
    { kind, index }: TapTarget,
    carrier?: Entity | null,
): { kind: OrderKind; index: number } | null {
    //  Fruit in the player's own islander's basket goes first where the
    //  tap names a place that takes it.
    const deposit =
        kind === TapKind.FruitStand
            ? depositStandIndex
            : kind === TapKind.Press
              ? index
              : -1;
    if (deposit >= 0 && isDepositAvailable(world, carrier, deposit))
        return { kind: OrderKind.Deposit, index: deposit };
    //  The boat's bottles at a press are the boat's to load, so the tap
    //  sends nobody and the bubble names the boat, even with the handle
    //  free to hold.
    if (kind === TapKind.Press && isSpoutWantedByBoat(world, index))
        return null;
    // The room alone holds recovery cargo. Pages receive the crate's count.
    if (kind === TapKind.Crate)
        return hasCrateGoods(world)
            ? { kind: OrderKind.Crate, index: 0 }
            : null;
    const orders: { kind: OrderKind; index: number }[] =
        kind === TapKind.Socket
            ? [{ kind: OrderKind.Pick, index }]
            : kind === TapKind.Press
              ? [
                    { kind: OrderKind.Carry, index },
                    { kind: OrderKind.Hold, index },
                ]
              : kind === TapKind.Boat
                ? [{ kind: OrderKind.Load, index: 0 }]
                : kind === TapKind.Pavilion
                  ? [{ kind: OrderKind.Deliver, index: 0 }]
                  : kind === TapKind.Stand
                    ? [{ kind: OrderKind.Serve, index: 0 }]
                    : kind === TapKind.Trail
                      ? [{ kind: OrderKind.Search, index }]
                      : [];
    return (
        orders.find(
            (order) =>
                isOrderWorkAvailable(world, order.kind, order.index) ||
                isGoldenOnly(world, order.kind),
        ) ?? null
    );
}

/** Where `target` stands, which the camera brings into view as a tap
 *  selects it. */
export function readTapSpot({ kind, index }: TapTarget): Spot {
    if (kind === TapKind.Socket) {
        const [x, z] = sockets[index].spot;
        return [x, plateau, z];
    }
    if (kind === TapKind.Press) {
        const [x, z] = presses[index].centre;
        return [x, plateau, z];
    }
    //  A site's bubble stands at its sign, not its ground's middle.
    if (kind === TapKind.Sale) {
        const [x, z] = saleSites[index].sign;
        return [x, plateau, z];
    }
    if (kind === TapKind.Trail) return readTrailSpot(index);
    if (kind === TapKind.ToolRack) {
        const [x, z] = toolRackZone.centre;
        return [x, plateau, z];
    }
    const spots: Partial<Record<TapKind, Spot>> = {
        [TapKind.Boat]: boatLoadSpot,
        [TapKind.Counter]: counterSpot,
        [TapKind.FruitStand]: fruitStandSpot,
        [TapKind.Crate]: crateSpot,
        [TapKind.Stand]: tastingStandSpot,
        [TapKind.Pavilion]: pavilionCrateSpot,
        [TapKind.Book]: bookShelfSpot,
        [TapKind.Tasks]: dockBoardSpot,
        [TapKind.Fair]: fairStallSpot,
    };
    return spots[kind] ?? counterSpot;
}

const orderTapKinds: Record<OrderKind, TapKind> = {
    [OrderKind.Pick]: TapKind.Socket,
    [OrderKind.Carry]: TapKind.Press,
    [OrderKind.Hold]: TapKind.Press,
    [OrderKind.Load]: TapKind.Boat,
    [OrderKind.Deliver]: TapKind.Pavilion,
    [OrderKind.Serve]: TapKind.Stand,
    [OrderKind.Crate]: TapKind.Crate,
    [OrderKind.Search]: TapKind.Trail,
    [OrderKind.Deposit]: TapKind.Press,
};

/** The thing a tap on which sends an order of `kind` at `index`: the
 *  tree, the press, or the station a delivery or the crate names. */
export function readOrderTarget(kind: OrderKind, index: number): TapTarget {
    if (kind === OrderKind.Deposit && index === depositStandIndex)
        return { kind: TapKind.FruitStand, index: 0 };
    const target = orderTapKinds[kind];
    const isIndexed =
        target === TapKind.Socket ||
        target === TapKind.Press ||
        target === TapKind.Trail;
    return { kind: target, index: isIndexed ? index : 0 };
}

//  Every islander on an order: the workers and the players' own.
const orderedIslanderQuery = /*#__PURE__*/ createQuery(WorkerTrait, OrderTrait);

/** The islanders, workers and players' own, whose order works `target`.
 *  A player's islander dropping fruit off works no thing a tap would
 *  send another to, so it is none of them. */
export function listTargetIslanders(world: World, { kind, index }: TapTarget) {
    const found: Entity[] = [];
    readEach(world, orderedIslanderQuery, (_traits, islander) => {
        const order = readWorkerOrder(islander);
        if (!order || order.kind === OrderKind.Deposit) return;
        const target = readOrderTarget(order.kind, order.index);
        if (target.kind === kind && target.index === index)
            found.push(islander);
    });
    return found;
}

/** The islanders a thing a tap selects takes at once, the room's
 *  `readMostIslanders` for the orders a tap there sends. A tap on a thing
 *  that has them all names them rather than sending another. */
export function readMostTapIslanders(kind: TapKind) {
    let most = 1;
    for (const order of Object.values(OrderKind))
        if (order !== OrderKind.Deposit && orderTapKinds[order] === kind)
            most = Math.max(most, readMostIslanders(order));
    return most;
}
