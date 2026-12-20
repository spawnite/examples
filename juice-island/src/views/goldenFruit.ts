import type { DeepReadonly } from "@spawnite/engine/core";
import type { CargoItem } from "@spawnite/engine/carrying";
import { isGoldenAt, readGoldenAtSeconds } from "../juice/golden";

/** The crown spot each of a tree's golden fruit hangs on, in the tree's
 *  order: one from the fruit's own golden second, the next free one where
 *  two meet. The newest take theirs first, so a pick, which takes the
 *  oldest, moves no other golden fruit. */
export function placeGoldenFruit(
    items: readonly DeepReadonly<CargoItem>[],
    unixSeconds: number,
    spotCount: number,
): number[] {
    const taken = new Set<number>();
    const spots: number[] = [];
    for (let index = items.length - 1; index >= 0; index--) {
        const item = items[index];
        if (!isGoldenAt(item, unixSeconds) || taken.size === spotCount)
            continue;
        let spot =
            Math.floor(readGoldenAtSeconds(item.data) ?? index) % spotCount;
        while (taken.has(spot)) spot = (spot + 1) % spotCount;
        taken.add(spot);
        spots.unshift(spot);
    }
    return spots;
}
