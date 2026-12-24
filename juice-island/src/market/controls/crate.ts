import type { Entity } from "@spawnite/engine";
import { Vector3, type Matrix4, type Quaternion } from "three";
import { giftSeconds } from "../grove/growth";
import { MarketAction, MarketProduct, type MarketMove } from "../market";

type Transfer = Pick<MarketMove, "action" | "site" | "count" | "loadIndex">;
interface Moment {
    tick: number;
    seconds: number;
}

/** How long a good flies into the crate. */
export const landSeconds = 0.3;
const settleSeconds = 0.22;

export function createCrateArrivals() {
    const arrivals: number[] = [];
    let buildTick = -1;
    let buildSite: Transfer["site"] | undefined;
    return {
        /** Follows a move. A pickup returns the seconds before it sets off. */
        move(
            { action, site, count, loadIndex }: Transfer,
            { tick, seconds }: Moment,
        ): number | undefined {
            if (action === MarketAction.Build) {
                buildTick = tick;
                buildSite = site;
            } else if (
                action === MarketAction.Pick ||
                action === MarketAction.Collect
            ) {
                const sprouting =
                    action === MarketAction.Pick &&
                    buildTick === tick &&
                    site === buildSite;
                const delay = sprouting ? giftSeconds : 0;
                const landing = seconds + delay + landSeconds;
                for (let index = loadIndex; index < loadIndex + count; index++)
                    arrivals[index] = landing;
                return delay;
            } else if (
                action === MarketAction.Stock ||
                action === MarketAction.Feed ||
                action === MarketAction.Discard
            ) {
                // An older item can leave while a later one is still flying in.
                arrivals.splice(loadIndex, count);
            }
            return undefined;
        },
        isFlying(index: number, seconds: number) {
            return arrivals[index] > seconds;
        },
        /** The share of the settle after a landing, 1 for an item at rest. */
        readSettle(index: number, seconds: number) {
            const share = (seconds - arrivals[index]) / settleSeconds;
            return share >= 0 && share < 1 ? share : 1;
        },
    };
}

/** The centre of each item from the feet, before the character turns.
 * The extension opens away from the face and keeps the first three places. */
const slots = [
    [-0.17, 1.455, -0.57],
    [0.17, 1.455, -0.57],
    [0, 1.455, -0.87],
    [-0.34, 1.455, -0.87],
    [0.34, 1.455, -0.87],
] as const;
export function readCrateSlot(
    index: number,
): readonly [number, number, number] {
    return slots[index];
}

/** How each product rests in a slot. A pop also flies to and from this size. */
export const heldGoods: Record<MarketProduct, HeldGoods> = {
    [MarketProduct.Orange]: { lift: -0.02, scale: 0.73 },
    [MarketProduct.Lime]: { lift: -0.02, scale: 0.73 },
    [MarketProduct.Bottle]: { lift: 0.1, scale: 1.05 },
    [MarketProduct.Pop]: { lift: 0.05, scale: 0.87 },
};
interface HeldGoods {
    lift: number;
    scale: number;
}

interface HeldSlotOptions {
    index: number;
    product: MarketProduct;
    out: Vector3;
}

// A departing item still needs the last grip after the load empties.
const grips = new Map<Entity, Matrix4>();
export function trackGrip(character: Entity, hands: Matrix4 | null) {
    if (hands) grips.set(character, hands);
    else grips.delete(character);
}

export function readHeldSlot(
    character: Entity,
    { index, product, out }: HeldSlotOptions,
) {
    const hands = grips.get(character);
    if (!hands) return false;
    const [x, y, z] = readCrateSlot(index);
    out.set(x, y + heldGoods[product].lift, z).applyMatrix4(hands);
    return true;
}

/** A pop is flat. It sways as its carrier turns and never goes edge on to
 * the fixed camera, so its stripe always reads. The sway repeats each half
 * turn, so it never jumps. */
export function readPopYaw({ elements }: Matrix4) {
    const x = elements[8];
    const z = elements[10];
    return (0.9 * x * z) / (x * x + z * z);
}

const vertical = new Vector3(0, 1, 0);
export function readHeldTurn(character: Entity, out: Quaternion) {
    const hands = grips.get(character);
    if (hands) out.setFromAxisAngle(vertical, readPopYaw(hands));
    return !!hands;
}
