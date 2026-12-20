// @vitest-environment node
import { afterEach, describe, expect, it } from "vitest";
import { QuickItem } from "../../src/quickUse/quickHand";
import {
    closeWheel,
    findWheelItem,
    moveWheel,
    openWheel,
    useQuickWheel,
    wheelDeadZone,
} from "../../src/quickUse/wheel";

afterEach(() => useQuickWheel.setState(useQuickWheel.getInitialState(), true));

describe("the quick use wheel", () => {
    it("points at the bandage up, the flare down right and the tonic down left, and at none in the middle", () => {
        expect(findWheelItem(0, -50)).toBe(QuickItem.Bandage);
        expect(findWheelItem(40, 30)).toBe(QuickItem.Flare);
        expect(findWheelItem(-40, 30)).toBe(QuickItem.Tonic);
        expect(findWheelItem(0, 1 - wheelDeadZone)).toBeNull();
    });

    it("opens on the item selected and chooses what the pointer's travel points at", () => {
        openWheel(QuickItem.Tonic);
        expect(closeWheel()).toBe(QuickItem.Tonic);
        openWheel(QuickItem.Tonic);
        moveWheel(0, -40);
        expect(closeWheel()).toBe(QuickItem.Bandage);
        expect(closeWheel()).toBeNull();
    });

    it("holds the travel near the middle, so a turn back is short", () => {
        openWheel(QuickItem.Bandage);
        moveWheel(0, -2000);
        moveWheel(60, 160);
        expect(useQuickWheel.getState().chosen).toBe(QuickItem.Flare);
    });
});
