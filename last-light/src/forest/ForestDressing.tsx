import { useFrame } from "@react-three/fiber";
import { memo, useEffect, useMemo, useState } from "react";
import { graniteModels, listValleyGranite } from "./granite";
//  The forest's models by their files, with the colliders their manifest
//  baked, which a room that loads this scene alone reads too.
import "../models";
import { DataTexture, LinearFilter, RedFormat } from "three";
import {
    GroundTrait,
    InstancedModel,
    type DetailLevel,
    type ModelCollider,
    type ModelMaterial,
    useQueryFirst,
    useTrait,
    type InstancePlacement,
    QualityGroup,
    QualityLevel,
    useActiveQualityLevel,
    useHeadless,
    useWorld,
    useLoadingHold,
    type World,
    hashNumbers,
    requireHeightfieldSurface,
    type DeepReadonly,
    type HeightfieldSurface,
} from "@spawnite/engine";
import { fallenLogLevels, fallenLogModel } from "./fallenLog";
import { graniteBoulder } from "../content/granite";
import { gameMap } from "../lantern/valley";
import { forestEdge } from "../maps/forestEdgeBiome";
import {
    bakeFelledCanopy,
    installForestCanopy,
    setCanopyClearings,
    writeForestCanopy,
} from "./forestCanopy";
import {
    isInClearing,
    readClearingCells,
    type Clearing,
} from "../gathering/clearing";
import { useClearings } from "../gathering/useClearings";
import {
    keepSmallGrowth,
    listSmallGrowthSpots,
} from "../gathering/smallGrowth";
import {
    ClearingShrink,
    type ClearingShrinkSet,
    type ClearingShrinkSource,
} from "./ClearingShrink";
import { plantDirectly, plantInWorker } from "./forestWorker";
import { readStandFileLook } from "./standLooks";
import {
    FarTreeKind,
    farTreeKinds,
    framingLeft,
    framingRight,
} from "./forestPlanting";
import { type DressingPlanting, readKeptCanopy } from "./forestTransfer";
import {
    liftedCrown,
    readStandFile,
    readStandPaint,
    standFiles,
} from "./standTrees";
import { readBand } from "../gathering/bands";
import {
    Burn,
    deadWoodTint,
    readBandBurn,
    readBurnTint,
    readYoungBurnTint,
} from "../deep/burn";
import { floorRock } from "./floorMaterials";
import { preloadDeadwoodMaps } from "./propMaterials";
import models from "../models.json";
import {
    backdropLevels,
    listCoverLevels,
    foldPaintLevels,
    listFarStandLevels,
    lowStandLevels,
    paintedSpruces,
    readBurntYoung,
    standLevels,
    valleyLevels,
} from "./treeLevels";

//  The forest edge's trees, plants and stones, each kind one instanced
//  draw. The map's scatter takes only the engine's six kinds, so a game's
//  own models stand here: the biome's rules (`biome.ts`) place them over
//  the whole map, and the hero clearing is placed by hand. The clearing's
//  points are sown in the shot's own frame, the map turned a half turn,
//  and read in the view's: metres right of the spot and ahead of it, as
//  the player's camera first looks.

/** Metres the light mask spans along each side, the whole map, centred
 *  on the line's centre, and its texels along each side. */
export const lightMaskSize = 600;
const lightMaskTexels = 512;
/** Last Light's line as a light mask: the light within 200 m of the map's
 *  middle and the dark past it, a distance ramp 0.5 on the line over the
 *  biome's 4 m ramp, as the light mask's boundary reads it. The first
 *  texel is the map's -x, -z corner; rows run along +z. The scene draws
 *  none yet: the dark waits on the world, the map and the spawn. */
export function createLightMask(): DataTexture {
    const texture = new DataTexture(
        forestEdge.writeLightMask(lightMaskSize, lightMaskTexels),
        lightMaskTexels,
        lightMaskTexels,
        RedFormat,
    );
    texture.magFilter = LinearFilter;
    texture.minFilter = LinearFilter;
    texture.needsUpdate = true;
    return texture;
}

/** Each framing spruce's trunk radius at its foot, from the rebaked hull. */
const framingTrunkRadius: Record<string, number> = {
    [framingLeft]: 0.57,
    [framingRight]: 0.6,
};

