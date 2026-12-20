// @vitest-environment node
import { describe, expect } from "vitest";
import { it, runAuthoritativeSystemForTest } from "@spawnite/engine/testing";
import { Vector3 } from "three";
import {
    castRay,
    CommandStatus,
    requireAuthority,
    sendCommand,
    setTrait,
    spawn,
    TransformTrait,
    type Entity,
} from "@spawnite/engine/core";
import { building, BuildRefusal, PieceTrait } from "@spawnite/engine/building";
import { readChestStacks, setChestStacks } from "../../src/home/chest";
import { DoorTrait, setDoorOpen } from "../../src/home/doors";
import { findDormantHome, foldPieces } from "../../src/home/dormant";
import { homePieces, readTurnMove } from "../../src/home/kit";
import {
    readFootprint,
    readPieceCentre,
    readWallAnchor,
    storeyLevels,
    type PlacedPiece,
} from "../../src/home/layout";
import { Facing, HomePiece, Material } from "../../src/home/pieces";
import { TurnRefusalLine } from "../../src/home/refusals";
import { readPlacedFromEntity } from "../../src/home/rules";
import { LanternPieceTrait, listLanternPieces } from "../../src/lantern/save";
import {
    readPieceTurn,
    readPlacedTurnLabel,
    readTurnedInPlace,
} from "../../src/home/turn";
import { homes } from "../../src/home/home.plugin";
import { readLanternLights } from "../../src/night/lanterns";
import { readStartList } from "../../src/night/list";
import {
    callSiege,
    endSiege,
    SiegeStage,
    SiegeTrait,
} from "../../src/night/siege";
import { setTestGroup } from "../group/fixtures";
import {
    at,
    baseLevel,
    blockCell,
    makeSite,
    mustPlace,
    mustStand,
    start,
    type Site,
} from "./site";

//  R in take-down turns the aimed piece where it stands, through the
//  building kit's move: the same cells, judged by the home's access, its
//  night lock and support, as Rust's and Valheim's hammers rotate a placed
//  piece in place.

/** Sends a player's move of `piece` to `quarterTurns` at `cell`, steps
 *  once, and returns the answer. Left out, the turn stands it on its own
 *  cells, as R in take-down sends it. */
async function turnAs(
    made: Site,
    piece: Entity,
    quarterTurns: number,
    cell?: readonly [number, number, number],
    variant?: string,
) {
    const record = piece.get(PieceTrait)!;
    const placed = readPlacedFromEntity(piece)!;
    const [x, y, z] =
        cell ?? readTurnedInPlace(placed, quarterTurns)?.cell ?? placed.cell;
    const sent = sendCommand(made.world, building.commands.move, {
        piece,
        x,
        y,
        z,
        quarterTurns,
        variant: variant ?? record.variant,
    });
    made.step();
    return sent;
}

function readTurns(piece: Entity) {
    return piece.get(PieceTrait)?.quarterTurns;
}

/** Whether a ray across `piece`'s middle a metre up, along `along`,
 *  meets it: a shut leaf, not an open one. */
function isMet(made: Site, piece: Entity, along: "x" | "z") {
    const middle = piece.get(TransformTrait)!.position;
    const direction = new Vector3(
        along === "x" ? 1 : 0,
        0,
        along === "z" ? 1 : 0,
    );
    const from = new Vector3(middle.x, middle.y + 1.1, middle.z);
    from.addScaledVector(direction, -3);
    const hit = castRay(made.world, { from, direction, maxDistance: 6 });
    return hit?.entity === piece;
}

/** Sends the turn R in take-down sends for `piece`, as the page judges
 *  it, and returns the answer; null where the page offers none. */
async function pressTurn(made: Site, piece: Entity) {
    const move = readTurnMove(made.world, made.player, piece);
    if (!move) return null;
    return turnAs(made, piece, move.quarterTurns, move.cell, move.variant);
}

