// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { moveShopFocus, posterStep } from "../../../src/hud/shop/posterWalk";

describe("poster navigation", () => {
    it("remembers the last companion and never walks past three offers", () => {
        expect(posterStep(0, "ArrowRight", 3, 2)).toBe(2);
        expect(posterStep(2, "ArrowLeft", 3, 2)).toBe(0);
        expect(posterStep(1, "ArrowDown", 3, 1)).toBe(2);
        expect(posterStep(2, "ArrowUp", 3, 2)).toBe(1);
        expect(posterStep(0, "ArrowRight", 1, 2)).toBe(0);
    });
    it("leaves the top row on Up and stops at the last print on Down", () => {
        expect(posterStep(0, "ArrowUp", 3, 1)).toBeUndefined();
        expect(posterStep(1, "ArrowUp", 3, 1)).toBeUndefined();
        expect(posterStep(2, "ArrowDown", 3, 2)).toBe(2);
    });
    it("walks a stacked board vertically, without a second breakpoint", () => {
        expect(posterStep(0, "ArrowDown", 3, 1, true)).toBe(1);
        expect(posterStep(1, "ArrowUp", 3, 1, true)).toBe(0);
        expect(posterStep(1, "ArrowDown", 3, 1, true)).toBe(2);
        expect(posterStep(0, "ArrowRight", 3, 1, true)).toBe(0);
        expect(posterStep(2, "ArrowDown", 3, 1, true)).toBe(2);
    });
    it("steps from the opening prints into rows of three and back by column", () => {
        const step = (index: number, code: string) =>
            posterStep(index, code, 12, 1);
        expect(step(2, "ArrowDown")).toBe(5);
        expect(step(5, "ArrowUp")).toBe(2);
        expect(step(0, "ArrowDown")).toBe(3);
        expect(step(3, "ArrowUp")).toBe(0);
        expect(step(5, "ArrowRight")).toBe(5);
        expect(step(5, "ArrowDown")).toBe(8);
        expect(step(8, "ArrowDown")).toBe(11);
        expect(step(11, "ArrowDown")).toBe(11);
        expect(step(11, "ArrowLeft")).toBe(10);
        expect(step(10, "ArrowUp")).toBe(7);
    });
});

describe("focus with no card on the screen", () => {
    afterEach(() => document.body.replaceChildren());
    it("finds Back while the offer stands hidden behind a late car", () => {
        document.body.innerHTML = `<main>
            <div aria-hidden="true"><button class="ss-detail-button"></button></div>
            <button class="ss-shop-back"></button>
        </main>`;
        moveShopFocus(document.body, "ArrowDown");
        expect(document.activeElement?.className).toBe("ss-shop-back");
    });
});
