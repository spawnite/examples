import { useFrame, type ThreeEvent } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import {
    BoxGeometry,
    type BufferGeometry,
    Color,
    ConeGeometry,
    DoubleSide,
    IcosahedronGeometry,
    OctahedronGeometry,
    MeshBasicMaterial,
    MeshStandardMaterial,
    Object3D,
    type InstancedMesh,
} from "three";
import waterfallMist from "@spawnite/assets/particles/waterfall-mist.json";
import waterfallSplash from "@spawnite/assets/particles/waterfall-splash.json";
import {
    Emitter,
    InstancedModel,
    WaterContactFoam,
    WaterfallMaterial,
    type ModelMaterial,
    type InstancedModelProps,
    type InstancePlacement,
} from "@spawnite/engine";
import {
    calculateDockPoint,
    dockFoot,
    dockHeading,
    dockLength,
    isInZone,
    pavilion,
    PlotCrop,
    type Fruit,
    plots,
    plotSize,
    presses,
    sockets,
} from "../land/layout";
import { pavilionStages } from "../juice/pavilion";
import { southFerns } from "../views/IslandDressing";
import { mangroves as trailMangroves, rootDepth } from "../views/MangroveTrail";
import { hashPoint, useFarLevels } from "../views/scatter";
import { woodworkMaterial } from "../views/woodwork";
import { type IslandPreview, readPreviewLevel } from "./islandPreview";
import { fullIslandLevel, isOnLevelLand } from "../land/shores";
import { IslandFeature, isFeatureOpenAt } from "../land/levels";
import { createLobbySailboatMaterial } from "./LobbySailboat";
import { glowOwnColour } from "../views/selfGlow";
import {
    buildFallGeometry,
    buildFenceGeometry,
    buildPoolGeometry,
    buildWalkerGeometry,
    fallFoot,
    isClearOfPool,
    buildStallGeometry,
    hillCrowns,
    type MiniaturePlant,
    ScrubModel,
    layScrub,
    mostMiniaturePalms,
    readRingPalms,
    scrubGrass,
    stallZones,
    strollingWorkers,
    workingIslanders,
} from "./miniatureDressing";
import {
    buildMiniatureGround,
    buildShoreRing,
    listLawnPoints,
    listShorePoints,
    readIslandMiddle,
    miniatureScale,
    preloadMiniatureLevel,
    readIslandHeight,
} from "./miniatureGround";

//  Every island the lobby shows, drawn in a few batches across all of them:
//  the island's own ground, its palm ring and rocks round the coast, scrub
//  over the plots it has not bought and a fence round each it has, the
//  presses that stand as huts and its stalls, each planted tree as a bush
//  with its fruit where it bears, the dock and its moored sailboat, the
//  pavilion once its first stage is built, and its islanders and a walker
//  for each player on it. A tree is a bush here: an orchard tree's 1,756
//  triangles in seven islands would pass the island's phone budget.

/** One island the batches draw: where its centre stands on the sea, its
 *  size against the island, its preview, the players on it, and whether
 *  it is lifted as picked. */
export interface MiniatureSpot {
    x: number;
    z: number;
    scale: number;
    preview: IslandPreview;
    playerCount: number;
    isPicked: boolean;
}

//  Every size below is in the island's own metres, which each miniature
//  scales down by its spot's scale.

/** A smaller island's walkers' loop against the full island's. */
const smallStroll = 0.6;
/** Metres a picked island rises. */
export const pickedRise = 1.8;
/** The most walkers one island shows, whatever its count. */
const mostWalkers = 6;
/** The smallest miniature that draws the trail's mangroves: one two
 *  slots wide, such as the player's first island. */
const mangroveScale = 2 * miniatureScale;
/** A lobby sailboat's size against its model, moored or sailing, twice
 *  the island's own boat, so it reads from the lobby's camera, a quarter
 *  of an island long; and where a
 *  moored one lies: beside the dock's end, clear of its planks and the
 *  shore. */
export const sailboatScale = 4;
/** A round crown of leaves, the miniature's orchard trees and bushes: a
 *  faceted ball of 20 triangles standing on its origin, flattened a
 *  little, each copy's green its instance colour. A library shrub's far
 *  form is crossed cards, which from the lobby's camera above read as a
 *  flat patch. */
const crownGeometry = new IcosahedronGeometry(1, 0)
    .scale(1, 0.85, 1)
    .translate(0, 0.85, 0);
