import { useFrame } from "@react-three/fiber";
import {
    memo,
    useLayoutEffect,
    useMemo,
    useRef,
    useState,
    type RefObject,
} from "react";
import {
    Color,
    MathUtils,
    Quaternion,
    Vector3,
    type Group,
    type Material,
} from "three";
import {
    InstancedModel,
    type DetailLevel,
    type InstancePlacement,
    type ModelMaterial,
    QualityGroup,
    QualityLevel,
    ShadowsOnly,
    useActiveQualityLevel,
    GroundTrait,
    requireHeightfieldSurface,
    useQueryFirst,
    useTrait,
    useWorld,
    Views,
    type Entity,
    hashNumbers,
    readWornMaterials,
} from "@spawnite/engine";
import {
    nodeTrunkModels,
    readNodeTrunk,
    readStandFile,
    readStandModel,
    readStandPaint,
    type StandModelResult,
    readSeatHeight,
    standModels,
} from "../forest/standTrees";
import {
    readStandFileLook,
    readStandLook,
    type StandFileLookResult,
    type StandLookResult,
} from "../forest/standLooks";
import { standCanopy } from "../forest/treeLevels";
import { FallLanding } from "./FallLanding";
import {
    ClearingShrink,
    type ClearingShrinkSet,
    type ClearingShrinkSource,
} from "../forest/ClearingShrink";
import type { HeldClearings } from "./useClearings";
import { isValleyDeep, readBand } from "./bands";
import { livingBirchModel, readBirchTint } from "../content/living-birch-shape";
import { Burn, deadWoodTint, readBandBurn, readBurnTint } from "../deep/burn";
import { readNodeMotion, readTilt, type Tilt } from "./motion";
import { fellable } from "./nodes";
import {
    listForestSites,
    readDeepTrunkRadius,
    type PlacedSite,
} from "./forestSites";
import { readTrunkMarkAngle } from "./NodeMarks";
import { NodeKind, treeFallSeconds } from "./resources";

//  The gathering's trees: the stand's trees marked for felling, which the
//  dressing leaves out of its own, and the Deep's trunk nodes, each its
//  kind's premium trunk, Blackwood or Heartwood. Whole, in one instanced draw for each model, solid as
//  the stand is; a tree under the hatchet as a copy of its own that shakes
//  on each hit; a felled one as the trunk falling away from the chopper,
//  then a stump. Each stands as a model of the stand, in its painted
//  material and at its levels at every quality, so it hides a character
//  exactly as the stand's do until it falls, as the art rule's information
//  parity asks; a stump is too low to hide one.

/** A tree of the gathering as it draws it: a marked tree, or a Deep trunk
 *  node's premium trunk. */
export interface GatherTree {
    id: string;
    model: string;
    placement: InstancePlacement;
    /** Metres from its axis to the edge of its drawn foot, flare and root
     *  lobes included. */
    radius: number;
    /** Its axe's blaze, front and back, on its trunk's bark. */
    blazes: InstancePlacement[];
    /** The ground's height at its axis, which its stump stands from. */
    ground: number;
    /** Whether its copy stands its solid: a marked tree's does, and a Deep
     *  node's entity carries its own, which `readNodeCollider` stands. */
    hasOwnSolid: boolean;
}

/** The axe's blaze: its model, its foot in metres up the trunk from the
 *  site's ground, and the cuts round each trunk. */
const blaze = { model: "mark-blaze", foot: 1.15, sides: 2 };

/** A Deep node's blaze, cut on three sides so no bearing hides it, and
 *  twice as large as the bowl's: among the Deep's black trunks a pale
 *  cut is the strongest signal there is, and the bowl's carried 15 m at a
 *  few pixels. Paler than the bowl's too, bare wood cream to tan. */
const deepBlaze = { sides: 3 };
export const deepBlazeScale = 2;
export const deepBlazeTint = new Color(1.3, 1.25, 1.15);

/** The red heart a heartwood's cut shows inside its pale wood: a smaller
 *  copy of the cut, `share` of its size, standing `proud` metres out from
 *  it, so the kind reads from the cut and not from a tint on dark bark. */
export const heartwoodTint = new Color(0.85, 0.22, 0.14);
const heartCut = { share: 0.7, proud: 0.012 };

/** What the tree at `site` stands as: a marked tree's model, turn and size
 *  as the dressing would stand it, or a Deep trunk node's premium trunk. */
function readSiteTree(site: PlacedSite): StandModelResult | null {
    if (site.tree)
        return readStandModel({ ...site.tree, x: site.x, z: site.z });
    const radius = readDeepTrunkRadius(site.kind);
    return radius === null
        ? null
        : readNodeTrunk({ kind: site.kind, x: site.x, z: site.z, radius });
}

