import {
    characterInputs,
    createQuery,
    findCharacter,
    readEach,
    readField,
    readInput,
    readTrait,
    measureLength,
    TransformTrait,
    type Entity,
    type PlayerEntity,
    type World,
} from "@spawnite/engine/core";
import {
    findIdleWorker,
    isWorkerIdle,
    OrderTrait,
    WorkerTrait,
} from "@spawnite/engine/orders";
import { islandLevels } from "../land/levels";
import { readCargo } from "@spawnite/engine/carrying";
import {
    defineTutorial,
    isTutorialCompleted,
    TutorialsSkipTrait,
    TutorialsTrait,
    type Tutorial,
    type TutorialPageEnd,
} from "@spawnite/engine/tutorials";
import {
    isSocketOpen,
    findNearestEmptySocket,
    findNearestPlantedTree,
    findNearestSapling,
} from "../juice/chain";
import {
    countPlantedTrees,
    findSocket,
    isTreasuryOpenTo,
    readJuicery,
    findPressPart,
    PlantedTreeTrait,
    SocketTrait,
    TreePlantedEvent,
} from "../juice/stations";
import { calculateTreePrice } from "../juice/upgrades";
import { readFruitKind, countOpenPresses } from "../juice/hoppers";
import { readTreasury } from "../juice/treasury";
import {
    hasIslanderFor,
    isChoreDoneBy,
    OrderKind,
    OrderStage,
    teachableChores,
    type TeachableChore,
} from "../workers/helpers";
import {
    boatDeck,
    mooring,
    plateau,
    PlotCrop,
    plotsMiddle,
    sockets,
    treeSpacing,
    type Spot,
} from "../land/layout";
import {
    findTapOrder,
    readOrderTarget,
    readTapSpot,
    socketTapReach,
} from "./tap";
import { Vector3, type Camera, type Ray } from "three";
import type { Size } from "@react-three/fiber";
import { BoatState, BoatTrait, findBoat } from "../dock/boat";
import { isWanted } from "../workers/workplaces";
import {
    findOrderedIslander,
    isIslandWorker,
    isOrderOpenTo,
    readWorkerOrder,
} from "../workers/orderState";

//  The island's tutorials, each shown once to each player as what it
//  teaches first becomes possible, with no words, as Hay Day's opening
//  points at the next field. A new island shows them again to the player
//  who made it.

/** Whether `player` may plant a lime tree now: the player spends the
 *  treasury, a lime plot stands open and empty, and the treasury holds
 *  the next tree's price. */
export function canPlantLime(world: World, player: PlayerEntity) {
    if (!isTreasuryOpenTo(world, player)) return false;
    const price = calculateTreePrice(countPlantedTrees(world));
    if ((readTreasury(world)?.coins ?? 0) < price) return false;
    const juicery = readJuicery(world);
    for (let index = 0; index < sockets.length; index++) {
        if (sockets[index].fruit !== PlotCrop.Lime) continue;
        if (!isSocketOpen(juicery, index)) continue;
        const socket = findSocket(world, index);
        if (socket && socket.get(SocketTrait)?.planted === false) return true;
    }
    return false;
}

/** Whether the island teaches `player`: every player whose tutorials
 *  loaded, once on each island, visitors included, so a newcomer by invite
 *  learns where the newcomer lands. The game's one rule for who is taught, which each step
 *  and the guide's lines read; teaching only the owner and members would
 *  be `readWorldStanding(player) !== WorldStanding.Visitor`. */
export function isTaughtHere(player: Entity) {
    return player.has(TutorialsTrait);
}

/** Whether the page teaches `player` now: the island teaches the player,
 *  and the player has not turned the tutorials off. */
export function isTeaching(player: Entity) {
    return (
        isTaughtHere(player) && !readTrait(player, TutorialsSkipTrait)?.skipped
    );
}

/** The first live goal or the timed island caption introduces the island. */
export const islandIntroTutorial = defineTutorial("island-intro", {
    when: ({ player }) => isTaughtHere(player),
    until: { page: true },
});

/** The lobby's caption: one line over Other islands the first time the
 *  player opens it, with a hand at Create new. The page completes it as
 *  the lobby closes. */
export const lobbyIntroTutorial = defineTutorial("lobby-intro", {
    when: ({ player }) => isTaughtHere(player),
    until: { page: true },
});