const crownMaterial = new MeshStandardMaterial({
    flatShading: true,
    roughness: 0.85,
});
const crownGreens = ["#4e9a2c", "#5caf35", "#3f8a2a", "#6bbd3c"].map(
    (green) => new Color(green),
);
const orchardGreens = ["#3f8f2a", "#4a9c30"].map((green) => new Color(green));
/** A crown's radius in the island's metres: an orchard tree's, and a
 *  bush's on the lawn. */
const treeCrownRadius = 2.3;
const lawnCrownRadius = 1.2;
/** Where a bearing tree's fruit hangs, in metres from its socket and up:
 *  one on its crown's top and six round its middle, on its face, so an
 *  orchard reads as studded with fruit. */
const bearingFruit = [
    [0.2, 0.3, 3.7],
    ...Array.from({ length: 6 }, (_, index) => {
        const angle = (index / 6) * Math.PI * 2 + 0.4;
        const lift = index % 2 === 0 ? 2.4 : 1.6;
        return [Math.cos(angle) * 2.25, Math.sin(angle) * 2.25, lift] as const;
    }),
] as const;
/** A fruit's radius in the island's metres, and its colour by its kind:
 *  a faceted ball of 8 triangles, where the library's fruit takes 300,
 *  which at a few pixels across reads the same. */
const fruitRadius = 0.75;
const fruitGeometry = new OctahedronGeometry(1);
const fruitMaterial = new MeshStandardMaterial({
    flatShading: true,
    roughness: 0.5,
});
const fruitColour: Record<Fruit, Color> = {
    [PlotCrop.Lime]: new Color("#d9ec3c"),
    [PlotCrop.Orange]: new Color("#ff8c1a"),
    [PlotCrop.Mango]: new Color("#ffc21a"),
};
/** Metres round a stall's zone a fern keeps clear of. */
const stallClearance = 1.5;
/** The people every island shows: its islanders at work and its workers. */
const islandPeople = workingIslanders.length + strollingWorkers;
/** Seeds between one island's walkers and the next's, so no two share a
 *  stroll. */
const walkerStride = islandPeople + mostWalkers;

/** Each island level's ground, built at its first draw. */
const grounds = new Map<number, BufferGeometry>();
function readGround(level: number) {
    let geometry = grounds.get(level);
    if (!geometry) {
        geometry = buildMiniatureGround(level);
        grounds.set(level, geometry);
    }
    return geometry;
}
/** Each island level's shore ring, built at its first draw. */
const rings = new Map<number, BufferGeometry>();
function readRing(level: number) {
    let geometry = rings.get(level);
    if (!geometry) {
        geometry = buildShoreRing(level);
        rings.set(level, geometry);
    }
    return geometry;
}
const groundMaterial = new MeshStandardMaterial({
    vertexColors: true,
    flatShading: true,
    roughness: 0.9,
});
const hutGeometry = new BoxGeometry(4, 2.8, 4).translate(0, 1.4, 0);
const roofGeometry = new ConeGeometry(3.4, 2.2, 4)
    .rotateY(Math.PI / 4)
    .translate(0, 3.8, 0);
const plankGeometry = new BoxGeometry(2, 0.48, 4).translate(0, 0.24, 0);
//  Twice a person's size, so a walker reads as one from the lobby's
//  camera: a body its shirt colours
//  and a dark head, the hair a person shows from above, in 28
//  triangles.
const walkerGeometry = buildWalkerGeometry();
const woodMaterial = new MeshStandardMaterial({
    color: "#a0683a",
    flatShading: true,
});
const strawMaterial = new MeshStandardMaterial({
    color: "#d8b25a",
    flatShading: true,
});
const plankMaterial = new MeshStandardMaterial({
    color: "#8a5a32",
    flatShading: true,
});
//  The lobby's camera sees a walker's shaded side, with the sun ahead, so
//  its shirt glows a little of its own colour, as the moored boats' sails
//  do, and reads bright on the sand.
const walkerGlow = 0.45;
const walkerMaterial = new MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.6,
});
glowOwnColour(walkerMaterial, walkerGlow);
/** Scratch for a walker's shirt, which its instance colour takes. */
const shirt = new Color();
//  Unlit gold, so the outline glows.
const ringMaterial = new MeshBasicMaterial({
    color: "#ffe27a",
    transparent: true,
    opacity: 0.95,
    depthWrite: false,
    toneMapped: false,
});
/** The walkers' shirts, one for each walker in turn. */
const shirts = [
    "#e8553f",
    "#2f7fd6",
    "#f2c230",
    "#3fae6a",
    "#9a5fd0",
    "#ffffff",
];

