// @vitest-environment node
import assert from "node:assert/strict";
import { expect, vi } from "vitest";
import * as core from "@spawnite/engine/core";
import * as buildingKit from "@spawnite/engine/building";
import { Vector3 } from "three";
import * as allowance from "../../src/home/allowance";
import * as structure from "../../src/home/structure";
import * as wakeClearance from "../../src/home/wakeClearance";
import * as dormant from "../../src/home/dormant";
import * as wake from "../../src/home/wake";
import {
    BuildRefusal,
    demolishPiece,
    PieceTrait,
    readPieceCount,
} from "@spawnite/engine/building";
import {
    box,
    CommandStatus,
    definePlugin,
    definePrefab,
    defineSystem,
    destroy,
    findCommandResult,
    Phase,
    readPlayerId,
    readUnixSeconds,
    requireAuthority,
    sendPlayerInput,
    setTrait,
    spawn,
    teleport,
    TransformTrait,
    writeCommand,
    type AuthoritativeStep,
    type Entity,
} from "@spawnite/engine/core";
import { characters } from "@spawnite/engine/characters";
import {
    addPlayer,
    it,
    removePlayer,
    setUnixSeconds,
    spawnBareCharacter,
    runAuthoritativeSystemForTest,
} from "@spawnite/engine/testing";
import {
    HomeAllowanceTrait,
    HomeRoom,
    homePieceFloor,
    homePieceMost,
    judgeHomeRoom,
    readHomeCount,
    readValleyRoom,
    valleyPieceMost,
} from "../../src/home/allowance";
import {
    countSleepingPieces,
    DormantHomeTrait,
    dormantPieceRecordSchema,
    findDormantHome,
    foldPieces,
} from "../../src/home/dormant";
import { setDoorOpen } from "../../src/home/doors";
import { kilnRecipes, readKilnStacks } from "../../src/home/kiln";
import { homePieces } from "../../src/home/kit";
import { gableBoard } from "../../src/home/PieceViews";
import {
    levelMetres,
    readPieceCentre,
    readWallAnchor,
    type HomeCell,
    type PlacedPiece,
} from "../../src/home/layout";
import { Facing, HomePiece } from "../../src/home/pieces";
import {
    sleepGraceSeconds,
    sleepPiecesPerStep,
    sleepStartRoom,
    sleepStopRoom,
    wakeChecksPerStep,
    wakeFaultSeconds,
    wakePiecesPerStep,
    wakeReadsPerStep,
} from "../../src/home/room";
import { readSleepRoom, sleepHomes, wakeHomes } from "../../src/home/sleep";
import {
    createGroundProbe,
    HomeRefusal,
    homeRefusalLines,
    readPlacedFromEntity,
} from "../../src/home/rules";
import { readSupports, Support } from "../../src/home/structure";
import {
    readShelter,
    readTableFacts,
    TableShelterTrait,
} from "../../src/home/tables";
import { readTableReadiness, TableRefusal } from "../../src/home/table";
import {
    HomeGoneTrait,
    HomeReturnTrait,
    KilnInput,
    kilnQueueLength,
    KilnTrait,
    ReturnWait,
    TableRecordTrait,
    TableWorkTrait,
} from "../../src/home/traits";
import { restoreTable } from "../../src/home/tableWork";
import { isHomeWaking } from "../../src/home/returning";
import { copyRoster, GroupRosterTrait } from "../../src/group/group";
import { groups } from "../../src/group/groups.plugin";
import { foundGroup, inviteToGroup } from "../../src/group/membership";
import { spawnLantern } from "../../src/lantern/lanterns.plugin";
import { LanternPieceTrait, listLanternPieces } from "../../src/lantern/save";
import { readTestGroup, spawnTestLantern } from "../group/fixtures";
import {
    at,
    baseLevel,
    blockCell,
    groundY,
    makeSite,
    mustPlace,
    mustPlaceSaved,
    mustStand,
    placeAs,
    shapeGround,
    site,
    start,
    type Site,
} from "./site";

//  The home that sleeps in a world: when the valley runs short of room,
//  the longest-absent homes fold into their records, a batch a step, until
//  the room is back at the stop mark; when a member returns, the home
//  stands again, its first pieces whatever the room and the rest as room
//  frees, while every home past its floor waits.

/** The cell of the `index`th torch of the home in `patch`: 15 by 10 cells
 *  a home, five homes a row, on the flat ground west and south of the
 *  site, clear of Ada's home and every member's seat. */
function readHomeCell(patch: number, index: number): HomeCell {
    return [
        26 + (patch % 5) * 16 + (index % 15),
        baseLevel,
        26 + Math.floor(patch / 5) * 11 + Math.floor(index / 15),
    ];
}

/** Stands a full home of torches linked to `lantern` in its own patch of
 *  the site's flat ground, as a world's record brings a home back. */
function standHome(made: Site, lantern: Entity, patch: number) {
    const writer = requireAuthority(made.world);
    for (let index = 0; index < homePieceMost; index++) {
        const [x, y, z] = readHomeCell(patch, index);
        spawn(writer, {
            position: readPieceCentre({
                piece: HomePiece.Torch,
                cell: [x, y, z],
                quarterTurns: 0,
            }),
            traits: [
                PieceTrait({
                    piece: HomePiece.Torch,
                    x,
                    y,
                    z,
                    quarterTurns: 0,
                    variant: "",
                    placedBy: "",
                    isStored: false,
                    storedBy: "",
                }),
                LanternPieceTrait({ lantern }),
            ],
        });
    }
}

/** Steps that see a whole sleep pass through, a small batch a step. */
const passSteps = 180;

/** `count` full homes, each of one member, `p0` and on, who left an hour
 *  and `index` minutes ago: the last is the longest absent. */
function makeAbsentHomes(made: Site, count: number) {
    return Array.from({ length: count }, (_, index) => {
        const lantern = spawnTestLantern(made.world, {
            position: [site.x - 60 - index * 4, groundY, site.z],
            level: 12,
            emptyAtSeconds: start + 86_400,
            planter: `p${index}`,
        });
        const group = readTestGroup(lantern);
        setTrait(requireAuthority(made.world), group, GroupRosterTrait, {
            ...copyRoster(group.get(GroupRosterTrait)!),
            disconnectAtSeconds: start - 3_600 - index * 60,
        });
        standHome(made, lantern, index);
        return lantern;
    });
}

/** Seats the member of the `index`th absent home again. */
function seatMember(made: Site, index: number) {
    const character = spawnBareCharacter(made.world, {
        position: { x: site.x - 60 - index * 4, y: groundY, z: site.z - 7 },
        facing: 0,
        health: { current: 100, maximum: 100 },
    });
    return addPlayer(made.world, { name: `p${index}`, controlled: character });
}

/** A valley of twenty absent full homes beside Ada's, 600 pieces of room
 *  under its reserve: a little under the start mark. */
function makeCrowdedValley(made: Site) {
    const homes = makeAbsentHomes(made, 20);
    expect(readSleepRoom(readValleyRoom(made.world))).toBeLessThan(
        sleepStartRoom,
    );
    return homes;
}

it("folds the longest-absent homes a batch a step while the room is short, and stops at the stop mark", ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    const homes = makeCrowdedValley(made);
    const total = readPieceCount(made.world);
    made.step();
    expect(countSleepingPieces(made.world)).toBe(sleepPiecesPerStep);
    for (let step = 0; step < passSteps; step++) made.step();
    const room = readSleepRoom(readValleyRoom(made.world));
    expect(room).toBeGreaterThanOrEqual(sleepStopRoom);
    expect(room).toBeLessThan(sleepStopRoom + sleepPiecesPerStep);
    //  The seven longest absent sleep, the last of them in part.
    const asleep = homes.map(
        (home) => homePieceMost - readHomeCount(made.world, home),
    );
    expect(asleep.slice(14)).toEqual([150, 150, 150, 150, 150, 150]);
    expect(asleep[13]).toBeGreaterThan(0);
    expect(asleep[13]).toBeLessThan(homePieceMost);
    expect(asleep.slice(0, 13).every((each) => each === 0)).toBe(true);
    //  What sleeps counts nowhere and stands nowhere.
    const sleeping = countSleepingPieces(made.world);
    expect(readPieceCount(made.world)).toBe(total - sleeping);
    expect(listLanternPieces(made.world, homes[19])).toEqual([]);
    expect(findDormantHome(made.world, homes[12])).toBeNull();
});

it("never sleeps a home inside its grace or with a member in the world", ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    const homes = makeCrowdedValley(made);
    //  Every member back but one, who left inside the grace.
    homes.forEach((_, index) => index < 19 && seatMember(made, index));
    const group = readTestGroup(homes[19]);
    setTrait(requireAuthority(made.world), group, GroupRosterTrait, {
        ...copyRoster(group.get(GroupRosterTrait)!),
        disconnectAtSeconds: start - 60,
    });
    for (let step = 0; step < 5; step++) made.step();
    expect(countSleepingPieces(made.world)).toBe(0);
});

it("never sleeps a home the night bench plants while its bot is in the room, however long its roster says it was away", ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    const homes = makeCrowdedValley(made);
    //  The bench founds a group for its bot and plants its lantern, as
    //  `plantMissingHomes` does, and the built home on its place is linked
    //  to it, pieces no player placed.
    const bot = addPlayer(made.world, {
        name: "Bot 1",
        account: "bot-1",
        controlled: spawnBareCharacter(made.world, {
            position: { x: site.x - 60 - 20 * 4, y: groundY, z: site.z - 7 },
            facing: 0,
            health: { current: 100, maximum: 100 },
        }),
    });
    let benchHome: Entity | undefined;
    runAuthoritativeSystemForTest(made, (system) => {
        const group = foundGroup(
            system,
            { player: readPlayerId(bot), name: "Bot 1" },
            start,
        );
        //  A roster stamp older than every absent home's, so the home
        //  would sleep first were the bot not counted in the room.
        setTrait(system, group, GroupRosterTrait, {
            ...copyRoster(group.get(GroupRosterTrait)!),
            disconnectAtSeconds: start - 86_400,
        });
        benchHome = spawnLantern(system, {
            group,
            planter: readPlayerId(bot),
            position: [site.x - 60 - 20 * 4, groundY, site.z],
            nowSeconds: start,
        });
    });
    assert(benchHome);
    standHome(made, benchHome, 20);
    expect(readSleepRoom(readValleyRoom(made.world))).toBeLessThan(
        sleepStartRoom,
    );
    for (let step = 0; step < passSteps; step++) made.step();
    //  The pass ran: the longest-absent player's home sleeps.
    expect(findDormantHome(made.world, homes[19])).not.toBeNull();
    expect(findDormantHome(made.world, benchHome)).toBeNull();
    expect(readHomeCount(made.world, benchHome)).toBe(homePieceMost);
});

it("stands a returning home whole while the valley has room, and holds every home past its floor meanwhile", ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    const homes = makeCrowdedValley(made);
    for (let step = 0; step < passSteps; step++) made.step();
    const asleep = countSleepingPieces(made.world);
    seatMember(made, 19);
    made.step();
    expect(countSleepingPieces(made.world)).toBe(asleep - wakePiecesPerStep);
    //  While it stands, a home past its floor reads that it is returning.
    expect(judgeHomeRoom(homePieceFloor, readValleyRoom(made.world))).toBe(
        HomeRoom.Returning,
    );
    for (let step = 0; step < 30; step++) made.step();
    expect(readHomeCount(made.world, homes[19])).toBe(homePieceMost);
    expect(findDormantHome(made.world, homes[19])).toBeNull();
    expect(judgeHomeRoom(homePieceFloor, readValleyRoom(made.world))).not.toBe(
        HomeRoom.Returning,
    );
});

