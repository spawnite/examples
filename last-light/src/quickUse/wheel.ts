import { create } from "zustand";
import { QuickItem } from "./quickHand";

//  The wheel that chooses the quick item, on the player's page: where the
//  pointer's travel points and the segment it lands on. Each item keeps its
//  place, with or without one left, so a hand learns it, as Arc Raiders'
//  wheel keeps its slots.

/** Seconds Q is held to before the wheel opens. */
export const wheelHoldSeconds = 0.25;

/** Each item's middle on the wheel, in degrees clockwise from the top. */
export const wheelPlaces: Readonly<Record<QuickItem, number>> = {
    [QuickItem.Bandage]: 0,
    [QuickItem.Flare]: 120,
    [QuickItem.Tonic]: 240,
};

/** Degrees each segment spans. */
export const wheelSpan = 120;

/** Pixels the pointer travels from the middle before it points at a
 *  segment, and the most its travel is kept, so a turn back is short. */
export const wheelDeadZone = 24;
const wheelReach = 90;

export interface QuickWheelState {
    isOpen: boolean;
    /** The pointer's travel since it opened, held within its reach. */
    x: number;
    y: number;
    /** The item a release chooses. */
    chosen: QuickItem;
}

export const useQuickWheel = create<QuickWheelState>(() => ({
    isOpen: false,
    x: 0,
    y: 0,
    chosen: QuickItem.Bandage,
}));

/** The item the travel `x`, `y` (right and down) points at, or null inside
 *  the dead zone. */
export function findWheelItem(x: number, y: number): QuickItem | null {
    if (Math.hypot(x, y) < wheelDeadZone) return null;
    const degrees = (Math.atan2(x, -y) * 180) / Math.PI;
    for (const item of Object.values(QuickItem)) {
        const off = Math.abs(((degrees - wheelPlaces[item] + 540) % 360) - 180);
        if (off <= wheelSpan / 2) return item;
    }
    return null;
}

/** Opens the wheel on `selected`. */
export function openWheel(selected: QuickItem) {
    useQuickWheel.setState({ isOpen: true, x: 0, y: 0, chosen: selected });
}

/** Closes the wheel and answers the item it stood on, or null where it was
 *  closed already. */
export function closeWheel(): QuickItem | null {
    const { isOpen, chosen } = useQuickWheel.getState();
    useQuickWheel.setState({ isOpen: false });
    return isOpen ? chosen : null;
}

/** Moves the open wheel's pointer by `x`, `y` pixels. */
export function moveWheel(x: number, y: number) {
    useQuickWheel.setState((state) => {
        if (!state.isOpen) return state;
        let nextX = state.x + x;
        let nextY = state.y + y;
        const away = Math.hypot(nextX, nextY);
        if (away > wheelReach) {
            nextX *= wheelReach / away;
            nextY *= wheelReach / away;
        }
        return {
            x: nextX,
            y: nextY,
            chosen: findWheelItem(nextX, nextY) ?? state.chosen,
        };
    });
}
