import type { Vector2Like } from "three";

/** The steering disc on screen. `share` grows from 0 to 1 as it appears. */
export interface Thumb extends Vector2Like {
    share: number;
    /** 1 to slide a price to the right of the disc, -1 to the left. */
    side: 1 | -1;
}

interface HeldThumb {
    x: number;
    y: number;
    side: Thumb["side"];
    isDown: boolean;
}

const held: HeldThumb = { x: 0, y: 0, side: 1, isDown: false };

/** The side is chosen as a drag starts. A sweep carries the disc across the
 * middle, and a price that changed sides there would jump over it. */
export function holdThumb({ x, y }: Vector2Like) {
    if (!held.isDown) held.side = x < window.innerWidth / 2 ? 1 : -1;
    held.x = x;
    held.y = y;
    held.isDown = true;
}

export function releaseThumb() {
    held.isDown = false;
}

/** The disc's centre in CSS pixels. It keeps the last place after release so
 * a sign can slide back. */
export function readThumb(): Readonly<HeldThumb> {
    return held;
}
