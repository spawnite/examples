import { expect, it } from "vitest";
import { placePointer } from "../../../src/market/guidance/pointer";

const phone = { width: 390, height: 844 };

it("keeps the edge picture above the steering thumb until the target returns", () => {
    const target = { x: 480, y: 830 };
    const edge = placePointer(target, phone);
    expect(edge.isEdge).toBe(true);
    expect(edge.x).toBeLessThanOrEqual(365);
    expect(edge.y).toBeLessThan(690);
    expect(edge.angleRadians).toBeCloseTo(
        Math.atan2(target.y - edge.y, target.x - edge.x),
    );
    expect(placePointer({ x: 320, y: 488 }, phone).isEdge).toBe(false);
});

it("keeps a job under a corner button visible but leaves the open top edge clear", () => {
    const wide = { width: 852, height: 393 };
    for (const x of [42, 735]) {
        const edge = placePointer({ x, y: 38 }, wide);
        expect(edge.isEdge).toBe(true);
        expect(edge.y).toBeGreaterThan(96);
        expect(edge.angleRadians).toBeCloseTo(-Math.PI / 2);
    }
    expect(placePointer({ x: 430, y: 44 }, wide).isEdge).toBe(false);
});

it("keeps the cashier price visible at the right camera limit on a phone", () => {
    const edge = placePointer({ x: 365.625, y: 440 }, phone);
    expect(edge.isEdge).toBe(false);
    expect(edge.x).toBeLessThanOrEqual(364);
});

it.each([
    { width: 800, height: 360 },
    { width: 360, height: 640 },
])(
    "steps the edge picture out from under the upgrade button at $width px",
    (screen) => {
        const target = { x: -120, y: 60 };
        const edge = placePointer(target, { ...screen, hasUpgrade: true });
        expect(edge.isEdge).toBe(true);
        // The arrow travels 23 px from the picture and is 20 px across.
        expect(
            Math.max(edge.x - 33 - 160, edge.y - 33 - 175),
        ).toBeGreaterThanOrEqual(0);
        const plain = placePointer(target, screen);
        expect(Math.max(plain.x - 33 - 160, plain.y - 33 - 175)).toBeLessThan(
            0,
        );
    },
);
