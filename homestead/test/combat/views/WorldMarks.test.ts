// @vitest-environment node
import { holdTestTempo } from "../tempo";
import { Color, DataTexture, InstancedBufferAttribute, Vector2 } from "three";
import { ViewportTextureNode, type Node } from "three/webgpu";
import { expect, it } from "vitest";
import { createMarkMaterial } from "../../../src/combat/views/WorldMarks";

holdTestTempo();

function createLookMaterial(isStaged: boolean) {
    const maps = {
        map: new DataTexture(new Uint8Array(4), 1, 1),
        normalMap: null,
        normalScale: new Vector2(1, 1),
        emissiveMap: null,
        emissive: new Color(0),
    };
    const perCard = () => new InstancedBufferAttribute(new Float32Array(1), 1);
    return createMarkMaterial(maps, perCard(), perCard(), isStaged);
}

/** The screen copies a material's nodes ask three for, one a render each. */
function readViewportNodes(roots: (Node | null)[], into: Set<Node>) {
    for (const root of roots)
        root?.traverse((node) => {
            if (node instanceof ViewportTextureNode) into.add(node);
        });
    return into;
}

it("copies the screen's colour and depth once a render however many looks draw", () => {
    const copies = new Set<Node>();
    for (const isStaged of [false, true, false, true]) {
        const material = createLookMaterial(isStaged);
        readViewportNodes(
            [
                material.maskNode,
                material.backdropNode,
                material.backdropAlphaNode,
            ],
            copies,
        );
    }
    expect(copies.size).toBe(2);
});
