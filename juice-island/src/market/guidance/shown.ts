import { measureLength } from "@spawnite/engine/core";
import type { Vector2Like } from "three";
import { buyRadius, type MarketSpot } from "../layout";

let shown: MarketSpot | undefined;
let leftSeconds = 0;

/** Points the guidance arrow at `spot`, from the upgrade board's Show me. */
export function showSpot(spot: MarketSpot) {
    shown = spot;
    leftSeconds = 12;
}

/** The spot the player asked to see, until their feet reach it or the arrow
 * has pointed for long enough. */
export function readShownSpot({ x, y }: Vector2Like, deltaSeconds: number) {
    leftSeconds -= deltaSeconds;
    if (
        shown &&
        (leftSeconds <= 0 ||
            measureLength(x - shown[0], y - shown[1]) <= buyRadius)
    )
        shown = undefined;
    return shown;
}
