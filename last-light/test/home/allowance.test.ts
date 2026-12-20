// @vitest-environment node
import { expect } from "vitest";
import {
    building,
    demolishPiece,
    PieceTrait,
    placePiece,
} from "@spawnite/engine/building";
import {
    addOrSetTrait,
    CommandRefusal,
    destroy,
    findCommandResult,
    readPlayerId,
    requireAuthority,
    sendCommand,
    setTrait,
    spawn,
    writeCommand,
    type Entity,
    type PlayerEntity,
} from "@spawnite/engine/core";
import { addInventory, countItem } from "@spawnite/engine/inventory";
import {
    addPlayer,
    captureWorldForTest,
    it,
    removePlayer,
    restoreWorldForTest,
    runAuthoritativeSystemForTest,
    spawnBareCharacter,
} from "@spawnite/engine/testing";
import {
    describeAllowance,
    HomeAllowanceTrait,
    homePieceFloor,
    homePieceMost,
    HomeRoom,
    homeRoomLines,
    judgeHomeRoom,
    readHomeCount,
    readGroupReserve,
    isAllowanceNear,
    readPieceAllowance,
    readPiecesVersion,
    readValleyRoom,
    valleyPieceMost,
} from "../../src/home/allowance";
import { takePiece } from "../../src/home/fade";
import { readLine } from "../../src/home/HomeTool";
import { rejoinReserveHomes } from "../../src/home/room";
import { homePieces } from "../../src/home/kit";
import { readWallAnchor, type HomeCell } from "../../src/home/layout";
import { giveMaterials } from "../../src/home/materials";
import { Facing, HomePiece, Material } from "../../src/home/pieces";
import { packHome, PackTrigger } from "../../src/lantern/pack";
import { LanternPieceTrait, listLanternPieces } from "../../src/lantern/save";
import { worldPlayerCap } from "../../src/room";
import { GroupTrait } from "../../src/group/group";
import {
    setTestGroup,
    spawnTestGroup,
    spawnTestLantern,
} from "../group/fixtures";
import {
    at,
    baseLevel,
    blockCell,
    groundY,
    makeSite,
    mustPlace,
    placeAs,
    plenty,
    post,
    site,
    type Site,
} from "./site";

//  The home's cap, counted by the room by lantern: the count moves in the
//  step a piece changes, a home holds at most its most, and the seats'
//  reserve keeps a first cabin's room for every seat, so a home past its
//  floor waits while the valley is nearly full. Each refusal comes before
//  anything is paid.

let nextColumn = 0;

/** Stands `count` torches linked to `lantern`, far from every site, as a
 *  world's record brings a home's pieces back. */
function standLinked(
    world: Site["world"],
    lantern: Entity,
    count: number,
    placedBy = "",
): Entity[] {
    const writer = requireAuthority(world);
    const stood: Entity[] = [];
    for (let index = 0; index < count; index++) {
        const column = nextColumn++;
        stood.push(
            spawn(writer, {
                position: [-400, 0, 0],
                traits: [
                    PieceTrait({
                        piece: HomePiece.Torch,
                        x: -250 + (column % 400),
                        y: 0,
                        z: -250 + Math.floor(column / 400),
                        quarterTurns: 0,
                        variant: "",
                        placedBy,
                        isStored: false,
                        storedBy: "",
                    }),
                    LanternPieceTrait({ lantern }),
                ],
            }),
        );
    }
    return stood;
}

/** Seats a member `name` of the site's group with a bag of plenty, a
 *  metre east of Ada's character. */
function seatMember(made: Site, name: string) {
    const character = spawnBareCharacter(made.world, {
        position: { x: site.x + 1, y: groundY, z: site.z - 7 },
        facing: 0,
        health: { current: 100, maximum: 100 },
    });
    const player = addPlayer(made.world, { name, controlled: character });
    const writer = requireAuthority(made.world);
    addInventory(writer, character, 16);
    giveMaterials(writer, character, plenty);
    setTestGroup(made.world, made.lantern, {
        members: [readPlayerId(made.player), readPlayerId(player)],
    });
    return { player, character };
}

