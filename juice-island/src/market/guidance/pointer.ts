import { arcCosine, measureLength } from "@spawnite/engine/core";
import {
    leftControls,
    noInsets,
    overlaps,
    type MarketInsets,
    type MarketScreen,
    type ScreenMark,
} from "../screen";
import type { Vector2Like } from "three";

interface PointerOptions extends MarketScreen {
    requests?: readonly ScreenMark[];
}

/** The width of the picture with its arrow at full pulse, on any side. */
export const pointerWidth = 66;

/** Keep the entire picture and its pointer away from the two HUD corners
 * and the lower steering area, even when the camera glance is cancelled. */
export function placePointer(
    target: Vector2Like,
    {
        width,
        height,
        insets = noInsets,
        hasUpgrade,
        requests = [],
    }: PointerOptions,
) {
    // At full pulse the arrow centre travels 23 px. Its tip adds another 10.
    const margin = 23 + 10 + 8;
    const right = width - insets.right;
    let x = Math.min(right - margin, Math.max(insets.left + margin, target.x));
    const corner = x < insets.left + 114 || x > right - 230;
    const top = insets.top + (corner ? 110 : margin);
    const bottom = height - insets.bottom - Math.min(168, height * 0.22);
    let y = Math.min(bottom, Math.max(top, target.y));
    // Step out from under the upgrade button. A sideways phone has the room
    // beside it, an upright one below it.
    const beside = insets.left + leftControls.width + margin - 8;
    const below = insets.top + leftControls.height + margin - 8;
    if (hasUpgrade && x < beside && y < below) {
        if (width > height) x = beside;
        else y = below;
        // A buyer's request steps out to the same place. Go under it.
        for (let tries = 0; tries < requests.length; tries++) {
            const picture = { x, y, width: pointerWidth, height: pointerWidth };
            const request = requests.find((mark) => overlaps(picture, mark));
            if (!request) break;
            y = request.y + (request.height + pointerWidth) / 2 + 3;
        }
        y = Math.min(bottom, y);
    }
    const isEdge =
        target.x < insets.left ||
        target.x > right ||
        target.y !== y ||
        (x === beside && target.x < x);
    const across = target.x - x;
    const down = target.y - y;
    const distance = measureLength(across, down);
    return {
        x,
        y,
        isEdge,
        angleRadians: distance
            ? (down < 0 ? -1 : 1) * arcCosine(across / distance)
            : 0,
    };
}

export const tillArrowWidth = 37;

interface TillArrowOptions {
    pointerX: number;
    pulse: number;
    scale: number;
    /** Pixels in a metre, the size of the till's ring. */
    radius: number;
    insets?: MarketInsets;
    hasRack: boolean;
}

/** The arrow at the till's ring. Below the ring it would hang over bottles
 *  flying to the rack, so once that stands it points in from the west,
 *  where the left controls leave it room. */
export function placeTillArrow(
    target: Vector2Like,
    {
        pointerX,
        pulse,
        scale,
        radius,
        insets = noInsets,
        hasRack,
    }: TillArrowOptions,
) {
    const half = (tillArrowWidth / 2) * scale;
    const x = target.x - radius - (18 + 5 * pulse) * scale;
    const isBeside = target.y - half < insets.top + leftControls.height;
    const edge = insets.left + half + (isBeside ? leftControls.width : 8);
    return hasRack && x > edge
        ? { x, y: target.y, west: true }
        : {
              x: pointerX,
              y: target.y + (45 + 5 * pulse) * scale,
              west: false,
          };
}