/** The gathering's tree at `site` on ground that reads `readHeight`, on its
 *  seat: a marked tree as the dressing would stand it, or a Deep trunk node
 *  as its premium trunk; none for a node that is no tree. */
export function placeGatherTree(
    site: PlacedSite,
    readHeight: (x: number, z: number) => number,
): GatherTree | null {
    const stand = readSiteTree(site);
    if (!stand) return null;
    const { name, yawRadians, scale, radius, collider } = stand;
    const seated = readSeatHeight(site, radius, readHeight);
    //  A Deep node's trunk stands taller than the dressing would stand one of
    //  its girth, so its blaze stands at the cut's height on its model,
    //  where the collider's radius is the bark's: at the world's 1.15 m a
    //  heartwood's flare stood 11 cm proud of it and hid the blaze.
    const foot = site.y + (site.tree ? blaze.foot : blaze.foot * scale[1]);
    //  None inside the line, where every tree fells, so a blaze would
    //  mark nothing.
    const blazes =
        !fellable.has(site.kind) ||
        site.struckFirst ||
        isValleyDeep(site.x, site.z)
            ? []
            : site.tree
              ? cutBlazes(site, collider, foot, { sides: blaze.sides })
              : [
                    ...cutBlazes(site, collider, foot, {
                        sides: deepBlaze.sides,
                        scale: deepBlazeScale,
                        tint: deepBlazeTint,
                    }),
                    ...(site.kind === NodeKind.Heartwood
                        ? cutBlazes(site, collider, foot, {
                              sides: deepBlaze.sides,
                              scale: deepBlazeScale * heartCut.share,
                              tint: heartwoodTint,
                              proud: heartCut.proud,
                          })
                        : []),
                ];
    return {
        id: site.id,
        model: name,
        radius,
        placement: {
            position: [site.x, seated, site.z],
            yawRadians,
            scale,
        },
        blazes,
        ground: site.y,
        hasOwnSolid: site.kind === NodeKind.MarkedTree,
    };
}

/** How a tree's blazes are cut: how many round its trunk, their size and
 *  tint, and how far out from the bark they stand. */
interface BlazeCutOptions {
    sides: number;
    scale?: number;
    tint?: Color;
    proud?: number;
}

/** The blazes cut round `site`'s trunk at `foot`: on the trunk's collider
 *  round its own axis, facing out along the bark's normal, where a ray at
 *  the cut's height meets the solid. */
function cutBlazes(
    site: PlacedSite,
    collider: StandModelResult["collider"],
    foot: number,
    { sides, scale, tint, proud = 0 }: BlazeCutOptions,
): InstancePlacement[] {
    return Array.from({ length: sides }, (_, side) => {
        const angle = readTrunkMarkAngle(site, side, sides);
        const outX = Math.sin(angle);
        const outZ = Math.cos(angle);
        const out = collider.radius + proud;
        return {
            position: [
                site.x + collider.x + outX * out,
                foot,
                site.z + collider.z + outZ * out,
            ],
            yawRadians: Math.atan2(outX, outZ),
            ...(scale !== undefined && { scale }),
            ...(tint && { tint }),
        };
    });
}

/** The stump a felled tree leaves, and its file's foot radius at scale 1;
 *  never taller than `stumpTallest` metres, under the 0.8 m a crouching
 *  character hides behind. */
const stump = { model: "stump-cut", radius: 0.53, height: 0.64 };
const stumpTallest = 0.6;
/** Metres at most a stump sinks below the ground at its axis: a wide
 *  trunk's seat on a slope stands far below it, and a stump that stood
 *  there hid its cut face in the uphill ground. */
export const stumpEmbedding = 0.15;

/** A node's state, for a tree of the gathering no longer whole. */
export interface FelledState {
    /** The node's entity, which its shake and its fall read; null where
     *  it stands as data alone. */
    entity: Entity | null;
    health: number;
}

const lowLevels = [QualityLevel.Minimum, QualityLevel.Low];

/** The two paints a marked tree draws in, the woods' and the Deep's, as
 *  the dressing's stand trees do. */
const burns = [Burn.None, Burn.Foot] as const;

/** The paint of the band a tree stands in: the woods' or the Deep's. */
const readTreePaint = (placement: InstancePlacement) => {
    const [x, , z] = placement.position as readonly number[];
    return readBandBurn(readBand(x, z)) === Burn.None ? Burn.None : Burn.Foot;
};

/** A whole tree's copy, tinted by its band's burn past band 1, as the
 *  dressing's stand trees are. A premium trunk keeps its own wood. A
 *  birch takes its own tint by its place, which no burn reaches. */
