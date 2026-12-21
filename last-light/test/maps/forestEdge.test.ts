// @vitest-environment node
import { readLogScale, readLogSpan } from "../../src/forest/fallenLog";
import {
    readModel,
    type DeepReadonly,
    type HeightfieldSurface,
} from "@spawnite/engine";
import {
    createGroundSurface,
    defaultCharacterController,
} from "@spawnite/engine/core";
import {
    findTerrainCell,
    heightfieldMapSchema,
    readPaintGrid,
} from "@spawnite/schema";
import { describe, expect, it } from "vitest";
import { isUnderWater, Landmark } from "../../src/forest/biome";
import {
    readYoungModel,
    readYoungReachShare,
    youngModels,
} from "../../src/forest/youngSpruce";
import { createCanopy, createFloorLight } from "../../src/forest/floorLight";
import {
    createTrunkIndex,
    listLandmarkGrowth,
    listThickets,
    listYoungGrowth,
    plantForest,
    youngGrowth,
    youngHeights,
} from "../../src/forest/forestPlanting";
import models from "../../src/models.json";
//  The game's model registry, which the plant guard reads each prop's
//  model through, as the page does.
import "../../src/models";
import catalog from "../../public/assets/catalog.json";
import map from "../../src/maps/forest-edge.json";
import {
    forestEdge,
    forestEdgeBiome,
    handCrowns,
} from "../../src/maps/forestEdgeBiome";
import { forestEdgeCameraReach } from "../../src/scenes/forestEdgeCamera";

//  The forest edge walks where a player goes: the Great Fire's lit land
//  and the four roads out of it hold no ground the character slides off
//  and no pocket it cannot walk out of. The light-claim design page sets
//  the lit land at 200 m round the map's middle, and the claims' roads run
//  along the map's axes, 6 m wide.

const surface = createGroundSurface(heightfieldMapSchema.parse(map));
const { size } = map;
const half = size / 2;
const points = size + 1;
const heights = Float64Array.from({ length: points * points }, (_, index) =>
    surface.readHeightAt({
        x: (index % points) - half,
        z: Math.floor(index / points) - half,
    }),
);
const readHeight = (column: number, row: number) =>
    heights[row * points + column];

/** Degrees of the steepest of the four triangles a 1 m cell can split
 *  into, whichever diagonal the collider takes. */
function readCellSlope(column: number, row: number) {
    const a = readHeight(column, row);
    const b = readHeight(column + 1, row);
    const c = readHeight(column, row + 1);
    const d = readHeight(column + 1, row + 1);
    const tilt = (dx: number, dz: number) =>
        Math.atan(Math.hypot(dx, dz)) * (180 / Math.PI);
    return Math.max(
        tilt(b - a, c - a),
        tilt(d - c, d - b),
        tilt(b - a, d - b),
        tilt(d - c, c - a),
    );
}

const litRadius = 200;
const roadHalfWidth = 3;
/** The map's last metres, where the ground may wall the world in. */
const edge = 8;
const walkable = (defaultCharacterController.maxSlopeRadians * 180) / Math.PI;

const isWhereAPlayerGoes = (x: number, z: number) =>
    Math.max(Math.abs(x), Math.abs(z)) < half - edge &&
    (Math.hypot(x, z) <= litRadius ||
        Math.min(Math.abs(x), Math.abs(z)) <= roadHalfWidth);

const cells = size * size;
const slopes = Float64Array.from({ length: cells }, (_, index) =>
    readCellSlope(index % size, Math.floor(index / size)),
);
const cellCentre = (index: number) => ({
    x: (index % size) - half + 0.5,
    z: Math.floor(index / size) - half + 0.5,
});

