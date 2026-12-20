// @vitest-environment jsdom
import { globSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

it("keeps the page's game cursor across the HUD and menus", () => {
    const source = join(__dirname, "../src");
    const sheets = globSync("**/*.css", { cwd: source });
    expect(sheets).toContain("styles.css");
    for (const sheet of sheets) {
        const css = readFileSync(join(source, sheet), "utf8").replace(
            /\/\*[\s\S]*?\*\//g,
            "",
        );
        const cursors = css.match(/\bcursor\s*:[^;}]+/gi) ?? [];
        for (const cursor of cursors)
            expect(cursor, sheet).toMatch(/:\s*inherit\s*$/i);
    }
});

it("overrides the UI kit's disabled cursor with the inherited game cursor", () => {
    const sheet = document.createElement("style");
    const css = readFileSync(join(__dirname, "../src/styles.css"), "utf8");
    const cursorRules = css.match(/[^{};]+\{[^{}]*\bcursor\s*:[^{}]*\}/gi);
    sheet.textContent = [
        ".cursor-not-allowed { cursor: not-allowed; }",
        ...(cursorRules ?? []),
    ].join("\n");
    const menu = document.createElement("div");
    menu.style.cursor = "crosshair";
    const button = document.createElement("button");
    button.disabled = true;
    button.className = "cursor-not-allowed";
    document.documentElement.setAttribute("data-game-page", "");
    document.head.append(sheet);
    menu.append(button);
    document.body.append(menu);
    try {
        expect(getComputedStyle(button).cursor).toBe("crosshair");
    } finally {
        menu.remove();
        sheet.remove();
        document.documentElement.removeAttribute("data-game-page");
    }
});
