/// <reference types="vitest/config" />
import { existsSync, globSync, readFileSync } from "node:fs";
import { relative, resolve } from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { roomsContentPolicy, spawnite, wikiPages } from "@spawnite/engine/vite";
import { watchModels } from "@spawnite/bake";
import { devServer } from "@spawnite/dev-server/vite";

//  Only a Vitest run reads the tests, so the game starts and builds the same
//  without them.
const root = import.meta.dirname;
const tests = process.env.VITEST
    ? globSync("test/**/*.test.{ts,tsx}", { cwd: root }).map((file) =>
          file.replaceAll("\\", "/"),
      )
    : [];
/** The test files whose text the pattern matches. */
const findTests = (pattern: RegExp) =>
    tests.filter((file) =>
        pattern.test(readFileSync(resolve(root, file), "utf8")),
    );
//  A file that swaps a module or resets them all needs modules of its own.
const isolated = findTests(
    /\bvi\.(?:mock|doMock|hoisted|resetModules)\(|\b\w+\s*\.\s*(?:override|scoped)\(/,
);
const node = findTests(/@vitest-environment\s+node/).filter(
    (file) => !isolated.includes(file),
);

//  A plain run leaves out the suite's slowest files. A run that names a
//  file or a folder under test/ runs all it names.
const slowList = resolve(root, "test/slow.json");
const slow: string[] =
    process.env.VITEST && existsSync(slowList)
        ? JSON.parse(readFileSync(slowList, "utf8"))
        : [];
const isPlain = !process.argv
    .slice(2)
    .map((word) => relative(root, resolve(root, word)))
    .some((path) => /^test([\\/]|$)/.test(path));
if (isPlain && slow.length > 0)
    console.log(
        "Left out: the " + slow.length + " slow files in test/slow.json. " +
            "npm test test/ runs every file. " +
            "To run one, name it, such as npm test " + slow[0] + ".",
    );

export default defineConfig({
    //  Relative, so one build serves at the site's root or under a path.
    base: "./",
    plugins: [
        react(),
        tailwindcss(),
        spawnite(),
        watchModels(),
        wikiPages(),
        roomsContentPolicy(process.env.ROOMS_DOMAIN),
        devServer(),
    ],
    //  Inline workers can use top-level await and carry their code in one blob.
    worker: {
        format: "es",
        rolldownOptions: { output: { codeSplitting: false } },
    },
    test: {
        globals: true,
        environment: "jsdom",
        setupFiles: ["@spawnite/testing/setup", "test/setup.ts"],
        //  In order, so the game's own setup runs after the shared one.
        sequence: { setupFiles: "list" },
        exclude: isPlain ? slow : [],
        //  A worker loads the game once for all the files it runs, rather
        //  than for each. So a test undoes what it changes and destroys what
        //  it makes. A worker keeps what it loaded only within one project
        //  and one environment, so each environment has a project.
        projects: [
            { extends: true, test: { name: "isolated", include: isolated } },
            {
                extends: true,
                test: {
                    name: "node",
                    include: node,
                    isolate: false,
                    //  Node cannot fetch the models an import preloads, and
                    //  they would hold up the next file's first frame.
                    setupFiles: ["./test/collectionPreloads.ts"],
                },
            },
            {
                extends: true,
                test: {
                    name: "page",
                    include: ["test/**/*.test.{ts,tsx}"],
                    exclude: [...isolated, ...node],
                    isolate: false,
                },
            },
        ],
        //  A test that mounts the game's scene takes seconds alone, and ran
        //  past Vitest's 5 s default on a busy machine.
        testTimeout: 30_000,
        //  Through Vite rather than Node: Node cannot load the stylesheets
        //  the devtools' bundle imports, and a test's mock of drei reaches
        //  the engine's own model loads only through Vite. The room's
        //  testing entry imports the engine, so it goes the same way, and a
        //  network test runs on the game's one engine.
        server: {
            deps: {
                inline: ["@spawnite/devtools", "@spawnite/engine", "@spawnite/room"],
            },
        },
    },
});
