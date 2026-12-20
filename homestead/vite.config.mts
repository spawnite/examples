/// <reference types="vitest/config" />
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { roomsContentPolicy, spawnite, wikiPages } from "@spawnite/engine/vite";
import { watchModels } from "@spawnite/bake";
import { devServer } from "@spawnite/dev-server/vite";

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
        include: ["test/**/*.test.{ts,tsx}"],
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
