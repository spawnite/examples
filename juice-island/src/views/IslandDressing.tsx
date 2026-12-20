import {
    findGroundMaterial,
    foliage,
    type GroundPosition,
    type GroundSurface,
    useWorld,
    useWorldRead,
    type InstancePlacement,
    type ModelMaterial,
    type World,
} from "@spawnite/engine";
import {
    type IslandGround,
    readIslandGround,
    useIslandSurface,
} from "./islandGround";
import { useMemo } from "react";
import { Color, MeshStandardMaterial } from "three";
import { isTrackStepEarned } from "../dock/dockBoard";
import {
    BedKind,
    dockZone,
    isInZone,
    isKeptClear,
    expansionLand,
    keptClear,
    listBedClumps,
    landBoulderSink,
    listFenceCorners,
    type LandOffset,
    listLandBoulders,
    paths,
    plots,
    readLandSpot,
    type Zone,
} from "../land/layout";
import { readJuicery } from "../juice/stations";
import { readIslandLevel } from "../juice/upgrades";
import { findOpeningLevel, IslandFeature } from "../land/levels";
import { fullIslandLevel, levelPlaces } from "../land/shores";
import { placeDockBushes } from "./DockDressing";
import { layHillCell } from "./hill";
import { type Footprint, layRock, layRockCluster } from "./rocks";
import {
    addPlacement,
    hashPoint,
    type Scatter,
    ScatterBatch,
    ScatterBatches,
} from "./scatter";

//  What stands on the island many times over, in instanced batches, one
//  draw per model mesh per batch: the island's own palms, shrubs and berry bushes, and the rock clusters the island's
//  rocks draw, laid over the island by the ground's height and its
//  distance from the
//  sea. The placements are worked out once, at the first
//  draw, from the registered map: a room draws nothing and lays none.

/** The island's greens, by the Nature Kit's material names: its teal turned
 *  to the frame's warm leaf green. */
const natureColours: Record<string, string> = {
    grass: "#5a8a2e",
    leafsGreen: "#749244",
    stone: "#b29c8a",
};

/** The Nature Kit's materials as the island draws them: every one is
 *  marked fully metallic in the files, which would draw it dark against
 *  the sky, so each copy is matte, and its teal leaves are green. */
export const natureKit: ModelMaterial = (original) => {
    const material = original.clone();
    if (material instanceof MeshStandardMaterial) {
        material.metalness = 0;
        material.roughness = 0.9;
        const colour = natureColours[original.name];
        if (colour) material.color.set(colour);
    }
    return material;
};

/** The island's own plants, each built by its script under models/. */
const palmModel = "palm";
const shrubModel = "leafy-shrub";
const flowerBushModel = "flower-bush";
const berryBushModel = "berry-bush";
/** The low clumps the frame dots over the sand: the shrub, small, so they
 *  join its batch rather than draw one of their own. */
const tuftScale = 0.45;

/** Metres between two candidate spots; each is jittered inside its cell. */
const scatterCell = 2.2;

/** Ground heights, in metres, that bound the scatter's bands: the deep
 *  water past the shallows, the water's edge, and the hill's foot. */
const deepWater = -3;
const waterEdge = -0.4;
const beachTop = 0.45;
const hillFoot = 1.5;
/** The ground's height under which no plant stands: the water's edge. */
const plantShore = 0.05;

/** The open beach of the frame's south shore, in front of the main path
 *  and the dock: past this z, and within this many metres of x = 0. */
const southBeach = 18;
const southBeachHalfWidth = 13;
/** The frame's south shore, below the bare plots, holds ferns and boulders
 *  and no palm but at its corners: past this z, palms stand only this many
 *  metres or more from x = 0. */
export const southPalmLine = 12;
export const southPalmCorner = 20;

/** The islet off the lagoon's mouth, where the map's ground rises out of
 *  the sea, and its palms: each one's offset from it and its scale. */
const islet: [x: number, z: number] = [35.8, -36];
const isletPalms: [x: number, z: number, scale: number][] = [
    [-0.9, 0.5, 0.95],
    [0.8, -0.6, 0.8],
    [0.2, 1, 0.7],
];