/** The hand points at the plot and then its price. The player completes
 *  the step by planting, either with a purchase or from a cutting. */
export const plantTutorial = defineTutorial("plant", {
    when: ({ world, player }) =>
        isTaughtHere(player) && canPlantLime(world, player),
    until: {
        event: TreePlantedEvent,
        player: ({ record }) => record.planter,
    },
});

/** The tree the walk step points beside for `player`: the player's first
 *  of the visit, as `PlantedTreeTrait` keeps it, or for a player who
 *  rejoined since, the sapling nearest the plots' middle, else the planted
 *  tree nearest it. Null while no tree stands.
 *  ponytail: the rejoin fallback is not latched, so a player who rejoins
 *  mid-walk and taps just before their sapling bears may see the hand move
 *  to the planted tree nearest the middle; saving the socket per pending
 *  walk would lift it, at the cost of a saved fact. */
function findWalkTree(world: World, player: PlayerEntity) {
    const planted = readTrait(player, PlantedTreeTrait)?.socket;
    if (planted !== undefined) {
        const tree = findSocket(world, planted);
        if (tree && readField(tree, SocketTrait, "planted")) return planted;
    }
    return (
        findNearestSapling(world, plotsMiddle) ??
        findNearestPlantedTree(world, plotsMiddle)
    );
}

/** Writes into `spot` the ground beside socket `socket`'s tree that the
 *  walk step points at: the middle of the four tree spots round it, on its
 *  side toward its plot's middle, clear of every tree's tap reach, so a tap
 *  there reads as ground. */
function readWalkSpot(socket: number, spot: Spot): Spot {
    const {
        spot: [x, z],
        plot,
    } = sockets[socket];
    const half = treeSpacing / 2;
    spot[0] = x + Math.sign(plot.centre[0] - x) * half;
    spot[1] = plateau;
    spot[2] = z + Math.sign(plot.centre[1] - z) * half;
    return spot;
}

/** Where `player`'s walk step's hand points, or null while no tree
 *  stands. */
export function findWalkSpot(world: World, player: PlayerEntity): Spot | null {
    const tree = findWalkTree(world, player);
    return tree === null ? null : readWalkSpot(tree, [0, 0, 0]);
}

/** Metres from the walk spot within which the player's islander has
 *  arrived: a walk stops within its reach of the point it heads to. */
const walkArrivalReach = 1;

/** The spot `isWalkDone` reads into. */
const walkSpotScratch: Spot = [0, 0, 0];

/** Whether `player`'s islander has walked as the walk step teaches: it
 *  stands at the step's spot, or the player pushes it by the movement
 *  keys, which teach the same move. */
function isWalkDone(world: World, player: PlayerEntity) {
    const islander = findCharacter(world, player);
    if (!islander) return false;
    // A pick walks to the tree too. Don't send a player back to the
    // ground beside it when the next job is to sell the fruit.
    if (
        readWorkerOrder(islander)?.kind === OrderKind.Pick ||
        readCargo(islander).some(({ cargo }) => readFruitKind(cargo))
    )
        return true;
    const move = readInput(islander, characterInputs.move);
    if (move.x !== 0 || move.y !== 0) return true;
    const tree = findWalkTree(world, player);
    const position = readTrait(islander, TransformTrait)?.position;
    if (tree === null || !position) return false;
    const [x, , z] = readWalkSpot(tree, walkSpotScratch);
    return measureLength(position.x - x, position.z - z) <= walkArrivalReach;
}

/** Whether the walk step may show `player`: the player has planted, has
 *  an islander, and a tree stands to point beside. */
function isWalkEligible(world: World, player: PlayerEntity) {
    return (
        isTutorialCompleted(player, plantTutorial) &&
        findCharacter(world, player) !== null &&
        findWalkTree(world, player) !== null
    );
}

/** Whether `player`'s walk step waits to be done, which holds every
 *  chore's tutorial back: the engine draws a step in view before one off
 *  screen, so the pick's pointer would draw over a walk spot panned out of
 *  view. */
function isWalkWaiting(world: World, player: PlayerEntity) {
    return (
        !isTutorialCompleted(player, walkTutorial) &&
        isWalkEligible(world, player)
    );
}

/** Tap to walk, right after the first tree: the hand points at the ground
 *  beside it, and the player's islander arriving there completes it, as
 *  mobile games teach a move with one pointed tap. A player who walks by
 *  the keys first is never shown it. Every chore's tutorial waits for it. */