describe("the forest edge's ground", () => {
    it("holds no ground steeper than the character walks where a player goes", () => {
        const steep: string[] = [];
        for (let index = 0; index < cells; index++) {
            const { x, z } = cellCentre(index);
            if (isWhereAPlayerGoes(x, z) && slopes[index] > walkable)
                steep.push(`(${x}, ${z}) ${slopes[index].toFixed(0)}°`);
        }
        expect(steep.slice(0, 20)).toEqual([]);
    });

    it("walks from the spot to every standable cell where a player goes", () => {
        const [spotX, spotZ] = forestEdgeBiome.spawn.anchor;
        const start =
            Math.floor(spotZ + half) * size + Math.floor(spotX + half);
        const reached = new Uint8Array(cells);
        const queue = [start];
        reached[start] = 1;
        while (queue.length > 0) {
            const index = queue.pop()!;
            const column = index % size;
            const row = Math.floor(index / size);
            for (let rowOffset = -1; rowOffset <= 1; rowOffset++)
                for (let columnOffset = -1; columnOffset <= 1; columnOffset++) {
                    const nextColumn = column + columnOffset;
                    const nextRow = row + rowOffset;
                    if (
                        nextColumn < 0 ||
                        nextRow < 0 ||
                        nextColumn >= size ||
                        nextRow >= size
                    )
                        continue;
                    const next = nextRow * size + nextColumn;
                    if (reached[next] || slopes[next] > walkable) continue;
                    reached[next] = 1;
                    queue.push(next);
                }
        }
        const pockets: string[] = [];
        for (let index = 0; index < cells; index++) {
            const { x, z } = cellCentre(index);
            if (
                isWhereAPlayerGoes(x, z) &&
                slopes[index] <= walkable &&
                !reached[index]
            )
                pockets.push(`(${x}, ${z})`);
        }
        expect(pockets.slice(0, 20)).toEqual([]);
    });

    it("climbs each road at a walking grade past the spot's clearing", () => {
        //  25° is the reshape's limit on a road; a degree over it is the
        //  metre samples' own error.
        const steepest = [
            [1, 0],
            [0, 1],
            [-1, 0],
            [0, -1],
        ].map(([dx, dz]) => {
            let most = 0;
            for (let along = 45; along < half - edge; along++) {
                const rise =
                    surface.readHeightAt({
                        x: dx * (along + 1),
                        z: dz * (along + 1),
                    }) - surface.readHeightAt({ x: dx * along, z: dz * along });
                most = Math.max(
                    most,
                    Math.atan(Math.abs(rise)) * (180 / Math.PI),
                );
            }
            return Math.round(most);
        });
        expect(Math.max(...steepest)).toBeLessThanOrEqual(26);
    });
});

/** How far a model's crown reaches from its axis as a share of its
 *  height: the farthest corner of its bounds across x and z, which encloses
 *  every bough at any turn, read from the manifest so a rebuilt model moves
 *  the check with it (independent of the rule's own reading). */
const readModelReach = (name: string) => {
    const { min, max } = models[name as keyof typeof models].bounds;
    return (
        Math.max(
            ...[min[0], max[0]].flatMap((x) =>
                [min[2], max[2]].map((z) => Math.hypot(x, z)),
            ),
        ) / max[1]
    );
};