/** The ferns the frame dots over the open south beach's sand, which the
 *  grid's cells, most of them kept clear for the path, the dock and the
 *  pavilion, leave bare: each one's spot and scale. */
export const southFerns: [x: number, z: number, scale: number][] = [
    [-12.4, 22.2, 2.2],
    [5.4, 20.6, 2.3],
    [5.4, 25.2, 1.7],
];

/** Metres inland from the water within which the palm ring stands: the
 *  frame's palms crowd the shore, and the ground between it and the plots
 *  holds only shrubs. */
const palmRing = 6;

/** The tints a plant's leaves take, from one end of the frame's range to
 *  the other: a deep forest green, a mid green, and an olive. The
 *  engine's foliage variation reads only cut leaves, and these are solid. */
const forestTint = new Color(0.45, 0.74, 0.52);
const middleTint = new Color(0.78, 0.9, 0.72);
const oliveTint = new Color(0.94, 0.92, 0.62);
/** The models a tint varies: the flowering and berry bushes keep their
 *  blooms' and berries' colours. */
const tintedModels = new Set([palmModel, shrubModel]);

/** A tint for the plant at `x`, `z`, from forest to olive by its spot. */
export function readLeafTint(x: number, z: number) {
    const draw = hashPoint(x, z, 17) * 2;
    return draw < 1
        ? new Color().lerpColors(forestTint, middleTint, draw)
        : new Color().lerpColors(middleTint, oliveTint, draw - 1);
}

/** Where a plant stands: its spot and the ground's height there. */
interface PlantSpot {
    x: number;
    height: number;
    z: number;
}

/** A palm, stood tall as the frame's ring stands over the orchards. */
function layPalm(plants: Scatter, { x, height, z }: PlantSpot) {
    addPlacement(plants, palmModel, {
        position: [x, height, z],
        yawRadians: hashPoint(x, z, 6) * Math.PI * 2,
        scale: 0.95 + hashPoint(x, z, 7) * 0.4,
    });
}

/** Whether a rock at a footprint would stand on ground kept clear. */
function isKeptOut({ x, z, radius }: Footprint) {
    return clearZones.some((zone) => isInZone(zone, x, z, radius));
}

/** The level from which a place keeps its ground clear of plants and
 *  rocks: before it, the land it will stand on is dressed as the rest, so
 *  a small island holds no bare site. The cross path runs to the east
 *  side's gates, and the dock's beach is clear from the dock's level. */
const clearingLevels = new Map<Zone, number>([
    ...levelPlaces.map(({ zone, level }): [Zone, number] => [zone, level]),
    [paths[1], findOpeningLevel(IslandFeature.EastSide)],
    [paths[3], findOpeningLevel(IslandFeature.Dock)],
    [paths[4], findOpeningLevel(IslandFeature.Dock)],
    [dockZone, findOpeningLevel(IslandFeature.Dock)],
]);

/** Metres north and south of a point a smaller island's camera shore is
 *  read over. */
const cameraShoreReach = 7;

/** Whether `x`, `z` lies on a smaller island's shore toward the camera:
 *  the sea within reach to its south, and land to its north. */
function isCameraShore(ground: IslandGround, x: number, z: number) {
    return (
        ground.readHeightAt({ x, z: z + cameraShoreReach }) < 0 &&
        ground.readHeightAt({ x, z: z - cameraShoreReach }) > 0
    );
}

/** The zones kept clear at `level`. */
function listClearZones(level: number) {
    return keptClear.filter((zone) => (clearingLevels.get(zone) ?? 1) <= level);
}

//  ponytail: scratch the lay in progress writes before its first read, as
//  `isKeptOut` is handed on to the rocks and the hill; a lay that took
//  its level as an argument through each would lift it.
let clearZones: readonly Zone[] = keptClear;

/** The scatter's batches: the island's own plants, and the rock clusters,
 *  which the island's rocks draw with the rest. */
interface IslandScatter {
    plants: Scatter;
    rock: Scatter;
    /** The tree ferns on the hill above the fall. */
    ferns: InstancePlacement[];
}

