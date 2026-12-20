import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

//  The Ranked card's division bar sits beside the rank's name, and at
//  1366 a long name with its stamp needs nearly all the row. The bar
//  gives way first, down to a floor, so the stamp keeps its line and the
//  card grows no taller.

const styles = readFileSync(
    join(__dirname, "../../../src/hud/results/results.css"),
    "utf8",
).replace(/\/\*[\s\S]*?\*\//g, "");

function readRule(selector: string): Map<string, string> {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const rule = new RegExp(`(?:^|\\})\\s*${escaped}\\s*\\{([^{}]*)\\}`).exec(
        styles,
    );
    if (!rule) throw new Error(`results.css has no rule ${selector}`);
    return new Map(
        rule[1]
            .split(";")
            .map((line) => line.split(":").map((part) => part.trim()))
            .filter(([name, value]) => name && value)
            .map(([name, value]) => [name, value]),
    );
}

it("lets the card's division bar give way, to a floor, before the words wrap", () => {
    const steps = readRule(".ss-res-rank .ss-res-rank-steps");
    const [, grow, shrink, basis] =
        /^(\S+)\s+(\S+)\s+(.+)$/.exec(steps.get("flex") ?? "") ?? [];
    expect(grow).toBe("0");
    expect(Number(shrink)).toBeGreaterThan(0);
    expect(basis).toMatch(/var\(--ss-unit\)/);
    expect(steps.get("min-width")).toMatch(/var\(--ss-unit\)/);
    expect(steps.has("width")).toBe(false);
    //  The words never shrink beside a bar, since a part of a pixel taken
    //  from them wraps the stamp. Their cap leaves the bar its floor.
    const words = readRule(
        ".ss-res-rank-main:has(> .ss-res-rank-steps) .ss-res-rank-text",
    );
    expect(words.get("flex-shrink")).toBe("0");
    //  At the floor the words keep the room the old 52-unit staircase
    //  left them, past the 76-unit badge and the row's two 18-unit gaps.
    const units = (value: string | undefined) =>
        Number(/(\d+) \* var\(--ss-unit\)\)$/.exec(value ?? "")?.[1]);
    const floor = units(steps.get("min-width"));
    expect(floor).toBeLessThanOrEqual(52);
    expect(words.get("max-width")).toBe(
        `calc(100% - ${76 + 2 * 18 + floor} * var(--ss-unit))`,
    );
    expect(
        readRule(
            ".ss-res-rank.is-milestone\n    .ss-res-rank-main:has(> .ss-res-rank-steps)\n    .ss-res-rank-text",
        ).get("max-width"),
    ).toBe(`calc(100% - ${96 + 2 * 18 + floor} * var(--ss-unit))`);
});

it("draws a board row's emblem at 26 px or more, inside the row's height", () => {
    expect(
        readRule(".ss-res-badge-slot .ss-rank-badge img").get("height"),
    ).toBe("max(26px, calc(28 * var(--ss-unit)))");
    expect(readRule(".ss-res-badge-slot").get("min-width")).toBe(
        "max(28px, calc(30 * var(--ss-unit)))",
    );
    //  The row's own floor holds it, so the board grows no taller.
    expect(readRule(".ss-res-line").get("min-height")).toBe(
        "calc(42 * var(--ss-unit))",
    );
});

it("shares the headings' tracks through each team and player row", () => {
    for (const selector of [".ss-res-team", ".ss-res-line"]) {
        const rule = readRule(selector);
        expect(rule.get("grid-column")).toBe("1 / -1");
        expect(rule.get("grid-template-columns")).toBe("subgrid");
    }
});

