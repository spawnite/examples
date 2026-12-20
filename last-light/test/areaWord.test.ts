// @vitest-environment node
import { readFileSync } from "node:fs";
import { relative } from "node:path";
import { describe, expect, it } from "vitest";
import { Band, bandNames, nameBand } from "../src/gathering/bands";
import { listSources, readLines, source } from "./sourceLines";

//  The Deep's areas are "Deep 1 to Deep 4" on every screen: no line
//  a player or a creator reads calls one a band, a ring or Deep I to IV.
//  "Ring" stays the bell's verb and a shape's name.

const placeWords = [
    /\bDeep (?:I{1,3}|IV)\b/,
    /\bbands?\b/i,
    /\brings?[ -](?:[1-4]|one|two|three|four)\b/i,
    /\b(?:four|each|by|next|the Deep's) rings?\b|\brings? deeper\b/i,
];

//  The ember band is the distance past the rim where embers lie, not one
//  of the Deep's areas, so that phrase alone is left out.
const otherBand = /\bember band\b/gi;

/** Whether `line` names a place by band, ring or Deep I. */
const namesPlace = (line: string) =>
    placeWords.some((word) => word.test(line.replace(otherBand, "")));

/** Every line of `text` that names a place, as `file: line`. */
const findPlaceLines = (file: string, text: string) =>
    readLines(file, text)
        .filter(namesPlace)
        .map((line) => `${file}: ${line}`);

describe("the Deep's areas on every screen", () => {
    it("names the four depths Depth 1 to Depth 4, and the woods with none", () => {
        expect(Object.values(bandNames)).toEqual([
            "Deep 1",
            "Deep 2",
            "Deep 3",
            "Deep 4",
        ]);
        expect(nameBand(Band.Woods)).toBeNull();
    });

    it("finds a place word in a template, behind a hard space, as a word or beside the ember band, and none in the bell's verb, an id or an error", () => {
        const sample = [
            "const a = `Ring ${1}`;",
            'const b = "Ring one";',
            'const c = "Deep\\u00a0I";',
            'const d = "The ember band starts beyond band 1";',
            "const e = `Needs a band-${level} spark`;",
            'const f = "Ring the bell at your lantern";',
            'const g = "band-1";',
            'const h = "The ember band\'s near edge";',
            'const i = new Error("a spark, not a band or any");',
            'const j = "Deep 1, past the line";',
        ].join("\n");
        expect(findPlaceLines("sample.ts", sample)).toEqual([
            "sample.ts: Ring 1",
            "sample.ts: Ring one",
            "sample.ts: Deep I",
            "sample.ts: The ember band starts beyond band 1",
            "sample.ts: Needs a band-1 spark",
        ]);
    });

    it("says no band, ring or Deep I for a place in any line of the game's source", () => {
        const found = listSources(source).flatMap((file) =>
            findPlaceLines(relative(source, file), readFileSync(file, "utf8")),
        );
        expect(found).toEqual([]);
        //  Parsing every source file takes 1 to 4 s alone and 18 s beside a
        //  room test on a loaded box.
    }, 60_000);
});