//  Anything that can hide a character, a tree, a sapling or a rock,
//  keeps the engine's level cross-fade, which draws both levels whole and
//  so hides at least what either does through it. A plant tall enough to
//  hide a crouching character, a sapling or a young spruce, takes
//  no cull distance: it draws at every distance and only changes level, so
//  none appears as a player walks up to it. Unreal's foliage types and
//  Unity's LOD groups cull small plants by distance or by screen height; a
//  3.8 m spruce culled at the room's interest radius stood 60 to 105 px
//  tall at 1080p past it and popped in. Its far level carries the cost.
/** Metres from the camera within which the young growth casts the sun's
 *  live shadow. The far shadow map keeps the shadow past the cascades. */
const shadowRing = 10;

/** Metres from the camera past which a boulder draws its far level: the
 *  same rock with a quarter of the triangles, grown 2% so it stands round
 *  the near one, so a boulder that hides a character keeps its cover. */
const graniteFar = 30;

/** The frame's near pine on the left edge: the stand's pine on a
 *  monumental trunk, its lowest boughs over the spawn view's top left
 *  (`scripts/trees/painted_spruce_variants.py`). */
const heroPine = "assets/forest/hero-pine.glb";

/** A framing spruce stands as its trunk, a cylinder of its foot's radius,
 *  as the stand's spruces stand, so a player walks under its crown. */
const createTrunkCollider = (name: keyof typeof models): ModelCollider => {
    const { height } = models[name].capsule;
    return {
        shape: { type: "cylinder", radius: framingTrunkRadius[name], height },
        offset: [0, height / 2, 0],
    };
};

/** The far stand's crowns: the backdrop's layered spruces, cones of
 *  pads on the fewest segments, so the far slopes across the lake read as
 *  soft dark masses as the reference's do, where the open pines read as
 *  red trunks with small crowns. They cast the sun's shadow, and turn to
 *  their canopy level past `backdropLevels.canopy`. */
const farTrees: Record<FarTreeKind, string> = {
    [FarTreeKind.Spruce]: "assets/forest/spruce-backdrop-a-v2-far.glb",
    [FarTreeKind.OldSpruce]: "assets/forest/spruce-backdrop-b-v2-far.glb",
    [FarTreeKind.FramingSpruce]: "assets/forest/spruce-backdrop-a-v2-far.glb",
};

/** `levels` behind a level of `model` itself at the near ring that casts
 *  none, each casting none: the plant draws as it did, and its shadow
 *  stops at the ring. */
const listRingLevels = (
    model: string,
    material: ModelMaterial | undefined,
    levels: readonly DetailLevel[] = [],
): DetailLevel[] => [
    { model, distance: shadowRing, castShadow: false, material },
    ...levels.map((level) => ({ ...level, castShadow: false })),
];

const graniteLevels = graniteModels.map((model): DetailLevel[] => [
    {
        model: model.replace(".glb", "-far.glb"),
        distance: graniteFar,
        material: floorRock,
    },
]);

const lowLevels = [QualityLevel.Minimum, QualityLevel.Low];

/** Each ground's plantings, by the world and the end each was planted
 *  for, kept while the ground lives: a room's at once, a page's when its
 *  worker answers. A dev page's StrictMode calls a render's memo and a
 *  mount's effects twice by design, so the second call takes the first's
 *  planting rather than planting again, 1.7 s and more on the forest edge. */
const plantings = new WeakMap<
    DeepReadonly<HeightfieldSurface>,
    {
        world: World;
        isHeadless: boolean;
        planting: DressingPlanting | Promise<DressingPlanting>;
    }[]
>();

/** The forest planted on `surface` for `world` and the end: the kept
 *  planting, or a new one from `plant`. */
function plantOnce<
    Planting extends DressingPlanting | Promise<DressingPlanting>,
>(
    surface: DeepReadonly<HeightfieldSurface>,
    world: World,
    isHeadless: boolean,
    plant: () => Planting,
): Planting {
    const kept = plantings.get(surface) ?? [];
    const found = kept.find(
        (planting) =>
            planting.world === world && planting.isHeadless === isHeadless,
    );
    if (found) return found.planting as Planting;
    const planting = plant();
    const entry = { world, isHeadless, planting };
    plantings.set(surface, [...kept, entry]);
    //  A planting that failed is forgotten, so the scene's next mount
    //  plants again rather than taking the old failure.
    if (planting instanceof Promise)
        planting.catch(() =>
            plantings.set(
                surface,
                (plantings.get(surface) ?? []).filter((kept) => kept !== entry),
            ),
        );
    return planting;
}

