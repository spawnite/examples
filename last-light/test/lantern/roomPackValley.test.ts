// @vitest-environment node
import { describe, expect, vi } from "vitest";
import {
    CommandStatus,
    createGroundSurface,
    destroy,
    findCharacter,
    findCommandResult,
    readPlayerId,
    TransformTrait,
    requireAuthority,
    setTrait,
    spawn,
    writeCommand,
    type Entity,
} from "@spawnite/engine/core";
import {
    addPlayer,
    it,
    removePlayer,
    setUnixSeconds,
    spawnBareCharacter,
} from "@spawnite/engine/testing";
import * as buildingKit from "@spawnite/engine/building";
import { heightfieldMapSchema } from "@spawnite/schema";
import { game } from "../../src/game";
import valleyMap from "../../src/maps/valley.json";
import {
    copyRoster,
    GroupRosterTrait,
    GroupTrait,
} from "../../src/group/group";
import { lanterns } from "../../src/lantern/lanterns.plugin";
import {
    findPackRefusal,
    noteRoomOpened,
    PackRefusal,
    PackTrigger,
    readRoomPackFacts,
} from "../../src/lantern/pack";
import {
    findPackedLantern,
    PackedLanternTrait,
} from "../../src/lantern/packed";
import { isPackedForRoom } from "../../src/lantern/packLines";
import {
    freeSpotReserve,
    litPackGraceSeconds,
    freeSpotFloor,
    type GroundSpot,
} from "../../src/lantern/packOrder";
import {
    listFreeSpots,
    readFreeSpots,
    valleySpots,
} from "../../src/lantern/roomPack";
import {
    findGroundRefusal,
    readPostGround,
    readSpacing,
} from "../../src/lantern/claims";
import { readLanternLights } from "../../src/lantern/lantern";
import { listLanternPieces } from "../../src/lantern/save";
import { SiegeTrait } from "../../src/night/siege";
import { readTestGroup, setTestGroup } from "../group/fixtures";
import { deep } from "../../src/deep/deep.plugin";
import { readPineStand } from "../../src/deep/knockout";
import { readRespawnMode } from "../../src/deep/respawn";
import { groundY, makeSite, site, start, type Site } from "../home/site";
import {
    fillKept,
    keyOf,
    leaveAt,
    passForRoom,
    standHome,
    standTorches,
    type AbsentHome,
} from "./roomPackFixtures";

//  The room's pack for room on the valley the live game opens, with its
//  real survey: plantings that leave fewer than 15 surveyed spots free
//  each pack one absent home in the step, in the order dry first, then lit
//  by the lowest level and the longest absent, until none can pack. The
//  room's slow pass packs on opening a world and while the valley stays
//  short, and the room never packs a home its rules keep.

vi.hoisted(() => {
    vi.stubEnv("SCENE_GAME_MAP", "valley");
});

it("counts a surveyed spot free where the ground's rule passes and no land reaches it", ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 1 });
    expect(valleySpots).toHaveLength(406);
    const ground = readPostGround(made.world);
    const [ada] = readLanternLights(made.world);
    const expected = valleySpots.filter(
        (spot) =>
            findGroundRefusal(spot.x, spot.z, ground) === null &&
            Math.hypot(spot.x - ada.position.x, spot.z - ada.position.z) >=
                readSpacing(ada, ""),
    );
    //  Ada's home at the site takes the spots its land reaches.
    expect(expected.length).toBeLessThan(406);
    expect(listFreeSpots(made.world)).toEqual(expected);
    expect(readFreeSpots(made.world)).toBe(expected.length);
});