describe("which way a placed piece turns", () => {
    const placed = (piece: HomePiece, quarterTurns = 0): PlacedPiece => ({
        piece,
        cell: [76, baseLevel, 74],
        quarterTurns,
    });

    it("turns a chest, a floor and a roof a quarter", () => {
        for (const piece of [
            HomePiece.Chest,
            HomePiece.Floor,
            HomePiece.GableRoof,
            HomePiece.Ramp,
        ])
            expect(readPieceTurn(placed(piece, 3))?.quarterTurns).toBe(0);
    });

    it("turns a door and a gate half round, so the leaf keeps its line and swaps its hinge", () => {
        for (const piece of [HomePiece.Door, HomePiece.Gate]) {
            expect(readPieceTurn(placed(piece, 0))?.quarterTurns).toBe(2);
            expect(readPieceTurn(placed(piece, 1))?.quarterTurns).toBe(3);
        }
    });

    it("names the turn of a placed piece on the strip and the phone's buttons", () => {
        expect(readPlacedTurnLabel(HomePiece.Chest)).toBe("Turn");
        expect(readPlacedTurnLabel(HomePiece.Door)).toBe("Turn the hinge");
        expect(homes.actions.turnPlaced.touch).toMatchObject({
            label: readPlacedTurnLabel(HomePiece.Chest),
        });
        expect(homes.actions.turnHinge.touch).toMatchObject({
            label: readPlacedTurnLabel(HomePiece.Gate),
        });
    });

    it("turns nothing that reads the same every way", () => {
        for (const piece of [
            HomePiece.Wall,
            HomePiece.LowWall,
            HomePiece.Doorway,
            HomePiece.Window,
            HomePiece.GableEnd,
            HomePiece.Fence,
            HomePiece.Torch,
        ])
            expect(readPieceTurn(placed(piece))).toBeNull();
    });
});

it("turns a chest a quarter where it stands, full as it is", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 3 });
    const chest = await mustPlace(made, HomePiece.Chest, at(75, 0, 72));
    setChestStacks(requireAuthority(made.world), chest, [
        { item: Material.Wood, count: 5 },
    ]);
    made.step();
    const before = readPlacedFromEntity(chest)!;
    const standing = { ...chest.get(TransformTrait)!.position };
    expect(await turnAs(made, chest, 1)).toMatchObject({
        status: CommandStatus.Accepted,
    });
    const after = readPlacedFromEntity(chest)!;
    expect(after.quarterTurns).toBe(1);
    expect(readFootprint(after).cells).toEqual(
        expect.arrayContaining(readFootprint(before).cells),
    );
    expect(chest.get(TransformTrait)!.position).toMatchObject({
        x: expect.closeTo(standing.x, 6),
        z: expect.closeTo(standing.z, 6),
    });
    expect(readChestStacks(chest)).toEqual(
        expect.arrayContaining([{ item: Material.Wood, count: 5 }]),
    );
});

it("refuses a move that keeps the angle or changes the look: a turn changes the angle alone", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 3 });
    const floor = await mustPlace(made, HomePiece.Floor, blockCell(0, 0));
    //  Blackwood for free, at a level that has not reached it.
    expect(
        await turnAs(made, floor, 1, undefined, Facing.Blackwood),
    ).toMatchObject({
        status: CommandStatus.Refused,
        detail: TurnRefusalLine.TurnOnly,
    });
    expect(floor.get(PieceTrait)).toMatchObject({
        variant: Facing.Wood,
        quarterTurns: 0,
    });
    expect(await turnAs(made, floor, 0)).toMatchObject({
        status: CommandStatus.Refused,
        detail: TurnRefusalLine.TurnOnly,
    });
});

it("turns a chest a saved home stood on a single-slope roof, by the rules it stands by", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 3 });
    const west = readWallAnchor(2, false, 76, 74, baseLevel);
    await mustPlace(made, HomePiece.Wall, west.cell, {
        quarterTurns: west.quarterTurns,
    });
    const east = readWallAnchor(2, false, 78, 74, baseLevel);
    await mustPlace(made, HomePiece.Wall, east.cell, {
        quarterTurns: east.quarterTurns,
    });
    mustStand(made, HomePiece.Roof, blockCell(0, 0, storeyLevels));
    //  A single-slope roof takes nothing new, so the chest stands as a
    //  save kept it from before.
    const placed: PlacedPiece = {
        piece: HomePiece.Chest,
        cell: at(76, storeyLevels, 74),
        quarterTurns: 0,
    };
    const [x, y, z] = readPieceCentre(placed);
    const chest = spawn(
        requireAuthority(made.world),
        homePieces[placed.piece],
        {
            position: [x, y, z],
            traits: [
                LanternPieceTrait({ lantern: made.lantern }),
                PieceTrait({
                    piece: placed.piece,
                    x: placed.cell[0],
                    y: placed.cell[1],
                    z: placed.cell[2],
                    quarterTurns: 0,
                    variant: Facing.Wood,
                    placedBy: "",
                    isStored: false,
                    storedBy: "",
                }),
            ],
        },
    );
    made.step();
    expect(await pressTurn(made, chest)).toMatchObject({
        status: CommandStatus.Accepted,
    });
    expect(readTurns(chest)).toBe(1);
});

