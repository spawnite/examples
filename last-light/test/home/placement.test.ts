// @vitest-environment node
import { expect } from "vitest";
import {
    CommandStatus,
    findGroundHeight,
    Refusal,
    requireAuthority,
    sendCommand,
    setTrait,
    spawn,
    TransformTrait,
} from "@spawnite/engine/core";
import { building, BuildRefusal, PieceTrait } from "@spawnite/engine/building";
import { homePieces } from "../../src/home/kit";
import { countItem } from "@spawnite/engine/inventory";
import { it } from "@spawnite/engine/testing";
import { aimPiece } from "../../src/home/aim";
import {
    levelMetres,
    readPieceCentre,
    readPlacedSpan,
    readWallAnchor,
    type PlacedPiece,
} from "../../src/home/layout";
import { Facing, HomePiece, Material, pieceRows } from "../../src/home/pieces";
import { homeRefusalLines, HomeRefusal } from "../../src/home/rules";
import { LanternTrait } from "../../src/lantern/lantern";
import { LanternPieceTrait } from "../../src/lantern/save";
import {
    at,
    baseLevel,
    blockCell,
    dropGroundEast,
    groundY,
    makeSite,
    mustStand,
    mustPlace,
    placeAs,
    plenty,
    shapeGround,
    site,
} from "./site";
import { GroupTrait } from "../../src/group/group";
import { readTestGroup, setTestGroup } from "../group/fixtures";

const up = { x: 0, y: 1, z: 0 };

it("snaps a floor to the 4 m block under the aim, and beside a floor aimed along it", () => {
    const aimed = aimPiece(
        HomePiece.Floor,
        { point: { x: 153.1, y: 0.02, z: 150.7 }, normal: up, deck: null },
        0,
    );
    expect(aimed).toEqual({ cell: [76, 0, 74], quarterTurns: 0 });
    //  Aimed at that floor's top near its east edge: the block east of it.
    const floor: PlacedPiece = {
        piece: HomePiece.Floor,
        cell: [76, 0, 74],
        quarterTurns: 0,
    };
    expect(
        aimPiece(
            HomePiece.Floor,
            { point: { x: 155.6, y: 0, z: 150 }, normal: up, deck: floor },
            0,
        ).cell,
    ).toEqual([78, 0, 74]);
    //  On ground that rises inside a level, the plane over it.
    expect(
        aimPiece(
            HomePiece.Floor,
            { point: { x: 153, y: 0.3, z: 150 }, normal: up, deck: null },
            0,
        ).cell[1],
    ).toBe(1);
});

it("lays a floor on the ground at the plane at or over it, so the ground never covers it", () => {
    const levelOn = (y: number) =>
        aimPiece(
            HomePiece.Floor,
            { point: { x: 153, y, z: 150 }, normal: up, deck: null },
            0,
        ).cell[1];
    //  Ground just under the plane at 2.5 m, on it, and a few centimetres
    //  over it, which the boards' grain hides: the plane itself.
    expect(levelOn(2.45)).toBe(5);
    expect(levelOn(2.5)).toBe(5);
    expect(levelOn(2.54)).toBe(5);
    //  Ground further over it, which would cover the floor's top: the
    //  next plane up, with a footing down to the ground.
    expect(levelOn(2.56)).toBe(6);
    expect(levelOn(2.74)).toBe(6);
    //  A steep bank, too steep to count as a top: still the plane over
    //  the ground where the aim met it.
    const bank = { x: 0.76, y: 0.65, z: 0 };
    const aimBank = (isGround: boolean) =>
        aimPiece(
            HomePiece.Floor,
            {
                point: { x: 153, y: 2.34, z: 150 },
                normal: bank,
                deck: null,
                isGround,
            },
            0,
        ).cell[1];
    expect(aimBank(true)).toBe(5);
    //  A piece's face as steep keeps the level of the face it met.
    expect(aimBank(false)).toBe(4);
    //  A floor aimed at a placed floor's top keeps that floor's plane.
    const floor: PlacedPiece = {
        piece: HomePiece.Floor,
        cell: [76, 5, 74],
        quarterTurns: 0,
    };
    expect(
        aimPiece(
            HomePiece.Floor,
            { point: { x: 154, y: 2.5, z: 150 }, normal: up, deck: floor },
            0,
        ).cell[1],
    ).toBe(5);
});