const tintTree = (
    placement: InstancePlacement,
    model: string,
): InstancePlacement => {
    if (nodeTrunkModels.includes(model)) return placement;
    const [x, , z] = placement.position as readonly number[];
    if (model === livingBirchModel)
        return { ...placement, tint: readBirchTint(hashNumbers(x, z)) };
    const tint = readBurnTint(readBandBurn(readBand(x, z)), hashNumbers(x, z));
    return tint ? { ...placement, tint } : placement;
};

/** The stand's look for each of its models under each burn at the page's
 *  foliage level, the dressing's own, so a marked tree under the hatchet
 *  switches its levels at the stand's distances at every quality and
 *  chars as its band's stand does. */
function useStandLook(): Record<
    (typeof burns)[number],
    Record<string, StandLookResult>
> {
    const low = lowLevels.includes(useActiveQualityLevel(QualityGroup.Foliage));
    return useMemo(
        () =>
            Object.fromEntries(
                burns.map((burn) => [
                    burn,
                    Object.fromEntries(
                        [...standModels, ...nodeTrunkModels].map((name) => [
                            name,
                            readStandLook(name, low, burn),
                        ]),
                    ),
                ]),
            ) as Record<
                (typeof burns)[number],
                Record<string, StandLookResult>
            >,
        [low],
    );
}

/** The look of each file a whole tree draws, by `useStandLook`'s paints,
 *  each a variant of the file's one set. */
function useStandFileLook(): Record<string, StandFileLookResult> {
    const low = lowLevels.includes(useActiveQualityLevel(QualityGroup.Foliage));
    return useMemo(
        () =>
            Object.fromEntries(
                [
                    ...new Set(
                        [...standModels, ...nodeTrunkModels].map(readStandFile),
                    ),
                ].map((file) => [file, readStandFileLook(file, low)]),
            ),
        [low],
    );
}

/** A struck tree's stand-in's own copy of each material `paint` dresses
 *  the stand's file in. `ShadowsOnly` writes its fade into every material
 *  it draws, and in a material the whole batches share that write would
 *  change each cached shadow of the stand and drop the map at the first
 *  hit. One copy for each original and paint, as a material function's
 *  answers are kept. */
function readOwnCopy(paint: ModelMaterial | undefined): ModelMaterial {
    const key = paint ?? unpainted;
    let own = ownCopies.get(key);
    if (!own) {
        own = (original) =>
            (readWornMaterials(paint, original) as Material).clone();
        ownCopies.set(key, own);
    }
    return own;
}

const ownCopies = new WeakMap<ModelMaterial, ModelMaterial>();
/** The key of a file's own materials, where no paint dresses them. */
const unpainted: ModelMaterial = (original) => original;

/** A file's stand-in look: the whole batch's levels in its first paint, a
 *  stand-in's shadow being the same in any paint, each in its own copies. */
interface StandInLook {
    material: ModelMaterial;
    levels: DetailLevel[];
}

/** Each file's `StandInLook`, from its whole look. */
const readStandInLooks = (
    fileLook: Record<string, StandFileLookResult>,
): Record<string, StandInLook> =>
    Object.fromEntries(
        Object.entries(fileLook).map(([file, look]) => [
            file,
            {
                material: readOwnCopy(look.variants[0]),
                levels: look.levels.map(
                    ({ model, distance, castShadow, material, variants }) => ({
                        model,
                        distance,
                        castShadow,
                        material: readOwnCopy(variants?.[0] ?? material),
                    }),
                ),
            },
        ]),
    );

/** `sorted`'s copies by the file each draws, every model and burn of one
 *  file in one list, each copy's variant its paint. A file whose lists all
 *  stand as `before` sorted them keeps the list it gathered there. */
function gatherByFile(
    sorted: ReadonlyMap<string, InstancePlacement[]>,
    models: readonly string[],
    before?: FileLists,
): FileLists {
    const byFile = new Map<string, InstancePlacement[]>();
    for (const [file, keys] of readFileKeys(models)) {
        const kept = before?.byFile.get(file);
        if (
            kept &&
            keys.every(({ key }) => sorted.get(key) === before?.sorted.get(key))
        ) {
            byFile.set(file, kept);
            continue;
        }
        const list: InstancePlacement[] = [];
        for (const { key, variant } of keys)
            for (const tree of sorted.get(key) ?? [])
                list.push(
                    variant === 0 ? tree : { ...tree, variantIndex: variant },
                );
        byFile.set(file, list);
    }
    return { sorted, byFile };
}

/** Each file's list, beside the lists by model and paint it was gathered
 *  from, which the next gathering compares its own against. */
interface FileLists {
    sorted: ReadonlyMap<string, InstancePlacement[]>;
    byFile: ReadonlyMap<string, InstancePlacement[]>;
}

