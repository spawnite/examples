// @vitest-environment node
import { realpathSync } from "node:fs";
import * as path from "node:path";
import { checkGameBuild, readFirstLoadFiles } from "@spawnite/engine/vite";
import { normalizePath, type Rolldown } from "vite";
import { beforeAll, expect, it } from "vitest";

const gameFolder = path.resolve(import.meta.dirname, "..");

//  Every file the production build wrote, read off the bundle itself. The
//  engine's check holds the first load under the platform's size ceiling.
let bundle: Rolldown.OutputBundle = {};
beforeAll(async () => {
    bundle = await checkGameBuild(gameFolder);
}, 120_000);

//  The devtools package's files, as the build names its modules: the link
//  resolved, with forward slashes on every platform.
const devtoolsFolder = `${normalizePath(
    realpathSync(path.join(gameFolder, "node_modules/@spawnite/devtools")),
)}/`;

//  The devtools load on a page granted them alone, behind `<Game
//  devtools>`'s lazy import: a player's first load carries none of their
//  code, styles or fonts, and the build holds them apart for the creator.
it("ships the devtools behind their lazy import alone", () => {
    const firstLoad = readFirstLoadFiles(bundle);
    expect(
        [...firstLoad].filter((fileName) =>
            /^assets\/devtools-|\.woff2?$/.test(fileName),
        ),
    ).toEqual([]);
    //  Nor does a stylesheet it takes declare a face, inline or by file:
    //  the game's own styles name none, so any is the devtools'.
    expect(
        [...firstLoad].filter((fileName) => {
            const file = bundle[fileName];
            return (
                file?.type === "asset" && /@font-face/.test(String(file.source))
            );
        }),
    ).toEqual([]);
    const firstModules = Object.values(bundle).flatMap((output) =>
        output.type === "chunk" && firstLoad.has(output.fileName)
            ? output.moduleIds
            : [],
    );
    //  A build that recorded nothing would pass the checks below for the
    //  wrong reason.
    expect(firstModules).not.toEqual([]);
    expect(firstModules.filter((id) => id.startsWith(devtoolsFolder))).toEqual(
        [],
    );
    expect(
        Object.values(bundle)
            .flatMap((output) =>
                output.type === "chunk" ? output.moduleIds : [],
            )
            .some((id) => id.startsWith(devtoolsFolder)),
    ).toBe(true);
});