it("lays a floor aimed at a slope over the ground's highest corner, and keeps a joined floor's level", () => {
    //  The ground climbs half a metre each metre along x: 1 m under the
    //  block's west edge at x 152, 3 m under its east edge at x 156.
    const readSlope = (x: number) => 1 + (x - 152) / 2;
    const aimSlope = (x: number) =>
        aimPiece(
            HomePiece.Floor,
            {
                point: { x, y: readSlope(x), z: 150 },
                normal: up,
                deck: null,
                isGround: true,
            },
            0,
            readSlope,
        ).cell;
    //  The same level wherever on the block the player aims.
    expect(aimSlope(152.4)).toEqual([76, 6, 74]);
    expect(aimSlope(155.6)).toEqual([76, 6, 74]);
    //  Aimed at a placed floor's edge, the next one keeps its level where
    //  the slope leaves any of it seen.
    const floor: PlacedPiece = {
        piece: HomePiece.Floor,
        cell: [74, 4, 74],
        quarterTurns: 0,
    };
    expect(
        aimPiece(
            HomePiece.Floor,
            { point: { x: 151.8, y: 2, z: 150 }, normal: up, deck: floor },
            0,
            readSlope,
        ).cell,
    ).toEqual([76, 4, 74]);
});

it("keeps a floor or a roof on the block under the aim, and beside a floor only from its edge", () => {
    const floor: PlacedPiece = {
        piece: HomePiece.Floor,
        cell: [76, 0, 74],
        quarterTurns: 0,
    };
    const aimAt = (piece: HomePiece, x: number, z: number) =>
        aimPiece(piece, { point: { x, y: 0.2, z }, normal: up, deck: floor }, 0)
            .cell;
    //  The floor covers x 152 to 156 and z 148 to 152. Aimed at its
    //  middle, or anywhere past a metre from its edges: its own block,
    //  which the floor holds.
    expect(aimAt(HomePiece.Floor, 154, 150)).toEqual([76, 0, 74]);
    expect(aimAt(HomePiece.Floor, 153.2, 150.6)).toEqual([76, 0, 74]);
    //  Within a metre of an edge: the block beside it.
    expect(aimAt(HomePiece.Floor, 155.2, 150)).toEqual([78, 0, 74]);
    expect(aimAt(HomePiece.Floor, 154, 148.6)).toEqual([76, 0, 72]);
    //  A roof aimed at a floor's top goes over the floor, a storey up,
    //  wherever on the floor the aim is.
    expect(aimAt(HomePiece.GableRoof, 154, 150)).toEqual([76, 6, 74]);
    expect(aimAt(HomePiece.GableRoof, 155.6, 150)).toEqual([76, 6, 74]);
});

it("snaps a wall to the 2 m line nearest the aim, the half step that splits a floor", () => {
    //  Near x 152, the floor's west edge, running along z.
    const edge = aimPiece(
        HomePiece.Wall,
        { point: { x: 152.2, y: 0, z: 150.4 }, normal: up, deck: null },
        0,
    );
    expect(readPlacedSpan({ piece: HomePiece.Wall, ...edge })).toMatchObject({
        isAlongX: false,
        line: 76,
        from: 74,
        to: 76,
        level: 0,
    });
    //  Through the floor's middle, along x.
    const middle = aimPiece(
        HomePiece.Wall,
        { point: { x: 154.4, y: 0, z: 150.1 }, normal: up, deck: null },
        0,
    );
    expect(readPlacedSpan({ piece: HomePiece.Wall, ...middle })).toMatchObject({
        isAlongX: true,
        line: 75,
        from: 76,
        to: 78,
    });
});

it("flips a wall's face on the same edge as the player turns it, so a door opens the other way", () => {
    const hit = {
        point: { x: 152.2, y: 0, z: 150.4 },
        normal: up,
        deck: null,
    };
    const rest = aimPiece(HomePiece.Door, hit, 0);
    const flipped = aimPiece(HomePiece.Door, hit, 1);
    expect(flipped.quarterTurns).toBe(2);
    expect(aimPiece(HomePiece.Door, hit, 2)).toEqual(rest);
    expect(readPlacedSpan({ piece: HomePiece.Door, ...flipped })).toEqual(
        readPlacedSpan({ piece: HomePiece.Door, ...rest }),
    );
});

