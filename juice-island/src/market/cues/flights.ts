import { createTransform, readDrawnPose, type World } from "@spawnite/engine";
import { Quaternion, Vector3 } from "three";
import { plateau } from "../../land/layout";
import {
    heldGoods,
    landSeconds,
    readCrateSlot,
    readHeldSlot,
    readHeldTurn,
} from "../controls/crate";
import { findBuildFoot, treeBase } from "../grove/anchors";
import {
    giftSeconds,
    growthSeconds,
    lastCoinSeconds,
    readGrowth,
} from "../grove/growth";
import { marketSites } from "../layout";
import { MarketAction, MarketProduct, type MarketMove } from "../market";
import { ledge } from "../stand/anchors";
import { readStockSeconds, stockSeconds } from "../products";
import { saleSeconds } from "../stand/transfers";
import { sweepCoinSeconds } from "./coins";
import { readHandoff } from "./handoff";

export interface Flight {
    move: MarketMove;
    seconds: number;
    duration: number;
    /** Seconds it goes on after the landing. */
    lingers: number;
    start: Vector3;
    end: Vector3;
    /** The way a pop faces in the basket. */
    turn: Quaternion;
    /** How far out past the hat a good swings, negative to the west. */
    bulge: number;
    follows: boolean;
}

export const burstSeconds = 0.45;
const drawn = createTransform();
const origin = new Vector3();
export function followCharacter(
    world: World,
    { move: { action, character, loadIndex, product }, end, turn }: Flight,
) {
    if (!character?.isAlive()) return false;
    const isCargo =
        action === MarketAction.Pick ||
        action === MarketAction.Collect ||
        action === MarketAction.Stock ||
        action === MarketAction.Feed ||
        action === MarketAction.Discard;
    if (
        isCargo &&
        readHeldSlot(character, { index: loadIndex, product, out: end })
    )
        return readHeldTurn(character, turn);
    if (!readDrawnPose(world, character, drawn)) return false;
    if (isCargo) {
        const [x, y, z] = readCrateSlot(loadIndex);
        end.set(x, y + heldGoods[product].lift, z)
            .applyQuaternion(drawn.rotation)
            .add(drawn.position);
    } else end.copy(drawn.position).y += 1.04;
    return true;
}

// Half a hat and half a good, so neither covers the other.
const clearance = 0.95;
/** A good goes round its carrier on the side of the place it comes from or
 *  goes to. One already off to that side needs less of a swing. */
function readBulge(
    world: World,
    { action, character, loadIndex, product }: MarketMove,
    { away, start }: { away: number; start: Vector3 },
) {
    if (!character || !readDrawnPose(world, character, drawn)) return 0;
    const { x } = drawn.position;
    const lane = loadIndex % 2 ? 1 : -1;
    // The big bottle leaves on the basket's own side.
    if (action === MarketAction.Stock && product === MarketProduct.Bottle)
        return start.x < x ? -clearance : clearance;
    const off = away - x;
    const side = Math.abs(off) > 0.2 ? Math.sign(off) : lane;
    // Two that fly together keep a gap.
    return side * Math.max(0.35, clearance - Math.abs(off) * 0.4) + lane * 0.12;
}

const departures = new Set([
    MarketAction.Stock,
    MarketAction.Feed,
    MarketAction.Discard,
]);
/** The flights still to draw once `move` takes a good off its carrier's tray.
 *  A quick player can set down a new tree's gift before the tree lets go of
 *  it. That one never reaches the hands, and those behind it move up. */
export function leaveTray(flights: Flight[], move: MarketMove) {
    if (!departures.has(move.action)) return flights;
    return flights.filter((flight) => {
        const { action, character, loadIndex } = flight.move;
        if (
            action !== MarketAction.Pick ||
            character !== move.character ||
            flight.seconds >= flight.duration ||
            loadIndex < move.loadIndex
        )
            return true;
        if (loadIndex === move.loadIndex) return false;
        flight.move = { ...flight.move, loadIndex: loadIndex - 1 };
        return true;
    });
}

interface FlightOptions {
    move: MarketMove;
    capacity: number;
    planted: boolean;
    sold: boolean;
}
export function startFlight(
    world: World,
    { move, capacity, planted, sold }: FlightOptions,
): Flight | undefined {
    const { action, site, product, coins } = move;
    const [x, z] = marketSites[site];
    const start = new Vector3();
    const end = new Vector3(x, plateau + 0.09, z);
    const flight: Flight = {
        move,
        seconds: 0,
        start,
        end,
        turn: new Quaternion(),
        bulge: 0,
        duration: 0.15,
        lingers: burstSeconds,
        follows: false,
    };
    if (action === MarketAction.Sell) {
        end.fromArray(ledge);
        flight.duration = saleSeconds;
        return flight;
    }
    if (action === MarketAction.Build) {
        const foot = findBuildFoot(site);
        // A hire and an upgrade raise nothing and keep the quick cue.
        if (!foot) return flight;
        const bought = followCharacter(world, flight);
        if (!bought) end.y += 1.04;
        start.copy(end);
        // Beside the buyer rather than out of their chest.
        if (bought) start.x += foot[0] < start.x ? -0.85 : 0.85;
        end.fromArray(foot);
        flight.duration = lastCoinSeconds;
        flight.lingers = growthSeconds - lastCoinSeconds + burstSeconds;
        return flight;
    }
    // Runner hands, checkout and the press mechanism have their own views.
    if (!followCharacter(world, flight)) return;
    const handoff = readHandoff(move, capacity);
    switch (action) {
        case MarketAction.Start:
        case MarketAction.Sweep:
            if (!coins) return;
            if (action === MarketAction.Sweep && sold)
                flight.seconds = -saleSeconds;
            flight.duration =
                action === MarketAction.Sweep
                    ? sweepCoinSeconds + Math.min(0.29, (coins - 1) * 0.014)
                    : 0.3;
            flight.follows = true;
            break;
        case MarketAction.Pay:
            if (!coins) return;
            start.copy(end);
            end.set(x + 0.65, plateau + 0.12, z + 0.26);
            break;
        case MarketAction.Pick:
        case MarketAction.Collect:
            if (handoff) start.fromArray(handoff);
            flight.follows = true;
            // The basket reveals both slots of a new tree's pair together.
            if (planted) {
                flight.seconds = -giftSeconds;
                const [baseX, baseY, baseZ] = treeBase(site);
                origin.set(baseX, baseY, baseZ);
                start.sub(origin).multiplyScalar(readGrowth(giftSeconds));
                start.add(origin);
            }
            flight.duration = landSeconds;
            break;
        case MarketAction.Feed:
        case MarketAction.Stock:
        case MarketAction.Discard:
            start.copy(end);
            if (handoff) end.fromArray(handoff);
            flight.duration =
                action === MarketAction.Stock
                    ? readStockSeconds(product)
                    : stockSeconds;
            break;
        default:
            return;
    }
    if (handoff)
        flight.bulge = readBulge(world, move, { away: handoff[0], start });
    return flight;
}