/** The keys `gatherByFile` gathers into each file's list, in their order,
 *  with each key's paint as the file's variant. */
const readFileKeys = (models: readonly string[]) => {
    let keys = fileKeys.get(models);
    if (keys) return keys;
    keys = new Map();
    for (const model of models)
        for (const burn of burns) {
            const file = readStandFile(model);
            let list = keys.get(file);
            if (!list) keys.set(file, (list = []));
            list.push({
                key: `${model} ${burn}`,
                variant: readStandPaint(model, burn),
            });
        }
    fileKeys.set(models, keys);
    return keys;
};

const fileKeys = new WeakMap<
    readonly string[],
    Map<string, { key: string; variant: number }[]>
>();

/** A tree of the gathering's state in the sort: whole, under the hatchet,
 *  felled, or on a home's cleared land, where it draws nothing. */
enum TreeState {
    Whole = "whole",
    Struck = "struck",
    Felled = "felled",
    Cleared = "cleared",
}

const readTreeState = (
    id: string,
    states: ReadonlyMap<string, FelledState>,
    cleared: ReadonlySet<string>,
): TreeState => {
    if (cleared.has(id)) return TreeState.Cleared;
    const state = states.get(id);
    if (!state) return TreeState.Whole;
    return state.health > 0 ? TreeState.Struck : TreeState.Felled;
};

/** A tree of the sort with its place in the list, its whole batch's key
 *  and its whole copy, tinted once for every sort of the list. */
interface SortedTree {
    tree: GatherTree;
    index: number;
    key: string;
    copy: InstancePlacement;
}

/** What the sort reads once for each list of trees. */
interface TreeIndex {
    trees: readonly GatherTree[];
    byId: Map<string, SortedTree>;
    /** Each whole batch's trees in list order, a marked tree's batches
     *  under `solid`, a Deep node trunk's under `nodeSnags`. */
    solid: Map<string, SortedTree[]>;
    nodeSnags: Map<string, SortedTree[]>;
    /** The trees with blazes, in list order. */
    blazed: SortedTree[];
}

const buildTreeIndex = (trees: readonly GatherTree[]) => {
    const index: TreeIndex = {
        trees,
        byId: new Map(),
        solid: new Map(),
        nodeSnags: new Map(),
        blazed: [],
    };
    for (const name of standModels)
        for (const burn of burns) index.solid.set(`${name} ${burn}`, []);
    for (const name of nodeTrunkModels)
        for (const burn of burns) index.nodeSnags.set(`${name} ${burn}`, []);
    trees.forEach((tree, at) => {
        const sorted: SortedTree = {
            tree,
            index: at,
            key: `${tree.model} ${readTreePaint(tree.placement)}`,
            copy: tintTree(tree.placement, tree.model),
        };
        index.byId.set(tree.id, sorted);
        (tree.hasOwnSolid ? index.solid : index.nodeSnags)
            .get(sorted.key)
            ?.push(sorted);
        if (tree.blazes.length > 0) index.blazed.push(sorted);
    });
    return index;
};

/** A view keeps only its current tree index, even if another reader keeps
 *  an earlier tree list alive after a terrain change. */
function readTreeIndex(
    held: RefObject<TreeIndex | null>,
    trees: readonly GatherTree[],
): TreeIndex {
    if (held.current?.trees !== trees) held.current = buildTreeIndex(trees);
    return held.current;
}

/** The gathering's trees sorted into what draws them, as `sortGatherTrees`
 *  returns them. */
export interface SortedGatherTrees {
    solid: Map<string, InstancePlacement[]>;
    nodeSnags: Map<string, InstancePlacement[]>;
    /** The trees under the hatchet, still where they stood, by model: the
     *  marked trees, which stand their solids, and the Deep's node trunks,
     *  whose entities stand theirs. */
    struck: Map<string, InstancePlacement[]>;
    struckSnags: Map<string, InstancePlacement[]>;
    stumps: InstancePlacement[];
    blazes: InstancePlacement[];
    /** The copies this sort placed in the lists it built again. */
    placed: number;
    /** The trees sorted, and the state of each tree no longer whole, by its
     *  site's key, read at the sort: what the next sort reads its change
     *  from, whatever later happens to the states it was given. */
    from: {
        trees: readonly GatherTree[];
        states: ReadonlyMap<string, TreeState>;
    };
}

/** The gathering's trees sorted into what draws them: the whole ones by
 *  model and paint, the marked trees in batches that stand their solids,
 *  `solid`, and the Deep's node trunks, whose entities stand theirs,
 *  `nodeSnags`; the solids of the trees under the hatchet that stand their
 *  own; a stump for each felled tree; and the blazes of every standing one.
 *  Sorted again from `before`, a sort of the same trees, it builds again
 *  only the lists a tree that changed leaves or joins, and hands every
 *  other list back as it was, so a batch whose copies stand as they did
 *  compares nothing: on the valley each first stroke and fall sorted all
 *  9,615 trees and handed every batch a new list. */