it("stands each kind of piece where the layout says, turned or not", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    const cases: PlacedPiece[] = [
        { piece: HomePiece.Floor, cell: blockCell(0, 0), quarterTurns: 0 },
        { piece: HomePiece.Wall, cell: at(76, 0, 74), quarterTurns: 0 },
        { piece: HomePiece.Wall, cell: at(77, 0, 74), quarterTurns: 3 },
        { piece: HomePiece.Torch, cell: at(77, 0, 75), quarterTurns: 0 },
        { piece: HomePiece.Chest, cell: at(80, 0, 70), quarterTurns: 1 },
    ];
    for (const placed of cases) {
        const piece = await mustPlace(made, placed.piece, placed.cell, {
            quarterTurns: placed.quarterTurns,
        });
        const at = piece.get(TransformTrait)!.position;
        const [x, y, z] = readPieceCentre(placed);
        expect([at.x, at.y, at.z]).toEqual([x, y, z]);
        expect(piece.get(PieceTrait)).toMatchObject({
            x: placed.cell[0],
            y: placed.cell[1],
            z: placed.cell[2],
            quarterTurns: placed.quarterTurns,
        });
    }
});

it("links each placed piece to the lantern whose land it stands on", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    const floor = await mustPlace(made, HomePiece.Floor, blockCell(0, 0));
    expect(floor.get(LanternPieceTrait)?.lantern).toBe(made.lantern);
});

it("takes a piece's cost from the bag, by its facing", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    await mustPlace(made, HomePiece.Floor, blockCell(0, 0));
    const plain = pieceRows[HomePiece.Floor].facings[Facing.Wood].cost;
    expect(countItem(made.character, Material.Wood)).toBe(
        396 - plain[Material.Wood]!,
    );
    await mustPlace(made, HomePiece.Floor, blockCell(1, 0), {
        facing: Facing.Blackwood,
    });
    const blackwood =
        pieceRows[HomePiece.Floor].facings[Facing.Blackwood]!.cost;
    expect(countItem(made.character, Material.Blackwood)).toBe(
        792 - blackwood.blackwood!,
    );
    expect(countItem(made.character, Material.Wood)).toBe(
        396 - plain[Material.Wood]! - blackwood[Material.Wood]!,
    );
});

it("refuses a ground floor whose footing would reach past 2 m under its boards at a corner", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    const floor = blockCell(0, 0);
    const top = floor[1] * levelMetres;
    //  The deepest footing reaches 2.25 m under the floor's top: 0.25 m
    //  of boards and a 2 m footing under them.
    const boundary = groundY - top + 2.25;
    //  The ground drops under the block's east corners, at x 156.
    dropGroundEast(made, boundary + 0.1);
    const deep = await placeAs(made, HomePiece.Floor, floor);
    expect(deep.answer).toMatchObject({
        reason: BuildRefusal.Invalid,
        detail: homeRefusalLines[HomeRefusal.TooSteep],
    });
    dropGroundEast(made, boundary - 0.1);
    await mustPlace(made, HomePiece.Floor, floor);
});

it("refuses a ground floor whose top the ground covers at every foot point, and takes one seen at a corner", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    const floor = blockCell(0, 0);
    const top = floor[1] * levelMetres;
    //  The ground 19 cm over the boards' top everywhere under them.
    shapeGround(made, () => top + 0.19);
    const buried = await placeAs(made, HomePiece.Floor, floor);
    expect(buried.answer).toMatchObject({
        reason: BuildRefusal.Invalid,
        detail: homeRefusalLines[HomeRefusal.Buried],
    });
    //  A system's floor, a play tool's or a save's, meets the support
    //  rule alone.
    mustStand(made, HomePiece.Floor, blockCell(0, 1));
    //  The ground at the boards' top under the block's east corners, at
    //  x 156: the floor shows there.
    shapeGround(made, (x) => (x > 155 ? top : top + 0.19));
    await mustPlace(made, HomePiece.Floor, floor);
});

it("places the floor the hammer aims low on a wall whose base sank into the ground", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 4 });
    //  A wall along x 156 m, z 144 to 148 m, aimed at from the east.
    const wall = readWallAnchor(2, false, 78, 72, baseLevel);
    mustStand(made, HomePiece.Wall, wall.cell, {
        quarterTurns: wall.quarterTurns,
    });
    const top = baseLevel * levelMetres;
    //  The ground 19 cm over the wall's base.
    shapeGround(made, () => top + 0.19);
    const aimed = aimPiece(
        HomePiece.Floor,
        {
            point: { x: 156.1, y: top + 0.3, z: 146 },
            normal: { x: 1, y: 0, z: 0 },
            deck: null,
            wall: { piece: HomePiece.Wall, ...wall },
        },
        0,
        (x, z) => findGroundHeight(made.world, { x, z }),
    );
    expect(aimed.cell).toEqual(blockCell(1, -1, 1));
    await mustPlace(made, HomePiece.Floor, aimed.cell);
});

