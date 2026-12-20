// @vitest-environment node
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

//  Equip is the Garage's one action, so it rests on the kit's gold main
//  plate, never a pale bar that reads as closed.

const styles = readFileSync(
    join(__dirname, "../../../src/hud/garage/garage.css"),
    "utf8",
).replace(/\/\*[\s\S]*?\*\//g, "");

it("rests Equip on the gold, its focus on the hot gold, closed on the plate", () => {
    const rule =
        /(?:^|\})\s*\.ss-garage \.ss-detail-button\s*\{([^{}]*)\}/.exec(styles);
    expect(rule).not.toBeNull();
    const body = rule?.[1] ?? "";
    expect(body).toMatch(/--ss-k-main-rest:\s*var\(--ss-k-accent\)/);
    expect(body).toMatch(/--ss-k-main-rest-ink:\s*var\(--ss-k-accent-ink\)/);
    //  The focus differs from the rest, so the player sees it land.
    expect(body).toMatch(/--ss-k-main-focus-fill:\s*var\(--ss-gold-hot\)/);
    expect(body).toMatch(/--ss-k-main-closed:\s*var\(--ss-k-plate\)/);
});

//  Keys or a pad, where the focus is the player's own.
const keyboardMode =
    ':where(:root:not([data-ss-pointer]), :root[data-input="gamepad"])';

it("shows Equip's Enter cap at rest only under keys or a pad", () => {
    //  Which focus shows it is read against the Garage's DOM in
    //  `GaragePage.test.tsx`.
    const caps = [...styles.matchAll(/([^{}]*)\{([^{}]*)\}/g)].filter(
        ([, selector]) =>
            /\.ss-detail-button:enabled\s*\.ss-k-confirm\s*>\s*kbd\.ss-k-cap/.test(
                selector ?? "",
            ),
    );
    expect(caps).toHaveLength(1);
    expect(caps[0]?.[1]?.trim().startsWith(keyboardMode)).toBe(true);
    expect(caps[0]?.[2]).toMatch(/visibility:\s*visible/);
});

it("draws Equip's foot line with the hot gold: the focus under keys, the hover under a mouse", () => {
    const rule = [...styles.matchAll(/([^{}]*)\{([^{}]*)\}/g)].find(
        ([selector, , body]) =>
            /\.ss-detail-button/.test(selector ?? "") &&
            /box-shadow:\s*inset/.test(body ?? ""),
    );
    const selectors = (rule?.[1] ?? "")
        .split(/,(?![^(]*\))/)
        .map((selector) => selector.replace(/\s+/g, " ").trim());
    expect(selectors).toEqual([
        `${keyboardMode} .ss-garage .ss-detail-button:enabled:focus .ss-k-face`,
        ':where(:root[data-ss-pointer]:not([data-input="gamepad"])) .ss-garage .ss-detail-button:enabled:hover .ss-k-face',
        ".ss-garage .ss-detail-button.is-focused:enabled .ss-k-face",
    ]);
});
