import { materials } from "../gathering/resources";
import { isInPvpZone } from "./zone";

//  The PvP zone's yield: every material comes 2.5 times in the zone, past
//  the line: a node's yield, a coal's embers and a chest's materials. A
//  finished supply, such as rounds, a bandage or a tonic, never scales, nor
//  does the cache's sum (`../landmarks/chest.ts`). The dark outside the
//  zone yields the plain count (N10-04).

/** How many times each material in the zone: the design's knob, 2.5,
 *  from 2 to 3 (M-20). */
export const pvpYieldScale = 2.5;

/** What the zone's yield scales: every material. */
export const pvpYieldItems: readonly string[] = materials;

/** How many of `item` a yield of `count` at `position` gives: 2.5 times
 *  a material in the zone, and `count` otherwise. A part of one rounds
 *  up where `roll`, a draw from 0 to 1, falls under it, so a single ore
 *  gives 2 or 3 and 2.5 on average. */
export function readYieldCount(
    position: { x: number; z: number },
    item: string,
    count: number,
    roll: number,
): number {
    return scaleZoneYield(isInPvpZone(position), item, count, roll);
}

/** How many of `item` a yield of `count` gives from the zone, where
 *  `isFromZone` says, as `readYieldCount` rounds it: for a yield keyed
 *  to where it came from, such as a coal to its shade's spawn. */
export function scaleZoneYield(
    isFromZone: boolean,
    item: string,
    count: number,
    roll: number,
): number {
    if (!pvpYieldItems.includes(item) || !isFromZone) return count;
    const scaled = count * pvpYieldScale;
    const whole = Math.floor(scaled);
    return whole + (roll < scaled - whole ? 1 : 0);
}
