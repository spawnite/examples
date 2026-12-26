// @vitest-environment node
import { act, create } from "@react-three/test-renderer";
import { definePixelTexture } from "@spawnite/engine";
import type { Material, Mesh } from "three";
import { expect, it, vi } from "vitest";
import {
    launchPickup,
    Pickups,
    usePickups,
} from "../../../src/kits/diorama-village";

//  The kit's own copy: the diorama's test of its copy reads none of this one.
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    useCharacter: () => undefined,
    readTrait: () => undefined,
    usePixelTexture: () => ({ map: null }),
}));
vi.mock("../../../src/kits/diorama-village/oneShots", () => ({
    useOneShots: () => [() => undefined, null],
}));

it("writes no depth, so a card flying past the character never hides it", async () => {
    const view = await create(<Pickups />);
    act(() => {
        launchPickup(
            {
                name: "stone",
                texture: definePixelTexture({
                    name: "stone",
                    width: 1,
                    height: 1,
                    paint: () => undefined,
                }),
                size: 0.3,
                popSound: "pop",
                landSound: "land",
            },
            { from: [0, 0, 0], to: [5, 0, 0] },
        );
    });
    await act(() => view.advanceFrames(1, 0.016));
    await act(() => view.advanceFrames(1, 0.1));

    const [card] = view.scene.findAllByType("Mesh");
    const material = (card.instance as Mesh).material as Material;
    //  The silhouette reads the scene's depth, so a card that wrote it
    //  would show the farmer pale through it.
    expect(material.depthWrite).toBe(false);
    expect(material.transparent).toBe(true);
    await view.unmount();
    usePickups.setState({ flights: [], run: null });
});
