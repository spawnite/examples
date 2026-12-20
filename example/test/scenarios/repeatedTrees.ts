import {
    defineScenario,
    GraphicsBackend,
    QualityLevel,
    ScenarioDrive,
} from "@spawnite/engine";

/** The lobby's trees from the player's starting camera. */
export const repeatedTrees = defineScenario({
    scene: "lobby",
    drive: ScenarioDrive.Still,
    level: QualityLevel.Medium,
    backend: GraphicsBackend.WebGPU,
    viewport: { width: 1280, height: 720 },
});
