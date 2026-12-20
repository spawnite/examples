import { Quaternion } from "three";
import type {
    DeepReadonly,
    HeightfieldSurface,
    InstancePlacement,
} from "@spawnite/engine";
import { createGroundSurface } from "@spawnite/engine/core";
import {
    type CanopyKept,
    type CanopyTexelsResult,
    writeCanopyTexels,
} from "./canopyTexels";
import type { CanopySource } from "./forestCanopy";
import {
    plantForest,
    readPlantingGround,
    type PlantedForest,
} from "./forestPlanting";

//  The forest's planting as a worker hands it to the page: every copy's
//  numbers in typed arrays that move to the page whole, and the shape of
//  the lists beside them, so the page rebuilds the same lists, copy for
//  copy, rather than reading 200,000 objects out of a message.

/** Which fields a copy holds, one byte a copy. */
const enum Field {
    Yaw = 1,
    ScaleNumber = 2,
    ScaleVector = 4,
    Rotation = 8,
}

/** A tree of lists of copies, as `plantForest` returns them. */
type PlacementTree =
    | readonly InstancePlacement[]
    | readonly PlacementTree[]
    | { readonly [key: string]: PlacementTree };

/** A tree's shape: a number for a list of that many copies, an array or a
 *  record of shapes for the rest. */
type Shape = number | Shape[] | { [key: string]: Shape };

/** A tree of lists of copies as arrays a message moves. */
export interface PackedPlacements {
    shape: Shape;
    fields: Uint8Array;
    numbers: Float64Array;
}

const isPlacementList = (
    list: readonly (InstancePlacement | PlacementTree)[],
): list is readonly InstancePlacement[] =>
    list.length === 0 || "position" in list[0];

/** The numbers a copy takes: its position, then its yaw, scale and
 *  rotation where it holds them. */
const readPlacementSize = (fields: number) =>
    3 +
    (fields & Field.Yaw ? 1 : 0) +
    (fields & Field.ScaleNumber ? 1 : 0) +
    (fields & Field.ScaleVector ? 3 : 0) +
    (fields & Field.Rotation ? 4 : 0);

/** The fields the packing carries: a copy with another, such as a tint, or
 *  a rotation that is not a quaternion, is refused rather than dropped. */
const packedFields = new Set(["position", "yawRadians", "scale", "rotation"]);

function readFields(copy: InstancePlacement) {
    //  A plain object alone, so no field hides on a prototype.
    if (Object.getPrototypeOf(copy) !== Object.prototype)
        throw new Error(
            "The forest's packing carries plain copies alone, as the planting writes them.",
        );
    const { yawRadians, scale, rotation } = copy;
    for (const key of Object.keys(copy))
        if (!packedFields.has(key))
            throw new Error(
                `The forest's packing carries no "${key}" on a copy: carry it, or plant it on the page.`,
            );
    if (rotation !== undefined && !(rotation instanceof Quaternion))
        throw new Error(
            "The forest's packing carries a copy's rotation only as a Quaternion.",
        );
    return (
        (yawRadians === undefined ? 0 : Field.Yaw) |
        (scale === undefined
            ? 0
            : typeof scale === "number"
              ? Field.ScaleNumber
              : Field.ScaleVector) |
        (rotation === undefined ? 0 : Field.Rotation)
    );
}

