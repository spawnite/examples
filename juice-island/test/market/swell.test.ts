// @vitest-environment node
import { expect, it } from "vitest";
import {
    createGroundSurface,
    GroundHeightsBlend,
    loadMap,
    readMap,
    requireHeightfieldMap,
} from "@spawnite/engine";
import { Mesh, Raycaster, Sphere, Vector3 } from "three";
import "../../src/game";
import { Coast, createBay, createBeach } from "../../src/market/bay";
import { marketSpots, type MarketSpot } from "../../src/market/layout";
import {
    readHomeGround,
    readMarketHeights,
    readWaveDelay,
    revealSeconds,
    riseSeconds,
} from "../../src/market/shore";

await loadMap("island");
const map = requireHeightfieldMap(readMap("island"), "island");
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

// The sheets move, so their bounds hold the whole sea at every moment.
const everywhere = new Sphere(new Vector3(), 200);
const down = new Vector3(0, -1, 0);
function readTop(mesh: Mesh, [x, z]: MarketSpot) {
    mesh.geometry.boundingSphere = everywhere;
    return new Raycaster(new Vector3(x, 4, z), down).intersectObject(mesh)[0]
        ?.point.y;
}

it.each([false, true])(
    "raises the new sand from the first beach to the player's feet (coarse %s)",
    (coarse) => {
        const swell = new Coast({ ground, coarse });
        const { beach: geometry } = swell.readShape();
        const painted = Float32Array.from(
            geometry.getAttribute("position").array,
        );
        const colours = Float32Array.from(geometry.getAttribute("color").array);
        const beach = new Mesh(geometry);
        const first = new Mesh(createBeach(home, coarse));
        const places: MarketSpot[] = [
            [-20, 3],
            [-10, -2],
            [1.5, 2],
            [-1, 7],
            [2, -6],
        ];
        swell.draw(0);
        for (const spot of places)
            expect(readTop(beach, spot), spot.join()).toBeCloseTo(
                readTop(first, spot),
                1,
            );
        const deep = readTop(beach, [9, 1]);
        expect(deep).toBeLessThan(0);
        swell.draw(revealSeconds / 2);
        expect(readTop(beach, [9, 1])).toBeGreaterThan(deep);
        swell.draw(revealSeconds);
        expect(geometry.getAttribute("position").array).toEqual(painted);
        expect(geometry.getAttribute("color").array).toEqual(colours);
        for (const [x, z] of [
            ...places,
            [11.3, 2.5],
            ...Object.values(marketSpots).filter(
                (spot) => spot !== marketSpots.ferry,
            ),
        ])
            expect(readTop(beach, [x, z])).toBeCloseTo(
                ground.readHeightAt({ x, z }),
                1,
            );
        expect(geometry.index!.count).toBeLessThan(30000 * 3);
    },
);

it.each([false, true])(
    "runs the painted shallows out from the first coast (coarse %s)",
    (coarse) => {
        const swell = new Coast({ ground, coarse });
        const { sea: geometry } = swell.readShape();
        const sea = new Mesh(geometry);
        const first = createBay(coarse);
        const spread = (count: number) => {
            const places = geometry.getAttribute("position");
            let east = -Infinity;
            for (let index = 0; index < count; index++)
                east = Math.max(east, places.getX(index));
            return east;
        };
        const ring = (coarse ? 150 : 225) + 1;
        swell.draw(0);
        expect(spread(ring)).toBeLessThan(3);
        swell.draw(revealSeconds);
        expect(spread(ring)).toBeGreaterThan(14);
        for (const [x, z] of [
            marketSpots.ferry,
            [-24, -35],
            [20, -35],
            [20, 35],
            [34, 0],
            [6, -14],
        ] as MarketSpot[])
            expect(readTop(sea, [x, z]), `${x}, ${z}`).toBeCloseTo(0, 1);
        expect(geometry.index!.count).toBeLessThan(first.index!.count * 1.7);
    },
);

it("prepares the coast between frames and leaves the same shape", () => {
    const early = new Coast({ ground, coarse: true });
    for (let frame = 0; frame < 5; frame++) early.prepare(1);
    const late = new Coast({ ground, coarse: true });
    for (const part of ["beach", "sea"] as const)
        expect(early.readShape()[part].getAttribute("position").array).toEqual(
            late.readShape()[part].getAttribute("position").array,
        );
});

it.each([false, true])(
    "stretches the sea without folding it (coarse %s)",
    (coarse) => {
        const coast = new Coast({ ground, coarse });
        const places = coast.readShape().sea.getAttribute("position");
        const width = (coarse ? 150 : 225) + 1;
        const rows = 15;
        const place = (row: number, column: number) =>
            new Vector3().fromBufferAttribute(places, row * width + column);
        for (let seconds = 0; seconds < 2.4; seconds += 0.1) {
            coast.draw(seconds);
            for (let column = 0; column < width; column += 3) {
                const shore = place(1, column);
                const out = place(rows, column).sub(shore).normalize();
                let last = 0;
                for (let row = 2; row <= rows; row++) {
                    const reach = place(row, column).sub(shore).dot(out);
                    expect(
                        reach,
                        `row ${row}, column ${column} at ${seconds}`,
                    ).toBeGreaterThan(last);
                    last = reach;
                }
            }
        }
    },
);

it("clears the first grove's grass as soon as the wave has passed it", () => {
    const coast = new Coast({ ground, coarse: false });
    const { beach } = coast.readShape();
    const places = beach.getAttribute("position");
    const colours = beach.getAttribute("color");
    const spot = new Vector3(-2.5, 0, 0.5);
    let nearest = 0;
    let gap = Infinity;
    for (let index = 0; index < places.count; index++) {
        const away = Math.hypot(
            places.getX(index) - spot.x,
            places.getZ(index) - spot.z,
        );
        if (away < gap) [gap, nearest] = [away, index];
    }
    // Red holds how far inside the grass a point is.
    const sand = colours.getX(nearest);
    expect(sand).toBeLessThan(0);
    coast.draw(0);
    expect(colours.getX(nearest)).toBeGreaterThan(0.3);
    coast.draw(readWaveDelay(spot.x, spot.z) + riseSeconds);
    expect(colours.getX(nearest)).toBeCloseTo(sand, 1);
});

it("never uncovers the sea bed as the sand comes up", () => {
    const coast = new Coast({ ground, coarse: true });
    const { beach, sea } = coast.readShape();
    const meshes = [new Mesh(beach), new Mesh(sea)];
    for (let seconds = 0.3; seconds < 2.6; seconds += 0.4) {
        coast.draw(seconds);
        for (let x = -5; x <= 19; x += 2.4)
            for (let z = -11; z <= 14; z += 1.6) {
                const tops = meshes.map((mesh) => readTop(mesh, [x, z]) ?? -9);
                expect(
                    Math.max(...tops),
                    `${x}, ${z} at ${seconds}`,
                ).toBeGreaterThan(-0.3);
            }
    }
});