/** The two paints a living tree draws in: the woods' inside the line and
 *  the Deep's past it, each one draw a kind, the bands past the first
 *  told apart by each copy's tint. */
const burns = [Burn.None, Burn.Foot] as const;

/** The burn a placement's band burned with. */
const readPlacementBurn = (tree: InstancePlacement) => {
    const [x, , z] = tree.position as readonly number[];
    return readBandBurn(readBand(x, z));
};

/** `trees` split into the woods' and the Deep's, each copy past band 1
 *  tinted by its band's burn and its own place. */
function splitByBurn(
    trees: readonly InstancePlacement[],
    readTint: typeof readBurnTint = readBurnTint,
): Record<(typeof burns)[number], InstancePlacement[]> {
    const byBurn = { [Burn.None]: [], [Burn.Foot]: [] } as Record<
        (typeof burns)[number],
        InstancePlacement[]
    >;
    for (const tree of trees) {
        const burn = readPlacementBurn(tree);
        if (burn === Burn.None) {
            byBurn[Burn.None].push(tree);
            continue;
        }
        const [x, , z] = tree.position as readonly number[];
        const tint = readTint(burn, hashNumbers(x, z));
        byBurn[Burn.Foot].push(tint ? { ...tree, tint } : tree);
    }
    return byBurn;
}

/** Each file's copies past and inside the line in one list, every model
 *  `readFile` draws from it under each burn, each copy's variant the paint
 *  `readPaint` gives its model and burn, so a file is one set whatever its
 *  paints. */
function gatherByFile(
    byName: Readonly<
        Record<string, Record<(typeof burns)[number], InstancePlacement[]>>
    >,
    readFile: (name: string) => string = (name) => name,
    readPaint: (name: string, burn: Burn) => number = (_, burn) =>
        burns.indexOf(burn as (typeof burns)[number]),
): Record<string, InstancePlacement[]> {
    const byFile: Record<string, InstancePlacement[]> = {};
    for (const [name, byBurn] of Object.entries(byName))
        for (const burn of burns) {
            const variant = readPaint(name, burn);
            const kept = (byFile[readFile(name)] ??= []);
            for (const tree of byBurn[burn])
                kept.push(
                    variant === 0 ? tree : { ...tree, variantIndex: variant },
                );
        }
    return byFile;
}

/** Each model's trees split as `splitByBurn` splits them. */
function splitEachByBurn(
    standTrees: Readonly<Record<string, readonly InstancePlacement[]>>,
    readTint: typeof readBurnTint = readBurnTint,
): Record<string, Record<(typeof burns)[number], InstancePlacement[]>> {
    return Object.fromEntries(
        Object.entries(standTrees).map(([name, trees]) => [
            name,
            splitByBurn(trees, readTint),
        ]),
    );
}

/** Each log past the line is charred by its tint over its own paint. */
const charLogs = (trees: readonly InstancePlacement[]) =>
    trees.map((tree) =>
        readPlacementBurn(tree) === Burn.None
            ? tree
            : { ...tree, tint: deadWoodTint },
    );

/** The young growth a home's land clears. */
interface YoungLists {
    burntGrowth: Record<string, InstancePlacement[]>;
    burntRegeneration: Record<string, InstancePlacement[]>;
}

/** Metres per cell of a young list's placement index. */
const youngCellSize = 16;

interface YoungCopy {
    index: number;
    x: number;
    z: number;
}

interface YoungCell {
    x: number;
    z: number;
    copies: YoungCopy[];
}

type YoungCells = Map<string, YoungCell>;
const youngCells = new WeakMap<InstancePlacement[], YoungCells>();

const cellAt = (value: number) => Math.floor(value / youngCellSize);
const cellKey = (x: number, z: number) => x + "," + z;

