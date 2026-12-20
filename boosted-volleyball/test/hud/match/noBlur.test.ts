// @vitest-environment node
import { globSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

// Chrome can compile a blur, a blend or a gradient as the match starts,
// holding up the game's frames. Keep even one-shot animations free of it.
// Include shared rules for the point slab, key caps, verdict and rank steps.
const source = join(import.meta.dirname, "../../../src");
const sheets = [
    "styles.css",
    "hud/kit/kit.css",
    "hud/kit/menu/menu.css",
    "hud/rank/divisionSteps.css",
    ...globSync("hud/{match,results}/**/*.css", { cwd: source }),
];

// The baker writes a single lossless WebP chunk. A lossy image can
// trigger a YUV shader compile on the first frame of the count.
it("bakes the HUD images as lossless WebP", () => {
    const images = globSync("hud/paint/*.webp", { cwd: source });
    expect(images.length).toBeGreaterThan(0);
    for (const file of images) {
        const header = readFileSync(join(source, file)).toString(
            "ascii",
            8,
            16,
        );
        expect(header, file).toBe("WEBPVP8L");
    }
});

/** Only accept the HUD's hard shadows: offsets first, explicit zero
 *  blur, then optional spread and ink. Treat each function as one token,
 *  so commas in colors and spaces in nested calculations stay inside. */
function isHardShadow(value: string): boolean {
    let flat = value.toLowerCase().trim();
    if (flat === "none") return true;
    while (/\([^()]*\)/.test(flat)) flat = flat.replaceAll(/\([^()]*\)/g, "");
    return flat.split(",").every((shadow) => {
        const [x, y, blur] = shadow
            .trim()
            .replace(/^inset\s+/, "")
            .split(/\s+/);
        const offset = /^(?:-?[\d.]+[a-z]*|calc|max|min|clamp)$/;
        return offset.test(x) && offset.test(y) && blur === "0";
    });
}

it.each([
    ["inset 0 0 0 1px rgb(0, 0, 0), 0 calc(-2 * var(--u)) 0 #fff", true],
    ["0 0 0 1px white, 0 0 calc(8 * var(--u)) red", false],
    ["rgb(0 0 0 / 50%) 0 0 8px", false],
    ["0 0 var(--radius) gold", false],
] as const)("checks every shadow in %s", (value, expected) => {
    expect(isHardShadow(value)).toBe(expected);
});

it.each(sheets)("forbids blur and gradients in %s", (file) => {
    let css = readFileSync(join(source, file), "utf8").replaceAll(
        /\/\*[\s\S]*?\*\//g,
        "",
    );
    // The results rail uses the menu's buttons. Only the lobby draws
    // the stepper arrows and poster tiles. Check their tokens at each
    // use, so a button cannot borrow a gradient or filter unnoticed.
    if (file === "hud/kit/menu/menu.css") {
        const tokens = new Map(
            [
                ...css.matchAll(
                    /(--ss-k-(?:ask-rule|current-rule|text-shadow)):\s*([^;]+);/g,
                ),
            ].map(([, name, value]) => [name, value] as const),
        );
        css = css
            .replace(/--ss-k-arrow-shadow\s*:[^;]+;/, "")
            .replace(/--ss-k-tile-fill\s*:[^;]+;/, "")
            .replaceAll(
                /var\((--ss-k-[\w-]+)\)/g,
                (ref, name) => tokens.get(name) ?? ref,
            );
    }
    expect(
        css.match(
            /\b(?:blur|drop-shadow)\s*\(|(?:backdrop-filter|blend-mode)\s*:/gi,
        ) ?? [],
    ).toEqual([]);
    const shadows = css.matchAll(/\b(?:box|text)-shadow\s*:\s*([^;}]+)/gi);
    expect(
        [...shadows]
            .filter(([, value]) => !isHardShadow(value))
            .map(([rule]) => rule),
    ).toEqual([]);

    // The shared page sheet also holds the lobby, which leaves before
    // the count. Keep its paint out of the match inventory.
    for (const [, selector, declarations] of css.matchAll(
        /([^{}]+)\{([^{}]*)\}/g,
    )) {
        if (file === "hud/kit/menu/menu.css") {
            const name = selector.trim();
            if (name !== ".ss-k-arrow-mark")
                expect(declarations).not.toContain("--ss-k-arrow-shadow");
            if (name !== ".ss-k-tile")
                expect(declarations).not.toContain("--ss-k-tile-fill");
            if (
                name ===
                ".ss-k-tile.ss-k-hit:is(:focus, .is-focused) .ss-k-face::after"
            )
                continue;
        }
        if (
            file === "styles.css" &&
            /^\.ss-(?:lobby|rail|fill-icon)$/.test(selector.trim())
        )
            continue;
        // Only the Garage's turn and number inputs use this track.
        // The platform's in-match Settings sliders have no ss-k-slider.
        const paint =
            file === "hud/kit/menu/menu.css" &&
            selector.trim() === ".ss-k input.ss-k-slider"
                ? declarations.replace(/--slider-track\s*:[^;]+;/, "")
                : declarations;
        expect(paint, selector.trim()).not.toMatch(
            /\b(?:repeating-)?(?:linear|radial|conic)-gradient\s*\(/i,
        );
    }
});
