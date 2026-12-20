import {
    GroundKind,
    GroundTrait,
    LeafCards,
    useLandscapeEntity,
    useLandscapeLevel,
    useLoadingHold,
    usePixelTexture,
    useTrait,
    Views,
    type DeepReadonly,
    type GroundSurface,
    type LeafCard,
    type Position,
} from "@spawnite/engine";
import {
    useCallback,
    useEffect,
    useMemo,
    useState,
    useSyncExternalStore,
} from "react";
import { BufferAttribute, BufferGeometry } from "three";
import { KitMesh } from "../kitMesh";
import { createMeshBuilder, type Point } from "../meshes";
import {
    addTreeWood,
    LeafColor,
    measureTree,
    treeFields,
    TreeSpecies,
} from "../objects/tree";
import { grassDark } from "../painters/ground";
import { autumnLeafCard, leafCard, pineNeedles } from "../painters/nature";
import { findMapSide, measureOuterForest } from "./outerForest";
import { buildOuterGround, type MapSide } from "./outerGround";

/** A tree placed by hand on the outer ground. */
export interface OuterTree {
    /** In the Landscape's metres, centred on the map: [x, z] stands it on
     *  the outer ground as drawn, and [x, y, z] at a height of its own. */
    position:
        | readonly [x: number, z: number]
        | readonly [x: number, y: number, z: number];
    /** @defaultValue `TreeSpecies.Oak` */
    species?: TreeSpecies;
    /** @defaultValue `LeafColor.Green` */
    leaves?: LeafColor;
    /** @defaultValue 5.5 */
    height?: number;
    /** @defaultValue one rolled from its position, so adding a tree
     *  rerolls no other */
    seed?: number;
}

/** The border forest's settings. */
export interface OuterForestSettings {
    /** Metres kept clear past the edge opposite the ridge, the camera's
     *  side. Luminati keeps 5; Emberfall keeps none.
     *  @defaultValue 5 */
    frontGap?: number;
}

/** What `OuterScenery` takes. */
export interface OuterSceneryProps {
    /** Rolls the ground's noise and the forest.
     *  @defaultValue the map's seed */
    seed?: number;
    /** Metres the ground reaches past each edge.
     *  @defaultValue 170 */
    reach?: number;
    /** The side the hills and the ridge rise behind, away from the
     *  camera: the diorama camera looks north, -z.
     *  @defaultValue `MapSide.North` */
    ridge?: MapSide;
    /** The border forest, or false for none.
     *  @defaultValue `{}`, a forest */
    forest?: false | OuterForestSettings;
    /** Trees placed by hand on the outer ground, such as a row of tall
     *  oaks past the camera's edge. */
    trees?: readonly OuterTree[];
}

/** `OuterScenery`'s props with its defaults filled. */
type ResolvedSceneryProps = Required<
    Pick<OuterSceneryProps, "forest" | "trees">
> &
    Pick<OuterSceneryProps, "seed" | "reach" | "ridge">;

//  Metres the forest keeps from a map's own tree and from a placed one,
//  as the reference's reserve.
const clearOfMapTree = 1.2;
const clearOfPlacedTree = 1.8;

/** A block map's ground, which the scenery stands past, as a trait
 *  hands it: read-only. */
type BlockGround = DeepReadonly<
    Extract<GroundSurface, { kind: GroundKind.Blocks }>
>;

/** The height of the edge cell nearest a point on the map's boundary:
 *  the lowest of the cells touching it, each read at its middle across
 *  the edge, so a stair counts at its middle step. A higher cell's side
 *  face reaches the cut's base, so the ground under it leaves no gap,
 *  and a low cell between two high ones stays open past the edge. Water counts at its
 *  top, and a void cell at the cut's base. Cells are the map's own size,
 *  its width over its columns and its depth over its rows. */
export function readEdgeHeight(
    surface: Pick<
        BlockGround,
        | "isGroundAt"
        | "readHeightAt"
        | "findWaterAt"
        | "width"
        | "depth"
        | "map"
    >,
    x: number,
    z: number,
) {
    const cellX = surface.width / surface.map.cells[0].length;
    const cellZ = surface.depth / surface.map.cells.length;
    const isOnSide = Math.abs(Math.abs(x) - surface.width / 2) < 1e-6;
    const isOnEnd = Math.abs(Math.abs(z) - surface.depth / 2) < 1e-6;
    const inX = isOnSide ? (-Math.sign(x) * cellX) / 2 : 0;
    const inZ = isOnEnd ? (-Math.sign(z) * cellZ) / 2 : 0;
    let lowest = Infinity;
    //  On a line between two cells both touch it, and inside a cell that
    //  cell alone: a millimetre either way reads just those.
    for (const along of [-0.001, 0.001]) {
        const position = {
            x: x + inX + (isOnSide ? 0 : along),
            z: z + inZ + (isOnEnd ? 0 : along),
        };
        if (!surface.isGroundAt(position)) continue;
        lowest = Math.min(
            lowest,
            Math.max(
                surface.readHeightAt(position),
                surface.findWaterAt(position)?.surface ?? -Infinity,
            ),
        );
    }
    return Number.isFinite(lowest)
        ? lowest
        : surface.readHeightAt({ x: x + inX, z: z + inZ });
}