function readYoungCells(copies: InstancePlacement[]): YoungCells {
    const cached = youngCells.get(copies);
    if (cached) return cached;
    const cells: YoungCells = new Map();
    for (const [index, copy] of copies.entries()) {
        const [x, , z] = copy.position;
        const cellX = cellAt(x);
        const cellZ = cellAt(z);
        const key = cellKey(cellX, cellZ);
        let cell = cells.get(key);
        if (!cell) {
            cell = { x: cellX, z: cellZ, copies: [] };
            cells.set(key, cell);
        }
        cell.copies.push({ index, x, z });
    }
    youngCells.set(copies, cells);
    return cells;
}

function indexYoungLists(lists: YoungLists) {
    for (const copies of [
        ...Object.values(lists.burntGrowth),
        ...Object.values(lists.burntRegeneration),
    ])
        readYoungCells(copies);
}

function findClearedCopies(
    copies: InstancePlacement[],
    clearings: readonly Clearing[],
): number[] {
    const cells = readYoungCells(copies);
    const hits = new Set<number>();
    for (const clearing of clearings) {
        const [minX, maxX, minZ, maxZ] = readClearingCells(
            clearing,
            youngCellSize,
        );
        const disc = [clearing];
        const visit = (cell: YoungCell) => {
            for (const { index, x, z } of cell.copies)
                if (isInClearing(x, z, disc)) hits.add(index);
        };
        if ((maxX - minX + 1) * (maxZ - minZ + 1) <= cells.size) {
            for (let x = minX; x <= maxX; x++) {
                for (let z = minZ; z <= maxZ; z++) {
                    const cell = cells.get(cellKey(x, z));
                    if (cell) visit(cell);
                }
            }
        } else {
            for (const cell of cells.values())
                if (
                    cell.x >= minX &&
                    cell.x <= maxX &&
                    cell.z >= minZ &&
                    cell.z <= maxZ
                )
                    visit(cell);
        }
    }
    return [...hits].sort((first, second) => first - second);
}

/** `copies` without those at `cleared`, ascending indices. */
function keepOff(copies: InstancePlacement[], cleared: readonly number[]) {
    const kept = new Array<InstancePlacement>(copies.length - cleared.length);
    let from = 0;
    let to = 0;
    for (const index of cleared) {
        while (from < index) kept[to++] = copies[from++];
        from++;
    }
    while (from < copies.length) kept[to++] = copies[from++];
    return kept;
}

/** Each young list's last filtered list, off the clearings and on them,
 *  with the copies it left out or kept: a later home's clearing that
 *  takes none of a list's copies hands its set the same list, which then
 *  renders nothing. */
const filteredOff = new WeakMap<InstancePlacement[], FilteredList>();
const filteredOn = new WeakMap<InstancePlacement[], FilteredList>();

interface FilteredList {
    cleared: number[];
    copies: InstancePlacement[];
}

function filterYoungLists<Lists extends YoungLists>(
    lists: Lists,
    clearings: readonly Clearing[],
    keepCleared: boolean,
): Lists {
    const filtered = keepCleared ? filteredOn : filteredOff;
    const keep = (copies: InstancePlacement[]) => {
        const cleared = findClearedCopies(copies, clearings);
        if (cleared.length === (keepCleared ? copies.length : 0)) return copies;
        const held = filtered.get(copies);
        if (
            held &&
            held.cleared.length === cleared.length &&
            held.cleared.every((index, at) => index === cleared[at])
        )
            return held.copies;
        const kept = keepCleared
            ? cleared.map((index) => copies[index])
            : keepOff(copies, cleared);
        filtered.set(copies, { cleared, copies: kept });
        return kept;
    };
    const keepEach = (byName: Record<string, InstancePlacement[]>) =>
        Object.fromEntries(
            Object.entries(byName).map(([name, copies]) => [
                name,
                keep(copies),
            ]),
        );
    return {
        ...lists,
        burntGrowth: keepEach(lists.burntGrowth),
        burntRegeneration: keepEach(lists.burntRegeneration),
    };
}

/** Young growth still standing outside the clearings. */
export function keepOffClearings<Lists extends YoungLists>(
    lists: Lists,
    clearings: readonly Clearing[],
): Lists {
    return clearings.length === 0
        ? lists
        : filterYoungLists(lists, clearings, false);
}

/** Young growth on the clearings, in draw order. */
export function keepOnClearings(
    lists: YoungLists,
    clearings: readonly Clearing[],
): YoungLists {
    return filterYoungLists(lists, clearings, true);
}

