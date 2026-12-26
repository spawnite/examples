/// <reference types="vitest/config" />
import { existsSync, globSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { roomsContentPolicy, spawnite, wikiPages } from "@spawnite/engine/vite";
import { watchModels } from "@spawnite/bake";
import { devServer } from "@spawnite/dev-server/vite";

/** The option a plain run must give. */
interface RunOptions {
    /** Whether the run ends once its tests have, as `vitest run` does. */
    run?: boolean;
}

/** What Vitest's `parseCLI` read of a run, as far as a plain run needs. */
interface ParsedRun {
    /** The words that name test files. */
    filter: readonly string[];
    /** Each option given, by its name, with the words after a bare `--`. */
    options: RunOptions;
}

//  The options that pick no test: they say how a run goes or what it prints.
const plainOptions: ReadonlySet<string> = new Set([
    "allowOnly",
    "bail",
    "color",
    "hideSkippedTests",
    "hookTimeout",
    "maxWorkers",
    "outputFile",
    "reporter",
    "retry",
    "run",
    "silent",
    "testTimeout",
]);

/** Whether a run is `vitest run`, names no file and gives no option that may
 *  pick tests, such as a test's name or a changed source. Any other command
 *  may watch, where a key picks tests after the config is read. An option
 *  not listed above counts as one that may: a run called plain by mistake
 *  hides a test, and the other mistake only costs time. */
function isPlainRun({ filter, options }: ParsedRun): boolean {
    return (
        options.run === true &&
        filter.length === 0 &&
        Object.entries(options).every(([option, value]) =>
            //  The parser always answers `--`, empty where nothing follows it.
            option === "--"
                ? Array.isArray(value) && value.length === 0
                : plainOptions.has(option),
        )
    );
}

//  Only a Vitest run reads the tests, so the game starts and builds the same
//  without them.
const root = import.meta.dirname;

/** What the run leaves out: what Vitest does by default, such as an installed
 *  package's tests, and in a plain run the suite's slowest files. */
const leftOut: string[] = [];
if (process.env.VITEST) {
    const { configDefaults } = await import("vitest/config");
    const { parseCLI } = await import("vitest/node");
    leftOut.push(...configDefaults.exclude);
    //  Vitest's own parser, so a path an option takes names no file.
    const run = parseCLI(["vitest", ...process.argv.slice(2)], {
        allowUnknownOptions: true,
    });
    const slowList = resolve(root, "test/slow.json");
    const slow: string[] =
        isPlainRun(run) && existsSync(slowList)
            ? JSON.parse(readFileSync(slowList, "utf8"))
            : [];
    leftOut.push(...slow);
    if (slow.length > 0)
        console.log(
            "Left out: the " + slow.length + " slow files in test/slow.json. " +
                "npm test test/ runs every file. " +
                "To run one, name it, such as npm test " + slow[0] + ".",
        );
}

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
        exclude: leftOut,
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
