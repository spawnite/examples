// @vitest-environment node
import { describe, expect, it } from "vitest";
import { FarmMap, requireRoad, walkedReaches } from "../../src/farm/maps";
import { village } from "../../src/kits/diorama-village";
import { farmWoods } from "../../src/maps/farmWoods";
import farm from "../../src/maps/homestead.json";

//  The farm's ground as homestead.json lays it, so an edit of its woods
//  that opens the ring round the walked ground, or stands a tree before
//  the camera, fails here rather than in play.

const rows = farm.cells;
const depth = rows.length;
const width = rows[0]?.length ?? 0;
const legend: Record<string, string> = farm.legend;

const readBlock = (column: number, row: number) =>
    legend[rows[row]?.[column] ?? ""];

const isBlocked = (block: string) =>
    village.blocks[village.indexOf(block)]?.blocked;

/** Every cell a walk from the lane's arrival reaches, by the x and z of
 *  its middle and its block. The road to the village ends the walk: its
 *  end is as wide as the path, so no walk passes it without leaving. */
function findWalkedCells() {
    const { position } = requireRoad(FarmMap.Farm, FarmMap.Village);
    const [x, , z] = requireRoad(FarmMap.Farm, FarmMap.Glade).end.position;
    const roadRow = Math.floor(position[2] + depth / 2);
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
            if (!block || isBlocked(block) || seen.has(String(next))) continue;
            const isPastRoad =
                next[1] > roadRow &&
                Math.abs(next[0] + 0.5 - width / 2 - position[0]) < 1;
            if (isPastRoad) continue;
            seen.add(String(next));
            queue.push(next);
        }
    return queue.map(([column, row]) => ({
        x: column + 0.5 - width / 2,
        z: row + 0.5 - depth / 2,
        block: readBlock(column, row),
    }));
}

describe("the farm's ground", () => {
    it("closes the walked ground in a ring only the road south leaves", () => {
        const walked = findWalkedCells();
        //  The whole 50 by 34 cells, but the two the road's end takes.
        expect(walked.length).toBeGreaterThan(1600);
        const { position } = requireRoad(FarmMap.Farm, FarmMap.Village);
        const atRoad = walked.filter(
            ({ x, z }) => Math.abs(x - position[0]) < 1 && z > position[2],
        );
        expect(atRoad, "the road to the village").toHaveLength(2);
        const reach = walkedReaches[FarmMap.Farm] ?? expect.unreachable();
        for (const { x, z } of walked) {
            expect(Math.abs(x), `${x}, ${z}`).toBeLessThan(reach.x);
            expect(Math.abs(z), `${x}, ${z}`).toBeLessThan(reach.z);
        }
    });

    it("lays no bare forest floor, which a blade cuts nothing on", () => {
        const walked = new Set(findWalkedCells().map(({ block }) => block));
        expect(walked).toContain("meadow");
        expect(walked).not.toContain("forestFloor");
    });

    it("stands nothing taller than a bush between the walked ground and the camera", () => {
        for (const [name, { kind, position }] of Object.entries(farm.props))
            if (kind === "tree") expect(position.at(-1), name).toBeLessThan(6);
        for (const { position, height = 5.5 } of farmWoods) {
            const [x, z] = [position[0], position.at(-1) ?? 0];
            const isOutside = Math.abs(x) > 25 || Math.abs(z) > 17;
            expect(isOutside, `${x}, ${z}`).toBe(true);
            if (z < 17) continue;
            const foot = position.length === 3 ? position[1] : 1;
            expect(foot + height, `${x}, ${z}`).toBeLessThan(3);
        }
    });
});
