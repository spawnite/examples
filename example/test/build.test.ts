// @vitest-environment node
import { globSync, readFileSync, realpathSync } from "node:fs";
import * as path from "node:path";
import {
    checkGameBuild,
    readDevtoolsChunks,
    readFirstLoadFiles,
    readStockCatalogChunks,
} from "@spawnite/engine/vite";
import { normalizePath, type Rolldown } from "vite";
import { beforeAll, expect, it } from "vitest";

const exampleFolder = path.resolve(import.meta.dirname, "..");

//  Every file the production build wrote, read off the bundle itself.
let bundle: Rolldown.OutputBundle = {};
//  The tree model the build wrote from public/, which the bundle omits.
let builtTree: Buffer | undefined;

//  What a first frame draws without, each loaded where it is first used, as
//  the frame page lists them. The engine's check refuses a build whose first
//  load holds one, naming the chain of imports that put it there.
const deferredModules = [
    //  EXRLoader, for a sky that names an `.exr`.
    /EXRLoader/,
    //  recast's library and the line materials its wireframe draws with.
    /@recast-navigation/,
    /[\\/]jsm[\\/]lines[\\/]/,
    //  three's WebGPU build, fetched as the page makes its renderer.
    /three\.webgpu/,
];

//  The engine's check holds the first load under the platform's size
//  ceiling, which the physics and the navmesh wasm stay out of as dynamic
//  imports, and keeps zod's classic API out.
beforeAll(async () => {
    bundle = await checkGameBuild(exampleFolder, {
        deferredModules,
        plugins: [
            {
                name: "read-tree",
                writeBundle({ dir = "" }) {
                    try {
                        builtTree = readFileSync(
                            path.join(dir, "assets/tree-tall.glb"),
                        );
                    } catch {
                        builtTree = undefined;
                    }
                },
            },
        ],
    });
}, 120_000);

/** Every module the build bundled, by id. */
function readModuleIds() {
    return Object.values(bundle).flatMap((output) =>
        output.type === "chunk" ? output.moduleIds : [],
    );
}

//  A deploy uploads every chunk and a page fetches them one by one, so the
//  count is a cost of its own beside the bytes. A dynamic import that the
//  bundler cannot narrow, such as an icon looked up by name, writes one
//  chunk per module it might reach.
const maxChunks = 92;

it("splits its code into a handful of chunks", () => {
    const creatorChunks = readDevtoolsChunks(bundle);
    const catalogs = readStockCatalogChunks(bundle);
    const firstLoad = readFirstLoadFiles(bundle);
    expect(catalogs.size).toBe(0);
    expect([...catalogs].filter((file) => firstLoad.has(file))).toEqual([]);
    const chunks = Object.values(bundle).filter(
        (output): output is Rolldown.OutputChunk =>
            output.type === "chunk" &&
            !creatorChunks.has(output.fileName) &&
            !catalogs.has(output.fileName),
    );
    //  Each chunk with its heaviest modules, so a new chunk names what
    //  moved into it.
    const names = chunks
        .map((chunk) =>
            [
                chunk.fileName,
                ...Object.entries(chunk.modules)
                    .sort(([, a], [, b]) => b.renderedLength - a.renderedLength)
                    .slice(0, 3)
                    .map(
                        ([id, { renderedLength }]) =>
                            `  ${renderedLength.toLocaleString("en-US").padStart(9)}  ${id}`,
                    ),
            ].join("\n"),
        )
        .join("\n");
    expect(chunks.length, names).toBeLessThan(maxChunks);
});

//  The devtools package's files, as the build names its modules: the link
//  resolved, with forward slashes on every platform.
const devtoolsFolder = `${normalizePath(
    realpathSync(path.join(exampleFolder, "node_modules/@spawnite/devtools")),
)}/`;

//  What only the devtools bring into a build, so a static import of any of
//  them from the game or the engine puts it in the first load and fails
//  here.
const devtoolsModules = [
    //  The engine's console capture.
    /object-inspect/,
    /error-stack-parser/,
    //  motion's drag and layout, which no `m` inside `LazyMotion` asks for.
    /framer-motion[\\/].*[\\/]gestures[\\/]drag[\\/]/,
    /[\\/]projection[\\/]node[\\/]/,
];

