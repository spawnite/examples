// @vitest-environment node
import { act, create } from "@react-three/test-renderer";
import { useState } from "react";
import type { Object3D } from "three";
import { expect, vi } from "vitest";
import { WorldProvider } from "@spawnite/engine";
import { it } from "@spawnite/engine/testing";
import { LampLight } from "../../src/lantern/LampLight";

//  The lamps write themselves inside whatever scene stands them: the world's
//  first lamp mounts the one writer, and the writer moves to another lamp
//  when that one goes. Mounted from the plugin's view, outside the scene,
//  the writer threw on the game's page, and no scene's lamp was written.

//  A lamp's light stands as a group that keeps its ref, so the test reads
//  what the writer wrote on it.
vi.mock("@spawnite/engine", async (importOriginal) => {
    const { createElement } = await import("react");
    const engine = await importOriginal<typeof import("@spawnite/engine")>();
    return {
        ...engine,
        PointLight: ({ ref, name }: { ref?: unknown; name?: string }) =>
            createElement("group", { ref, name }),
    };
});

/** The light named `name` in `scene`, as the writer left it. */
function readLamp(scene: Object3D, name: string) {
    const light = scene.getObjectByName(name);
    return (
        light && {
            visible: light.visible,
            intensity: (light as Object3D & { intensity?: number }).intensity,
        }
    );
}

it("writes a lamp a scene stands alone, and goes on writing when the lamp that drove the writer goes", async ({
    createTestWorld,
}) => {
    const { world } = createTestWorld();
    const lamps: { set?: (names: string[]) => void } = {};
    function Lamps() {
        const [names, setNames] = useState(["first", "second"]);
        lamps.set = setNames;
        return names.map((name) => (
            <LampLight key={name} name={name} intensity={6} distance={4} />
        ));
    }
    const page = await create(
        <WorldProvider world={world}>
            <Lamps />
        </WorldProvider>,
    );
    await act(async () => page.advanceFrames(2, 0.1));
    //  A world with no night clock reads the night's whole share.
    expect(readLamp(page.scene.instance, "first")).toEqual({
        visible: true,
        intensity: 6,
    });
    expect(readLamp(page.scene.instance, "second")).toEqual({
        visible: true,
        intensity: 6,
    });

    //  The first lamp, which mounted the writer, goes, and a third comes.
    await act(async () => lamps.set?.(["second", "third"]));
    await act(async () => page.advanceFrames(2, 0.1));
    expect(readLamp(page.scene.instance, "first")).toBeUndefined();
    expect(readLamp(page.scene.instance, "third")).toEqual({
        visible: true,
        intensity: 6,
    });
    await page.unmount();
});
