// @vitest-environment node
import { readFileSync } from "node:fs";
import { relative, sep } from "node:path";
import { describe, expect, it } from "vitest";
import { listSources, readLines, source } from "./sourceLines";

//  No line a player reads states a rule the game left: the rim a night was
//  fought at, the shades, a claim's light, the keepers of a lantern, the
//  post a player enrolled at and its roster, a bench at a road post.

const oldWords = [
    /\brim\b/i,
    /\bshades?\b/i,
    /\bclaim's light\b/i,
    /\bkeepers?\b/i,
    /\benrol/i,
    /\broster\b/i,
    /\bbench at a road post\b|lantern or a road post/i,
    /\bdusk warning\b/i,
    /\blit bowl\b/i,
    /\bmarked tree\b/i,
];

/** The folders whose lines only a creator reads. */
const creatorFolders = ["creatures", "devtools", "register"];
/** Every line of `text` a player reads that states an old rule. */
const findOldLines = (file: string, text: string) =>
    readLines(file, text, { hasDescriptions: false })
        .filter((line) => oldWords.some((word) => word.test(line)))
        .map((line) => `${file}: ${line}`);

describe("the rules a line states", () => {
    it("finds an old rule's word in a line, and none in an id, a description or an error", () => {
        const sample = [
            'const a = "Shoot them at the rim";',
            'const b = "Shades hunt by lamp";',
            'const c = "Nobody is hurt in a claim\'s light";',
            'const d = "Only its keepers ring this bell";',
            'const e = "shade-tell";',
            'const f = { description: "Paces every shade in a keeper\'s lamp" };',
            'const g = new Error("no shade at the rim");',
            'const h = "Make it at your lantern, in its light";',
        ].join("\n");
        expect(findOldLines("sample.ts", sample)).toEqual([
            "sample.ts: Shoot them at the rim",
            "sample.ts: Shades hunt by lamp",
            "sample.ts: Nobody is hurt in a claim's light",
            "sample.ts: Only its keepers ring this bell",
        ]);
    });

    it("are today's, in every line of the game's source a player reads", () => {
        const found = listSources(source).flatMap((path) => {
            const file = relative(source, path).split(sep).join("/");
            if (creatorFolders.includes(file.split("/")[0])) return [];
            return findOldLines(file, readFileSync(path, "utf8"));
        });
        expect(found).toEqual([]);
        //  Parsing every source file takes 1 to 4 s alone and 18 s beside a
        //  room test on a loaded box.
    }, 60_000);
});