/** Seats `name` with a bag of plenty where Ada stands at the site moved
 *  `away` metres east and north, on the site's flat ground. */
function seatAway(made: Site, name: string, away: readonly [number, number]) {
    const character = spawnBareCharacter(made.world, {
        position: { x: site.x + away[0], y: groundY, z: site.z - 7 + away[1] },
        facing: 0,
        health: { current: 100, maximum: 100 },
    });
    const player = addPlayer(made.world, { name, controlled: character });
    const writer = requireAuthority(made.world);
    addInventory(writer, character, 16);
    giveMaterials(writer, character, plenty);
    return { player, character, away };
}

/** Plants a home for `seated` where Ada's stands, moved as the seat is,
 *  with a full tank, in a group of its own. */
function plantAway(made: Site, seated: ReturnType<typeof seatAway>) {
    return spawnTestLantern(made.world, {
        position: [post.x + seated.away[0], groundY, post.z + seated.away[1]],
        level: 12,
        planter: readPlayerId(seated.player),
    });
}

/** The cell `x` and `z` of Ada's home at the site, as a home moved
 *  `away` metres has it. */
function atAway(away: readonly [number, number], x: number, z: number) {
    return at(x + away[0] / 2, 0, z + away[1] / 2);
}

/** Queues a placement of a chest at `cell` for `player`, answered at the
 *  next step. */
function queueChest(made: Site, player: PlayerEntity, cell: HomeCell) {
    return writeCommand(requireAuthority(made.world), player, {
        command: building.commands.place,
        payload: {
            piece: homePieces[HomePiece.Chest].name,
            x: cell[0],
            y: cell[1],
            z: cell[2],
            quarterTurns: 0,
            variant: Facing.Wood,
        },
    });
}

it.each([
    { placed: 0, free: 100, reserve: 0, room: HomeRoom.Open },
    { placed: 149, free: 100, reserve: 0, room: HomeRoom.Open },
    { placed: 150, free: 100, reserve: 0, room: HomeRoom.HomeFull },
    //  Past the floor, the reserve holds the last free room.
    { placed: 40, free: 80, reserve: 80, room: HomeRoom.NearlyFull },
    { placed: 40, free: 81, reserve: 80, room: HomeRoom.Open },
    //  Under it, the home's own lack is in the reserve, so it builds.
    { placed: 39, free: 1, reserve: 80, room: HomeRoom.Open },
    { placed: 39, free: 0, reserve: 80, room: HomeRoom.NoRoomYet },
    { placed: 40, free: 0, reserve: 0, room: HomeRoom.ValleyFull },
    { placed: 150, free: 0, reserve: 0, room: HomeRoom.HomeFull },
])(
    "judges a home of $placed with $free free and $reserve reserved as $room",
    ({ placed, free, reserve, room }) => {
        expect(homePieceMost).toBe(150);
        expect(homePieceFloor).toBe(40);
        expect(judgeHomeRoom(placed, { free, reserve })).toBe(room);
    },
);

it.each([
    //  A player in no group, or an empty seat: a whole floor.
    { seated: 1, placed: 0, reserve: 40 },
    //  A home of one under its floor lacks the rest; past it, nothing.
    { seated: 1, placed: 25, reserve: 15 },
    { seated: 1, placed: 120, reserve: 0 },
    //  The home's start stands for one seat; every other keeps a floor.
    { seated: 2, placed: 120, reserve: 40 },
    { seated: 3, placed: 10, reserve: 110 },
    { seated: 8, placed: 150, reserve: 280 },
    //  A group with nobody online reserves nothing.
    { seated: 0, placed: 0, reserve: 0 },
])(
    "reserves $reserve for $seated seated over a home of $placed",
    ({ seated, placed, reserve }) => {
        expect(readGroupReserve(seated, placed)).toBe(reserve);
    },
);

