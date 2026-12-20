// @vitest-environment node
import { describe, expect, it } from "vitest";
import { Band, readValleyBand } from "../../src/gathering/bands";
import valleyMap from "../../src/maps/valley.json";
import { designMapValley } from "../../src/lantern/valley";
import {
    charFloor,
    lineFloors,
    readBurnFloorAt,
    walkBurnFloor,
} from "../../src/deep/burn";
import {
    createScatterSlices,
    Debris,
    listBurnScatter,
    runScatterSlice,
    measureTileDistance,
    type ScatterSlices,
} from "../../src/deep/burnScatter";
import { isInLandmarkCut } from "../../src/landmarks/sites";
import { readEmberShare } from "../../src/deep/BurnEmbers";
import {
    cycleSeconds,
    dawnSeconds,
    nightSeconds,
    readCycleClock,
} from "../../src/night/clock";

//  What the fire left on the Deep's floor: the charred debris by band, and
//  the ember glints in the char and on the limbs, on the valley's 4 m
//  ground cells.

const cell = 4;
const { debris, pools, glints } = listBurnScatter(designMapValley, cell);
const isLineGrass = (floor: string | undefined) =>
    floor === lineFloors.singed || floor === lineFloors.scorched;

/** Pieces a hectare in `band`, over the band's area on the map. */
function readDensity(band: Band) {
    let cells = 0;
    for (let x = -1198; x < 1200; x += cell)
        for (let z = -1198; z < 1200; z += cell)
            if (readValleyBand(designMapValley, x, z) === band) cells++;
    const pieces = debris.filter(
        (piece) => readValleyBand(designMapValley, piece.x, piece.z) === band,
    ).length;
    return (pieces / (cells * cell * cell)) * 1e4;
}

describe("the burnt debris", () => {
    it("lies only past the line and off the grass where the fire stopped", () => {
        const stray = debris.filter(
            (piece) =>
                readValleyBand(designMapValley, piece.x, piece.z) ===
                Band.Woods,
        );
        //  A piece may lie up to half a cell from its cell's middle.
        expect(stray.length).toBeLessThan(debris.length * 0.002);
        const onGrass = debris.filter((piece) =>
            isLineGrass(readBurnFloorAt(designMapValley, piece.x, piece.z)),
        );
        expect(onGrass.length).toBeLessThan(debris.length * 0.01);
    });

    it("lies thicker band by band, from about a hundred pieces a hectare", () => {
        const [first, second, third] = [
            Band.First,
            Band.Second,
            Band.Third,
        ].map(readDensity);
        expect(first).toBeGreaterThan(100);
        expect(third).toBeLessThan(600);
        expect(first).toBeLessThan(second);
        expect(second).toBeLessThan(third);
    });

    it("keeps out of every landmark's cut, as the stand's dead wood does", () => {
        //  A piece may lie up to half a cell from its cell's middle.
        const inCut = [...debris, ...pools, ...glints].filter((each) =>
            isInLandmarkCut(each.x, each.z),
        );
        expect(inCut.length).toBeLessThan(
            (debris.length + pools.length + glints.length) * 0.002,
        );
    });

    it("holds all three kinds, limbs the most", () => {
        const count = (kind: Debris) =>
            debris.filter((piece) => piece.kind === kind).length;
        expect(count(Debris.Limb)).toBeGreaterThan(count(Debris.Branch));
        expect(count(Debris.Branch)).toBeGreaterThan(count(Debris.Stone));
        expect(count(Debris.Stone)).toBeGreaterThan(0);
    });

    it("leaves soot stones off the floor from Depth 2 onward", () => {
        expect(
            debris.some(
                ({ kind, x, z }) =>
                    kind === Debris.Stone &&
                    readValleyBand(designMapValley, x, z) >= Band.Second,
            ),
        ).toBe(false);
    });

    it("lays out the same each time", () => {
        expect(
            listBurnScatter(designMapValley, cell).debris.slice(0, 50),
        ).toEqual(debris.slice(0, 50));
    });
});

