import { describe, expect, it } from "vitest";
import {
    indexHolders,
    isHeldAmong,
    isFloorOnGroundAlone,
    isFloorBuried,
    isFootingTooDeep,
    isHeldByPieces,
    isTerrainHolding,
    listFloorFootPoints,
    listFootCorners,
    listFootingBoxes,
    liftOutOfGround,
    liftOverGround,
    readFootBox,
    readFootTop,
    readGroundDrop,
    standsOnGround,
} from "../../src/home/footing";
import { readHomeColliders } from "../../src/home/kit";
import {
    readPieceCentre,
    readWallAnchor,
    type PlacedPiece,
} from "../../src/home/layout";
import { HomePiece } from "../../src/home/pieces";

//  A piece that holds nothing on its top stands on a footing down to the
//  ground under its foot, where the lattice's half-metre levels and the
//  ground probe's reach leave its place over the ground: on the flat, on a
//  slope, and none on a floor it stands on.

describe("readGroundDrop", () => {
    it("reaches from a piece placed over flat ground down to it", () => {
        expect(
            readGroundDrop({ placeY: 10.5, groundHeights: [10.2, 10.2] }),
        ).toBeCloseTo(-0.3);
    });

    it("reaches from a piece on a slope down to the ground under its lowest corner", () => {
        expect(
            readGroundDrop({
                placeY: 10.5,
                groundHeights: [10.45, 10.3, 10.1, 10.25],
            }),
        ).toBeCloseTo(-0.4);
    });

    it("leaves a piece whose foot the ground already reaches", () => {
        expect(
            readGroundDrop({ placeY: 10, groundHeights: [10.1, 10.3] }),
        ).toBe(0);
    });

    it("leaves a piece on a floor where the floor's top is its place", () => {
        expect(
            readGroundDrop({
                placeY: 10.5,
                groundHeights: [10.1],
                isOnDeck: true,
            }),
        ).toBe(0);
    });

    it("reaches no further than the ground probe lets a piece stand over the ground", () => {
        expect(readGroundDrop({ placeY: 10, groundHeights: [7] })).toBeCloseTo(
            -2,
        );
    });
});

describe("listFootCorners", () => {
    it("reads a chest's corners from its collider, turned a quarter", () => {
        const corners = listFootCorners(readHomeColliders(HomePiece.Chest), 1);
        const xs = corners.map(([x]) => Math.abs(x));
        const zs = corners.map(([, z]) => Math.abs(z));
        expect(Math.max(...xs)).toBeCloseTo(0.4);
        expect(Math.max(...zs)).toBeCloseTo(0.6);
    });

    it("spans a gate's posts end to end", () => {
        const corners = listFootCorners(readHomeColliders(HomePiece.Gate), 0);
        expect(Math.max(...corners.map(([, z]) => z))).toBeCloseTo(2);
    });
});

describe("standsOnGround", () => {
    it.each([
        HomePiece.Chest,
        HomePiece.Kiln,
        HomePiece.LargeKiln,
        HomePiece.Torch,
        HomePiece.Fence,
        HomePiece.Gate,
        HomePiece.GardenBed,
        HomePiece.Floor,
    ])("stands %s on a footing where the ground holds it", (piece) => {
        expect(standsOnGround(piece)).toBe(true);
    });

    it.each([HomePiece.Wall, HomePiece.Roof])(
        "keeps %s at its place, which other pieces line up with",
        (piece) => {
            expect(standsOnGround(piece)).toBe(false);
        },
    );
});

describe("listFootingBoxes", () => {
    it("stands a gate's footing under its two posts alone, clear of the threshold it opens over", () => {
        const boxes = listFootingBoxes(
            HomePiece.Gate,
            readHomeColliders(HomePiece.Gate),
        );
        expect(boxes.map(({ z }) => z).sort((a, b) => a - b)).toEqual([
            -1.9, 1.9,
        ]);
        for (const { halfZ } of boxes) expect(halfZ).toBeLessThan(0.2);
    });

    it("stands a chest's or a fence's footing under its whole foot", () => {
        for (const piece of [HomePiece.Chest, HomePiece.Fence]) {
            const colliders = readHomeColliders(piece);
            expect(listFootingBoxes(piece, colliders)).toEqual([
                { x: 0, z: 0, ...readFootBox(colliders) },
            ]);
        }
    });
});

describe("readFootBox", () => {
    it("reads a chest's half sizes from its collider in the piece's own turn", () => {
        const box = readFootBox(readHomeColliders(HomePiece.Chest));
        expect(box.halfX).toBeGreaterThan(box.halfZ);
        const [, corner] = listFootCorners(
            readHomeColliders(HomePiece.Chest),
            0,
        );
        expect(corner).toEqual([-box.halfX, -box.halfZ]);
    });
});