it.each([
    { placed: 39, line: homeRoomLines[HomeRoom.NoRoomYet] },
    { placed: 40, line: homeRoomLines[HomeRoom.ValleyFull] },
    { placed: 149, line: homeRoomLines[HomeRoom.ValleyFull] },
    //  A full home reads as full first, as the room's cap orders it.
    { placed: 150, line: homeRoomLines[HomeRoom.HomeFull] },
    //  Before the room's first count, the kit's own line.
    { placed: undefined, line: "This world holds all the pieces it can" },
])(
    "words the kit's full valley for a home of $placed as the cap does",
    ({ placed, line }) => {
        expect(readLine({ refusal: CommandRefusal.WorldFull }, placed)).toBe(
            line,
        );
    },
);

it("reads a refusal's own detail before the full valley's line", () => {
    expect(
        readLine({ refusal: CommandRefusal.WorldFull, detail: "Not here" }, 39),
    ).toBe("Not here");
});

it("never tells a home under its floor that the valley is full", () => {
    for (let placed = 0; placed < homePieceFloor; placed++)
        for (const free of [-5, 0, 1, 50])
            for (const reserve of [0, 40, 4_000]) {
                const room = judgeHomeRoom(placed, { free, reserve });
                expect(room).not.toBe(HomeRoom.ValleyFull);
                expect(room).not.toBe(HomeRoom.NearlyFull);
            }
});

it("moves the count in the step of each placement, take-down, fall, night, pack and restore", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    const shown = () => made.player.get(HomeAllowanceTrait)?.placed;
    //  What stands linked to the lantern, read from the world itself.
    const standing = () => listLanternPieces(made.world, made.lantern).length;
    const step = () => {
        made.step();
        expect(readHomeCount(made.world, made.lantern)).toBe(standing());
        expect(shown()).toBe(standing());
    };
    expect(readHomeCount(made.world, made.lantern)).toBe(0);
    //  Placements: a floor, a wall on its west edge, a floor over it as a
    //  roof, a torch on the roof and a chest on the ground.
    await mustPlace(made, HomePiece.Floor, blockCell(0, 0));
    expect(shown()).toBe(1);
    const west = readWallAnchor(2, false, 76, 74, baseLevel);
    const wall = await mustPlace(made, HomePiece.Wall, west.cell, {
        quarterTurns: west.quarterTurns,
    });
    const roof = await mustPlace(made, HomePiece.Floor, blockCell(0, 0, 6));
    const torch = await mustPlace(made, HomePiece.Torch, at(77, 6, 75));
    const chest = await mustPlace(made, HomePiece.Chest, at(79, 0, 73));
    expect(shown()).toBe(5);
    //  The night holds a piece: it still counts.
    runAuthoritativeSystemForTest(made, (system) => takePiece(system, chest));
    step();
    expect(readHomeCount(made.world, made.lantern)).toBe(5);
    //  A player take-down on an unloaded piece moves the count in that step.
    const removed = sendCommand(made.world, building.commands.remove, {
        piece: torch,
        store: false,
    });
    step();
    expect(await removed).toMatchObject({ status: "accepted" });
    expect(readHomeCount(made.world, made.lantern)).toBe(4);
    //  A room demolition and the roof that falls after the wall: the count
    //  matches what stands at every step.
    runAuthoritativeSystemForTest(made, (system) =>
        demolishPiece(system, wall),
    );
    for (let index = 0; index < 3; index++) step();
    expect(roof.isAlive()).toBe(false);
    expect(readHomeCount(made.world, made.lantern)).toBe(2);
    //  A restore brings the same count back.
    const checkpoint = captureWorldForTest(made.world);
    standLinked(made.world, made.lantern, 4);
    step();
    expect(shown()).toBe(6);
    expect(restoreWorldForTest(made.world, checkpoint).problems).toEqual([]);
    step();
    expect(shown()).toBe(2);
    //  A pack takes every piece out of the count.
    runAuthoritativeSystemForTest(made, (system) =>
        packHome(
            system,
            made.lantern,
            PackTrigger.Left,
            readPlayerId(made.player),
        ),
    );
    step();
    expect(shown()).toBe(0);
});

