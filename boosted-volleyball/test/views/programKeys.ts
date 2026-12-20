import type { Material, Object3D } from "three";
import { type Node, NodeFrame, UniformNode } from "three/webgpu";

/** Each node slot a material's program keys by, with its node's key, as
 *  the engine's program key reads them: two materials with equal lists
 *  build one program between them. */
export function readNodeSlots(material: Material): string[] {
    const fields = material as unknown as Record<string, unknown>;
    return Object.getOwnPropertyNames(material).flatMap((slot) => {
        const node = fields[slot] as Node | null | undefined;
        if (slot.startsWith("_") || node?.isNode !== true) return [];
        return [`${slot} ${node.getCacheKey(true)}`];
    });
}

/** The value each uniform under `node` takes as `object` draws, with its
 *  own material or with `drawnWith` where a pass draws it with another,
 *  as the renderer updates them for each draw, each once, in the order
 *  the graph first reaches it: a colour as its hex, a vector as its
 *  parts, a number as it is. */
export function readDrawnUniforms(
    node: Node | null | undefined,
    object: Object3D & { material?: unknown },
    drawnWith?: Material,
) {
    const frame = new NodeFrame();
    frame.object = object;
    frame.material = drawnWith ?? (object.material as Material);
    const values: unknown[] = [];
    const read = new Set<Node>();
    node?.traverse((part) => {
        //  A texture node is a uniform too, of the map it samples. A graph
        //  may reach one uniform by several paths: it is read once.
        if (!(part instanceof UniformNode) || "isTextureNode" in part) return;
        if (read.has(part)) return;
        read.add(part);
        frame.updateNode(part);
        const value: unknown = part.value;
        values.push(
            value && typeof value === "object" && "getHex" in value
                ? (value as { getHex(): number }).getHex()
                : value && typeof value === "object" && "toArray" in value
                  ? (value as { toArray(): number[] }).toArray()
                  : value,
        );
    });
    return values;
}