describe("the ember glints", () => {
    it("glow on the char's ground and on the limbs, never on a stone", () => {
        const onGround = glints.filter((glint) => glint.lift === 0);
        //  A pool's own glint lies inside it, wherever the pool lies.
        const poolCells = new Map<string, typeof pools>();
        for (const pool of pools) {
            const key = `${Math.floor(pool.x / 4)} ${Math.floor(pool.z / 4)}`;
            poolCells.set(key, [...(poolCells.get(key) ?? []), pool]);
        }
        const inPool = (x: number, z: number) => {
            for (let dx = -1; dx <= 1; dx++)
                for (let dz = -1; dz <= 1; dz++)
                    for (const pool of poolCells.get(
                        `${Math.floor(x / 4) + dx} ${Math.floor(z / 4) + dz}`,
                    ) ?? [])
                        if (Math.hypot(x - pool.x, z - pool.z) < pool.width / 2)
                            return true;
            return false;
        };
        //  The char cells' own glints, the pools' set aside: each lies in
        //  its char cell, which the ground paints whole, and the floor's
        //  read at its own point, off the cell's middle, differs for 17.5%
        //  of them (measured 2026-11-12).
        const inChar = onGround.filter((glint) => !inPool(glint.x, glint.z));
        const offChar = inChar.filter(
            (glint) =>
                readBurnFloorAt(designMapValley, glint.x, glint.z) !==
                charFloor,
        );
        expect(offChar.length).toBeLessThan(inChar.length * 0.22);
        const onWood = glints.filter((glint) => glint.lift > 0);
        expect(onWood.length).toBeGreaterThan(0);
        const stones = new Set(
            debris
                .filter((piece) => piece.kind === Debris.Stone)
                .map((piece) => `${piece.x} ${piece.z}`),
        );
        expect(
            onWood.some((glint) => stones.has(`${glint.x} ${glint.z}`)),
        ).toBe(false);
    });

    it("glow each between half and whole", () => {
        for (const glint of glints.slice(0, 500)) {
            expect(glint.brightness).toBeGreaterThanOrEqual(0.45);
            expect(glint.brightness).toBeLessThanOrEqual(1);
        }
    });

    it("lays char pools 1.5 to 3 m wide a few metres apart in band 2, with a glint in each", () => {
        const inBand2 = pools.filter(
            (pool) =>
                readValleyBand(designMapValley, pool.x, pool.z) === Band.Second,
        );
        let cells = 0;
        for (let x = -1198; x < 1200; x += cell)
            for (let z = -1198; z < 1200; z += cell)
                if (readValleyBand(designMapValley, x, z) === Band.Second)
                    cells++;
        //  One every 5 to 8 m: 25 to 64 square metres a pool.
        const area = (cells * cell * cell) / inBand2.length;
        expect(area).toBeGreaterThan(20);
        expect(area).toBeLessThan(64);
        for (const pool of pools.slice(0, 500)) {
            expect(pool.width).toBeGreaterThanOrEqual(1.5);
            expect(pool.width).toBeLessThanOrEqual(3);
        }
        expect(glints.length).toBeGreaterThan(pools.length);
    });

    it("glow whole as the night falls, die down through it, and keep a trace by day", () => {
        const nightStart = cycleSeconds - nightSeconds;
        const day = readEmberShare(readCycleClock(600));
        const early = readEmberShare(readCycleClock(nightStart + 130));
        const late = readEmberShare(
            readCycleClock(nightStart + nightSeconds - 130),
        );
        const afterDawn = readEmberShare(readCycleClock(dawnSeconds + 120));
        expect(early).toBeGreaterThan(0.8);
        expect(late).toBeLessThan(early * 0.75);
        expect(late).toBeGreaterThan(day);
        expect(day).toBeLessThan(0.2);
        expect(afterDawn).toBeCloseTo(day, 5);
    });
});

