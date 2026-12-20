// @vitest-environment node
import { describe, expect } from "vitest";
import {
    CommandStatus,
    Refusal,
    requireAuthority,
    sendCommand,
    teleport,
    type Entity,
} from "@spawnite/engine/core";
import { BuildRefusal, building, PieceTrait } from "@spawnite/engine/building";
import { countItem } from "@spawnite/engine/inventory";
import { it, readHeldEvents } from "@spawnite/engine/testing";
import {
    DoorSwappedEvent,
    findAimedDoorway,
    findAimedOpening,
    findNearestOnAim,
} from "../../src/home/doorFit";
import { hammerReach } from "../../src/home/kit";
import { readPlacedFromEntity } from "../../src/home/rules";
import { homes } from "../../src/home/home.plugin";
import {
    readPieceCentre,
    readWallAnchor,
    storeyLevels,
} from "../../src/home/layout";
import { doorShare, Facing, HomePiece, Material } from "../../src/home/pieces";
import { DoorRefusalLine, TakeDownRefusalLine } from "../../src/home/refusals";
import { readPieceHint, readOfferCost } from "../../src/home/wheel";
import { setTestGroup } from "../group/fixtures";
import {
    baseLevel,
    blockCell,
    fitDoorAs,
    groundY,
    makeSite,
    mustPlace,
    mustStand,
    placeAs,
    site,
    type Site,
} from "./site";

//  A door goes into a standing doorway, as Rust's does: the room swaps the
//  doorway for the door, for the door's share, and a take-out swaps it
//  back and gives the share back.

const share = doorShare[Material.Wood] ?? 0;

/** The south edge of the site's first block, where its doorway stands,
 *  and its west edge. */
const south = readWallAnchor(2, true, 74, 76, baseLevel);
const west = readWallAnchor(2, false, 76, 74, baseLevel);

/** A floor and a doorway on its south edge, faced with `facing`. */
async function standDoorway(made: Site, facing = Facing.Wood) {
    await mustPlace(made, HomePiece.Floor, blockCell(0, 0));
    return mustPlace(made, HomePiece.Doorway, south.cell, {
        quarterTurns: south.quarterTurns,
        facing,
    });
}

/** Takes `door` out as Ada's page asks it, stepping once. */
async function takeOutAs(made: Site, door: Entity) {
    const sent = sendCommand(made.world, homes.commands.takeDoorOut, { door });
    made.step();
    const answer = await sent;
    const doorway =
        answer.status === CommandStatus.Accepted ? answer.value.piece : null;
    return { answer, doorway };
}

/** The pieces standing in the world. */
function countPieces(made: Site) {
    return made.world
        .query(PieceTrait)
        .filter((entity) => !entity.get(PieceTrait)?.isStored).length;
}