function layScatter(world: World, ground: IslandGround): IslandScatter {
    const level = readIslandLevel(readJuicery(world));
    const isFull = level >= fullIslandLevel;
    clearZones = listClearZones(level);
    const plants: Scatter = new Map();
    const rock: Scatter = new Map();
    const ferns: InstancePlacement[] = [];
    const point = { x: 0, z: 0 };
    for (let cellX = -60; cellX <= 60; cellX += scatterCell)
        for (let cellZ = -64; cellZ <= 56; cellZ += scatterCell) {
            const x = cellX + (hashPoint(cellX, cellZ, 3) - 0.5) * scatterCell;
            const z = cellZ + (hashPoint(cellX, cellZ, 4) - 0.5) * scatterCell;
            point.x = x;
            point.z = z;
            if (isKeptOut({ x, z, radius: 1.5 })) continue;
            const height = ground.readHeightAt(point);
            const roll = hashPoint(x, z, 5);
            const turn = hashPoint(x, z, 6) * Math.PI * 2;
            const size = hashPoint(x, z, 7);
            const variant = hashPoint(x, z, 8);
            const layRocks = (sink: number, rocksSize: number) =>
                layRockCluster(rock, {
                    isKeptOut,
                    ground,
                    x,
                    z,
                    sink,
                    size: rocksSize,
                });
            //  The south shore is the frame's open beach, where the sand
            //  runs down to the water between a few boulders.
            //  The rocks keep the layout's shares, the whole south shore
            //  thinned; the plants thin only on the open beach.
            //  A smaller island's open beach is its own shore toward the
            //  camera, which looks north: where the land rises to the
            //  north and falls to the sea to the south.
            const isSouthShore = isFull
                ? z > southBeach
                : isCameraShore(ground, x, z);
            const ringShare = isSouthShore ? 0.3 : 1;
            const isOpenBeach = isFull
                ? isSouthShore && Math.abs(x) < southBeachHalfWidth
                : isSouthShore;
            const plantShare = isOpenBeach ? 0.3 : 1;
            const isPalmAllowed = isFull
                ? z < southPalmLine || Math.abs(x) > southPalmCorner
                : !isSouthShore;
            const shore = ground.getShoreDistanceAt(point);
            //  Lone boulders stand out of the shallows, half sunk.
            if (height < waterEdge) {
                const isShorelineBoulder =
                    height > -0.9 && roll < 0.26 * ringShare;
                if (isShorelineBoulder || (height > deepWater && roll < 0.012))
                    layRocks(
                        0.4,
                        isShorelineBoulder ? 4.5 + size * 3.5 : 3 + size * 3,
                    );
                continue;
            }
            //  The water's edge is ringed with big boulders, the frame's
            //  grey wall between the sand and the sea.
            if (height < beachTop) {
                if (roll < 0.5 * ringShare) layRocks(0.5, 4.5 + size * 3.5);
                //  The ring's palms and shrubs run down the dry sand, clear
                //  of the wet band.
                else if (shore > 1.8) {
                    const draw = hashPoint(x, z, 14);
                    if (isPalmAllowed && draw < 0.35 * plantShare)
                        layPalm(plants, { x, height, z });
                    else if (draw < 0.65 * plantShare)
                        addPlacement(
                            plants,
                            pickShrub(variant, isOnLawn(world, { x, z })),
                            {
                                position: [x, height, z],
                                yawRadians: turn,
                                scale: 1.4 + size * 0.6,
                            },
                        );
                    //  A low tuft is grass, so it keeps to the lawn.
                    else if (draw < 0.7 && isOnLawn(world, { x, z }))
                        addPlacement(plants, shrubModel, {
                            position: [x, height, z],
                            yawRadians: turn,
                            scale: tuftScale + size * 0.2,
                        });
                }
                continue;
            }
            if (height > hillFoot) {
                layHillCell(
                    { rock, plants, ferns, isKeptOut },
                    { ground, x, z, height },
                );
                continue;
            }
            //  The coast is a ring of palms over shrubs, thinner on the
            //  open south beach; inland, the sand stays open, and clumps
            //  stand thick on the lawn, as the frame packs its beds.
            //  The layout's coastal rocks stand first, where they stood.
            const isRing = shore < palmRing;
            if (shore < 3 && roll >= 0.22 && roll < 0.22 + 0.38 * ringShare) {
                layRocks(0.5, 3 + size * 2.5);
                continue;
            }
            if (isPalmAllowed && isRing && roll < 0.55) {
                layPalm(plants, { x, height, z });
                continue;
            }
            const isLawn = isOnLawn(world, { x, z });
            if (!isRing && !isLawn) continue;
            if (roll < (isRing ? 0.8 : isOpenBeach ? 0.12 : 0.55)) {
                addPlacement(plants, pickShrub(variant, isLawn), {
                    position: [x, height, z],
                    yawRadians: turn,
                    scale: 1.4 + size * 0.6,
                });
            } else if (
                isLawn &&
                roll < (isRing ? 0.92 : isOpenBeach ? 0.18 : 0.7)
            ) {
                addPlacement(plants, shrubModel, {
                    position: [x, height, z],
                    yawRadians: turn,
                    scale: tuftScale + size * 0.2,
                });
            }
        }
    //  The islet is too small for the grid to land on more than once, so
    //  its cluster of palms stands where the frame draws it.
    for (const [alongX, alongZ, size] of isletPalms) {
        const x = islet[0] + alongX;
        const z = islet[1] + alongZ;
        addPlacement(plants, palmModel, {
            position: [x, ground.readHeightAt({ x, z }), z],
            yawRadians: hashPoint(x, z, 6) * Math.PI * 2,
            scale: size,
        });
    }
    for (const [x, z, scale] of southFerns) {
        if (isKeptOut({ x, z, radius: 1 })) continue;
        addPlacement(plants, shrubModel, {
            position: [x, ground.readHeightAt({ x, z }), z],
            yawRadians: hashPoint(x, z, 6) * Math.PI * 2,
            scale,
        });
    }
    for (const arc of shoreWalls)
        layShoreWall(
            rock,
            ground,
            arc,
            isFull ? undefined : (x, z) => isCameraShore(ground, x, z),
        );
    layBeds({ plants, ground, world });
    layPlotEdges({ plants, ground });
    layExpansionLand({ plants, rock, ground });
    //  A plant laid by hand where a smaller island's sea now stands, such
    //  as a plot's edge tufts or the islet's palms, is left out.
    for (const [model, placements] of plants)
        plants.set(
            model,
            placements.filter(({ position }) => position[1] > plantShore),
        );
    for (const model of tintedModels)
        for (const placement of plants.get(model) ?? []) {
            const [x, , z] = placement.position;
            placement.tint ??= readLeafTint(x, z);
        }
    return { plants, rock, ferns };
}

