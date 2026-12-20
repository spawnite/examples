// @vitest-environment node
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

//  The game's effect files, the ones of its own and its copies of the
//  library's: a sprite past a few hundred bytes is a PNG beside its effect,
//  which the build serves as a file, so the first load's code carries no
//  picture and two effects share one.

const folders = ["src/effects", "src/particles"].map((folder) =>
    path.join(import.meta.dirname, "../..", folder),
);

/** Each effect file's images, by its path in the game. */
function readEffectImages() {
    return folders.flatMap((folder) =>
        readdirSync(folder)
            .filter((name) => name.endsWith(".json") && name !== "catalog.json")
            .map((name) => {
                const effect = JSON.parse(
                    readFileSync(path.join(folder, name), "utf8"),
                ) as { images?: { url: string }[] };
                return {
                    file: path.join(path.basename(folder), name),
                    folder,
                    urls: (effect.images ?? []).map(({ url }) => url),
                };
            }),
    );
}

/** The longest data URI an effect file may keep: a 6-pixel sprite's 198
 *  characters, which weighs less than the request a file would cost. */
const longestDataUri = 1_000;

describe("the effect files' sprites", () => {
    it("keeps no data URI over 1,000 characters in an effect file", () => {
        const long = readEffectImages().flatMap(({ file, urls }) =>
            urls
                .filter(
                    (url) =>
                        url.startsWith("data:") && url.length > longestDataUri,
                )
                .map((url) => `${file}: ${url.length}`),
        );
        expect(long).toEqual([]);
    });

    it("names each sprite by a PNG beside its effect", () => {
        const missing = readEffectImages().flatMap(({ file, folder, urls }) =>
            urls
                .filter((url) => !url.startsWith("data:"))
                .filter(
                    (url) =>
                        !/^[\w-]+\.png$/.test(url) ||
                        !existsSync(path.join(folder, url)),
                )
                .map((url) => `${file}: "${url}"`),
        );
        expect(missing).toEqual([]);
    });

    //  Moved from the caster's cues' test, where the brand and its
    //  wake each held the shadow-wisps sprite inline.
    it("keeps each image over 10,000 characters in one effect file alone", () => {
        const holders = new Map<string, string[]>();
        for (const { file, urls } of readEffectImages())
            for (const url of urls)
                if (url.length > 10_000)
                    holders.set(url, [...(holders.get(url) ?? []), file]);
        for (const files of holders.values()) expect(files).toHaveLength(1);
    });
});