describe("a door fitted into a doorway", () => {
    it("swaps the doorway for a door in one step, for the door's share", async ({
        createTestWorld,
    }) => {
        const made = makeSite(createTestWorld, { level: 3 });
        const doorway = await standDoorway(made);
        const pieces = countPieces(made);
        const wood = countItem(made.character, Material.Wood);

        const { answer, door } = await fitDoorAs(made, doorway);

        expect(answer.status).toBe(CommandStatus.Accepted);
        expect(doorway.isAlive()).toBe(false);
        expect(door?.get(PieceTrait)).toMatchObject({
            piece: HomePiece.Door,
            x: south.cell[0],
            y: south.cell[1],
            z: south.cell[2],
            quarterTurns: south.quarterTurns,
            variant: Facing.Wood,
        });
        expect(countPieces(made)).toBe(pieces);
        expect(countItem(made.character, Material.Wood)).toBe(wood - share);
        //  The hammer's sound on every page in reach.
        expect(readHeldEvents(made.world, DoorSwappedEvent)).toEqual([
            {
                isFitted: true,
                x: south.cell[0],
                y: south.cell[1],
                z: south.cell[2],
                quarterTurns: south.quarterTurns,
            },
        ]);
    });

    it("keeps a blackwood doorway's face under its door, and after it", async ({
        createTestWorld,
    }) => {
        const made = makeSite(createTestWorld);
        const doorway = await standDoorway(made, Facing.Blackwood);
        const blackwood = countItem(made.character, Material.Blackwood);

        const { door } = await fitDoorAs(made, doorway);
        expect(door?.get(PieceTrait)?.variant).toBe(Facing.Blackwood);
        expect(countItem(made.character, Material.Blackwood)).toBe(blackwood);

        const { doorway: back } = await takeOutAs(made, door!);
        expect(back?.get(PieceTrait)).toMatchObject({
            piece: HomePiece.Doorway,
            variant: Facing.Blackwood,
        });
    });

    it("takes a door out, leaving its doorway and giving the share back", async ({
        createTestWorld,
    }) => {
        const made = makeSite(createTestWorld, { level: 3 });
        const door = await mustPlace(made, HomePiece.Door, south.cell, {
            quarterTurns: south.quarterTurns,
        });
        const pieces = countPieces(made);
        const wood = countItem(made.character, Material.Wood);

        const { answer, doorway } = await takeOutAs(made, door);

        expect(answer.status).toBe(CommandStatus.Accepted);
        expect(door.isAlive()).toBe(false);
        expect(doorway?.get(PieceTrait)).toMatchObject({
            piece: HomePiece.Doorway,
            x: south.cell[0],
            z: south.cell[2],
        });
        expect(countPieces(made)).toBe(pieces);
        expect(countItem(made.character, Material.Wood)).toBe(wood + share);
        expect(readHeldEvents(made.world, DoorSwappedEvent)).toMatchObject([
            { isFitted: false, x: south.cell[0], z: south.cell[2] },
        ]);
    });

    it("refuses a plain take-down of a door, which comes out instead", async ({
        createTestWorld,
    }) => {
        const made = makeSite(createTestWorld, { level: 3 });
        await mustPlace(made, HomePiece.Floor, blockCell(0, 0));
        const door = await mustPlace(made, HomePiece.Door, south.cell, {
            quarterTurns: south.quarterTurns,
        });
        const pieces = countPieces(made);
        const wood = countItem(made.character, Material.Wood);

        const sent = sendCommand(made.world, building.commands.remove, {
            piece: door,
            store: false,
        });
        made.step();

        expect(await sent).toMatchObject({
            status: CommandStatus.Refused,
            reason: BuildRefusal.Invalid,
            detail: DoorRefusalLine.TakeOut,
        });
        expect(door.isAlive()).toBe(true);
        expect(countPieces(made)).toBe(pieces);
        expect(countItem(made.character, Material.Wood)).toBe(wood);
    });

    it("refuses a player's door on an open edge, and stands a system's", async ({
        createTestWorld,
    }) => {
        const made = makeSite(createTestWorld, { level: 3 });
        await mustPlace(made, HomePiece.Floor, blockCell(0, 0));
        const { answer, piece } = await placeAs(
            made,
            HomePiece.Door,
            south.cell,
            { quarterTurns: south.quarterTurns },
        );
        expect(piece).toBeNull();
        expect(answer).toMatchObject({
            status: CommandStatus.Refused,
            reason: BuildRefusal.Invalid,
            detail: DoorRefusalLine.Fits,
        });
        //  A saved door, or a play tool's, stands as a doorway with its
        //  door in it.
        const door = mustStand(made, HomePiece.Door, south.cell, {
            quarterTurns: south.quarterTurns,
        });
        expect(door.get(PieceTrait)?.piece).toBe(HomePiece.Door);
    });

    describe("refused by the room", () => {
        const cases: readonly {
            name: string;
            arrange: (made: Site, doorway: Entity) => Promise<Entity>;
            refusal: string;
            detail?: string;
        }[] = [
            {
                name: "a doorway that has its door",
                arrange: async (made, doorway) =>
                    (await fitDoorAs(made, doorway)).door!,
                refusal: BuildRefusal.Occupied,
                detail: DoorRefusalLine.HasDoor,
            },
            {
                name: "another home's doorway",
                arrange: async (made, doorway) => {
                    setTestGroup(made.world, made.lantern, {
                        leader: "other",
                        members: ["other"],
                    });
                    return doorway;
                },
                refusal: BuildRefusal.NotAllowed,
                detail: DoorRefusalLine.NotMember,
            },
            {
                name: "a doorway out of reach",
                arrange: async (made, doorway) => {
                    teleport(requireAuthority(made.world), made.character, {
                        position: { x: site.x, y: groundY, z: site.z - 25 },
                    });
                    return doorway;
                },
                refusal: Refusal.OutOfRange,
            },
            {
                name: "a wall",
                arrange: (made) =>
                    mustPlace(made, HomePiece.Wall, west.cell, {
                        quarterTurns: west.quarterTurns,
                    }),
                refusal: BuildRefusal.Invalid,
                detail: DoorRefusalLine.Fits,
            },
        ];
        for (const { name, arrange, refusal, detail } of cases)
            it(`refuses a door into ${name}`, async ({ createTestWorld }) => {
                const made = makeSite(createTestWorld, { level: 3 });
                const doorway = await standDoorway(made);
                const target = await arrange(made, doorway);
                const wood = countItem(made.character, Material.Wood);

                const { answer, door } = await fitDoorAs(made, target);

                expect(door).toBeNull();
                expect(answer).toMatchObject({
                    status: CommandStatus.Refused,
                    reason: refusal,
                    ...(detail !== undefined && { detail }),
                });
                expect(target.isAlive()).toBe(true);
                expect(countItem(made.character, Material.Wood)).toBe(wood);
            });
    });

    it("refuses a door before the group reaches its level, and a short bag", async ({
        createTestWorld,
    }) => {
        const low = makeSite(createTestWorld, { level: 1 });
        const early = await standDoorway(low);
        expect((await fitDoorAs(low, early)).answer).toMatchObject({
            status: CommandStatus.Refused,
            reason: BuildRefusal.Invalid,
        });
        const poor = makeSite(createTestWorld, {
            level: 3,
            materials: { [Material.Wood]: 0 },
        });
        mustStand(poor, HomePiece.Floor, blockCell(0, 0));
        const doorway = mustStand(poor, HomePiece.Doorway, south.cell, {
            quarterTurns: south.quarterTurns,
        });
        expect((await fitDoorAs(poor, doorway)).answer).toMatchObject({
            status: CommandStatus.Refused,
            reason: Refusal.NoResource,
        });
        expect(doorway.isAlive()).toBe(true);
    });

    it("refuses a take-out of a piece that is no door", async ({
        createTestWorld,
    }) => {
        const made = makeSite(createTestWorld, { level: 3 });
        const doorway = await standDoorway(made);
        expect((await takeOutAs(made, doorway)).answer).toMatchObject({
            status: CommandStatus.Refused,
            reason: BuildRefusal.Invalid,
            detail: TakeDownRefusalLine.NotAPiece,
        });
        expect(doorway.isAlive()).toBe(true);
    });
});