/** Each strip of expansion land's grove, as `readLandSpot` takes them:
 *  palms at one end leaning over the shore, shrubs round the boulders,
 *  and a few low tufts. Hay Day fills its unbought land with trees,
 *  bushes and rocks, and so does the island, until a purchase makes
 *  plots of it. */
const landPalms: [...LandOffset, scale: number][] = [
    [0.9, 2.6, 1.1],
    [-0.4, 3.3, 0.95],
    [1.3, 0.9, 1],
    [-0.9, 2, 0.85],
    [0.2, -2.2, 0.9],
];
const landShrubs: [...LandOffset, scale: number][] = [
    [-1.3, 1.1, 1.7],
    [-1.3, -1.3, 1.5],
    [1.4, -1.8, 1.4],
    [-1, -3.4, 1.4],
    [-1.4, -0.1, 1.2],
    [1.5, 3.6, 1.3],
    //  In front of the customers' walk-in on the south-east strip, under
    //  the grove's crowns, so the core camera sees none of them there.
    [1.7, -2.6, 1.5],
    [0.2, 1.2, tuftScale + 0.15],
    [-0.4, -2.9, tuftScale + 0.1],
];
interface ExpansionLandOptions {
    plants: Scatter;
    rock: Scatter;
    ground: GroundSurface;
}

