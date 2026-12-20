// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { cleanup, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { RankView } from "../../../src/hud/rank/RankPage";
import {
    readRankPage,
    type RankFacts,
} from "../../../src/hud/rank/rankPageModel";

//  Each moving piece of the Rank page, rendered as the page renders it,
//  keeps its animation under ordinary motion and holds still under the
//  game's Reduced motion and the system's preference. The winning rule is
//  read from the sheet by media, selector match on the real markup,
//  specificity and order, as the browser picks it.

let isGameStill = false;

vi.mock("@spawnite/ui", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/ui")>()),
    useLiveReducedMotion: () => isGameStill,
}));

afterEach(() => {
    cleanup();
    isGameStill = false;
});

const styles = readFileSync(
    join(__dirname, "../../../src/hud/rank/rankPage.css"),
    "utf8",
).replace(/\/\*[\s\S]*?\*\//g, "");

const reduce = "(prefers-reduced-motion: reduce)";

type Rule = { selector: string; body: string; index: number; media: string };

/** Every rule of a sheet, one per selector, with the media it sits in. */
function readRules(css: string): Rule[] {
    const found: Rule[] = [];
    let index = 0;
    const add = (text: string, media: string) => {
        for (const match of text.matchAll(/([^{}@]+)\{([^{}]*)\}/g)) {
            for (const selector of match[1].split(","))
                found.push({
                    selector: selector.trim(),
                    body: match[2],
                    index,
                    media,
                });
            index += 1;
        }
    };
    let rest = css;
    for (const block of css.matchAll(
        /@media([^{]*)\{((?:[^{}]*\{[^{}]*\})*\s*)\}/g,
    )) {
        const at = rest.indexOf(block[0]);
        add(rest.slice(0, at), "");
        add(block[2], block[1].trim());
        rest = rest.slice(at + block[0].length);
    }
    add(rest, "");
    return found.filter(({ selector }) => !selector.startsWith("@"));
}

/** A selector's specificity as one number: ids, then classes, attributes
 *  and pseudo-classes, then elements and pseudo-elements. `:not()` counts
 *  as its argument. */
function readSpecificity(selector: string): number {
    const plain = selector.replace(/:not\(/g, "(");
    const ids = (plain.match(/#[\w-]+/g) ?? []).length;
    const classes = (plain.match(/\.[\w-]+|\[[^\]]*\]|(?<!:):[\w-]+/g) ?? [])
        .length;
    const elements =
        (plain.match(/::[\w-]+/g) ?? []).length +
        (
            plain
                .replace(/[.#:[][\w-]*\]?|::?[\w-]+/g, " ")
                .match(/[a-z][\w-]*/g) ?? []
        ).length;
    return ids * 10000 + classes * 100 + elements;
}

type Motion = "ordinary" | "game" | "system";

/** Cascade features the evaluator below does not model: an at-rule
 *  anywhere in the sheet, or a selector function on a rule that sets an
 *  animation. The sheet uses none of them there, and the test fails on
 *  its first. */
function findUnmodelled(css: string): string | undefined {
    return (
        /@layer|@supports|@container/.exec(css)?.[0] ??
        readRules(css)
            .filter(({ body }) => /animation:/.test(body))
            .map(({ selector }) => /:(?:is|where|has)\(/.exec(selector)?.[0])
            .find(Boolean)
    );
}

/** Whether a rule's animation is marked important, which outranks every
 *  normal declaration whatever its selector. */
const isImportant = (body: string) => /animation:[^;]*!\s*important/.test(body);

/** The animation that wins on the element, or on its `::after` box. */
function readAnimation(
    css: string,
    element: Element,
    pseudo: "" | "::after",
    motion: Motion,
): string | null {
    const winner = readRules(css)
        .filter(
            ({ selector, body, media }) =>
                /animation:/.test(body) &&
                (media === "" || (motion === "system" && media === reduce)) &&
                (pseudo === ""
                    ? !selector.includes("::")
                    : selector.endsWith(pseudo)) &&
                element.matches(selector.replace(/::after$/, "")),
        )
        .sort(
            (a, b) =>
                Number(isImportant(a.body)) - Number(isImportant(b.body)) ||
                readSpecificity(a.selector) - readSpecificity(b.selector) ||
                a.index - b.index,
        )
        .at(-1);
    return winner ? /animation:\s*([^;!]+)/.exec(winner.body)![1].trim() : null;
}

const placed: RankFacts = {
    isRatingAvailable: true,
    ordinal: 13,
    matchesPlayed: 5,
    blockedSecondsLeft: 0,
    blockedStatus: null,
    change: 2.1,
};

const play = { isEnabled: true, reason: null, isOverCap: false, search: null };

/** The page at its first rank, which stamps the reveal, or loading,
 *  which shows the card under the wall. */
function renderPage(rank: RankFacts | null, motion: Motion) {
    isGameStill = motion === "game";
    const view = readRankPage({ rank, hasQueueService: true, play });
    return render(<RankView view={view} onPlay={vi.fn()} />).container;
}

/** What moves wrongly: a piece still under ordinary motion, or moving
 *  under either reduced-motion control. Empty when all is right. */
function readWrongMotion(css: string): string[] {
    const pieces: [RankFacts | null, string, "" | "::after"][] = [
        [placed, ".ss-rank-reveal", ""],
        [placed, ".ss-wall", ""],
        [null, ".ss-rank-hero", ""],
        [null, ".ss-rank-skeleton-bar", ""],
        [null, ".ss-rank-skeleton-line", ""],
        [null, ".ss-rank-loading-crest", "::after"],
    ];
    const wrong: string[] = [];
    const feature = findUnmodelled(css);
    if (feature)
        return [`the sheet uses ${feature}, which this check does not model`];
    for (const [rank, piece, pseudo] of pieces)
        for (const motion of ["ordinary", "game", "system"] as const) {
            const element = renderPage(rank, motion).querySelector(piece);
            if (!element) {
                wrong.push(`${piece} is not on the page`);
                continue;
            }
            const animation = readAnimation(css, element, pseudo, motion);
            const isMoving = animation !== null && animation !== "none";
            if (isMoving !== (motion === "ordinary"))
                wrong.push(`${piece}${pseudo} under ${motion}: ${animation}`);
            cleanup();
        }
    return wrong;
}

it("moves each piece under ordinary motion and stills it under both controls", () => {
    expect(readWrongMotion(styles)).toEqual([]);
});

it.each([
    [
        "the media asks for no preference",
        styles.replace(reduce, "(prefers-reduced-motion: no-preference)"),
    ],
    [
        "the game's rules name a class the page never sets",
        styles.replaceAll(".ss-rank.ss-still ", ".ss-hud .ss-rank.ss-still "),
    ],
    [
        "the game's rules apply without the setting",
        styles.replaceAll(".ss-rank.ss-still ", ".ss-rank:not(.ss-still) "),
    ],
    [
        "the game's rule takes a child the page nests deeper",
        styles.replace(
            ".ss-rank.ss-still .ss-rank-reveal",
            ".ss-rank.ss-still > .ss-rank-reveal",
        ),
    ],
    [
        "the animation's rule names a class the page never sets",
        styles.replace(
            /\.ss-rank \.ss-rank-reveal(\s*\{[^{}]*animation:(?!\s*none))/,
            ".missing .ss-rank-reveal$1",
        ),
    ],
    [
        "the animation is marked important",
        styles.replace(/(animation: ss-rank-stamp[^;]*);/, "$1 !important;"),
    ],
    ["the sheet sorts its rules in a layer", `@layer base;\n${styles}`],
])("finds wrong motion when %s", (_name, css) => {
    expect(css).not.toBe(styles);
    expect(readWrongMotion(css)).not.toEqual([]);
});