describe("a floor on the ground", () => {
    const floor = (level: number): PlacedPiece => ({
        piece: HomePiece.Floor,
        cell: [0, level, 0],
        quarterTurns: 0,
    });
    const wall = (line: number, level: number): PlacedPiece => ({
        piece: HomePiece.Wall,
        ...readWallAnchor(2, false, line, 0, level),
    });

    it("draws its footing from its boards' underside, a quarter metre under its place", () => {
        expect(readFootTop(readHomeColliders(HomePiece.Floor))).toBeCloseTo(
            -0.25,
        );
        expect(readFootTop(readHomeColliders(HomePiece.Chest))).toBe(0);
    });

    it("is held by the terrain where the support rule's probe would meet it, and nowhere else", () => {
        //  Level 6 is 3 m, and the probe reaches 0.6 m under it.
        expect(isTerrainHolding(floor(6), () => 2.5)).toBe(true);
        expect(isTerrainHolding(floor(6), () => 2.3)).toBe(false);
        //  Ground past the probe's start, 1.5 m over the top, it never
        //  meets.
        expect(isTerrainHolding(floor(6), () => 4.4)).toBe(true);
        expect(isTerrainHolding(floor(6), () => 4.6)).toBe(false);
        expect(isTerrainHolding(floor(6), () => undefined)).toBe(false);
        //  A high corner alone is no probe point: the probe misses it.
        expect(
            isTerrainHolding(floor(6), (x, z) =>
                x === 4 && z === 4 ? 2.9 : 0,
            ),
        ).toBe(false);
    });

    it("stands on a footing where the terrain holds it and no wall does", () => {
        expect(isFloorOnGroundAlone(floor(6), true, [])).toBe(true);
        //  A floor beside it at its level holds no footing back.
        const beside: PlacedPiece = {
            piece: HomePiece.Floor,
            cell: [2, 6, 0],
            quarterTurns: 0,
        };
        expect(isFloorOnGroundAlone(floor(6), true, [beside])).toBe(true);
    });

    it("draws no footing under a floor the ground does not hold, nor one on walls", () => {
        //  An upper floor, or one a floor beside it reaches to.
        expect(isFloorOnGroundAlone(floor(6), false, [])).toBe(false);
        //  Low on the ground, but on walls whose tops meet its level.
        expect(isFloorOnGroundAlone(floor(6), true, [wall(0, 0)])).toBe(false);
    });

    it("needs a footing past the deepest one where a corner's ground lies past it", () => {
        //  Level 6 is 3 m: the deepest footing reaches 0.75 m, 2.25 m
        //  under the floor's top.
        expect(isFootingTooDeep(floor(6), [2.8, 0.8, 0.76])).toBe(false);
        expect(isFootingTooDeep(floor(6), [2.8, 0.8, 0.74])).toBe(true);
        //  The same ground as the footing's depth reads it: 2 m deep, the
        //  most it draws.
        expect(
            readGroundDrop({ placeY: 3 - 0.25, groundHeights: [2.8, 0.76] }),
        ).toBeCloseTo(-1.99);
        //  No ground read under it, or no floor: nothing to reach.
        expect(isFootingTooDeep(floor(6), [])).toBe(false);
        expect(
            isFootingTooDeep({ ...floor(6), piece: HomePiece.Chest }, [0]),
        ).toBe(false);
    });

    it("is buried where the ground stands more than 5 cm over its top at every point its footing reads", () => {
        //  Level 5 is 2.5 m.
        expect(isFloorBuried(floor(5), [2.56, 2.6, 2.84])).toBe(true);
        //  One point within 5 cm of its top, at 5 cm, or under it: seen
        //  there.
        expect(isFloorBuried(floor(5), [2.54, 2.6, 2.84])).toBe(false);
        expect(isFloorBuried(floor(5), [2.55, 2.6, 2.84])).toBe(false);
        expect(isFloorBuried(floor(5), [2.84, 2.3])).toBe(false);
        //  A point with no ground, off the map: nothing covers it there.
        expect(isFloorBuried(floor(5), [2.84, undefined, 2.9])).toBe(false);
        //  No ground read under it, or no floor: nothing covers it.
        expect(isFloorBuried(floor(5), [])).toBe(false);
        expect(
            isFloorBuried({ ...floor(5), piece: HomePiece.Chest }, [9]),
        ).toBe(false);
    });

    it("lifts a buried floor to the lowest level the ground leaves seen", () => {
        //  The ground 2.69 to 2.84 m: level 5's top at 2.5 m is covered
        //  everywhere, and level 6's at 3 m is clear.
        const ground = [2.69, 2.84, 2.7, 2.75, 2.8];
        expect(liftOutOfGround(floor(5), ground)).toEqual(floor(6));
        expect(liftOutOfGround(floor(2), ground)).toEqual(floor(6));
        //  A floor already seen stays where it is.
        expect(liftOutOfGround(floor(5), [2.54, 3.4])).toEqual(floor(5));
        expect(liftOutOfGround(floor(5), [])).toEqual(floor(5));
        expect(liftOutOfGround(floor(5), [2.84, undefined])).toEqual(floor(5));
    });

    it("lifts a floor over the highest ground under it, and never lower than it was", () => {
        //  Level 5 is 2.5 m: one corner at 3.4 m asks for level 7.
        expect(liftOverGround(floor(5), [2.4, 2.1, 3.4])).toEqual(floor(7));
        //  Five centimetres of grass over the boards are let be.
        expect(liftOverGround(floor(5), [2.54, 1])).toEqual(floor(5));
        expect(liftOverGround(floor(5), [2.56, 1])).toEqual(floor(6));
        expect(liftOverGround(floor(5), [0.2])).toEqual(floor(5));
        //  Off the map, and no ground read: the level it has.
        expect(liftOverGround(floor(5), [undefined])).toEqual(floor(5));
        expect(liftOverGround(floor(5), [])).toEqual(floor(5));
        const chest = { ...floor(5), piece: HomePiece.Chest };
        expect(liftOverGround(chest, [9])).toEqual(chest);
    });

    it("judges the ground at the points its footing draws down to", () => {
        const sorted = (points: readonly (readonly number[])[]) =>
            points.map(([x, z]) => `${x},${z}`).sort();
        for (const quarterTurns of [0, 1, 2, 3]) {
            const placed: PlacedPiece = {
                piece: HomePiece.Floor,
                cell: [76, 6, 74],
                quarterTurns,
            };
            const [x, , z] = readPieceCentre(placed);
            const drawn = listFootCorners(
                readHomeColliders(HomePiece.Floor),
                quarterTurns,
            ).map(([dx, dz]) => [x + dx, z + dz]);
            expect(sorted(listFloorFootPoints(placed))).toEqual(sorted(drawn));
        }
    });
});

