// @vitest-environment node
import { expect, it } from "vitest";
import {
    readFootprint,
    readRise,
    readWallAnchor,
    type PlacedPiece,
} from "../../src/home/layout";
import { HomePiece } from "../../src/home/pieces";
import {
    isTurnJudgedAsNew,
    readStandingSupports,
    readSupport,
    readSupports,
    readTurnedSupport,
    Support,
    type GroundProbe,
} from "../../src/home/structure";
import { readTurnedInPlace } from "../../src/home/turn";

//  The structure's rules over records alone, with flat ground at y 0:
//  what holds each kind of piece up, and what falls when a piece goes.

const flat: GroundProbe = (_x, y) => y <= 0.6 && y >= -1.5;
const air: GroundProbe = () => false;

const floor = (x: number, z: number, level = 0): PlacedPiece => ({
    piece: HomePiece.Floor,
    cell: [x, level, z],
    quarterTurns: 0,
});
const roof = (x: number, z: number, level: number): PlacedPiece => ({
    piece: HomePiece.Roof,
    cell: [x, level, z],
    quarterTurns: 0,
});
/** A wall of `piece` on the line `line`, its span from `from`. */
const wall = (
    isAlongX: boolean,
    line: number,
    from: number,
    level = 0,
    piece = HomePiece.Wall,
): PlacedPiece => ({
    piece,
    ...readWallAnchor(2, isAlongX, line, from, level),
});

const held = (placed: PlacedPiece) => ({ placed, support: Support.Held });

it("stands a wall on a floor beside its line, on the ground, or on a wall below", () => {
    const base = floor(0, 0, 8);
    //  On the floor's west edge, through its middle, and past its east edge.
    expect(readSupport(wall(false, 0, 0, 8), [held(base)], air)).toBe(
        Support.Held,
    );
    expect(readSupport(wall(false, 1, 0, 8), [held(base)], air)).toBe(
        Support.Held,
    );
    expect(readSupport(wall(false, 3, 0, 8), [held(base)], air)).toBe(
        Support.None,
    );
    expect(readSupport(wall(true, 0, 0), [], flat)).toBe(Support.Held);
    expect(
        readSupport(wall(true, 0, 0, 6), [held(wall(true, 0, 1))], air),
    ).toBe(Support.Held);
    expect(
        readSupport(wall(true, 0, 0, 7), [held(wall(true, 0, 1))], air),
    ).toBe(Support.None);
});

it("rests a roof or an upper floor on a storey-tall wall's top, and never on a fence", () => {
    const below = wall(false, 0, 0);
    expect(readSupport(roof(0, 0, 6), [held(below)], air)).toBe(Support.Held);
    expect(readSupport(floor(0, 0, 6), [held(below)], air)).toBe(Support.Held);
    //  A level too high, and on a fence.
    expect(readSupport(roof(0, 0, 7), [held(below)], air)).toBe(Support.None);
    const fence = wall(false, 0, 0, 3, HomePiece.Fence);
    expect(readSupport(floor(0, 0, 6), [held(fence)], air)).toBe(Support.None);
});

it("stands a low wall as a wall, holds no deck on it, and stacks a wall on it", () => {
    const low = wall(false, 0, 0, 8, HomePiece.LowWall);
    //  On a floor beside its line, as a storey wall stands.
    expect(readSupport(low, [held(floor(0, 0, 8))], air)).toBe(Support.Held);
    //  Half a storey tall: no floor rests on its top, and a low wall on
    //  its top, three levels up, stands.
    expect(readSupport(floor(0, 0, 11), [held(low)], air)).toBe(Support.None);
    expect(
        readSupport(wall(false, 0, 0, 11, HomePiece.LowWall), [held(low)], air),
    ).toBe(Support.Held);
});