export function sortGatherTrees(
    trees: readonly GatherTree[],
    states: ReadonlyMap<string, FelledState>,
    cleared: ReadonlySet<string> = noneCleared,
    before?: SortedGatherTrees,
): SortedGatherTrees {
    return sortIndexedGatherTrees(buildTreeIndex(trees), {
        states,
        cleared,
        before,
    });
}

interface TreeSortOptions {
    states: ReadonlyMap<string, FelledState>;
    cleared: ReadonlySet<string>;
    before?: SortedGatherTrees;
}

function sortIndexedGatherTrees(
    index: TreeIndex,
    { states, cleared, before }: TreeSortOptions,
): SortedGatherTrees {
    const { trees } = index;
    const now = new Map<string, TreeState>();
    for (const id of [...states.keys(), ...cleared])
        if (index.byId.has(id)) now.set(id, readTreeState(id, states, cleared));
    const from = { trees, states: now };
    const isWhole = !before || before.from.trees !== trees;
    const was = isWhole ? undefined : before.from.states;
    const readNow = (id: string) => now.get(id) ?? TreeState.Whole;
    const readWas = (id: string) => was?.get(id) ?? TreeState.Whole;
    const changed: SortedTree[] = [];
    if (was) {
        for (const id of new Set([...now.keys(), ...was.keys()]))
            if (readNow(id) !== readWas(id)) changed.push(index.byId.get(id)!);
        if (changed.length === 0) return { ...before!, placed: 0, from };
    }
    /** Whether `tree` is in `state` on one side of the change and not on
     *  the other, which builds the lists of that state again. */
    const isMoved = ({ tree }: SortedTree, state: TreeState) =>
        (readNow(tree.id) === state) !== (readWas(tree.id) === state);
    let placed = 0;
    /** `group`'s whole trees' copies. */
    const listWhole = (group: readonly SortedTree[]) => {
        const list: InstancePlacement[] = [];
        for (const { tree, copy } of group)
            if (readNow(tree.id) === TreeState.Whole) list.push(copy);
        placed += list.length;
        return list;
    };
    /** The trees in `state` that `isKept` keeps, in list order: read from
     *  the trees no longer whole alone. */
    const listIn = (
        state: TreeState,
        isKept: (tree: GatherTree) => boolean = () => true,
    ) => {
        const found: SortedTree[] = [];
        for (const [id, at] of now) {
            if (at !== state) continue;
            const tree = index.byId.get(id)!;
            if (isKept(tree.tree)) found.push(tree);
        }
        return found.sort((a, b) => a.index - b.index);
    };
    const solid = new Map(before && !isWhole ? before.solid : undefined);
    const nodeSnags = new Map(
        before && !isWhole ? before.nodeSnags : undefined,
    );
    const dirtyKeys = new Set(
        changed
            .filter((tree) => isMoved(tree, TreeState.Whole))
            .map(({ tree, key }) => `${tree.hasOwnSolid} ${key}`),
    );
    for (const [key, group] of index.solid)
        if (isWhole || dirtyKeys.has(`true ${key}`))
            solid.set(key, listWhole(group));
    for (const [key, group] of index.nodeSnags)
        if (isWhole || dirtyKeys.has(`false ${key}`))
            nodeSnags.set(key, listWhole(group));
    /** The struck lists of the trees `hasOwnSolid` picks, by model, built
     *  again for the models a change reaches. */
    const listStruck = (
        kept: ReadonlyMap<string, InstancePlacement[]> | undefined,
        models: readonly string[],
        hasOwnSolid: boolean,
    ) => {
        const lists = new Map(kept && !isWhole ? kept : undefined);
        const reached = new Set(
            changed
                .filter(
                    (tree) =>
                        tree.tree.hasOwnSolid === hasOwnSolid &&
                        isMoved(tree, TreeState.Struck),
                )
                .map(({ tree }) => tree.model),
        );
        if (!isWhole && reached.size === 0) return lists;
        const byModel = new Map<string, InstancePlacement[]>();
        for (const name of models)
            if (isWhole || reached.has(name)) byModel.set(name, []);
        for (const { tree } of listIn(
            TreeState.Struck,
            (tree) =>
                tree.hasOwnSolid === hasOwnSolid && byModel.has(tree.model),
        ))
            byModel.get(tree.model)?.push(tree.placement);
        for (const [name, list] of byModel) {
            placed += list.length;
            lists.set(name, list);
        }
        return lists;
    };
    const struck = listStruck(before?.struck, standModels, true);
    const struckSnags = listStruck(before?.struckSnags, nodeTrunkModels, false);
    let stumps = before?.stumps ?? [];
    if (isWhole || changed.some((tree) => isMoved(tree, TreeState.Felled))) {
        stumps = listIn(TreeState.Felled).map(({ tree }) => placeStump(tree));
        placed += stumps.length;
    }
    let blazes = before?.blazes ?? [];
    const isBlazing = (state: TreeState) =>
        state === TreeState.Whole || state === TreeState.Struck;
    if (
        isWhole ||
        changed.some(
            ({ tree }) =>
                tree.blazes.length > 0 &&
                isBlazing(readNow(tree.id)) !== isBlazing(readWas(tree.id)),
        )
    ) {
        blazes = [];
        for (const { tree } of index.blazed)
            if (isBlazing(readNow(tree.id))) blazes.push(...tree.blazes);
        placed += blazes.length;
    }
    return {
        solid,
        nodeSnags,
        struck,
        struckSnags,
        stumps,
        blazes,
        placed,
        from,
    };
}