export const walkTutorial = defineTutorial("walk", {
    when: ({ world, player }) =>
        isTaughtHere(player) && isWalkEligible(world, player),
    until: ({ world, player }) => isWalkDone(world, player),
});

/** The workers a visitor's tap sends. */
const freeWorkerOptions = { where: isIslandWorker };

/** Whether a tap of `player`'s would send the islander that teaches the
 *  player: the player's own, and never a worker in its place, as no
 *  tycoon's helper does a tutorial's step. A visitor on a private island
 *  is taught by the worker a tap sends. */
function hasFreeIslander(world: World, player: PlayerEntity) {
    const own = findCharacter(world, player);
    if (own?.has(WorkerTrait)) return isWorkerIdle(own);
    return findIdleWorker(world, freeWorkerOptions) !== null;
}

/** Whether a tap on the thing an order of `chore` at `index` works sends
 *  that chore, to a thing no islander works: a press whose tap would
 *  carry its bottles is no handle to hold, and a spout whose bottles the
 *  moored boat wants is the boat's, not the counter's. */
function isChoreTappable(world: World, chore: TeachableChore, index: number) {
    if (findTapOrder(world, readOrderTarget(chore, index))?.kind !== chore)
        return false;
    //  The boat takes a loader a tap, so one already loading claims it not.
    if (
        chore !== OrderKind.Load &&
        findOrderedIslander(world, { kind: chore, index })
    )
        return false;
    if (chore !== OrderKind.Carry) return true;
    const spout = findPressPart(world, { part: "spout", press: index });
    return !!spout && !isWanted(world, OrderKind.Load, readCargo(spout));
}

/** The socket or press whose tap does `chore` now, nearest the middle of
 *  the plots, or 0 for the moored boat; -1 while none waits.
 *  ponytail: nearest the plots' middle, not the player's islander, so the
 *  room and the page agree with no position passed; the islander's own
 *  spot once a playtest finds the pointer far from it. */
export function findChoreTap(world: World, chore: TeachableChore): number {
    if (chore === OrderKind.Load)
        return isChoreTappable(world, chore, 0) ? 0 : -1;
    const count =
        chore === OrderKind.Pick
            ? sockets.length
            : countOpenPresses(readJuicery(world));
    let nearest = -1;
    let distance = Infinity;
    for (let index = 0; index < count; index++) {
        if (!isChoreTappable(world, chore, index)) continue;
        const [x, , z] = readTapSpot(readOrderTarget(chore, index));
        const along = measureLength(x - plotsMiddle.x, z - plotsMiddle.z);
        if (along >= distance) continue;
        distance = along;
        nearest = index;
    }
    return nearest;
}

/** Where `chore`'s pointer stands for `player`: the thing a tap does it
 *  on, while the tap would send an islander and none the player sent is
 *  doing it; -1 otherwise. The room's tutorial, its target on the page and
 *  the marker all read it, so they agree. */
export function findChorePointer(
    world: World,
    player: PlayerEntity,
    chore: TeachableChore,
): number {
    if (isChoreUnderWay(world, player, chore)) return -1;
    if (isHandsFull(world, player, chore)) return -1;
    const tap = findChoreTap(world, chore);
    return tap >= 0 && hasFreeIslander(world, player) ? tap : -1;
}

/** Whether `player`'s own islander's hands keep it from `chore`: a full
 *  basket picks no tree, and fruit leaves no room for bottles, so the
 *  guide sends it to drop the fruit off first. Before the player's first
 *  drop-off, any fruit held counts as a full basket, so the first pick
 *  leads straight to the first sale, as Burger Please points at the
 *  counter after the first carry. */
function isHandsFull(world: World, player: PlayerEntity, chore: OrderKind) {
    const own = findCharacter(world, player);
    if (!own?.has(WorkerTrait)) return false;
    if (!isOrderOpenTo(own, chore)) return true;
    //  A tap on the press drops held fruit off before it holds the handle.
    if (
        chore === OrderKind.Hold &&
        readCargo(own).some(({ cargo }) => readFruitKind(cargo))
    )
        return true;
    return chore === OrderKind.Pick && isDropOffDue(world, player);
}

