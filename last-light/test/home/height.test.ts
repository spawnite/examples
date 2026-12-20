// @vitest-environment node
import { expect, it } from "vitest";
import { readWallAnchor, type PlacedPiece } from "../../src/home/layout";
import { HomePiece } from "../../src/home/pieces";
import { isWithinHeight, type GroundHeight } from "../../src/home/height";

//  The height rule over records alone: a piece's base measured from the
//  lowest ground under it, with one block of reach from a floor that
//  passes on its own ground, so a home builds two storeys and never a
//  third, on flat ground and on a slope.

const flatGround: GroundHeight = () => 0;

const floor = (x: number, z: number, level: number): PlacedPiece => ({
    piece: HomePiece.Floor,
    cell: [x, level, z],
    quarterTurns: 0,
});
const wall = (
    isAlongX: boolean,
    line: number,
    from: number,
    level: number,
    piece = HomePiece.Wall,
): PlacedPiece => ({
    piece,
    ...readWallAnchor(2, isAlongX, line, from, level),
});
const roof = (
    x: number,
    z: number,
    level: number,
    piece = HomePiece.GableRoof,
): PlacedPiece => ({ piece, cell: [x, level, z], quarterTurns: 0 });
const stairs = (level: number): PlacedPiece => ({
    piece: HomePiece.Ramp,
    cell: [0, level, 0],
    quarterTurns: 0,
});

it("gives flat ground two walkable levels and never a third", () => {
    //  The ground floor, the floor a storey up, and none a storey above
    //  that, even beside an upper floor that stands.
    expect(isWithinHeight(floor(0, 0, 0), [], flatGround)).toBe(true);
    expect(isWithinHeight(floor(0, 0, 6), [], flatGround)).toBe(true);
    expect(isWithinHeight(floor(0, 0, 12), [floor(2, 0, 12)], flatGround)).toBe(
        false,
    );
    //  Walls and the roof on the second storey, and no wall on a third.
    expect(isWithinHeight(wall(false, 0, 0, 6), [], flatGround)).toBe(true);
    expect(isWithinHeight(roof(0, 0, 12), [], flatGround)).toBe(true);
    expect(isWithinHeight(wall(false, 0, 0, 12), [], flatGround)).toBe(false);
    expect(isWithinHeight(roof(0, 0, 18), [], flatGround)).toBe(false);
});

it("gives no third level a character can stand in over a wall sunk into flat ground", () => {
    //  A wall sunk 1.5 m, a wall on it to 4.5 m and a floor on that: the
    //  floor at 4.5 m passes, with 3 m over the sunk wall's floor at
    //  1.5 m and 1.5 m under that, which no character stands in. Nothing
    //  walkable passes above it.
    expect(isWithinHeight(floor(0, 0, 9), [], flatGround)).toBe(true);
    expect(isWithinHeight(wall(false, 0, 0, 9), [], flatGround)).toBe(true);
    expect(isWithinHeight(floor(0, 0, 15), [], flatGround)).toBe(false);
    expect(isWithinHeight(roof(0, 0, 15), [], flatGround)).toBe(true);
    expect(isWithinHeight(roof(0, 0, 16), [], flatGround)).toBe(false);
});

it("keeps a two-block home's downhill upper floor over a 2 m drop", () => {
    //  The uphill block covers z 0 to 4 m, the downhill one z 4 to 8 m,
    //  2 m lower. The upper floors stand 3 m over the uphill ground.
    const drop: GroundHeight = (_x, z) => (z <= 4 ? 0 : -2);
    const uphill = floor(0, 0, 6);
    const downhill = floor(0, 2, 6);
    expect(isWithinHeight(uphill, [], drop)).toBe(true);
    //  5 m over its own ground, and level with the uphill floor beside it.
    expect(isWithinHeight(downhill, [], drop)).toBe(false);
    expect(isWithinHeight(downhill, [uphill], drop)).toBe(true);
    //  Its walls and its roof reach from the uphill floor too.
    const near = [uphill, downhill];
    expect(isWithinHeight(wall(true, 4, 0, 6), near, drop)).toBe(true);
    expect(isWithinHeight(roof(0, 2, 12), near, drop)).toBe(true);
    //  A roof that only meets the downhill floor's edge or corner, with no
    //  floor under it, does not.
    expect(isWithinHeight(roof(0, 4, 12), near, drop)).toBe(false);
    expect(isWithinHeight(roof(2, 4, 12), near, drop)).toBe(false);
    //  A floor two blocks out, or a floor reaching from one that reaches,
    //  does not.
    expect(
        isWithinHeight(floor(0, 4, 6), near, (_x, z) => (z <= 4 ? 0 : -2)),
    ).toBe(false);
});

it("refuses a single block its upper floor over a 3 m drop", () => {
    //  The block's ground falls 3 m across its middle: its upper floor
    //  would stand 6 m over the low side.
    const drop: GroundHeight = (_x, z) => (z < 2 ? 0 : -3);
    expect(isWithinHeight(floor(0, 0, 0), [], drop)).toBe(true);
    expect(isWithinHeight(floor(0, 0, 6), [], drop)).toBe(false);
});

it("starts stairs within 1.5 m of the ground, never from an upper floor", () => {
    expect(isWithinHeight(stairs(0), [], flatGround)).toBe(true);
    expect(isWithinHeight(stairs(3), [], flatGround)).toBe(true);
    expect(isWithinHeight(stairs(4), [], flatGround)).toBe(false);
    //  Stairs take no reach from a floor beside them.
    expect(isWithinHeight(stairs(6), [floor(0, 2, 6)], flatGround)).toBe(false);
});

it("holds the stations, fences and doors to the walls' height", () => {
    for (const piece of [
        HomePiece.Chest,
        HomePiece.Kiln,
        HomePiece.Torch,
    ] as const) {
        const at = (level: number): PlacedPiece => ({
            piece,
            cell: [0, level, 0],
            quarterTurns: 0,
        });
        expect(isWithinHeight(at(9), [], flatGround)).toBe(true);
        expect(isWithinHeight(at(10), [], flatGround)).toBe(false);
    }
    for (const piece of [
        HomePiece.Door,
        HomePiece.Doorway,
        HomePiece.Window,
        HomePiece.Fence,
        HomePiece.Gate,
    ]) {
        expect(isWithinHeight(wall(true, 0, 0, 9, piece), [], flatGround)).toBe(
            true,
        );
        expect(
            isWithinHeight(wall(true, 0, 0, 10, piece), [], flatGround),
        ).toBe(false);
    }
    //  A gable end is a roof's part: its base reaches 7.5 m.
    expect(
        isWithinHeight(
            wall(true, 0, 0, 15, HomePiece.GableEnd),
            [],
            flatGround,
        ),
    ).toBe(true);
});
