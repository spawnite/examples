import type { Size } from "@react-three/fiber";
import type { ScreenInsetsResult } from "@spawnite/engine";

export type MarketInsets = Pick<
    ScreenInsetsResult,
    "left" | "right" | "top" | "bottom"
>;
export const noInsets = { left: 0, right: 0, top: 0, bottom: 0 };

export interface MarketScreen extends Pick<Size, "width" | "height"> {
    insets?: MarketInsets;
    /** The upgrade button hangs under the menu on the left. */
    hasUpgrade?: boolean;
}

/** The room the menu, Friends and the upgrade button take from the corner. */
export const leftControls = { width: 160, height: 175 };

export interface ScreenMark {
    x: number;
    y: number;
    width: number;
    height: number;
}

/** Whether two pictures come within two pixels of each other. */
export function overlaps(mark: ScreenMark, other: ScreenMark) {
    return (
        Math.abs(mark.x - other.x) <= (mark.width + other.width) / 2 + 2 &&
        Math.abs(mark.y - other.y) <= (mark.height + other.height) / 2 + 2
    );
}