it("makes room for the name when either dimension narrows the 16:9 frame", () => {
    const limits =
        /@media \(max-width: (\d+)px\), \(max-height: (\d+)px\)\s*\{\s*\.ss-res-board/.exec(
            styles,
        );
    expect(Number(limits?.[1])).toBeGreaterThanOrEqual(1056);
    expect(Number(limits?.[2])).toBeGreaterThanOrEqual(657);
});

it("keeps the name's column at the 3.4 shares the 1366 stills read whole", () => {
    //  Smashes and Blocks stay at their headers' width, so the name's
    //  share comes from the other three. Below 3.4, "Jamie" with YOU and
    //  MVP ran to an ellipsis at 1366 by 768.
    const share = /^minmax\(0, ([\d.]+)fr\)/.exec(
        readRule(".ss-res-board").get("grid-template-columns") ?? "",
    );
    expect(Number(share?.[1])).toBeGreaterThanOrEqual(3.4);
});

it("draws the card's placement slots as the Rank page's: dashed wells, the played filled", () => {
    expect(readRule(".ss-hud .ss-res-pip").get("border")).toMatch(/dashed/);
    expect(readRule(".ss-hud .ss-res-pip.is-played").get("border")).toBe(
        "none",
    );
    //  A placement's card holds its words and its slots, no taller.
    expect(readRule(".ss-res-rank.is-placement").get("min-height")).toBe("0");
});

it("lets the first rank's larger emblem take no more of the row than the card had", () => {
    const badge = readRule(".ss-res-rank.is-milestone .ss-rank-badge.is-large");
    const units = (value: string | undefined) =>
        Number(/^calc\((-?\d+) \* var\(--ss-unit\)\)$/.exec(value ?? "")?.[1]);
    expect(units(badge.get("height"))).toBe(96);
    expect(
        units(badge.get("height")) + 2 * units(badge.get("margin-block")),
    ).toBeLessThanOrEqual(80);
});

it("sets the footer's note in the rail at the buttons' left, outside a live search", () => {
    const note = readRule(".ss-hud .ss-res-note");
    expect(note.get("top")).toBe("50%");
    expect(note.has("bottom")).toBe(false);
    expect(note.get("right")).toMatch(/^calc\(100% \+/);
});

it("keeps a player's name on one line, ending in an ellipsis", () => {
    const name = readRule(".ss-hud .ss-res-name");
    expect(name.get("white-space")).toBe("nowrap");
    expect(name.get("text-overflow")).toBe("ellipsis");
    expect(name.get("overflow")).toBe("hidden");
});

/** The value of a CSS length `expression` in pixels, for the `calc`,
 *  `min`, `max`, `var` and `vh` the column's rule uses, with `values`
 *  standing for each custom property and `vh` for one percent of the
 *  screen's height. */
function readLength(
    expression: string,
    values: Record<string, number>,
    vh: number,
): number {
    const tokens =
        expression
            .replace(/var\((--[\w-]+)\)/g, (_, name: string) => {
                const value = values[name];
                if (value === undefined)
                    throw new Error(`no value for ${name}`);
                return String(value);
            })
            .replace(/(\d+(?:\.\d+)?)vh/g, (_, count: string) =>
                String(Number(count) * vh),
            )
            .replace(/(\d)px/g, "$1")
            .match(/calc|min|max|\d+(?:\.\d+)?|[-+*/(),]/g) ?? [];
    let at = 0;
    const take = () => tokens[at++];
    function readSum(): number {
        let value = readProduct();
        while (tokens[at] === "+" || tokens[at] === "-")
            value =
                take() === "+" ? value + readProduct() : value - readProduct();
        return value;
    }
    function readProduct(): number {
        let value = readAtom();
        while (tokens[at] === "*" || tokens[at] === "/")
            value = take() === "*" ? value * readAtom() : value / readAtom();
        return value;
    }
    function readAtom(): number {
        const token = take();
        if (token === "calc" || token === "(") {
            if (token === "calc") take();
            const value = readSum();
            take();
            return value;
        }
        if (token === "min" || token === "max") {
            take();
            const parts = [readSum()];
            while (take() === ",") parts.push(readSum());
            return token === "min" ? Math.min(...parts) : Math.max(...parts);
        }
        return Number(token);
    }
    return readSum();
}

/** The board column's top and its unit, in pixels, on a `width` by
 *  `height` screen, beside the end's own unit and the search strip's foot,
 *  from the column's rule. */
function readColumn(width: number, height: number) {
    const rule = readRule(".ss-res-right");
    const endUnit = Math.max(0.82, height / 1080);
    const values: Record<string, number> = {
        "--ss-k": Math.min(height / 1080, width / 1920),
        "--ss-end-unit": endUnit,
    };
    const vh = height / 100;
    values["--ss-res-top"] = readLength(
        rule.get("--ss-res-top") ?? "",
        values,
        vh,
    );
    expect(rule.get("top")).toBe("var(--ss-res-top)");
    return {
        top: values["--ss-res-top"],
        unit: readLength(
            readRule(".ss-res-right:has(.ss-res-rank)").get("--ss-unit") ?? "",
            values,
            vh,
        ),
        endUnit,
        stripFoot: 182 * values["--ss-k"] + 64 * endUnit,
    };
}

//  A Ranked board and card stand 534 units tall, and the rail's buttons
//  reach the main button's height over 41 units of the time's line, the
//  rail's padding and its gap.
it("keeps the board column where it stood at the usual sizes", () => {
    for (const [width, height, top] of [
        [1920, 1080, 266],
        [2560, 1440, 266 * (1440 / 1080)],
        [1366, 768, 266 * 0.82],
    ]) {
        const column = readColumn(width, height);
        expect(column.top).toBeCloseTo(top);
        expect(column.unit).toBeCloseTo(column.endUnit);
    }
});

it("fits a Ranked board and card between the search strip and the buttons on a short screen", () => {
    //  1056 by 660 keeps nearly the end's own unit, 0.82, under the full
    //  main button, 12 px clear. A 1366 by 768 laptop's browser window and
    //  a 1280 by 720 one leave 657 and 600 lines.
    expect(readColumn(1056, 660).unit).toBeGreaterThan(0.77);
    for (const [width, height] of [
        [1056, 660],
        [1366, 657],
        [1280, 600],
    ]) {
        const { top, unit, endUnit, stripFoot } = readColumn(width, height);
        const scale = Math.min(height / 1080, width / 1920);
        const buttonsTop = height - 41 * endUnit - Math.max(48, 84 * scale);
        expect(top).toBeGreaterThanOrEqual(stripFoot - 0.01);
        expect(top + 534 * unit).toBeLessThanOrEqual(buttonsTop - 12 + 0.01);
    }
});

it("leaves a board with no Ranked card at the end's own unit", () => {
    //  A Casual or private board, 350 units, fits under the end's unit at
    //  600 lines with room to spare.
    expect(readRule(".ss-res-right").has("--ss-unit")).toBe(false);
});

it("centers the countdown under the buttons, muted as a whole", () => {
    const countdown = readRule(".ss-hud .ss-res-countdown");
    expect(countdown.get("grid-column")).toBe("1 / -1");
    expect(countdown.get("grid-row")).toBe("2");
    expect(countdown.get("justify-content")).toBe("center");
    //  A see-through fill would show the outline through the letters.
    expect(countdown.get("color")).toBe("var(--ss-ink)");
    expect(countdown.get("opacity")).toBe("0.7");
});