it("rests a gable roof on a low wall's top or a storey wall's, and never on the ground or a fence", () => {
    const gable = (level: number): PlacedPiece => ({
        piece: HomePiece.GableRoof,
        cell: [0, level, 0],
        quarterTurns: 0,
    });
    //  On a low wall's top, three levels over its foot, as the forest
    //  edge's home stands it, and on a storey wall's.
    const low = wall(false, 0, 0, 8, HomePiece.LowWall);
    expect(readSupport(gable(11), [held(low)], air)).toBe(Support.Held);
    expect(readSupport(gable(6), [held(wall(false, 0, 0))], air)).toBe(
        Support.Held,
    );
    //  A level off the low wall's top, and on the ground: neither holds
    //  it.
    expect(readSupport(gable(12), [held(low)], air)).toBe(Support.None);
    expect(readSupport(gable(0), [], flat)).toBe(Support.None);
    //  A fence's top holds no roof.
    const fence = wall(false, 0, 0, 3, HomePiece.Fence);
    expect(readSupport(gable(6), [held(fence)], air)).toBe(Support.None);
});

it("rests a gable roof on a held gable roof beside it along its ridge, one block out", () => {
    //  Ridges along x at an even turn, along z at an odd one.
    const gable = (x: number, z: number, quarterTurns = 0): PlacedPiece => ({
        piece: HomePiece.GableRoof,
        cell: [x, 6, z],
        quarterTurns,
    });
    const end = gable(0, 0);
    //  Beside it along its ridge, the next block east: held by it.
    expect(readSupport(gable(2, 0), [held(end)], air)).toBe(Support.Reach);
    //  Beside it across its ridge, or turned across it: no support.
    expect(readSupport(gable(0, 2), [held(end)], air)).toBe(Support.None);
    expect(readSupport(gable(2, 0, 1), [held(end)], air)).toBe(Support.None);
    //  One block out only: a roof two blocks along the row falls.
    expect(
        readSupports([wall(false, 0, 0), end, gable(2, 0), gable(4, 0)], flat),
    ).toEqual([Support.Held, Support.Held, Support.Reach, Support.None]);
    //  A row of three whose both ends rest on walls stands whole.
    expect(
        readSupports(
            [
                wall(false, 0, 0),
                wall(false, 6, 0),
                end,
                gable(2, 0),
                gable(4, 0),
            ],
            flat,
        ),
    ).toEqual([
        Support.Held,
        Support.Held,
        Support.Held,
        Support.Reach,
        Support.Held,
    ]);
});

it("stands nothing on a gable roof's plane: no wall, no torch, no floor beside it", () => {
    const low = wall(false, 0, 0, 0, HomePiece.LowWall);
    const gable: PlacedPiece = {
        piece: HomePiece.GableRoof,
        cell: [0, 3, 0],
        quarterTurns: 0,
    };
    const below = [held(low), held(gable)];
    expect(readSupport(gable, [held(low)], air)).toBe(Support.Held);
    expect(
        readSupport(
            { piece: HomePiece.Wall, cell: [1, 3, 1], quarterTurns: 3 },
            below,
            air,
        ),
    ).toBe(Support.None);
    expect(
        readSupport(
            { piece: HomePiece.Torch, cell: [0, 3, 0], quarterTurns: 0 },
            below,
            air,
        ),
    ).toBe(Support.None);
    expect(readSupport(floor(2, 0, 3), below, air)).toBe(Support.None);
});

it("stands a gable end on a wall's top, and holds nothing on its own", () => {
    const low = wall(true, 0, 0, 8, HomePiece.LowWall);
    const end = wall(true, 0, 0, 11, HomePiece.GableEnd);
    expect(readSupport(end, [held(low)], air)).toBe(Support.Held);
    //  Three levels up its peak holds no wall and no floor.
    expect(
        readSupport(wall(true, 0, 0, 14, HomePiece.LowWall), [held(end)], air),
    ).toBe(Support.None);
    expect(readSupport(floor(0, 0, 14), [held(end)], air)).toBe(Support.None);
});