it("lifts a floor aimed low on a wall that stands on the ground, or beside a floor, out of the ground over it", () => {
    const metresAt = (level: number) => (baseLevel + level) * levelMetres;
    const west: PlacedPiece = {
        piece: HomePiece.Wall,
        ...readWallAnchor(2, false, 76, 72, baseLevel),
    };
    const facingWest = { x: -1, y: 0, z: 0 };
    //  The ground 19 cm over the wall's base, which the nearest level
    //  sank into it: aimed at the face just over the grass, the floor
    //  takes the plane over the ground, not the wall's base.
    const covered = () => metresAt(0) + 0.19;
    const lowOnWall = (readGround?: (x: number, z: number) => number) =>
        aimPiece(
            HomePiece.Floor,
            {
                point: { x: 151.9, y: metresAt(0) + 0.3, z: 146 },
                normal: facingWest,
                deck: null,
                wall: west,
            },
            0,
            readGround,
        ).cell;
    expect(lowOnWall()).toEqual(blockCell(-1, -1, 0));
    expect(lowOnWall(covered)).toEqual(blockCell(-1, -1, 1));
    //  Ground within 5 cm of the base: the boards show, the base's level.
    expect(lowOnWall(() => metresAt(0) + 0.04)).toEqual(blockCell(-1, -1, 0));
    //  Beside a floor on the ground, where the ground rises over the next
    //  block: the next block a level up.
    const floor: PlacedPiece = {
        piece: HomePiece.Floor,
        cell: blockCell(0, 0),
        quarterTurns: 0,
    };
    const besideEast = (readGround: (x: number, z: number) => number) =>
        aimPiece(
            HomePiece.Floor,
            {
                point: { x: 155.6, y: metresAt(0), z: 150 },
                normal: up,
                deck: floor,
            },
            0,
            readGround,
        ).cell;
    expect(
        besideEast((x) => (x > 155 ? metresAt(0) + 0.3 : metresAt(0))),
    ).toEqual(blockCell(1, 0, 1));
    expect(besideEast(() => metresAt(0))).toEqual(blockCell(1, 0, 0));
});

it("refuses a piece outside the light, overlapping, unsupported or unpaid, and places nothing", async ({
    createTestWorld,
}) => {
    //  Level 1: a light of 16 m.
    const made = makeSite(createTestWorld, {
        level: 1,
        materials: { [Material.Wood]: 16 },
    });
    //  A block on the keeper's side whose far corner stands about 19 m from
    //  the lantern.
    const outside = await placeAs(made, HomePiece.Floor, blockCell(0, -4));
    expect(outside.answer).toMatchObject({
        status: CommandStatus.Refused,
        reason: BuildRefusal.NotAllowed,
        detail: homeRefusalLines[HomeRefusal.OutsideLight],
    });
    //  A wall a storey up, with nothing under it.
    const floating = await placeAs(made, HomePiece.Wall, at(76, 6, 74));
    expect(floating.answer).toMatchObject({
        reason: BuildRefusal.Invalid,
        detail: homeRefusalLines[HomeRefusal.Unsupported],
    });
    await mustPlace(made, HomePiece.Floor, blockCell(0, 0));
    //  The same block again, and a floor the bag no longer pays for.
    const twice = await placeAs(made, HomePiece.Floor, blockCell(0, 0));
    expect(twice.answer).toMatchObject({ reason: BuildRefusal.Occupied });
    const unpaid = await placeAs(made, HomePiece.Floor, blockCell(0, -1));
    expect(unpaid.answer).toMatchObject({
        reason: Refusal.NoResource,
        detail: "Need 16 Wood",
    });
    expect(
        [...made.world.query(PieceTrait)].length,
        "only the one floor stands",
    ).toBe(1);
});

it("says a roof rests on walls where nothing holds one up", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 3, materials: plenty });
    //  A gable roof a storey over a ground floor with no walls.
    await mustPlace(made, HomePiece.Floor, at(76, 0, 74));
    const roof = await placeAs(made, HomePiece.GableRoof, at(76, 6, 74));
    expect(roof.answer).toMatchObject({
        reason: BuildRefusal.Invalid,
        detail: homeRefusalLines[HomeRefusal.RoofUnheld],
    });
    expect(homeRefusalLines[HomeRefusal.RoofUnheld]).toBe(
        "A roof rests on walls",
    );
});