it("stops a wake when its member leaves, and keeps what stands and what sleeps", ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    const homes = makeCrowdedValley(made);
    for (let step = 0; step < passSteps; step++) made.step();
    const asleep = countSleepingPieces(made.world);
    const player = seatMember(made, 19);
    made.step();
    const standing = readHomeCount(made.world, homes[19]);
    removePlayer(made.world, player);
    for (let step = 0; step < 5; step++) made.step();
    expect(readHomeCount(made.world, homes[19])).toBe(standing);
    expect(countSleepingPieces(made.world)).toBe(asleep - wakePiecesPerStep);
    //  Nothing waits to stand, so no home past its floor is held.
    expect(judgeHomeRoom(homePieceFloor, readValleyRoom(made.world))).not.toBe(
        HomeRoom.Returning,
    );
});

it("leaves a piece a character stands in asleep, with the rest of its home standing, until the character steps out", ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    const homes = makeCrowdedValley(made);
    for (let step = 0; step < passSteps; step++) made.step();
    //  The first torch of the longest-absent home, at its cell's middle.
    const [x, y, z] = readPieceCentre({
        piece: HomePiece.Torch,
        cell: readHomeCell(19, 0),
        quarterTurns: 0,
    });
    const body = spawnBareCharacter(made.world, {
        position: { x, y, z },
        facing: 0,
        health: { current: 100, maximum: 100 },
    });
    seatMember(made, 19);
    for (let step = 0; step < 30; step++) made.step();
    expect(readHomeCount(made.world, homes[19])).toBe(homePieceMost - 1);
    expect(findDormantHome(made.world, homes[19])).not.toBeNull();
    //  Waiting on a body holds no other home.
    expect(judgeHomeRoom(homePieceFloor, readValleyRoom(made.world))).not.toBe(
        HomeRoom.Returning,
    );
    teleport(requireAuthority(made.world), body, {
        position: { x: x + 20, y, z },
    });
    for (let step = 0; step < 3; step++) made.step();
    expect(readHomeCount(made.world, homes[19])).toBe(homePieceMost);
    expect(findDormantHome(made.world, homes[19])).toBeNull();
});

/** Stands `count` pieces of no home far from every lantern, the `from`th
 *  on, as other homes' building fills the valley. Answers them. */
function fillValley(made: Site, count: number, from = 0) {
    const writer = requireAuthority(made.world);
    return Array.from({ length: count }, (_, at) => from + at).map((index) =>
        spawn(writer, {
            position: [0, 0, 0],
            traits: [
                PieceTrait({
                    piece: HomePiece.Torch,
                    x: 120 + (index % 40),
                    y: baseLevel,
                    z: 120 + Math.floor(index / 40),
                    quarterTurns: 0,
                    variant: "",
                    placedBy: "",
                    isStored: false,
                    storedBy: "",
                }),
            ],
        }),
    );
}

/** The crowded valley with every home asleep that will sleep, the
 *  members of the rest back, and the valley filled to `room` pieces of
 *  room past its reserve, so no home is left to sleep for more. */
function makeFullValley(made: Site, room = 85) {
    const homes = makeCrowdedValley(made);
    for (let step = 0; step < passSteps; step++) made.step();
    homes.forEach((_, index) => index < 13 && seatMember(made, index));
    for (let step = 0; step < 5; step++) made.step();
    const readRoom = () => readSleepRoom(readValleyRoom(made.world));
    //  The first fill opens a pass, which folds what still stands of the
    //  homes left absent; the second leaves 85 of room and none to fold.
    const filler = fillValley(made, readRoom() - room);
    for (let step = 0; step < passSteps; step++) made.step();
    filler.push(...fillValley(made, readRoom() - room, filler.length));
    for (let step = 0; step < passSteps; step++) made.step();
    expect(readRoom()).toBe(room);
    return { homes, filler };
}

it("stands a returning home's first 40 and what the room holds past them, holds neither its bell nor the other homes while the rest waits for room, and stands the rest as room frees", ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    const { homes, filler } = makeFullValley(made);
    seatMember(made, 19);
    for (let step = 0; step < 30; step++) made.step();
    expect(readHomeCount(made.world, homes[19])).toBe(homePieceFloor + 85);
    //  Every other home's member could stay, so the room may never free:
    //  the bell rings, and the other homes read the full valley.
    expect(homes[19].get(HomeReturnTrait)?.reason).toBe(ReturnWait.Room);
    expect(isHomeWaking(made.world, homes[19])).toBe(false);
    expect(judgeHomeRoom(homePieceFloor, readValleyRoom(made.world))).not.toBe(
        HomeRoom.Returning,
    );
    //  Three slots free, fewer than a batch: the home stands three, and
    //  its bell still rings in that step.
    const writer = requireAuthority(made.world);
    for (const piece of filler.slice(0, 3)) destroy(writer, piece);
    made.step();
    expect(readHomeCount(made.world, homes[19])).toBe(homePieceFloor + 88);
    expect(isHomeWaking(made.world, homes[19])).toBe(false);
    //  Room frees as other homes come down, and the rest stands.
    for (const piece of filler.slice(3, 43)) destroy(writer, piece);
    for (let step = 0; step < 5; step++) made.step();
    expect(readHomeCount(made.world, homes[19])).toBe(homePieceMost);
    expect(findDormantHome(made.world, homes[19])).toBeNull();
    expect(judgeHomeRoom(homePieceFloor, readValleyRoom(made.world))).not.toBe(
        HomeRoom.Returning,
    );
});

it("rings a returned home's bell in the step its batch takes the last of the room", ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    const room = 10 * wakePiecesPerStep;
    const { homes } = makeFullValley(made, room);
    seatMember(made, 19);
    for (
        let step = 0;
        step < 30 &&
        readHomeCount(made.world, homes[19]) < homePieceFloor + room;
        step++
    )
        made.step();
    //  The batch that stood the last of the room leaves no room for the
    //  rest, which waits for it past the floor, and the bell rings.
    expect(readHomeCount(made.world, homes[19])).toBe(homePieceFloor + room);
    expect(homes[19].get(HomeReturnTrait)?.reason).toBe(ReturnWait.Room);
    expect(isHomeWaking(made.world, homes[19])).toBe(false);
});

it("loses and doubles no piece over ten turns of members leaving and returning past the grace", ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    const homes = makeCrowdedValley(made);
    const total = readPieceCount(made.world);
    /** Each home's pieces, standing and asleep, which never change. */
    const expectWhole = () => {
        expect(
            readPieceCount(made.world) + countSleepingPieces(made.world),
        ).toBe(total);
        for (const home of homes) {
            const record = findDormantHome(made.world, home);
            const asleep = record?.get(DormantHomeTrait)?.pieces.length ?? 0;
            expect(readHomeCount(made.world, home) + asleep).toBe(
                homePieceMost,
            );
        }
    };
    let now = start;
    for (let turn = 0; turn < 10; turn++) {
        for (let step = 0; step < 45; step++) made.step();
        expectWhole();
        //  A sleeping home's member returns, stays until it stands, and
        //  leaves again; 16 minutes on, past the grace, it may sleep again.
        const index = 19 - (turn % 7);
        const player = seatMember(made, index);
        for (let step = 0; step < 25; step++) made.step();
        expectWhole();
        expect(findDormantHome(made.world, homes[index])).toBeNull();
        removePlayer(made.world, player);
        const group = readTestGroup(homes[index]);
        setTrait(requireAuthority(made.world), group, GroupRosterTrait, {
            ...copyRoster(group.get(GroupRosterTrait)!),
            disconnectAtSeconds: now,
        });
        now += 16 * 60;
        setUnixSeconds(made.world, now);
    }
    expectWhole();
});

it("shares the last room between two homes returning in one step, each standing its first 40", ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    const { homes } = makeFullValley(made);
    seatMember(made, 18);
    seatMember(made, 19);
    for (let step = 0; step < 40; step++) made.step();
    const stood = [18, 19].map((index) =>
        readHomeCount(made.world, homes[index]),
    );
    expect(stood.every((count) => count >= homePieceFloor)).toBe(true);
    expect(stood[0] + stood[1]).toBe(2 * homePieceFloor + 85);
    expect(readSleepRoom(readValleyRoom(made.world))).toBe(0);
});

it("holds every home past its floor while each absent home is inside its grace, never a home's first 40, and frees room once the grace passes", ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    const homes = makeAbsentHomes(made, 20);
    //  Every member left a minute ago, inside the grace.
    for (const home of homes) {
        const group = readTestGroup(home);
        setTrait(requireAuthority(made.world), group, GroupRosterTrait, {
            ...copyRoster(group.get(GroupRosterTrait)!),
            disconnectAtSeconds: start - 60,
        });
    }
    made.step();
    const readRoom = () => readSleepRoom(readValleyRoom(made.world));
    fillValley(made, readRoom() + 50);
    for (let step = 0; step < 5; step++) made.step();
    expect(countSleepingPieces(made.world)).toBe(0);
    expect(readRoom()).toBe(-50);
    //  Ada's home has no piece: its first 40 come from the reserve.
    expect(judgeHomeRoom(0, readValleyRoom(made.world))).toBe(HomeRoom.Open);
    expect(judgeHomeRoom(homePieceFloor, readValleyRoom(made.world))).toBe(
        HomeRoom.NearlyFull,
    );
    setUnixSeconds(made.world, start + sleepGraceSeconds);
    for (let step = 0; step < passSteps; step++) made.step();
    expect(readRoom()).toBeGreaterThanOrEqual(sleepStopRoom);
    expect(judgeHomeRoom(homePieceFloor, readValleyRoom(made.world))).toBe(
        HomeRoom.Open,
    );
});

/** The crafting table of the site's home, or undefined where none stands. */
function findTable(made: Site) {
    return made.world
        .query(PieceTrait)
        .find(
            (entity) =>
                entity.get(PieceTrait)?.piece === HomePiece.CraftingTable,
        );
}

/** Spawns `piece` at `placed`'s cell as the building kit places it,
 *  linked to the site's lantern, in `system`. */
function spawnPiece(
    made: Site,
    placed: PlacedPiece,
    writer = requireAuthority(made.world),
) {
    const [x, y, z] = placed.cell;
    return spawn(writer, homePieces[placed.piece], {
        position: readPieceCentre(placed),
        rotation: [0, (placed.quarterTurns * Math.PI) / 2, 0],
        traits: [
            PieceTrait({
                piece: placed.piece,
                x,
                y,
                z,
                quarterTurns: placed.quarterTurns,
                variant: Facing.Wood,
                placedBy: "ada",
                isStored: false,
                storedBy: "",
            }),
            LanternPieceTrait({ lantern: made.lantern }),
        ],
    });
}