/** FNV-1a over each piece's fields, so a list of 174,692 pieces is checked
 *  against another walk's in one number. */
function fingerprint(list: readonly object[]) {
    let hash = 0x811c9dc5;
    for (const piece of list) {
        const text = `${Object.values(piece).join(" ")};`;
        for (let at = 0; at < text.length; at++) {
            hash ^= text.charCodeAt(at);
            hash = Math.imul(hash, 0x01000193) >>> 0;
        }
    }
    return hash;
}

/** Each piece as one line, sorted, so two lists compare whatever their
 *  order. */
const sortLines = (list: readonly object[]) =>
    list.map((piece) => Object.values(piece).join(" ")).sort();

/** Every piece the slices' tiles laid. */
const listLaid = (slices: ScatterSlices) => ({
    debris: slices.tiles.flatMap((tile) => tile.result.debris),
    pools: slices.tiles.flatMap((tile) => tile.result.pools),
    glints: slices.tiles.flatMap((tile) => tile.result.glints),
});

/** A clock that moves `step` milliseconds each time it is read. */
function createClock(step: number) {
    let milliseconds = 0;
    return () => (milliseconds += step);
}

/** Whether a tile holds the point `x`, `z`. */
const holds = (tile: ScatterSlices["tiles"][number], x: number, z: number) =>
    x >= tile.minX && x < tile.maxX && z >= tile.minZ && z < tile.maxZ;

