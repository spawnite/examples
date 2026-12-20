// @vitest-environment node
import { afterAll, describe, expect, it, vi } from "vitest";
import {
    box,
    createGroundSurface,
    definePrefab,
    measureLength,
    requireAuthority,
    spawn,
} from "@spawnite/engine/core";
import { heightfieldMapSchema } from "@spawnite/schema";
import valleyMap from "../../src/maps/valley.json";
import { listForestSites } from "../../src/gathering/forestSites";
import { NodeKind } from "../../src/gathering/resources";
import {
    addFootprint,
    homeStones,
    indexFootprints,
    isClearOfFootprints,
    listHomeStones,
    outcropShares,
    readStoneRadius,
} from "../../src/gathering/homeStones";
import { forestEdge } from "../../src/maps/forestEdgeBiome";
import { granite, isUnderWater } from "../../src/forest/biome";
import { readGraniteRadius } from "../../src/forest/granite";
import { readStandModel } from "../../src/forest/standTrees";
import {
    findValleyGroundRefusal,
    readValleyRoadDistance,
    roadClearance,
    roadHalfWidth,
} from "../../src/lantern/claims";
import { reservationRadius } from "../../src/lantern/lantern";
import {
    designValley,
    isClearOfValleyBorder,
    mapValleys,
    valleySpawn,
} from "../../src/lantern/valley";
import { isInLandmarkCut } from "../../src/landmarks/sites";
import { cycleSeconds, nightSeconds } from "../../src/night/clock";
import {
    checkSpawn,
    readGroundHeight,
    SpawnCheck,
    startSpawnSearches,
} from "../../src/night/ground";
import { openNight } from "../night/scene";

//  The valley's rules, the Pine's clearing among them, hoisted over the
//  imports, before any module reads its map: the config pins the forest edge.
vi.hoisted(() => {
    vi.stubEnv("SCENE_GAME_MAP", "valley");
});
afterAll(() => {
    vi.unstubAllEnvs();
});

//  The stones by new homes: a rock a short walk from any home planted in
//  the bowl round the Pine, on the valley's own ground.

/** The valley's ground, 2.4 km across on 4 m cells, and its valley. */
const surface = createGroundSurface(heightfieldMapSchema.parse(valleyMap));
const valley = mapValleys.valley;
const ground = {
    readHeight: (x: number, z: number) => surface.readHeightAt({ x, z }),
    readSlope: (x: number, z: number) => surface.readSlopeAt({ x, z }),
    half: surface.size / 2,
};
const sites = listForestSites(ground, surface.sea, valley);
const outcrops = sites.filter(({ kind }) => kind === NodeKind.OreOutcrop);
const stand = forestEdge.listStand(
    ground,
    ground.half * Math.SQRT2,
    (x, z) => Math.abs(x) < ground.half - 1 && Math.abs(z) < ground.half - 1,
);
const stones = listHomeStones(ground, surface.sea, valley, stand);
const fromPine = ({ x, z }: { x: number; z: number }) =>
    Math.hypot(x - valley.pine.x, z - valley.pine.z);

/** The plantable home places on a 5 m grid, from the plaza's edge to
 *  300 m from the Pine: where the valley's ground rule takes a home. */
function listHomePlaces() {
    const places: { x: number; z: number }[] = [];
    for (let x = -300; x <= 300; x += 5)
        for (let z = -300; z <= 300; z += 5) {
            if (fromPine({ x, z }) > 300) continue;
            const refusal = findValleyGroundRefusal(valley, x, z, {
                readSlopeAt: (at) => surface.readSlopeAt(at),
                isUnderWaterAt: (at) => surface.isUnderWaterAt(at),
            });
            if (refusal === null) places.push({ x, z });
        }
    return places;
}

/** The lattice's cells whose whole jitter box is open, flat, dry floor
 *  from 100 to 300 m from the Pine, by `column,row`: where a stone's tries
 *  meet nothing of the rule's keep-outs but a trunk. */
function listOpenCells() {
    const { step, jitter } = homeStones;
    const box = (step * jitter) / 2;
    const cells: string[] = [];
    for (let column = -7; column <= 7; column++)
        for (let row = -7; row <= 7; row++) {
            const x = (column + 0.5) * step;
            const z = (row + 0.5) * step;
            const away = fromPine({ x, z });
            if (away < 100 + box * Math.SQRT2 || away > 300) continue;
            const corners = [
                [x - box, z - box],
                [x + box, z - box],
                [x - box, z + box],
                [x + box, z + box],
                [x, z],
            ];
            const isOpen = corners.every(
                ([cx, cz]) =>
                    readValleyRoadDistance(valley, cx, cz) >
                        roadHalfWidth + roadClearance + homeStones.widest &&
                    forestEdge.readTrackDistance(cx, cz) > 10 &&
                    forestEdge.readClearing(cx, cz) < 0.1 &&
                    !isInLandmarkCut(cx, cz) &&
                    !isUnderWater(ground.readHeight(cx, cz), surface.sea) &&
                    ground.readSlope(cx, cz) < homeStones.steepest / 2,
            );
            if (isOpen) cells.push(`${column},${row}`);
        }
    return cells;
}