it("stands no wall on a fence's or a gate's top, while a wall's top still holds one", () => {
    //  A fence is three levels tall and a gate four: a wall on either's
    //  top, on the same line, is refused.
    const fence = wall(false, 0, 0, 0, HomePiece.Fence);
    const gate = wall(false, 0, 0, 0, HomePiece.Gate);
    expect(readSupport(wall(false, 0, 0, 3), [held(fence)], air)).toBe(
        Support.None,
    );
    expect(readSupport(wall(false, 0, 0, 4), [held(gate)], air)).toBe(
        Support.None,
    );
    expect(
        readSupport(wall(false, 0, 0, 3, HomePiece.Fence), [held(fence)], air),
    ).toBe(Support.None);
    //  The same wall on a storey wall's top, and on a low wall's, stands.
    expect(
        readSupport(wall(false, 0, 0, 6), [held(wall(false, 0, 0))], air),
    ).toBe(Support.Held);
    expect(
        readSupport(
            wall(false, 0, 0, 3),
            [held(wall(false, 0, 0, 0, HomePiece.LowWall))],
            air,
        ),
    ).toBe(Support.Held);
    //  A fence still stands on a floor and on the ground.
    expect(
        readSupport(
            wall(false, 0, 0, 8, HomePiece.Fence),
            [held(floor(0, 0, 8))],
            air,
        ),
    ).toBe(Support.Held);
    expect(readSupport(fence, [], flat)).toBe(Support.Held);
});

it("reaches a floor one block out from a held floor, and no further", () => {
    const rows = [
        floor(0, 0, 6),
        floor(2, 0, 6),
        floor(4, 0, 6),
        wall(false, 0, 0),
    ];
    expect(readSupports(rows, flat)).toEqual([
        Support.Held,
        Support.Reach,
        Support.None,
        Support.Held,
    ]);
    //  On the ground a whole row is held.
    expect(readSupports([floor(0, 0), floor(2, 0), floor(4, 0)], flat)).toEqual(
        [Support.Held, Support.Held, Support.Held],
    );
});

it.each([false, true])(
    "holds stairs from below, by the ground or a floor under their low end, or by a floor at their top (new: %s)",
    (isNew) => {
        //  Rising toward +z from the block at 0, 0: its low end is the
        //  cells at z 0 and its top meets the block at z 2, a storey up.
        const stairs = (level = 0): PlacedPiece => ({
            piece: HomePiece.Ramp,
            cell: [0, level, 0],
            quarterTurns: 0,
        });
        const judge = (
            placed: PlacedPiece,
            others: PlacedPiece[],
            ground: GroundProbe,
        ) => readSupport(placed, others.map(held), ground, { isNew });
        //  Unfinished on the ground, and finished up to a floor.
        expect(judge(stairs(), [], flat)).toBe(Support.Held);
        expect(judge(stairs(), [floor(0, 2, 6)], air)).toBe(Support.Held);
        //  On the ground floor's deck, with no ground under it.
        expect(judge(stairs(8), [floor(0, 0, 8)], air)).toBe(Support.Held);
        //  A floor behind it, beside it or at the wrong height holds
        //  nothing.
        expect(judge(stairs(), [floor(0, -2, 6)], air)).toBe(Support.None);
        expect(judge(stairs(), [floor(0, 2, 0)], air)).toBe(Support.None);
        expect(judge(stairs(8), [floor(2, 0, 8)], air)).toBe(Support.None);
    },
);

it("holds new stairs only by a floor that meets a whole end, and keeps standing stairs a sliver held", () => {
    //  Stairs rising toward +x on the block at 0, 0, two cells wide along
    //  z, with a deck that covers one cell of their top's row.
    const stairs: PlacedPiece = {
        piece: HomePiece.Ramp,
        cell: [0, 0, 0],
        quarterTurns: 1,
    };
    const sliver: PlacedPiece = {
        piece: HomePiece.Floor,
        cell: [2, 6, 0],
        quarterTurns: 0,
    };
    expect(readSupport(stairs, [held(sliver)], air, { isNew: true })).toBe(
        Support.None,
    );
    //  Stairs a save kept on a sliver, as the base placed them, stay.
    expect(readSupport(stairs, [held(sliver)], air)).toBe(Support.Held);
});