/** A seed rolled from a point, so a tree keeps its shape whatever is
 *  placed beside it. */
const rollSeedAt = (x: number, z: number) =>
    (Math.imul(Math.round(x * 100), 73856093) ^
        Math.imul(Math.round(z * 100), 19349663)) >>>
    0;

/** A tree of a grove, with the height its foot stands at. */
export interface GroveTree {
    x: number;
    y: number;
    z: number;
    species: TreeSpecies;
    leaves: LeafColor;
    height: number;
    seed: number;
}

const moveBy = (
    [x, y, z]: readonly number[],
    [byX, byY, byZ]: Point,
): Position => [x + byX, y + byY, z + byZ];

/** A grove's wood by texture and its cards by leaf colour, merged. */
export function buildGrove(trees: readonly GroveTree[]) {
    const builder = createMeshBuilder();
    const cards = { green: [] as LeafCard[], autumn: [] as LeafCard[] };
    for (const tree of trees) {
        //  The tree's schema refuses what a map entry would, such as a
        //  pine in autumn.
        const fields = treeFields.parse({
            species: tree.species,
            leaves: tree.leaves,
            height: tree.height,
            fallenLeaves: false,
            collider: false,
        });
        const measured = measureTree(fields, tree.seed);
        const foot: Point = [tree.x, tree.y, tree.z];
        builder.setGround(tree.y);
        addTreeWood(builder, fields, measured, foot);
        const into =
            fields.leaves === LeafColor.Autumn ? cards.autumn : cards.green;
        for (const card of measured.cards)
            into.push({
                ...card,
                position: moveBy(card.position, foot),
                //  A card's normal points out from its crown's centre, so
                //  the centre moves with it.
                crownCenter: moveBy(card.crownCenter, foot),
            });
    }
    return { parts: builder.build(), cards };
}

/** The ground and the groves, built once for each map, edge and setting. */
function buildScenery(
    surface: BlockGround,
    { seed, reach, ridge, forest, trees }: ResolvedSceneryProps,
) {
    const rolled = seed ?? surface.map.seed;
    const ground = buildOuterGround({
        width: surface.width,
        depth: surface.depth,
        seed: rolled,
        ...(reach !== undefined && { reach }),
        ...(ridge !== undefined && { ridge }),
        cellSize: [
            surface.width / surface.map.cells[0].length,
            surface.depth / surface.map.cells.length,
        ],
        readEdgeHeight: (x, z) => readEdgeHeight(surface, x, z),
    });
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(ground.position, 3));
    geometry.setAttribute("color", new BufferAttribute(ground.color, 3));
    geometry.setAttribute("uv", new BufferAttribute(ground.uv, 2));
    geometry.setIndex(new BufferAttribute(ground.index, 1));
    geometry.computeVertexNormals();
    geometry.computeBoundingSphere();
    const placed = trees.map(({ position, ...tree }): GroveTree => {
        const [x, z] = [position[0], position.at(-1) ?? 0];
        return {
            x,
            z,
            y: position.length === 3 ? position[1] : ground.readHeight(x, z),
            species: tree.species ?? TreeSpecies.Oak,
            leaves: tree.leaves ?? LeafColor.Green,
            height: tree.height ?? 5.5,
            seed: tree.seed ?? rollSeedAt(x, z),
        };
    });
    const groups = new Map<MapSide, GroveTree[]>();
    if (forest) {
        const mapTrees = Object.values(surface.map.props)
            .filter((prop) => "kind" in prop && prop.kind === "tree")
            .map(({ position }) => ({
                x: position[0],
                z: position.at(-1) ?? 0,
                radius: clearOfMapTree,
            }));
        const forestTrees = measureOuterForest({
            width: surface.width,
            depth: surface.depth,
            seed: rolled,
            ...(ridge !== undefined && { ridge }),
            ...(reach !== undefined && { reach }),
            ...forest,
            clearOf: [
                ...mapTrees,
                ...placed.map(({ x, z }) => ({
                    x,
                    z,
                    radius: clearOfPlacedTree,
                })),
            ],
        });
        for (const { side, ...tree } of forestTrees)
            groups.set(side, [
                ...(groups.get(side) ?? []),
                { ...tree, y: ground.readHeight(tree.x, tree.z) },
            ]);
    }
    //  Placed trees join the side they stand past.
    for (const tree of placed) {
        const side = findMapSide(surface, tree);
        groups.set(side, [...(groups.get(side) ?? []), tree]);
    }
    return {
        geometry,
        groves: [...groups].map(([side, trees]) => ({
            side,
            ...buildGrove(trees),
        })),
    };
}