describe("the stones by new homes and the ore outcrops", () => {
    //  At 45% of the cells, half of the home places on 10 m steps to the
    //  line had an outcrop inside 36 m, nine in ten inside 63 m, and the
    //  farthest 99 m off (measured 2026-11-22).
    it("stands an ore outcrop inside 100 m of every home planted from the plaza's edge to 300 m from the Pine", () => {
        const places = listHomePlaces();
        //  The ring's plantable ground, the bot's place by the plaza too.
        expect(places.length).toBeGreaterThan(5_000);
        const far = places.filter((place) =>
            outcrops.every(
                (outcrop) =>
                    Math.hypot(outcrop.x - place.x, outcrop.z - place.z) > 100,
            ),
        );
        expect(far).toEqual([]);
    });

    it("stands outcrops at one rate inside the line and at twice it past the line", () => {
        expect(outcropShares.past).toBe(2 * outcropShares.inside);
        const line = designValley.lineRadius * valley.scale;
        //  Outcrops a square kilometre, over the ground each count stands on.
        const density = (from: number, to: number) => {
            const count = outcrops.filter((outcrop) => {
                const away = fromPine(outcrop);
                return away >= from && away < to;
            }).length;
            return (count / (Math.PI * (to * to - from * from))) * 1e6;
        };
        const near = density(100, 350);
        const far = density(350, line);
        //  One rate: the near ring and the far one within a quarter.
        expect(far / near).toBeGreaterThan(0.75);
        expect(far / near).toBeLessThan(1.25);
        //  Past the line, to the map's inscribed circle, twice.
        const deep = density(line, ground.half);
        const valleyRate = density(100, line);
        expect(deep / valleyRate).toBeGreaterThan(1.5);
        expect(deep / valleyRate).toBeLessThan(2.5);
    });

    it("stands no stone in or against the forest's granite or its ledges, its gap kept", () => {
        const pieces = [
            ...forestEdge.listGranite(ground, ground.half * Math.SQRT2),
            ...forestEdge.listGraniteLedges(ground, ground.half * Math.SQRT2),
        ];
        expect(pieces.length).toBeGreaterThan(100);
        const touching = stones.filter((stone) =>
            pieces.some(
                (piece) =>
                    measureLength(piece.x - stone.x, piece.z - stone.z) <=
                    readGraniteRadius(piece) +
                        readStoneRadius(stone) +
                        homeStones.gap,
            ),
        );
        expect(touching).toEqual([]);
    });

    it("refuses a stone clear of a boulder's footprint but inside the gap, and takes one past it", () => {
        //  A 2 m boulder and a 1 m stone touch at 3 m, and the gap is 1 m.
        expect(homeStones.gap).toBe(1);
        const index = indexFootprints([{ x: 0, z: 0, radius: 2 }], 24);
        expect(isClearOfFootprints(index, 3.5, 0, 1)).toBe(false);
        expect(isClearOfFootprints(index, 4.1, 0, 1)).toBe(true);
        //  A footprint across a cell's edge counts too.
        const across = indexFootprints([{ x: 23.5, z: 0, radius: 2 }], 24);
        expect(isClearOfFootprints(across, 27, 0, 1)).toBe(false);
        expect(isClearOfFootprints(across, 27.6, 0, 1)).toBe(true);
    });

    it("finds a footprint two cells away where the cells are narrower than its reach, one added later too", () => {
        //  3.2 m apart, inside the 4 m a 2 m footprint, a 1 m stone and
        //  the gap take, in cells 0 and 2 of 3 m.
        const index = indexFootprints([{ x: 2.9, z: 0, radius: 2 }], 3);
        expect(isClearOfFootprints(index, 6.1, 0, 1)).toBe(false);
        const later = indexFootprints([], 3);
        expect(isClearOfFootprints(later, 6.1, 0, 1)).toBe(true);
        addFootprint(later, { x: 2.9, z: 0, radius: 2 });
        expect(isClearOfFootprints(later, 6.1, 0, 1)).toBe(false);
    });

    it("refuses an index of no width or of a size that is no number, which no search could cover", () => {
        for (const size of [0, -3, Number.NaN, Number.POSITIVE_INFINITY])
            expect(() => indexFootprints([], size)).toThrow(/cell size/);
    });

    it("refuses a footprint or a stone of no real radius, and a cell too small for its reach, rather than search without end or call it clear", () => {
        for (const radius of [-1, Number.NaN, Number.POSITIVE_INFINITY])
            expect(() =>
                addFootprint(indexFootprints([], 3), { x: 0, z: 0, radius }),
            ).toThrow(/footprint/);
        expect(() =>
            addFootprint(indexFootprints([], 3), {
                x: Number.NaN,
                z: 0,
                radius: 1,
            }),
        ).toThrow(/footprint/);
        const index = indexFootprints([{ x: 0, z: 0, radius: 1 }], 3);
        for (const radius of [-1, Number.NaN, Number.POSITIVE_INFINITY])
            expect(() => isClearOfFootprints(index, 0, 0, radius)).toThrow(
                /stone/,
            );
        expect(() => isClearOfFootprints(index, Number.NaN, 0, 1)).toThrow(
            /stone/,
        );
        //  Over 0, so the size passes, and far too small for any search.
        expect(() =>
            isClearOfFootprints(indexFootprints([], Number.MIN_VALUE), 0, 0, 1),
        ).toThrow(/cells/);
    });

    it("makes no node of the forest's granite: an outcrop stands only on an ore stone", () => {
        //  An ore stone in the circle's border or past it is scenery.
        const orePlaces = new Set(
            stones
                .filter(
                    (stone) =>
                        stone.isOre &&
                        isClearOfValleyBorder(valley, stone.x, stone.z),
                )
                .map((stone) => `${stone.x},${stone.z}`),
        );
        expect(orePlaces.size).toBeGreaterThan(100);
        expect(
            outcrops.filter(
                (outcrop) => !orePlaces.has(`${outcrop.x},${outcrop.z}`),
            ),
        ).toEqual([]);
        //  Every ore stone the water leaves dry and the border clear is an
        //  outcrop.
        expect(outcrops.length).toBe(orePlaces.size);
        //  The granite stands as scenery, every piece of it.
        const granitePlaces = new Set(
            forestEdge
                .listGranite(ground, ground.half * Math.SQRT2)
                .map((piece) => `${piece.x},${piece.z}`),
        );
        expect(
            outcrops.filter((outcrop) =>
                granitePlaces.has(`${outcrop.x},${outcrop.z}`),
            ),
        ).toEqual([]);
    });

    it("stands no stone on the plaza, a road or its clearance, the track, the clearing, a site's cut, the water, steep ground or a trunk", () => {
        //  Every trunk of the stand by 8 m cell, read round each stone.
        const trunks = new Map<
            string,
            { x: number; z: number; radius: number }[]
        >();
        for (const tree of stand) {
            const key = `${Math.floor(tree.x / 8)},${Math.floor(tree.z / 8)}`;
            const cell = trunks.get(key) ?? [];
            cell.push({ ...tree, radius: readStandModel(tree).radius });
            trunks.set(key, cell);
        }
        const listTrunksNear = (x: number, z: number) => {
            const near: { x: number; z: number; radius: number }[] = [];
            for (let dx = -1; dx <= 1; dx++)
                for (let dz = -1; dz <= 1; dz++)
                    near.push(
                        ...(trunks.get(
                            `${Math.floor(x / 8) + dx},${Math.floor(z / 8) + dz}`,
                        ) ?? []),
                    );
            return near;
        };
        //  The Deep's own nodes, each a trunk or a run a stone keeps off.
        const deepNodes = sites.filter(
            ({ kind }) =>
                kind !== NodeKind.OreOutcrop && kind !== NodeKind.MarkedTree,
        );
        //  Each stone's breaches of the rule, by name.
        const breaches = stones.flatMap((stone) => {
            const radius = readStoneRadius(stone);
            const { x, z } = stone;
            const rules: [string, boolean][] = [
                //  Where a home's lantern first stands past the plaza.
                [
                    "plaza",
                    fromPine(stone) - radius <
                        valley.plazaRadius + reservationRadius,
                ],
                [
                    "road",
                    readValleyRoadDistance(valley, x, z) - radius <
                        roadHalfWidth + roadClearance,
                ],
                [
                    "track",
                    forestEdge.readTrackDistance(x, z) - radius <
                        granite.trackClearance,
                ],
                ["clearing", forestEdge.readClearing(x, z) >= 0.2],
                ["cut", isInLandmarkCut(x, z)],
                ["water", isUnderWater(ground.readHeight(x, z), surface.sea)],
                ["steep", ground.readSlope(x, z) > homeStones.steepest],
                [
                    "trunk",
                    listTrunksNear(x, z).some(
                        (tree) =>
                            Math.hypot(tree.x - x, tree.z - z) <=
                            radius + tree.radius,
                    ),
                ],
                [
                    "node",
                    deepNodes.some(
                        (node) =>
                            Math.hypot(node.x - x, node.z - z) <= radius + 1.5,
                    ),
                ],
                //  Never where a player's character comes into the world.
                [
                    "spawn",
                    Math.hypot(
                        x - valleySpawn.position[0],
                        z - valleySpawn.position[2],
                    ) <=
                        5 + radius,
                ],
            ];
            return rules
                .filter(([, isBreached]) => isBreached)
                .map(([name]) => `${name} at ${x.toFixed(1)}, ${z.toFixed(1)}`);
        });
        expect(breaches).toEqual([]);
    });

    it("keeps each stone small enough to walk round inside a 4 m room, and two of a group a walk apart", () => {
        for (const stone of stones)
            expect(readStoneRadius(stone)).toBeLessThan(
                homeStones.widest + 1e-9,
            );
        //  A 4 m room keeps a metre and more beside the widest.
        expect(homeStones.widest * 2).toBeLessThanOrEqual(4 - 1.2);
        expect(granite.reachPerScale * homeStones.scale.max).toBeLessThan(
            homeStones.widest + 1e-9,
        );
        //  Two stones of a cell or of neighbouring cells, the only ones
        //  near enough to meet.
        const close: string[] = [];
        for (const [index, stone] of stones.entries())
            for (const other of stones.slice(index + 1))
                if (
                    Math.abs(stone.cell[0] - other.cell[0]) <= 1 &&
                    Math.abs(stone.cell[1] - other.cell[1]) <= 1 &&
                    Math.hypot(stone.x - other.x, stone.z - other.z) <=
                        readStoneRadius(stone) + readStoneRadius(other) + 1
                )
                    close.push(`${stone.x}, ${stone.z}`);
        expect(close).toEqual([]);
    });

    it("leaves some of its lattice's cells empty and stands two or three together in others inside the line, so the stones read as no grid", () => {
        const line = designValley.lineRadius * valley.scale;
        const counts = new Map<string, number>();
        for (const stone of stones) {
            //  Past the line a cell holds its outcrop alone.
            if (fromPine(stone) > line) {
                expect(stone.isOre).toBe(true);
                continue;
            }
            const cell = `${stone.cell[0]},${stone.cell[1]}`;
            counts.set(cell, (counts.get(cell) ?? 0) + 1);
        }
        const groups = [...counts.values()];
        expect(groups.filter((count) => count >= 2).length).toBeGreaterThan(5);
        expect(Math.max(...groups)).toBeLessThanOrEqual(3);
        //  Some cells of open, flat floor well inside the ring hold none,
        //  where every try of the cell would find a place.
        const open = listOpenCells();
        expect(open.length).toBeGreaterThan(40);
        const empty = open.filter((cell) => !counts.has(cell));
        expect(empty.length / open.length).toBeGreaterThan(0.03);
        //  Sizes and turns vary, as the granite's do.
        const sizes = new Set(stones.map(({ scale }) => scale.toFixed(4)));
        expect(sizes.size).toBeGreaterThan(stones.length / 2);
    });

    it("stands every stone but an outcrop inside the line on a map whose line is nearer than the ring's edge", () => {
        //  The forest edge's valley, its line 240 m from its Pine, on level
        //  ground.
        const edge = mapValleys["forest-edge"];
        const level = { readHeight: () => 10, readSlope: () => 0, half: 300 };
        const edgeStones = listHomeStones(
            level,
            0,
            edge,
            forestEdge.listStand(level, 300 * Math.SQRT2, () => true),
        );
        expect(edgeStones.length).toBeGreaterThan(10);
        const line = designValley.lineRadius * edge.scale;
        expect(
            edgeStones.filter(
                (stone) =>
                    !stone.isOre &&
                    Math.hypot(stone.x - edge.pine.x, stone.z - edge.pine.z) +
                        readStoneRadius(stone) >
                        line,
            ),
        ).toEqual([]);
    });

    it("lists the same stones from the same ground", () => {
        expect(listHomeStones(ground, surface.sea, valley, stand)).toEqual(
            stones,
        );
    });

    it("leaves a creature's route from the rim to a lantern with the widest stone 6 m from it", async () => {
        const night = await openNight({ second: cycleSeconds - nightSeconds });
        //  The widest stone as a box round its footprint, standing between
        //  the light's rim and the lantern at the origin.
        const side = homeStones.widest * 2;
        const stone = definePrefab("homeStonesTestStone", {
            collider: { shape: box({ size: [side, 2, side] }) },
        });
        spawn(requireAuthority(night.world), stone, {
            position: [6, readGroundHeight(night.world, 6, 0) + 0.5, 0],
        });
        night.step(1);
        startSpawnSearches();
        expect(checkSpawn(night.world, 6, 0)).toBe(SpawnCheck.Blocked);
        expect(
            checkSpawn(night.world, reservationRadius, 0, { x: 0, z: 0 }),
        ).toBe(SpawnCheck.Clear);
    });
});
