// @vitest-environment node
import { create } from "@react-three/test-renderer";
import type { ReactNode } from "react";
import type { Material, Mesh } from "three";
import { expect, it, vi } from "vitest";
import { Debris, DebrisKind } from "../../../src/kits/diorama-village";

//  The weed's view alone: its standing cards draw nothing here, so the
//  meshes left are the cards that fly as it is pulled.
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    Entity: ({ children }: { children?: ReactNode }) => children,
    Views: ({ children }: { children: ReactNode }) => children,
    Interact: () => null,
    InteractPrompt: () => null,
    useBehaviour: () => true,
    useEntity: () => ({}),
    useTrait: () => ({ cleared: false, hole: false }),
    useParticles: () => ({ spawn: vi.fn() }),
    useViewWriter: () => ({}),
    usePixelTexture: () => ({ map: null }),
}));
vi.mock(
    "../../../src/kits/diorama-village/objects/beds",
    async (importOriginal) => ({
        ...(await importOriginal<object>()),
        BedCards: () => null,
    }),
);

it("pulls a weed whose flying cards write no depth, so none shows the farmer pale", async () => {
    const view = await create(
        <Debris kind={DebrisKind.Weed} position={[0, 0, 0]} />,
    );

    const cards = view.scene
        .findAllByType("Mesh")
        .map((mesh) => (mesh.instance as Mesh).material as Material);
    //  The pulled weed and its seven tufts.
    expect(cards).toHaveLength(8);
    //  The silhouette reads the scene's depth, so a card that wrote it
    //  would show the farmer pale as it passed.
    for (const card of cards) {
        expect(card.depthWrite).toBe(false);
        expect(card.transparent).toBe(true);
    }
    await view.unmount();
});