it("takes a home's pieces past 20 on its land, and links each to the home", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    const writer = requireAuthority(made.world);
    //  Twenty torches on its land, at the post's own cell.
    for (let index = 0; index < 20; index++)
        spawn(writer, {
            traits: [
                PieceTrait({
                    piece: HomePiece.Torch,
                    x: site.x / 2,
                    y: baseLevel,
                    z: site.z / 2,
                }),
            ],
        });
    //  Two floors sent in one tick both stand.
    const send = (cell: ReturnType<typeof blockCell>) =>
        sendCommand(made.world, building.commands.place, {
            piece: homePieces[HomePiece.Floor].name,
            x: cell[0],
            y: cell[1],
            z: cell[2],
            quarterTurns: 0,
            variant: Facing.Wood,
        });
    const first = send(blockCell(0, 0));
    const second = send(blockCell(1, 0));
    made.step();
    expect(await first).toMatchObject({ status: CommandStatus.Accepted });
    expect(await second).toMatchObject({ status: CommandStatus.Accepted });
    const floor = await mustPlace(made, HomePiece.Floor, blockCell(0, -1));
    expect(floor.get(LanternPieceTrait)?.lantern).toBe(made.lantern);
});

it("refuses a piece in a stranger's light, and in a dark lantern's", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    const record = readTestGroup(made.lantern).get(GroupTrait)!;
    setTestGroup(made.world, made.lantern, {
        leader: "someone-else",
        members: ["someone-else"],
    });
    const stranger = await placeAs(made, HomePiece.Floor, blockCell(0, 0));
    expect(stranger.answer).toMatchObject({ reason: BuildRefusal.NotAllowed });
    setTestGroup(made.world, made.lantern, {
        leader: record.leader,
        members: [...record.members],
    });
    setTrait(requireAuthority(made.world), made.lantern, LanternTrait, {
        emptyAtSeconds: 0,
    });
    const dark = await placeAs(made, HomePiece.Floor, blockCell(0, 0));
    expect(dark.answer).toMatchObject({ reason: BuildRefusal.NotAllowed });
});

it("puts a roof or a floor aimed at a full wall's upper face on the wall's top, so a player roofs a room from the ground", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 4 });
    //  A room on the block whose cells run x 76 to 77 and z 72 to 73: its
    //  west wall at x 152 m and its east wall at x 156 m.
    const walls = [
        readWallAnchor(2, false, 76, 72, baseLevel),
        readWallAnchor(2, false, 78, 72, baseLevel),
        readWallAnchor(2, true, 72, 76, baseLevel),
        readWallAnchor(2, true, 74, 76, baseLevel),
    ];
    for (const wall of walls)
        mustStand(made, HomePiece.Wall, wall.cell, {
            quarterTurns: wall.quarterTurns,
        });
    const [west, east] = walls.map((wall): PlacedPiece => ({
        piece: HomePiece.Wall,
        ...wall,
    }));
    const metresAt = (level: number) => (baseLevel + level) * levelMetres;
    const facingWest = { x: -1, y: 0, z: 0 };
    //  From the ground west of the room, over the near wall, the aim
    //  meets the far wall's inner face high up: the roof covers the room.
    const roof = aimPiece(
        HomePiece.GableRoof,
        {
            point: { x: 155.9, y: metresAt(4.8), z: 146 },
            normal: facingWest,
            deck: null,
            wall: east,
        },
        0,
    );
    expect(roof).toEqual({ cell: blockCell(0, -1, 6), quarterTurns: 0 });
    expect(
        (await placeAs(made, HomePiece.GableRoof, roof.cell)).piece,
    ).toBeTruthy();
    //  The near wall's outer face high up: the block on the aim's side, on
    //  the wall's top, as a second storey's floor takes it too.
    const floor = aimPiece(
        HomePiece.Floor,
        {
            point: { x: 151.9, y: metresAt(4.2), z: 146 },
            normal: facingWest,
            deck: null,
            wall: west,
        },
        0,
    );
    expect(floor).toEqual({ cell: blockCell(-1, -1, 6), quarterTurns: 0 });
    //  Low on the face, the level of the point, as before: a floor or a
    //  roof beside a deck at that level reaches it.
    expect(
        aimPiece(
            HomePiece.Floor,
            {
                point: { x: 151.9, y: metresAt(1.2), z: 146 },
                normal: facingWest,
                deck: null,
                wall: west,
            },
            0,
        ).cell[1],
    ).toBe(baseLevel + 1);
});
