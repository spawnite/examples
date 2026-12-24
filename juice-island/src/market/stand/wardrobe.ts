import { BufferGeometry, Color, SkinnedMesh, type Object3D } from "three";

const looks = 3;

// The shoppers' files paint shirt, hem and hair on the corners of one mesh.
// Each entry is a file's own paint, then what the later looks wear instead.
const paints: Record<string, readonly (readonly [Color, ...string[]])[]> = {
    "beachgoer-a": [
        [new Color(1, 0.19, 0.11), "#a874e0", "#ffd84a"],
        [new Color(0.02, 0.45, 0.39), "#fff3dc", "#d8456f"],
        [new Color(0.79, 0.54, 0.19), "#8a3b1c", "#3a2418"],
    ],
    "beachgoer-b": [
        [new Color(1, 0.62, 0.05), "#58cf9d", "#f0583f"],
        [new Color(0.86, 0.78, 0.58), "#31456e", "#a9d4e6"],
    ],
    "beachgoer-c": [
        [new Color(0.89, 0.21, 0.42), "#fff0cf", "#1fa3a0"],
        [new Color(0.9, 0.88, 0.82), "#ef6a4c", "#d9b778"],
        [new Color(0.04, 0.02, 0.01), "#7a3c1e", "#c98a3a"],
    ],
};

const wardrobe = new WeakMap<BufferGeometry, Map<number, BufferGeometry>>();

function isPaint(a: Color, b: Color) {
    return (
        Math.max(
            Math.abs(a.r - b.r),
            Math.abs(a.g - b.g),
            Math.abs(a.b - b.b),
        ) < 0.008
    );
}

/** The body in another look's colours. It shares every other corner
 *  attribute with the file's, and one copy serves every shopper in it. */
function repaint(body: BufferGeometry, outfit: string, look: number) {
    const made = wardrobe.get(body) ?? new Map<number, BufferGeometry>();
    wardrobe.set(body, made);
    const kept = made.get(look);
    if (kept) return kept;
    const dressed = new BufferGeometry();
    dressed.setIndex(body.index);
    for (const [name, attribute] of Object.entries(body.attributes))
        dressed.setAttribute(name, attribute);
    for (const { start, count, materialIndex } of body.groups)
        dressed.addGroup(start, count, materialIndex);
    const colours = body.getAttribute("color").clone();
    const swaps = paints[outfit].map(
        ([from, ...worn]) => [from, new Color(worn[look - 1])] as const,
    );
    const corner = new Color();
    for (let index = 0; index < colours.count; index++) {
        corner.fromBufferAttribute(colours, index);
        const swap = swaps.find(([from]) => isPaint(corner, from));
        if (swap) colours.setXYZ(index, swap[1].r, swap[1].g, swap[1].b);
    }
    dressed.setAttribute("color", colours);
    made.set(look, dressed);
    return dressed;
}

/** Shoppers come in three bodies. Each round of three wears the next look,
 *  so nine pass before one repeats. */
export function dress(body: Object3D, outfit: string, number: number) {
    const look = Math.floor(number / 3) % looks;
    if (!look || !(outfit in paints)) return;
    body.traverse((part) => {
        if (part instanceof SkinnedMesh && part.geometry.hasAttribute("color"))
            part.geometry = repaint(part.geometry, outfit, look);
    });
}