it("refuses a move to another cell: a piece turns only where it stands", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 3 });
    const chest = await mustPlace(made, HomePiece.Chest, at(75, 0, 72));
    expect(await turnAs(made, chest, 0, at(76, 0, 72))).toMatchObject({
        status: CommandStatus.Refused,
        detail: TurnRefusalLine.InPlace,
    });
    expect(readPlacedFromEntity(chest)?.cell).toEqual(at(75, 0, 72));
    expect(readTurns(chest)).toBe(0);
});

it("refuses to turn a wall, which reads the same either way", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    const west = readWallAnchor(2, false, 76, 74, baseLevel);
    const wall = await mustPlace(made, HomePiece.Wall, west.cell, {
        quarterTurns: west.quarterTurns,
    });
    expect(await turnAs(made, wall, (west.quarterTurns + 2) & 3)).toMatchObject(
        {
            status: CommandStatus.Refused,
            detail: TurnRefusalLine.Unturned,
        },
    );
    expect(readTurns(wall)).toBe(west.quarterTurns);
});

it("swaps a door's hinge and keeps it open, its leaf still passable", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 3 });
    await mustPlace(made, HomePiece.Floor, blockCell(0, 0));
    const south = readWallAnchor(2, true, 74, 76, baseLevel);
    const door = await mustPlace(made, HomePiece.Door, south.cell, {
        quarterTurns: south.quarterTurns,
    });
    runAuthoritativeSystemForTest(made, (step) =>
        setDoorOpen(step, door, true),
    );
    made.step();
    const turned = (south.quarterTurns + 2) & 3;
    expect(await turnAs(made, door, turned)).toMatchObject({
        status: CommandStatus.Accepted,
    });
    expect(readTurns(door)).toBe(turned);
    expect(door.get(DoorTrait)?.isOpen).toBe(true);
    expect(isMet(made, door, "z")).toBe(false);
    runAuthoritativeSystemForTest(made, (step) =>
        setDoorOpen(step, door, false),
    );
    made.step();
    expect(await pressTurn(made, door)).toMatchObject({
        status: CommandStatus.Accepted,
    });
    expect(readTurns(door)).toBe(south.quarterTurns);
    expect(door.get(DoorTrait)?.isOpen).toBe(false);
    expect(isMet(made, door, "z")).toBe(true);
    //  A quarter would stand the leaf across its own doorway.
    const standing = readPlacedFromEntity(door)!;
    expect(
        await turnAs(made, door, (turned + 1) & 3, standing.cell),
    ).toMatchObject({
        status: CommandStatus.Refused,
        detail: TurnRefusalLine.InPlace,
    });
});

it("returns a sleeping open door with its turned hinge", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 3 });
    await mustPlace(made, HomePiece.Floor, blockCell(0, 0));
    const south = readWallAnchor(2, true, 74, 76, baseLevel);
    const door = await mustPlace(made, HomePiece.Door, south.cell, {
        quarterTurns: south.quarterTurns,
    });
    runAuthoritativeSystemForTest(made, (step) =>
        setDoorOpen(step, door, true),
    );
    made.step();
    expect(await pressTurn(made, door)).toMatchObject({
        status: CommandStatus.Accepted,
    });
    const turned = readPlacedFromEntity(door)!;
    expect(turned.quarterTurns).toBe(1);
    runAuthoritativeSystemForTest(made, (step) =>
        foldPieces(step, made.world, made.lantern, [door], start),
    );
    expect(door.isAlive()).toBe(false);
    expect(findDormantHome(made.world, made.lantern)).not.toBeNull();

    made.step();
    expect(findDormantHome(made.world, made.lantern)).toBeNull();
    const returned = listLanternPieces(made.world, made.lantern).find(
        (piece) => piece.get(PieceTrait)?.piece === HomePiece.Door,
    )!;
    expect(readPlacedFromEntity(returned)).toEqual(turned);
    const rotation = returned.get(TransformTrait)!.rotation;
    const facing = new Vector3(0, 0, 1).applyQuaternion(rotation);
    expect(facing.x).toBeCloseTo(1);
    expect(facing.z).toBeCloseTo(0);
    expect(returned.get(DoorTrait)?.isOpen).toBe(true);
    expect(isMet(made, returned, "z")).toBe(false);
});