const noCleanup = () => undefined;

//  A scene's defaults, kept as one value each so the scenery builds once.
const noTrees: readonly OuterTree[] = [];
const defaultForest: OuterForestSettings = {};

/** Luminati's outer scenery, rebuilt: a hilly ground past a block map's
 *  edges out to 170 m with a ridge behind it, and a border forest merged
 *  by side, so the camera at the map's edge never meets the cut. A scene
 *  mounts it under its `Landscape`. It draws on a page alone, nothing on
 *  an interior, and builds again when an edit moves the map's edge. */
export function OuterScenery({
    seed,
    reach,
    ridge,
    forest = defaultForest,
    trees = noTrees,
}: OuterSceneryProps) {
    return (
        <Views>
            <OuterSceneryView {...{ seed, reach, ridge, forest, trees }} />
        </Views>
    );
}

function OuterSceneryView(props: ResolvedSceneryProps) {
    const { seed, reach, ridge, forest, trees } = props;
    const surface = useTrait(useLandscapeEntity(), GroundTrait)?.surface;
    if (surface && surface.kind !== GroundKind.Blocks)
        throw new Error(
            "OuterScenery stands past a block map's edge, and this Landscape's map is a heightfield: give the Landscape a block map, or leave OuterScenery out.",
        );
    //  The level as it stands, so the map builder's interior toggle hides
    //  the scenery and its toggle back shows it, with the scene mounted.
    const isInterior = useLandscapeLevel()?.interior === true;
    const subscribe = useCallback(
        (listener: () => void) => surface?.subscribe(listener) ?? noCleanup,
        [surface],
    );
    const version = useSyncExternalStore(
        subscribe,
        () => surface?.version ?? 0,
    );
    //  What the scenery is built from, a new value for each build.
    const wanted = useMemo(
        () =>
            surface && !isInterior
                ? { surface, seed, reach, ridge, forest, trees }
                : null,
        //  The version stands for the map's cells, which the surface reads
        //  live, so an edit at the edge moves the seam.
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [surface, version, isInterior, seed, reach, ridge, forest, trees],
    );
    const [built, setBuilt] = useState<ReturnType<typeof buildScenery>>();
    const [failure, setFailure] = useState<{ error: unknown }>();
    //  The build runs in a task of its own after the frame that follows
    //  the mount, so the scene's mount task is shorter by it and the two
    //  never share a frame. The first build holds the load, so the
    //  scenery joins the scene's compile and stands before the screen
    //  lifts. A rebuild after an edit keeps the last one drawn until it
    //  lands. ponytail: the build still runs on the main thread, as no
    //  game can start a worker job yet; one would take it off the load.
    useEffect(() => {
        if (!wanted) return;
        const { surface, ...props } = wanted;
        let timer: ReturnType<typeof setTimeout> | undefined;
        const frame = requestAnimationFrame(() => {
            timer = setTimeout(() => {
                try {
                    setBuilt(buildScenery(surface, props));
                } catch (error) {
                    setFailure({ error });
                }
            });
        });
        return () => {
            cancelAnimationFrame(frame);
            clearTimeout(timer);
        };
    }, [wanted]);
    useLoadingHold("the outer scenery", Boolean(wanted) && !built);
    const green = usePixelTexture(leafCard).map;
    const autumn = usePixelTexture(autumnLeafCard).map;
    //  A build that throws reaches the scene's error boundary, as it did
    //  when it ran in the render, rather than holding the load for good.
    if (failure) throw failure.error;
    const scenery = wanted && built;
    if (!scenery) return null;
    return (
        <group>
            <KitMesh
                texture={grassDark}
                geometry={scenery.geometry}
                castShadow={false}
            />
            {scenery.groves.map(({ side, parts, cards }) => (
                <group key={side}>
                    {parts.map(({ texture, geometry }) => (
                        <KitMesh
                            key={texture.name}
                            texture={texture}
                            geometry={geometry}
                            cutout={texture === pineNeedles}
                            castShadow={false}
                        />
                    ))}
                    {/* Past the map's edge, where no character stands. */}
                    {cards.green.length > 0 && (
                        <LeafCards
                            cards={cards.green}
                            map={green}
                            castShadow={false}
                            decoration
                        />
                    )}
                    {cards.autumn.length > 0 && (
                        <LeafCards
                            cards={cards.autumn}
                            map={autumn}
                            castShadow={false}
                            decoration
                        />
                    )}
                </group>
            ))}
        </group>
    );
}
