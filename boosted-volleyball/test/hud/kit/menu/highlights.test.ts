// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { watchMenuHighlights } from "../../../../src/hud/kit/menu/highlights";

afterEach(() => document.body.replaceChildren());

it("keeps confirm on the preview while the pointer crosses another choice", () => {
    const sheet = document.createElement("style");
    // jsdom has no pointer hit test and can leave the hover color unresolved.
    sheet.textContent = readFileSync(
        join(import.meta.dirname, "../../../../src/hud/kit/menu/menu.css"),
        "utf8",
    )
        .replaceAll(":hover", "[data-hover]")
        .replaceAll("var(--ss-k-face-hover)", "#010203");
    const list = document.createElement("div");
    list.className = "ss-k-click-focus";
    const choice = () => {
        const button = document.createElement("button");
        button.className = "ss-k-hit";
        button.innerHTML =
            '<span class="ss-k-face"><span class="ss-k-confirm"><kbd>Enter</kbd></span></span>';
        list.append(button);
        return button;
    };
    const preview = choice();
    const other = choice();
    document.body.append(sheet, list);
    const stop = watchMenuHighlights();
    try {
        preview.focus();
        other.dataset.hover = "";
        other.dispatchEvent(new MouseEvent("pointermove", { bubbles: true }));
        expect(getComputedStyle(preview.querySelector("kbd")!).visibility).toBe(
            "visible",
        );
        expect(getComputedStyle(other.querySelector("kbd")!).visibility).toBe(
            "hidden",
        );
        const face = other.querySelector(".ss-k-face")!;
        expect(getComputedStyle(face).backgroundColor).toBe("rgb(1, 2, 3)");
    } finally {
        stop();
    }
});

it("ignores auto-repeat when the pointer has taken over", () => {
    const stop = watchMenuHighlights();
    try {
        window.dispatchEvent(new MouseEvent("pointermove"));
        window.dispatchEvent(
            new KeyboardEvent("keydown", { code: "ArrowDown", repeat: true }),
        );
        expect(document.documentElement).toHaveAttribute("data-ss-pointer");
    } finally {
        stop();
    }
});

it("leaves the menu input alone while the car holds the pointer", () => {
    const stop = watchMenuHighlights();
    try {
        Object.defineProperty(document, "pointerLockElement", {
            configurable: true,
            value: document.body,
        });
        window.dispatchEvent(new MouseEvent("pointermove"));
        window.dispatchEvent(new MouseEvent("pointerdown"));
        expect(document.documentElement).not.toHaveAttribute("data-ss-pointer");
    } finally {
        Reflect.deleteProperty(document, "pointerLockElement");
        stop();
    }
});
