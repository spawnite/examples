// @vitest-environment node
import { expect, it } from "vitest";
import { MeshBasicMaterial, MeshStandardMaterial, type Material } from "three";
import type { Node } from "three/webgpu";
import {
    createFadingTwin,
    fadeLooks,
    readFadeLookKey,
} from "../../src/home/fadeLook";

it("reads the sweep's look from the address, and the chosen one for any other", () => {
    expect(readFadeLookKey("?homeFade=smoulder")).toBe("smoulder");
    expect(readFadeLookKey("?homeFade=death")).toBe("death");
    expect(readFadeLookKey("")).toBe("embers");
    expect(readFadeLookKey("?homeFade=ash")).toBe("embers");
    //  A name every object inherits is no look.
    for (const inherited of ["constructor", "toString", "__proto__"])
        expect(readFadeLookKey(`?homeFade=${inherited}`)).toBe("embers");
});

//  The renderer reads a material's own emissive colour wherever a node of
//  the graph asks for it: a material with none, as the kiln flame's basic
//  one, threw in the warm-up's compile.
function readsOwnEmissive(material: Material) {
    const twin = createFadingTwin(material, fadeLooks.embers) as unknown as {
        emissiveNode: Node;
    };
    let reads = false;
    twin.emissiveNode.traverse((node) => {
        const read = node as Node & { scope?: string };
        if (
            (read.constructor as { type?: string }).type === "MaterialNode" &&
            read.scope === "emissive"
        )
            reads = true;
    });
    return reads;
}

it("glows a twin of a material with no emissive colour from none, and a lit one from its own", () => {
    expect(readsOwnEmissive(new MeshBasicMaterial())).toBe(false);
    expect(readsOwnEmissive(new MeshStandardMaterial())).toBe(true);
});

it("keeps every node slot and the uniforms a material holds as its own on its fading twin", () => {
    const colorNode = { isNode: true, tag: "home-paint-color" };
    //  Slots a paint may set that no list of names would think of.
    const castShadowNode = { isNode: true, tag: "cast-shadow" };
    const ownSlotNode = { isNode: true, tag: "own-slot" };
    const uniforms = { homePaintAtlases: { value: ["shakes"] } };
    const source = Object.assign(new MeshStandardMaterial(), {
        colorNode,
        castShadowNode,
        ownSlotNode,
        uniforms,
        alphaTest: 0.5,
    });
    const twin = createFadingTwin(source, fadeLooks.embers) as unknown as {
        colorNode?: unknown;
        castShadowNode?: unknown;
        ownSlotNode?: unknown;
        uniforms?: unknown;
        alphaTest: number;
    };
    expect(twin.colorNode).toBe(colorNode);
    expect(twin.castShadowNode).toBe(castShadowNode);
    expect(twin.ownSlotNode).toBe(ownSlotNode);
    expect(twin.uniforms).toBe(uniforms);
    expect(twin.alphaTest).toBe(0.5);
});