/** Whether `player`'s own islander should drop its fruit off before it
 *  picks again: its basket is full, or it holds fruit while the player is
 *  still taught the pick, which a first drop-off completes. */
export function isDropOffDue(world: World, player: PlayerEntity) {
    const own = findCharacter(world, player);
    if (!own) return false;
    if (!isOrderOpenTo(own, OrderKind.Pick)) return true;
    return (
        isTeaching(player) &&
        !isTutorialCompleted(player, choreTutorials[OrderKind.Pick]) &&
        readCargo(own).some(({ cargo }) => readFruitKind(cargo))
    );
}

/** Metres a grown tree stands to its crown's top: the 1.3 m model at the
 *  orchard's height scale of 3.2 to 3.45, as `layOrchardTree` lays it. */
const grownTreeHeight = 4.4;

/** Metres round a press's or the boat's tap spot the pointer's hole
 *  frames: a press hut's front, and the boat's loading side. */
const pressHoleRadius = 1.8;
// The 8.4 m hull, its sail and the loading place 3.3 m away on the pier.
const boatHoleRadius = 5.3;

/** The sphere a chore's step frames, in metres, which its hole shows. */
export interface ChoreHole {
    position: Spot;
    radius: number;
}

/** The plot the hand and the tap share, including the overlay's padding. */
export function findPlantHole(world: World) {
    const index = findNearestEmptySocket(world, {
        from: plotsMiddle,
        fruit: PlotCrop.Lime,
    });
    if (index === null) return null;
    const [x, z] = sockets[index].spot;
    const position: Spot = [x, plateau, z];
    return { index, position, radius: socketTapReach };
}

/** The sphere `chore`'s step frames round the thing at `index` a tap
 *  does it on: a ripe tree whole, its crown with its foot, since the
 *  player presses the crown they see; a press hut's front; the boat's
 *  loading side. */
export function readChoreHole(chore: TeachableChore, index: number): ChoreHole {
    const [x, y, z] = readTapSpot(readOrderTarget(chore, index));
    if (chore === OrderKind.Pick)
        return {
            position: [x, y + grownTreeHeight / 2, z],
            radius: grownTreeHeight / 2,
        };
    if (chore === OrderKind.Load)
        return {
            position: [mooring.centre[0], boatDeck + 1, mooring.centre[1]],
            radius: boatHoleRadius,
        };
    return { position: [x, y, z], radius: pressHoleRadius };
}

/** Pixels across the least hole the tutorials overlay draws round a world
 *  target, and the padding it adds round every hole. ponytail: copies of
 *  the overlay's own sizes, which it does not export; the engine's report
 *  of a tap that passed a step's hole once it gives one. */
const leastHolePixels = 48;
const holePaddingPixels = 8;

/** A chore step's hole as the overlay draws it on the canvas: its middle
 *  from the canvas's top left corner, and its radius, in CSS pixels. */
export interface ChoreHoleCircle {
    x: number;
    y: number;
    radius: number;
}

/** What `readChoreHoleCircle` projects a step's hole with. */
export interface ChoreHoleView {
    camera: Camera;
    /** The canvas's size in CSS pixels. */
    size: Pick<Size, "width" | "height">;
}

/** Scratch `readChoreHoleCircle` and `findChoreHoleTap` write in place. */
const holeMiddle = new Vector3();
const holeSide = new Vector3();
const holeView = new Vector3();
const cameraRight = new Vector3();
const tapPoint = new Vector3();

/** The circle the overlay draws round `chore`'s hole at `index` as
 *  `camera` sees it, the way its world targets place one; null while the
 *  hole's middle is off the canvas, where the overlay points from the
 *  canvas's edge and every tap passes. */
export function readChoreHoleCircle(
    chore: TeachableChore,
    index: number,
    view: ChoreHoleView,
): ChoreHoleCircle | null {
    return projectTutorialHole(readChoreHole(chore, index), view);
}