/** The stump `tree` leaves when it is felled. */
function placeStump(tree: GatherTree): InstancePlacement {
    const wide = tree.radius / stump.radius;
    const up = Math.min(wide, stumpTallest / stump.height);
    const [x, seated, z] = tree.placement.position;
    return {
        position: [x, Math.max(seated, tree.ground - stumpEmbedding), z],
        yawRadians: tree.placement.yawRadians,
        scale: [wide, up, wide],
        //  A felled tree's stump past the line is charred, as the fallen
        //  wood round it is.
        ...(readTreePaint(tree.placement) !== Burn.None && {
            tint: deadWoodTint,
        }),
    };
}

/** No tree cleared, one set for every render. */
const noneCleared: ReadonlySet<string> = new Set();

/** A view's last committed sort and its lists by file. */
interface CommittedSort {
    sort: SortedGatherTrees;
    files: { solid: FileLists; nodeSnags: FileLists };
}

type FreshGatherClearing = HeldClearings & { ids: ReadonlySet<string> };

/** Every tree of the gathering: the whole ones in one draw a model, each
 *  tree under the hatchet or falling on its own, and a stump for each
 *  felled one. Memoized, so the gathering's render for each node a walk
 *  brings into sight draws none of its batches again. */
export const GatherTrees = memo(function GatherTrees({
    trees,
    states,
    cleared = noneCleared,
    freshClearing,
}: {
    trees: readonly GatherTree[];
    /** The trees no longer whole, by their site's key. */
    states: ReadonlyMap<string, FelledState>;
    /** The small trees homes' lands cleared, by their site's key. */
    cleared?: ReadonlySet<string>;
    /** The current clearings and the tree IDs that shrink at a fresh planting. */
    freshClearing?: FreshGatherClearing;
}) {
    const look = useStandLook();
    const fileLook = useStandFileLook();
    const standInLook = useMemo(() => readStandInLooks(fileLook), [fileLook]);
    //  The sort and the lists by file this view last committed, which its
    //  next change builds from, so another view of the same trees or a
    //  render React threw away never stands as this one's baseline.
    const committedRef = useRef<CommittedSort | null>(null);
    const indexRef = useRef<TreeIndex | null>(null);
    useLayoutEffect(
        () => () => {
            indexRef.current = null;
        },
        [],
    );
    const sets = useMemo(
        () =>
            sortIndexedGatherTrees(readTreeIndex(indexRef, trees), {
                states,
                cleared,
                before: committedRef.current?.sort,
            }),
        [trees, states, cleared],
    );
    const clearingShrink = useMemo((): ClearingShrinkSet[] => {
        if (!freshClearing || freshClearing.ids.size === 0) return [];
        //  A standing tree shrinks whole, a struck one's shaking copy too;
        //  a stump stays down.
        //  Read by the fresh IDs from the trees' index, in the trees'
        //  order: a planting reads the trees it shrinks alone.
        const { byId } = readTreeIndex(indexRef, trees);
        const shrinking: SortedTree[] = [];
        for (const id of freshClearing.ids) {
            const tree = byId.get(id);
            if (tree && (states.get(id)?.health ?? 1) > 0) shrinking.push(tree);
        }
        const { solid } = sortGatherTrees(
            shrinking.sort((a, b) => a.index - b.index).map(({ tree }) => tree),
            noneFelled,
        );
        return [...gatherByFile(solid, standModels).byFile]
            .filter(([, instances]) => instances.length > 0)
            .map(([file, instances]) => ({
                id: file,
                model: file,
                instances,
                variants: fileLook[file].variants,
                levels: fileLook[file].levels,
            }));
    }, [freshClearing, trees, states, fileLook]);
    //  A shrink set for each file a tree with its own solid stands in,
    //  kept mounted from the load, so a planting mounts none.
    const shrinkSources = useMemo((): ClearingShrinkSource[] => {
        const { solid } = readTreeIndex(indexRef, trees);
        return [...readFileKeys(standModels)]
            .filter(([, keys]) =>
                keys.some(({ key }) => (solid.get(key)?.length ?? 0) > 0),
            )
            .map(([file]) => ({
                id: file,
                model: file,
                variants: fileLook[file].variants,
                levels: fileLook[file].levels,
            }));
    }, [trees, fileLook]);
    const byFile = useMemo(() => {
        const before = committedRef.current?.files;
        return {
            solid: gatherByFile(sets.solid, standModels, before?.solid),
            nodeSnags: gatherByFile(
                sets.nodeSnags,
                nodeTrunkModels,
                before?.nodeSnags,
            ),
        };
    }, [sets]);
    useLayoutEffect(() => {
        committedRef.current = { sort: sets, files: byFile };
    }, [sets, byFile]);
    //  A tree felled where this page holds no node, as past its interest,
    //  has no fall to show: its stump alone, with no copy of its own.
    const moving = useMemo(() => {
        const index = readTreeIndex(indexRef, trees);
        const found: SortedTree[] = [];
        for (const [id, state] of states) {
            const tree = index.byId.get(id);
            if (tree && (state.entity || state.health > 0) && !cleared.has(id))
                found.push(tree);
        }
        return found.sort((a, b) => a.index - b.index).map(({ tree }) => tree);
    }, [trees, states, cleared]);
    return (
        <>
            {/* An empty cohort still costs each pass its batch's
                bookkeeping, and most burns stand only past the line. */}
            {[...byFile.solid.byFile].map(([file, instances]) =>
                instances.length === 0 ? null : (
                    <InstancedModel
                        key={`whole-${file}`}
                        model={file}
                        instances={instances}
                        variants={fileLook[file].variants}
                        levels={fileLook[file].levels}
                        collider={fileLook[file].collider}
                    />
                ),
            )}
            {[...byFile.nodeSnags.byFile].map(([file, instances]) =>
                instances.length === 0 ? null : (
                    <InstancedModel
                        key={`node-${file}`}
                        model={file}
                        instances={instances}
                        variants={fileLook[file].variants}
                        levels={fileLook[file].levels}
                        collider={false}
                    />
                ),
            )}
            {/* A tree under the hatchet stands its solid and its shadow
                here, still, as its whole batch did: its shaking copy draws
                it and casts no cached shadow, so the sun's cached map keeps
                this one until the tree falls. */}
            <ShadowsOnly>
                {[
                    ...[...sets.struck].map(([model, instances]) => ({
                        model,
                        instances,
                        hasOwnSolid: true,
                    })),
                    ...[...sets.struckSnags].map(([model, instances]) => ({
                        model,
                        instances,
                        hasOwnSolid: false,
                    })),
                ].map(({ model, instances, hasOwnSolid }) => {
                    const file = readStandFile(model);
                    return instances.length === 0 ? null : (
                        <InstancedModel
                            key={`struck-${hasOwnSolid}-${model}`}
                            model={file}
                            instances={instances}
                            material={standInLook[file].material}
                            levels={standInLook[file].levels}
                            collider={
                                hasOwnSolid ? fileLook[file].collider : false
                            }
                        />
                    );
                })}
            </ShadowsOnly>
            <InstancedModel
                model={stump.model}
                instances={sets.stumps}
                decoration
            />
            {freshClearing && (
                <ClearingShrink
                    change={freshClearing.change}
                    clearings={freshClearing.clearings}
                    fresh={freshClearing.fresh}
                    sets={clearingShrink}
                    kept={shrinkSources}
                />
            )}
            {/* Every standing tree's blaze from the tree's own place, so
                none appears as a player walks up. It ends with the stand's
                canopy switch, a tenth past it on the way out, in the
                engine's dither: about 5 px tall at 1080p there. */}
            <InstancedModel
                model={blaze.model}
                instances={sets.blazes}
                collider={false}
                castShadow={false}
                cullDistance={standCanopy}
            />
            <Views>
                {moving.map((tree) => {
                    const state = states.get(tree.id);
                    return state ? (
                        <TreeMotion
                            key={tree.id}
                            tree={tree}
                            state={state}
                            look={
                                look[readTreePaint(tree.placement)][tree.model]
                            }
                        />
                    ) : null;
                })}
            </Views>
        </>
    );
});