it("plants a valley of built homes of mixed levels to saturation with 100 players in it: each newcomer plants, the reserve back after each while a home can pack, and below it, logged once, after", ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 1 });
    const log = vi.spyOn(console, "info").mockImplementation(() => undefined);
    const free = listFreeSpots(made.world);
    const away = free.filter((spot) => !isOnTestGround(spot));
    //  100 homes with a member in the world, every tenth built.
    away.slice(0, 100).forEach((spot, index) => {
        const home = standHome(made, spot, 200 + index, {
            pieces: index % 10 === 0 ? 40 : 0,
        });
        seatMember(made, home, spot, `here${index}`);
    });
    //  Five absent homes of mixed levels and sizes, which pack by level.
    const absent = (
        [
            [7, 60],
            [1, 150],
            [12, 40],
            [4, 0],
            [2, 25],
        ] as const
    ).map(([level, pieces], index) =>
        standHome(made, away[100 + index], index, {
            awaySeconds: 7_200,
            level,
            pieces,
        }),
    );
    const onGround = free.filter(isOnTestGround).slice(0, freeSpotReserve);
    fillKept(made, freeSpotReserve, new Set(onGround.map(keyOf)));
    expect(readFreeSpots(made.world)).toBe(freeSpotReserve);
    const order = [absent[1], absent[4], absent[3], absent[0], absent[2]];

    for (let planting = 0; planting < 7; planting++) {
        const [target] = listFreeSpots(made.world).filter(isOnTestGround);
        expect(plantAs(made, target, `newcomer${planting}`)).toMatchObject({
            status: CommandStatus.Accepted,
        });
        if (planting < order.length) {
            expect(order[planting].isAlive()).toBe(false);
            expect(readFreeSpots(made.world)).toBe(freeSpotReserve);
        } else
            expect(readFreeSpots(made.world)).toBe(
                freeSpotReserve - (planting - order.length + 1),
            );
    }
    expect(log).toHaveBeenCalledTimes(1);
    expect(log.mock.calls[0][0]).toMatch(
        /^The valley has 14 free spots, under its reserve of 15, with \d+ homes and none to pack for room\.$/,
    );
    log.mockRestore();
});

it("packs the longest-dry home first, then lit homes by the lowest level and the longest absent", ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 1 });
    const free = listFreeSpots(made.world);
    const [lowLong, lowRecent, high, dryLate, dryEarly] = [
        { level: 1, awaySeconds: 9_000 },
        { level: 1, awaySeconds: 3_600 },
        { level: 3, awaySeconds: 20_000 },
        { dryForSeconds: 600, awaySeconds: 3_600 },
        { dryForSeconds: 6_000, awaySeconds: 3_600 },
    ].map((home, index) =>
        standHome(made, free[index], index, home as AbsentHome),
    );
    fillKept(made, freeSpotReserve - 1);
    const packed: Entity[] = [];
    for (let planting = 0; planting < 5; planting++) {
        const pass = passForRoom(made);
        if (pass.packed) packed.push(pass.packed);
        //  The next newcomer takes the spot the pack freed.
        standHome(made, listFreeSpots(made.world)[0], 500 + planting);
    }
    expect(packed).toEqual([dryEarly, dryLate, lowLong, lowRecent, high]);
});

/** Whether a character can stand at `spot` on the test's ground, which
 *  spans 200 m round the site. */
function isOnTestGround({ x, z }: GroundSpot) {
    return Math.abs(x - site.x) < 180 && Math.abs(z - site.z) < 180;
}

/** Seats a player named `name` beside `spot` as the one member of
 *  `home`. */
function seatMember(made: Site, home: Entity, spot: GroundSpot, name: string) {
    const character = spawnBareCharacter(made.world, {
        position: { x: spot.x + 3, y: groundY, z: spot.z },
        facing: 0,
        health: { current: 100, maximum: 100 },
    });
    const player = addPlayer(made.world, {
        name,
        account: name,
        controlled: character,
    });
    setTestGroup(made.world, home, { members: [readPlayerId(player)] });
    return player;
}

/** Readies a newcomer's planting on a spot of the test's ground: answers
 *  the spot and those a home there takes, for `fillKept` to keep free. */
function readyPlanting(made: Site) {
    const target = listFreeSpots(made.world).find(isOnTestGround)!;
    const open = listFreeSpots(made.world).map(keyOf);
    const probe = standHome(made, target, 999);
    const stillOpen = new Set(listFreeSpots(made.world).map(keyOf));
    destroy(requireAuthority(made.world), probe);
    const taken = new Set(open.filter((key) => !stillOpen.has(key)));
    const spots = listFreeSpots(made.world).filter(
        (spot) => !taken.has(keyOf(spot)),
    );
    return { target, taken, spots };
}

