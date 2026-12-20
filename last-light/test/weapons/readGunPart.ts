import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { NodeIO } from "@gltf-transform/core";
import { Box3, Matrix4, Vector3 } from "three";
import type { GunModelPart } from "../../src/weapons/gunModels";

//  A gun's parts read from their files as the engine stands them, turned
//  half round with their lowest point lifted to the floor, then moved to
//  the part's pivot in the gun's axes, for the guns' model tests.

/** A piece of a part the bake drew in one material: the material it had,
 *  its triangles, in one stretch of the file's primitive, in the order the
 *  record lists them, and its bounds in the file's axes. */
export interface GunPiece {
    material: string;
    triangles: number;
    min: [number, number, number];
    max: [number, number, number];
}

/** The pieces `models/gun_bake.py` recorded for `model`, a part it drew
 *  in one material, or none for a part that keeps its materials. */
export function readPieces(model: string): GunPiece[] | undefined {
    const file = join(import.meta.dirname, `pieces/${model}.json`);
    return existsSync(file)
        ? (JSON.parse(readFileSync(file, "utf8")) as GunPiece[])
        : undefined;
}

/** Each vertex of `part`'s file in the gun's axes, by its material, at
 *  its morph target `target` where one is named, and its triangles as
 *  indices into them. A part drawn in one material names each vertex by
 *  its piece's old material, as `readPieces` records it. */
export async function readPart(part: GunModelPart, target?: number) {
    const pieces = readPieces(part.model);
    const file = join(
        import.meta.dirname,
        `../../public/assets/${part.model}.glb`,
    );
    const document = await new NodeIO().read(file);
    const points: { material: string; at: Vector3 }[] = [];
    const triangles: [number, number, number][] = [];
    for (const node of document.getRoot().listNodes()) {
        const mesh = node.getMesh();
        if (!mesh) continue;
        const world = new Matrix4().fromArray(node.getWorldMatrix());
        for (const primitive of mesh.listPrimitives()) {
            const positions = primitive.getAttribute("POSITION")!.getArray()!;
            //  A glTF morph target holds each vertex's move from the base.
            const moves =
                target === undefined
                    ? null
                    : primitive
                          .listTargets()
                          [target].getAttribute("POSITION")!
                          .getArray()!;
            const material = primitive.getMaterial()?.getName() ?? "";
            const first = points.length;
            //  A primitive with no indices lists its triangles' corners in
            //  order.
            const count = positions.length / 3;
            const indices =
                primitive.getIndices()?.getArray() ??
                Array.from({ length: count }, (_, index) => index);
            for (let index = 0; index < indices.length; index += 3)
                triangles.push([
                    first + indices[index],
                    first + indices[index + 1],
                    first + indices[index + 2],
                ]);
            for (let index = 0; index < positions.length; index += 3) {
                const at = new Vector3().fromArray(positions, index);
                if (moves) at.add(new Vector3().fromArray(moves, index));
                points.push({ material, at: at.applyMatrix4(world) });
            }
            if (pieces && /-(finish|baked)$/.test(material)) {
                //  Each piece's stretch of triangles names its corners.
                let triangle = 0;
                for (const piece of pieces)
                    for (let k = 0; k < piece.triangles; k++, triangle++)
                        for (let corner = 0; corner < 3; corner++)
                            points[
                                first + indices[triangle * 3 + corner]
                            ].material = piece.material;
            }
        }
    }
    //  The engine turns a model half round, its front from the file's +z to
    //  -z, and lifts it onto its lowest point; the view lowers it by the
    //  same, so its origin stands on the part's pivot.
    for (const { at } of points)
        at.applyAxisAngle(new Vector3(0, 1, 0), Math.PI).add(
            new Vector3(...part.at),
        );
    return Object.assign(points, { triangles });
}

/** The box round where `material`'s triangles cross the plane at `value`
 *  along `axis`: the surface's own slice, not its vertices near it. With
 *  `region`, each crossing segment is clipped to that box first, so a
 *  segment that passes through it with both ends outside still counts. */
export function sliceOf(
    part: Awaited<ReturnType<typeof readPart>>,
    material: string,
    axis: "x" | "y" | "z",
    value: number,
    region?: Box3,
) {
    const box = new Box3();
    for (const corners of part.triangles) {
        if (part[corners[0]].material !== material) continue;
        const crossings: Vector3[] = [];
        for (const [from, to] of [
            [0, 1],
            [1, 2],
            [2, 0],
        ]) {
            const a = part[corners[from]].at;
            const b = part[corners[to]].at;
            if ((a[axis] - value) * (b[axis] - value) > 0) continue;
            if (a[axis] === b[axis]) continue;
            const share = (value - a[axis]) / (b[axis] - a[axis]);
            crossings.push(a.clone().lerp(b, share));
        }
        if (crossings.length === 0) continue;
        //  The segment's two ends, the crossings farthest apart, since a
        //  corner on the plane crosses twice.
        let [start, end] = [crossings[0], crossings.at(-1)!];
        for (const a of crossings)
            for (const b of crossings)
                if (a.distanceTo(b) > start.distanceTo(end))
                    [start, end] = [a, b];
        const clipped = region ? clipSegment(start, end, region) : [start, end];
        for (const at of clipped ?? []) box.expandByPoint(at);
    }
    return box;
}

/** The part of the segment from `start` to `end` inside `region`, as its
 *  two ends, or null where it misses: clipped axis by axis. */
function clipSegment(start: Vector3, end: Vector3, region: Box3) {
    let [low, high] = [0, 1];
    for (const axis of ["x", "y", "z"] as const) {
        const from = start[axis];
        const way = end[axis] - from;
        const [min, max] = [region.min[axis], region.max[axis]];
        if (way === 0) {
            if (from < min || from > max) return null;
            continue;
        }
        const [a, b] = [(min - from) / way, (max - from) / way];
        low = Math.max(low, Math.min(a, b));
        high = Math.min(high, Math.max(a, b));
        if (low > high) return null;
    }
    return [start.clone().lerp(end, low), start.clone().lerp(end, high)];
}

/** A box no wider than `bounds` gives along each of its axes, and
 *  unbounded along the rest, for a slice's region. */
export function regionOf(bounds: {
    x?: [number, number];
    y?: [number, number];
    z?: [number, number];
}) {
    const box = new Box3(
        new Vector3(-Infinity, -Infinity, -Infinity),
        new Vector3(Infinity, Infinity, Infinity),
    );
    for (const axis of ["x", "y", "z"] as const) {
        const range = bounds[axis];
        if (!range) continue;
        box.min[axis] = range[0];
        box.max[axis] = range[1];
    }
    return box;
}

/** The box round `points` of `material`. */
export function boundsOf(
    points: { material: string; at: Vector3 }[],
    material: string,
    near?: (at: Vector3) => boolean,
) {
    const box = new Box3();
    for (const point of points)
        if (point.material === material && (!near || near(point.at)))
            box.expandByPoint(point.at);
    return box;
}