/** The same projection for the plot, walk and chore targets. */
export function projectTutorialHole(
    { position, radius }: ChoreHole,
    { camera, size }: ChoreHoleView,
): ChoreHoleCircle | null {
    holeMiddle.set(...position);
    const isAhead =
        holeView.copy(holeMiddle).applyMatrix4(camera.matrixWorldInverse).z < 0;
    cameraRight.setFromMatrixColumn(camera.matrixWorld, 0).normalize();
    holeSide
        .copy(holeMiddle)
        .addScaledVector(cameraRight, radius)
        .project(camera);
    holeMiddle.project(camera);
    if (
        !isAhead ||
        holeMiddle.z > 1 ||
        Math.abs(holeMiddle.x) > 1 ||
        Math.abs(holeMiddle.y) > 1
    )
        return null;
    return {
        x: ((holeMiddle.x + 1) / 2) * size.width,
        y: ((1 - holeMiddle.y) / 2) * size.height,
        radius:
            Math.max(
                leastHolePixels / 2,
                (Math.abs(holeSide.x - holeMiddle.x) / 2) * size.width,
            ) + holePaddingPixels,
    };
}

/** What `findChoreHoleTap` reads of a tap. */
export interface ChoreHoleTapOptions extends ChoreHoleView {
    chore: TeachableChore;
    /** The tap's ray, from `camera` through the point pressed. */
    ray: Ray;
}

/** Pixels a tap's pointer may move between its press and its release, as
 *  the island's canvas tap allows. */
export const tapTravelPixels = 4;

/** The thing `chore`'s step points `player` at, by its index, when `ray`
 *  passes through the hole the overlay draws round it; -1 otherwise, and
 *  while the hand points from the canvas's edge. The overlay drops every
 *  press that goes down outside the hole, so a release up to
 *  `tapTravelPixels` past its rim went down inside it. A tap there is the
 *  step's, whatever the island's layout would select, as the crate beside
 *  a press would take a tap at the edge of its hole.
 *  ponytail: the overlay's hole worked out again from the camera, since
 *  the engine tells a game no tap's passage through a step's hole; the
 *  engine's own report of it once it gives one. */
export function findChoreHoleTap(
    world: World,
    player: PlayerEntity,
    { chore, ray, camera, size }: ChoreHoleTapOptions,
): number {
    const index = findChorePointer(world, player, chore);
    if (index < 0) return -1;
    return hitsTutorialHole(readChoreHole(chore, index), { ray, camera, size })
        ? index
        : -1;
}

export function hitsTutorialHole(
    hole: ChoreHole,
    { ray, camera, size }: Omit<ChoreHoleTapOptions, "chore">,
) {
    const circle = projectTutorialHole(hole, { camera, size });
    if (!circle) return false;
    ray.at(1, tapPoint).project(camera);
    const x = ((tapPoint.x + 1) / 2) * size.width - circle.x;
    const y = ((1 - tapPoint.y) / 2) * size.height - circle.y;
    const reach = circle.radius + tapTravelPixels;
    return x * x + y * y <= reach * reach;
}

/** Where `chore`'s wordless marker stands for `player`: the thing a tap
 *  does it on, else the socket or press an islander works at it, or 0 for
 *  the boat a loader works; -1 for none, or while the player's own order
 *  of it runs. The page hides it while the chore's own pointer draws, so a
 *  player who joins a busy island or waits behind another tutorial's step
 *  still sees where the chore is done. A boat moored before its bottles
 *  takes none, since a tap there sends nobody. */
export function findChoreMarker(
    world: World,
    player: PlayerEntity,
    chore: TeachableChore,
): number {
    //  A visitor's tap sends a worker, so an island with none has no
    //  chore a visitor can start.
    if (!hasIslanderFor(world, player)) return -1;
    if (isChoreUnderWay(world, player, chore)) return -1;
    if (isHandsFull(world, player, chore)) return -1;
    const tap = findChoreTap(world, chore);
    if (tap >= 0) return tap;
    //  A boat that sailed takes no marker, whoever still walks to it.
    if (chore === OrderKind.Load && !isBoatMoored(world)) return -1;
    let worked = -1;
    readEach(world, orderedQuery, ([order], worker) => {
        if (worked >= 0 || order.kind !== chore) return;
        //  A loader the boat no longer wants, as once it sails, walks its
        //  bottles to the counter instead.
        if (chore === OrderKind.Load)
            worked = order.stage === OrderStage.Sell ? -1 : 0;
        else worked = readWorkerOrder(worker)?.index ?? -1;
    });
    return worked;
}

/** Whether an islander `player` sent works an order of `chore` now. */
export function isChoreUnderWay(
    world: World,
    player: PlayerEntity,
    chore: OrderKind,
) {
    let isUnderWay = false;
    readEach(world, orderedQuery, ([order]) => {
        if (order.player === player && order.kind === chore) isUnderWay = true;
    });
    return isUnderWay;
}

