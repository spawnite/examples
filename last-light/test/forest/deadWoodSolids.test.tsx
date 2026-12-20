// @vitest-environment node
import { Vector3 } from "three";
import { expect, it, onTestFinished } from "vitest";
import {
    castRay,
    createGameWorld,
    InstancedModel,
    Landscape,
    mountHeadlessScene,
    registerMap,
    stepSeconds,
    type MountedScene,
} from "@spawnite/engine";
import { terrainMap } from "@spawnite/schema";
import valley from "../../src/maps/valley.json";
import { game } from "../../src/game";
import "../../src/models";

// The fallen log uses the same solid as a map prop and a batch copy.
const logFile = "assets/forest/log-fallen.glb";
/** The log's cross-section's middle along its file's z. */
const logMiddle = -0.007;

/** A flat field with the log as a map's prop at x -6, along x. */
function registerField() {
    onTestFinished(
        registerMap("dead-wood-solids", {
            ...terrainMap,
            size: 48,
            hills: { ...terrainMap.hills, amplitude: 0 },
            regions: {},
            paths: {},
            props: {
                log: { model: logFile, position: [-6, 0], yaw: 0, scale: 1 },
            },
            scatter: Object.fromEntries(
                Object.keys(terrainMap.scatter).map((kind) => [kind, 0]),
            ),
            materials: valley.materials,
            ground: valley.ground,
        }),
    );
}

async function withField(run: (scene: MountedScene) => void) {
    registerField();
    const scene = await mountHeadlessScene(
        () => (
            <Landscape map="dead-wood-solids">
                <InstancedModel
                    model={logFile}
                    instances={[{ position: [6, 0, 0] }]}
                />
            </Landscape>
        ),
        createGameWorld(game),
    );
    try {
        stepSeconds(scene, 1);
        run(scene);
    } finally {
        await scene.unmount();
        scene.world.destroy();
    }
}

const down = new Vector3(0, -1, 0);

/** The height a ray straight down at `x`, `z` meets first. */
function readTop(scene: MountedScene, x: number, z: number) {
    const hit = castRay(scene.world, {
        from: new Vector3(x, 5, z),
        direction: down,
        maxDistance: 10,
    });
    return hit ? 5 - hit.distance : -Infinity;
}

it("stands the log's prism under the crown and the sides, a map's log and the forest's alike", async () => {
    await withField((scene) => {
        for (const x of [-6, 6]) {
            const ground = readTop(scene, x, 3);
            //  The flat crown, 0.18 m across.
            expect(readTop(scene, x, logMiddle) - ground).toBeCloseTo(0.37, 2);
            expect(readTop(scene, x, logMiddle + 0.08) - ground).toBeCloseTo(
                0.37,
                2,
            );
            //  The sides, 59 degrees from the crown's edge to the widest:
            //  0.24 m up 0.17 m from the middle, on the mean of both, as a
            //  map's yaw of 0 turns its log end for end.
            const sides =
                (readTop(scene, x, logMiddle + 0.17) +
                    readTop(scene, x, logMiddle - 0.17)) /
                2;
            expect(sides - ground).toBeCloseTo(0.2385, 2);
        }
    });
}, 60_000);
