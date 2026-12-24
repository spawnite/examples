// @vitest-environment node
import { expect, it } from "vitest";
import {
    createGroundSurface,
    GroundHeightsBlend,
    loadMap,
    readMap,
    requireHeightfieldMap,
} from "@spawnite/engine";
import "../../src/game";
import { plateau } from "../../src/land/layout";
import { readLevelTerrain } from "../../src/land/shores";
import { marketSpots, type MarketSpot } from "../../src/market/layout";
import {
    homeWalls,
    openWalls,
    readHomeGround,
    readMarketHeights,
    readWaveDelay,
    waveSeconds,
    type Wall,
} from "../../src/market/shore";

await loadMap("island");
const map = requireHeightfieldMap(readMap("island"), "island");
const first = createGroundSurface(map, readLevelTerrain(map, 1));
const ground = createGroundSurface(map, undefined, {
    groundHeights: [
        {
            height: readMarketHeights(map),
            blend: GroundHeightsBlend.Min,
            ignoreMapPaint: true,
        },
    ],
});
const home = readHomeGround(ground);

it("keeps the first market level and runs a meadow and a beach on past it", () => {
    for (let x = -22; x <= -6.3; x += 0.73)
        for (let z = -4.1; z <= 5; z += 0.71)
            // The wider beach keeps the south edge up a few millimetres.
            expect(
                Math.abs(
                    home.readHeightAt({ x, z }) - first.readHeightAt({ x, z }),
                ),
                `${x}, ${z}`,
            ).toBeLessThan(0.01);
    for (const x of [-24, -15, -8]) {
        expect(home.readHeightAt({ x, z: 9 })).toBeCloseTo(plateau, 1);
        expect(home.readHeightAt({ x, z: 17.5 })).toBeLessThan(0);
    }
    // The shore for sale stays under water until someone buys it.
    expect(home.readHeightAt({ x: 9, z: 1 })).toBeLessThan(0);
    expect(ground.readHeightAt({ x: 9, z: 1 })).toBeCloseTo(plateau, 1);
});

const player = 0.35;
function isWalled(walls: readonly Wall[], [x, z]: MarketSpot) {
    return walls.some(
        ([atX, atZ, width, depth]) =>
            Math.abs(x - atX) < width / 2 + player &&
            Math.abs(z - atZ) < depth / 2 + player,
    );
}

/** Walks a quarter-metre grid from the spawn until no new place opens. */
function walk(walls: readonly Wall[]) {
    const step = 0.25;
    const seen = new Map<string, MarketSpot>();
    const next: MarketSpot[] = [[-13.5, 1]];
    while (next.length) {
        const spot = next.pop()!;
        const key = spot.join();
        if (seen.has(key) || isWalled(walls, spot)) continue;
        if (Math.abs(spot[0]) > 60 || Math.abs(spot[1]) > 60)
            throw new Error(`The fence is open at ${key}`);
        seen.set(key, spot);
        const [x, z] = spot;
        next.push([x + step, z], [x - step, z], [x, z + step], [x, z - step]);
    }
    return [...seen.values()];
}

function isReached(places: MarketSpot[], [x, z]: MarketSpot) {
    return places.some(([a, b]) => Math.hypot(a - x, b - z) < 0.25);
}

// The working points on the signed plan that a player stands on.
const eastSpots: MarketSpot[] = [
    [-21, -1.4],
    [-24, 3],
    [-24, 0.4],
    [0, -1.5],
    [-1, 5.8],
    [3, 5.8],
    [7, 5.8],
    [5, -1.5],
    [3.2, 2.2],
    [5.8, 2.2],
    [9.8, -1.5],
    [8.7, 2.5],
    [11.3, 2.5],
    [1, -5.2],
    [-2.5, 3.1],
];

it("holds players inside today's clearing until the purchase", () => {
    const places = walk(homeWalls);
    expect(Math.min(...places.map(([x]) => x))).toBeGreaterThan(-22.3);
    expect(Math.max(...places.map(([x]) => x))).toBeLessThan(-5.9);
    expect(isReached(places, marketSpots.runner)).toBe(true);
});

it("opens every signed working point on level sand and stays closed at the beach", () => {
    const places = walk(openWalls);
    for (const spot of [
        ...eastSpots,
        marketSpots.tree,
        marketSpots.till,
        marketSpots.compost,
    ]) {
        expect(isReached(places, spot), spot.join()).toBe(true);
        const [x, z] = spot;
        expect(ground.readHeightAt({ x, z }), spot.join()).toBeCloseTo(
            plateau,
            1,
        );
    }
    // The north-east corner is open sand like the rest of the beach.
    expect(isReached(places, [11.75, -4.75])).toBe(true);
    for (const [x, z] of places)
        expect(ground.readHeightAt({ x, z }), `${x}, ${z}`).toBeGreaterThan(
            0.45,
        );
});

it("runs the wave from the price out to the far shore", () => {
    expect(readWaveDelay(-6.5, -2.15)).toBe(0);
    expect(readWaveDelay(4, 0)).toBeGreaterThan(readWaveDelay(-3, 0));
    expect(readWaveDelay(60, 0)).toBe(waveSeconds);
});
