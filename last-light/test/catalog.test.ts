// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import { extname, join, relative } from "node:path";
import { expect, it } from "vitest";

//  The extensions `spawnite assets list` reads as a game's assets
//  (gameKinds in packages/cli/src/assetSearch.ts): a file of one with no
//  row lists with an unknown licence, and a publish refuses it.
const assetExtensions = new Set(
    ".glb .gltf .vrm .vrma .webp .png .jpg .jpeg .ktx2 .hdr .mp3 .ogg .wav .json".split(
        " ",
    ),
);
const assets = join(import.meta.dirname, "..", "public", "assets");

/** Every file under `folder`, as its path under the assets folder. */
const readAssetFiles = (folder: string): string[] =>
    readdirSync(folder, { withFileTypes: true }).flatMap((entry) =>
        entry.isDirectory()
            ? readAssetFiles(join(folder, entry.name))
            : [
                  relative(assets, join(folder, entry.name)).replaceAll(
                      "\\",
                      "/",
                  ),
              ],
    );

const files = readAssetFiles(assets).filter(
    (file) =>
        file !== "catalog.json" &&
        assetExtensions.has(extname(file).toLowerCase()),
);
const rows: Record<string, { licence?: string }> = JSON.parse(
    readFileSync(join(assets, "catalog.json"), "utf8"),
);

it("gives every asset file a catalog row naming its licence", () => {
    expect(files.filter((file) => rows[file]?.licence === undefined)).toEqual(
        [],
    );
});

//  A publish checks every row before it takes any file, so a row for a
//  deleted or renamed file refuses them all.
it("keeps no catalog row for a file that is gone", () => {
    const present = new Set(readAssetFiles(assets));
    expect(Object.keys(rows).filter((file) => !present.has(file))).toEqual([]);
});
