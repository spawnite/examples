// @vitest-environment node
import { useThree } from "@react-three/fiber";
import { act, create } from "@react-three/test-renderer";
import { useLayoutEffect } from "react";
import {
    useLookDistanceFog,
    WorldProvider,
    type LiveDistanceFog,
} from "@spawnite/engine";
import { it } from "@spawnite/engine/testing";
import { expect } from "vitest";
import type { Camera } from "three";
import { DeepFogView } from "../../src/deep/DeepFogView";

//  The Deep's fog view on a page: each frame it writes the live distance
//  fog and the play camera's far plane from one depth, and gives the
//  camera its own reach back when it unmounts.

const seen: { fog?: LiveDistanceFog; camera?: Camera } = {};

/** Stands the camera at `eye` and keeps the fog and camera the view writes. */
function Probe({ eye }: { eye: readonly [number, number, number] }) {
    const camera = useThree((state) => state.camera);
    seen.fog = useLookDistanceFog();
    seen.camera = camera;
    useLayoutEffect(() => {
        camera.position.set(...eye);
    }, [camera, eye]);
    return null;
}

it("closes the fog and the camera at one depth on the frame, and restores the reach on unmount", async ({
    createTestWorld,
}) => {
    const { world } = createTestWorld();
    let depth = 80;
    //  The held Depth 4 eye, in the dedicated Deep night's 80 m.
    const renderer = await create(
        <WorldProvider world={world}>
            <Probe eye={[788.74, 21.74, 788.1]} />
            <DeepFogView readDedicatedViewDepth={() => depth} />
        </WorldProvider>,
    );
    const { fog, camera } = seen;
    if (!fog || !camera || !("far" in camera)) throw new Error("no probe");
    const fullReach = camera.far;
    expect(fullReach).toBeGreaterThan(80);

    await act(async () => renderer.advanceFrames(1, 1 / 60));
    expect(fog.opacity).toBe(1);
    expect(fog.end).toBe(80);
    expect(camera.far).toBe(80);
    //  The scene moves the depth through the cycle with no render.
    depth = 95;
    await act(async () => renderer.advanceFrames(1, 1 / 60));
    expect(fog.end).toBe(95);
    expect(camera.far).toBe(95);

    await act(() => renderer.unmount());
    expect(fog.opacity).toBe(0);
    expect(camera.far).toBe(fullReach);
});