it.each([0, 1, 2, 3])(
    "holds new stairs on the ground only under every cell of their low end (turn %i)",
    (quarterTurns) => {
        const stairs: PlacedPiece = {
            piece: HomePiece.Ramp,
            cell: [0, 0, 0],
            quarterTurns,
        };
        //  The low end: the stairs' cells with none of theirs below them
        //  down the rise.
        const footprint = readFootprint(stairs);
        const [riseX, riseZ] = readRise(quarterTurns);
        const lowEnd = footprint.cells.filter(
            ([x, z]) =>
                !footprint.cells.some(
                    ([otherX, otherZ]) =>
                        otherX === x - riseX && otherZ === z - riseZ,
                ),
        );
        expect(lowEnd).toHaveLength(2);
        //  Ground under the 2 m cells `cells` alone.
        const groundUnder =
            (cells: readonly (readonly [number, number])[]): GroundProbe =>
            (x, y, z) =>
                flat(x, y, z) &&
                cells.some(
                    ([cellX, cellZ]) =>
                        x >= cellX * 2 &&
                        x < cellX * 2 + 2 &&
                        z >= cellZ * 2 &&
                        z < cellZ * 2 + 2,
                );
        for (const one of lowEnd) {
            expect(
                readSupport(stairs, [], groundUnder([one]), { isNew: true }),
            ).toBe(Support.None);
            //  Stairs a save kept on such ground stay.
            expect(readSupport(stairs, [], groundUnder([one]))).toBe(
                Support.Held,
            );
        }
        expect(
            readSupport(stairs, [], groundUnder(lowEnd), { isNew: true }),
        ).toBe(Support.Held);
        //  A deck on the stairs' level holds new stairs only where it
        //  covers their whole low end.
        for (let x = -4; x <= 4; x++)
            for (let z = -4; z <= 4; z++) {
                const deck = floor(x, z);
                const covered = lowEnd.filter(([cellX, cellZ]) =>
                    readFootprint(deck).cells.some(
                        ([deckX, deckZ]) => deckX === cellX && deckZ === cellZ,
                    ),
                ).length;
                if (covered === 0) continue;
                expect(
                    readSupport(stairs, [held(deck)], air, { isNew: true }),
                    `${x}, ${z}`,
                ).toBe(covered === 2 ? Support.Held : Support.None);
            }
    },
);

it("keeps standing stairs held by a sliver of deck when another piece goes", () => {
    //  The sliver's stairs, with no ground under them, and their deck on
    //  a wall whose ground lies 6 m east.
    const stairs: PlacedPiece = {
        piece: HomePiece.Ramp,
        cell: [0, 0, 0],
        quarterTurns: 1,
    };
    const sliver = floor(2, 0, 6);
    const prop = wall(false, 3, 0);
    const east: GroundProbe = (x, y, z) => x >= 5 && flat(x, y, z);
    expect(readSupports([prop, sliver, stairs], east)).toEqual([
        Support.Held,
        Support.Held,
        Support.Held,
    ]);
    //  With the deck gone, nothing holds them.
    expect(readSupports([prop, stairs], east)[1]).toBe(Support.None);
});

it("rests nothing new on a single-slope roof, and keeps what stands on one", () => {
    const below = wall(false, 0, 0);
    const slope = roof(0, 0, 6);
    const onRoof = wall(true, 0, 0, 6);
    expect(
        readSupport(onRoof, [held(below), held(slope)], air, { isNew: true }),
    ).toBe(Support.None);
    expect(readSupport(onRoof, [held(below), held(slope)], air)).toBe(
        Support.Held,
    );
    expect(
        readSupports([floor(0, 0), below, slope, onRoof], flat).every(
            (each) => each !== Support.None,
        ),
    ).toBe(true);
});

it("stands a torch or a chest on a floor or the ground", () => {
    const torch: PlacedPiece = {
        piece: HomePiece.Torch,
        cell: [1, 6, 1],
        quarterTurns: 0,
    };
    expect(readSupport(torch, [], air)).toBe(Support.None);
    expect(readSupport(torch, [held(floor(0, 0, 6))], air)).toBe(Support.Held);
});