describe("the forest edge's floor", () => {
    const ground = {
        readHeight: (x: number, z: number) => surface.readHeightAt({ x, z }),
        readSlope: (x: number, z: number) => surface.readSlopeAt({ x, z }),
        half,
    };
    const inMap = (x: number, z: number) =>
        Math.abs(x) < half - 1 && Math.abs(z) < half - 1;
    const isDry = (x: number, z: number) =>
        !isUnderWater(ground.readHeight(x, z), surface.sea);
    const stand = forestEdge
        .listStand(ground, half * Math.SQRT2, inMap)
        .filter((tree) => inMap(tree.x, tree.z) && isDry(tree.x, tree.z));
    const readStandCanopy = createCanopy(
        [...forestEdge.listCrowns(stand), ...handCrowns],
        half,
    );
    const young = forestEdge
        .listRegeneration(ground, readStandCanopy)
        .filter((tree) => isDry(tree.x, tree.z));
    const { terrain } = heightfieldMapSchema.parse(map);
    if (!terrain) throw new Error("forest-edge.json holds no terrain");
    const paint = readPaintGrid(terrain);
    const woodland = new Set([
        "needle-duff",
        "thicket-litter",
        "deep-duff",
        "forest-ground",
    ]);
    /** How much of a cell's ground is the woodland floor, 0 to 1. */
    const readWoodland = (x: number, z: number) => {
        const at = findTerrainCell(paint, [x, z]);
        const name = (value: number) =>
            Number.isNaN(value) ? "" : paint.materials[value];
        const blend = Number.isNaN(paint.blend[at]) ? 0 : paint.blend[at];
        return (
            (woodland.has(name(paint.paint[at])) ? 1 - blend : 0) +
            (woodland.has(name(paint.overlay[at])) ? blend : 0)
        );
    };
    const isAwayFromTrack = (x: number, z: number) =>
        forestEdge.readTrackDistance(x, z) > 2 &&
        forestEdge.readClearing(x, z) < 0.3;

    it("lays a woodland floor under the stand's trunks", () => {
        const trunks = stand.filter(
            (tree) => tree.height > 10 && isAwayFromTrack(tree.x, tree.z),
        );
        expect(trunks.length).toBeGreaterThan(500);
        const under = trunks.filter(
            (tree) => readWoodland(tree.x, tree.z) > 0.9,
        );
        expect(under.length / trunks.length).toBeGreaterThan(0.95);
    });

    it("stands young pines in clumps at the bowl's drip lines, off the track", () => {
        //  Set E's lock: young pines with boughs to the ground between the
        //  bowl's trunks, in clumps of two to four at an adult's drip line,
        //  each crown 2 m off the track's middle.
        const clumps = forestEdge.listBowlUnderstory(ground, stand);
        expect(clumps.length).toBeGreaterThan(150);
        for (const clump of clumps) {
            expect(clump.pines.length).toBeGreaterThanOrEqual(2);
            expect(clump.pines.length).toBeLessThanOrEqual(4);
            const crown = forestEdge.readCrownRadius(
                clump.trunk.height,
                clump.trunk.age,
            );
            const out = Math.hypot(
                clump.x - clump.trunk.x,
                clump.z - clump.trunk.z,
            );
            expect(out / crown).toBeGreaterThan(0.8);
            expect(out / crown).toBeLessThan(1.4);
            for (const pine of clump.pines) {
                const edge =
                    forestEdge.readTrackDistance(pine.x, pine.z) -
                    readModelReach(readYoungModel(pine.height, pine.pick)) *
                        pine.height;
                expect({ ...pine, isClear: edge > 2 }).toEqual({
                    ...pine,
                    isClear: true,
                });
                expect(forestEdge.readClearing(pine.x, pine.z)).toBeLessThan(
                    0.3,
                );
            }
        }
        //  Deadfall between: a log beside some clumps, across the slope,
        //  its whole span off the track.
        const logs = clumps.flatMap((clump) => (clump.log ? [clump.log] : []));
        expect(logs.length).toBeGreaterThan(20);
        for (const log of logs) {
            const { turn, from, to } = readLogSpan(log, readLogScale(log.pick));
            for (const along of [from, 0, to])
                expect(
                    forestEdge.readTrackDistance(
                        log.x + Math.cos(turn) * along,
                        log.z - Math.sin(turn) * along,
                    ),
                ).toBeGreaterThan(2);
        }
    });

    it("keeps every young spruce's crown 2 m off the track's middle", () => {
        //  A young spruce carries its boughs to the ground, out from its
        //  axis as far as its model's bounds reach at its height.
        const crownEdge = (
            x: number,
            z: number,
            height: number,
            name: string,
        ) => forestEdge.readTrackDistance(x, z) - readModelReach(name) * height;
        const growth = young.filter((tree) => tree.height <= 4.5);
        expect(growth.length).toBeGreaterThan(100);
        for (const tree of growth)
            expect(
                crownEdge(
                    tree.x,
                    tree.z,
                    tree.height,
                    readYoungModel(tree.height, tree.pick),
                ),
            ).toBeGreaterThan(2);
        //  The spawn's young growth set by hand, at each model's height
        //  and its own scale.
        for (const [name, list] of Object.entries(youngGrowth))
            for (const [right, ahead, scale] of list) {
                const [x, z] = forestEdge.fromView(right, ahead);
                expect({
                    name,
                    right,
                    ahead,
                    isClear:
                        crownEdge(x, z, youngHeights[name] * scale, name) > 2,
                }).toEqual({ name, right, ahead, isClear: true });
            }
        //  The thickets and the landmarks' young growth as the dressing
        //  places them.
        const solidTrunks = forestEdge.listPlantingSpacing(stand, young);
        const thicketTrees = listThickets(
            ground,
            createCanopy(
                [...forestEdge.listCrowns([...stand, ...young]), ...handCrowns],
                half,
            ),
            createTrunkIndex(solidTrunks),
        );
        const landmarkTrees = forestEdge
            .listLandmarks(ground, readStandCanopy, solidTrunks)
            .filter((piece) => piece.kind === Landmark.Saplings)
            .flatMap(listLandmarkGrowth);
        expect(thicketTrees.length).toBeGreaterThan(100);
        expect(landmarkTrees.length).toBeGreaterThan(100);
        for (const tree of thicketTrees)
            expect(
                crownEdge(
                    tree.x,
                    tree.z,
                    tree.height,
                    readYoungModel(tree.height, tree.pick),
                ),
            ).toBeGreaterThan(2);
        for (const tree of landmarkTrees)
            expect(
                crownEdge(tree.x, tree.z, tree.height, tree.name),
            ).toBeGreaterThan(2);
    });

    it("spreads the short young growth over both fuller shapes, inside the reach its check takes", () => {
        //  No stick of a young spruce stands: a tree under 2 m draws either
        //  fuller shape by its pick, and the clearance checks take the
        //  wider of the two.
        const growth = listYoungGrowth({
            ground,
            stand,
            readCanopy: readStandCanopy,
            isDry,
        });
        const trees = [
            ...growth.regenerationTrees,
            ...growth.thicketTrees,
            ...growth.bowlPines,
        ];
        const short = trees.filter((tree) => tree.height < 2);
        expect(short.length).toBeGreaterThan(100);
        const first = short.filter(
            (tree) => readYoungModel(tree.height, tree.pick) === youngModels[0],
        ).length;
        expect(first / short.length).toBeGreaterThan(0.35);
        expect(first / short.length).toBeLessThan(0.65);
        for (const tree of trees)
            expect(readYoungReachShare(tree.height)).toBeGreaterThanOrEqual(
                readModelReach(readYoungModel(tree.height, tree.pick)) - 1e-12,
            );
    });

    //  The lines a player walks, derived from the map: the track's middle,
    //  its last leg run on over the bank to the water, as the shore shot's
    //  walk goes, each path the map names through its waypoints, and the
    //  water's edge in the lit land, each metre cell dry beside a wet one.
    const segments: [number, number, number, number][] = [];
    const addLine = (points: readonly (readonly number[])[]) => {
        for (let index = 1; index < points.length; index++)
            segments.push([
                points[index - 1][0],
                points[index - 1][1],
                points[index][0],
                points[index][1],
            ]);
    };
    const track = forestEdge.trackPoints;
    addLine(track);
    const [lastX, lastZ] = track.at(-1)!;
    const [legX, legZ] = track.at(-2)!;
    const leg = Math.hypot(lastX - legX, lastZ - legZ);
    let bank = 0;
    while (
        isDry(
            lastX + ((lastX - legX) / leg) * bank,
            lastZ + ((lastZ - legZ) / leg) * bank,
        )
    )
        bank += 0.25;
    addLine([
        [lastX, lastZ],
        [
            lastX + ((lastX - legX) / leg) * bank,
            lastZ + ((lastZ - legZ) / leg) * bank,
        ],
    ]);
    for (const path of Object.values(heightfieldMapSchema.parse(map).paths))
        addLine(path.points);
    const shore: [number, number][] = [];
    for (let x = -litRadius; x <= litRadius; x++)
        for (let z = -litRadius; z <= litRadius; z++)
            if (
                Math.hypot(x, z) <= litRadius &&
                isDry(x, z) &&
                (!isDry(x + 1, z) ||
                    !isDry(x - 1, z) ||
                    !isDry(x, z + 1) ||
                    !isDry(x, z - 1))
            )
                shore.push([x, z]);
    /** Metres from a map point to the nearest line a player walks. */
    const readWalkedDistance = (x: number, z: number) => {
        let nearest = Infinity;
        for (const [ax, az, bx, bz] of segments) {
            const dx = bx - ax;
            const dz = bz - az;
            const along = Math.min(
                Math.max(
                    ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz),
                    0,
                ),
                1,
            );
            nearest = Math.min(
                nearest,
                Math.hypot(x - ax - along * dx, z - az - along * dz),
            );
        }
        for (const [shoreX, shoreZ] of shore)
            nearest = Math.min(nearest, Math.hypot(x - shoreX, z - shoreZ));
        return nearest;
    };

    it("keeps every young pine and sapling the camera's reach off every walked line", () => {
        //  The camera stands up to its reach from the character, so a crown
        //  inside that reach of a walked line comes between them as the
        //  view turns, and no cover fades to clear it. The shore shot's
        //  place lies on the bank's line.
        expect(bank).toBeGreaterThan(5);
        expect(shore.length).toBeGreaterThan(100);
        expect(readWalkedDistance(22.5, 85.5)).toBeLessThan(0.5);
        const crowded: string[] = [];
        const check = (
            what: string,
            x: number,
            z: number,
            crownReach: number,
        ) => {
            const edge = readWalkedDistance(x, z) - crownReach;
            if (edge <= forestEdgeCameraReach)
                crowded.push(
                    `${what} (${x.toFixed(1)}, ${z.toFixed(1)}) ${edge.toFixed(1)} m`,
                );
        };
        //  The growth the dressing draws, each crown at its model's reach.
        const growth = listYoungGrowth({
            ground,
            stand,
            readCanopy: readStandCanopy,
            isDry,
        });
        for (const tree of growth.regenerationTrees)
            check(
                "young spruce",
                tree.x,
                tree.z,
                readModelReach(readYoungModel(tree.height, tree.pick)) *
                    tree.height,
            );
        for (const pine of growth.bowlPines)
            check(
                "bowl pine",
                pine.x,
                pine.z,
                readModelReach(readYoungModel(pine.height, pine.pick)) *
                    pine.height,
            );
        for (const tree of growth.thicketTrees)
            check(
                "thicket pine",
                tree.x,
                tree.z,
                readModelReach(readYoungModel(tree.height, tree.pick)) *
                    tree.height,
            );
        for (const { growth: trees } of growth.landmarks)
            for (const tree of trees)
                check(
                    tree.name,
                    tree.x,
                    tree.z,
                    readModelReach(tree.name) * tree.height,
                );
        expect(growth.bowlPines.length).toBeGreaterThan(400);
        expect(growth.thicketTrees.length).toBeGreaterThan(400);
        for (const [name, list] of Object.entries(youngGrowth))
            for (const [right, ahead, scale] of list) {
                const [x, z] = forestEdge.fromView(right, ahead);
                check(
                    `${name} at ${right}, ${ahead}`,
                    x,
                    z,
                    readModelReach(name) * youngHeights[name] * scale,
                );
            }
        expect(crowded).toEqual([]);
    });

    /** The catalog tags a living plant carries, one at least. */
    const livingTags = new Set(["tree", "plant", "foliage", "fern"]);
    /** The tags of the solid wood the living tags also reach. */
    const solidTags = new Set(["stump", "snag", "dead", "bark"]);
    /** The catalog's entries by their path under `assets/`. */
    const catalogEntries = new Map<string, { tags?: readonly string[] }>(
        Object.entries(catalog),
    );
    /** The game's folder on the games site, which the engine reads a
     *  served path from, a leading `/` included. */
    const page = "https://games.invalid/last-light/";
    const assetsFolder = new URL("assets/", page);
    /** A model's file under `assets/` as the page loads it, or undefined
     *  where the engine resolves it to nothing the game serves there. */
    const readAssetFile = (model: string) => {
        let url: URL;
        try {
            url = new URL(readModel(model), page);
        } catch {
            return undefined;
        }
        if (
            url.origin !== assetsFolder.origin ||
            !url.pathname.startsWith(assetsFolder.pathname)
        )
            return undefined;
        return decodeURIComponent(
            url.pathname.slice(assetsFolder.pathname.length),
        );
    };
    /** Whether a model's catalog tags make it a living plant. */
    const isPlant = (tags: readonly string[]) =>
        tags.some((tag) => livingTags.has(tag)) &&
        !tags.some((tag) => solidTags.has(tag));
    /** The props whose model is a plant, and those whose model reads to
     *  no tagged catalog entry, by their names in the map. Each model is
     *  read as the engine reads it, through the game's registry. */
    const listPlantProps = (props: Record<string, object>) => {
        const plants: string[] = [];
        const unclassified: string[] = [];
        for (const [name, prop] of Object.entries(props)) {
            if (!("model" in prop) || typeof prop.model !== "string") continue;
            const file = readAssetFile(prop.model);
            const tags =
                file === undefined ? undefined : catalogEntries.get(file)?.tags;
            if (!tags?.length) unclassified.push(name);
            else if (isPlant(tags)) plants.push(name);
        }
        return { plants, unclassified };
    };

    it("places no plant as a map prop", () => {
        //  A map prop takes the engine's contact occlusion at Minimum and
        //  Low as a solid oval over its bounds, which turns the ground under
        //  a sparse plant black; the dressing draws the plants.
        //  A plant is a living one by the catalog's tags: a tree, a
        //  plant, foliage or a fern, and no stump, snag, dead wood or a
        //  mark on bark, which stand solid. A model the catalog cannot
        //  classify fails too, since it could be a plant.
        expect(listPlantProps(map.props)).toEqual({
            plants: [],
            unclassified: [],
        });
    });

    it("reads a prop's plant through every form its model takes", () => {
        //  A registered name, a path from the site's root, one from the
        //  page's folder and one bare, each naming the young spruce.
        const sapling = models["sapling-spruce-a-v2"].path;
        expect(
            listPlantProps({
                named: { model: "sapling-spruce-a-v2" },
                rooted: { model: `/${sapling}` },
                relative: { model: `./${sapling}` },
                bare: { model: sapling },
            }),
        ).toEqual({
            plants: ["named", "rooted", "relative", "bare"],
            unclassified: [],
        });
        //  A name nobody registers, a file the catalog does not list, and
        //  a file another site serves read as no plant nor as solid.
        expect(
            listPlantProps({
                unregistered: { model: "sapling-spruce-a" },
                unlisted: { model: "assets/forest/sapling-spruce-z.glb" },
                elsewhere: { model: `https://example.com/${sapling}` },
            }),
        ).toEqual({
            plants: [],
            unclassified: ["unregistered", "unlisted", "elsewhere"],
        });
    });

    it("draws a landmark's short growth as a fuller young spruce at its height", () => {
        const growth = Array.from({ length: 40 }, (_, index) =>
            listLandmarkGrowth({
                kind: Landmark.Saplings,
                x: -100,
                z: -100,
                yaw: 0,
                pick: (index + 0.5) / 40,
            }),
        ).flat();
        for (const tree of growth)
            expect(tree.height).toBeCloseTo(
                youngHeights[tree.name] * tree.scale,
                6,
            );
        const short = growth.filter((tree) => tree.height < 2);
        expect(short.length).toBeGreaterThan(10);
        expect(new Set(short.map((tree) => tree.name))).toEqual(
            new Set(youngModels),
        );
    });

    it("keeps the authored meadow open under the paint's reference canopy", () => {
        // The saved paint predates the shared planting cut.
        const readLight = createFloorLight(
            createCanopy(
                [...forestEdge.listCrowns([...stand, ...young]), ...handCrowns],
                half,
            ),
            half,
        );
        let lit = 0;
        let wooded = 0;
        for (let x = -half + 4; x < half - 4; x += 3)
            for (let z = -half + 4; z < half - 4; z += 3) {
                if (readLight(x, z) < 0.99 || !isAwayFromTrack(x, z)) continue;
                if (!isDry(x, z) || ground.readSlope(x, z) > 0.7) continue;
                lit++;
                if (readWoodland(x, z) > 0) wooded++;
            }
        expect(lit).toBeGreaterThan(2000);
        expect(wooded / lit).toBeLessThan(0.01);
    });

    it("clears a former pole's shade from the live floor canopy", () => {
        const ground = surface as unknown as DeepReadonly<HeightfieldSurface>;
        const { source } = plantForest(ground).canopy;
        expect(source?.readFloorCanopy(121.853, 67.176)).toBe(0);
    });
});