/** The grove and the boulders on each strip of expansion land, which the
 *  scatter keeps clear. The boulders are the layout's, which the room
 *  walls. */
function layExpansionLand({ plants, rock, ground }: ExpansionLandOptions) {
    for (const zone of expansionLand) {
        for (const [across, along, scale] of landPalms) {
            const [x, z] = readLandSpot(zone, [across, along]);
            addPlacement(plants, palmModel, {
                position: [x, ground.readHeightAt({ x, z }), z],
                yawRadians: hashPoint(x, z, 6) * Math.PI * 2,
                scale,
            });
        }
        for (const [across, along, scale] of landShrubs) {
            const [x, z] = readLandSpot(zone, [across, along]);
            addPlacement(plants, shrubModel, {
                position: [x, ground.readHeightAt({ x, z }), z],
                yawRadians: hashPoint(x, z, 6) * Math.PI * 2,
                scale,
            });
        }
    }
    for (const { x, z, size } of listLandBoulders())
        layRock(rock, { ground, x, z, sink: landBoulderSink, size, salt: 0 });
}

/** The island's middle, which a shore wall's bearings are taken from. */
const islandMiddle: [x: number, z: number] = [0, -2];
/** A stretch of shore the frame walls with boulders, as bearings from the
 *  island's middle, in radians from east toward south. */
interface ShoreWall {
    from: number;
    to: number;
}
/** The frame's two walls: the west shore from the hill to the south
 *  beach's corner, and the north-east shore from the lagoon down the east. */
const shoreWalls: ShoreWall[] = [
    { from: 2.45, to: 3.95 },
    { from: -0.75, to: 0.45 },
];
/** Metres between two of a wall's clusters along the shore, and the
 *  nearest a boulder already laid may stand to a spot for it to take
 *  that spot's place. */
const wallSpacing = 4.2;
const wallReach = 3.2;
/** Metres out from the water's edge that a wall's cluster stands. */
const wallOffshore = 3.5;
/** The width under which a boulder is too small to fill a gap in the wall:
 *  a cluster's companions and the palms' hidden rocks are smaller. */
const wallBoulderWidth = 3.5;

function readWidth({ scale }: InstancePlacement) {
    return typeof scale === "number" ? scale : (scale?.[0] ?? 1);
}

/** Walk the shore along `wall`, one spot each `wallSpacing` metres at the
 *  water's edge, and lay a cluster half in the sea at each spot no boulder
 *  stands near, so the frame's wall has no gap. */
function layShoreWall(
    rock: Scatter,
    ground: GroundSurface,
    wall: ShoreWall,
    isOpenShore?: (x: number, z: number) => boolean,
) {
    const laid = [...rock.values()]
        .flat()
        .filter((placement) => readWidth(placement) >= wallBoulderWidth);
    let bearing = wall.from;
    while (bearing < wall.to) {
        const alongX = Math.cos(bearing);
        const alongZ = Math.sin(bearing);
        let reach = 15;
        while (
            reach < 60 &&
            ground.readHeightAt({
                x: islandMiddle[0] + alongX * reach,
                z: islandMiddle[1] + alongZ * reach,
            }) > waterEdge
        )
            reach += 0.5;
        //  Out past the edge, so the wall stands in the shallows clear of
        //  the palms leaning over the sand, as the frame draws it.
        const x = islandMiddle[0] + alongX * (reach + wallOffshore);
        const z = islandMiddle[1] + alongZ * (reach + wallOffshore);
        const isGap = laid.every(
            ({ position }) =>
                Math.hypot(position[0] - x, position[2] - z) > wallReach,
        );
        //  A smaller island keeps its shore toward the camera open, as
        //  the full island keeps its south beach.
        if (isGap && !isOpenShore?.(x, z))
            layRockCluster(rock, {
                isKeptOut,
                ground,
                x,
                z,
                sink: 0.5,
                size: 4 + hashPoint(x, z, 7) * 2.5,
            });
        bearing += wallSpacing / reach;
    }
}

const mapMaterial = { unpainted: true } as const;

/** Whether the map paints `position` as lawn. The map's own ground, under
 *  every paint, so the layout reads the same whatever a plot's paint has
 *  committed by the dressing's first draw. */
