// @vitest-environment node
import { MathUtils } from "three";
import { describe, expect, it } from "vitest";
import {
    measureTree,
    treeFields,
    village,
} from "../../src/kits/diorama-village";
import { FarmMap, walkedReaches } from "../../src/farm/maps";
import { farmCameraPitch } from "../../src/farm/prompt";
import glade from "../../src/maps/glade.json";
import { gladeOaks, gladePlaces } from "../../src/maps/gladePlaces";
import { gladeWoods } from "../../src/maps/gladeWoods";

//  The glade's ground as glade.json lays it, so an edit of its woods that
//  opens the ring round the walked ground, or stands a tree before the
//  camera, fails here rather than in play.

const rows = glade.cells;
const depth = rows.length;
const width = rows[0]?.length ?? 0;
const legend: Record<string, string> = glade.legend;

const readBlock = (column: number, row: number) =>
    legend[rows[row]?.[column] ?? ""];

const readResolved = (block: string) => village.blocks[village.indexOf(block)];

/** Every cell a walk from the wake reaches, by its column and row. The
 *  road north ends the walk: its mouth is as wide as the path, so no
 *  walk passes it without leaving for the farm. */
function findWalkedCells() {
    const [x, , z] = gladePlaces.start.position;
    const [roadX, , roadZ] = gladePlaces.road;
    const roadRow = Math.floor(roadZ + depth / 2);
    const queue = [
        [Math.floor(x + width / 2), Math.floor(z + depth / 2)] as const,
    ];
    const seen = new Set(queue.map(String));
    for (const [column, row] of queue)
        for (const [across, down] of [
            [0, -1],
            [1, 0],
            [0, 1],
            [-1, 0],
        ] as const) {
            const next = [column + across, row + down] as const;
            const block = readBlock(...next);
            const isOpen = block && !readResolved(block)?.blocked;
            const isPastRoad =
                next[1] < roadRow &&
                Math.abs(next[0] + 0.5 - width / 2 - roadX) < 1;
            if (!isOpen || isPastRoad || seen.has(String(next))) continue;
            seen.add(String(next));
            queue.push(next);
        }
    return queue;
}

/** The column and row of the cell under a point on the ground. */
const readCell = (x: number, z: number) =>
    [Math.floor(x + width / 2), Math.floor(z + depth / 2)] as const;

/** The west edge of the path in `row`, or none where the row has no path. */
function readPathWest(row: number) {
    const columns = Array.from(rows[row] ?? "").flatMap((mark, column) =>
        legend[mark] === "dirt" ? [column] : [],
    );
    return columns.length === 0 ? -Infinity : Math.min(...columns) - width / 2;
}

//  The camera sees a farmer behind a crown only through its see-through
//  hole, so the woods west of the path are no walk. A crown is a sphere
//  grown by the farmer's girth, read against the ray from the farmer's
//  chest back up to the camera, which looks north down its pitch.
const farmerRadius = 0.3;
const chestHeight = 1;
//  The kit draws a chopped oak at this look.
const choppedOak = treeFields.parse({ species: "oak", height: 6.4 });

/** The crowns west of the path, each wood tree at its own seed, and the
 *  lesson oak at the woods' edge. A farmer behind the other lesson oaks
 *  stands on the open meadow, where a chopped oak opens its hole on
 *  purpose. */
function readWestCrowns() {
    const edgeOak = gladeOaks.reduce((west, oak) =>
        oak.position[0] < west.position[0] ? oak : west,
    );
    const trees = Object.entries(glade.props)
        .filter(([, { kind }]) => kind === "tree")
        .map(
            ([
                name,
                {
                    position: [x = 0, z = 0],
                    seed,
                    fields,
                },
            ]) => {
                //  The map rolls a seedless tree from its own seed, which this
                //  test cannot read, so each tree here carries its own.
                if (seed === undefined)
                    throw new Error(
                        `The glade's ${name} has no seed: give it one.`,
                    );
                return { x, z, seed, fields: treeFields.parse(fields) };
            },
        )
        .concat({
            x: edgeOak.position[0],
            z: edgeOak.position[2],
            seed: edgeOak.seed,
            fields: choppedOak,
        });
    return trees
        .filter(({ x, z }) => x < readPathWest(readCell(x, z)[1]))
        .map(({ x, z, seed, fields }) => {
            const { center, radius } = measureTree(fields, seed).crown;
            return {
                x: x + center[0],
                y: center[1],
                z: z + center[2],
                reach: radius + farmerRadius,
            };
        });
}

