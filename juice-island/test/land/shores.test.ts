// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
    createGroundSurface,
    loadMap,
    readMap,
    requireHeightfieldMap,
} from "@spawnite/engine";
//  Registers the island's maps.
import "../../src/game";
import {
    fullIslandLevel,
    islandShores,
    levelPlaces,
    measureIsland,
    preloadLevel,
    readArrival,
    readIslandOutline,
    readLevelBeach,
    readLevelHeights,
    readLevelTerrain,
    readShoreDistance,
} from "../../src/land/shores";
import {
    boardwalkLegs,
    hidingPlaceSpots,
    plateau,
    sandbar,
    wildTreeSpots,
} from "../../src/land/layout";
import { findOpeningLevel, IslandFeature } from "../../src/land/levels";

await loadMap("island");
const map = requireHeightfieldMap(readMap("island"), "island");
const mapGround = createGroundSurface(map);
const levels = Array.from({ length: fullIslandLevel }, (_, index) => index + 1);
const grounds = new Map(
    levels.map((level) => [
        level,
        createGroundSurface(map, readLevelTerrain(map, level)),
    ]),
);

function readHeight(level: number, [x, z]: [x: number, z: number]) {
    return grounds.get(level)!.readHeightAt({ x, z });
}

describe("the island's shores", () => {
    it("draws a shore for each level below the full island", () => {
        expect(islandShores).toHaveLength(fullIslandLevel - 1);
    });

    it.each(levels)(
        "stands every place of level %i on the plateau, clear of its beach",
        (level) => {
            for (const { name, zone } of levelPlaces.filter(
                (place) => place.level <= level,
            )) {
                const [x, z] = zone.centre;
                expect(readShoreDistance(level, x, z), name).toBeGreaterThan(0);
                const [halfX, halfZ] = [zone.size[0] / 2, zone.size[1] / 2];
                for (const [cornerX, cornerZ] of [
                    [x - halfX, z - halfZ],
                    [x + halfX, z - halfZ],
                    [x + halfX, z + halfZ],
                    [x - halfX, z + halfZ],
                ] as [number, number][])
                    expect
                        .soft(
                            readHeight(level, [cornerX, cornerZ]),
                            `${name}'s corner at level ${level}`,
                        )
                        .toBeCloseTo(
                            mapGround.readHeightAt({ x: cornerX, z: cornerZ }),
                            2,
                        );
            }
        },
    );

    it.each(levels.slice(1))(
        "stands the places level %i adds in the sea a level before",
        (level) => {
            const added = levelPlaces.filter(
                (place) => place.level === level && place.isNewLand,
            );
            expect(added.length).toBeGreaterThan(0);
            for (const { name, zone } of added) {
                expect(readHeight(level, zone.centre), name).toBeGreaterThan(0);
                expect(readHeight(level - 1, zone.centre), name).toBeLessThan(
                    0,
                );
            }
        },
    );

    it.each(levels)("lands a player on level %i's island", (level) => {
        expect(readHeight(level, readArrival(level))).toBeGreaterThan(0);
    });

    /** The dry sand a player searches the rowboat from, within reach of
     *  it, since the rowboat itself sits just under the water. */
    const rowboatApproach: [x: number, z: number] = [
        hidingPlaceSpots.rowboat[0] + 0.6,
        hidingPlaceSpots.rowboat[1],
    ];

    it("keeps the trail's sandbar, landings, trees and hiding places from the level that opens it", () => {
        const level = findOpeningLevel(IslandFeature.Island);
        const landings = boardwalkLegs.flatMap((leg) => [leg[0], leg.at(-1)!]);
        for (const [x, z] of [
            sandbar.centre,
            ...landings,
            ...Object.values(wildTreeSpots),
            ...Object.values(hidingPlaceSpots),
            rowboatApproach,
        ])
            expect(readHeight(level, [x, z]), `${x}, ${z}`).toBeCloseTo(
                mapGround.readHeightAt({ x, z }),
                2,
            );
    });

    it("keeps today's island whole at the full level", () => {
        for (let x = -60; x <= 60; x += 3)
            for (let z = -60; z <= 60; z += 3)
                expect(readHeight(fullIslandLevel, [x, z])).toBe(
                    mapGround.readHeightAt({ x, z }),
                );
    });

    it.each(levels.slice(1))(
        "grows level %i outward from the level before",
        (level) => {
            for (let x = -60; x <= 60; x += 1.5)
                for (let z = -60; z <= 60; z += 1.5) {
                    const before = readHeight(level - 1, [x, z]);
                    if (before > 0)
                        expect(
                            readHeight(level, [x, z]),
                            `${x}, ${z} at level ${level}`,
                        ).toBeGreaterThanOrEqual(before - 0.002);
                }
        },
    );

    it("caps the ground at the shore's profile, not the map's height, so an edit inland stands", () => {
        const height = readLevelHeights(map, 1)!;
        //  The lime plot stands 4.5 m and more inland: a raise there stays.
        expect(height(-16, 0)).toBeGreaterThan(plateau + 0.5);
        //  The east plot lies far out at sea.
        expect(height(16, 0)).toBeLessThan(-1);
        expect(readLevelHeights(map, fullIslandLevel)).toBeUndefined();
    });

    it("lays sand on each level's new beach", () => {
        const level1 = grounds.get(1)!;
        //  The level 1 island's north beach, today's lawn.
        const beach = { x: -17, z: -7.5 };
        expect(level1.readHeightAt(beach)).toBeGreaterThan(0);
        expect(level1.readHeightAt(beach)).toBeLessThan(plateau);
        expect(readLevelTerrain(map, 1).materials).toContain("sand");
    });

    it("keeps the map's sand where its shore moves the ground, so no strip of the rules' lawn rings the beach", () => {
        //  The engine draws a cell with a corner a `GroundHeights` moved
        //  more than a centimetre in the map's rules, whose base is lawn.
        const terrain = map.terrain!;
        const half = terrain.size / 2;
        const readGrid = (rows: string[]) => rows.map((row) => row.split(" "));
        const mapHeights = readGrid(terrain.height!).map((row) =>
            row.map(Number),
        );
        const paint = readGrid(terrain.paint!);
        const overlay = readGrid(terrain.overlay!);
        const blend = readGrid(terrain.blend!);
        const [sand, grass, , path] = ["sand", "grass", "dirt", "path"].map(
            (name) => String(terrain.materials!.indexOf(name)),
        );
        for (const level of levels.slice(0, -1)) {
            const height = readLevelHeights(map, level)!;
            //  The ground the engine stands at a grid point, unrounded.
            const readSink = (row: number, column: number) =>
                Math.min(
                    mapHeights[row][column],
                    height(column - half, row - half)!,
                );
            const isMoved = (row: number, column: number) =>
                readSink(row, column) < mapHeights[row][column] - 0.01;
            //  The level's ground as the engine reads it, from those sinks.
            const ground = createGroundSurface(map, {
                ...readLevelTerrain(map, level),
                height: mapHeights.map((line, row) =>
                    line.map((_, column) => readSink(row, column)).join(" "),
                ),
            });
            const beach = readLevelBeach(map, level);
            const painted = new Set(
                [...beach.sand, ...beach.wetSand].map(String),
            );
            const lawnLeft: string[] = [];
            const sandLost: string[] = [];
            const lawnPainted: string[] = [];
            const beachLost: string[] = [];
            const seaPainted: string[] = [];
            for (let row = 0; row < terrain.size; row++)
                for (let column = 0; column < terrain.size; column++) {
                    const corners = [
                        [row, column],
                        [row, column + 1],
                        [row + 1, column],
                        [row + 1, column + 1],
                    ];
                    if (!corners.some(([at, along]) => isMoved(at, along)))
                        continue;
                    const cell: [x: number, z: number] = [
                        column + 0.5 - half,
                        row + 0.5 - half,
                    ];
                    const key = String(cell);
                    //  The engine draws a cell as seabed where the ground at
                    //  its centre lies under the sea.
                    const centre = ground.readHeightAt({
                        x: cell[0],
                        z: cell[1],
                    });
                    if (centre < map.sea!) {
                        if (painted.has(key)) seaPainted.push(key);
                        continue;
                    }
                    //  A cell's distance is its corners' mean, as the beach
                    //  reads it.
                    const distance =
                        corners
                            .map(([at, along]) =>
                                readShoreDistance(
                                    level,
                                    along - half,
                                    at - half,
                                ),
                            )
                            .reduce((sum, each) => sum + each) / 4;
                    //  The beach's own sand, wet at the water, ends 3.2 m
                    //  inland.
                    if (distance < 3 && !painted.has(key)) beachLost.push(key);
                    const isLawn =
                        overlay[row][column] === grass &&
                        Number(blend[row][column]) >= 0.95;
                    const isSand =
                        [sand, path].includes(paint[row][column]) &&
                        overlay[row][column] === ".";
                    if (isSand && !painted.has(key)) sandLost.push(key);
                    if (isLawn && distance > 3.5) {
                        lawnLeft.push(key);
                        if (painted.has(key)) lawnPainted.push(key);
                    }
                }
            expect(beachLost, `level ${level}`).toEqual([]);
            expect(seaPainted, `level ${level}`).toEqual([]);
            expect(sandLost, `level ${level}`).toEqual([]);
            expect(lawnPainted, `level ${level}`).toEqual([]);
            expect(lawnLeft.length, `level ${level}`).toBeGreaterThan(0);
        }
    });

    it("grows each level's island larger than the one before", () => {
        const sizes = levels.map((level) => measureIsland(map, level));
        for (let index = 1; index < sizes.length; index++) {
            expect(sizes[index].width).toBeGreaterThanOrEqual(
                sizes[index - 1].width,
            );
            expect(sizes[index].depth).toBeGreaterThan(sizes[index - 1].depth);
        }
    });
});