it("swaps a gate's hinge, shut or open, its leaf barring the way only while shut", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 3 });
    const south = readWallAnchor(2, true, 74, 76, baseLevel);
    const gate = await mustPlace(made, HomePiece.Gate, south.cell, {
        quarterTurns: south.quarterTurns,
    });
    expect(await pressTurn(made, gate)).toMatchObject({
        status: CommandStatus.Accepted,
    });
    expect(readTurns(gate)).toBe((south.quarterTurns + 2) & 3);
    expect(isMet(made, gate, "z")).toBe(true);
    runAuthoritativeSystemForTest(made, (step) =>
        setDoorOpen(step, gate, true),
    );
    made.step();
    expect(await pressTurn(made, gate)).toMatchObject({
        status: CommandStatus.Accepted,
    });
    expect(readTurns(gate)).toBe(south.quarterTurns);
    expect(gate.get(DoorTrait)?.isOpen).toBe(true);
    expect(isMet(made, gate, "z")).toBe(false);
});

it("refuses to turn a gable roof whose turn would drop the gable along its ridge", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    const west = readWallAnchor(2, false, 76, 74, baseLevel);
    await mustPlace(made, HomePiece.Wall, west.cell, {
        quarterTurns: west.quarterTurns,
    });
    const held = await mustPlace(made, HomePiece.GableRoof, blockCell(0, 0, 6));
    const reached = await mustPlace(
        made,
        HomePiece.GableRoof,
        blockCell(1, 0, 6),
    );
    expect(await turnAs(made, held, 1)).toMatchObject({
        status: CommandStatus.Refused,
        detail: TurnRefusalLine.HoldsPieces,
    });
    expect(readTurns(held)).toBe(0);
    expect(reached.isAlive()).toBe(true);
    //  The page offers the turn the room takes, half round, which keeps
    //  the ridge, so both stand as they stood.
    expect(readTurnMove(made.world, made.player, held)).toMatchObject({
        quarterTurns: 2,
    });
    expect(await pressTurn(made, held)).toMatchObject({
        status: CommandStatus.Accepted,
    });
    expect(readTurns(held)).toBe(2);
});

it("refuses a turn during the home's night, and one by a player outside the home's group", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 3 });
    const chest = await mustPlace(made, HomePiece.Chest, at(75, 0, 72));
    const siege = runAuthoritativeSystemForTest(made, (step) => {
        const [lantern] = readLanternLights(step.world);
        return callSiege(step, lantern, {
            night: 1,
            level: lantern.level + 1,
            stake: {},
            staker: "fixture",
            list: readStartList(step.world, lantern, ""),
            isOpen: true,
            firstDusk: false,
        });
    });
    expect(siege).not.toBeNull();
    made.step();
    expect(readTurnMove(made.world, made.player, chest)).toBeNull();
    expect(await turnAs(made, chest, 1)).toMatchObject({
        status: CommandStatus.Refused,
        reason: BuildRefusal.NotAllowed,
        detail: "Wait for your home's night to end",
    });
    expect(readTurns(chest)).toBe(0);
    if (siege) {
        runAuthoritativeSystemForTest(made, (step) =>
            endSiege(step, siege, SiegeStage.Held),
        );
        runAuthoritativeSystemForTest(made, (step) =>
            setTrait(step, siege, SiegeTrait, { isSettled: true }),
        );
        made.step();
    }
    //  The home's group is another's now.
    setTestGroup(made.world, made.lantern, {
        leader: "other",
        members: ["other"],
    });
    expect(readTurnMove(made.world, made.player, chest)).toBeNull();
    expect(await turnAs(made, chest, 1)).toMatchObject({
        status: CommandStatus.Refused,
        reason: BuildRefusal.NotAllowed,
        detail: TurnRefusalLine.NotMember,
    });
    expect(readTurns(chest)).toBe(0);
});
