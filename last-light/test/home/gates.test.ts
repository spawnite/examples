// @vitest-environment node
import { expect } from "vitest";
import { BuildRefusal } from "@spawnite/engine/building";
import { it } from "@spawnite/engine/testing";
import { Facing, HomePiece, readPieceLevel } from "../../src/home/pieces";
import { HomeRefusal, judgeHomePiece } from "../../src/home/rules";
import { readTankSeconds } from "../../src/lantern/lantern";
import {
    blockCell,
    makeSite,
    mustPlace,
    placeAs,
    setLevel,
    site,
    start,
    at,
} from "./site";
import { spawnTestLantern } from "../group/fixtures";

//  The level gates: what each lantern level unlocks of the home, read from
//  the highest level among the lanterns the player's group may use.

it("unlocks the chest, the roofs, doors and the small kiln at 2, windows and stairs at 3, the garden bed at 4, large kiln at 7 and blackwood at 11", () => {
    expect(readPieceLevel(HomePiece.Wall, Facing.Wood)).toBe(1);
    expect(readPieceLevel(HomePiece.Doorway, Facing.Wood)).toBe(1);
    expect(readPieceLevel(HomePiece.Door, Facing.Wood)).toBe(2);
    expect(readPieceLevel(HomePiece.Ramp, Facing.Wood)).toBe(3);
    expect(readPieceLevel(HomePiece.GardenBed, Facing.Wood)).toBe(4);
    expect(readPieceLevel(HomePiece.Window, Facing.Wood)).toBe(3);
    expect(readPieceLevel(HomePiece.Kiln, Facing.Wood)).toBe(2);
    expect(readPieceLevel(HomePiece.LargeKiln, Facing.Wood)).toBe(7);
    expect(readPieceLevel(HomePiece.Floor, Facing.Blackwood)).toBe(11);
    for (const piece of [
        HomePiece.Chest,
        HomePiece.Roof,
        HomePiece.GableRoof,
        HomePiece.GableEnd,
    ])
        expect(readPieceLevel(piece, Facing.Wood), piece).toBe(2);
    expect(readPieceLevel(HomePiece.Wall, Facing.Blackwood)).toBe(11);
    expect(readPieceLevel(HomePiece.Window, Facing.Blackwood)).toBe(11);
});

it("refuses a piece the group's lantern has not reached, and places it once the lantern rises", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 2 });
    await mustPlace(made, HomePiece.Floor, blockCell(0, 0));
    const early = await placeAs(made, HomePiece.Window, at(76, 0, 74));
    expect(early.answer).toMatchObject({
        reason: BuildRefusal.Invalid,
        detail: "Your lantern needs level 3",
    });
    //  Stairs, judged by the home's rule alone.
    const stairs = () =>
        judgeHomePiece(made.world, {
            player: made.player,
            placed: {
                piece: HomePiece.Ramp,
                cell: at(76, 0, 72),
                quarterTurns: 0,
            },
            facing: Facing.Wood,
        });
    expect(stairs()).toMatchObject({
        refusal: HomeRefusal.LevelTooLow,
        level: 3,
    });
    setLevel(made, 3);
    await mustPlace(made, HomePiece.Window, at(76, 0, 74));
    expect(stairs()?.refusal).not.toBe(HomeRefusal.LevelTooLow);
    //  Blackwood has its own level gate.
    const blackwood = await placeAs(made, HomePiece.Wall, at(78, 0, 74), {
        facing: Facing.Blackwood,
    });
    expect(blackwood.answer).toMatchObject({
        detail: "Your lantern needs level 11",
    });
    setLevel(made, 11);
    await mustPlace(made, HomePiece.Wall, at(78, 0, 74), {
        facing: Facing.Blackwood,
    });
});

it("refuses a chest and a roof at level 1, and places a chest at level 2", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 1 });
    await mustPlace(made, HomePiece.Floor, blockCell(0, 0));
    expect(
        (await placeAs(made, HomePiece.Chest, at(76, 0, 74))).answer,
    ).toMatchObject({
        detail: "Your lantern needs level 2",
    });
    //  Each roof on the menu, judged by the home's rule alone, since a
    //  roof also needs walls to stand on.
    for (const piece of [HomePiece.GableRoof, HomePiece.GableEnd])
        expect(
            judgeHomePiece(made.world, {
                player: made.player,
                placed: { piece, cell: at(76, 0, 74), quarterTurns: 0 },
                facing: Facing.Wood,
            }),
            piece,
        ).toMatchObject({ refusal: HomeRefusal.LevelTooLow, level: 2 });
    setLevel(made, 2);
    await mustPlace(made, HomePiece.Chest, at(76, 0, 74));
});

it("reads the highest level among the group's lanterns, and none of a stranger's", ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 1 });
    const request = {
        player: made.player,
        placed: {
            piece: HomePiece.LargeKiln,
            cell: at(76, 0, 74),
            quarterTurns: 0,
        },
        facing: Facing.Wood,
    };
    //  A stranger's lantern at the top level, 60 m off.
    spawnTestLantern(made.world, {
        position: [site.x + 60, 0, site.z],
        level: 12,
        emptyAtSeconds: start + readTankSeconds(12),
        planter: "stranger",
    });
    expect(judgeHomePiece(made.world, request)).toMatchObject({
        refusal: HomeRefusal.LevelTooLow,
        level: 7,
    });
    setLevel(made, 7);
    expect(judgeHomePiece(made.world, request)).toBeNull();
});
