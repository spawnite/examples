import { readFile } from "node:fs/promises";
import { Line3, Matrix4, type SkinnedMesh, Vector3 } from "three";
import { type GLTF, GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { ConvexHull } from "three/addons/math/ConvexHull.js";
import { type CreatureFile } from "../../src/creatures/kinds";
import { bakeShade, type ShadeBake } from "../../src/creatures/shadeBake";

//  How well a head zone fits the head a creature draws, through the frames
//  of the clips it holds that zone in: the share of the drawn head inside
//  the zone, and the share of the zone outside the drawn head.

/** A capsule as a creature's zone holds it, in the game's space at the
 *  kind's draw scale. */
export interface HeadCapsule {
    at: { x: number; y: number; z: number };
    to?: { x: number; y: number; z: number };
    radius: number;
}

/** A creature's model, its bake, and its drawn head. */
export interface LoadedHead {
    model: GLTF;
    bake: ShadeBake;
    scale: number;
    /** The core mesh's vertices the head bone weighs at half or more, in
     *  the bind space, with their skinning. */
    vertices: { bind: Vector3; bones: number[]; weights: number[] }[];
    /** The head bone's index in the bake's rows. */
    headBone: number;
}

/** Loads `file`'s model, bakes it and finds its drawn head: every vertex
 *  of its core mesh the `Head` bone and the bones under it weigh at half
 *  or more. */
export async function loadHead(file: CreatureFile): Promise<LoadedHead> {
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
    if (headBone < 0) throw new Error(`${file.file} has no Head bone.`);
    const underHead = new Set<number>();
    bones.forEach((bone, index) => {
        bone.traverseAncestors((above) => {
            if (above === bones[headBone]) underHead.add(index);
        });
    });
    underHead.add(headBone);
    const position = core.geometry.getAttribute("position");
    const skinIndex = core.geometry.getAttribute("skinIndex");
    const skinWeight = core.geometry.getAttribute("skinWeight");
    const vertices: LoadedHead["vertices"] = [];
    for (let index = 0; index < position.count; index++) {
        const lanes = [0, 1, 2, 3];
        const bonesOf = lanes.map((k) => skinIndex.getComponent(index, k));
        const weightsOf = lanes.map((k) => skinWeight.getComponent(index, k));
        const onHead = lanes.reduce(
            (sum, k) => sum + (underHead.has(bonesOf[k]) ? weightsOf[k] : 0),
            0,
        );
        if (onHead < 0.5) continue;
        vertices.push({
            bind: new Vector3().fromBufferAttribute(position, index),
            bones: bonesOf,
            weights: weightsOf,
        });
    }
    return {
        model,
        bake,
        scale: file.drawScale ?? 1,
        vertices,
        headBone,
    };
}

/** `bind` carried by the bake's bones at `row`, at the draw scale. */
function carry(
    head: LoadedHead,
    row: number,
    bind: Vector3,
    bones: readonly number[],
    weights: readonly number[],
    into: Vector3,
) {
    const { matrices, boneCount } = head.bake;
    const width = boneCount * 3;
    into.set(0, 0, 0);
    for (let lane = 0; lane < 4; lane++) {
        const weight = weights[lane];
        if (weight === 0) continue;
        const first = (row * width + bones[lane] * 3) * 4;
        for (let k = 0; k < 3; k++) {
            const e = first + k * 4;
            const value =
                matrices[e] * bind.x +
                matrices[e + 1] * bind.y +
                matrices[e + 2] * bind.z +
                matrices[e + 3];
            into.setComponent(k, into.getComponent(k) + value * weight);
        }
    }
    return into.multiplyScalar(head.scale);
}

/** The drawn head at `row`: its vertices, in the game's space. */
export function readDrawnHead(head: LoadedHead, row: number): Vector3[] {
    return head.vertices.map(({ bind, bones, weights }) =>
        carry(head, row, bind, bones, weights, new Vector3()),
    );
}

/** The bake's rows a clip plays through, each at its frame's seconds,
 *  those `isIn` keeps: every row by default. */
export function listRows(
    head: LoadedHead,
    clip: string,
    isIn: (seconds: number) => boolean = () => true,
): number[] {
    const baked = head.bake.clips[clip];
    if (!baked) throw new Error(`The bake has no ${clip} clip.`);
    const rows: number[] = [];
    for (let frame = 0; frame < baked.frames; frame++) {
        const seconds = (frame * baked.seconds) / (baked.frames - 1);
        if (isIn(seconds)) rows.push(baked.firstRow + frame);
    }
    return rows;
}

/** The least share of the drawn head a pose's zone holds. */
export const poseCover = 0.94;

/** The least share a blow's moment holds. A moment gives coverage before
 *  reach: a shot clear of the head that scores it reads as the game being
 *  wrong, and one at the silhouette's edge that scores the body rarely
 *  shows. */
export const momentCover = 0.92;
/** The rows of `clip` the head is drawn between while `readMoment` reads
 *  `moment`: the frames in it and the one after its last, which the shader
 *  blends toward, since the room holds a zone a whole step; a moment
 *  shorter than a baked frame takes the frames either side of it. */
export function listMomentRows(
    head: LoadedHead,
    clip: string,
    readMoment: (seconds: number) => unknown,
    moment: unknown,
): number[] {
    const all = listRows(head, clip);
    const rows = listRows(
        head,
        clip,
        (seconds) => readMoment(seconds) === moment,
    );
    if (rows.length) {
        const after = all.indexOf(rows.at(-1)!) + 1;
        return after < all.length ? [...rows, all[after]] : rows;
    }
    const baked = head.bake.clips[clip];
    const step = baked.seconds / (baked.frames - 1);
    for (let seconds = 0; seconds < baked.seconds; seconds += 0.001)
        if (readMoment(seconds) === moment) {
            const before = Math.floor(seconds / step);
            return all.slice(before, before + 2);
        }
    return [];
}

/** Whether `point` lies in `capsule`. */
export function isInCapsule(capsule: HeadCapsule, point: Vector3) {
    const line = new Line3(
        new Vector3().copy(capsule.at),
        new Vector3().copy(capsule.to ?? capsule.at),
    );
    const nearest = line.closestPointToPoint(point, true, new Vector3());
    return nearest.distanceTo(point) <= capsule.radius;
}

/** Points filling `capsule` on a grid `step` metres apart. */
function fillCapsule(capsule: HeadCapsule, step: number): Vector3[] {
    const to = capsule.to ?? capsule.at;
    const low = new Vector3(
        Math.min(capsule.at.x, to.x),
        Math.min(capsule.at.y, to.y),
        Math.min(capsule.at.z, to.z),
    ).subScalar(capsule.radius);
    const high = new Vector3(
        Math.max(capsule.at.x, to.x),
        Math.max(capsule.at.y, to.y),
        Math.max(capsule.at.z, to.z),
    ).addScalar(capsule.radius);
    const points: Vector3[] = [];
    for (let x = low.x + step / 2; x < high.x; x += step)
        for (let y = low.y + step / 2; y < high.y; y += step)
            for (let z = low.z + step / 2; z < high.z; z += step) {
                const point = new Vector3(x, y, z);
                if (isInCapsule(capsule, point)) points.push(point);
            }
    return points;
}

/** The head bone's matrix at `row`, from the bind space to the game's,
 *  at the draw scale. */
function readHeadMatrix(head: LoadedHead, row: number) {
    const { matrices, boneCount } = head.bake;
    const first = (row * boneCount * 3 + head.headBone * 3) * 4;
    const e = matrices.subarray(first, first + 12);
    return new Matrix4()
        .set(
            e[0],
            e[1],
            e[2],
            e[3],
            e[4],
            e[5],
            e[6],
            e[7],
            e[8],
            e[9],
            e[10],
            e[11],
            0,
            0,
            0,
            1,
        )
        .premultiply(
            new Matrix4().makeScale(head.scale, head.scale, head.scale),
        );
}

/** The drawn head's volume as a grid of cells in the bind space, each
 *  marking whether the hull of the head's vertices holds its middle: the
 *  head bone carries the head whole, so one grid serves every frame. */
interface HeadGrid {
    low: Vector3;
    cell: number;
    size: [number, number, number];
    isIn: Uint8Array;
}

/** Each head's grid and its frames, read once. */
interface HeadCache {
    grid: HeadGrid;
    drawn: Map<number, Float32Array>;
    toBind: Map<number, Matrix4>;
}

const caches = new WeakMap<LoadedHead, HeadCache>();

function readCache(head: LoadedHead): HeadCache {
    const found = caches.get(head);
    if (found) return found;
    const points = head.vertices.map(({ bind }) => bind);
    const hull = new ConvexHull().setFromPoints(points);
    const low = new Vector3(Infinity, Infinity, Infinity);
    const high = new Vector3(-Infinity, -Infinity, -Infinity);
    for (const point of points) {
        low.min(point);
        high.max(point);
    }
    //  A cell a hundredth of the head's longest side.
    const cell = Math.max(high.x - low.x, high.y - low.y, high.z - low.z) / 100;
    const size = [0, 1, 2].map(
        (k) =>
            Math.ceil((high.getComponent(k) - low.getComponent(k)) / cell) + 1,
    ) as [number, number, number];
    const isIn = new Uint8Array(size[0] * size[1] * size[2]);
    const middle = new Vector3();
    for (let i = 0; i < size[0]; i++)
        for (let j = 0; j < size[1]; j++)
            for (let k = 0; k < size[2]; k++) {
                middle.set(
                    low.x + i * cell,
                    low.y + j * cell,
                    low.z + k * cell,
                );
                if (hull.containsPoint(middle))
                    isIn[(i * size[1] + j) * size[2] + k] = 1;
            }
    const cache = {
        grid: { low, cell, size, isIn },
        drawn: new Map(),
        toBind: new Map(),
    };
    caches.set(head, cache);
    return cache;
}

function isInGrid(grid: HeadGrid, point: Vector3) {
    const i = Math.round((point.x - grid.low.x) / grid.cell);
    const j = Math.round((point.y - grid.low.y) / grid.cell);
    const k = Math.round((point.z - grid.low.z) / grid.cell);
    if (i < 0 || j < 0 || k < 0) return false;
    if (i >= grid.size[0] || j >= grid.size[1] || k >= grid.size[2])
        return false;
    return grid.isIn[(i * grid.size[1] + j) * grid.size[2] + k] === 1;
}

/** The fit of `capsule` over `rows`: `covered`, the share of the drawn
 *  head's vertices inside it over every row, and `outside`, the share of
 *  its volume outside the drawn head, the mean over the rows. */
export function measureFit(
    head: LoadedHead,
    capsule: CapsuleAt,
    rows: readonly number[],
) {
    const cache = readCache(head);
    const fixedFill =
        typeof capsule === "function" ? null : fillCapsule(capsule, 0.01);
    let inside = 0;
    let total = 0;
    let outsideSum = 0;
    const point = new Vector3();
    const nearest = new Vector3();
    for (const row of rows) {
        const zone = readCapsule(capsule, row);
        const fill = fixedFill ?? fillCapsule(zone, 0.01);
        const line = new Line3(
            new Vector3().copy(zone.at),
            new Vector3().copy(zone.to ?? zone.at),
        );
        const radiusSquared = zone.radius ** 2;
        let drawn = cache.drawn.get(row);
        if (!drawn) {
            drawn = new Float32Array(
                readDrawnHead(head, row).flatMap(({ x, y, z }) => [x, y, z]),
            );
            cache.drawn.set(row, drawn);
        }
        for (let at = 0; at < drawn.length; at += 3) {
            point.fromArray(drawn, at);
            line.closestPointToPoint(point, true, nearest);
            total++;
            if (nearest.distanceToSquared(point) <= radiusSquared) inside++;
        }
        let toBind = cache.toBind.get(row);
        if (!toBind) {
            toBind = readHeadMatrix(head, row).invert();
            cache.toBind.set(row, toBind);
        }
        let out = 0;
        for (const each of fill)
            if (!isInGrid(cache.grid, point.copy(each).applyMatrix4(toBind)))
                out++;
        outsideSum += fill.length ? out / fill.length : 0;
    }
    return {
        covered: total ? inside / total : 0,
        outside: rows.length ? outsideSum / rows.length : 0,
    };
}

/** The drawn head's middle at each of `rows`: the mean of its vertices. */
export function traceHeadMiddle(head: LoadedHead, rows: readonly number[]) {
    return rows.map((row) => {
        const drawn = readDrawnHead(head, row);
        return drawn
            .reduce((sum, each) => sum.add(each), new Vector3())
            .divideScalar(drawn.length);
    });
}

/** Which way a shooter looks at the creature: from its front, along the
 *  game's z, or from its side, along x. */
export enum HeadView {
    Front = "front",
    Side = "side",
}

/** `point` as the shooter at `view` sees it, a far eye's flat picture:
 *  across, then up. */
function project(
    point: { x: number; y: number; z: number },
    view: HeadView,
): [number, number] {
    return view === HeadView.Front ? [point.x, point.y] : [point.z, point.y];
}

/** The convex outline of `points`, anticlockwise. */
function outline(points: [number, number][]): [number, number][] {
    const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const cross = (
        o: [number, number],
        a: [number, number],
        b: [number, number],
    ) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const lower: [number, number][] = [];
    for (const p of sorted) {
        while (lower.length >= 2 && cross(lower.at(-2)!, lower.at(-1)!, p) <= 0)
            lower.pop();
        lower.push(p);
    }
    const upper: [number, number][] = [];
    for (const p of sorted.reverse()) {
        while (upper.length >= 2 && cross(upper.at(-2)!, upper.at(-1)!, p) <= 0)
            upper.pop();
        upper.push(p);
    }
    return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}

/** How far `p` stands outside the convex `shape`, 0 inside. */
function standOff(shape: [number, number][], p: [number, number]) {
    let isInside = true;
    let nearest = Infinity;
    for (let i = 0; i < shape.length; i++) {
        const a = shape[i];
        const b = shape[(i + 1) % shape.length];
        const ex = b[0] - a[0];
        const ey = b[1] - a[1];
        if (ex * (p[1] - a[1]) - ey * (p[0] - a[0]) < 0) isInside = false;
        const t = Math.max(
            0,
            Math.min(
                1,
                ((p[0] - a[0]) * ex + (p[1] - a[1]) * ey) / (ex * ex + ey * ey),
            ),
        );
        nearest = Math.min(
            nearest,
            Math.hypot(p[0] - a[0] - t * ex, p[1] - a[1] - t * ey),
        );
    }
    return isInside ? 0 : nearest;
}

/** A head zone that may follow the head bone: one capsule, or the capsule
 *  each row holds. */
export type CapsuleAt = HeadCapsule | ((row: number) => HeadCapsule);

const readCapsule = (capsule: CapsuleAt, row: number) =>
    typeof capsule === "function" ? capsule(row) : capsule;

/** What a shooter at `view` sees of `capsule` against the drawn head over
 *  `rows`: `reach`, the most any row's capsule outline stands off the
 *  head's outline in metres, its widest gift; `meanReach`, that reach's
 *  mean over the rows; `offShare`, the share of the capsule's outline
 *  off the head's, the mean over the rows; and `missShare`, the share of
 *  the head's outline the capsule's leaves out, a shot at the drawn head
 *  that does not count. */
export function measureSilhouette(
    head: LoadedHead,
    capsule: CapsuleAt,
    rows: readonly number[],
    view: HeadView,
) {
    const cell = 0.005;
    let reach = 0;
    let reachSum = 0;
    let offSum = 0;
    let missSum = 0;
    for (const row of rows) {
        const zone = readCapsule(capsule, row);
        const shape = outline(
            readDrawnHead(head, row).map((each) => project(each, view)),
        );
        const a = project(zone.at, view);
        const b = project(zone.to ?? zone.at, view);
        const inZone = (p: [number, number]) => {
            const ex = b[0] - a[0];
            const ey = b[1] - a[1];
            const length = ex * ex + ey * ey;
            const t = length
                ? Math.max(
                      0,
                      Math.min(
                          1,
                          ((p[0] - a[0]) * ex + (p[1] - a[1]) * ey) / length,
                      ),
                  )
                : 0;
            return (
                Math.hypot(p[0] - a[0] - t * ex, p[1] - a[1] - t * ey) <=
                zone.radius
            );
        };
        const xs = [a[0], b[0], ...shape.map(([x]) => x)];
        const ys = [a[1], b[1], ...shape.map(([, y]) => y)];
        const low = [
            Math.min(...xs) - zone.radius,
            Math.min(...ys) - zone.radius,
        ];
        const high = [
            Math.max(...xs) + zone.radius,
            Math.max(...ys) + zone.radius,
        ];
        let zoneCells = 0;
        let offCells = 0;
        let headCells = 0;
        let missCells = 0;
        let rowReach = 0;
        for (let x = low[0]; x <= high[0]; x += cell)
            for (let y = low[1]; y <= high[1]; y += cell) {
                const p: [number, number] = [x, y];
                const off = standOff(shape, p);
                const isZone = inZone(p);
                if (off === 0) {
                    headCells++;
                    if (!isZone) missCells++;
                }
                if (!isZone) continue;
                zoneCells++;
                if (off > 0) {
                    offCells++;
                    rowReach = Math.max(rowReach, off);
                }
            }
        reach = Math.max(reach, rowReach);
        reachSum += rowReach;
        offSum += zoneCells ? offCells / zoneCells : 0;
        missSum += headCells ? missCells / headCells : 0;
    }
    const count = Math.max(rows.length, 1);
    return {
        reach,
        meanReach: reachSum / count,
        offShare: offSum / count,
        missShare: missSum / count,
    };
}

/** `capsule`, placed at `restRow`, carried by the head bone to each row:
 *  the zone a bone-following read would hold. */
export function followHeadBone(
    head: LoadedHead,
    capsule: HeadCapsule,
    restRow: number,
): (row: number) => HeadCapsule {
    const toBind = readHeadMatrix(head, restRow).invert();
    const at = new Vector3().copy(capsule.at).applyMatrix4(toBind);
    const to = new Vector3()
        .copy(capsule.to ?? capsule.at)
        .applyMatrix4(toBind);
    return (row) => {
        const matrix = readHeadMatrix(head, row);
        return {
            at: at.clone().applyMatrix4(matrix),
            to: to.clone().applyMatrix4(matrix),
            radius: capsule.radius,
        };
    };
}

/** The eyes the bake carries at `row`, in the game's space at the draw
 *  scale: the point a player aims at. */
export function readEyes(head: LoadedHead, row: number) {
    const { bind, bones, weights } = head.bake.eyes;
    return carry(head, row, bind, bones, weights, new Vector3());
}
