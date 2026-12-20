import { hashPoint } from "../views/scatter";
import { readHalfSpan, type LobbySpot } from "./lobbyLayout";
import { readSailCurve } from "./SailRoute";

//  The small rocky islets scattered over the sea between
//  the islands and past them, each a rock or a few, which the sea rings
//  with foam.

/** One rock of an islet: where it stands in lobby metres, its radius, and
 *  its turn about up. */
export interface IsletRock {
    x: number;
    z: number;
    radius: number;
    yawRadians: number;
}

/** Lobby metres between islet places, each jittered inside its cell, and
 *  the share of places that hold one. */
const isletCell = 24;
const isletShare = 0.6;
/** Lobby metres of open sea the islets cover past the islands: wide to
 *  the sides and far past the top row, where the frame shows sea. */
const seaAround = { side: 60, far: 140, near: 40 };
/** The share of a slot's half-span round its middle an islet keeps clear
 *  of: the island and its rocks take about two thirds of the slot, so an
 *  islet may stand in the channel between two islands. */
const slotClearance = 0.75;
/** Lobby metres an islet's rocks keep clear of every island's Sail route,
 *  held either way, which the dashes run and the sailing boat rides, and
 *  the points each route is read at. */
const routeClearance = 1.5;
const routePoints = 48;
/** A rock's radius in lobby metres, and an islet's most rocks. */
const rockRadius = { min: 0.9, max: 2.2 };
const mostRocks = 3;

/** The spots the islets keep clear of: a layout's, or the islands'
 *  alone. */
export interface IsletGround {
    spots: readonly Pick<LobbySpot, "x" | "z" | "scale">[];
}

/** The islets' rocks over `layout`'s sea, the same for the same layout:
 *  on a jittered grid laid on the world's ground, so a scroll never moves
 *  one, clear of every island, Create new's sandbar and every island's
 *  Sail route. */
export function placeIslets(layout: IsletGround): IsletRock[] {
    const { spots } = layout;
    if (spots.length === 0) return [];
    const minX = Math.min(...spots.map((spot) => spot.x)) - seaAround.side;
    const maxX = Math.max(...spots.map((spot) => spot.x)) + seaAround.side;
    const minZ = Math.min(...spots.map((spot) => spot.z)) - seaAround.far;
    const maxZ = Math.max(...spots.map((spot) => spot.z)) + seaAround.near;
    const routes = spots.flatMap((spot) =>
        [true, false].flatMap((isUpright) =>
            readSailCurve(spot, isUpright).getSpacedPoints(routePoints),
        ),
    );
    const isClear = (x: number, z: number, reach: number) =>
        spots.every((spot) => {
            const half = readHalfSpan(spot) * slotClearance + reach;
            return Math.abs(x - spot.x) > half || Math.abs(z - spot.z) > half;
        }) &&
        routes.every(
            (point) =>
                Math.hypot(x - point.x, z - point.z) > reach + routeClearance,
        );
    const rocks: IsletRock[] = [];
    for (
        let column = Math.floor(minX / isletCell);
        column <= Math.ceil(maxX / isletCell);
        column++
    )
        for (
            let row = Math.floor(minZ / isletCell);
            row <= Math.ceil(maxZ / isletCell);
            row++
        ) {
            if (hashPoint(column, row, 0) > isletShare) continue;
            const x = (column + hashPoint(column, row, 1)) * isletCell;
            const z = (row + hashPoint(column, row, 2)) * isletCell;
            const count = 1 + Math.floor(hashPoint(column, row, 3) * mostRocks);
            const reach = rockRadius.max * 2;
            if (!isClear(x, z, reach)) continue;
            for (let index = 0; index < count; index++) {
                const size = hashPoint(column, row, 10 + index);
                const angle = 2 * Math.PI * hashPoint(column, row, 20 + index);
                //  The first rock stands in the middle, the rest beside it.
                const offset = index === 0 ? 0 : rockRadius.max * 1.3;
                rocks.push({
                    x: x + Math.cos(angle) * offset,
                    z: z + Math.sin(angle) * offset,
                    radius:
                        (rockRadius.min +
                            (rockRadius.max - rockRadius.min) * size) *
                        (index === 0 ? 1 : 0.6),
                    yawRadians: angle,
                });
            }
        }
    return rocks;
}
