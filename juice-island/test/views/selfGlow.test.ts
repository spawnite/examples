// @vitest-environment node
import { MeshStandardMaterial } from "three";
import type { Node } from "three/webgpu";
import { expect, it } from "vitest";
import { glowOwnColour, glowWhiteFaces } from "../../src/views/selfGlow";

//  A surface that glows a little of its own colour draws it through the
//  emissive node three copies onto the node material it draws it with.

type Slots = MeshStandardMaterial & { emissiveNode?: Node | null };

/** What the node graph under `root` reads: each node's type, a property's
 *  name, a constant's value and a math node's method. No GPU evaluates a
 *  node here, so the graph's parts stand for its output. */
function readGraph(root: Node | null | undefined) {
    const parts = new Set<string>();
    const seen = new Set<Node>();
    const walk = (node: Node) => {
        if (seen.has(node)) return;
        seen.add(node);
        const fields = node as Node & {
            name?: string;
            value?: unknown;
            method?: string;
            op?: string;
        };
        parts.add(node.type);
        if (fields.type === "PropertyNode" && fields.name)
            parts.add(`property ${fields.name}`);
        if (typeof fields.value === "number") parts.add(`${fields.value}`);
        if (fields.method) parts.add(`method ${fields.method}`);
        if (fields.op) parts.add(`op ${fields.op}`);
        for (const child of node.getChildren()) walk(child);
    };
    if (root) walk(root);
    return parts;
}

it("glows a share of a surface's own colour", () => {
    const material: Slots = new MeshStandardMaterial({ vertexColors: true });
    glowOwnColour(material, 0.45);
    //  The material's colour so far, vertex and copy colours in it.
    const graph = readGraph(material.emissiveNode);
    expect(graph).toContain("property DiffuseColor");
    expect(graph).toContain("0.45");
    expect(graph).toContain("op *");
    expect(graph).not.toContain("op +");
});

it("glows a share of the near-white faces' colour, and none where the surface has no vertex colours", () => {
    const sail: Slots = new MeshStandardMaterial({ vertexColors: true });
    glowWhiteFaces(sail, 0.9);
    const graph = readGraph(sail.emissiveNode);
    expect(graph).toContain("VertexColorNode");
    expect(graph).toContain("method smoothstep");
    expect(graph).toContain("0.9");
    expect(graph).toContain("op *");
    expect(graph).not.toContain("op +");
    const plain: Slots = new MeshStandardMaterial();
    glowWhiteFaces(plain, 0.9);
    expect(plain.emissiveNode ?? null).toBeNull();
});