it("derives a crafting table's shelter anew when it stands again under its home's roof", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 2 });
    //  A roof over the table, which stays standing.
    spawnPiece(made, {
        piece: HomePiece.GableRoof,
        cell: at(74, 6, 72),
        quarterTurns: 0,
    });
    made.step();
    const table = await mustPlace(made, HomePiece.CraftingTable, at(75, 0, 72));
    made.step();
    expect(table.get(TableShelterTrait)?.shelter).toBe("");
    runAuthoritativeSystemForTest(made, (system) => {
        foldPieces(system, made.world, made.lantern, [table], start);
    });
    expect(findTable(made)).toBeUndefined();
    //  Ada is in the world, so the table stands again, and its shelter,
    //  never saved, is read again from the roof over it.
    for (let step = 0; step < 4; step++) made.step();
    expect(findDormantHome(made.world, made.lantern)).toBeNull();
    const stood = findTable(made);
    expect(stood).not.toBe(table);
    expect(stood?.get(TableShelterTrait)?.shelter).toBe("");
});

it("shows the new piece count in the step a piece wakes", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    const torch = await mustPlace(made, HomePiece.Torch, at(77, 0, 73));
    foldPieces(
        requireAuthority(made.world),
        made.world,
        made.lantern,
        [torch],
        start,
    );
    expect(readHomeCount(made.world, made.lantern)).toBe(0);

    made.step();

    expect(readHomeCount(made.world, made.lantern)).toBe(1);
    expect(made.player.get(HomeAllowanceTrait)?.placed).toBe(1);
});

it("keeps a piece asleep while the member's own piece holds its cell, says so on the lantern, and stands it once that piece is taken down", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
    const cell = at(76, 0, 73);
    const torch = await mustPlace(made, HomePiece.Torch, cell);
    let mine: Entity | null = null;
    runAuthoritativeSystemForTest(made, (system) => {
        foldPieces(system, made.world, made.lantern, [torch], start);
        mine = spawnPiece(
            made,
            { piece: HomePiece.Torch, cell, quarterTurns: 0 },
            system,
        );
    });
    for (let step = 0; step < 3; step++) made.step();
    expect(countSleepingPieces(made.world)).toBe(1);
    expect(made.lantern.get(HomeReturnTrait)).toEqual({
        waiting: 1,
        reason: ReturnWait.InTheWay,
    });
    runAuthoritativeSystemForTest(made, (system) =>
        demolishPiece(system, mine!),
    );
    for (let step = 0; step < 3; step++) made.step();
    expect(findDormantHome(made.world, made.lantern)).toBeNull();
    expect(made.lantern.has(HomeReturnTrait)).toBe(false);
    expect(info).toHaveBeenCalledWith(
        expect.stringMatching(/pieces waited: 1 for a body or a piece/),
    );
    info.mockRestore();
});

it("keeps a roof and the torch on it asleep while the wall under it is down, and stands both once the wall is back", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    await mustPlace(made, HomePiece.Floor, blockCell(0, 0));
    const west = readWallAnchor(2, false, 76, 74, baseLevel);
    const wall = await mustPlace(made, HomePiece.Wall, west.cell, {
        quarterTurns: west.quarterTurns,
    });
    const roof = await mustPlace(made, HomePiece.Floor, blockCell(0, 0, 6));
    const torch = await mustPlace(made, HomePiece.Torch, at(77, 6, 75));
    runAuthoritativeSystemForTest(made, (system) => {
        foldPieces(system, made.world, made.lantern, [roof, torch], start);
        demolishPiece(system, wall);
    });
    for (let step = 0; step < 3; step++) made.step();
    expect(countSleepingPieces(made.world)).toBe(2);
    expect(made.lantern.get(HomeReturnTrait)).toEqual({
        waiting: 2,
        reason: ReturnWait.Unheld,
    });
    await mustPlace(made, HomePiece.Wall, west.cell, {
        quarterTurns: west.quarterTurns,
    });
    for (let step = 0; step < 3; step++) made.step();
    expect(findDormantHome(made.world, made.lantern)).toBeNull();
    expect(readHomeCount(made.world, made.lantern)).toBe(4);
});

it("wakes at most the last free slot even below a home's floor", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    const pieces = [
        await mustPlace(made, HomePiece.Torch, at(76, 0, 73)),
        await mustPlace(made, HomePiece.Torch, at(77, 0, 73)),
    ];
    runAuthoritativeSystemForTest(made, (system) => {
        foldPieces(system, made.world, made.lantern, pieces, start);
        fillValley(made, valleyPieceMost - 1);
    });
    made.step();
    expect(readPieceCount(made.world)).toBe(valleyPieceMost);
    expect(readHomeCount(made.world, made.lantern)).toBe(1);
    expect(countSleepingPieces(made.world)).toBe(1);
    expect(made.lantern.get(HomeReturnTrait)).toEqual({
        waiting: 1,
        reason: ReturnWait.Room,
    });
    expect(isHomeWaking(made.world, made.lantern)).toBe(true);
    made.step();
    expect(readPieceCount(made.world)).toBe(valleyPieceMost);
    expect(countSleepingPieces(made.world)).toBe(1);
});

it("leaves a whole unreadable home asleep while a readable neighbour wakes", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    const first = await mustPlace(made, HomePiece.Torch, at(76, 0, 73));
    const second = await mustPlace(made, HomePiece.Torch, at(77, 0, 73));
    const [neighbour] = makeAbsentHomes(made, 1);
    const report = vi
        .spyOn(console, "error")
        .mockImplementation(() => undefined);
    const unreadable = runAuthoritativeSystemForTest(made, (system) => {
        const held = foldPieces(
            system,
            made.world,
            made.lantern,
            [first, second],
            start,
        );
        const saved = held.get(DormantHomeTrait)!;
        setTrait(system, held, DormantHomeTrait, {
            ...saved,
            waits: [...saved.waits],
            pieces: [
                saved.pieces[0],
                {
                    ...saved.pieces[1],
                    parts: {
                        ...saved.pieces[1].parts,
                        pieces: {
                            ...saved.pieces[1].parts.pieces,
                            version: 999,
                        },
                    },
                },
            ],
        });
        foldPieces(
            system,
            made.world,
            neighbour,
            [listLanternPieces(made.world, neighbour)[0]],
            start,
        );
        return held;
    });
    const before = JSON.stringify(unreadable.get(DormantHomeTrait));
    seatMember(made, 0);
    for (let step = 0; step < 3; step++) made.step();
    expect(JSON.stringify(unreadable.get(DormantHomeTrait))).toBe(before);
    expect(readHomeCount(made.world, made.lantern)).toBe(0);
    expect(findDormantHome(made.world, neighbour)).toBeNull();
    expect(readHomeCount(made.world, neighbour)).toBe(homePieceMost);
    expect(made.lantern.get(HomeReturnTrait)).toEqual({
        waiting: 2,
        reason: "unreadable",
    });
    expect(
        report.mock.calls.filter(([message]) =>
            String(message).includes("unreadable:"),
        ),
    ).toHaveLength(1);
    report.mockRestore();
});

it.for([
    {
        name: "zero collider scale",
        edit: (pose: readonly number[]) =>
            pose.map((value, index) => (index === 7 ? 0 : value)),
    },
    {
        name: "wrong slot",
        edit: (pose: readonly number[]) =>
            pose.map((value, index) => (index === 0 ? value + 2 : value)),
    },
])(
    "keeps a $name pose asleep while a readable neighbour wakes",
    async ({ edit }, { createTestWorld }) => {
        const made = makeSite(createTestWorld);
        const first = await mustPlace(made, HomePiece.Torch, at(76, 0, 73));
        const second = await mustPlace(made, HomePiece.Torch, at(77, 0, 73));
        const [neighbour] = makeAbsentHomes(made, 1);
        const owner = runAuthoritativeSystemForTest(made, (step) => {
            const record = foldPieces(
                step,
                made.world,
                made.lantern,
                [first, second],
                start,
            );
            const saved = record.get(DormantHomeTrait);
            if (!saved) throw new Error("The fold created no sleeping record");
            setTrait(step, record, DormantHomeTrait, {
                ...saved,
                waits: [...saved.waits],
                pieces: [
                    saved.pieces[0],
                    { ...saved.pieces[1], pose: edit(saved.pieces[1].pose) },
                ],
            });
            foldPieces(
                step,
                made.world,
                neighbour,
                [listLanternPieces(made.world, neighbour)[0]],
                start,
            );
            return record;
        });
        seatMember(made, 0);
        const before = JSON.stringify(owner.get(DormantHomeTrait));
        for (let tick = 0; tick < 3; tick++) made.step();

        expect(JSON.stringify(owner.get(DormantHomeTrait))).toBe(before);
        expect(made.lantern.get(HomeReturnTrait)).toEqual({
            waiting: 2,
            reason: ReturnWait.Unreadable,
        });
        expect(readHomeCount(made.world, made.lantern)).toBe(0);
        expect(findDormantHome(made.world, neighbour)).toBeNull();
    },
);

it("waits for a floor when the live support rule refuses a torch on a legacy roof", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    await mustPlace(made, HomePiece.Floor, blockCell(0, 0));
    const west = readWallAnchor(2, false, 76, 74, baseLevel);
    await mustPlace(made, HomePiece.Wall, west.cell, {
        quarterTurns: west.quarterTurns,
    });
    mustStand(made, HomePiece.Roof, blockCell(0, 0, 6));
    const torch = spawnPiece(made, {
        piece: HomePiece.Torch,
        cell: at(77, 6, 75),
        quarterTurns: 0,
    });
    runAuthoritativeSystemForTest(made, (system) => {
        foldPieces(system, made.world, made.lantern, [torch], start);
    });
    for (let tick = 0; tick < 3; tick++) made.step();
    expect(countSleepingPieces(made.world)).toBe(1);
    expect(made.lantern.get(HomeReturnTrait)?.reason).toBe(ReturnWait.Unheld);
    expect(readHomeCount(made.world, made.lantern)).toBe(3);
});

it("waits a sleeping large kiln while another large kiln stands in the home", ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    const first = spawnPiece(made, {
        piece: HomePiece.LargeKiln,
        cell: at(77, 0, 74),
        quarterTurns: 0,
    });
    made.step();
    const other = runAuthoritativeSystemForTest(made, (system) => {
        foldPieces(system, made.world, made.lantern, [first], start);
        return spawnPiece(
            made,
            {
                piece: HomePiece.LargeKiln,
                cell: at(80, 0, 74),
                quarterTurns: 0,
            },
            system,
        );
    });
    for (let tick = 0; tick < 3; tick++) made.step();
    expect(countSleepingPieces(made.world)).toBe(1);
    expect(readHomeCount(made.world, made.lantern)).toBe(1);
    runAuthoritativeSystemForTest(made, (system) =>
        demolishPiece(system, other),
    );
    for (let tick = 0; tick < 3; tick++) made.step();
    expect(countSleepingPieces(made.world)).toBe(0);
    expect(readHomeCount(made.world, made.lantern)).toBe(1);
});