it("holds a home at its most when two members place in one step, and takes nothing from the one refused", ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    const bo = seatMember(made, "Bo");
    standLinked(made.world, made.lantern, homePieceMost - 1);
    made.step();
    const adaWood = countItem(made.character, Material.Wood);
    const boWood = countItem(bo.character, Material.Wood);
    const first = queueChest(made, made.player, at(77, 0, 73));
    const second = queueChest(made, bo.player, at(79, 0, 73));
    made.step();
    const answers = [
        findCommandResult(made.world, made.player, first),
        findCommandResult(made.world, bo.player, second),
    ];
    //  The room's queue answers Ada's first, so Bo's is the one refused,
    //  and Ada paid one chest.
    expect(answers.map((answer) => answer?.status)).toEqual([
        "accepted",
        "refused",
    ]);
    expect(answers[1]).toMatchObject({
        detail: homeRoomLines[HomeRoom.HomeFull],
    });
    expect(readHomeCount(made.world, made.lantern)).toBe(homePieceMost);
    expect(countItem(made.character, Material.Wood)).toBeLessThan(adaWood);
    expect(countItem(bo.character, Material.Wood)).toBe(boWood);
    expect(made.player.get(HomeAllowanceTrait)).toMatchObject({
        placed: homePieceMost,
        room: HomeRoom.HomeFull,
    });
});

it("refuses a piece past the most before anything is paid", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    standLinked(made.world, made.lantern, homePieceMost);
    made.step();
    const wood = countItem(made.character, Material.Wood);
    const { answer, piece } = await placeAs(
        made,
        HomePiece.Chest,
        at(77, 0, 73),
    );
    expect(piece).toBeNull();
    expect(answer).toMatchObject({
        detail: homeRoomLines[HomeRoom.HomeFull],
    });
    expect(countItem(made.character, Material.Wood)).toBe(wood);
    expect(readPieceAllowance(made.world)).toEqual({
        placed: homePieceMost,
        most: homePieceMost,
        room: HomeRoom.HomeFull,
    });
});