/** Seats a newcomer, Bo by default, beside `target`, has them plant
 *  there, and answers the room's answer after the step. */
function plantAs(made: Site, target: GroundSpot, name = "bo") {
    const character = spawnBareCharacter(made.world, {
        position: { x: target.x + 2, y: groundY, z: target.z },
        facing: 0,
        health: { current: 100, maximum: 100 },
    });
    const bo = addPlayer(made.world, {
        name,
        account: name,
        controlled: character,
    });
    made.step();
    const sent = writeCommand(requireAuthority(made.world), bo, {
        command: lanterns.commands.plant,
        payload: { x: target.x, z: target.z },
    });
    made.step();
    return findCommandResult(made.world, bo, sent);
}

it("packs a home for room in the step a newcomer's planting leaves fewer than 15 free", ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 1 });
    const { target, taken, spots } = readyPlanting(made);
    //  Dry, and too soon for the dry pack, which waits 10 min past an exit.
    const dry = standHome(made, spots[0], 0, {
        dryForSeconds: 3_600,
        awaySeconds: 60,
    });
    const dryGroup = readTestGroup(dry);
    //  The spots Bo's home takes stay free, and the reserve less one beside
    //  them, so his planting leaves 14.
    fillKept(made, taken.size + freeSpotReserve - 1, taken);
    expect(readFreeSpots(made.world)).toBe(taken.size + freeSpotReserve - 1);
    expect(plantAs(made, target)).toMatchObject({
        status: CommandStatus.Accepted,
    });
    //  In the planting's step, the dry home packed.
    expect(dry.isAlive()).toBe(false);
    expect(findPackedLantern(made.world, dryGroup)).not.toBeNull();
    expect(readFreeSpots(made.world)).toBe(freeSpotReserve);
});

it("keeps a planting and tries the next home when a pack fails after its first write", ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 1 });
    const error = vi
        .spyOn(console, "error")
        .mockImplementation(() => undefined);
    const { target, taken, spots } = readyPlanting(made);
    const [failing, next] = spots
        .slice(0, 2)
        .map((spot, index) =>
            standHome(made, spot, index, { awaySeconds: 7_200, pieces: 2 }),
        );
    const failingGroup = readTestGroup(failing);
    fillKept(made, taken.size + freeSpotReserve - 1, taken);
    //  The first home's first piece goes, then the kit keeps its second.
    const demolish = buildingKit.demolishPiece;
    let calls = 0;
    const kit = vi
        .spyOn(buildingKit, "demolishPiece")
        .mockImplementation((...args) =>
            ++calls === 2
                ? { refusal: buildingKit.BuildRefusal.Invalid }
                : demolish(...args),
        );
    expect(plantAs(made, target)).toMatchObject({
        status: CommandStatus.Accepted,
    });
    kit.mockRestore();
    expect(calls).toBeGreaterThanOrEqual(2);
    //  The failed pack left its home whole; the next home packed.
    expect(failing.isAlive()).toBe(true);
    expect(listLanternPieces(made.world, failing)).toHaveLength(2);
    expect(findPackedLantern(made.world, failingGroup)).toBeNull();
    expect(next.isAlive()).toBe(false);
    expect(readFreeSpots(made.world)).toBe(freeSpotReserve);
    //  The transaction's own line, then the room's.
    expect(error.mock.calls.map(([line]) => String(line))).toEqual([
        expect.stringMatching(
            /^transact aborted, and applied nothing: .*the building kit kept a piece: invalid/,
        ),
        expect.stringMatching(
            /^A pack for room failed, so the room tries the next home: .*the building kit kept a piece: invalid/,
        ),
    ]);
    error.mockRestore();
});