const orderedQuery = /*#__PURE__*/ createQuery(OrderTrait);

function isBoatMoored(world: World) {
    const boat = findBoat(world);
    return !!boat && readField(boat, BoatTrait, "state") === BoatState.Moored;
}

/** A chore's tutorial: shown to each player while a tap would do the
 *  chore and none the player sent is under way, whether or not the island
 *  is taught it, so the pointer hides as the islander walks and comes back
 *  after an order called off. The chore done, the goods put down or the
 *  handle held, ends it. */
function defineChoreTutorial(chore: TeachableChore) {
    return defineTutorial(`chore-${chore}`, {
        when: ({ world, player }) =>
            isTaughtHere(player) &&
            !isWalkWaiting(world, player) &&
            findChorePointer(world, player, chore) >= 0,
        until: ({ player }) => isChoreDoneBy(player, chore),
    });
}

/** Each chore a worker takes on its own, taught before the workers take
 *  it, as Hay Day and Township point at each first action. The boat's
 *  comes before the counter's, so a boat that moors first is loaded
 *  first. */
export const choreTutorials = {
    [OrderKind.Pick]: defineChoreTutorial(OrderKind.Pick),
    [OrderKind.Hold]: defineChoreTutorial(OrderKind.Hold),
    [OrderKind.Load]: defineChoreTutorial(OrderKind.Load),
    [OrderKind.Carry]: defineChoreTutorial(OrderKind.Carry),
} as const satisfies Record<TeachableChore, ReturnType<typeof defineTutorial>>;

/** The chore `tutorial` teaches, or null for a tutorial of no chore. */
export function findTutorialChore(tutorial: Tutorial | null) {
    return (
        teachableChores.find((chore) => choreTutorials[chore] === tutorial) ??
        null
    );
}

/** The zoom hint: once the player's first tree is planted, while it grows
 *  and nothing waits on a tap, the page shows a wordless pinch or wheel
 *  over the island, and the player's own zoom
 *  completes it, as Google Maps and Hay Day teach a pinch once. It points
 *  at nothing, so the engine draws no step and holds no tap for it, and
 *  it waits while another tutorial's hand shows. */
export const zoomTutorial = defineTutorial("zoom", {
    when: ({ player }) =>
        isTaughtHere(player) && isTutorialCompleted(player, plantTutorial),
    until: { page: true },
});

/** The opening guide's spend steps: the line under the next move's button
 *  the first time the treasury can pay for each. */
export enum SpendStep {
    Tree = "tree",
    /** An upgrade of the presses, bought at a press. */
    Upgrade = "upgrade",
    /** A new press or a plot, bought at its For sale sign. */
    Site = "site",
    Hire = "hire",
    /** "Upgrade island", bought at the station whose goal it counted. */
    Level = "level",
}

/** A spend step's record that `player` saw it, which the page completes
 *  as the step first shows. The guide draws its own line, so `when` never holds
 *  and the engine's hand never draws it. */
function defineSpendTutorial(step: SpendStep) {
    return defineTutorial(`spend-${step}`, {
        when: () => false,
        until: { page: true },
    });
}

/** "Upgrade island"'s record for each level it buys, by level, since
 *  each level is bought at the station its own goal counts at: level 2's
 *  keeps the spend step's name. */
export const levelTutorials: ReadonlyMap<
    number,
    Tutorial<TutorialPageEnd>
> = new Map(
    islandLevels.slice(1).map((_, index) => {
        const level = index + 2;
        return [
            level,
            level === 2
                ? defineSpendTutorial(SpendStep.Level)
                : defineTutorial(`spend-level-${level}`, {
                      when: () => false,
                      until: { page: true },
                  }),
        ];
    }),
);

/** Each spend step's record, kept in the player's tutorials. */
export const spendTutorials: Record<SpendStep, Tutorial<TutorialPageEnd>> = {
    [SpendStep.Tree]: defineSpendTutorial(SpendStep.Tree),
    [SpendStep.Upgrade]: defineSpendTutorial(SpendStep.Upgrade),
    [SpendStep.Site]: defineSpendTutorial(SpendStep.Site),
    [SpendStep.Hire]: defineSpendTutorial(SpendStep.Hire),
    [SpendStep.Level]: levelTutorials.get(2)!,
};
