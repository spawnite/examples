// @vitest-environment node
import { describe, expect, it } from "vitest";
import { readWallDraw } from "../../src/home/draws";
import { readWallAnchor, storeyLevels } from "../../src/home/layout";

//  A log wall's draw by its place: walls beside each other, across a
//  corner or a storey apart never wear the same draw.
const draws = 3;
const at = (x: number, y: number, z: number, quarterTurns = 0) =>
    readWallDraw({ x, y, z, quarterTurns }, draws).index;

describe("a log wall's draw", () => {
    it("differs from the wall beside it along a line", () => {
        expect(at(3, 0, 2)).not.toBe(at(4, 0, 2));
        expect(at(3, 0, 2, 1)).not.toBe(at(3, 0, 3, 1));
    });

    it("differs across a corner", () => {
        //  One wall along z and one along x, both from the corner at 2, -2.
        const corner = [false, true].map((isAlongX) => {
            const { cell, quarterTurns } = readWallAnchor(
                2,
                isAlongX,
                isAlongX ? -2 : 2,
                isAlongX ? 2 : -2,
                0,
            );
            return at(cell[0], cell[1], cell[2], quarterTurns);
        });
        expect(corner[0]).not.toBe(corner[1]);
    });

    it("differs a storey up and a low wall up", () => {
        expect(at(2, 0, 2)).not.toBe(at(2, storeyLevels, 2));
        expect(at(2, 0, 2)).not.toBe(at(2, storeyLevels / 2, 2));
    });

    it("picks the same draw for a wall whichever way round it was placed", () => {
        for (const isAlongX of [false, true])
            for (const [line, from] of [
                [4, 6],
                [-3, 2],
                [7, -5],
            ]) {
                const read = (isFlipped: boolean) => {
                    const { cell, quarterTurns } = readWallAnchor(
                        2,
                        isAlongX,
                        line,
                        from,
                        storeyLevels,
                        isFlipped,
                    );
                    const [x, y, z] = cell;
                    return readWallDraw({ x, y, z, quarterTurns }, draws);
                };
                expect(read(true)).toEqual(read(false));
            }
    });

    it("picks a draw in range on negative cells", () => {
        for (let x = -7; x <= 7; x++)
            expect(at(x, -6, -5)).toBeGreaterThanOrEqual(0);
    });

    it("shows every draw both ways round along a side of six walls", () => {
        //  A side's walls stand 2 cells apart along it, as the lattice
        //  anchors a 4 m wall.
        const looks = new Set<string>();
        for (let wall = 0; wall < 6; wall++) {
            const pick = readWallDraw(
                { x: 2 * wall, y: 0, z: -2, quarterTurns: 0 },
                draws,
            );
            looks.add(`${pick.index}-${pick.isTurned}`);
        }
        expect(looks.size).toBe(draws * 2);
    });
});
