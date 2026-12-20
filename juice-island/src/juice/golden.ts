import { hashNumbers, type DeepReadonly } from "@spawnite/engine/core";
import type { CargoData, CargoItem } from "@spawnite/engine/carrying";

//  Golden fruit: a ripe fruit that waits on its tree turns
//  golden. Each fruit draws its golden second once, as its harvest ripens,
//  and the tree keeps it in the fruit's data, so no page rolls anything.

/** The most of a tree's ripe fruit that ever turns: the rest never do, so
 *  the gold reads as flecks on the crowns. */
export const goldenShare = 0.6;

/** What a fruit's golden second is drawn from. */
export interface GoldenFruitDraw {
    socket: number;
    /** The wall-clock second its harvest ripened. */
    ripenedAtSeconds: number;
    /** Its place among the fruit its tree has grown. */
    index: number;
    /** Its fruit row's golden scale: hours ripe at which 63% would turn,
     *  uncut. */
    scaleHours: number;
}

/** The wall-clock second a fruit turns golden, or null for one that never
 *  does. A Weibull of shape 2, cut at `goldenShare`: flat for the first
 *  hour of an 8-hour scale and at 60% from about 7 h 40 min. */
export function calculateGoldenAtSeconds({
    socket,
    ripenedAtSeconds,
    index,
    scaleHours,
}: GoldenFruitDraw): number | null {
    const unit = hashNumbers(socket, Math.floor(ripenedAtSeconds), index);
    if (unit >= goldenShare) return null;
    const hours = scaleHours * Math.sqrt(-Math.log(1 - unit));
    return ripenedAtSeconds + hours * 60 * 60;
}

/** Why the pavilion and the stand turn a golden bottle away. */
export const goldenRefusalLine =
    "A golden bottle sells for ten times its price at the counter.";

/** Whether a good off its tree is golden: its mark. */
export function isGolden(data: CargoData | undefined) {
    return data?.golden === true;
}

/** The second a fruit on its tree turns golden, or undefined for one that
 *  never does. */
export function readGoldenAtSeconds(data: CargoData | undefined) {
    const seconds = data?.goldenAtSeconds;
    return typeof seconds === "number" ? seconds : undefined;
}

/** Whether `item` is golden at `unixSeconds`: on its tree once its second
 *  has come, off it by its mark. */
export function isGoldenAt(item: DeepReadonly<CargoItem>, unixSeconds: number) {
    if (isGolden(item.data)) return true;
    const goldenAtSeconds = readGoldenAtSeconds(item.data);
    return goldenAtSeconds !== undefined && goldenAtSeconds <= unixSeconds;
}
