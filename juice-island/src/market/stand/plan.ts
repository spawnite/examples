import { MeshStandardMaterial } from "three";
import { groundMarkOrder } from "../guidance/marks";
import { MarketSite, type Market } from "../market";

const stalls = [MarketSite.Till, MarketSite.Shelf];

/** The next stall to build, shown see-through on its plot so the coins have
 * something to pay for. The register shows before the pile is collected, so
 * the page builds this shader behind the loading cover, not during play. */
export function findPlannedStall({ built }: Pick<Market, "built">) {
    return built < stalls.length ? stalls[built] : undefined;
}

/** Without a depth of its own the stall can cover neither the price mat in
 * front of it nor the ticks that count the payment. */
export const planMaterial = new MeshStandardMaterial({
    vertexColors: true,
    flatShading: true,
    roughness: 0.95,
    transparent: true,
    opacity: 0.66,
    depthWrite: false,
});
export const planOrder = groundMarkOrder - 0.5;
