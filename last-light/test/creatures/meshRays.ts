import { readFile } from "node:fs/promises";
import { type SkinnedMesh } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { type CreatureFile } from "../../src/creatures/kinds";
import { bakeShade, type ShadeBake } from "../../src/creatures/shadeBake";

//  Rays against a creature's whole drawn mesh, posed at a row of its bake,
//  each triangle marked as its skull, its antlers or the rest of its body:
//  what a shot at the creature on screen strikes first.

/** The part of the drawn mesh a triangle belongs to. */
export enum MeshPart {
    Body = 0,
    Skull = 1,
    Antler = 2,
}

/** A creature's core mesh with its skinning and each triangle's part. */
export interface RayMesh {
    bake: ShadeBake;
    scale: number;
    bind: Float32Array;
    bones: Uint16Array;
    weights: Float32Array;
    index: Uint32Array;
    parts: Uint8Array;
    /** Each vertex's part, and the skeleton's bone names and head bone. */
    vertexParts: Uint8Array;
    boneNames: string[];
    headBone: number;
}

/** Loads `file`'s core mesh. A vertex the `Head` bone and those under it
 *  weigh at half or more is its skull's, or its antlers' where `isAntler`
 *  holds of its bind place; a triangle takes the part two of its corners
 *  share, its body's otherwise. */
export async function loadRayMesh(
    file: CreatureFile,
    isAntler: (bind: { x: number; y: number; z: number }) => boolean,
): Promise<RayMesh> {
    const bytes = await readFile(
        new URL(`../../public/${file.file}`, import.meta.url),
    );
    const model = await new GLTFLoader().parseAsync(
        bytes.buffer.slice(
            bytes.byteOffset,
            bytes.byteOffset + bytes.byteLength,
        ),
        "",
    );
    const bake = bakeShade(model.scene, model.animations, file);
    let core: SkinnedMesh | undefined;
    model.scene.traverse((each) => {
        if (each.name === `${file.prefix}Core`) core = each as SkinnedMesh;
    });
    if (!core) throw new Error(`${file.file} has no ${file.prefix}Core.`);
    const { bones } = core.skeleton;
    const headBone = bones.findIndex((bone) => bone.name === "Head");
    const underHead = new Set<number>([headBone]);
    bones.forEach((bone, index) => {
        bone.traverseAncestors((above) => {
            if (above === bones[headBone]) underHead.add(index);
        });
    });
    const { geometry } = core;
    const position = geometry.getAttribute("position");
    const skinIndex = geometry.getAttribute("skinIndex");
    const skinWeight = geometry.getAttribute("skinWeight");
    const count = position.count;
    const bind = new Float32Array(count * 3);
    const boneOf = new Uint16Array(count * 4);
    const weightOf = new Float32Array(count * 4);
    const vertexPart = new Uint8Array(count);
    for (let v = 0; v < count; v++) {
        bind[v * 3] = position.getX(v);
        bind[v * 3 + 1] = position.getY(v);
        bind[v * 3 + 2] = position.getZ(v);
        let onHead = 0;
        for (let k = 0; k < 4; k++) {
            boneOf[v * 4 + k] = skinIndex.getComponent(v, k);
            weightOf[v * 4 + k] = skinWeight.getComponent(v, k);
            if (underHead.has(boneOf[v * 4 + k])) onHead += weightOf[v * 4 + k];
        }
        if (onHead >= 0.5)
            vertexPart[v] = isAntler({
                x: bind[v * 3],
                y: bind[v * 3 + 1],
                z: bind[v * 3 + 2],
            })
                ? MeshPart.Antler
                : MeshPart.Skull;
    }
    const source = geometry.getIndex();
    const index = new Uint32Array(
        source ? source.array : Array.from({ length: count }, (_, i) => i),
    );
    const parts = new Uint8Array(index.length / 3);
    for (let t = 0; t < parts.length; t++) {
        const [a, b, c] = [0, 1, 2].map((k) => vertexPart[index[t * 3 + k]]);
        parts[t] = a === b || a === c ? a : b === c ? b : MeshPart.Body;
    }
    return {
        bake,
        scale: file.drawScale ?? 1,
        bind,
        bones: boneOf,
        weights: weightOf,
        index,
        parts,
        vertexParts: vertexPart,
        boneNames: bones.map((bone) => bone.name),
        headBone,
    };
}