describe("a home whose one spot another standing home still reaches", () => {
    it.for([
        ["a lit home whose member left 10 min ago", { awaySeconds: 600 }],
        ["a dry home whose member dropped a minute ago", { dropped: true }],
        ["a home that may pack too", {}],
    ] as const)(
        "is passed over beside %s, for a home that frees a spot",
        ([, other], { createTestWorld }) => {
            const made = makeSite(createTestWorld, { level: 1 });
            const open = listFreeSpots(made.world);
            const [spot] = open;
            const at = { x: spot.x + 20, z: spot.z };
            //  The first in the order, on the spot, and the other 20 m off
            //  it. Kept homes take every other spot the other reaches, so
            //  the two share their one spot.
            const shared = standHome(made, spot, 0, { awaySeconds: 9_000 });
            open.filter(
                (near) =>
                    near !== spot &&
                    Math.hypot(near.x - at.x, near.z - at.z) < 50,
            ).forEach((near, index) => standHome(made, near, 50 + index));
            const beside = standHome(
                made,
                at,
                1,
                "dropped" in other
                    ? { dryForSeconds: 3_600, awaySeconds: 9_000 }
                    : { awaySeconds: 9_000, ...other },
            );
            if ("dropped" in other) {
                const group = readTestGroup(beside);
                setTrait(
                    requireAuthority(made.world),
                    group,
                    GroupRosterTrait,
                    {
                        ...copyRoster(group.get(GroupRosterTrait)!),
                        disconnectAtSeconds: start - 60,
                    },
                );
            }
            const [next] = listFreeSpots(made.world);
            const freeing = standHome(made, next, 2, { awaySeconds: 3_600 });
            fillKept(made, freeSpotReserve - 1);
            expect(passForRoom(made).packed).toBe(freeing);
            expect([shared, beside].map((home) => home.isAlive())).toEqual([
                true,
                true,
            ]);
        },
    );
});

it("logs a short valley once until the reserve comes back, whatever packs between", ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 1 });
    const log = vi.spyOn(console, "info").mockImplementation(() => undefined);
    const [spot] = listFreeSpots(made.world);
    //  A minute inside its grace, so it packs only once the clock moves.
    const late = standHome(made, spot, 0, {
        awaySeconds: litPackGraceSeconds - 60,
    });
    const kept = fillKept(made, freeSpotReserve - 2);
    expect(passForRoom(made).packed).toBeNull();
    expect(log).toHaveBeenCalledTimes(1);
    setUnixSeconds(made.world, start + 120);
    expect(passForRoom(made).packed).toBe(late);
    expect(passForRoom(made)).toMatchObject({
        packed: null,
        free: freeSpotReserve - 1,
    });
    expect(log).toHaveBeenCalledTimes(1);
    //  Back at the reserve, then short again: a new crossing, a new line.
    destroy(requireAuthority(made.world), kept[0]);
    expect(passForRoom(made).free).toBe(freeSpotReserve);
    standHome(made, listFreeSpots(made.world)[0], 900);
    passForRoom(made);
    expect(log).toHaveBeenCalledTimes(2);
    log.mockRestore();
});

it("reads a tank that empties on the pass's second as still burning", ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 1 });
    const [spot] = listFreeSpots(made.world);
    setUnixSeconds(made.world, start);
    const home = standHome(made, spot, 0, { dryForSeconds: 0 });
    expect(readRoomPackFacts(made.world, home)?.dryAtSeconds).toBeNull();
    setUnixSeconds(made.world, start + 1);
    expect(readRoomPackFacts(made.world, home)?.dryAtSeconds).toBe(start);
});

it.for([
    [freeSpotFloor - 1, true],
    [freeSpotFloor, false],
] as const)(
    "with %i free, packs a lit home 12 min after its member left: %s",
    ([left, isPacked], { createTestWorld }) => {
        const made = makeSite(createTestWorld, { level: 1 });
        const [spot] = listFreeSpots(made.world);
        const home = standHome(made, spot, 0, { awaySeconds: 12 * 60 });
        const group = readTestGroup(home);
        fillKept(made, left);
        expect(passForRoom(made).packed).toBe(isPacked ? home : null);
        //  Its members read why on their return, as for any pack for room.
        const packed = findPackedLantern(made.world, group);
        expect(
            packed !== null &&
                isPackedForRoom(
                    group.get(GroupRosterTrait)!.log,
                    packed.get(PackedLanternTrait)!.outAtSeconds,
                ),
        ).toBe(isPacked);
    },
);