it("keeps every seat's floor: with 53 homes online and the rest of the seats empty, a home past its floor stops while the reserve stays free, and two arrivals each reach the floor", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    //  52 more homes, each with its member seated: 53 online with Ada's.
    const others: Entity[] = [];
    for (let index = 0; index < 52; index++) {
        const player = addPlayer(made.world, { name: `Keeper ${index}` });
        others.push(
            spawnTestLantern(made.world, {
                position: [-300 + index * 12, groundY, 300],
                level: 12,
                planter: readPlayerId(player),
            }),
        );
    }
    const emptySeats = worldPlayerCap - 53;
    //  Each empty seat's floor, and the floors kept for members who leave
    //  while their homes still stand.
    const reserve =
        emptySeats * homePieceFloor + rejoinReserveHomes * homePieceFloor;
    //  Every home past its floor, and the valley one piece short of the
    //  room the empty seats reserve.
    const standing = valleyPieceMost - reserve - 1;
    const adaPieces = 60;
    standLinked(made.world, made.lantern, adaPieces);
    const each = Math.floor((standing - adaPieces) / others.length);
    for (const [index, home] of others.entries())
        standLinked(
            made.world,
            home,
            index === 0
                ? standing - adaPieces - each * (others.length - 1)
                : each,
        );
    made.step();
    expect(readValleyRoom(made.world)).toMatchObject({
        free: reserve + 1,
        reserve,
        isHomeReturning: false,
    });
    //  One more piece of Ada's home goes in; the next waits.
    await mustPlace(made, HomePiece.Chest, at(77, 0, 73));
    expect(readValleyRoom(made.world)).toMatchObject({
        free: reserve,
        reserve,
        isHomeReturning: false,
    });
    const wood = countItem(made.character, Material.Wood);
    const { answer } = await placeAs(made, HomePiece.Chest, at(79, 0, 73));
    expect(answer).toMatchObject({
        detail: homeRoomLines[HomeRoom.NearlyFull],
    });
    expect(countItem(made.character, Material.Wood)).toBe(wood);
    expect(made.player.get(HomeAllowanceTrait)?.room).toBe(HomeRoom.NearlyFull);
    //  Two arrive and plant: each home reaches its floor through the
    //  room's own placement, and neither reads that the valley is full on
    //  the way. The 41st waits, and nothing is paid for it.
    for (const [name, away] of [
        ["Cy", [-50, 0]],
        ["Di", [0, 50]],
    ] as const) {
        const seated = seatAway(made, name, away);
        const home = plantAway(made, seated);
        made.step();
        expect(seated.player.get(HomeAllowanceTrait)?.room).toBe(HomeRoom.Open);
        standLinked(made.world, home, homePieceFloor - 1);
        made.step();
        const left = readValleyRoom(made.world);
        expect(left.free).toBe(left.reserve);
        const fortieth = queueChest(made, seated.player, atAway(away, 77, 73));
        made.step();
        expect(
            findCommandResult(made.world, seated.player, fortieth),
        ).toMatchObject({ status: "accepted" });
        expect(readHomeCount(made.world, home)).toBe(homePieceFloor);
        expect(readValleyRoom(made.world)).toMatchObject({
            free: left.free - 1,
            reserve: left.reserve - 1,
        });
        expect(seated.player.get(HomeAllowanceTrait)).toMatchObject({
            placed: homePieceFloor,
            room: HomeRoom.NearlyFull,
        });
        const wood = countItem(seated.character, Material.Wood);
        const next = queueChest(made, seated.player, atAway(away, 79, 73));
        made.step();
        expect(
            findCommandResult(made.world, seated.player, next),
        ).toMatchObject({
            status: "refused",
            detail: homeRoomLines[HomeRoom.NearlyFull],
        });
        expect(countItem(seated.character, Material.Wood)).toBe(wood);
    }
    //  The two seats' reserve is spent on their floors, and the free room
    //  still matches what the empty seats hold.
    expect(readValleyRoom(made.world)).toMatchObject({
        free: reserve - 2 * homePieceFloor,
        reserve: reserve - 2 * homePieceFloor,
        isHomeReturning: false,
    });
});