//  Every other shore point, and none where the beach band reaches into a
//  plot or by the fall's pool.
const rockSpots = new Map<number, [x: number, z: number][]>();
function readRockSpots(level: number) {
    let spots = rockSpots.get(level);
    if (!spots) {
        spots = listShorePoints(40, level).filter(
            ([x, z], index) =>
                index % 2 === 1 && isClearOfPlots(x, z) && isClearOfPool(x, z),
        );
        rockSpots.set(level, spots);
    }
    return spots;
}

interface Footprint {
    centre: [x: number, z: number];
    size: [x: number, z: number];
}

/** Whether a point stands clear of every plot, press and the main path,
 *  so a bush never stands in an orchard. */
function isClearOfPlots(x: number, z: number) {
    const isInside = ({ centre, size }: Footprint) =>
        Math.abs(x - centre[0]) < size[0] / 2 + 1.5 &&
        Math.abs(z - centre[1]) < size[1] / 2 + 1.5;
    return !plots.some(isInside) && !presses.some(isInside) && Math.abs(x) > 3;
}
const lawnSpots = listLawnPoints(44, isClearOfPlots);
const plotScrub = plots.map(layScrub);
//  The south beach's ferns, clear of the stalls, which a miniature draws
//  wider than the island does.
const beachFerns = southFerns.filter(([x, z]) =>
    stallZones.every((zone) => !isInZone(zone, x, z, stallClearance)),
);
const fenceGeometry = buildFenceGeometry();
const stallGeometry = buildStallGeometry();
const grassGeometry = new BoxGeometry(plotSize[0] + 1, 0.4, plotSize[1] + 1);
const grassMaterial = new MeshStandardMaterial({
    color: scrubGrass,
    flatShading: true,
    roughness: 0.95,
});
//  The fall off the hill on the engine's falling water, its streaks and
//  foam in the island's metres, which the sheet keeps however a miniature
//  scales it. Its face looks away from the sun, so it glows a little, as
//  the island's own fall does, and reads blue and white.
const fallGeometry = buildFallGeometry();
const fallGlow = new Color("#3a8fb0");
const glowFall: ModelMaterial = (material) => {
    if (material instanceof MeshStandardMaterial) material.emissive = fallGlow;
    return material;
};
//  Unlit, so the pool reads blue under the hill's shade.
const poolGeometry = buildPoolGeometry();
const poolMaterial = new MeshBasicMaterial({
    vertexColors: true,
    side: DoubleSide,
    toneMapped: false,
});
/** The spray's colour, past white: a sprite takes no light, as the
 *  island's spray is set. */
const sprayColour = new Color(2.2, 2.2, 2.2);
/** The spray and mist's size against a miniature's: twice the island's
 *  own foot splash, so its plume reads from the lobby's camera. */
const sprayScale = 3.2;

/** The island level `spot` draws, whose shore its ground follows. */
function readSpotLevel(spot: MiniatureSpot) {
    return readPreviewLevel(spot.preview);
}

/** Starts building, between frames, the shore of the level after each
 *  level among `spots`, so an island's upgrade, the player's or
 *  another's, draws its miniature from a shore built ahead. Returns what
 *  stops it. */
export function preloadMiniatureLevels(spots: readonly MiniatureSpot[]) {
    const stops = [...new Set(spots.map(readSpotLevel))].map((level) =>
        preloadMiniatureLevel(level + 1),
    );
    return () => stops.forEach((stop) => stop?.());
}

/** A point of the island at its own ground, `lift` metres over it,
 *  shrunk onto `spot`. */
function place(spot: MiniatureSpot, x: number, z: number, lift = 0) {
    return [
        spot.x + x * spot.scale,
        (Math.max(0, readIslandHeight(x, z, readSpotLevel(spot))) +
            lift +
            (spot.isPicked ? pickedRise : 0)) *
            spot.scale,
        spot.z + z * spot.scale,
    ] as [number, number, number];
}