/** A young growth model's look at a quality: its paint by each copy's
 *  burn, its levels and whether it casts. */
type YoungLook = ReturnType<typeof readYoungLook>;

function readYoungLook(name: string, low: boolean) {
    const plantShadows = !low;
    const model = `assets/forest/${name}.glb`;
    //  The living paint and the Deep's, by each copy's burn.
    const leaves = burns.map((burn) => {
        const paint = readBurntYoung(name, burn);
        return low ? paint.low : paint.high;
    });
    return {
        model,
        variants: leaves,
        castShadow: plantShadows,
        levels: foldPaintLevels(
            leaves.map((paint) => {
                const levels = listCoverLevels(model, paint);
                //  The ring's own level only where the plants cast: Low
                //  draws none.
                return plantShadows
                    ? listRingLevels(model, paint, levels)
                    : [...(levels ?? [])];
            }),
        ),
    };
}

/** The draws for the young growth in `lists`, each in the look `readLook`
 *  hands for its model's name. */
function listYoungSets(
    lists: YoungLists,
    readLook: (name: string) => YoungLook,
): ClearingShrinkSet[] {
    return [
        ...Object.entries(lists.burntGrowth).map(
            ([name, instances]) => ["growth", name, instances] as const,
        ),
        ...Object.entries(lists.burntRegeneration).map(
            ([name, instances]) => ["regeneration", name, instances] as const,
        ),
    ].flatMap(([group, name, instances]): ClearingShrinkSet[] =>
        instances?.length
            ? [
                  {
                      id: `${group}-${name}`,
                      model: readLook(name).model,
                      instances,
                      variants: readLook(name).variants,
                      groundCover: true,
                      collider: false,
                      castShadow: readLook(name).castShadow,
                      levels: readLook(name).levels,
                  },
              ]
            : [],
    );
}

/** A set that renders again only where a prop changed, so a planting that
 *  leaves a young set's copies as they were renders nothing of it. */
const SteadyInstancedModel = memo(InstancedModel);

/** Crowns a frame whose canopy texels a fell or a home's land changed are
 *  written again, so a planting's young crowns leave the canopy's shade
 *  over a few frames rather than all in its own. */
const canopyConesAFrame = 2;

/** Writes the canopy's changed crowns a few a frame, on a page alone. */
//  ponytail: a pace of the game's own, with no budget in milliseconds; the
//  engine's page-wide frame budget would take this slice beside its own.
function CanopyBaker() {
    useFrame(() => bakeFelledCanopy(canopyConesAFrame));
    return null;
}

const noClearingSets: readonly ClearingShrinkSet[] = [];
const noClearingSources: readonly ClearingShrinkSource[] = [];