export function isOnLawn(world: World, position: GroundPosition) {
    return findGroundMaterial(world, position, mapMaterial) === "grass";
}

/** A broad-leaf shrub in three of five, else a flowering bush, which
 *  grows only on the lawn. */
function pickShrub(draw: number, isLawn: boolean) {
    return draw < 0.6 || !isLawn ? shrubModel : flowerBushModel;
}

/** Metres a clump's plant on sand may move to stand on the lawn, and the
 *  steps it looks in, out and round. */
const lawnReach = 2.5;
const lawnStep = 0.5;
const lawnBearings = 12;

/** The lawn spot nearest `x`, `z` within `lawnReach`, clear of the ground
 *  the scatter keeps clear, or null where none is. */
function findNearestLawn(
    world: World,
    [x, z]: [x: number, z: number],
): [x: number, z: number] | null {
    if (isOnLawn(world, { x, z })) return [x, z];
    for (let reach = lawnStep; reach <= lawnReach; reach += lawnStep)
        for (let bearing = 0; bearing < lawnBearings; bearing++) {
            const turnRadians = (bearing / lawnBearings) * Math.PI * 2;
            const atX = x + Math.cos(turnRadians) * reach;
            const atZ = z + Math.sin(turnRadians) * reach;
            if (
                isOnLawn(world, { x: atX, z: atZ }) &&
                !isKeptOut({ x: atX, z: atZ, radius: 0.4 })
            )
                return [atX, atZ];
        }
    return null;
}

/** A fence's clump is low shrubs, with a red bloom in one of
 *  `fenceBloomShare`, as the frame's corners hold. */
const fenceClumpScale = 0.9;
const fenceBloomShare = 0.35;

/** The model a clump's plant at `x`, `z` takes, by its draw. */
function pickBedModel(kind: BedKind, x: number, z: number) {
    const draw = hashPoint(x, z, 10);
    if (kind === BedKind.Berry)
        return draw < 0.75 ? berryBushModel : flowerBushModel;
    //  A clump's plant stands on the lawn.
    if (kind === BedKind.Path) return pickShrub(draw * 0.9 + 0.3, true);
    return draw < fenceBloomShare ? flowerBushModel : shrubModel;
}

/** The clumps of bushes the layout lists: beside the main path, and at
 *  each plot's corners and along its fence, clear of its gate. A plant
 *  the layout puts on sand moves onto the lawn beside it, or is left
 *  out where no lawn is near. */
function layBeds({ plants, ground, world }: LawnLayOptions) {
    for (const { kind, spots } of listBedClumps())
        for (const spot of spots) {
            const lawn = findNearestLawn(world, spot);
            if (!lawn) continue;
            const [x, z] = lawn;
            layBedPlant(plants, {
                ground,
                x,
                z,
                model: pickBedModel(kind, x, z),
                ...(kind === BedKind.Fence && { scale: fenceClumpScale }),
            });
        }
}

interface LawnLayOptions {
    plants: Scatter;
    ground: GroundSurface;
    world: World;
}

/** Metres between two tufts along a plot's fence, before each one's
 *  jitter, and how far outside the fence they stand. */
const edgeTuftSpacing = 1.1;
const edgeTuftOffset = 0.7;
/** The smallest scale an edge tuft takes, before its draw adds up to 0.3. */
const edgeTuftScale = 0.6;

type EdgeLayOptions = Omit<LawnLayOptions, "world">;

/** The grass tufts the frame lines each plot's fence with, on the ground
 *  outside it, sand or lawn, as the frame rims each plot in grass: none
 *  in a gate's approach or on ground kept clear. Larger than the lawn's
 *  tufts, so they read against the lawn from the island's camera. */