//  The devtools load on a page granted them alone, behind `<Game
//  devtools>`'s lazy import: a player's first load carries none of their
//  code, styles or fonts, and the build holds them apart for the creator.
it("ships the devtools behind their lazy import alone", () => {
    const firstLoad = readFirstLoadFiles(bundle);
    expect(
        [...firstLoad].filter((fileName) =>
            /^assets\/devtools-/.test(fileName),
        ),
    ).toEqual([]);
    //  A game can bring its own fonts. Check the devtools' selectors even
    //  when an import also inlines them in the game's stylesheet.
    const lazyStyles: string[] = [];
    for (const file of Object.values(bundle)) {
        if (file.type !== "asset" || !file.fileName.endsWith(".css")) continue;
        const styles = String(file.source);
        if (firstLoad.has(file.fileName))
            expect(styles, file.fileName).not.toContain("[data-devtools]");
        else lazyStyles.push(styles);
    }
    expect(lazyStyles).toContainEqual(
        expect.stringContaining("[data-devtools]"),
    );
    expect(lazyStyles).toContainEqual(
        expect.stringMatching(
            /@font-face\s*\{[^}]*font-family:\s*["']?IBM Plex Sans/,
        ),
    );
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
        firstModules.filter((id) =>
            devtoolsModules.some((pattern) => pattern.test(id)),
        ),
    ).toEqual([]);
    expect(readModuleIds().some((id) => id.startsWith(devtoolsFolder))).toBe(
        true,
    );
});

//  The text filter's word lists and their matcher are carried by the
//  playerText() field that needs them: a game that declares none, as this
//  one, loads none of it.
it("ships no text filter in a game that declares no player text", () => {
    expect(
        readModuleIds().filter((id) =>
            /[\\/](obscenity|unhomoglyph)[\\/]|textFilter[\\/](words|terms|personal)\.ts/.test(
                id,
            ),
        ),
    ).toEqual([]);
});

//  The engine's installed folder, followed through the package manager's
//  link.
const engineFolder = realpathSync(
    path.join(exampleFolder, "node_modules/@spawnite/engine"),
);

/** The engine's folder the build read its code from: `dist` where the game
 *  installs the engine's build, `src` where it resolves the engine's
 *  source from a checkout of the engine. */
function findEngineCodeFolder() {
    const engineIdStart = `${normalizePath(engineFolder)}/`;
    const folders = ["src", "dist"].filter((folder) =>
        readModuleIds().some((id) =>
            id.startsWith(`${engineIdStart}${folder}/`),
        ),
    );
    expect(folders).toHaveLength(1);
    return folders[0];
}

/** Whether a file of the engine's code the build read from holds `text`. */
function isInEngine(text: string) {
    const folder = findEngineCodeFolder();
    return globSync(`${folder}/**/*.{ts,tsx,js}`, { cwd: engineFolder }).some(
        (file) =>
            readFileSync(path.join(engineFolder, file), "utf8").includes(text),
    );
}

//  A message each module logs, which the minifier keeps, so the check reads
//  the code alike whether the build bundled the engine's source or its
//  build, whose chunks name no source module.
const roomConnectionMessage = "cannot be opened: check that it starts with";
const pageLinkMessage = "sets a link that does not read";

//  The slow link `play start --latency` sets is for development: a deploy
//  holds no message of a player's.
it("ships no slow link in a production build", () => {
    //  Each message is the engine's, so a reworded one fails here rather
    //  than passing the check below by matching nothing.
    for (const message of [roomConnectionMessage, pageLinkMessage])
        expect(isInEngine(message), message).toBe(true);
    //  The chunks whose code holds `message`, by name.
    const findChunks = (message: string) =>
        Object.values(bundle).flatMap((output) =>
            output.type === "chunk" && output.code.includes(message)
                ? [output.fileName]
                : [],
        );
    //  The connection the link would sit in ships, so the check below
    //  reads a build that holds the code around it.
    expect(findChunks(roomConnectionMessage)).not.toEqual([]);
    expect(findChunks(pageLinkMessage)).toEqual([]);
});

//  A .wasm file compiles while it downloads and weighs a third less than
//  the -compat build's base64 chunk, which Node keeps.
//  The engine's own .wasm build hands the module to its bindings as a side
//  effect, so a chunk that loads the file proves the call survived; a
//  bundle that drops it ships the file and loads none.
it("ships Rapier's wasm as a file that a chunk loads, without the -compat build", () => {
    const wasm = Object.keys(bundle).filter((fileName) =>
        /^assets\/rapier_wasm3d_bg-.*\.wasm$/.test(fileName),
    );
    expect(wasm).toHaveLength(1);
    const moduleIds = readModuleIds();
    //  The engine's own Rapier build, in its package's rapier folder.
    expect(moduleIds).toContainEqual(
        expect.stringMatching(/rapier[\\/]simd[\\/]rapier\.js$/),
    );
    expect(
        moduleIds.filter((id) => /rapier[\\/]simd-compat[\\/]/.test(id)),
    ).toEqual([]);
    const wasmName = path.posix.basename(wasm[0] ?? "");
    //  The chunk that loads the file is the one that holds the hand-off.
    expect(
        Object.values(bundle)
            .filter(
                (output) =>
                    output.type === "chunk" && output.code.includes(wasmName),
            )
            .map(
                (output) =>
                    output.type === "chunk" &&
                    output.moduleIds.some((id) =>
                        /[\\/]simd[\\/]rapier_wasm3d\.js$/.test(id),
                    ),
            ),
    ).toEqual([true]);
});

