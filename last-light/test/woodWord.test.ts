// @vitest-environment node
import { readFileSync } from "node:fs";
import { relative, sep } from "node:path";
import { describe, expect, it } from "vitest";
import { listSources, readLines, source } from "./sourceLines";

//  The plain wood item is Wood on every screen: no line a player or a
//  creator reads uses the old word. test/gathering/woodNames.test.tsx
//  holds the item's own name.

const oldWord = /\btimber\b/i;

/** Every line of `text` that calls the wood timber, as `file: line`. */
const findOldWoodLines = (file: string, text: string) =>
    readLines(file, text, { hasNames: true })
        .filter((line) => oldWord.test(line))
        .map((line) => `${file}: ${line}`);

describe("the plain wood's word", () => {
    it("finds timber in a name, a line, a template, a label and JSX text, written plain or wrapped, and none in an id, a path or an error", () => {
        const sample = [
            'const a = { displayName: "Timber" };',
            'const b = "Gather timber";',
            "const c = `${1} timber each`;",
            'const d = "timber-arrow";',
            'const e = "assets/props/painted-timber.webp";',
            'const f = new Error("no timber in the bag");',
            'const g = "timber";',
            'const h = "Gather wood";',
            'const i = { label: "timber", icon: "timber" };',
            'const j = <span aria-label="timber">timber</span>;',
            'const k = <span aria-label={"timber"}>{"timber"}</span>;',
            'const l = { displayName: ("timber") };',
            'const m = <Icon name={"timber"} />;',
        ].join("\n");
        expect(findOldWoodLines("sample.tsx", sample)).toEqual([
            "sample.tsx: Timber",
            "sample.tsx: Gather timber",
            "sample.tsx: 1 timber each",
            "sample.tsx: timber",
            "sample.tsx: timber",
            "sample.tsx: timber",
            "sample.tsx: timber",
            "sample.tsx: timber",
            "sample.tsx: timber",
        ]);
    });

    it("is wood in every line of the game's source", () => {
        const found = listSources(source).flatMap((path) => {
            const file = relative(source, path).split(sep).join("/");
            return findOldWoodLines(file, readFileSync(path, "utf8"));
        });
        expect(found).toEqual([]);
        //  Parsing every source file takes 1 to 4 s alone and 18 s beside a
        //  room test on a loaded box.
    }, 60_000);
});