it("stands a member whose home was packed for room at the Pine on a respawn", ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 1 });
    const [spot] = listFreeSpots(made.world);
    const home = standHome(made, spot, 0, { awaySeconds: 7_200 });
    const group = readTestGroup(home);
    fillKept(made, freeSpotReserve - 1);
    expect(passForRoom(made).packed).toBe(home);
    //  Back in the world on the test's ground, 40 m from the site.
    const back = addPlayer(made.world, {
        name: "p0",
        account: "p0",
        controlled: spawnBareCharacter(made.world, {
            position: { x: site.x + 37, y: groundY, z: site.z },
            facing: 0,
            health: { current: 100, maximum: 100 },
        }),
    });
    expect(group.get(GroupTrait)?.members).toContain(readPlayerId(back));
    made.step();
    const character = findCharacter(made.world, back)!;
    const sent = writeCommand(requireAuthority(made.world), back, {
        command: deep.commands.respawn,
        payload: { mode: readRespawnMode(made.world, back, character) },
    });
    made.step();
    expect(findCommandResult(made.world, back, sent)).toMatchObject({
        status: CommandStatus.Accepted,
    });
    made.step();
    const pine = readPineStand(made.world);
    const at = character.get(TransformTrait)!.position;
    expect(Math.hypot(at.x - pine.x, at.z - pine.z)).toBeLessThan(5);
});

/** The shipped valley's ground, which the test world's flat ground
 *  stands in for. */
const valleyGround = createGroundSurface(heightfieldMapSchema.parse(valleyMap));

/** Surveyed spots that two posts more than 50 m apart both reach, each
 *  post more than 50 m from every other spot. The first place's posts
 *  pass the ground's rule on the shipped valley. The second's pass it on
 *  the test's ground only: a search of the shipped valley found dry posts
 *  for such a pair at the first place alone. */
const pairPlaces = [
    {
        spot: { x: -545.3, z: -2.1 },
        posts: [
            { x: -538, z: 38 },
            { x: -578, z: -2 },
        ],
        isOnValleyGround: true,
    },
    {
        spot: { x: -373.8, z: 133.8 },
        posts: [
            { x: -396, z: 121 },
            { x: -351, z: 95 },
        ],
        isOnValleyGround: false,
    },
] as const;

/** Stands two absent homes on the posts of `pairPlaces[place]`, as
 *  `homes` says, so neither frees a spot alone. */
function standPair(
    made: Site,
    place: number,
    index: number,
    homes: readonly [AbsentHome, AbsentHome],
) {
    const { spot, posts, isOnValleyGround } = pairPlaces[place];
    const ground = isOnValleyGround ? valleyGround : readPostGround(made.world);
    expect(listFreeSpots(made.world).map(keyOf)).toContain(keyOf(spot));
    for (const post of posts) {
        expect(findGroundRefusal(post.x, post.z, ground)).toBeNull();
        expect(
            valleySpots.filter(
                (other) => Math.hypot(other.x - post.x, other.z - post.z) < 50,
            ),
        ).toEqual([expect.objectContaining(spot)]);
    }
    return posts.map((post, at) =>
        standHome(made, post, index + at, homes[at]),
    );
}

it.for([
    ["both may pack", true, 7_200],
    ["one left a minute ago", false, 60],
] as const)(
    "with no spot free, packs together two homes that hold one spot where %s: %s",
    ([, isPacked, secondAway], { createTestWorld }) => {
        const made = makeSite(createTestWorld, { level: 1 });
        const log = vi
            .spyOn(console, "info")
            .mockImplementation(() => undefined);
        const pair = standPair(made, 0, 0, [
            { awaySeconds: 7_200 },
            { awaySeconds: secondAway },
        ]);
        fillKept(made, 0);
        expect(readFreeSpots(made.world)).toBe(0);
        const pass = passForRoom(made);
        expect(pass.homes).toEqual(isPacked ? pair : []);
        expect(pass.free).toBe(isPacked ? 1 : 0);
        expect(pair.map((home) => home.isAlive())).toEqual([
            !isPacked,
            !isPacked,
        ]);
        log.mockRestore();
    },
);

