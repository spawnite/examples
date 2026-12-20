// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

//  The search strip's detail can wrap to two lines, as Ranked's slow
//  line does at 1366, so the wall leaves that room under it then. The
//  wall's top is one variable on the page, which the card under the wall
//  reads too.

const styles = readFileSync(
    join(__dirname, "../../../src/hud/rank/rankPage.css"),
    "utf8",
).replace(/\/\*[\s\S]*?\*\//g, "");

/** The rule that lowers the wall under a strip's detail. */
function readLoweredWallRule(): { selector: string; top: string } {
    const rule =
        /([^{}]*\.ss-strip-line[^{}]*)\{[^{}]*--wall-top:([^;{}]*);?[^{}]*\}/.exec(
            styles,
        );
    if (!rule) throw new Error("rankPage.css has no rule for a strip's detail");
    return { selector: rule[1].trim(), top: rule[2].trim() };
}

const readLoweredWallSelector = () => readLoweredWallRule().selector;

it("keeps room in pixels for both lines, as the lines keep a pixel floor", () => {
    expect(readLoweredWallRule().top).toMatch(
        /^max\(calc\(\d+ \* var\(--u\)\), calc\(\d+ \* var\(--u\) \+ \d+px\)\)$/,
    );
});

const page = (strip: string) =>
    `<div class="ss-frame">${strip}<div class="ss-rank"><ol class="ss-wall"></ol></div></div>`;

it.each([
    [
        "a strip with a detail line",
        `<output class="ss-strip"><span class="ss-strip-text"><span class="ss-strip-line">Ranked is taking a while.</span></span></output>`,
        true,
    ],
    [
        "a strip with its title alone",
        `<output class="ss-strip"><span class="ss-strip-text"></span></output>`,
        false,
    ],
    ["no strip", "", false],
])("lowers the wall under %s: %s", (_name, strip, isLowered) => {
    document.body.innerHTML = page(strip);
    expect(
        document.querySelector(readLoweredWallSelector())?.className ?? null,
    ).toBe(isLowered ? "ss-rank" : null);
});

/** Every rule's declarations for a selector written exactly. */
function readDeclarations(selector: string): string {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return [
        ...styles.matchAll(
            new RegExp(`(?:^|})\\s*${escaped}\\s*\\{([^{}]*)\\}`, "g"),
        ),
    ]
        .map((match) => match[1])
        .join(";");
}

it("hangs the card under the wall's closed columns, at the wall's left edge and width", () => {
    expect(readDeclarations(".ss-wall")).toMatch(/top:\s*var\(--wall-top\)/);
    const hero = readDeclarations(".ss-rank-hero");
    const offset =
        /top:\s*calc\(var\(--wall-top\) \+ (\d+) \* var\(--u\)\)/.exec(
            hero,
        )?.[1];
    const closed = /height:\s*calc\((\d+) \* var\(--u\)\)/.exec(
        readDeclarations(".ss-wall-col:not(.is-held)"),
    )?.[1];
    expect(Number(closed)).toBeGreaterThan(0);
    //  Below the closed columns, with a gap.
    expect(Number(offset)).toBeGreaterThan(Number(closed));
    expect(hero).not.toMatch(/bottom:/);
    const left = (rule: string) =>
        /left:\s*([^;]+)/.exec(readDeclarations(rule))?.[1].trim();
    expect(left(".ss-wall")).toMatch(/var\(--u\)/);
    expect(left(".ss-rank-hero")).toBe(left(".ss-wall"));
    //  Seven columns of 104 units and six gaps of 6.
    expect(hero).toMatch(/width:\s*calc\(764 \* var\(--u\)\)/);
});

it("fits Champion's banner to its content rather than the wall's height", () => {
    const champion = readDeclarations(".ss-wall-col.is-held.is-champion");
    expect(champion).toMatch(/height:\s*auto/);
    expect(champion).toMatch(/align-self:\s*flex-start/);
    //  Its paint ends solid at its foot, with no long empty fade.
    expect(champion).not.toMatch(/\/ 0%\)\s*100%/);
});

it("keeps the change at the bar's top right, its unit wrapping under it where the row is narrow", () => {
    expect(readDeclarations(".ss-rank-words")).toMatch(/flex-wrap:\s*nowrap/);
    const change = readDeclarations(".ss-rank-words .ss-rank-change");
    expect(change).toMatch(/flex-wrap:\s*wrap/);
    expect(change).toMatch(/justify-content:\s*flex-end/);
    expect(change).toMatch(/min-width:\s*0/);
});