it("leaves a supported standing subset when a member returns partway through a sleep", ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    const raw = (placed: PlacedPiece) => {
        const [x, y, z] = placed.cell;
        return spawn(requireAuthority(made.world), {
            position: readPieceCentre(placed),
            traits: [
                PieceTrait({
                    piece: placed.piece,
                    x,
                    y,
                    z,
                    quarterTurns: placed.quarterTurns,
                    variant: Facing.Wood,
                    placedBy: "ada",
                    isStored: false,
                    storedBy: "",
                }),
                LanternPieceTrait({ lantern: made.lantern }),
            ],
        });
    };
    const floor = raw({
        piece: HomePiece.Floor,
        cell: blockCell(0, 0),
        quarterTurns: 0,
    });
    const west = readWallAnchor(2, false, 76, 74, baseLevel);
    raw({
        piece: HomePiece.Wall,
        cell: west.cell,
        quarterTurns: west.quarterTurns,
    });
    // Same trait archetype, so the query encounters supports first.
    for (let index = 0; index < sleepPiecesPerStep; index++)
        raw({
            piece: HomePiece.Torch,
            cell: readHomeCell(0, index),
            quarterTurns: 0,
        });
    const roof = raw({
        piece: HomePiece.Floor,
        cell: blockCell(0, 0, 6),
        quarterTurns: 0,
    });
    raw({ piece: HomePiece.Torch, cell: at(77, 6, 75), quarterTurns: 0 });
    made.step();
    const firstBatch = listLanternPieces(made.world, made.lantern).slice(
        0,
        sleepPiecesPerStep,
    );
    expect(firstBatch).toContain(floor);
    expect(firstBatch).not.toContain(roof);
    const expected = readHomeCount(made.world, made.lantern);
    removePlayer(made.world, made.player);
    const group = readTestGroup(made.lantern);
    setTrait(requireAuthority(made.world), group, GroupRosterTrait, {
        ...copyRoster(group.get(GroupRosterTrait)!),
        disconnectAtSeconds: start - sleepGraceSeconds - 1,
        cleanExitAtSeconds: start - sleepGraceSeconds - 1,
    });
    fillValley(
        made,
        readSleepRoom(readValleyRoom(made.world)) - sleepStartRoom + 1,
    );
    made.step();
    expect(countSleepingPieces(made.world)).toBe(sleepPiecesPerStep);
    expect(floor.isAlive()).toBe(true);
    expect(roof.isAlive()).toBe(false);
    const remaining = listLanternPieces(made.world, made.lantern)
        .map(readPlacedFromEntity)
        .filter((placed) => placed !== null);
    expect(
        readSupports(remaining, createGroundProbe(made.world)),
    ).not.toContain(Support.None);
    expect(
        readHomeCount(made.world, made.lantern) +
            countSleepingPieces(made.world),
    ).toBe(expected);
});

it("logs two distinct pieces waiting at the same anchor", ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    const cell = at(78, 0, 74);
    const walls = [0, 1].map((quarterTurns) => ({
        piece: HomePiece.Wall,
        cell,
        quarterTurns,
    }));
    const stood = walls.map((placed) => spawnPiece(made, placed));
    made.step();
    const report = vi
        .spyOn(console, "info")
        .mockImplementation(() => undefined);
    const blockers = runAuthoritativeSystemForTest(made, (system) => {
        foldPieces(system, made.world, made.lantern, stood, start);
        return walls.map((placed) => spawnPiece(made, placed, system));
    });
    made.step();
    expect(countSleepingPieces(made.world)).toBe(2);
    runAuthoritativeSystemForTest(made, (system) =>
        demolishPiece(system, blockers[0]),
    );
    for (let tick = 0; tick < 3; tick++) made.step();
    expect(countSleepingPieces(made.world)).toBe(1);
    expect(
        findDormantHome(made.world, made.lantern)?.get(DormantHomeTrait)?.waits,
    ).toHaveLength(1);
    runAuthoritativeSystemForTest(made, (system) =>
        demolishPiece(system, blockers[1]),
    );
    for (let tick = 0; tick < 3; tick++) made.step();
    expect(countSleepingPieces(made.world)).toBe(0);
    expect(report).toHaveBeenCalledWith(
        expect.stringMatching(/pieces waited: 2 for a body or a piece/),
    );
    report.mockRestore();
});

it("does not read the reserve on an idle tick with ample room", ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    const readRoom = vi.spyOn(allowance, "readValleyRoom");
    runAuthoritativeSystemForTest(made, (system) => {
        readRoom.mockClear();
        sleepHomes(system);
        expect(readRoom).not.toHaveBeenCalled();
    });
    readRoom.mockRestore();
});

it("does not scan the standing pieces while every dormant home's members are away", ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    const [home] = makeAbsentHomes(made, 1);
    runAuthoritativeSystemForTest(made, (system) =>
        foldPieces(
            system,
            made.world,
            home,
            listLanternPieces(made.world, home),
            start,
        ),
    );
    const readEach = vi.spyOn(core, "readEach");
    runAuthoritativeSystemForTest(made, (system) => {
        readEach.mockClear();
        wakeHomes(system);
        const scans = readEach.mock.calls.filter(
            ([, query]) =>
                "parameters" in query &&
                Array.isArray(query.parameters) &&
                query.parameters.includes(PieceTrait) &&
                query.parameters.includes(LanternPieceTrait),
        );
        expect(scans).toHaveLength(0);
    });
    readEach.mockRestore();
});

it("says the home is full while its 150 standing pieces leave another asleep", ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    standHome(made, made.lantern, 0);
    made.step();
    const original = listLanternPieces(made.world, made.lantern)[0];
    const replacement = runAuthoritativeSystemForTest(made, (system) => {
        foldPieces(system, made.world, made.lantern, [original], start);
        return spawnPiece(
            made,
            {
                piece: HomePiece.Torch,
                cell: readHomeCell(1, 0),
                quarterTurns: 0,
            },
            system,
        );
    });
    made.step();
    expect(readHomeCount(made.world, made.lantern)).toBe(homePieceMost);
    expect(made.lantern.get(HomeReturnTrait)).toEqual({
        waiting: 1,
        reason: "home-full",
    });
    expect(isHomeWaking(made.world, made.lantern)).toBe(false);
    runAuthoritativeSystemForTest(made, (system) =>
        destroy(system, replacement),
    );
    made.step();
    expect(countSleepingPieces(made.world)).toBe(0);
});

it("does not resolve support while a returning home's world has no free slots", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    const piece = await mustPlace(made, HomePiece.Torch, at(76, 0, 73));
    runAuthoritativeSystemForTest(made, (system) => {
        foldPieces(system, made.world, made.lantern, [piece], start);
        fillValley(made, valleyPieceMost);
    });
    made.step();
    const support = vi.spyOn(structure, "readSupport");
    const reserve = vi.spyOn(allowance, "readValleyRoom");
    runAuthoritativeSystemForTest(made, (system) => {
        support.mockClear();
        reserve.mockClear();
        wakeHomes(system);
        expect(support.mock.calls.length).toBe(0);
        expect(reserve.mock.calls.length).toBe(0);
    });
    support.mockRestore();
    reserve.mockRestore();
    expect(made.lantern.get(HomeReturnTrait)).toEqual({
        waiting: 1,
        reason: ReturnWait.Room,
    });
});

for (const homesReturning of [1, 2, 10]) {
    it(`shares one wake budget fairly between ${homesReturning} returned homes`, ({
        createTestWorld,
    }) => {
        const made = makeSite(createTestWorld);
        const homes = makeAbsentHomes(made, homesReturning);
        runAuthoritativeSystemForTest(made, (system) => {
            for (const home of homes)
                foldPieces(
                    system,
                    made.world,
                    home,
                    listLanternPieces(made.world, home),
                    start,
                );
        });
        homes.forEach((_, index) => seatMember(made, index));
        const standing = () =>
            homes.map((home) => readHomeCount(made.world, home));
        const firstFloorSteps = Math.ceil(
            (homesReturning * homePieceFloor) / wakePiecesPerStep,
        );
        let count = 0;
        for (let tick = 0; tick < firstFloorSteps + homesReturning; tick++) {
            made.step();
            const placed = standing();
            const now = placed.reduce((sum, each) => sum + each, 0);
            expect(now - count).toBeLessThanOrEqual(wakePiecesPerStep);
            count = now;
            if (tick === homesReturning - 1)
                expect(placed.every((each) => each > 0)).toBe(true);
            if (placed.some((each) => each > homePieceFloor))
                expect(placed.every((each) => each >= homePieceFloor)).toBe(
                    true,
                );
        }
        expect(standing().every((each) => each >= homePieceFloor)).toBe(true);
    });
}

it("does not spend the other home's wake budget on a blocked entry", ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    const [blocked, clear] = makeAbsentHomes(made, 2);
    const writer = requireAuthority(made.world);
    const [piece, ...extra] = listLanternPieces(made.world, blocked);
    const held = piece.get(PieceTrait)!;
    const record = { ...held };
    for (const each of extra) destroy(writer, each);
    runAuthoritativeSystemForTest(made, (system) => {
        foldPieces(system, made.world, blocked, [piece], start);
        foldPieces(
            system,
            made.world,
            clear,
            listLanternPieces(made.world, clear),
            start,
        );
        spawn(system, { traits: [PieceTrait({ ...record, placedBy: "" })] });
    });
    seatMember(made, 0);
    seatMember(made, 1);
    made.step();
    expect(readHomeCount(made.world, blocked)).toBe(0);
    expect(blocked.get(HomeReturnTrait)).toEqual({
        waiting: 1,
        reason: ReturnWait.InTheWay,
    });
    expect(readHomeCount(made.world, clear)).toBe(wakePiecesPerStep);
});

it("contains a throwing retry inspection to its own record, then wakes it", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    const cell = at(76, 0, 73);
    const torch = await mustPlace(made, HomePiece.Torch, cell);
    const standing = readHomeCount(made.world, made.lantern);
    const [neighbour] = makeAbsentHomes(made, 1);
    const writer = requireAuthority(made.world);
    const blocked = foldPieces(
        writer,
        made.world,
        made.lantern,
        [torch],
        start,
    );
    const blocker = spawnPiece(
        made,
        { piece: HomePiece.Torch, cell, quarterTurns: 0 },
        writer,
    );
    foldPieces(
        writer,
        made.world,
        neighbour,
        [listLanternPieces(made.world, neighbour)[0]],
        start,
    );
    made.step();
    expect(made.lantern.get(HomeReturnTrait)?.reason).toBe(ReturnWait.InTheWay);
    seatMember(made, 0);
    const before = JSON.stringify(blocked.get(DormantHomeTrait));
    const place = buildingKit.readPlacement;
    const check = vi
        .spyOn(buildingKit, "readPlacement")
        .mockImplementation((step, request) => {
            if (request.cell[0] === cell[0] && request.cell[2] === cell[2])
                throw new Error("fixture inspection fails");
            return place(step, request);
        });
    try {
        made.step();
        expect(made.lantern.get(HomeReturnTrait)).toEqual({
            waiting: 1,
            reason: ReturnWait.Unreadable,
        });
        expect(JSON.stringify(blocked.get(DormantHomeTrait))).toBe(before);
        expect(findDormantHome(made.world, neighbour)).toBeNull();
    } finally {
        check.mockRestore();
    }
    // A failed inspection is no verdict on the record: once the fault and
    // the blocker are gone, the same unchanged record wakes, after the
    // home sits out the second a failure costs it.
    runAuthoritativeSystemForTest(made, (system) => destroy(system, blocker));
    made.step();
    expect(findDormantHome(made.world, made.lantern)).toBe(blocked);
    setUnixSeconds(made.world, readUnixSeconds(made.world) + wakeFaultSeconds);
    //  Its retry finds the cell clear, and the next turn stands it.
    made.step();
    made.step();
    expect(findDormantHome(made.world, made.lantern)).toBeNull();
    expect(readHomeCount(made.world, made.lantern)).toBe(standing);
});

