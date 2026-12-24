import { fruits } from "../juice/recipes";
import type { Fruit } from "../land/layout";

/** One tree at normal growth, after the early harvests and outside rain. */
export function calculateFruitPerMinute(fruit: Fruit) {
    const { perHarvest, growSeconds } = fruits[fruit];
    return (perHarvest * 60) / growSeconds;
}

/** One stocked press making plain juice, before training or tools. */
export function calculateBottlesPerMinute(seconds: number, held: boolean) {
    return (60 / seconds) * (held ? 2 : 1);
}
