// @vitest-environment node
import { act, create } from "@react-three/test-renderer";
import {
    coreGame,
    createGameWorld,
    ShadingLightPool,
    WorldProvider,
} from "@spawnite/engine";
import { PointLight as ThreePointLight, type Object3D } from "three";
import { afterAll, expect, it } from "vitest";
import { LanternLights } from "../../src/views/LanternLights";

//  The lanterns' lights stand in the pool by day, dark, so the loading
//  screen compiles the pool's loop into every lit program and the first
//  dusk links none in play. A world with no day clock reads as day.

const world = createGameWorld(coreGame);
afterAll(() => world.destroy());

function findPoolLights(scene: Object3D) {
    const lights: ThreePointLight[] = [];
    scene.traverse((object) => {
        if (object instanceof ThreePointLight && object.visible)
            lights.push(object);
    });
    return lights;
}

it("stands the pool's lights by day, dark", async () => {
    const renderer = await create(
        <WorldProvider world={world}>
            <ShadingLightPool />
            <LanternLights lanterns={[{ position: [0, 0, 0] }]} />
        </WorldProvider>,
    );
    await act(async () => renderer.advanceFrames(2, 1 / 60));
    const lights = findPoolLights(renderer.scene.instance);
    expect(lights.length).toBeGreaterThan(0);
    expect(lights.every((light) => light.intensity === 0)).toBe(true);
    await renderer.unmount();
});
