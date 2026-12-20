import { defineConfig } from "oxlint";
import { gameWarnings } from "@spawnite/engine/oxlint";

export default defineConfig({
    extends: [gameWarnings],
    categories: { correctness: "off" },
    ignorePatterns: ["dist"],
});