it("sits out a home whose wake keeps failing, so a home past its floor still stands whole", ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    const [queued, failing] = makeAbsentHomes(made, 2);
    runAuthoritativeSystemForTest(made, (step) => {
        for (const home of [queued, failing])
            foldPieces(
                step,
                made.world,
                home,
                listLanternPieces(made.world, home),
                start,
            );
    });
    seatMember(made, 0);
    for (
        let step = 0;
        step < 20 && readHomeCount(made.world, queued) <= homePieceFloor;
        step++
    )
        made.step();
    expect(readHomeCount(made.world, queued)).toBeGreaterThan(homePieceFloor);
    const record = findDormantHome(made.world, failing)!;
    const before = JSON.stringify(record.get(DormantHomeTrait));
    //  The failing home's batch fails as a restore hook's does: what it
    //  spawned counts against the step, and nothing of it stays.
    const stand = dormant.standPieces;
    const fault = vi
        .spyOn(dormant, "standPieces")
        .mockImplementation((writer, world, held, order, options) =>
            held === record
                ? {
                      stood: [],
                      isStopped: false,
                      spent: Math.min(
                          options?.most ?? Infinity,
                          [...order].length,
                      ),
                      isUnreadable: true,
                  }
                : stand(writer, world, held, order, options),
        );
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
        seatMember(made, 1);
        for (
            let step = 0;
            step < 30 && readHomeCount(made.world, queued) < homePieceMost;
            step++
        )
            made.step();
        expect(readHomeCount(made.world, queued)).toBe(homePieceMost);
        expect(isHomeWaking(made.world, queued)).toBe(false);
        expect(readHomeCount(made.world, failing)).toBe(0);
        expect(JSON.stringify(record.get(DormantHomeTrait))).toBe(before);
        expect(failing.get(HomeReturnTrait)?.reason).toBe(
            ReturnWait.Unreadable,
        );
    } finally {
        fault.mockRestore();
        log.mockRestore();
    }
});

it("does not walk every standing link for an active wake batch", ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    const [home, neighbour] = makeAbsentHomes(made, 2);
    runAuthoritativeSystemForTest(made, (step) =>
        foldPieces(
            step,
            made.world,
            home,
            listLanternPieces(made.world, home),
            start,
        ),
    );
    seatMember(made, 0);
    made.step();
    expect(readHomeCount(made.world, home)).toBe(wakePiecesPerStep);
    const readEach = vi.spyOn(core, "readEach");
    try {
        runAuthoritativeSystemForTest(made, (step) => {
            readEach.mockClear();
            const beforeWake = readHomeCount(made.world, home);
            wakeHomes(step);
            expect(readHomeCount(made.world, home) - beforeWake).toBe(
                wakePiecesPerStep,
            );
            const scans = readEach.mock.calls.filter(
                ([, query]) =>
                    "parameters" in query &&
                    Array.isArray(query.parameters) &&
                    query.parameters.includes(PieceTrait) &&
                    query.parameters.includes(LanternPieceTrait),
            );
            expect(scans).toHaveLength(0);
        });
    } finally {
        readEach.mockRestore();
    }
    expect(readHomeCount(made.world, neighbour)).toBe(homePieceMost);
});

it.for(["stone", "unknown-facing"])(
    "applies the saved-facing policy in the wake queue for %s",
    async (variant, { createTestWorld }) => {
        const made = makeSite(createTestWorld);
        await mustPlace(made, HomePiece.Floor, blockCell(0, 0));
        const west = readWallAnchor(2, false, 76, 74, baseLevel);
        const wall = await mustPlace(made, HomePiece.Wall, west.cell, {
            quarterTurns: west.quarterTurns,
        });
        const writer = requireAuthority(made.world);
        setTrait(writer, wall, PieceTrait, {
            ...wall.get(PieceTrait)!,
            variant,
        });
        const record = foldPieces(
            writer,
            made.world,
            made.lantern,
            [wall],
            start,
        );
        const before = JSON.stringify(record.get(DormantHomeTrait));
        made.step();
        if (variant === "stone") {
            expect(countSleepingPieces(made.world)).toBe(0);
            expect(
                listLanternPieces(made.world, made.lantern)
                    .find(
                        (piece) =>
                            piece.get(PieceTrait)?.piece === HomePiece.Wall,
                    )
                    ?.get(PieceTrait)?.variant,
            ).toBe(Facing.Wood);
        } else {
            expect(JSON.stringify(record.get(DormantHomeTrait))).toBe(before);
            expect(made.lantern.get(HomeReturnTrait)?.reason).toBe(
                ReturnWait.Unreadable,
            );
        }
    },
);

it("bounds placement checks while a viable home returns beside nine blocked homes", ({
    createTestWorld,
}) => {
    const run = (count: number) => {
        const made = makeSite(createTestWorld);
        const homes = makeAbsentHomes(made, count);
        const writer = requireAuthority(made.world);
        for (const [index, home] of homes.entries()) {
            const pieces = listLanternPieces(made.world, home);
            foldPieces(writer, made.world, home, pieces, start);
            if (index === count - 1) continue;
            for (let each = 0; each < homePieceMost; each++) {
                const [x, y, z] = readHomeCell(index, each);
                spawn(writer, {
                    traits: [
                        PieceTrait({
                            piece: HomePiece.Torch,
                            x,
                            y,
                            z,
                            quarterTurns: 0,
                            variant: "",
                            placedBy: "",
                            isStored: false,
                            storedBy: "",
                        }),
                    ],
                });
            }
        }
        homes.forEach((_, index) => seatMember(made, index));
        const place = vi.spyOn(buildingKit, "readPlacement");
        try {
            for (let tick = 1; tick <= 30; tick++) {
                place.mockClear();
                made.step();
                expect(place.mock.calls.length).toBeLessThanOrEqual(
                    wakeChecksPerStep,
                );
                if (
                    readHomeCount(made.world, homes[count - 1]) ===
                    homePieceMost
                )
                    return tick;
            }
        } finally {
            place.mockRestore();
        }
        throw new Error("The viable home did not finish");
    };
    expect(run(10)).toBeLessThanOrEqual(run(1) + 9);
});

it("preserves replacements left standing when their sleeping record reaches the home cap", ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    const [next, oldest] = makeAbsentHomes(made, 2);
    const writer = requireAuthority(made.world);
    const full = foldPieces(
        writer,
        made.world,
        oldest,
        listLanternPieces(made.world, oldest),
        start,
    );
    const [x, y, z] = readHomeCell(2, 0);
    const replacement = spawn(writer, {
        traits: [
            PieceTrait({
                piece: HomePiece.Torch,
                x,
                y,
                z,
                quarterTurns: 0,
                variant: "",
                placedBy: "",
                isStored: false,
                storedBy: "",
            }),
            LanternPieceTrait({ lantern: oldest }),
        ],
    });
    const fill = readSleepRoom(readValleyRoom(made.world)) - sleepStartRoom + 1;
    fillValley(made, fill);
    const read = vi.spyOn(dormant, "isRecordReadable");
    made.step();
    //  The full record is passed over before any read of it.
    expect(read.mock.calls.some(([, record]) => record === full)).toBe(false);
    read.mockRestore();
    expect(replacement.isAlive()).toBe(true);
    expect(full.get(DormantHomeTrait)?.pieces).toHaveLength(homePieceMost);
    expect(
        findDormantHome(made.world, next)?.get(DormantHomeTrait)?.pieces,
    ).toHaveLength(sleepPiecesPerStep);
});

it("holds a different home's past-floor command on the first eligible return step", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    standHome(made, made.lantern, 1);
    const writer = requireAuthority(made.world);
    for (const each of listLanternPieces(made.world, made.lantern).slice(
        homePieceFloor,
    ))
        destroy(writer, each);
    const [next] = makeAbsentHomes(made, 1);
    foldPieces(
        writer,
        made.world,
        next,
        listLanternPieces(made.world, next),
        start,
    );
    seatMember(made, 0);
    const { answer } = await placeAs(made, HomePiece.Torch, at(76, 0, 73));
    expect(answer).toMatchObject({
        status: CommandStatus.Refused,
        detail: "A returning home is still standing. Wait for room.",
    });
    expect(readHomeCount(made.world, made.lantern)).toBe(homePieceFloor);
    expect(readHomeCount(made.world, next)).toBe(wakePiecesPerStep);
});

it("holds a past-floor placement on the step an invitation activates a sleeping home", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    standHome(made, made.lantern, 1);
    const writer = requireAuthority(made.world);
    for (const piece of listLanternPieces(made.world, made.lantern).slice(
        homePieceFloor,
    ))
        destroy(writer, piece);
    const [sleeping] = makeAbsentHomes(made, 1);
    const group = readTestGroup(sleeping);
    const visitor = addPlayer(made.world, { name: "visitor" });
    runAuthoritativeSystemForTest(made, (step) => {
        expect(
            inviteToGroup(
                step,
                group,
                "p0",
                { player: readPlayerId(visitor), name: "visitor" },
                start,
            ),
        ).toBeNull();
        foldPieces(
            step,
            made.world,
            sleeping,
            listLanternPieces(made.world, sleeping),
            start,
        );
    });
    const joining = writeCommand(writer, visitor, {
        command: groups.commands.accept,
        payload: { group },
    });
    const { answer } = await placeAs(made, HomePiece.Torch, at(76, 0, 73));

    expect(findCommandResult(made.world, visitor, joining)?.status).toBe(
        CommandStatus.Accepted,
    );
    expect(answer).toMatchObject({
        status: CommandStatus.Refused,
        detail: "A returning home is still standing. Wait for room.",
    });
    expect(readHomeCount(made.world, made.lantern)).toBe(homePieceFloor);
});

const roofAt: PlacedPiece = {
    piece: HomePiece.GableRoof,
    cell: blockCell(0, 0, 6),
    quarterTurns: 0,
};
const torchAt: PlacedPiece = {
    piece: HomePiece.Torch,
    cell: at(77, 0, 73),
    quarterTurns: 0,
};
const westWall = readWallAnchor(2, false, 76, 74, baseLevel);
const rock = definePrefab("wakeTestRock", {
    collider: { shape: box({ size: [0.12, 0.8, 0.12] }) },
});

async function buildRoofSupports(made: Site) {
    await mustPlace(made, HomePiece.Floor, blockCell(0, 0));
    await mustPlace(made, HomePiece.Wall, westWall.cell, westWall);
}

it("reports missing support while a gable waits to return", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    await mustPlace(made, HomePiece.Floor, blockCell(0, 0));
    const wall = await mustPlace(made, HomePiece.Wall, westWall.cell, westWall);
    const roof = await mustPlace(made, HomePiece.GableRoof, roofAt.cell);
    runAuthoritativeSystemForTest(made, (step) => {
        foldPieces(step, made.world, made.lantern, [roof], start);
        demolishPiece(step, wall);
    });
    made.step();
    expect(made.lantern.get(HomeReturnTrait)).toEqual({
        waiting: 1,
        reason: ReturnWait.Unheld,
    });
});

