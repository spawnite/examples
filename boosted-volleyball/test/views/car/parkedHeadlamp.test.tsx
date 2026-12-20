// @vitest-environment node
import { create } from "@react-three/test-renderer";
import { Mesh, MeshBasicMaterial, NoColorSpace, Texture } from "three";
import { expect, it, vi } from "vitest";
import { ParkedHeadlamp } from "../../../src/views/car/ParkedHeadlamp";
import { lobbyLight } from "../../../src/views/light/lobbyLight";
import { readGlow } from "../../../src/views/effects/effectSprites";

vi.mock("../../../src/views/effects/effectSprites", () => {
    const glow = new Texture();
    return { readGlow: () => glow };
});

it("leaves the court's shared linear halo intact after showing the car", async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const renderer = await create(<ParkedHeadlamp />);
    try {
        expect(renderer.scene.children).toHaveLength(1);
        expect(readGlow().colorSpace).toBe(NoColorSpace);
        const bar = renderer.scene.children[0]?.instance;
        if (!(bar instanceof Mesh && bar.material instanceof MeshBasicMaterial))
            throw new Error("Expected the parked bar to carry a lamp.");
        expect(bar.material.color.toArray()).toEqual(lobbyLight.lamp.linear);
    } finally {
        await renderer.unmount();
        vi.unstubAllGlobals();
    }
});