describe("a level built ahead of its upgrade", () => {
    beforeEach(() => {
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
        //  A clock that moves a millisecond each read, so each slice runs
        //  a few steps, the same on any machine.
        let now = 0;
        vi.spyOn(performance, "now").mockImplementation(() => (now += 1));
    });
    afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    /** A fresh copy of the island's map, whose levels no read has built. */
    const copyMap = () => ({
        terrain: structuredClone(map.terrain),
        sea: map.sea,
    });
    /** Runs each queued slice in turn, and answers how many ran and the
     *  most that waited at once. */
    const runSlices = () => {
        let slices = 0;
        let mostWaiting = 0;
        while (vi.getTimerCount() > 0) {
            mostWaiting = Math.max(mostWaiting, vi.getTimerCount());
            vi.runOnlyPendingTimers();
            slices++;
        }
        return { slices, mostWaiting };
    };

    it("builds the next level over many slices before any read asks for it", () => {
        const ahead = copyMap();
        preloadLevel(ahead, 3);

        expect(runSlices().slices).toBeGreaterThan(10);
        //  A built level leaves a preload nothing to do.
        expect(preloadLevel(ahead, 3)).toBeUndefined();
        expect(readLevelTerrain(ahead, 3)).toEqual(
            readLevelTerrain(copyMap(), 3),
        );
    });

    it("builds two levels in one queue of slices, one slice at a time", () => {
        const ahead = copyMap();
        preloadLevel(ahead, 2);
        preloadLevel(ahead, 4);

        expect(runSlices().mostWaiting).toBe(1);
        expect(preloadLevel(ahead, 2)).toBeUndefined();
        expect(preloadLevel(ahead, 4)).toBeUndefined();
        expect(readLevelTerrain(ahead, 2)).toEqual(
            readLevelTerrain(copyMap(), 2),
        );
        expect(readLevelTerrain(ahead, 4)).toEqual(
            readLevelTerrain(copyMap(), 4),
        );
    });

    it("finishes a level a slice has not reached on its first read", () => {
        const ahead = copyMap();
        preloadLevel(ahead, 4);
        vi.runOnlyPendingTimers();
        const terrain = readLevelTerrain(ahead, 4);
        runSlices();

        expect(terrain).toEqual(readLevelTerrain(copyMap(), 4));
        expect(readLevelTerrain(ahead, 4)).toBe(terrain);
    });

    it("builds nothing once stopped", () => {
        const ahead = copyMap();
        preloadLevel(ahead, 2)?.();
        runSlices();

        const again = preloadLevel(ahead, 2);
        expect(again).toBeDefined();
        again?.();
    });
});

it("reads each level's outline from its heights as the ground's grid writes them", () => {
    for (let level = 1; level <= fullIslandLevel; level++) {
        const { size, cell, height } = readLevelTerrain(map, level);
        const half = size / 2;
        const written = height.flatMap((line, rowIndex) => {
            const row = line.split(" ").map(Number);
            const land = row.flatMap((value, column) =>
                value > 0 ? [column] : [],
            );
            if (land.length === 0) return [];
            const top = land.reduce((highest, column) =>
                row[column] > row[highest] ? column : highest,
            );
            return [land[0], land[land.length - 1], top].map((column) => [
                column * cell - half,
                rowIndex * cell - half,
                row[column],
            ]);
        });

        expect(readIslandOutline(map, level)).toEqual(written);
    }
});