/** Every island's placements of each part, read from its preview. */
export function placeParts(spots: readonly MiniatureSpot[]) {
    const palms: InstancePlacement[] = [];
    const rocks: InstancePlacement[] = [];
    const fruit: [number, number, number, number][] = [];
    const fruitColours: Color[] = [];
    const boats: InstancePlacement[] = [];
    const crowns: [number, number, number, number][] = [];
    const crownColours: Color[] = [];
    const ferns: InstancePlacement[] = [];
    const mangroves: InstancePlacement[] = [];
    const flowers: InstancePlacement[] = [];
    const huts: [number, number, number, number][] = [];
    const stalls: [number, number, number, number][] = [];
    const planks: [number, number, number, number][] = [];
    const fences: [number, number, number, number][] = [];
    const grass: [number, number, number, number][] = [];
    const addCrown = (spot: MiniatureSpot, crown: MiniaturePlant) => {
        crowns.push([
            ...place(spot, crown.x, crown.z),
            spot.scale * crown.scale,
        ]);
        crownColours.push(
            crownGreens[
                Math.floor(hashPoint(crown.x, crown.z, 36) * crownGreens.length)
            ],
        );
    };
    for (const spot of spots) {
        const level = readSpotLevel(spot);
        //  What stands on land the island's level has reached: the rest
        //  of the full island is sea.
        const isLand = (x: number, z: number) => isOnLevelLand(level, x, z);
        const closed = plots.flatMap(({ centre }, index) =>
            spot.preview.plots.includes(index) || !isLand(...centre)
                ? []
                : [index],
        );
        //  The placed palms come first, then the scrub's, and the ring fills
        //  what they leave of the island's palms.
        let palmRoom = mostMiniaturePalms - spot.preview.palms.length;
        plots.forEach(({ centre: [x, z] }, index) => {
            if (!isLand(x, z)) return;
            const [px, py, pz] = place(spot, x, z);
            (closed.includes(index) ? grass : fences).push([
                px,
                py,
                pz,
                spot.scale,
            ]);
        });
        for (const index of closed)
            for (const plant of plotScrub[index]) {
                const { model, x, z, scale } = plant;
                if (model === ScrubModel.Crown) {
                    addCrown(spot, { ...plant, turn: 0 });
                    continue;
                }
                if (model === ScrubModel.Palm && palmRoom-- <= 0) continue;
                (model === ScrubModel.Palm ? palms : flowers).push({
                    position: place(spot, x, z),
                    yawRadians: hashPoint(x, z, 35) * Math.PI * 2,
                    scale: spot.scale * scale,
                });
            }
        for (const { x, z, turn, scale } of readRingPalms(level).slice(
            0,
            Math.max(0, palmRoom),
        ))
            palms.push({
                position: place(spot, x, z),
                yawRadians: turn,
                scale: spot.scale * scale,
            });
        if (level >= fullIslandLevel)
            for (const crown of hillCrowns) addCrown(spot, crown);
        for (const [x, z, scale] of beachFerns.filter(([x, z]) => isLand(x, z)))
            ferns.push({
                position: place(spot, x, z),
                yawRadians: hashPoint(x, z, 5) * Math.PI * 2,
                scale: spot.scale * scale,
            });
        //  The trail's mangroves stand in the shallows, their roots under
        //  the sea's face, on an island drawn large enough to show them:
        //  at 620 triangles each, a lobby of small islands leaves them out.
        if (
            spot.scale >= mangroveScale &&
            isFeatureOpenAt(level, IslandFeature.Island)
        )
            for (const [x, z, size] of trailMangroves)
                mangroves.push({
                    position: [
                        spot.x + x * spot.scale,
                        ((spot.isPicked ? pickedRise : 0) - rootDepth * size) *
                            spot.scale,
                        spot.z + z * spot.scale,
                    ],
                    yawRadians: hashPoint(x, z, 31) * Math.PI * 2,
                    scale: spot.scale * size,
                });
        //  The stalls are the book's, the fair's and the tasting stand's,
        //  which the level that opens the island's late features brings.
        for (const { centre } of stallZones) {
            if (
                !isLand(...centre) ||
                !isFeatureOpenAt(level, IslandFeature.Island)
            )
                continue;
            const [px, py, pz] = place(spot, ...centre);
            stalls.push([px, py, pz, spot.scale]);
        }
        //  The palms players placed, on their cells' middles.
        for (const { x, z } of spot.preview.palms)
            palms.push({
                position: place(spot, x + 0.5, z + 0.5),
                yawRadians: (x * 7 + z) * 0.9,
                scale: spot.scale,
            });
        readRockSpots(level).forEach(([x, z], index) =>
            rocks.push({
                //  Just past the beach, half sunk, as the island's wall of
                //  shore boulders stands.
                position: place(spot, x * 1.06, z * 1.06, -1),
                yawRadians: index * 1.7,
                scale: spot.scale * (5.2 + (index % 4) * 1.4),
            }),
        );
        lawnSpots.forEach(([x, z], index) => {
            if (!isLand(x, z)) return;
            if (index % 3 === 0)
                flowers.push({
                    position: place(spot, x, z),
                    yawRadians: index * 2.1,
                    scale: spot.scale * (2.2 + (index % 3) * 0.48),
                });
            else addCrown(spot, { x, z, turn: 0, scale: lawnCrownRadius });
        });
        for (const tree of spot.preview.trees) {
            const [x, z] = sockets[tree.socket].spot;
            crowns.push([...place(spot, x, z), spot.scale * treeCrownRadius]);
            crownColours.push(
                orchardGreens[tree.socket % orchardGreens.length],
            );
            if (!tree.isBearing) continue;
            for (const [dx, dz, lift] of bearingFruit) {
                fruit.push([
                    ...place(spot, x + dx, z + dz, lift),
                    spot.scale * fruitRadius,
                ]);
                fruitColours.push(fruitColour[tree.fruit]);
            }
        }
        presses.slice(0, spot.preview.presses).forEach(({ centre: [x, z] }) => {
            const [px, py, pz] = place(spot, x, z);
            huts.push([px, py, pz, spot.scale]);
        });
        if (spot.preview.pavilion > 0 && isLand(...pavilion.centre)) {
            const [px, py, pz] = place(spot, ...pavilion.centre);
            //  The pavilion grows with its stages.
            huts.push([
                px,
                py,
                pz,
                spot.scale *
                    (1.2 + spot.preview.pavilion / pavilionStages.length),
            ]);
        }
        //  The dock and its boat stand from the level that opens the dock.
        if (!isFeatureOpenAt(level, IslandFeature.Dock)) continue;
        const [footX, footZ] = dockFoot;
        for (let along = 0; along <= dockLength; along += 2) {
            const [px, , pz] = place(
                spot,
                footX + dockHeading[0] * along,
                footZ + dockHeading[1] * along,
            );
            planks.push([
                px,
                (0.48 + (spot.isPicked ? pickedRise : 0)) * spot.scale,
                pz,
                spot.scale,
            ]);
        }
        //  Every island's boat lies moored off its dock's end, broadside
        //  to the lobby's camera with its bow west, as an island's
        //  own boat lies, so its sail faces the camera and the
        //  afternoon sun.
        const mooredBoatSpot = calculateDockPoint({
            along: dockLength + 4,
            across: 1,
            height: 0,
        });
        boats.push({
            position: [
                spot.x + mooredBoatSpot[0] * spot.scale,
                (spot.isPicked ? pickedRise : 0) * spot.scale,
                spot.z + mooredBoatSpot[2] * spot.scale,
            ],
            yawRadians: -Math.PI / 2,
            scale: spot.scale * sailboatScale,
        });
    }
    return {
        palms,
        rocks,
        fruit,
        fruitColours,
        crowns,
        crownColours,
        boats,
        ferns,
        mangroves,
        flowers,
        huts,
        stalls,
        planks,
        fences,
        grass,
    };
}