/** Seconds a felled trunk lies on the ground after its thud, and the
 *  seconds it then takes to sink away, leaving the chunks. */
const lieSeconds = 3;
const sinkSeconds = 1.5;
/** Metres a trunk sinks as it goes. */
const sinkDepth = 1.2;

//  Written in place each frame.
const across = new Vector3();
const turn = new Quaternion();
const tilt: Tilt = { x: 0, z: 0 };

/** A tree of the gathering's look while it is struck or falls: turned about its foot
 *  by each hit's shake, or tipped over by its fall, landing with
 *  `FallLanding`, lying a while, then sinking away. A tree felled before
 *  this page saw it shows its stump alone. */
function TreeMotion({
    tree,
    state,
    look,
}: {
    tree: GatherTree;
    state: FelledState;
    look: StandLookResult;
}) {
    const world = useWorld();
    const pivotRef = useRef<Group>(null);
    const [isGone, setIsGone] = useState(false);
    const local = useMemo(
        //  Its band's tint kept, so a burnt tree keeps its char as it shakes
        //  and falls.
        (): InstancePlacement[] => [
            { ...tintTree(tree.placement, tree.model), position: [0, 0, 0] },
        ],
        [tree.placement, tree.model],
    );
    const [x, y, z] = tree.placement.position;
    const isStanding = state.health > 0;
    //  Standing, no level casts, since a level's own flag wins over the
    //  batch's: the stand-in casts its shadow until it falls.
    const levels = useMemo(
        () =>
            isStanding
                ? look.levels.map((level) => ({ ...level, castShadow: false }))
                : look.levels,
        [isStanding, look.levels],
    );
    useFrame(({ clock }) => {
        const group = pivotRef.current;
        if (!group) return;
        const motion = state.entity
            ? readNodeMotion(world, state.entity)
            : undefined;
        const now = clock.elapsedTime;
        if (!isStanding && (!motion || motion.felledAtSeconds < 0)) {
            group.visible = false;
            return;
        }
        //  The axis across the tilt, which tips the trunk along it.
        readTilt(motion, now, tilt);
        const radians = Math.hypot(tilt.x, tilt.z);
        if (radians > 1e-9) {
            across.set(tilt.z / radians, 0, -tilt.x / radians);
            group.quaternion.copy(turn.setFromAxisAngle(across, radians));
        } else group.quaternion.identity();
        group.position.set(x, y, z);
        group.visible = true;
        if (isStanding || !motion) return;
        const sinking =
            now - motion.felledAtSeconds - treeFallSeconds - lieSeconds;
        group.position.y =
            y - MathUtils.clamp(sinking / sinkSeconds, 0, 1) * sinkDepth;
        if (sinking > sinkSeconds && !isGone) setIsGone(true);
    });
    if (isGone && !isStanding) return null;
    return (
        <>
            <group ref={pivotRef} position={[x, y, z]}>
                {/* It shakes and falls, so it stands out of the static
                    set: a still copy that moved dropped the sun's cached
                    map on every hit. Standing, its shadow is the struck
                    batch's; falling, it casts where live cascades draw. */}
                <InstancedModel
                    model={look.file}
                    instances={local}
                    collider={false}
                    material={look.material}
                    levels={levels}
                    static={false}
                    castShadow={!isStanding}
                />
            </group>
            {!isStanding && state.entity && <FallLanding node={state.entity} />}
        </>
    );
}

