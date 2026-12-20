// @vitest-environment node
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { hudTopBandUnits } from "../../../src/hud/kit/topBand";

/** The number of HUD units a CSS rule's `property` holds in `file`. */
function readUnits(file: string, selector: string, property: string) {
    const css = readFileSync(join(import.meta.dirname, file), "utf8");
    const rule = css.slice(css.indexOf(`${selector} {`));
    const match = rule
        .slice(0, rule.indexOf("}"))
        .match(
            new RegExp(`${property}: calc\\((\\d+) \\* var\\(--ss-unit\\)\\)`),
        );
    return Number(match?.[1]);
}

describe("the HUD's top band", () => {
    it("reaches the foot of the score block's touch counters", () => {
        const match = "../../../src/hud/match/match.css";
        const top = readUnits(
            "../../../src/hud/kit/kit.css",
            ":root",
            "--ss-top",
        );
        const plate = Math.max(
            readUnits(match, ".ss-score-side", "height"),
            readUnits(match, ".ss-score-mid", "height"),
        );
        const gap = readUnits(match, ".ss-score-block", "gap");
        const pips = readUnits(match, ".ss-pips", "height");
        expect(top + plate + gap + pips).toBe(hudTopBandUnits);
    });
});
