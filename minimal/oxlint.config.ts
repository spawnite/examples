import { defineConfig } from "oxlint";
import * as presets from "@spawnite/engine/oxlint";

export default defineConfig({
    extends: [presets.localizedGame ?? presets.gameWarnings],
    categories: { correctness: "off" },
    ignorePatterns: ["dist"],
});