describe("isHeldByPieces", () => {
    const floor = (x: number, z: number, level: number): PlacedPiece => ({
        piece: HomePiece.Floor,
        cell: [x, level, z],
        quarterTurns: 0,
    });
    /** A fence or a gate on the line `line`, its span from `from`. */
    const edge = (
        piece: HomePiece,
        isAlongX: boolean,
        line: number,
        level: number,
    ): PlacedPiece => ({
        piece,
        ...readWallAnchor(2, isAlongX, line, 0, level),
    });
    const upper = floor(0, 0, 6);

    it("stands a fence or a gate on either outside edge of a raised floor, turned either way", () => {
        for (const piece of [HomePiece.Fence, HomePiece.Gate])
            for (const isAlongX of [false, true])
                for (const line of [0, 2])
                    expect(
                        isHeldByPieces(edge(piece, isAlongX, line, 6), [upper]),
                    ).toBe(true);
    });

    it("stands a chest on any cell of a floor's foot", () => {
        for (const [x, z] of [
            [0, 0],
            [1, 0],
            [0, 1],
            [1, 1],
        ])
            expect(
                isHeldByPieces(
                    {
                        piece: HomePiece.Chest,
                        cell: [x, 6, z],
                        quarterTurns: 1,
                    },
                    [upper],
                ),
            ).toBe(true);
    });

    it("holds nothing past a floor's edge, on a floor at another level, or on a wall", () => {
        const chest = (x: number, level: number): PlacedPiece => ({
            piece: HomePiece.Chest,
            cell: [x, level, 0],
            quarterTurns: 0,
        });
        expect(isHeldByPieces(chest(2, 6), [upper])).toBe(false);
        expect(isHeldByPieces(chest(0, 7), [upper])).toBe(false);
        expect(
            isHeldByPieces(edge(HomePiece.Fence, false, 3, 6), [upper]),
        ).toBe(false);
        expect(
            isHeldByPieces(chest(0, 6), [edge(HomePiece.Wall, false, 0, 6)]),
        ).toBe(false);
    });

    it("reads the same among a home's holders indexed by cell as among all its pieces", () => {
        //  Floors at two levels with walls, fences and gates on their
        //  edges, and chests, kilns and torches on, beside and past them.
        const home: PlacedPiece[] = [];
        for (let x = 0; x < 12; x += 2)
            for (let z = 0; z < 8; z += 2)
                home.push(floor(x, z, (x + z) % 4 === 0 ? 6 : 2));
        for (let line = 0; line < 12; line += 2)
            for (const isAlongX of [false, true]) {
                home.push(edge(HomePiece.Wall, isAlongX, line, 0));
                home.push(edge(HomePiece.Fence, isAlongX, line + 1, 6));
                home.push(edge(HomePiece.Gate, isAlongX, line, 2));
            }
        const kinds = [
            HomePiece.Chest,
            HomePiece.Kiln,
            HomePiece.LargeKiln,
            HomePiece.Torch,
        ];
        let count = 0;
        for (let x = -3; x < 15; x++)
            for (let z = -3; z < 11; z++)
                for (const level of [0, 2, 6, 7])
                    home.push({
                        piece: kinds[count++ % kinds.length],
                        cell: [x, level, z],
                        quarterTurns: count % 4,
                    });
        const index = indexHolders(home);
        let held = 0;
        for (const placed of home) {
            const expected = isHeldByPieces(
                placed,
                home.filter((other) => other !== placed),
            );
            if (expected) held++;
            expect(isHeldAmong(placed, index), JSON.stringify(placed)).toBe(
                expected,
            );
        }
        //  Both answers occur, so the check can fail either way.
        expect(held).toBeGreaterThan(0);
        expect(held).toBeLessThan(home.length);
    });
});
