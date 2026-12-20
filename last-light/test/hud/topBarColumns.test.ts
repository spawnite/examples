import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/** The declarations of the house sheet's rule for `selector`, which no
 *  node test can lay out, so the test reads the rule itself. */
function readRule(selector: string): string {
    const sheet = readFileSync(
        fileURLToPath(new URL("../../src/styles.css", import.meta.url)),
        "utf8",
    );
    const start = sheet.indexOf(`\n${selector} {`);
    expect(start, `${selector} has a rule`).toBeGreaterThan(-1);
    return sheet.slice(start, sheet.indexOf("}", start));
}

describe("the top bar's columns", () => {
    //  A plain `1fr` column grows to its content's width, so the level, or
    //  the depth beside a combat mark, would push the time off the centre.
    it("keeps both sides at one share, whatever they hold", () => {
        expect(readRule(".ll-day-row")).toMatch(
            /grid-template-columns:\s*minmax\(0, 1fr\) auto minmax\(0, 1fr\);/,
        );
    });

    //  A transformed box holds a fixed child against itself, so the
    //  flame-biter's callout would stand beside the news row rather than
    //  at its own height on the screen.
    it("centres the news row without a transform, so a fixed callout in it stands against the screen", () => {
        expect(readRule(".ll-top-news")).toMatch(/transform:\s*none;/);
        expect(readRule(".ll-top-news")).toMatch(
            /left:\s*calc\(50% - 50vw\);[\s\S]*right:\s*calc\(50% - 50vw\);/,
        );
    });

    //  The news is read, never pressed, so a touch drag that starts on a
    //  line still reaches the canvas and turns the camera.
    it("lets input through the news row and every line in it", () => {
        expect(readRule(".ll-top-news")).toMatch(/pointer-events:\s*none;/);
        expect(
            readFileSync(
                fileURLToPath(new URL("../../src/styles.css", import.meta.url)),
                "utf8",
            ),
        ).not.toMatch(/\.ll-top-news\s*>[^{]*\{[^}]*pointer-events:\s*auto/);
    });
});
