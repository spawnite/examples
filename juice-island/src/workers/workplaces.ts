import {
    measureLength,
    readTrait,
    type DeepReadonly,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import {
    hasCargoRoom,
    readCargo,
    type CargoItem,
} from "@spawnite/engine/carrying";
import type { Vector3Like } from "three";
import {
    calculateBottlePrice,
    findPressPart,
    readJuicery,
} from "../juice/stations";
import {
    findHopper,
    isHopperRefusing,
    countOpenPresses,
    type PickerHopper,
} from "../juice/hoppers";
import {
    BoatState,
    BoatTrait,
    boatRows,
    countLacking,
    findBoat,
} from "../dock/boat";
import { HopperSide, OrderKind, OrderStage, pickerPlots } from "./helpers";
import {
    boatLoadSpot,
    pavilionCrateSpot,
    tastingStandSpot,
    eastHopperSpot,
    isInZone,
    plateau,
    sockets,
    spawn,
    spoutSpot,
    westHopperSpot,
    type Fruit,
    type Spot,
} from "../land/layout";
import { isGolden } from "../juice/golden";
import { isAskedAtStand } from "../juice/stand";
import {
    isPavilionOpen,
    readPavilion,
    readPavilionFilter,
} from "../juice/pavilion";

/** Where each worker waits for an order: beside the main path, south of
 *  the presses, a step apart. */
export function readHomeSpot(index: number): Spot {
    return [spawn[0] - 1.5 + index * 1.2, plateau, spawn[1] - 4];
}

/** The plot holding socket `socket`, by its place in `pickerPlots`. */
export function findSocketPlot(socket: number) {
    const [x, z] = sockets[socket].spot;
    return pickerPlots.findIndex((plot) => isInZone(plot, x, z));
}

/** Metres a worker's stand lies in from its plot's path toward the tree,
 *  so a picker anywhere within `pickReach` of the stand still stands
 *  within `socketReach` of the trunk: the rows stand 2 m off the path,
 *  less this, plus the reach, is 2.15, under 2.2. */
const treeStandIn = 0.7;

/** Where a worker stands to pick socket `socket`: a step in from the path
 *  between its plot's two rows, abreast of the tree, as a picker does. */
export function readTreeStand(socket: number): Spot {
    const [x, z] = sockets[socket].spot;
    const plot = pickerPlots[findSocketPlot(socket)];
    const path = plot ? plot.centre[1] : z;
    return [x, plateau, path + Math.sign(z - path) * treeStandIn];
}

/** Metres a worker stands from a spout, out of the crate. */
const spoutStandOff = 0.7;

/** Where a worker stands to take a spout's bottles. */
export function readSpoutStand(press: number): Spot {
    const [x, , z] = spoutSpot(press);
    return [x, plateau, z + spoutStandOff];
}

/** Where a hopper stands. */
export function readHopperSpot({ press, side }: PickerHopper): Spot {
    return side === HopperSide.East
        ? eastHopperSpot(press)
        : westHopperSpot(press);
}

export const hopperSides = [HopperSide.West, HopperSide.East] as const;

//  The hopper `isHopperTaking` asks about, written in place.
export const askedHopper: PickerHopper = { press: 0, side: HopperSide.West };

/** Whether a hopper of a press that stands takes `fruit` and has room:
 *  what `findWorkerHopper` finds, with no place or distance read, for a
 *  check run each step. */
export function isHopperTaking(world: World, fruit: Fruit) {
    const open = countOpenPresses(readJuicery(world));
    for (let press = 0; press < open; press++)
        for (const side of hopperSides) {
            askedHopper.press = press;
            askedHopper.side = side;
            const hopper = findHopper(world, askedHopper);
            if (
                hopper &&
                hasCargoRoom(hopper, 1) &&
                !isHopperRefusing(world, askedHopper, fruit)
            )
                return true;
        }
    return false;
}

/** The hopper nearest `from` of the presses that stand that takes `fruit`
 *  and has room, or null while none does. */
export function findWorkerHopper(
    world: World,
    from: Vector3Like,
    fruit: Fruit,
): PickerHopper | null {
    let nearest: PickerHopper | null = null;
    let distance = Infinity;
    const open = countOpenPresses(readJuicery(world));
    for (let press = 0; press < open; press++)
        for (const side of hopperSides) {
            const place = { press, side };
            const hopper = findHopper(world, place);
            if (!hopper || !hasCargoRoom(hopper, 1)) continue;
            if (isHopperRefusing(world, place, fruit)) continue;
            const [x, , z] = readHopperSpot(place);
            const along = measureLength(x - from.x, z - from.z);
            if (along < distance) {
                distance = along;
                nearest = place;
            }
        }
    return nearest;
}

/** The orders that walk a spout's bottles to a station that wants them:
 *  the moored boat, the pavilion's crate and the tasting stand. */
export const deliveryKinds: ReadonlySet<OrderKind> = new Set([
    OrderKind.Load,
    OrderKind.Deliver,
    OrderKind.Serve,
]);

/** Where a delivery order puts its bottles down. */
export function readDeliverySpot(kind: OrderKind): Spot {
    if (kind === OrderKind.Load) return boatLoadSpot;
    return kind === OrderKind.Serve ? tastingStandSpot : pavilionCrateSpot;
}

/** Whether the station a delivery of `kind` goes to still wants one of
 *  `goods`: the moored boat a bottle its order lacks, the pavilion one
 *  its next stage lacks, or any bottle once it is a bar. */
export function isWanted(
    world: World,
    kind: OrderKind,
    goods: readonly DeepReadonly<CargoItem>[],
) {
    if (kind === OrderKind.Load) {
        const boatEntity = findBoat(world);
        const boat = boatEntity && readTrait(boatEntity, BoatTrait);
        if (!boat || boat.state !== BoatState.Moored) return false;
        return goods.some(({ cargo }) => {
            const row = boatRows.findIndex(({ juice }) => juice.name === cargo);
            return row >= 0 && countLacking(boat, row) > 0;
        });
    }
    return goods.some((item) => isAsked(world, kind, item));
}

/** Whether the pavilion or the stand, by `kind`, asks for `item`: the
 *  stand a bottle a waiting customer asks for, the pavilion one its next
 *  stage lacks, or any bottle once it is a bar. A stage and the stand
 *  refuse a golden bottle, which sells for ten times at the counter;
 *  the bar buys it at its price. */
function isAsked(
    world: World,
    kind: OrderKind,
    { cargo, data }: DeepReadonly<CargoItem>,
) {
    if (kind === OrderKind.Serve)
        return !isGolden(data) && isAskedAtStand(world, cargo);
    const filter = readPavilionFilter(
        readPavilion(world),
        isPavilionOpen(world),
    );
    if (!filter) return false;
    if (!filter.cargo)
        return calculateBottlePrice(world, { cargo, data }) !== undefined;
    return (
        !isGolden(data) && filter.cargo.some((handle) => handle.name === cargo)
    );
}

/** Whether a delivery of `kind` has nothing to walk only because the
 *  bottles its station asks for are golden. */
export function isGoldenOnly(world: World, kind: OrderKind) {
    if (kind !== OrderKind.Deliver && kind !== OrderKind.Serve) return false;
    if (findDeliverySpout(world, kind) >= 0) return false;
    const open = countOpenPresses(readJuicery(world));
    for (let press = 0; press < open; press++) {
        const spout = findPressPart(world, { part: "spout", press });
        if (
            spout &&
            readCargo(spout).some(
                ({ cargo, data }) =>
                    isGolden(data) && isAsked(world, kind, { cargo }),
            )
        )
            return true;
    }
    return false;
}

/** The press whose spout holds a bottle a delivery of `kind` wants, or -1
 *  while none does. */
export function findDeliverySpout(world: World, kind: OrderKind) {
    const open = countOpenPresses(readJuicery(world));
    for (let press = 0; press < open; press++) {
        const spout = findPressPart(world, { part: "spout", press });
        if (spout && isWanted(world, kind, readCargo(spout))) return press;
    }
    return -1;
}

/** A worker's order as the island reads it: its kind and stage, the socket
 *  or press its station names, the socket a Search's cutting goes to,
 *  which is its stage's station, and who sent it. */
export interface WorkerOrder {
    kind: OrderKind;
    index: number;
    stage: OrderStage;
    socket: number;
    player: Entity | null;
}