it("with no spot free, packs the next pair when the first fails after its first write, and leaves the first whole", ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 1 });
    const error = vi
        .spyOn(console, "error")
        .mockImplementation(() => undefined);
    const first = standPair(made, 0, 0, [
        { awaySeconds: 7_200, pieces: 1 },
        { awaySeconds: 7_200, pieces: 1 },
    ]);
    const next = standPair(made, 1, 2, [
        { awaySeconds: 7_200, level: 2, pieces: 1 },
        { awaySeconds: 7_200, level: 2, pieces: 1 },
    ]);
    fillKept(made, 0);
    const groups = first.map(readTestGroup);
    const logs = groups.map((group) => group.get(GroupRosterTrait)!.log.length);
    //  The first pair's first piece goes, then the kit keeps its second.
    const demolish = buildingKit.demolishPiece;
    let calls = 0;
    const kit = vi
        .spyOn(buildingKit, "demolishPiece")
        .mockImplementation((...args) =>
            ++calls === 2
                ? { refusal: buildingKit.BuildRefusal.Invalid }
                : demolish(...args),
        );
    const pass = passForRoom(made);
    kit.mockRestore();
    expect(pass.homes).toEqual(next);
    expect(next.map((home) => home.isAlive())).toEqual([false, false]);
    expect(first.map((home) => home.isAlive())).toEqual([true, true]);
    expect(
        first.map((home) => listLanternPieces(made.world, home).length),
    ).toEqual([1, 1]);
    expect(groups.map((group) => findPackedLantern(made.world, group))).toEqual(
        [null, null],
    );
    expect(
        groups.map((group) => group.get(GroupRosterTrait)!.log.length),
    ).toEqual(logs);
    expect(error.mock.calls.map(([line]) => String(line))).toContainEqual(
        expect.stringMatching(
            /^A pack for room of 2 homes that hold one spot failed, so none packed and the room tries the next: .*the building kit kept a piece: invalid/,
        ),
    );
    error.mockRestore();
});

it("with no spot free, packs a pair past the 30 min grace before it waits only the dry pack's graces", ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 1 });
    const log = vi.spyOn(console, "info").mockImplementation(() => undefined);
    //  Alone on a spot, and the first to pack once only the graces hold.
    const pairSpots = new Set(pairPlaces.map(({ spot }) => keyOf(spot)));
    const spot = listFreeSpots(made.world).find(
        (free) => !pairSpots.has(keyOf(free)),
    )!;
    const single = standHome(made, spot, 0, { awaySeconds: 12 * 60 });
    const early = standPair(made, 0, 1, [
        { awaySeconds: 12 * 60 },
        { awaySeconds: 12 * 60 },
    ]);
    const late = standPair(made, 1, 3, [
        { awaySeconds: 45 * 60, level: 2 },
        { awaySeconds: 45 * 60, level: 2 },
    ]);
    fillKept(made, 0);
    expect(passForRoom(made).homes).toEqual(late);
    //  One spot free, so no pair packs, and the single home goes.
    expect(passForRoom(made).homes).toEqual([single]);
    expect(early.map((home) => home.isAlive())).toEqual([true, true]);
    log.mockRestore();
});

it("counts a member seen in the world since the group's last exit as dropped at the room's opening", ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 1 });
    removePlayer(made.world, made.player);
    leaveAt(made, made.lantern, 3 * 3_600);
    const refuse = (trigger: PackTrigger) =>
        findPackRefusal(made.world, made.lantern, trigger);
    expect(refuse(PackTrigger.Room)).toBeNull();
    expect(refuse(PackTrigger.RoomUnderFloor)).toBeNull();
    //  Back 45 min later and seen a minute ago, with no exit stamped, as
    //  when a room stops.
    const group = readTestGroup(made.lantern);
    const roster = copyRoster(group.get(GroupRosterTrait)!);
    setTrait(requireAuthority(made.world), group, GroupRosterTrait, {
        ...roster,
        stamps: roster.stamps.map((stamp) => ({
            ...stamp,
            activeAtSeconds: start - 60,
        })),
    });
    expect(refuse(PackTrigger.Room)).toBe(PackRefusal.RecentlyLeft);
    expect(refuse(PackTrigger.RoomUnderFloor)).toBe(PackRefusal.RecentlyLeft);
});