/** Each walked cell west of its row's path that a west crown hides from
 *  the camera, as "column,row". */
function findHiddenWestCells() {
    const crowns = readWestCrowns();
    const pitch = MathUtils.degToRad(farmCameraPitch);
    const [rise, run] = [Math.sin(pitch), Math.cos(pitch)];
    return findWalkedCells().flatMap(([column, row]) => {
        const x = column + 0.5 - width / 2;
        const z = row + 0.5 - depth / 2;
        if (x > readPathWest(row)) return [];
        const isHidden = crowns.some((crown) => {
            const [up, south] = [crown.y - chestHeight, crown.z - z];
            const along = up * rise + south * run;
            const across = (crown.x - x) ** 2 + up ** 2 + south ** 2;
            return along > 0 && across - along ** 2 < crown.reach ** 2;
        });
        return isHidden ? [`${column},${row}`] : [];
    });
}

describe("the glade's ground", () => {
    it("closes the walked ground in a ring only the road north leaves", () => {
        const reach = walkedReaches[FarmMap.Glade] ?? expect.unreachable();
        for (const [column, row] of findWalkedCells()) {
            const x = column + 0.5 - width / 2;
            const z = row + 0.5 - depth / 2;
            expect(Math.abs(x)).toBeLessThan(reach.x);
            expect(Math.abs(z)).toBeLessThan(reach.z);
        }
    });

    it("grows grass a blade cuts on every walked cell but the path", () => {
        const walked = new Set(
            findWalkedCells().map((cell) => readBlock(...cell)),
        );
        expect(walked).toEqual(
            new Set(["grass", "meadow", "fallow", "stony", "dirt"]),
        );
    });

    it("closes the walked ground west of the path that the woods' crowns hide from the camera", () => {
        expect(findHiddenWestCells()).toEqual([]);
    });

    it("keeps the clear meadow west of the path walked and closes the ground under a crown", () => {
        const walked = new Set(findWalkedCells().map(String));
        //  Open meadow west of the wake, which no crown stands before.
        expect(walked.has(String(readCell(-6.5, 9.5)))).toBe(true);
        //  The fallow by the road north, behind the pine at (-2.5, -9.5).
        expect(walked.has(String(readCell(-1.5, -10.5)))).toBe(false);
    });

    it("closes the pocket under the pine at (-2.5, -9.5) that the camera turned east looks into", () => {
        //  The sight test above reads the resting camera only, so the two
        //  fallow cells north of the meadow that lead into this pocket are
        //  named here.
        const walked = new Set(findWalkedCells().map(String));
        expect(walked.has(String(readCell(-4.5, -9.5)))).toBe(false);
        expect(walked.has(String(readCell(-4.5, -10.5)))).toBe(false);
    });

    it("stands nothing taller than a bush between the walked ground and the camera", () => {
        //  The frame's foot lies 12 m south of the character zoomed out,
        //  and the widest walk ends at z 12.
        const propTrees = Object.entries(glade.props).filter(
            ([, { kind }]) => kind === "tree",
        );
        for (const [name, { position }] of propTrees)
            expect(position.at(-1), name).toBeLessThan(12);
        for (const { position, height = 5.5 } of gladeWoods) {
            const [x, z] = [position[0], position.at(-1) ?? 0];
            expect(Math.abs(x), `${x}, ${z}`).toBeLessThan(width / 2);
            if (z < 12) continue;
            const foot = position.length === 3 ? position[1] : 1;
            expect(foot + height, `${x}, ${z}`).toBeLessThan(3);
        }
    });
});