function standIn(
    made: Site,
    at: PlacedPiece,
    offset = 0,
    above = 0,
    across = 0,
) {
    const [x, y, z] = readPieceCentre(at);
    return spawnBareCharacter(made.world, {
        position: { x: x + offset, y: y + above, z: z + across },
        facing: 0,
        health: { current: 100, maximum: 100 },
    });
}

function addVisitor(made: Site, target: PlacedPiece, above = 0, across = 0) {
    const character = standIn(made, target, 0, above, across);
    addPlayer(made.world, { name: "visitor", controlled: character });
    return character;
}

function widenWakeGround(made: Site) {
    const ground = made.world.queryFirst(core.GroundTrait);
    const record = ground?.get(core.GroundTrait);
    assert(ground && record, "A wake site needs ground");
    const surface = core.requireHeightfieldSurface(record.surface);
    setTrait(requireAuthority(made.world), ground, core.GroundTrait, {
        surface: Object.freeze({
            ...surface,
            width: 1000,
            depth: 1000,
            isGroundAt: () => true,
        }),
    });
}

interface PlacementCase {
    name: string;
    target: PlacedPiece;
    isAllowed: boolean;
    wakeAllowed?: boolean;
    setup: (made: Site) => void | Entity | Promise<void | Entity>;
    isOpen?: boolean;
    isTouching?: boolean;
}

const placementCases: PlacementCase[] = [
    {
        name: "an adjoining wall in a separate slot",
        target: roofAt,
        isAllowed: true,
        isTouching: true,
        async setup(made) {
            await buildRoofSupports(made);
            await mustPlace(made, HomePiece.Floor, blockCell(1, 0));
            const lower = readWallAnchor(2, false, 78, 74, baseLevel);
            await mustPlace(made, HomePiece.Wall, lower.cell, lower);
            const east = readWallAnchor(2, false, 78, 74, baseLevel + 6);
            await mustPlace(made, HomePiece.Floor, blockCell(1, 0, 6));
            return mustPlace(made, HomePiece.Wall, east.cell, east);
        },
    },
    {
        name: "the roof's own supports",
        target: roofAt,
        isAllowed: true,
        setup: buildRoofSupports,
    },
    {
        name: "a character through a gable board above its slot",
        target: roofAt,
        isAllowed: true,
        wakeAllowed: false,
        async setup(made) {
            await buildRoofSupports(made);
            return addVisitor(made, roofAt, 0.295, gableBoard.across);
        },
    },
    {
        name: "a downed visitor in a gable board",
        target: roofAt,
        isAllowed: true,
        wakeAllowed: false,
        async setup(made) {
            await buildRoofSupports(made);
            const visitor = addVisitor(made, roofAt, 0.295, gableBoard.across);
            const writer = requireAuthority(made.world);
            core.addTrait(writer, visitor, core.DownedTrait);
            setTrait(writer, visitor, core.RespawnTrait, { seconds: 60 });
            return visitor;
        },
    },
    {
        name: "an unowned character in a gable board",
        target: roofAt,
        isAllowed: true,
        wakeAllowed: false,
        async setup(made) {
            await buildRoofSupports(made);
            return standIn(made, roofAt, 0, 0.295, gableBoard.across);
        },
    },
    {
        name: "a character under the upper floor with its crown below the deck",
        target: { ...roofAt, piece: HomePiece.Floor },
        isAllowed: true,
        wakeAllowed: false,
        async setup(made) {
            await buildRoofSupports(made);
            return addVisitor(made, roofAt, -1.4 - 0.08);
        },
    },
    {
        name: "a character at the centre of a wall",
        target: { piece: HomePiece.Wall, ...westWall },
        isAllowed: false,
        async setup(made) {
            await mustPlace(made, HomePiece.Floor, blockCell(0, 0));
            return addVisitor(made, { piece: HomePiece.Wall, ...westWall });
        },
    },
    {
        name: "the seam of adjoining decks",
        target: {
            piece: HomePiece.Floor,
            cell: blockCell(0, 0),
            quarterTurns: 0,
        },
        isAllowed: true,
        async setup(made) {
            await mustPlace(made, HomePiece.Floor, blockCell(1, 0));
        },
    },
    {
        name: "a player in a saved open doorway",
        target: { piece: HomePiece.Door, ...westWall },
        isAllowed: false,
        isOpen: true,
        async setup(made) {
            await mustPlace(made, HomePiece.Floor, blockCell(0, 0));
            addPlayer(made.world, {
                name: "visitor",
                controlled: standIn(made, {
                    piece: HomePiece.Door,
                    ...westWall,
                }),
            });
        },
    },
    {
        name: "a player in a torch's slot",
        target: torchAt,
        isAllowed: false,
        setup(made) {
            addPlayer(made.world, {
                name: "visitor",
                controlled: standIn(made, torchAt),
            });
        },
    },
    {
        name: "an AI character in a torch's slot",
        target: torchAt,
        isAllowed: false,
        setup(made) {
            standIn(made, torchAt);
        },
    },
    {
        name: "a rock in the roof's eaves",
        target: roofAt,
        isAllowed: false,
        async setup(made) {
            await buildRoofSupports(made);
            const [x, y, z] = readPieceCentre(roofAt);
            spawn(requireAuthority(made.world), rock, {
                position: [x + 2.08, y + 0.6, z],
            });
        },
    },
    {
        name: "another home's piece in the same slot",
        target: torchAt,
        isAllowed: false,
        setup(made) {
            const [otherHome] = makeAbsentHomes(made, 1);
            const blocker = spawnPiece(made, torchAt);
            setTrait(requireAuthority(made.world), blocker, LanternPieceTrait, {
                lantern: otherHome,
            });
        },
    },
    {
        name: "a player beyond the roof's slot",
        target: roofAt,
        isAllowed: true,
        async setup(made) {
            await buildRoofSupports(made);
            addPlayer(made.world, {
                name: "visitor",
                controlled: standIn(made, roofAt, 2.38),
            });
        },
    },
];

it.for(placementCases)(
    "checks live placement and wake for $name",
    async (
        {
            target,
            setup,
            isAllowed,
            wakeAllowed = isAllowed,
            isOpen,
            isTouching,
        },
        { createTestWorld },
    ) => {
        const live = makeSite(createTestWorld);
        const blocker = await setup(live);
        const probesSolid = isAllowed && !wakeAllowed;
        const liveFeet = probesSolid
            ? blocker?.get(core.TransformTrait)?.position.clone()
            : undefined;
        if (probesSolid) widenWakeGround(live);
        live.step();
        if (blocker && liveFeet)
            teleport(requireAuthority(live.world), blocker, {
                position: liveFeet,
                keepVelocity: false,
            });
        const { piece, cell, quarterTurns } = target;
        const page = buildingKit.readPlacement(live.world, {
            player: live.player,
            piece: homePieces[piece],
            cell,
            quarterTurns,
            variant: Facing.Wood,
        });
        const { answer, piece: placed } = await placeAs(live, piece, cell, {
            quarterTurns,
        });
        expect(
            answer.status === CommandStatus.Accepted,
            JSON.stringify(answer),
        ).toBe(isAllowed);
        expect(!page.refusal).toBe(isAllowed);
        if (isTouching) {
            expect(
                placed &&
                    blocker &&
                    core.isTouching(live.world, placed, { other: blocker }),
            ).toBe(true);
        }

        const returned = makeSite(createTestWorld);
        const returnBlocker = await setup(returned);
        const returnFeet = probesSolid
            ? returnBlocker?.get(core.TransformTrait)?.position.clone()
            : undefined;
        if (probesSolid) widenWakeGround(returned);
        returned.step();
        runAuthoritativeSystemForTest(returned, (step) => {
            const sleeper = spawnPiece(returned, target, step);
            if (isOpen) setDoorOpen(step, sleeper, true);
            foldPieces(
                step,
                returned.world,
                returned.lantern,
                [sleeper],
                start,
            );
            expect(
                !buildingKit.readPlacement(step, {
                    player: null,
                    piece: homePieces[piece],
                    cell,
                    quarterTurns,
                    variant: Facing.Wood,
                }).refusal,
            ).toBe(isAllowed);
        });
        if (returnBlocker && returnFeet)
            teleport(requireAuthority(returned.world), returnBlocker, {
                position: returnFeet,
                keepVelocity: false,
            });
        returned.step();

        expect(countSleepingPieces(returned.world) === 0).toBe(wakeAllowed);
        if (!wakeAllowed && isAllowed && returnBlocker) {
            expect(returned.lantern.get(HomeReturnTrait)).toMatchObject({
                reason: ReturnWait.InTheWay,
                waiting: 1,
            });
            teleport(requireAuthority(returned.world), returnBlocker, {
                position: { x: site.x + 16, y: groundY, z: site.z },
                keepVelocity: false,
            });
            for (let tick = 0; tick < 4; tick++) returned.step();
            expect(countSleepingPieces(returned.world)).toBe(0);
            const stood = listLanternPieces(
                returned.world,
                returned.lantern,
            ).find((entity) => {
                const record = entity.get(PieceTrait);
                return (
                    record?.piece === piece &&
                    record.x === cell[0] &&
                    record.y === cell[1] &&
                    record.z === cell[2]
                );
            });
            expect(stood?.get(PieceTrait)?.quarterTurns).toBe(quarterTurns);
        }
    },
);

it.for(["teleport", "respawn", "spawn"] as const)(
    "waits when a Rules %s puts a character in a returning piece",
    async (arrival, { createTestWorld }) => {
        let arrive: ((step: AuthoritativeStep) => void) | undefined;
        const arrivals = definePlugin(() => ({
            name: "wake-test-arrivals",
            systems: [
                defineSystem({
                    name: "arriveAtGable",
                    phase: Phase.Rules,
                    run: (step) => arrive?.(step),
                }),
            ],
        }));
        const made = makeSite((options) =>
            createTestWorld({
                ...options,
                plugins: [...(options?.plugins ?? []), arrivals()],
            }),
        );
        widenWakeGround(made);
        await buildRoofSupports(made);
        const [x, y, z] = readPieceCentre(roofAt);
        const position = { x, y: y + 0.295, z: z + gableBoard.across };
        const writer = requireAuthority(made.world);
        let visitor =
            arrival === "teleport"
                ? addVisitor(made, roofAt, 0.295, 8)
                : undefined;
        // The unowned character respawns at its own point. Player respawns
        // search for footing, which would put these feet below the gable.
        if (arrival === "respawn") visitor = standIn(made, roofAt, 0, 0.295, 8);
        made.step();
        const sleeper = spawnPiece(made, roofAt, writer);
        foldPieces(writer, made.world, made.lantern, [sleeper], start);
        if (arrival === "respawn") {
            assert(visitor, "The respawn test needs a character");
            core.addTrait(writer, visitor, core.DownedTrait);
            setTrait(writer, visitor, core.RespawnTrait, {
                seconds: 0,
                inPlace: false,
                atTeamSpawn: false,
                point: new Vector3(position.x, position.y, position.z),
            });
            core.addTrait(writer, visitor, core.RespawningTrait, {
                seconds: 0,
                respawnAtSeconds: core.readGameSeconds(made.world),
            });
        } else {
            arrive = (step) => {
                arrive = undefined;
                if (visitor) {
                    teleport(step, visitor, { position, keepVelocity: false });
                } else {
                    visitor = spawnBareCharacter(made.world, {
                        position,
                        facing: 0,
                        health: { current: 100, maximum: 100 },
                    });
                }
            };
        }

        const clearance = vi.spyOn(wakeClearance, "canWakePieceAt");
        try {
            made.step();
            expect(clearance).toHaveBeenCalledWith(
                expect.any(Array),
                expect.any(Array),
                undefined,
                expect.arrayContaining([
                    expect.objectContaining({
                        feet: {
                            x: expect.closeTo(position.x, 1),
                            y: expect.closeTo(position.y, 1),
                            z: expect.closeTo(position.z, 1),
                        },
                    }),
                ]),
            );
        } finally {
            clearance.mockRestore();
        }

        assert(visitor, "The arrival should have a character");
        expect(visitor.has(core.DownedTrait)).toBe(false);
        expect(countSleepingPieces(made.world)).toBe(1);
        expect(made.lantern.get(HomeReturnTrait)).toMatchObject({
            reason: ReturnWait.InTheWay,
            waiting: 1,
        });
    },
);