describe("the scatter laid in slices after the load", () => {
    const { floors } = walkBurnFloor(designMapValley, cell);

    it("keeps the Deep debris placement stable when it leaves the deeper stones out", () => {
        //  The walk's debris before the slices, at ce4b82163e, less what
        //  the remaining sites' cuts clear, the lookout's,
        //  and the later forts' and the heart's, with
        //  the north-west working's yard at 259 degrees, on the
        //  rings from 750, 900 and 1,050 m with the watchpost at 800 m and
        //  every site wholly in its ring, and the site sheet's 54
        //  more yards with the zone's sites kept inside its line,
        //  and the heart's open yard at 317 degrees.
        // The camp, working, fort and cache cuts change which cells lay debris,
        // including the two camps moved to clear the due-west PvP boundary.
        expect({
            count: debris.length,
            fingerprint: fingerprint(debris),
        }).toEqual({
            count: 138_295,
            fingerprint: 1_933_794_674,
        });
    });

    it("lays what the whole walk lays, in whatever order its tiles run", () => {
        const slices = createScatterSlices({
            valley: designMapValley,
            cell,
            floors,
        });
        const now = createClock(0.013);
        //  The point moves every 40 frames, as a player who respawns and
        //  teleports about the map.
        const points = [
            [0, 780],
            [-900, 300],
            [650, -700],
            [0, 0],
            [1100, 1100],
        ];
        let [cells, burntCells] = [0, 0];
        for (let frame = 0; slices.left > 0; frame++) {
            const [x, z] = points[Math.floor(frame / 40) % points.length];
            const walked = runScatterSlice(slices, {
                at: { x, z },
                budgetMilliseconds: 1 + (frame % 3),
                now,
            });
            cells += walked.cells;
            burntCells += walked.burntCells;
        }
        //  Each cell once, and those past the line counted apart.
        expect(cells).toBe(floors.codes.length);
        expect(burntCells).toBe(floors.codes.filter((code) => code > 0).length);
        const laid = listLaid(slices);
        for (const part of ["debris", "pools", "glints"] as const) {
            const [sliced, whole] = [
                laid[part],
                { debris, pools, glints }[part],
            ];
            expect(sliced.length).toBe(whole.length);
            expect(
                sortLines(sliced).join("\n") === sortLines(whole).join("\n"),
            ).toBe(true);
        }
    }, 60_000);

    it("ends each frame's slice within one cell past its budget", () => {
        const slices = createScatterSlices({
            valley: designMapValley,
            cell,
            floors,
        });
        //  Each cell past the line takes 0.3 ms, and nothing else does.
        let clock = 0;
        const now = () => clock;
        const spend = () => (clock += 0.3);
        let mostOver = 0;
        let full = 0;
        for (let frame = 0; frame < 200; frame++) {
            const start = clock;
            runScatterSlice(slices, {
                at: { x: 0, z: 780 },
                budgetMilliseconds: 2,
                now,
                afterCell: spend,
            });
            mostOver = Math.max(mostOver, clock - start - 2);
            if (clock - start >= 2) full++;
        }
        expect(mostOver).toBeLessThan(0.3);
        expect(full).toBeGreaterThan(100);
    });

    it("stops after a slow cell, and goes on from the next one", () => {
        const slices = createScatterSlices({
            valley: designMapValley,
            cell,
            floors,
        });
        let reads = 0;
        //  The first cell takes 5 ms.
        const now = () => (reads++ === 0 ? 0 : 5);
        expect(
            runScatterSlice(slices, {
                at: { x: 0, z: 780 },
                budgetMilliseconds: 2,
                now,
            }).cells,
        ).toBe(1);
        const walked = slices.tiles.filter((each) => each.walked > 0);
        expect(walked.map((each) => each.walked)).toEqual([1]);
    });

    it("lays no tile past its reach, and lays one once the player comes near", () => {
        const slices = createScatterSlices({
            valley: designMapValley,
            cell,
            floors,
        });
        const now = createClock(0.01);
        //  Each frame of a minute where the player stands, as at the spawn.
        const stand = (x: number, z: number, frames: number) => {
            let cells = 0;
            for (let frame = 0; frame < frames; frame++)
                cells += runScatterSlice(slices, {
                    at: { x, z },
                    budgetMilliseconds: 2,
                    now,
                    reach: 160,
                }).cells;
            return cells;
        };
        stand(0, 780, 3600);
        //  Every tile left is past the reach, and none of those was begun.
        for (const tile of slices.tiles)
            if (measureTileDistance(tile, { x: 0, z: 780 }) > 160)
                expect(tile.walked).toBe(0);
            else expect(tile.walked).toBe(tile.columns * tile.rows);
        expect(stand(0, 780, 10)).toBe(0);
        //  A walk to a far place lays its tiles.
        expect(stand(-900, 300, 10)).toBeGreaterThan(0);
    });

    it("lays the tile under the player first, and a new place's tile next", () => {
        const slices = createScatterSlices({
            valley: designMapValley,
            cell,
            floors,
        });
        const now = createClock(0.01);
        const layUntilATileEnds = (x: number, z: number) => {
            for (;;) {
                const { finished } = runScatterSlice(slices, {
                    at: { x, z },
                    budgetMilliseconds: 2,
                    now,
                });
                if (finished.length > 0) return finished;
            }
        };
        expect(holds(layUntilATileEnds(0, 780)[0], 0, 780)).toBe(true);
        //  A respawn or a teleport across the map.
        expect(holds(layUntilATileEnds(-900, 300)[0], -900, 300)).toBe(true);
    });
});

it("paints the same Deep floor with zero standing grass from Depth 2 onward", () => {
    const stock = walkBurnFloor(designMapValley, cell, false);
    const { paints, floors } = walkBurnFloor(designMapValley, cell);
    expect(floors.codes).toEqual(stock.floors.codes);
    const looks = new Map(Object.entries(valleyMap.materials));
    const depths = new Set<Band>();
    for (const { material, positions } of paints) {
        const look = looks.get(material);
        for (const [x, z] of positions) {
            const band = readValleyBand(designMapValley, x, z);
            if (
                band >= Band.Second &&
                (!look ||
                    !("cover" in look) ||
                    !look.cover ||
                    !("density" in look.cover) ||
                    look.cover.density !== 0)
            )
                depths.add(band);
        }
    }
    expect([...depths]).toEqual([]);
});