/** Packs `tree`'s copies into arrays a message moves. */
export function packPlacements(tree: PlacementTree): PackedPlacements {
    const copies: InstancePlacement[] = [];
    const readShape = (branch: PlacementTree): Shape => {
        if (Array.isArray(branch)) {
            const list = branch as readonly (
                InstancePlacement | PlacementTree
            )[];
            if (isPlacementList(list)) {
                copies.push(...list);
                return list.length;
            }
            return (list as readonly PlacementTree[]).map(readShape);
        }
        return Object.fromEntries(
            Object.entries(branch).map(([key, value]) => [
                key,
                readShape(value as PlacementTree),
            ]),
        );
    };
    const shape = readShape(tree);
    const fields = new Uint8Array(copies.length);
    let size = 0;
    copies.forEach((copy, index) => {
        fields[index] = readFields(copy);
        size += readPlacementSize(fields[index]);
    });
    const numbers = new Float64Array(size);
    let at = 0;
    copies.forEach((copy, index) => {
        const [x, y, z] = copy.position as readonly number[];
        numbers[at++] = x;
        numbers[at++] = y;
        numbers[at++] = z;
        if (fields[index] & Field.Yaw)
            numbers[at++] = copy.yawRadians as number;
        if (fields[index] & Field.ScaleNumber)
            numbers[at++] = copy.scale as number;
        if (fields[index] & Field.ScaleVector)
            for (const axis of copy.scale as readonly number[])
                numbers[at++] = axis;
        if (fields[index] & Field.Rotation) {
            const { x: qx, y: qy, z: qz, w } = copy.rotation as Quaternion;
            numbers.set([qx, qy, qz, w], at);
            at += 4;
        }
    });
    return { shape, fields, numbers };
}

/** The tree `packPlacements` packed, rebuilt copy for copy, each field in
 *  the order the planting writes it. */
export function unpackPlacements<Tree extends PlacementTree>({
    shape,
    fields,
    numbers,
}: PackedPlacements): Tree {
    let copy = 0;
    let at = 0;
    const readCopy = (): InstancePlacement => {
        const held = fields[copy++];
        const position: [number, number, number] = [
            numbers[at],
            numbers[at + 1],
            numbers[at + 2],
        ];
        at += 3;
        const yawRadians = held & Field.Yaw ? numbers[at++] : undefined;
        let scale: InstancePlacement["scale"];
        if (held & Field.ScaleNumber) scale = numbers[at++];
        if (held & Field.ScaleVector) {
            scale = [numbers[at], numbers[at + 1], numbers[at + 2]];
            at += 3;
        }
        let rotation: Quaternion | undefined;
        if (held & Field.Rotation) {
            rotation = new Quaternion(
                numbers[at],
                numbers[at + 1],
                numbers[at + 2],
                numbers[at + 3],
            );
            at += 4;
        }
        //  A boulder on its face holds a rotation and no yaw, and a seated
        //  tree a yaw before its rotation.
        if (rotation && yawRadians === undefined)
            return { position, rotation, scale };
        return {
            position,
            ...(yawRadians !== undefined && { yawRadians }),
            ...(scale !== undefined && { scale }),
            ...(rotation && { rotation }),
        };
    };
    const readBranch = (branch: Shape): PlacementTree => {
        if (typeof branch === "number")
            return Array.from({ length: branch }, readCopy);
        if (Array.isArray(branch)) return branch.map(readBranch);
        return Object.fromEntries(
            Object.entries(branch).map(([key, value]) => [
                key,
                readBranch(value),
            ]),
        );
    };
    return readBranch(shape) as Tree;
}

/** Numbers a canopy tree and a canopy crown each take. */
const treeStride = 3;

/** What the forest's worker plants from: the ground's map and terrain,
 *  as the page built its surface, and whether the page draws the canopy. */
export interface PlantingWork {
    map: DeepReadonly<HeightfieldSurface>["map"];
    terrain: DeepReadonly<HeightfieldSurface>["terrain"];
    withCanopy: boolean;
}

/** What the forest's worker hands the page. */
export interface PlantingResult {
    lists: PackedPlacements;
    farHigh: PackedPlacements;
    farLow: PackedPlacements;
    canopy?: {
        written: CanopyTexelsResult;
        /** Each tree's map point and height, `treeStride` numbers a
         *  tree. */
        trees: Float64Array;
        /** Each crown's map point and radius, `treeStride` numbers a
         *  crown. */
        crowns: Float64Array;
        youngFrom: number;
        youngTo: number;
        half: number;
    };
}

/** What the page's canopy takes from a planting: its source to write on
 *  the page, or what a worker wrote and the planting it keeps. Each is
 *  taken once, then cleared. */
export interface DressingCanopy {
    source?: CanopySource;
    installed?: {
        written: CanopyTexelsResult;
        kept: Omit<CanopyKept, "ground" | "isDry">;
    };
}