it("times an exit stamped while the room runs from that exit, though the group saw its member after", ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 1 });
    removePlayer(made.world, made.player);
    noteRoomOpened(made.world, start);
    const now = start + 3 * 3_600;
    setUnixSeconds(made.world, now);
    //  Dropped 16 min ago, and stamped as seen 30 s after, while the room
    //  held the character.
    const dropped = now - 16 * 60;
    const group = readTestGroup(made.lantern);
    const roster = copyRoster(group.get(GroupRosterTrait)!);
    setTrait(requireAuthority(made.world), group, GroupRosterTrait, {
        ...roster,
        cleanExitAtSeconds: -1,
        disconnectAtSeconds: dropped,
        stamps: roster.stamps.map((stamp) => ({
            ...stamp,
            activeAtSeconds: dropped + 30,
        })),
    });
    expect(
        readRoomPackFacts(made.world, made.lantern)?.absentSinceSeconds,
    ).toBe(dropped);
    const refuse = (trigger: PackTrigger) =>
        findPackRefusal(made.world, made.lantern, trigger);
    expect(refuse(PackTrigger.Room)).toBe(PackRefusal.RecentlyLeft);
    expect(refuse(PackTrigger.RoomUnderFloor)).toBeNull();
});

describe("the homes the room never packs for room", () => {
    it("keeps a home with a member in the world, a lit one within 30 min of its last member leaving, or under the floor within the dry pack's graces, and one whose night is called, whatever its size", ({
        createTestWorld,
    }) => {
        const made = makeSite(createTestWorld, { level: 1 });
        const refuse = (trigger = PackTrigger.Room) =>
            findPackRefusal(made.world, made.lantern, trigger);
        expect(refuse()).toBe(PackRefusal.MemberPresent);
        removePlayer(made.world, made.player);
        const writer = requireAuthority(made.world);
        const leave = (secondsAgo: number) =>
            leaveAt(made, made.lantern, secondsAgo);
        leave(29 * 60);
        expect(refuse()).toBe(PackRefusal.RecentlyLeft);
        leave(30 * 60);
        expect(refuse()).toBeNull();
        const siege = spawn(writer, {
            traits: [SiegeTrait({ lantern: made.lantern, isSettled: false })],
        });
        expect(refuse()).toBe(PackRefusal.NightCalled);
        destroy(writer, siege);
        expect(refuse()).toBeNull();
        standTorches(made, made.lantern, site, 150);
        expect(refuse()).toBeNull();
        leave(9 * 60);
        expect(refuse(PackTrigger.RoomUnderFloor)).toBe(
            PackRefusal.RecentlyLeft,
        );
        leave(10 * 60);
        expect(refuse()).toBe(PackRefusal.RecentlyLeft);
        expect(refuse(PackTrigger.RoomUnderFloor)).toBeNull();
    });
});

it("packs on a world's first step when it opens short, and again each 10 s while it stays short", ({
    createTestWorld,
}) => {
    const made = createTestWorld({ plugins: game.plugins });
    setUnixSeconds(made.world, start);
    const homes = listFreeSpots(made.world)
        .slice(0, 2)
        .map((spot, index) =>
            standHome(made, spot, index, { awaySeconds: 7_200 }),
        );
    fillKept(made, freeSpotReserve - 2);
    const group = readTestGroup(homes[0]);
    made.step();
    expect(homes.map((home) => home.isAlive())).toEqual([false, true]);
    //  Its members read why on their return.
    const packed = findPackedLantern(made.world, group)?.get(
        PackedLanternTrait,
    );
    expect(
        isPackedForRoom(group.get(GroupRosterTrait)!.log, packed!.outAtSeconds),
    ).toBe(true);
    for (let tick = 0; tick < 200; tick++) made.step();
    expect(homes[1].isAlive()).toBe(false);
});