describe("the aim at a doorway", () => {
    const line = {
        from: { x: 0, y: 1.6, z: 0 },
        direction: { x: 0, y: 0, z: 1 },
        maxDistance: 40,
    };
    const cases: readonly {
        name: string;
        points: { x: number; y: number; z: number; key: string }[];
        expected: string | null;
    }[] = [
        {
            name: "the opening the line passes through",
            points: [{ x: 0, y: 1.6, z: 6, key: "through" }],
            expected: "through",
        },
        {
            name: "the first of two along the line",
            points: [
                { x: 0.2, y: 1.6, z: 9, key: "second" },
                { x: 0.8, y: 1.6, z: 6, key: "first" },
            ],
            expected: "first",
        },
        {
            name: "none behind the aim",
            points: [{ x: 0, y: 1.6, z: -3, key: "behind" }],
            expected: null,
        },
        {
            name: "none too far off the line",
            points: [{ x: 1.5, y: 1.6, z: 6, key: "wide" }],
            expected: null,
        },
        {
            name: "none past the aim's reach",
            points: [{ x: 0, y: 1.6, z: 41, key: "far" }],
            expected: null,
        },
    ];
    for (const { name, points, expected } of cases)
        it(`finds ${name}`, () => {
            expect(findNearestOnAim(line, points)?.key ?? null).toBe(expected);
        });
});