export function ForestDressing() {
    const groundSurface = useTrait(
        useQueryFirst(GroundTrait),
        GroundTrait,
    )?.surface;
    //  The forest stands on a heightfield, whose size the biome spans.
    const surface = groundSurface && requireHeightfieldSurface(groundSurface);
    //  Low foliage stops casting nearby shadows and draws the stand's far levels sooner.
    const low = lowLevels.includes(useActiveQualityLevel(QualityGroup.Foliage));
    const isHeadless = useHeadless();
    //  Started as the forest first renders, so the dead wood's painted maps
    //  load beside the planting, as the engine's texture hooks start a load
    //  in the render that asks for it. A room draws nothing and asks none.
    if (!isHeadless) preloadDeadwoodMaps();
    const world = useWorld();
    //  The room needs the colliders for its first step. The page plants
    //  in a worker beside its other loading work.
    const roomPlanting = useMemo(
        () =>
            surface && isHeadless
                ? plantOnce(surface, world, true, () => plantDirectly(surface))
                : undefined,
        [surface, isHeadless, world],
    );
    const [pagePlanting, setPagePlanting] = useState<{
        surface: DeepReadonly<HeightfieldSurface>;
        planting: DressingPlanting;
    }>();
    //  A planting that threw on the page fails the scene in its render, as
    //  it did before the worker, rather than holding the loading screen.
    const [plantingFailure, setPlantingFailure] = useState<Error>();
    useEffect(() => {
        if (!surface || isHeadless) return;
        let isMounted = true;
        plantOnce(surface, world, false, () => plantInWorker(surface)).then(
            (planting) => {
                if (isMounted) setPagePlanting({ surface, planting });
            },
            (error: Error) => {
                if (isMounted) setPlantingFailure(error);
            },
        );
        return () => {
            isMounted = false;
        };
    }, [surface, isHeadless, world]);
    if (plantingFailure) throw plantingFailure;
    const planted = isHeadless
        ? roomPlanting
        : pagePlanting && pagePlanting.surface === surface
          ? pagePlanting.planting
          : undefined;
    //  The loading screen holds until the forest stands, so it never lifts
    //  on a forest that pops in and builds its shaders in play.
    useLoadingHold(
        "the forest's dressing",
        surface !== undefined && planted === undefined,
    );

    //  The canopy a page's light reads, written or installed where the
    //  page's entry filled its slot: a room loads no page entry, so it
    //  builds none. An effect, not a memo, since a dev page's StrictMode
    //  calls a render's memos twice, and the write takes most of a second
    //  on the valley. Each is taken once.
    useEffect(() => {
        const canopy = planted?.canopy;
        if (!canopy || !surface) return;
        const { source, installed } = canopy;
        canopy.source = undefined;
        canopy.installed = undefined;
        if (source) writeForestCanopy(source);
        if (installed)
            installForestCanopy(
                installed.written,
                readKeptCanopy(surface, installed.kept),
            );
    }, [planted, surface]);

    const placements = useMemo(() => {
        if (!planted) return undefined;
        const lists = {
            ...planted.lists,
            farStandPlacements: planted.farStands[low ? "low" : "high"],
            standByFile: gatherByFile(
                splitEachByBurn(planted.lists.standTrees),
                readStandFile,
                readStandPaint,
            ),
            burntGrowth: gatherByFile(
                splitEachByBurn(planted.lists.growth, readYoungBurnTint),
            ),
            burntRegeneration: gatherByFile(
                splitEachByBurn(
                    planted.lists.regenerationPlacements,
                    readYoungBurnTint,
                ),
            ),
            burntLogs: charLogs(planted.lists.logs),
            valleyGranite:
                gameMap === "valley" ? listValleyGranite(planted.lists) : [],
        };
        indexYoungLists(lists);
        return lists;
    }, [planted, low]);

    //  The young growth on each home's land left out, and what a planting
    //  this page saw cleared, which shrinks once.
    const held = useClearings();
    const shown = useMemo(
        () => placements && keepOffClearings(placements, held.clearings),
        [placements, held],
    );
    //  The cleared young crowns leave the page's canopy too.
    useEffect(() => setCanopyClearings(held.clearings), [held]);
    //  The small growth it draws, which a swing aims at and refuses.
    useEffect(
        () =>
            planted && !isHeadless
                ? keepSmallGrowth(world, listSmallGrowthSpots(planted.lists))
                : undefined,
        [planted, isHeadless, world],
    );
    const shrinking = useMemo(() => {
        if (!placements || held.fresh.length === 0 || isHeadless)
            return undefined;
        return keepOnClearings(placements, held.fresh);
    }, [placements, held, isHeadless]);

    //  Each young model's look, read once a quality, so a set whose
    //  copies stay as they were keeps every prop.
    const readLook = useMemo(() => {
        const looks = new Map<string, YoungLook>();
        return (name: string) => {
            let look = looks.get(name);
            if (!look) looks.set(name, (look = readYoungLook(name, low)));
            return look;
        };
    }, [low]);
    //  A shrink set for each young growth the map places, kept mounted
    //  from the load, so a planting mounts none.
    const youngSources = useMemo(
        (): readonly ClearingShrinkSource[] =>
            placements && !isHeadless
                ? listYoungSets(placements, readLook).map(
                      ({ instances: _instances, ...source }) => source,
                  )
                : noClearingSources,
        [placements, isHeadless, readLook],
    );
    const youngSets = useMemo(
        () => (shown ? listYoungSets(shown, readLook) : []),
        [shown, readLook],
    );
    const shrinkingSets = useMemo(
        () => (shrinking ? listYoungSets(shrinking, readLook) : noClearingSets),
        [shrinking, readLook],
    );
    //  The stand's sets, the same elements while the placements and the
    //  quality stand, so a planting renders none of them again.
    const stand = useMemo(
        () =>
            placements && (
                <>
                    <InstancedModel
                        model={`assets/forest/${framingRight}.glb`}
                        collider={createTrunkCollider(framingRight)}
                        instances={placements.rightFramePlacement}
                        material={
                            low
                                ? paintedSpruces.valley.low
                                : paintedSpruces.valley.near
                        }
                        levels={
                            low
                                ? lowStandLevels(
                                      framingRight,
                                      paintedSpruces.valley,
                                  )
                                : valleyLevels(
                                      framingRight,
                                      paintedSpruces.valley,
                                  )
                        }
                    />
                    <InstancedModel
                        model={heroPine}
                        instances={placements.hero}
                        material={
                            low
                                ? paintedSpruces.hero.low
                                : paintedSpruces.hero.near
                        }
                    />
                    <InstancedModel
                        model={`assets/forest/${liftedCrown}.glb`}
                        instances={placements.lifted}
                        material={
                            low
                                ? paintedSpruces.old.low
                                : paintedSpruces.old.near
                        }
                        levels={
                            low
                                ? lowStandLevels(
                                      liftedCrown,
                                      paintedSpruces.old,
                                  )
                                : standLevels(liftedCrown, paintedSpruces.old)
                        }
                    />
                    <InstancedModel
                        model={`assets/forest/${framingLeft}.glb`}
                        collider={createTrunkCollider(framingLeft)}
                        instances={placements.pines}
                        material={
                            low
                                ? paintedSpruces.valley.low
                                : paintedSpruces.valley.near
                        }
                        levels={
                            low
                                ? lowStandLevels(
                                      framingLeft,
                                      paintedSpruces.valley,
                                  )
                                : valleyLevels(
                                      framingLeft,
                                      paintedSpruces.valley,
                                  )
                        }
                    />
                    {/*  One set a file, each copy in its burn's paint: an empty set
                 still costs each pass its batch's bookkeeping. */}
                    {standFiles.map((file) => {
                        const instances = placements.standByFile[file];
                        if (!instances?.length) return null;
                        const { variants, levels, collider } =
                            readStandFileLook(file, low);
                        return (
                            <InstancedModel
                                key={`stand-${file}`}
                                model={file}
                                instances={instances}
                                variants={variants}
                                levels={levels}
                                collider={collider}
                            />
                        );
                    })}
                    {/*  Past the map's edge, where no character stands, so a
                 level may stand fewer of them. */}
                    {farTreeKinds.map((kind) => (
                        <InstancedModel
                            key={kind}
                            model={farTrees[kind]}
                            decoration
                            collider={false}
                            instances={placements.farStandPlacements[kind]}
                            material={
                                low
                                    ? paintedSpruces.valley.low
                                    : paintedSpruces.valley.high
                            }
                            //  At every level, so the far shadow map shades the
                            //  valley at Low too.
                            castShadow
                            levels={listFarStandLevels(
                                farTrees[kind],
                                backdropLevels.canopy,
                                low
                                    ? paintedSpruces.valley.low
                                    : paintedSpruces.valley.high,
                            )}
                        />
                    ))}
                    <InstancedModel
                        model={fallenLogModel}
                        instances={placements.burntLogs}
                        levels={
                            gameMap === "valley" ? fallenLogLevels : undefined
                        }
                    />
                    {gameMap === "valley" && (
                        <InstancedModel
                            {...graniteBoulder}
                            instances={placements.valleyGranite}
                        />
                    )}
                    {/* The Valley pools its granite into the boulder above. */}
                    {gameMap !== "valley" &&
                        graniteModels.map((model, index) => (
                            <InstancedModel
                                key={model}
                                model={model}
                                instances={placements.granitePlacements[index]}
                                levels={graniteLevels[index]}
                            />
                        ))}
                </>
            ),
        [placements, low],
    );
    if (!placements || !shown) return null;
    return (
        <>
            {stand}
            {/* The clearing and its shrink animation share the same young growth. */}
            {youngSets.map(({ id, ...set }) => (
                <SteadyInstancedModel key={id} {...set} />
            ))}
            {!isHeadless && <CanopyBaker />}
            {!isHeadless && (
                <ClearingShrink
                    change={held.change}
                    clearings={held.clearings}
                    fresh={held.fresh}
                    sets={shrinkingSets}
                    kept={youngSources}
                />
            )}
        </>
    );
}
