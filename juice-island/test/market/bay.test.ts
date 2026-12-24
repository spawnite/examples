// @vitest-environment node
import { expect, it } from "vitest";
import {
    createGroundSurface,
    loadMap,
    readMap,
    requireHeightfieldMap,
} from "@spawnite/engine";
import { Mesh, Raycaster, Vector3 } from "three";
import "../../src/game";
import { readLevelTerrain } from "../../src/land/shores";
import { marketSpots, type MarketSpot } from "../../src/market/layout";
import { createBeach, createBay } from "../../src/market/bay";
import { createBeachProps } from "../../src/market/ground/beachProps";

await loadMap("island");
const map = requireHeightfieldMap(readMap("island"), "island");
const ground = createGroundSurface(map, readLevelTerrain(map, 1));

const down = new Vector3(0, -1, 0);
function readTop(mesh: Mesh, [x, z]: MarketSpot) {
    return new Raycaster(new Vector3(x, 4, z), down).intersectObject(mesh)[0]
        ?.point.y;
}

it.each([false, true])(
    "keeps the sand at the height of the player's feet (coarse %s)",
    (coarse) => {
        const beach = new Mesh(createBeach(ground, coarse));
        for (const spot of Object.values(marketSpots)) {
            // The eastern sites appear only after the shoreline rises.
            if (spot === marketSpots.ferry || spot[0] > marketSpots.shore[0])
                continue;
            const [x, z] = spot;
            expect(readTop(beach, spot)).toBeCloseTo(
                ground.readHeightAt({ x, z }),
                1,
            );
        }
        expect(beach.geometry.index?.count).toBeLessThan(30000 * 3);
        beach.geometry.dispose();
    },
);

it.each([false, true])(
    "covers the ferry and portrait corners with a single painted sea (coarse %s)",
    (coarse) => {
        const sea = new Mesh(createBay(coarse));
        for (const [x, z] of [
            marketSpots.ferry,
            [-24, -35],
            [-4, -35],
            [-24, 35],
            [-4, 35],
            [-41, 0],
            [6, 0],
        ]) {
            expect(readTop(sea, [x, z])).toBeCloseTo(0, 1);
        }
        expect(sea.geometry.index?.count).toBeLessThan(7000 * 3);
        sea.geometry.dispose();
    },
);

it.each([false, true])(
    "bakes the jetty's shadow into the sand without shading the first coin pile (coarse %s)",
    (coarse) => {
        const beach = createBeach(ground, coarse);
        const positions = beach.getAttribute("position");
        const colours = beach.getAttribute("color");
        function lightAt([x, z]: MarketSpot) {
            let light = 0;
            let count = 0;
            for (let index = 0; index < positions.count; index++) {
                if (
                    Math.hypot(
                        positions.getX(index) - x,
                        positions.getZ(index) - z,
                    ) > 0.5
                )
                    continue;
                // Green holds the light. Red and blue hold the two edges.
                light += colours.getY(index);
                count++;
            }
            expect(count).toBeGreaterThan(0);
            return light / count;
        }
        const open = lightAt(marketSpots.spawn);
        expect(lightAt(marketSpots.jetty)).toBeLessThan(open * 0.8);
        expect(lightAt(marketSpots.pile)).toBeGreaterThan(open * 0.9);
        beach.dispose();
    },
);

it("paves the market under every station and keeps the turf off the pavers", () => {
    const beach = createBeach(ground, false);
    const positions = beach.getAttribute("position");
    const fields = beach.getAttribute("color");
    const read = ([x, z]: MarketSpot) => {
        let nearest = 0;
        let distance = Infinity;
        for (let index = 0; index < positions.count; index++) {
            const away = Math.hypot(
                positions.getX(index) - x,
                positions.getZ(index) - z,
            );
            if (away < distance) [nearest, distance] = [index, away];
        }
        return { grass: fields.getX(nearest), court: fields.getZ(nearest) };
    };
    for (const spot of [marketSpots.pile, marketSpots.shelf, marketSpots.rack])
        expect(read(spot).court).toBeGreaterThan(0.3);
    expect(read([-15, 7]).grass).toBeGreaterThan(0.5);
    // The first errand, from the stall to the tree, keeps to the worn sand.
    // The painted edge wanders past this line by up to 0.75.
    const [shelf, tree] = [marketSpots.shelf, marketSpots.tree];
    for (let share = 0; share <= 1; share += 0.05)
        expect(
            read([
                shelf[0] + share * (tree[0] - shelf[0]),
                shelf[1] + share * (tree[1] - shelf[1]),
            ]).grass,
            `${Math.round(share * 100)}% of the way to the tree`,
        ).toBeLessThan(-0.3);
    for (let index = 0; index < positions.count; index++)
        if (fields.getZ(index) > 0.1)
            expect(fields.getX(index)).toBeLessThan(0);
    beach.dispose();
});

it("leaves the price mats in the garden uncovered", () => {
    const props = createBeachProps(ground);
    const places = props.getAttribute("position");
    const [mat, picture] = [1.1, 0.8];
    for (const [x, z] of [
        marketSpots.tree,
        marketSpots.secondTree,
        marketSpots.press,
        marketSpots.basket,
    ])
        for (let index = 0; index < places.count; index++) {
            const south = places.getZ(index) - z;
            if (Math.abs(places.getX(index) - x) > mat) continue;
            if (south > picture || south < -mat) continue;
            // Marks are painted 0.027 above the ground.
            expect(
                places.getY(index) - ground.readHeightAt({ x, z }),
                `${places.getX(index)}, ${places.getZ(index)}`,
            ).toBeLessThan(0.027);
        }
    props.dispose();
});