it("lets a keeper walk out through a room's only door once it wakes open", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    widenWakeGround(made);
    const cell = blockCell(0, 0);
    await mustPlace(made, HomePiece.Floor, cell);
    for (const wall of [
        westWall,
        readWallAnchor(2, true, 74, 76, baseLevel),
        readWallAnchor(2, true, 76, 76, baseLevel),
    ])
        await mustPlace(made, HomePiece.Wall, wall.cell, wall);
    await mustPlace(made, HomePiece.Floor, blockCell(0, 0, 6));
    const doorAt: PlacedPiece = {
        piece: HomePiece.Door,
        ...readWallAnchor(2, false, 78, 74, baseLevel),
    };
    runAuthoritativeSystemForTest(made, (step) => {
        const door = spawnPiece(made, doorAt, step);
        setDoorOpen(step, door, true);
        foldPieces(step, made.world, made.lantern, [door], start);
    });
    const [x, y, z] = readPieceCentre({
        piece: HomePiece.Floor,
        cell,
        quarterTurns: 0,
    });
    teleport(requireAuthority(made.world), made.character, {
        position: { x, y, z },
        keepVelocity: false,
    });
    made.step();
    expect(countSleepingPieces(made.world)).toBe(0);
    expect(
        listLanternPieces(made.world, made.lantern).some(
            (piece) => piece.get(PieceTrait)?.piece === HomePiece.Door,
        ),
    ).toBe(true);
    const [exitX] = readPieceCentre(doorAt);
    expect(made.character.get(core.TransformTrait)?.position.x).toBeCloseTo(
        x,
        1,
    );
    sendPlayerInput(made.character, characters.inputs.strafe, true);
    sendPlayerInput(made.character, characters.inputs.move, { x: 1, y: 0 });
    made.step(90);
    expect(
        made.character.get(core.TransformTrait)?.position.x ?? 0,
    ).toBeGreaterThan(exitX + 0.4);
});

it("returns a legacy roof once its saved site passes the placement judge", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    await buildRoofSupports(made);
    const target = { ...roofAt, piece: HomePiece.Roof };
    const { answer } = await placeAs(made, target.piece, target.cell);
    expect(answer).toMatchObject({
        status: CommandStatus.Refused,
        detail: "This piece is no longer built",
    });
    const writer = requireAuthority(made.world);
    const oldRoof = spawnPiece(made, target, writer);
    foldPieces(writer, made.world, made.lantern, [oldRoof], start);
    const blockingRoof = spawnPiece(made, roofAt, writer);
    made.step();
    expect(made.lantern.get(HomeReturnTrait)?.reason).toBe(ReturnWait.InTheWay);

    destroy(writer, blockingRoof);
    made.step();
    made.step();
    expect(countSleepingPieces(made.world)).toBe(0);
    expect(
        listLanternPieces(made.world, made.lantern).some(
            (entity) => entity.get(PieceTrait)?.piece === HomePiece.Roof,
        ),
    ).toBe(true);
});

it("returns a saved floor the ground now covers, which a player could not place there", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    const target: PlacedPiece = {
        piece: HomePiece.Floor,
        cell: blockCell(0, 0),
        quarterTurns: 0,
    };
    const writer = requireAuthority(made.world);
    foldPieces(
        writer,
        made.world,
        made.lantern,
        [spawnPiece(made, target, writer)],
        start,
    );
    //  The ground 19 cm over the boards' top under the whole block.
    const top = target.cell[1] * levelMetres;
    shapeGround(made, () => top + 0.19);
    const { answer } = await placeAs(made, HomePiece.Floor, blockCell(0, 1));
    expect(answer).toMatchObject({
        reason: BuildRefusal.Invalid,
        detail: homeRefusalLines[HomeRefusal.Buried],
    });
    made.step();
    made.step();
    expect(countSleepingPieces(made.world)).toBe(0);
    const floors = listLanternPieces(made.world, made.lantern).filter(
        (entity) => entity.get(PieceTrait)?.piece === HomePiece.Floor,
    );
    expect(floors.map((entity) => readPlacedFromEntity(entity))).toEqual([
        target,
    ]);
});

it("preflights returning homes a bounded piece at a time and reuses the answers at the hard wall", ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    const homes = makeAbsentHomes(made, 3);
    const writer = requireAuthority(made.world);
    for (const home of homes)
        foldPieces(
            writer,
            made.world,
            home,
            listLanternPieces(made.world, home),
            start,
        );
    fillValley(made, valleyPieceMost);
    homes.forEach((_, index) => seatMember(made, index));
    const parse = vi.spyOn(dormantPieceRecordSchema, "parse");
    const checkPlace = vi.spyOn(buildingKit, "readPlacement");
    try {
        for (let tick = 0; tick < 8; tick++) {
            parse.mockClear();
            made.step();
            expect(parse.mock.calls.length).toBeLessThanOrEqual(
                wakeReadsPerStep * 2,
            );
        }
        parse.mockClear();
        made.step();
        expect(parse).not.toHaveBeenCalled();
        expect(checkPlace).not.toHaveBeenCalled();
        for (const home of homes)
            expect(home.get(HomeReturnTrait)).toEqual({
                waiting: homePieceMost,
                reason: ReturnWait.Room,
            });
    } finally {
        parse.mockRestore();
        checkPlace.mockRestore();
    }
});

it("refuses an oversized stored record without changing a piece or its saved bytes", ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    const [home] = makeAbsentHomes(made, 1);
    const writer = requireAuthority(made.world);
    const dormant = foldPieces(
        writer,
        made.world,
        home,
        listLanternPieces(made.world, home),
        start,
    );
    const saved = dormant.get(DormantHomeTrait)!;
    const extra = { ...saved.pieces[0], id: saved.nextPieceId };
    setTrait(writer, dormant, DormantHomeTrait, {
        ...saved,
        nextPieceId: saved.nextPieceId + 1,
        pieces: [...saved.pieces, extra],
        waits: [...saved.waits],
    });
    const before = JSON.stringify(dormant.get(DormantHomeTrait));
    seatMember(made, 0);
    made.step();
    expect(readHomeCount(made.world, home)).toBe(0);
    expect(home.get(HomeReturnTrait)?.reason).toBe(ReturnWait.Unreadable);
    expect(JSON.stringify(dormant.get(DormantHomeTrait))).toBe(before);
});

it("orders a home's fold once and folds it a small batch a step", ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    const homes = makeCrowdedValley(made);
    const order = vi.spyOn(wake, "orderWake");
    const steps = Math.ceil(homePieceMost / sleepPiecesPerStep);
    for (let step = 0; step < steps; step++) {
        made.step();
        expect(readHomeCount(made.world, homes[19])).toBe(
            Math.max(0, homePieceMost - sleepPiecesPerStep * (step + 1)),
        );
    }
    expect(order).toHaveBeenCalledTimes(1);
    order.mockRestore();
});

it("orders a home's fold again after a step the pass paused", ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    const homes = makeCrowdedValley(made);
    const order = vi.spyOn(wake, "orderWake");
    made.step();
    made.step();
    const count = buildingKit.readPieceCount;
    const roomy = vi
        .spyOn(buildingKit, "readPieceCount")
        .mockImplementation((world, options) =>
            options ? count(world, options) : 0,
        );
    made.step();
    roomy.mockRestore();
    expect(readHomeCount(made.world, homes[19])).toBe(
        homePieceMost - 2 * sleepPiecesPerStep,
    );
    made.step();
    expect(readHomeCount(made.world, homes[19])).toBe(
        homePieceMost - 3 * sleepPiecesPerStep,
    );
    expect(order).toHaveBeenCalledTimes(2);
    order.mockRestore();
});

it("reads the characters once in a wake step, however many pieces it checks", ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    const homes = makeCrowdedValley(made);
    for (let step = 0; step < passSteps; step++) made.step();
    seatMember(made, 19);
    const read = vi.spyOn(wakeClearance, "readWakeCharacters");
    made.step();
    expect(countSleepingPieces(made.world)).toBeGreaterThan(0);
    expect(readHomeCount(made.world, homes[19])).toBe(wakePiecesPerStep);
    expect(read).toHaveBeenCalledTimes(1);
    read.mockRestore();
});

it("stands a home's chest, kiln and table in its first 40 in a full valley, and the table crafts under its sleeping roof", ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    makeFullValley(made, 0);
    //  More floors than the first 40 inside the lantern's land, round its
    //  post's block, and the stations on the farthest of them: the table
    //  under a roof one wall holds.
    const floors: Entity[] = [];
    for (let x = -4; x < 2; x++)
        for (let z = -3; z < 4; z++)
            if (x !== -1 || z !== 0)
                floors.push(mustStand(made, HomePiece.Floor, blockCell(x, z)));
    expect(floors.length).toBeGreaterThan(homePieceFloor);
    const coverWall = readWallAnchor(2, false, 76, 80, baseLevel);
    const pieces = [
        ...floors,
        mustStand(made, HomePiece.Chest, blockCell(1, 2)),
        mustStand(made, HomePiece.Kiln, blockCell(1, 3)),
        mustStand(made, HomePiece.Wall, coverWall.cell, coverWall),
        mustStand(made, HomePiece.Roof, blockCell(0, 3, 6)),
        mustStand(made, HomePiece.CraftingTable, blockCell(0, 3)),
    ];
    for (const piece of pieces)
        expect(piece.get(LanternPieceTrait)?.lantern).toBe(made.lantern);
    const record = runAuthoritativeSystemForTest(made, (step) =>
        foldPieces(step, made.world, made.lantern, pieces, start),
    );
    for (let step = 0; step < 10; step++) made.step();
    //  The valley holds the home at its first 40, and the wall and roof
    //  sleep with the floors past them.
    expect(readHomeCount(made.world, made.lantern)).toBe(homePieceFloor);
    expect(made.lantern.get(HomeReturnTrait)?.reason).toBe(ReturnWait.Room);
    expect(
        new Set(record.get(DormantHomeTrait)?.pieces.map(({ piece }) => piece)),
    ).toEqual(new Set([HomePiece.Floor, HomePiece.Wall, HomePiece.Roof]));
    const [table] = listLanternPieces(made.world, made.lantern).filter(
        (piece) => piece.get(PieceTrait)?.piece === HomePiece.CraftingTable,
    );
    expect(table?.get(TableShelterTrait)?.shelter).toBe("");
    //  The room's order check in a step, as the room makes it, with a
    //  player 1 m from the table: in reach, by day, and covered. The test
    //  world's teleport stops short of the site, so the spot stands in for
    //  a character's.
    const { x, y, z } = table.get(TransformTrait)!.position;
    const refusal = runAuthoritativeSystemForTest(made, (step) => {
        const facts = readTableFacts(step.world, table, { x: x + 1, y, z });
        return facts && readTableReadiness(facts);
    });
    expect(refusal).toBeNull();
    expect(made.lantern.get(HomeReturnTrait)?.reason).toBe(ReturnWait.Room);
});