it("lets a two-storey home stand, and drops everything above a wall that goes", () => {
    //  A floor on the ground, a wall on its edge, a roof on the wall, a
    //  wall on the roof, and a torch on the roof.
    const home = [
        floor(0, 0),
        wall(false, 0, 0),
        roof(0, 0, 6),
        wall(true, 0, 0, 6),
        { piece: HomePiece.Torch, cell: [1, 6, 1], quarterTurns: 0 } as const,
    ];
    expect(
        readSupports(home, flat).every((each) => each !== Support.None),
    ).toBe(true);
    const without = home.filter((_, index) => index !== 1);
    expect(readSupports(without, flat)).toEqual([
        Support.Held,
        Support.None,
        Support.None,
        Support.None,
    ]);
});

it("judges a new floor against the floors that stand, so none reaches out from one that reaches", () => {
    const below = wall(false, 0, 0);
    const standing = [below, floor(0, 0, 6), floor(2, 0, 6)];
    const judge = (candidate: PlacedPiece) =>
        readSupport(
            candidate,
            readStandingSupports(candidate, standing, flat),
            flat,
        );
    expect(judge(floor(0, 2, 6))).toBe(Support.Reach);
    expect(judge(floor(4, 0, 6))).toBe(Support.None);
});

it("never holds a roof by the ground: a roof needs walls", () => {
    expect(readSupport(roof(0, 0, 0), [], flat)).toBe(Support.None);
    expect(readSupport(floor(0, 0, 0), [], flat)).toBe(Support.Held);
});

//  A turn keeps a piece's contacts, so it keeps the rules it stands by.
//  Stairs meet the ground and decks at new ends when turned, so their ends
//  are judged as new stairs' ends.
it.each([
    { piece: HomePiece.Ramp, isNew: true },
    { piece: HomePiece.Chest, isNew: false },
    { piece: HomePiece.Floor, isNew: false },
    { piece: HomePiece.Roof, isNew: false },
    { piece: HomePiece.GableRoof, isNew: false },
    { piece: HomePiece.Door, isNew: false },
    { piece: HomePiece.Gate, isNew: false },
])("judges a turned $piece as a new one: $isNew", ({ piece, isNew }) => {
    expect(isTurnJudgedAsNew(piece)).toBe(isNew);
});

it("refuses stairs turned onto ground under one cell of their new low end, which they stood on whole", () => {
    const stairs: PlacedPiece = {
        piece: HomePiece.Ramp,
        cell: [0, 0, 0],
        quarterTurns: 0,
    };
    const footprint = readFootprint(stairs);
    const [riseX, riseZ] = readRise(0);
    const lowEnd = footprint.cells.filter(
        ([x, z]) =>
            !footprint.cells.some(
                ([otherX, otherZ]) =>
                    otherX === x - riseX && otherZ === z - riseZ,
            ),
    );
    const ground: GroundProbe = (x, y, z) =>
        flat(x, y, z) &&
        lowEnd.some(
            ([cellX, cellZ]) =>
                x >= cellX * 2 &&
                x < cellX * 2 + 2 &&
                z >= cellZ * 2 &&
                z < cellZ * 2 + 2,
        );
    expect(readTurnedSupport(stairs, [], ground)).toBe(Support.Held);
    const turned = readTurnedInPlace(stairs, 1)!;
    expect(turned).not.toBeNull();
    //  Stairs a save kept so would stand, but a turn is a new end.
    expect(readSupport(turned, [], ground)).toBe(Support.Held);
    expect(readTurnedSupport(turned, [], ground)).toBe(Support.None);
    //  A chest keeps its contacts, and the rules it stands by.
    const chest: PlacedPiece = {
        piece: HomePiece.Chest,
        cell: [0, 0, 0],
        quarterTurns: 1,
    };
    expect(readTurnedSupport(chest, [], flat)).toBe(
        readSupport(chest, [], flat),
    );
});