/** Writes each of `parts`, a spot and a size, into `mesh`. */
function writeParts(
    mesh: InstancedMesh | null,
    parts: readonly [number, number, number, number][],
) {
    writeInstances(mesh, parts.length, (index, at) => {
        const [x, y, z, size] = parts[index];
        at.position.set(x, y, z);
        at.scale.setScalar(size);
    });
}

/** Writes each of `colours` into `mesh`'s instances in turn. */
function writeColours(mesh: InstancedMesh | null, colours: readonly Color[]) {
    if (mesh === null) return;
    colours.forEach((colour, index) => mesh.setColorAt(index, colour));
    if (mesh.instanceColor !== null) mesh.instanceColor.needsUpdate = true;
}

const holder = new Object3D();

/** Writes `count` instances' matrices into `mesh` from `write`. */
function writeInstances(
    mesh: InstancedMesh | null,
    count: number,
    write: (index: number, holder: Object3D) => void,
) {
    if (mesh === null) return;
    mesh.count = count;
    for (let index = 0; index < count; index++) {
        holder.position.set(0, 0, 0);
        holder.rotation.set(0, 0, 0);
        holder.scale.set(1, 1, 1);
        write(index, holder);
        holder.updateMatrix();
        mesh.setMatrixAt(index, holder.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
}

/** Every person a miniature walks: each island's islanders at work, its
 *  strolling workers and one for each player on it, up to six. */
export function placeWalkers(spots: readonly MiniatureSpot[]) {
    return spots.flatMap((spot, island) => [
        ...workingIslanders.flatMap((at, index) =>
            isOnLevelLand(readSpotLevel(spot), ...at)
                ? [{ spot, seed: island * walkerStride + index, at }]
                : [],
        ),
        ...Array.from(
            {
                length:
                    strollingWorkers + Math.min(spot.playerCount, mostWalkers),
            },
            (_, index) => ({
                spot,
                seed: island * walkerStride + workingIslanders.length + index,
                at: undefined,
            }),
        ),
    ]);
}

/** Whether `spot` draws the full island, with its hill and its fall. */
function isFullIsland(spot: MiniatureSpot) {
    return readSpotLevel(spot) >= fullIslandLevel;
}

/** Where a strolling walker's loop is centred on `spot`, and its size
 *  against the full island's: the main path below the presses there, and
 *  the middle of a smaller island's land, at a size it holds. */
function readStroll(spot: MiniatureSpot): [x: number, z: number, size: number] {
    const level = readSpotLevel(spot);
    if (level >= fullIslandLevel) return [0, 6, 1];
    let stroll = strolls.get(level);
    if (!stroll) {
        stroll = fitStroll(level);
        strolls.set(level, stroll);
    }
    return stroll;
}

/** Where a strolling walker of `spot` stands at `seconds`, in the
 *  island's metres, and the phase its turn follows: a loop of its own,
 *  by its seed, round the stroll's middle. */
export function readStrollSpot(
    spot: MiniatureSpot,
    seed: number,
    seconds: number,
): [x: number, z: number, phase: number] {
    const phase = seconds * 0.25 + seed * 1.9;
    const [middleX, middleZ, size] = readStroll(spot);
    return [
        middleX + Math.sin(phase) * (4 + (seed % 3) * 3) * size,
        middleZ + Math.cos(phase * 0.7) * (6 + (seed % 4)) * size,
        phase,
    ];
}

/** Each smaller level's stroll, fitted once. */
const strolls = new Map<number, [x: number, z: number, size: number]>();

/** Metres of the island over which a walker's foot stands on land, the
 *  farthest a walker strolls from the loop's middle, x then z, at the
 *  full island's size, and the step its fitting shrinks by. */
const walkerFoot = 0.3;
const strollReach: [x: number, z: number] = [10, 9];
const strollStep = 0.05;

/** The largest stroll round a smaller island's middle whose whole box,
 *  every walker's loop within it, stands on the level's land, so a
 *  walker never steps onto the sea nor jumps to keep off it. */
function fitStroll(level: number): [x: number, z: number, size: number] {
    const [middleX, middleZ] = readIslandMiddle(level);
    const isDry = (size: number) => {
        for (let alongX = -1; alongX <= 1; alongX += 0.1)
            for (let alongZ = -1; alongZ <= 1; alongZ += 0.1)
                if (
                    readIslandHeight(
                        middleX + alongX * strollReach[0] * size,
                        middleZ + alongZ * strollReach[1] * size,
                        level,
                    ) < walkerFoot
                )
                    return false;
        return true;
    };
    let size = smallStroll;
    while (size > 0 && !isDry(size)) size -= strollStep;
    return [middleX, middleZ, Math.max(0, size)];
}

/** Where each island's spray and mist rise, at its fall's foot, and their
 *  size. */
export function placeSprays(spots: readonly MiniatureSpot[]) {
    return spots.filter(isFullIsland).map((spot) => ({
        position: place(spot, fallFoot[0], fallFoot[2]),
        scale: spot.scale * sprayScale,
    }));
}

export interface MiniaturesProps {
    spots: readonly MiniatureSpot[];
    /** A press on an island's ground, with the island's index among
     *  `spots`. A press on a hut or a palm reaches the ground under it. */
    onGroundClick: (event: ThreeEvent<MouseEvent>, spot: number) => void;
}

export function Miniatures({ spots, onGroundClick }: MiniaturesProps) {
    const parts = useMemo(() => placeParts(spots), [spots]);
    useEffect(() => preloadMiniatureLevels(spots), [spots]);
    const hutRef = useRef<InstancedMesh>(null);
    const roofRef = useRef<InstancedMesh>(null);
    const plankRef = useRef<InstancedMesh>(null);
    const walkerRef = useRef<InstancedMesh>(null);
    const fallRef = useRef<InstancedMesh>(null);
    const poolRef = useRef<InstancedMesh>(null);
    const fruitRef = useRef<InstancedMesh>(null);
    const crownRef = useRef<InstancedMesh>(null);
    const stallRef = useRef<InstancedMesh>(null);
    const fenceRef = useRef<InstancedMesh>(null);
    const grassRef = useRef<InstancedMesh>(null);
    const picked = spots.filter(({ isPicked }) => isPicked);
    const fullSpots = useMemo(() => spots.filter(isFullIsland), [spots]);
    //  One ground batch a level among the islands, each copy's index in
    //  `spots`, so a press names its island.
    const levels = useMemo(() => {
        const byLevel = new Map<number, number[]>();
        spots.forEach((spot, index) => {
            const level = readSpotLevel(spot);
            byLevel.set(level, [...(byLevel.get(level) ?? []), index]);
        });
        return [...byLevel];
    }, [spots]);
    const walkers = useMemo(() => placeWalkers(spots), [spots]);
    const capacity = Math.max(1, spots.length);
    useLayoutEffect(() => {
        writeParts(hutRef.current, parts.huts);
        writeParts(roofRef.current, parts.huts);
        writeParts(stallRef.current, parts.stalls);
        writeParts(fenceRef.current, parts.fences);
        writeParts(grassRef.current, parts.grass);
        writeParts(fruitRef.current, parts.fruit);
        writeColours(fruitRef.current, parts.fruitColours);
        writeParts(crownRef.current, parts.crowns);
        writeColours(crownRef.current, parts.crownColours);
        writeInstances(plankRef.current, parts.planks.length, (index, at) => {
            const [x, y, z, size] = parts.planks[index];
            at.position.set(x, y, z);
            at.rotation.y = Math.atan2(dockHeading[0], dockHeading[1]);
            at.scale.setScalar(size);
        });
        for (const mesh of [fallRef.current, poolRef.current])
            writeInstances(mesh, fullSpots.length, (index, at) => {
                const spot = fullSpots[index];
                at.position.set(
                    spot.x,
                    spot.isPicked ? pickedRise * spot.scale : 0,
                    spot.z,
                );
                at.scale.setScalar(spot.scale);
            });
        const mesh = walkerRef.current;
        if (mesh !== null) {
            walkers.forEach((_, index) =>
                mesh.setColorAt(
                    index,
                    shirt.set(shirts[index % shirts.length]),
                ),
            );
            if (mesh.instanceColor !== null)
                mesh.instanceColor.needsUpdate = true;
        }
    }, [spots, fullSpots, parts, walkers]);
    //  An islander at work sways where it stands; every other walker
    //  strolls a loop of its own on the island's main path.
    useFrame(({ clock }) => {
        const seconds = clock.elapsedTime;
        writeInstances(walkerRef.current, walkers.length, (index, at) => {
            const { spot, seed, at: workSpot } = walkers[index];
            if (workSpot !== undefined) {
                at.position.set(...place(spot, ...workSpot));
                at.rotation.y = Math.sin(seconds * 1.5 + seed) * 0.6;
                at.scale.setScalar(spot.scale);
                return;
            }
            const [x, z, phase] = readStrollSpot(spot, seed, seconds);
            at.position.set(...place(spot, x, z));
            at.rotation.y = phase;
            at.scale.setScalar(spot.scale);
        });
    });
    return (
        <>
            {/*  The sea rings what meets the water with foam: the ground's
                 shores, the rocks, the planks, the boats and the mangroves.
                 The walkers stay outside, since their copies move every
                 frame and would capture the foam again four times a
                 second. */}
            <WaterContactFoam>
                {levels.map(([level, indices]) => (
                    <MiniatureGround
                        key={level}
                        level={level}
                        spots={spots}
                        indices={indices}
                        onGroundClick={onGroundClick}
                    />
                ))}
                <instancedMesh
                    ref={plankRef}
                    args={[plankGeometry, plankMaterial, capacity * 10]}
                    castShadow
                />
                <Batch model="boulder-a" instances={parts.rocks} />
                <Batch
                    model="sailboat"
                    instances={parts.boats}
                    material={createLobbySailboatMaterial}
                />
                <Batch model="mangrove" instances={parts.mangroves} />
            </WaterContactFoam>
            <instancedMesh
                ref={hutRef}
                args={[hutGeometry, woodMaterial, capacity * 4]}
                castShadow
            />
            <instancedMesh
                ref={roofRef}
                args={[roofGeometry, strawMaterial, capacity * 4]}
                castShadow
            />
            <instancedMesh
                ref={stallRef}
                args={[
                    stallGeometry,
                    woodworkMaterial,
                    capacity * stallZones.length,
                ]}
                castShadow
            />
            <instancedMesh
                ref={fenceRef}
                args={[
                    fenceGeometry,
                    woodworkMaterial,
                    capacity * plots.length,
                ]}
                castShadow
            />
            <instancedMesh
                ref={grassRef}
                args={[grassGeometry, grassMaterial, capacity * plots.length]}
                receiveShadow
            />
            {picked.map((spot) => (
                <mesh
                    key={`${spot.x},${spot.z}`}
                    geometry={readRing(readSpotLevel(spot))}
                    material={ringMaterial}
                    //  At the lifted island's coast, just over the sea.
                    position={[spot.x, (pickedRise + 0.3) * spot.scale, spot.z]}
                    scale={spot.scale}
                />
            ))}
            <instancedMesh
                ref={fallRef}
                args={[fallGeometry, undefined, capacity]}
            >
                <WaterfallMaterial
                    color="#56c4e4"
                    streakWidth={0.5}
                    streakLength={3}
                    topFoamHeight={1}
                    bottomFoamHeight={2.4}
                    material={glowFall}
                />
            </instancedMesh>
            <instancedMesh
                ref={poolRef}
                args={[poolGeometry, poolMaterial, capacity]}
            />
            {placeSprays(spots).map(({ position, scale }, index) => (
                <group key={index} position={position} scale={scale}>
                    <Emitter effect={waterfallSplash} color={sprayColour} />
                    <Emitter effect={waterfallMist} color={sprayColour} />
                </group>
            ))}
            <instancedMesh
                ref={walkerRef}
                args={[
                    walkerGeometry,
                    walkerMaterial,
                    capacity * (mostWalkers + islandPeople),
                ]}
                castShadow
            />
            <Batch model="palm" instances={parts.palms} />
            <instancedMesh
                ref={fruitRef}
                args={[
                    fruitGeometry,
                    fruitMaterial,
                    Math.max(1, parts.fruit.length),
                ]}
            />
            <instancedMesh
                ref={crownRef}
                args={[
                    crownGeometry,
                    crownMaterial,
                    Math.max(1, parts.crowns.length),
                ]}
                castShadow
                receiveShadow
            />
            <Batch model="tree-fern" instances={parts.ferns} />
            <Batch model="flower-bush" instances={parts.flowers} />
        </>
    );
}

interface MiniatureGroundProps extends Pick<
    MiniaturesProps,
    "spots" | "onGroundClick"
> {
    level: number;
    /** The islands at `level`, by their index in `spots`. */
    indices: readonly number[];
}

/** The ground of every island at one level, one copy an island. */
function MiniatureGround({
    level,
    spots,
    indices,
    onGroundClick,
}: MiniatureGroundProps) {
    const ref = useRef<InstancedMesh>(null);
    useLayoutEffect(() => {
        writeInstances(ref.current, indices.length, (index, at) => {
            const spot = spots[indices[index]];
            at.position.set(
                spot.x,
                spot.isPicked ? pickedRise * spot.scale : 0,
                spot.z,
            );
            at.scale.setScalar(spot.scale);
        });
    }, [spots, indices]);
    return (
        <instancedMesh
            ref={ref}
            args={[
                readGround(level),
                groundMaterial,
                Math.max(1, indices.length),
            ]}
            onClick={(event) => {
                if (event.instanceId === undefined) return;
                onGroundClick(event, indices[event.instanceId]);
            }}
            receiveShadow
            castShadow
        />
    );
}

type BatchProps = Pick<InstancedModelProps, "model" | "instances" | "material">;

/** One model's copies across every island, with no collider: a
 *  miniature is never walked. A phone's levels draw its far form, as the
 *  island's own plants do past 40 m. */
function Batch({ model, instances, material }: BatchProps) {
    const levels = useFarLevels(model);
    if (instances.length === 0) return null;
    return (
        <InstancedModel
            model={model}
            instances={instances}
            collider={false}
            levels={levels}
            material={material}
        />
    );
}