/** A planting as the dressing draws it, from the page or a worker. */
export type DressingPlanting = Omit<PlantedForest, "canopy"> & {
    canopy: DressingCanopy;
};

/** Plants the forest on the ground `work` names and packs it, as the
 *  forest's worker runs it: the planting the page would plant from the
 *  same ground. */
export function plantForTransfer(work: PlantingWork): PlantingResult {
    //  The surface the page's was built as, from the same map and terrain:
    //  the build reads them and writes neither.
    const surface = createGroundSurface(
        work.map as HeightfieldSurface["map"],
        work.terrain as HeightfieldSurface["terrain"],
    );
    // The engine's read-only typed arrays leave out two methods from the
    // library type, although both describe the same surface here.
    const planted = plantForest(
        surface as unknown as DeepReadonly<HeightfieldSurface>,
    );
    const source = planted.canopy.source;
    const result: PlantingResult = {
        lists: packPlacements(planted.lists),
        farHigh: packPlacements(planted.farStands.high),
        farLow: packPlacements(planted.farStands.low),
    };
    if (!work.withCanopy || !source) return result;
    const trees = new Float64Array(source.trees.length * treeStride);
    source.trees.forEach(({ x, z, height }, index) =>
        trees.set([x, z, height], index * treeStride),
    );
    const crowns = new Float64Array(source.crowns.length * treeStride);
    source.crowns.forEach(({ x, z, radius }, index) =>
        crowns.set([x, z, radius], index * treeStride),
    );
    return {
        ...result,
        canopy: {
            written: writeCanopyTexels(source),
            trees,
            crowns,
            youngFrom: source.youngFrom,
            youngTo: source.youngTo,
            half: source.half,
        },
    };
}

/** Every buffer of `result`, which the worker hands over rather than
 *  copies. */
export function listResultTransfers(result: PlantingResult): ArrayBuffer[] {
    const packs = [result.lists, result.farHigh, result.farLow];
    const arrays: ArrayBufferView[] = [
        ...packs.flatMap(({ fields, numbers }) => [fields, numbers]),
    ];
    if (result.canopy) {
        const { written, trees, crowns } = result.canopy;
        arrays.push(
            written.texels,
            written.feet,
            written.starts,
            written.cones,
            written.mirrored,
            trees,
            crowns,
        );
    }
    return [...new Set(arrays.map(({ buffer }) => buffer as ArrayBuffer))];
}

/** The planting a worker handed over, as the dressing draws it. */
export function unpackPlanting(result: PlantingResult): DressingPlanting {
    const canopy: DressingCanopy = {};
    if (result.canopy) {
        const { written, trees, crowns, youngFrom, youngTo, half } =
            result.canopy;
        const keptTrees = [];
        for (let at = 0; at < trees.length; at += treeStride)
            keptTrees.push({
                x: trees[at],
                z: trees[at + 1],
                height: trees[at + 2],
            });
        const keptCrowns = [];
        for (let at = 0; at < crowns.length; at += treeStride)
            keptCrowns.push({
                x: crowns[at],
                z: crowns[at + 1],
                radius: crowns[at + 2],
            });
        canopy.installed = {
            written,
            kept: {
                trees: keptTrees,
                crowns: keptCrowns,
                youngFrom,
                youngTo,
                half,
            },
        };
    }
    return {
        lists: unpackPlacements(result.lists),
        farStands: {
            high: unpackPlacements(result.farHigh),
            low: unpackPlacements(result.farLow),
        },
        canopy,
    };
}

/** What the page's canopy keeps of a worker's planting on `surface`: the
 *  trees and crowns it handed over, with the ground and the open ground
 *  read as the planting read them. */
export function readKeptCanopy(
    surface: Parameters<typeof readPlantingGround>[0],
    kept: NonNullable<DressingCanopy["installed"]>["kept"],
): CanopyKept {
    const { ground, isOpenGround } = readPlantingGround(surface);
    return { ...kept, ground, isDry: isOpenGround };
}
