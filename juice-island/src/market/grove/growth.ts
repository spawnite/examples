import { MathUtils, type Object3D } from "three";
import type { MarketSite } from "../market";

//  One clock for a new purchase, in seconds from its Build event: the last
//  coin flies to the plot, then the build grows in jumps long enough to
//  finish behind a buyer who has already run on.

export const lastCoinSeconds = 0.32;
const jumpSeconds = 0.44;
/** When each jump starts after the coin lands, and the share it reaches. */
export const jumps = [
    { atSeconds: 0, height: 0.4 },
    { atSeconds: 0.42, height: 0.7 },
    { atSeconds: 0.86, height: 1 },
] as const;
export const growthSeconds =
    lastCoinSeconds + jumps[jumps.length - 1].atSeconds + jumpSeconds;

/** A new tree gives its first pair from the crown's second jump: it reads as
 *  a tree by then, and its buyer is still near. */
export const giftSeconds = lastCoinSeconds + jumps[1].atSeconds + 0.14;

/** Rises past its mark and settles back on it. */
export function spring(share: number) {
    const late = share - 1;
    return 1 + late * late * (2.4 * late + 1.4);
}

/** How tall a purchase stands `seconds` after its Build event, 1 once
 *  grown, a little over at the top of each jump. */
export function readGrowth(seconds: number) {
    const since = seconds - lastCoinSeconds;
    if (since <= 0) return 0;
    if (seconds >= growthSeconds) return 1;
    let height = 0;
    for (const jump of jumps) {
        if (since < jump.atSeconds) break;
        const share = MathUtils.clamp(
            (since - jump.atSeconds) / jumpSeconds,
            0,
            1,
        );
        height = MathUtils.lerp(height, jump.height, spring(share));
    }
    return height;
}

/** How tall each stall of one market stands, for what is drawn beside it.
 *  What stands at the first reading was bought before and is grown. */
export function createStallGrowth() {
    const sinceSeconds = new Map<MarketSite, number>();
    let firstSeconds: number | undefined;
    return (site: MarketSite, stands: boolean, nowSeconds: number) => {
        firstSeconds ??= nowSeconds;
        if (!stands) {
            sinceSeconds.delete(site);
            return 0;
        }
        const since =
            sinceSeconds.get(site) ??
            (nowSeconds === firstSeconds ? -Infinity : nowSeconds);
        sinceSeconds.set(site, since);
        return readGrowth(nowSeconds - since);
    };
}

/** Stretches a purchase to its height at `seconds`. It stays hidden until
 *  its mat clears the paving, which would show through a flat one. */
export function grow(build: Object3D, seconds: number) {
    const height = readGrowth(seconds);
    build.visible = height > 0.1;
    build.scale.y = height;
}