//  No tree is under the hatchet in a scene with no gathering.
const noneFelled: ReadonlyMap<string, FelledState> = new Map();

/** The gathering's trees, whole, for a scene that draws the forest's
 *  dressing with no gathering, such as the night's benches: the dressing
 *  leaves the marked trees out, so without this the stand would lose a
 *  tree in five and its cover, and a bench would not pay for the Deep's
 *  node trunks. With no node entities, those trunks stand no solid. */
export function ForestGatherTrees() {
    const surface = useTrait(useQueryFirst(GroundTrait), GroundTrait)?.surface;
    const heightfield = surface && requireHeightfieldSurface(surface);
    const trees = useMemo(() => {
        if (!heightfield) return [];
        const readHeight = (x: number, z: number) =>
            heightfield.readHeightAt({ x, z });
        return listForestSites(
            {
                readHeight,
                readSlope: (x, z) => heightfield.readSlopeAt({ x, z }),
                readNormal: (x, z, out) =>
                    heightfield.readNormalAt({ x, z }, out),
                half: heightfield.size / 2,
            },
            heightfield.sea,
        ).flatMap((site): GatherTree[] => {
            const tree = placeGatherTree(site, readHeight);
            return tree ? [tree] : [];
        });
    }, [heightfield]);
    return <GatherTrees trees={trees} states={noneFelled} />;
}