/** The mesh's vertices at `row`, in the game's space at the draw scale. */
export function poseRayMesh(mesh: RayMesh, row: number): Float32Array {
    const { matrices, boneCount } = mesh.bake;
    const width = boneCount * 3;
    const count = mesh.bind.length / 3;
    const out = new Float32Array(count * 3);
    for (let v = 0; v < count; v++) {
        const x = mesh.bind[v * 3];
        const y = mesh.bind[v * 3 + 1];
        const z = mesh.bind[v * 3 + 2];
        for (let lane = 0; lane < 4; lane++) {
            const weight = mesh.weights[v * 4 + lane];
            if (weight === 0) continue;
            const first = (row * width + mesh.bones[v * 4 + lane] * 3) * 4;
            for (let k = 0; k < 3; k++) {
                const e = first + k * 4;
                out[v * 3 + k] +=
                    (matrices[e] * x +
                        matrices[e + 1] * y +
                        matrices[e + 2] * z +
                        matrices[e + 3]) *
                    weight;
            }
        }
    }
    for (let i = 0; i < out.length; i++) out[i] *= mesh.scale;
    return out;
}

/** What a ray met first on the drawn mesh: its distance and the part. */
export interface MeshHit {
    distance: number;
    part: MeshPart;
    /** The triangle it met, by its index in the mesh's index. */
    triangle: number;
}

/** For each of `starts`, the first triangle of `posed` a ray from
 *  (x, y, `z`) along +z meets, or null where it meets none. */
export function castForward(
    mesh: RayMesh,
    posed: Float32Array,
    starts: readonly { x: number; y: number }[],
    z: number,
): (MeshHit | null)[] {
    //  Each triangle binned by the cells its x and y bounds cover.
    const cell = 0.1;
    const bins = new Map<string, number[]>();
    const triangles = mesh.index.length / 3;
    for (let t = 0; t < triangles; t++) {
        let lowX = Infinity;
        let highX = -Infinity;
        let lowY = Infinity;
        let highY = -Infinity;
        for (let k = 0; k < 3; k++) {
            const v = mesh.index[t * 3 + k];
            lowX = Math.min(lowX, posed[v * 3]);
            highX = Math.max(highX, posed[v * 3]);
            lowY = Math.min(lowY, posed[v * 3 + 1]);
            highY = Math.max(highY, posed[v * 3 + 1]);
        }
        for (
            let i = Math.floor(lowX / cell);
            i <= Math.floor(highX / cell);
            i++
        )
            for (
                let j = Math.floor(lowY / cell);
                j <= Math.floor(highY / cell);
                j++
            ) {
                const key = `${i},${j}`;
                const bin = bins.get(key);
                if (bin) bin.push(t);
                else bins.set(key, [t]);
            }
    }
    return starts.map(({ x, y }) => {
        const bin = bins.get(`${Math.floor(x / cell)},${Math.floor(y / cell)}`);
        let best: MeshHit | null = null;
        for (const t of bin ?? []) {
            const distance = meetForward(mesh, posed, t, x, y, z);
            if (distance !== null && (!best || distance < best.distance))
                best = {
                    distance,
                    part: mesh.parts[t] as MeshPart,
                    triangle: t,
                };
        }
        return best;
    });
}

/** The distance along +z from (x, y, z) to triangle `t`, or null. */
function meetForward(
    mesh: RayMesh,
    posed: Float32Array,
    t: number,
    x: number,
    y: number,
    z: number,
): number | null {
    const a = mesh.index[t * 3] * 3;
    const b = mesh.index[t * 3 + 1] * 3;
    const c = mesh.index[t * 3 + 2] * 3;
    //  Barycentric weights of (x, y) in the triangle's x-y shadow.
    const ax = posed[a] - x;
    const ay = posed[a + 1] - y;
    const bx = posed[b] - x;
    const by = posed[b + 1] - y;
    const cx = posed[c] - x;
    const cy = posed[c + 1] - y;
    const u = bx * cy - by * cx;
    const v = cx * ay - cy * ax;
    const w = ax * by - ay * bx;
    if ((u < 0 || v < 0 || w < 0) && (u > 0 || v > 0 || w > 0)) return null;
    const sum = u + v + w;
    if (sum === 0) return null;
    const meet = (u * posed[a + 2] + v * posed[b + 2] + w * posed[c + 2]) / sum;
    return meet >= z ? meet - z : null;
}