it("keeps a whole floor for each seated member: one who leaves a shared home's group builds a first 40 in a valley its past-floor homes filled", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    const ada = readPlayerId(made.player);
    const bo = seatAway(made, "Bo", [-50, 0]);
    setTestGroup(made.world, made.lantern, {
        members: [ada, readPlayerId(bo.player)],
    });
    //  Every other seat a keeper's, each home past its floor, so no seat
    //  is empty: Ada's and Bo's group reserve Bo's floor alone, since the
    //  home's first 40 stand for Ada's.
    const keepers: Entity[] = [];
    for (let index = 0; index < worldPlayerCap - 2; index++) {
        const player = addPlayer(made.world, { name: `Keeper ${index}` });
        keepers.push(
            spawnTestLantern(made.world, {
                position: [-300 + index * 12, groundY, 300],
                level: 12,
                planter: readPlayerId(player),
            }),
        );
    }
    //  Beside the floors kept for members who come back to sleeping
    //  homes.
    const rejoin = rejoinReserveHomes * homePieceFloor;
    const standing = valleyPieceMost - homePieceFloor - rejoin - 1;
    const adaPieces = 60;
    standLinked(made.world, made.lantern, adaPieces);
    const each = Math.floor((standing - adaPieces) / keepers.length);
    for (const [index, home] of keepers.entries())
        standLinked(
            made.world,
            home,
            index === 0
                ? standing - adaPieces - each * (keepers.length - 1)
                : each,
        );
    made.step();
    expect(readValleyRoom(made.world)).toMatchObject({
        free: homePieceFloor + rejoin + 1,
        reserve: homePieceFloor + rejoin,
    });
    //  Ada's home takes the last room past the reserve, and then waits.
    await mustPlace(made, HomePiece.Chest, at(77, 0, 73));
    const { answer } = await placeAs(made, HomePiece.Chest, at(79, 0, 73));
    expect(answer).toMatchObject({
        detail: homeRoomLines[HomeRoom.NearlyFull],
    });
    //  Bo leaves; the home stays with the group. Bo plants and builds a
    //  first 40, the 40th through the room's placement.
    setTestGroup(made.world, made.lantern, { members: [ada] });
    const home = plantAway(made, bo);
    made.step();
    expect(readValleyRoom(made.world)).toMatchObject({
        free: homePieceFloor + rejoin,
        reserve: homePieceFloor + rejoin,
    });
    standLinked(made.world, home, homePieceFloor - 1);
    made.step();
    const fortieth = queueChest(made, bo.player, atAway(bo.away, 77, 73));
    made.step();
    expect(findCommandResult(made.world, bo.player, fortieth)).toMatchObject({
        status: "accepted",
    });
    expect(readHomeCount(made.world, home)).toBe(homePieceFloor);
    expect(readValleyRoom(made.world)).toMatchObject({
        free: rejoin,
        reserve: rejoin,
    });
    //  The rest is the returning homes' room: the 41st waits, unpaid.
    const wood = countItem(bo.character, Material.Wood);
    const next = queueChest(made, bo.player, atAway(bo.away, 79, 73));
    made.step();
    expect(findCommandResult(made.world, bo.player, next)).toMatchObject({
        status: "refused",
        detail: homeRoomLines[HomeRoom.NearlyFull],
    });
    expect(countItem(bo.character, Material.Wood)).toBe(wood);
});

it("reserves a floor for each seat and credits a group's homes once, as members join, leave a party with no home, or leave the room", ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    const ada = readPlayerId(made.player);
    const all = (worldPlayerCap + rejoinReserveHomes) * homePieceFloor;
    const reserve = () => {
        made.step();
        return readValleyRoom(made.world).reserve;
    };
    //  Ada's home of 20 lacks 20 of her floor.
    standLinked(made.world, made.lantern, 20);
    expect(reserve()).toBe(all - 20);
    standLinked(made.world, made.lantern, 40);
    expect(reserve()).toBe(all - homePieceFloor);
    //  Bo joins Ada's group: the home's start stands for one seat, and
    //  Bo's keeps its floor.
    const bo = addPlayer(made.world, { name: "Bo" });
    setTestGroup(made.world, made.lantern, {
        members: [ada, readPlayerId(bo)],
    });
    expect(reserve()).toBe(all - homePieceFloor);
    //  A party of three with no home keeps three floors, before and after
    //  one leaves it.
    const party = ["Cy", "Di", "Ed"].map((name) =>
        readPlayerId(addPlayer(made.world, { name })),
    );
    const group = spawnTestGroup(made.world, {
        leader: party[0],
        members: party,
    });
    expect(reserve()).toBe(all - homePieceFloor);
    setTrait(requireAuthority(made.world), group, GroupTrait, {
        ...group.get(GroupTrait)!,
        members: party.slice(0, 2),
    } as Parameters<typeof GroupTrait>[0] & object);
    expect(reserve()).toBe(all - homePieceFloor);
    //  Bo leaves the room: the empty seat keeps the floor.
    removePlayer(made.world, bo);
    expect(reserve()).toBe(all - homePieceFloor);
});

