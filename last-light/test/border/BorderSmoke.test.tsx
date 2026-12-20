// @vitest-environment node
import { useFrame, useThree } from "@react-three/fiber";
import { act, create } from "@react-three/test-renderer";
import { useLayoutEffect } from "react";
import {
    useLookDistanceFog,
    WorldProvider,
    type WorldProviderProps,
    type LiveDistanceFog,
} from "@spawnite/engine";
import { it } from "@spawnite/engine/testing";
import { afterAll, expect, vi } from "vitest";
import { Color, type Camera, type Mesh, type MeshBasicMaterial } from "three";
import { BorderSmoke, type SmokeColors } from "../../src/border/BorderSmoke";
import {
    createHeldStep,
    listBorderStepStarts,
} from "../../src/border/darkSteps";
import { gameValley } from "../../src/lantern/valley";
import { DeepFogView, deepDistanceFog } from "../../src/deep/DeepFogView";

//  The border's smoke shell on a page, mounted before the Deep's fog view as
//  the scene mounts them, in colours of the test's own. The rig seeds the
//  live fog from the look at the start of each frame, so the shell reads
//  the closing fog only once the fog view has written it that frame.

vi.hoisted(() => {
    vi.stubEnv("SCENE_GAME_MAP", "valley");
});
afterAll(() => {
    vi.unstubAllEnvs();
});

type Shell = Mesh<never, MeshBasicMaterial>;
const seen: {
    fog?: LiveDistanceFog;
    camera?: Camera;
    scene?: Shell["parent"];
} = {};

/** Stands the camera at `out` metres from the Pine on the held eye's
 *  bearing, and seeds the fog from the look each frame before the game's
 *  frame, as the daylight rig does. */
function Probe({ out }: { out: number }) {
    const camera = useThree((state) => state.camera);
    seen.scene = useThree((state) => state.scene);
    const fog = useLookDistanceFog();
    seen.fog = fog;
    seen.camera = camera;
    useLayoutEffect(() => {
        camera.position.set(out / Math.SQRT2, 20, out / Math.SQRT2);
    }, [camera, out]);
    useFrame(() => {
        fog.opacity = deepDistanceFog.opacity ?? 1;
        fog.color.set(deepDistanceFog.color);
    }, -1);
    return null;
}

const colors: SmokeColors = {
    day: { air: new Color("#3a3029"), dark: new Color("#0d0b09") },
    night: { air: new Color("#1d1814"), dark: new Color("#050404") },
};
const held = createHeldStep(listBorderStepStarts(gameValley), gameValley.pine);

const readShell = (name: string) => {
    if (!seen.scene) throw new Error("no scene");
    const shell = seen.scene.getObjectByName(name) as Shell | undefined;
    if (!shell) throw new Error("no " + name);
    return shell;
};

async function openAt(out: number, world: WorldProviderProps["world"]) {
    const renderer = await create(
        <WorldProvider world={world}>
            <Probe out={out} />
            <BorderSmoke held={held} colors={colors} />
            <DeepFogView readDedicatedViewDepth={() => 80} />
        </WorldProvider>,
    );
    await act(async () => renderer.advanceFrames(2, 1 / 60));
    return renderer;
}

const hex = (color: Color) => color.getHexString();

it("draws the veil in the closing fog's colour on the frame the fog closes", async ({
    createTestWorld,
}) => {
    const renderer = await openAt(1_120, createTestWorld().world);
    const veil = readShell("border-smoke-veil");
    expect(veil.visible).toBe(true);
    expect(seen.fog?.opacity).toBe(1);
    expect(hex(veil.material.color)).toBe(hex(seen.fog!.color));
    await act(() => renderer.unmount());
});

it("turns the wall from the closing fog's colour to the smoke's across the handover past where the smoke is whole", async ({
    createTestWorld,
}) => {
    const past = await openAt(1_138, createTestWorld().world);
    const smoke = readShell("border-smoke").material.color.clone();
    expect(seen.fog?.opacity).toBe(0);
    await act(() => past.unmount());

    const handover = await openAt(1_134, createTestWorld().world);
    const wall = readShell("border-smoke");
    const fog = seen.fog!;
    expect(wall.visible).toBe(true);
    expect(fog.opacity).toBeGreaterThan(0);
    expect(fog.opacity).toBeLessThan(1);
    const expected = smoke.clone().lerp(fog.color, fog.opacity);
    for (const channel of ["r", "g", "b"] as const)
        expect(wall.material.color[channel]).toBeCloseTo(expected[channel], 4);
    await act(() => handover.unmount());
});
