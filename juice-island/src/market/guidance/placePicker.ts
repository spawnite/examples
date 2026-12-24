import { MathUtils, type Vector2Like } from "three";
import {
    overlaps,
    type MarketInsets,
    type MarketScreen,
    type ScreenMark,
} from "../screen";
import {
    placePointer,
    placeTillArrow,
    pointerWidth,
    tillArrowWidth,
} from "./pointer";

interface PickerOptions extends MarketScreen {
    target: Vector2Like;
    till: Vector2Like;
    hut: Vector2Like;
    full: number;
    steady: number;
    radius: number;
    requests: readonly ScreenMark[];
    counts: readonly ScreenMark[];
    collect: boolean;
    hasRack: boolean;
    insets: MarketInsets;
}

export enum PickerHint {
    Price = "price",
    Direction = "direction",
    Hidden = "hidden",
}

// A distant hire can wait. Keep the current job visible and leave the
// full price on its mat as soon as it enters the frame.
export function placePicker(options: PickerOptions) {
    const {
        width,
        height,
        insets,
        target,
        till,
        hut,
        radius,
        full,
        steady,
        requests,
        counts,
        collect,
        hasRack,
    } = options;
    const upright = width < height;
    const left = insets.left + 12;
    const right = width - insets.right - 12;
    const bottom = height - insets.bottom - 8;
    // The two buttons end at 160 px and the wallet is 174 px plus its margin.
    const controls = {
        x: insets.left + 80,
        y: insets.top + 87.5,
        width: 160,
        height: 175,
    };
    const wallet = {
        x: width - insets.right - 95,
        y: insets.top + 55,
        width: 190,
        height: 110,
    };
    const below = controls.y + controls.height / 2 + 3;
    if (target.x >= insets.left) {
        // The hut arrow is the first station east of the hiring mat.
        // Fit the whole plate in that gap even as the mat enters the frame.
        const room = hut.x - 1.1 * radius - target.x - 1;
        const scale = upright
            ? full
            : Math.min(
                  full,
                  Math.max(0.8, Math.min((bottom - below) / 62, room / 112)),
              );
        const half = 56 * scale;
        const depth = 31 * scale;
        const start = Math.min(left, target.x + room - 2 * half);
        // On very small windows let the controls cover the sign on its post.
        const x =
            start < insets.left || bottom - below < 2 * depth
                ? target.x
                : MathUtils.clamp(target.x, start + half, right - half);
        const y = Math.min(
            bottom - depth,
            Math.max(below, target.y + radius * 1.22) + depth,
        );
        return { hint: PickerHint.Price, x, y, scale };
    }

    const scale = upright
        ? full
        : Math.min(full, MathUtils.clamp(radius * 0.03, 0.86, steady));
    const depth = 31 * scale;
    const half = 56 * scale;
    const pointer = placePointer(till, options);
    const aisle = Math.max(
        below + depth,
        upright && !collect ? 0 : till.y + 70 * steady + depth,
        upright ? target.y - radius * 0.8 : 0,
    );
    const above = !upright && aisle + depth > hut.y - 0.72 * radius;
    const start = left + (above ? 160 : 0);
    const x = start + 21 * steady + half;
    const y = above ? insets.top + 8 + depth : aisle;
    const arrow = {
        x: start + 10.5 * steady,
        y,
        width: 21 * steady,
        height: 21 * steady,
    };
    const tillArrow = placeTillArrow(till, {
        pointerX: pointer.x,
        pulse: 1,
        scale: steady,
        radius,
        insets,
        hasRack,
    });
    const tillMark = {
        ...tillArrow,
        width: tillArrowWidth * steady,
        height: tillArrowWidth * steady,
    };
    const blocked = (mark: ScreenMark) =>
        mark.y + mark.height / 2 > bottom ||
        mark.x + mark.width / 2 > right ||
        overlaps(mark, controls) ||
        overlaps(mark, wallet) ||
        overlaps(mark, { ...hut, width: 2.2 * radius, height: 1.4 * radius }) ||
        (collect &&
            pointer.isEdge &&
            overlaps(mark, {
                x: pointer.x,
                y: pointer.y,
                width: pointerWidth,
                height: pointerWidth,
            })) ||
        (collect && tillArrow.west && overlaps(mark, tillMark)) ||
        requests.some((request) => overlaps(mark, request)) ||
        counts.some((count) => overlaps(mark, count));
    const hint = blocked(arrow)
        ? PickerHint.Hidden
        : blocked({ x, y, width: 2 * half, height: 2 * depth })
          ? PickerHint.Direction
          : PickerHint.Price;
    return { hint, x, y, arrow, scale };
}