function layPlotEdges({ plants, ground }: EdgeLayOptions) {
    for (const { centre, size } of plots) {
        const corners = listFenceCorners({
            centre,
            size: [size[0] + 2 * edgeTuftOffset, size[1] + 2 * edgeTuftOffset],
        });
        for (let side = 0; side < corners.length; side++) {
            const [fromX, fromZ] = corners[side];
            const [toX, toZ] = corners[(side + 1) % corners.length];
            const length = Math.hypot(toX - fromX, toZ - fromZ);
            const count = Math.round(length / edgeTuftSpacing);
            for (let step = 0; step < count; step++) {
                const along = (step + 0.5) / count;
                const baseX = fromX + (toX - fromX) * along;
                const baseZ = fromZ + (toZ - fromZ) * along;
                const x = baseX + (hashPoint(baseX, baseZ, 20) - 0.5) * 0.5;
                const z = baseZ + (hashPoint(baseX, baseZ, 21) - 0.5) * 0.5;
                if (isKeptClear(x, z)) continue;
                addPlacement(plants, shrubModel, {
                    position: [x, ground.readHeightAt({ x, z }), z],
                    yawRadians: hashPoint(x, z, 22) * Math.PI * 2,
                    scale: edgeTuftScale + hashPoint(x, z, 23) * 0.3,
                    //  The light end of the leaves' range, as the frame's
                    //  edges read against its lawn.
                    tint: new Color().lerpColors(
                        middleTint,
                        oliveTint,
                        hashPoint(x, z, 24),
                    ),
                });
            }
        }
    }
}

interface BedPlantOptions {
    ground: GroundSurface;
    x: number;
    z: number;
    model: string;
    /** The plant's smallest scale, before its draw adds up to 0.4.
     *  @defaultValue 1.3 for a berry bush, 1.5 otherwise */
    scale?: number;
}

/** One plant of a clump at `x`, `z`, on the grass patch the map paints
 *  under its clump. */
function layBedPlant(
    plants: Scatter,
    {
        ground,
        x,
        z,
        model,
        scale = model === berryBushModel ? 1.3 : 1.5,
    }: BedPlantOptions,
) {
    //  The clumps north of the top plots climb the hill's foot.
    const height = ground.readHeightAt({ x, z });
    const size = hashPoint(x, z, 11);
    const turn = hashPoint(x, z, 12) * Math.PI * 2;
    addPlacement(plants, model, {
        position: [x, height, z],
        yawRadians: turn,
        scale: scale + size * 0.4,
    });
}

interface Layout {
    scatter: IslandScatter;
}

const layouts = new WeakMap<IslandGround, Layout>();

/** The layout, laid once for each ground the island stands on in
 *  `world`: the map's, and each level's. */
function readLayout(world: World): Layout {
    const ground = readIslandGround(world);
    let layout = layouts.get(ground);
    if (!layout) {
        layout = { scatter: layScatter(world, ground) };
        layouts.set(ground, layout);
    }
    return layout;
}

/** The rock clusters the scatter laid on the shore and the ledges it laid
 *  on the hill, which the island's rocks draw with the rest. */
export function readDressingRocks(world: World): Scatter {
    return readLayout(world).scatter.rock;
}

/** The palms, bushes, tufts and flowers the scatter and the clumps laid. */
export function readDressingPlants(world: World): Scatter {
    return readLayout(world).scatter.plants;
}

/** The island's dressing: palms, bushes, tufts and flowers. The
 *  orchards' trees are the chain's, which draws each socket's. */
export function IslandDressing() {
    const world = useWorld();
    //  Read so a new level's ground lays the dressing again.
    useIslandSurface();
    const { scatter } = readLayout(world);
    //  The dock track's planters' bushes join the island's flower bushes
    //  once earned, so the track adds no draw for them.
    const isPlantersStepEarned = useWorldRead((world) =>
        isTrackStepEarned(world, "planters"),
    );
    const plants = useMemo(() => {
        if (!isPlantersStepEarned) return scatter.plants;
        const withDock: Scatter = new Map(scatter.plants);
        withDock.set(flowerBushModel, [
            ...(scatter.plants.get(flowerBushModel) ?? []),
            ...placeDockBushes(),
        ]);
        return withDock;
    }, [scatter, isPlantersStepEarned]);
    return (
        <>
            <ScatterBatches scatter={plants} material={foliage} />
            <ScatterBatch
                model="tree-fern"
                placements={scatter.ferns}
                material={foliage}
            />
        </>
    );
}