it("reads a standing table's shelter again when the wake's read alone finds its sleeping roof's record whole", ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    makeFullValley(made, 0);
    //  The home stands past its first 40 with its table, and its roof and
    //  wall sleep with their room waits saved, as after a restart, while
    //  Ada is out of the world so nothing reads the record.
    for (let x = -4; x < 2; x++)
        for (let z = -3; z < 4; z++)
            if (x !== -1 || z !== 0)
                mustStand(made, HomePiece.Floor, blockCell(x, z));
    const coverWall = readWallAnchor(2, false, 76, 80, baseLevel);
    const wall = mustStand(made, HomePiece.Wall, coverWall.cell, coverWall);
    const roof = mustStand(made, HomePiece.Roof, blockCell(0, 3, 6));
    const table = mustStand(made, HomePiece.CraftingTable, blockCell(0, 3));
    removePlayer(made.world, made.player);
    const record = runAuthoritativeSystemForTest(made, (step) => {
        const folded = foldPieces(
            step,
            made.world,
            made.lantern,
            [roof, wall],
            start,
        );
        const kept = folded.get(DormantHomeTrait)!;
        setTrait(step, folded, DormantHomeTrait, {
            ...kept,
            pieces: [...kept.pieces],
            waits: kept.pieces.map(
                ({ id }) => ({ pieceId: id, reason: ReturnWait.Room }) as const,
            ),
        });
        return folded;
    });
    made.step();
    expect(table.get(TableShelterTrait)?.shelter).toBe(TableRefusal.NoCover);
    //  Ada is back. The wake's read completes and stands nothing, with the
    //  waits unchanged, so only its finding marks the shelter again.
    const waits = record.get(DormantHomeTrait)!.waits;
    addPlayer(made.world, {
        name: "Ada",
        controlled: spawnBareCharacter(made.world, {
            position: { x: site.x, y: groundY, z: site.z - 7 },
            facing: 0,
            health: { current: 100, maximum: 100 },
        }),
    });
    made.step();
    made.step();
    expect(record.get(DormantHomeTrait)!.waits).toBe(waits);
    expect(record.get(DormantHomeTrait)!.pieces).toHaveLength(2);
    expect(table.get(TableShelterTrait)?.shelter).toBe("");
});

it("counts a table's sleeping roof only once the room's own read finds its record whole, and steps past one it cannot read", ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    const coverWall = readWallAnchor(2, false, 76, 74, baseLevel);
    mustStand(made, HomePiece.Floor, blockCell(0, 0));
    const wall = mustStand(made, HomePiece.Wall, coverWall.cell, coverWall);
    const roof = mustStand(made, HomePiece.Roof, blockCell(0, 0, 6));
    const table = mustStand(made, HomePiece.CraftingTable, blockCell(0, 0));
    const record = runAuthoritativeSystemForTest(made, (step) =>
        foldPieces(step, made.world, made.lantern, [roof, wall], start),
    );
    //  The shelter reads no record itself, so the roof counts only once
    //  the room's read finds its record whole.
    expect(readShelter(made.world, table)).toBe(TableRefusal.NoCover);
    expect(dormant.isRecordReadable(made.world, record)).toBe(true);
    expect(readShelter(made.world, table)).toBe("");
    //  The roof's saved level turns to a value no number reads from.
    const kept = record.get(DormantHomeTrait)!;
    const pieces = kept.pieces.map((entry) => {
        if (entry.piece !== HomePiece.Roof) return entry;
        const part = entry.parts.pieces;
        return {
            ...entry,
            parts: {
                ...entry.parts,
                pieces: {
                    ...part,
                    record: { ...part.record, y: { toString: null } },
                },
            },
        };
    });
    runAuthoritativeSystemForTest(made, (system) =>
        setTrait(system, record, DormantHomeTrait, {
            ...kept,
            pieces,
            waits: [...kept.waits],
        }),
    );
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(readShelter(made.world, table)).toBe(TableRefusal.NoCover);
    made.step();
    expect(table.get(TableShelterTrait)?.shelter).toBe(TableRefusal.NoCover);
    expect(made.lantern.get(HomeReturnTrait)?.reason).toBe(
        ReturnWait.Unreadable,
    );
    log.mockRestore();
});

it("stands a two-storey home level by level, with no piece waiting for a support", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    const upperWall = readWallAnchor(2, false, 76, 74, baseLevel + 6);
    const pieces = [
        await mustPlaceSaved(made, HomePiece.Floor, blockCell(0, 0)),
        await mustPlaceSaved(made, HomePiece.Wall, westWall.cell),
        await mustPlaceSaved(made, HomePiece.Floor, blockCell(0, 0, 6)),
        await mustPlaceSaved(made, HomePiece.Wall, upperWall.cell),
        await mustPlaceSaved(made, HomePiece.GableRoof, blockCell(0, 0, 12)),
    ];
    const record = runAuthoritativeSystemForTest(made, (step) =>
        foldPieces(step, made.world, made.lantern, pieces, start),
    );
    expect(record.get(DormantHomeTrait)?.pieces).toHaveLength(pieces.length);
    made.step();
    expect(made.lantern.get(HomeReturnTrait)?.reason).not.toBe(
        ReturnWait.Unheld,
    );
    expect(countSleepingPieces(made.world)).toBe(0);
    expect(readHomeCount(made.world, made.lantern)).toBe(pieces.length);
});

it("wakes a kiln whose saved queue holds an unknown input and runs past its length, as a restart restores one", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const kiln = mustStand(made, HomePiece.Kiln, blockCell(1, 1));
    const known = Object.values(KilnInput)[0];
    runAuthoritativeSystemForTest(made, (step) => {
        const record = foldPieces(
            step,
            made.world,
            made.lantern,
            [kiln],
            start,
        );
        const kept = record.get(DormantHomeTrait)!;
        const [entry] = kept.pieces;
        const part = entry.parts.homeKilns;
        setTrait(step, record, DormantHomeTrait, {
            ...kept,
            waits: [...kept.waits],
            pieces: [
                {
                    ...entry,
                    parts: {
                        ...entry.parts,
                        homeKilns: {
                            ...part,
                            record: {
                                ...part.record,
                                startedAtSeconds: start,
                                queue: [
                                    "retired-input",
                                    ...Array.from(
                                        { length: kilnQueueLength },
                                        () => known,
                                    ),
                                ],
                            },
                        },
                    },
                },
            ],
        });
    });
    made.step();
    made.step();
    expect(countSleepingPieces(made.world)).toBe(0);
    const [woken] = listLanternPieces(made.world, made.lantern).filter(
        (piece) => piece.get(PieceTrait)?.piece === HomePiece.Kiln,
    );
    //  The input no recipe names is dropped and the one past the queue's
    //  length laid among the stacks, as a standing kiln's restore does.
    expect(woken?.get(KilnTrait)?.queue).toEqual(
        Array.from({ length: kilnQueueLength - 1 }, () => known),
    );
    const laid: Record<string, number> = {};
    for (const stack of woken ? readKilnStacks(woken) : [])
        if (stack) laid[stack.item] = (laid[stack.item] ?? 0) + stack.count;
    expect(laid).toEqual(
        Object.fromEntries(
            Object.entries(kilnRecipes[known].cost).filter(
                ([, count]) => count,
            ),
        ),
    );
    log.mockRestore();
});

it("never folds a home whose night still holds a piece, and folds the next home instead", ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    const homes = makeCrowdedValley(made);
    const [held] = listLanternPieces(made.world, homes[19]);
    core.addTrait(requireAuthority(made.world), held, HomeGoneTrait);
    made.step();
    expect(findDormantHome(made.world, homes[19])).toBeNull();
    expect(readHomeCount(made.world, homes[18])).toBe(
        homePieceMost - sleepPiecesPerStep,
    );
});

it("reads an unreadable record once while it is unchanged, with its member back", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    const torch = await mustPlace(made, HomePiece.Torch, at(76, 0, 73));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const record = runAuthoritativeSystemForTest(made, (system) => {
        const held = foldPieces(
            system,
            made.world,
            made.lantern,
            [torch],
            start,
        );
        const saved = held.get(DormantHomeTrait)!;
        const [entry] = saved.pieces;
        //  A pose 5 m off its saved cell: read to its placement, refused.
        const pose = [...entry.pose];
        pose[0] += 5;
        setTrait(system, held, DormantHomeTrait, {
            ...saved,
            waits: [...saved.waits],
            pieces: [{ ...entry, pose }],
        });
        return held;
    });
    const reads = vi.spyOn(dormant.dormantPieceRecordSchema, "parse");
    made.step();
    const first = reads.mock.calls.length;
    expect(first).toBeGreaterThan(0);
    for (let step = 0; step < 5; step++) made.step();
    expect(reads.mock.calls.length).toBe(first);
    reads.mockRestore();
    expect(record.get(DormantHomeTrait)?.pieces).toHaveLength(1);
    expect(made.lantern.get(HomeReturnTrait)?.reason).toBe(
        ReturnWait.Unreadable,
    );
});

it("folds a loaded crafting table and wakes it with what stood ready and its order", ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    const table = mustStand(made, HomePiece.CraftingTable, blockCell(1, 1));
    const ready = { item: "revolver-charcoal-rounds", count: 6 };
    runAuthoritativeSystemForTest(made, (step) => {
        setTrait(step, table, TableRecordTrait, {
            stacks: [],
            orders: [
                {
                    id: 1,
                    item: "revolver-charcoal-rounds",
                    count: 2,
                    made: 6,
                    placedBy: readPlayerId(made.player),
                    startedAtSeconds: start,
                    cost: { charcoal: 1, sulfur: 1 },
                    carried: 0,
                    traded: null,
                },
            ],
            nextId: 2,
            heldAtSeconds: 0,
        });
        restoreTable(step, table, [ready], start);
        foldPieces(step, made.world, made.lantern, [table], start);
    });
    expect(countSleepingPieces(made.world)).toBe(1);
    made.step();
    made.step();
    expect(countSleepingPieces(made.world)).toBe(0);
    const [woken] = listLanternPieces(made.world, made.lantern).filter(
        (piece) => piece.get(PieceTrait)?.piece === HomePiece.CraftingTable,
    );
    expect(woken?.get(TableWorkTrait)?.ready).toEqual([ready]);
    expect(woken?.get(TableWorkTrait)?.orders).toMatchObject([
        { item: "revolver-charcoal-rounds", count: 2 },
    ]);
});