//  A second decoder is a wasm and its wrapper that no model loads.
it("ships one Draco decoder", () => {
    const decoders = Object.keys(bundle)
        .filter((fileName) => /draco_(decoder|wasm_wrapper)/.test(fileName))
        .sort();
    expect(decoders).toEqual([
        expect.stringMatching(/draco_decoder-.*\.wasm$/),
        expect.stringMatching(/draco_wasm_wrapper-.*\.js$/),
    ]);
});

//  drei's useGLTF brings three-stdlib's loader and decoders beside three's.
it("ships one glTF loader", () => {
    const moduleIds = readModuleIds();
    expect(moduleIds).toContainEqual(
        expect.stringMatching(/three[\\/]examples[\\/].*GLTFLoader\.js$/),
    );
    expect(
        moduleIds.filter((id) =>
            /three-stdlib[\\/].*(GLTFLoader|DRACOLoader|MeshoptDecoder)/.test(
                id,
            ),
        ),
    ).toEqual([]);
});

//  A sky is a megabyte and a half, and the example's scenes name none.
it("ships no sky its scenes do not name", () => {
    expect(
        Object.keys(bundle).filter((fileName) => /\.(hdr|exr)$/.test(fileName)),
    ).toEqual([]);
});

//  The levelled tree names external images and the scatter kit still
//  imports the stock GLB. Asset reuse requires identical file bytes, so
//  a source build emits the stock asset alongside the game's own files.
it("encodes the Example tree and keeps the stock scatter asset", () => {
    //  The copy the build keeps: Vite copies public/ outside the bundle, and
    //  the engine's plugin encodes its geometry, which the engine's own
    //  test reads back to the same.
    const publicTree = readFileSync(
        path.join(exampleFolder, "public/assets/tree-tall.glb"),
    );
    if (!builtTree) throw new Error("the build kept no tree-tall.glb");
    expect(builtTree.length).toBeLessThan(publicTree.length);
    const json = JSON.parse(
        builtTree.subarray(20, 20 + builtTree.readUInt32LE(12)).toString(),
    ) as { extensionsRequired?: string[] };
    expect(json.extensionsRequired).toContain("EXT_meshopt_compression");
    expect(
        Object.keys(bundle).filter((fileName) =>
            /^assets\/tree-tall-[^/]+\.glb$/.test(fileName),
        ),
    ).toHaveLength(findEngineCodeFolder() === "src" ? 1 : 0);
    const code = Object.values(bundle)
        .flatMap((output) => (output.type === "chunk" ? [output.code] : []))
        .join("\n");
    expect(code).toMatch(/[`"']assets\/tree-tall\.glb[`"']/);
});

it("validates with zod/mini", () => {
    const moduleIds = readModuleIds();
    expect(moduleIds).toContainEqual(
        expect.stringMatching(/[\\/]zod[\\/]v4[\\/]mini[\\/]/),
    );
});

it("keeps what a first frame draws without out of the initial load", () => {
    //  The pickup chime a coin plays is a file a view loads: bundled where
    //  the build reads the engine's source, and named by its URL on the
    //  asset site where the game installs the engine's build, which names
    //  every shared file so.
    if (findEngineCodeFolder() === "src")
        expect(Object.keys(bundle)).toContainEqual(
            expect.stringMatching(/^assets\/pickup-.*\.mp3$/),
        );
    else
        expect(
            Object.values(bundle)
                .flatMap((output) =>
                    output.type === "chunk" ? [output.code] : [],
                )
                .join("\n"),
        ).toMatch(/https:\/\/assets\.spawnite\.com\/assets\/[0-9a-f]{64}\.mp3/);
    const initialChunks = [...readFirstLoadFiles(bundle)].flatMap(
        (fileName) => {
            const output = bundle[fileName];
            return output.type === "chunk" ? [output] : [];
        },
    );
    //  A sound, which a view preloads as a file rather than as base64 here.
    expect(
        initialChunks
            .filter((chunk) => chunk.code.includes("data:audio/"))
            .map((chunk) => chunk.fileName),
    ).toEqual([]);
});