describe("the aim at a doorway past what it meets", () => {
    const line = {
        from: { x: 0, y: 1.6, z: 0 },
        direction: { x: 0, y: 0, z: 1 },
        maxDistance: 40,
    };
    /** An opening `z` metres down the line, `x` off it. */
    const at = (
        key: string,
        z: number,
        { x = 0, isInReach = true, isHit = false } = {},
    ) => ({ x, y: 1.6, z, isInReach, isHit, key });
    /** What the ray met first, `distance` metres down the line. */
    const met = (distance: number, isGround = false) => ({
        distance,
        isGround,
    });
    const cases: readonly {
        name: string;
        hit: ReturnType<typeof met> | null;
        points: ReturnType<typeof at>[];
        expected: string | null;
    }[] = [
        {
            name: "none behind a wall the ray meets first",
            hit: met(3),
            points: [at("behind", 6)],
            expected: null,
        },
        {
            name: "none just past something else the ray meets",
            hit: met(5.2),
            points: [at("hidden", 6)],
            expected: null,
        },
        {
            name: "none a hand's width past a prop the ray meets",
            hit: met(5.85),
            points: [at("propped", 6)],
            expected: null,
        },
        {
            name: "the doorway at the foot of the floor the ray meets",
            hit: met(5.85, true),
            points: [at("foot", 6)],
            expected: "foot",
        },
        {
            name: "the doorway whose own frame the ray meets",
            hit: met(5.2),
            points: [at("frame", 6, { isHit: true })],
            expected: "frame",
        },
        {
            name: "the near of two lined-up openings, through the near one",
            hit: null,
            points: [at("far", 8, { x: 0.1 }), at("near", 4, { x: 0.3 })],
            expected: "near",
        },
        {
            name: "one in reach over one nearer the line out of it",
            hit: null,
            points: [
                at("out", 7, { isInReach: false }),
                at("in", 3, { x: 0.7 }),
            ],
            expected: "in",
        },
        {
            name: "one out of reach where none is in it, which reads as far",
            hit: null,
            points: [at("out", 7, { isInReach: false })],
            expected: "out",
        },
    ];
    for (const { name, hit, points, expected } of cases)
        it(`finds ${name}`, () => {
            expect(findAimedOpening({ line, hit }, points)?.key ?? null).toBe(
                expected,
            );
        });

    it("finds a doorway past a floor's edge the ray meets, never past a roof", ({
        createTestWorld,
    }) => {
        const made = makeSite(createTestWorld, { level: 3 });
        const doorway = mustStand(made, HomePiece.Doorway, south.cell, {
            quarterTurns: south.quarterTurns,
        });
        const floor = mustStand(made, HomePiece.Floor, blockCell(0, 0));
        mustStand(made, HomePiece.Wall, west.cell, {
            quarterTurns: west.quarterTurns,
        });
        const roof = mustStand(
            made,
            HomePiece.Roof,
            blockCell(0, 0, storeyLevels),
        );
        const [x, y, z] = readPieceCentre(readPlacedFromEntity(doorway)!);
        const feet = { x, y, z: z - 6 };
        const line = {
            from: { x, y: y + 1.1, z: z - 6 },
            direction: { x: 0, y: 0, z: 1 },
            maxDistance: 40,
        };
        const aimPast = (entity: Entity) =>
            findAimedDoorway(made.world, {
                line,
                feet,
                hit: { distance: 5.85, entity, isTerrain: false },
            });
        expect(aimPast(floor)).toBe(doorway);
        expect(aimPast(roof)).toBeNull();
    });

    it("finds a doorway at the far end of the hammer's reach, whichever side", ({
        createTestWorld,
    }) => {
        const made = makeSite(createTestWorld, { level: 3 });
        const doorway = mustStand(made, HomePiece.Doorway, south.cell, {
            quarterTurns: south.quarterTurns,
        });
        const placed = readPlacedFromEntity(doorway)!;
        const [x, y, z] = readPieceCentre(placed);
        const middle = { x, y: y + 1.1, z };
        const along = hammerReach - 0.6;
        const across = 2.5;
        for (const [dx, dz] of [
            [along, across],
            [-along, across],
            [along, -across],
            [-along, -across],
            [across, along],
            [across, -along],
            [-across, along],
            [-across, -along],
        ]) {
            const feet = { x: x + dx, y, z: z + dz };
            const from = { x: feet.x, y: feet.y + 1.6, z: feet.z };
            const length = Math.hypot(
                middle.x - from.x,
                middle.y - from.y,
                middle.z - from.z,
            );
            const direction = {
                x: (middle.x - from.x) / length,
                y: (middle.y - from.y) / length,
                z: (middle.z - from.z) / length,
            };
            expect([
                dx,
                dz,
                findAimedDoorway(made.world, {
                    line: { from, direction, maxDistance: 40 },
                    feet,
                    hit: null,
                }) === doorway,
            ]).toEqual([dx, dz, true]);
        }
    });
});

describe("the wheel's door", () => {
    it("costs the door's share and says where a door goes", () => {
        expect(readOfferCost(HomePiece.Door, Facing.Blackwood)).toEqual(
            doorShare,
        );
        expect(readPieceHint(HomePiece.Door)).toBe(DoorRefusalLine.Fits);
        expect(readPieceHint(HomePiece.Wall)).toBeNull();
    });
});