it("tells a home under its floor that its first pieces wait where the valley has no room, and takes nothing", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    //  A home whose members all left holds the whole valley.
    const away = spawnTestLantern(made.world, {
        position: [-300, groundY, 300],
        level: 12,
        planter: "gone",
    });
    standLinked(made.world, away, valleyPieceMost);
    made.step();
    const wood = countItem(made.character, Material.Wood);
    const { answer, piece } = await placeAs(
        made,
        HomePiece.Chest,
        at(77, 0, 73),
    );
    expect(piece).toBeNull();
    expect(answer).toMatchObject({ reason: CommandRefusal.WorldFull });
    expect(
        readLine(
            { refusal: CommandRefusal.WorldFull },
            readHomeCount(made.world, made.lantern),
        ),
    ).toBe(homeRoomLines[HomeRoom.NoRoomYet]);
    expect(countItem(made.character, Material.Wood)).toBe(wood);
    expect(made.player.get(HomeAllowanceTrait)?.room).toBe(HomeRoom.NoRoomYet);
});

it("refuses a tool's piece at the valley's most, the kit's wall at the game's number", ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    const away = spawnTestLantern(made.world, {
        position: [-300, groundY, 300],
        level: 12,
        planter: "gone",
    });
    standLinked(made.world, away, valleyPieceMost - 1);
    made.step();
    const stand = (x: number) =>
        runAuthoritativeSystemForTest(made, (step) =>
            placePiece(step, homePieces[HomePiece.Chest], {
                cell: at(x, 0, 73),
                variant: Facing.Wood,
            }),
        );
    expect(stand(77).entity).toBeDefined();
    expect(stand(79)).toMatchObject({ refusal: CommandRefusal.WorldFull });
});

it("writes a new player's count in the step a seat changes hands, the seats as many as before", ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    const cy = addPlayer(made.world, { name: "Cy" });
    made.step();
    made.step();
    expect(cy.get(HomeAllowanceTrait)).toBeDefined();
    removePlayer(made.world, cy);
    const di = addPlayer(made.world, { name: "Di" });
    made.step();
    expect(di.get(HomeAllowanceTrait)).toEqual({
        placed: 0,
        room: HomeRoom.Open,
    });
});

it("shows the room's count on the page, whatever the page holds of the world", ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    addOrSetTrait(
        requireAuthority(made.world),
        made.player,
        HomeAllowanceTrait,
        {
            placed: 77,
            room: HomeRoom.Open,
        },
    );
    const read = readPieceAllowance(made.world);
    expect(read).toEqual({
        placed: 77,
        most: homePieceMost,
        room: HomeRoom.Open,
    });
    expect(readPieceAllowance(made.world)).toBe(read);
    expect(describeAllowance(read!)).toBe("Home pieces 77 / 150");
});

it("reads the count amber from four fifths of the most", () => {
    const open = { most: 150, room: HomeRoom.Open };
    expect(isAllowanceNear({ ...open, placed: 119 })).toBe(false);
    expect(isAllowanceNear({ ...open, placed: 120 })).toBe(true);
});

it("steps the pieces version as a piece arrives and leaves, for the hammer's kept refusals", ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    const before = readPiecesVersion(made.world);
    const [torch] = standLinked(made.world, made.lantern, 1);
    const stood = readPiecesVersion(made.world);
    expect(stood).toBeGreaterThan(before);
    destroy(requireAuthority(made.world), torch);
    expect(readPiecesVersion(made.world)).toBeGreaterThan(stood);
});

it("reads nothing on a page with no local player", ({ createTestWorld }) => {
    const { world } = createTestWorld();
    expect(readPieceAllowance(world)).toBeNull();
});

it("moves a piece to the home its link names at the next count's write, with no piece written", ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    const other = spawnTestLantern(made.world, {
        position: [-300, groundY, 300],
        level: 12,
        planter: "keeper",
    });
    const [moved] = standLinked(made.world, made.lantern, 3);
    made.step();
    runAuthoritativeSystemForTest(made, (system) =>
        addOrSetTrait(system, moved, LanternPieceTrait, { lantern: other }),
    );
    //  A changed link hands its listener no authority, so the room's next
    //  count write rescopes the piece.
    made.step();
    expect(readHomeCount(made.world, made.lantern)).toBe(2);
    expect(readHomeCount(made.world, other)).toBe(1);
});
