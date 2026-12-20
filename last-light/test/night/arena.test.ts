// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import * as core from "@spawnite/engine/core";
import {
    CharacterTrait,
    createQuery,
    createSeededRandom,
    hash32,
    DownedTrait,
    findCharacter,
    readUnixSeconds,
    requireAuthority,
    teleport,
    TransformTrait,
    writeCommand,
    type Entity,
    type PlayerEntity,
    type PredictedStep,
    type World,
} from "@spawnite/engine/core";
import {
    readWritableWorld,
    runAuthoritativeSystemForTest,
    runStepForTest,
    setTraitForTest,
    WorldRole,
} from "@spawnite/engine/testing";
import { characters } from "@spawnite/engine/characters";
import { addItem, countItem } from "@spawnite/engine/inventory";
import { HealItem, HealUseTrait, readHealInUse } from "../../src/deep/heals";
import { writeUse } from "../quickUse/use";
import { readGroundHeight } from "../../src/night/ground";
import { readLanternLights } from "../../src/night/lanterns";
import { night as nightPlugin } from "../../src/night/night.plugin";
import * as landing from "../../src/night/landing";
import * as siegeRules from "../../src/night/siege";
import {
    isDefender,
    SealedRosterTrait,
    SiegeAccess,
    SiegeStage,
    SiegeTrait,
} from "../../src/night/siege";
import { arenaPastRim } from "../../src/night/table";
import { type NightScene } from "./scene";
import { joinPlayer, openWardNight, stepToFirstWave, tick } from "./wardNight";
import { holdArena, steerArena } from "../../src/night/arena";
import { arenaRiseClear } from "../../src/night/table";
import { arrival } from "../../src/night/arrival";
import { writeStart } from "./startNight";

//  The cases below are hand-placed on a level-1 wall 32 m round: a 12 m
//  light and the 20 m past it. They test the arena's geometry, which no
//  light's size changes, so the level-1 light stays 12 m here.
vi.mock("../../src/lantern/land", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../src/lantern/land")>()),
    firstLightRadius: 12,
}));

//  The home night's arena on what a page predicts, on a slope, and beside
//  a neighbour's arena.

const sieges = createQuery(SiegeTrait);

const characterOf = (night: NightScene, player: PlayerEntity) => {
    const character = findCharacter(night.world, player);
    if (!character) throw new Error("No character.");
    return character;
};

/** Stands `entity` at `x`, `y`, `z` and steps a tick. */
function place(night: NightScene, entity: Entity, x: number, z: number, y = 0) {
    runAuthoritativeSystemForTest(
        { world: night.world, step: () => tick(night) },
        (step) => teleport(step, entity, { position: { x, y, z } }),
    );
}

/** The siege of the lantern at `x`, `z`. */
function findSiegeAt(night: NightScene, x: number, z: number) {
    return night.world.query(sieges).find((siege) => {
        const lantern = siege.get(SiegeTrait)?.lantern;
        const at = lantern?.get(TransformTrait)?.position;
        return at !== undefined && at.x === x && at.z === z;
    });
}

describe("the home night's arena", () => {
    it("places the same defender back inside the wall in the room and on the page", async () => {
        const { night, players } = await openWardNight(1, undefined, {
            role: WorldRole.Room,
        });
        const defender = characterOf(night, players[0]);
        const [light] = readLanternLights(night.world);
        const wall = light.radius + arenaPastRim;
        place(night, defender, light.x + wall - 1, light.z);
        const page = await night.joinPage({ player: players[0] });
        page.receive();
        const pageDefender = page.findPageEntity(defender);
        if (!pageDefender) throw new Error("The page holds no defender.");
        const walkers = createQuery(CharacterTrait);
        const crossWall = (world: World, target: Entity) => {
            runStepForTest(readWritableWorld(world), (step) => {
                steerArena(step);
                step.readEachPredicted(walkers, (_, character) => {
                    if (character !== target) return;
                    teleport(step, character, {
                        position: { x: light.x + wall + 1, y: 0, z: light.z },
                    });
                });
                holdArena(step);
            });
            return target.get(TransformTrait)?.position.x ?? Infinity;
        };
        const inRoom = crossWall(night.world, defender);
        const onPage = crossWall(page.world, pageDefender);
        expect(inRoom).toBeLessThan(light.x + wall);
        expect(inRoom).toBeGreaterThan(light.x + wall - 1);
        expect(onPage).toBe(inRoom);
    }, 60_000);

    it("tells a page the list its bell fixed, so the page's arena keeps a player off it outside as the room does", async () => {
        const { night } = await openWardNight(2, undefined, {
            role: WorldRole.Room,
        });
        const siege = night.world.queryFirst(sieges);
        if (!siege) throw new Error("No siege.");
        const stranger = joinPlayer(night, "stranger", 60, 0);
        tick(night);
        const page = await night.joinPage({ player: stranger });
        page.receive();
        const pageSiege = page.findPageEntity(siege);
        if (!pageSiege) throw new Error("The page holds no siege.");
        expect(isDefender(pageSiege, "p1")).toBe(true);
        expect(isDefender(pageSiege, "stranger")).toBe(false);
    }, 60_000);

    it("stands a player it keeps out on the ground at the wall, on a slope", async () => {
        const { night } = await openWardNight(1, undefined, {
            map: "forest-edge",
        });
        const [light] = readLanternLights(night.world);
        const wall = light.radius + arenaPastRim;
        //  The way out along which the ground at the wall stands farthest
        //  from the ground 10 m from the post.
        let way = 0;
        let rise = 0;
        for (let turn = 0; turn < 36; turn++) {
            const angle = (turn / 36) * Math.PI * 2;
            const at = (reach: number) =>
                readGroundHeight(
                    night.world,
                    light.x + Math.cos(angle) * reach,
                    light.z + Math.sin(angle) * reach,
                );
            if (Math.abs(at(wall) - at(10)) > Math.abs(rise)) {
                way = angle;
                rise = at(wall) - at(10);
            }
        }
        expect(Math.abs(rise)).toBeGreaterThan(1);
        //  A group-only night keeps a stranger out from its first wave.
        const stranger = joinPlayer(night, "stranger", 60, 60);
        tick(night);
        const x = light.x + Math.cos(way) * 10;
        const z = light.z + Math.sin(way) * 10;
        const character = characterOf(night, stranger);
        place(night, character, x, z, readGroundHeight(night.world, x, z));
        const at = character.get(TransformTrait)?.position;
        if (!at) throw new Error("No position.");
        expect(Math.hypot(at.x - light.x, at.z - light.z)).toBeGreaterThan(
            wall,
        );
        expect(at.y).toBeCloseTo(readGroundHeight(night.world, at.x, at.z), 1);
    }, 120_000);

    it("never stands a defender inside its own night's arena out of a neighbour's", async () => {
        //  Both bells ring together, so both first waves open at once.
        const { night, players } = await openWardNight(
            1,
            [
                [0, 0],
                [41, 0],
            ],
            { isInLead: true },
        );
        const neighbour = joinPlayer(night, "neighbour", 41, 2);
        writeStart(night.world, neighbour);
        tick(night);
        stepToFirstWave(night);
        expect(findSiegeAt(night, 0, 0)?.get(SiegeTrait)?.stage).toBe(
            SiegeStage.Wave,
        );
        expect(findSiegeAt(night, 41, 0)?.get(SiegeTrait)?.stage).toBe(
            SiegeStage.Wave,
        );
        const [light, nextLight] = readLanternLights(night.world);
        //  15 m from its own post, inside the neighbour's wall too.
        expect(41 - 15).toBeLessThan(nextLight.radius + arenaPastRim);
        expect(15).toBeLessThan(light.radius + arenaPastRim);
        const character = characterOf(night, players[0]);
        place(night, character, 15, 0);
        tick(night);
        expect(character.has(DownedTrait)).toBe(false);
        expect(character.get(TransformTrait)?.position.x).toBeCloseTo(15, 1);
    }, 60_000);
    it("stands a defender just past their own wall back at it before any neighbour's wall keeps them out", async () => {
        //  The home at the origin rings group only, so it keeps the
        //  neighbour's defender out.
        const { night } = await openWardNight(
            1,
            [
                [0, 0],
                [41, 0],
            ],
            { isInLead: true, access: SiegeAccess.GroupOnly },
        );
        const neighbour = joinPlayer(night, "neighbour", 41, 2);
        writeStart(night.world, neighbour);
        tick(night);
        stepToFirstWave(night);
        expect(findSiegeAt(night, 0, 0)?.get(SiegeTrait)?.stage).toBe(
            SiegeStage.Wave,
        );
        const next = findSiegeAt(night, 41, 0);
        expect(next?.get(SiegeTrait)?.stage).toBe(SiegeStage.Wave);
        //  The neighbour defends its own night alone.
        const home = findSiegeAt(night, 0, 0);
        if (!home || !next) throw new Error("No sieges.");
        expect(isDefender(next, "neighbour")).toBe(true);
        expect(isDefender(home, "neighbour")).toBe(false);
        const [light, nextLight] = readLanternLights(night.world);
        const nextWall = nextLight.radius + arenaPastRim;
        //  0.2 m past its own wall, toward the home, inside the home's.
        const x = 41 - nextWall - 0.2;
        expect(x).toBeLessThan(light.radius + arenaPastRim);
        const character = characterOf(night, neighbour);
        place(night, character, x, 0);
        tick(night);
        expect(character.get(TransformTrait)?.position.x).toBeCloseTo(
            41 - nextWall + 0.02,
            1,
        );
    }, 60_000);
    it("stands a defender just past their own wall back at it, their own night visited first", async () => {
        //  The neighbour rings group only, so it keeps the home's defender
        //  out; the home's night, rung first, is the arena read first.
        const { night, players } = await openWardNight(
            1,
            [
                [0, 0],
                [41, 0],
            ],
            { isInLead: true },
        );
        const neighbour = joinPlayer(night, "neighbour", 41, 2);
        writeStart(night.world, neighbour);
        tick(night);
        stepToFirstWave(night);
        const home = findSiegeAt(night, 0, 0);
        const next = findSiegeAt(night, 41, 0);
        if (!home || !next) throw new Error("No sieges.");
        expect(home.get(SiegeTrait)?.stage).toBe(SiegeStage.Wave);
        expect(next.get(SiegeTrait)?.stage).toBe(SiegeStage.Wave);
        expect(isDefender(home, "p0")).toBe(true);
        expect(isDefender(next, "p0")).toBe(false);
        const [light, nextLight] = readLanternLights(night.world);
        const wall = light.radius + arenaPastRim;
        //  0.2 m past its own wall, toward the neighbour, inside its wall.
        const x = wall + 0.2;
        expect(41 - x).toBeLessThan(nextLight.radius + arenaPastRim);
        const character = characterOf(night, players[0]);
        place(night, character, x, 0);
        tick(night);
        expect(character.get(TransformTrait)?.position.x).toBeCloseTo(
            wall - 0.02,
            1,
        );
    }, 60_000);
});

describe("the arena's start", () => {
    it("holds its defenders at the coming line from the bell, keeps everyone off its list out from the bell, and stands nobody on the line while the wall rises", async () => {
        const { night, players } = await openWardNight(1, undefined, {
            isInLead: true,
        });
        const [light] = readLanternLights(night.world);
        const wall = light.radius + arenaPastRim;
        const defender = characterOf(night, players[0]);
        const stranger = characterOf(
            night,
            joinPlayer(night, "stranger", 60, 60),
        );
        tick(night);
        const away = (character: Entity) => {
            const at = character.get(TransformTrait)?.position;
            if (!at) throw new Error("No position.");
            return Math.hypot(at.x - light.x, at.z - light.z);
        };
        //  Before the wall rises, the night's own defender is held at the
        //  coming line, and a stranger inside is stood outside at once:
        //  the circle closed at the bell.
        place(night, defender, light.x + wall + 1, light.z);
        place(night, stranger, light.x - 10, light.z);
        expect(away(defender)).toBeCloseTo(wall - 0.02, 1);
        expect(away(stranger)).toBeGreaterThanOrEqual(wall);
        //  From its rise, the defender is held in and the stranger kept
        //  out, each clear of the rising wall.
        night.step(arrival.wall.from);
        expect(away(defender)).toBeCloseTo(wall - arenaRiseClear, 1);
        expect(away(stranger)).toBeCloseTo(wall + arenaRiseClear, 1);
        //  One on the line, inside it, steps to its near side.
        place(night, defender, light.x + wall - 0.5, light.z);
        expect(away(defender)).toBeCloseTo(wall - arenaRiseClear, 1);
        //  Once it stands, the line is the wall's own.
        night.step(arrival.wall.to - arrival.wall.from);
        place(night, defender, light.x + wall - 0.5, light.z);
        expect(away(defender)).toBeCloseTo(wall - 0.5, 1);
        place(night, defender, light.x + wall + 1, light.z);
        expect(away(defender)).toBeCloseTo(wall - 0.02, 1);
    }, 60_000);
});

describe("a defender who runs from the bell", () => {
    it("is held at the coming line before the wall rises, with no jump", async () => {
        const { night, players } = await openWardNight(1, undefined, {
            isInLead: true,
        });
        const [light] = readLanternLights(night.world);
        const wall = light.radius + arenaPastRim;
        const defender = characterOf(night, players[0]);
        const bellAt = readUnixSeconds(night.world);
        let at = light.radius;
        //  A sprint outward, 0.21 m a tick, from the light's edge to past
        //  the coming line, all before the wall rises at 4 s.
        for (let step = 0; step < 100; step++) {
            place(night, defender, light.x + at + 0.21, light.z);
            const now = defender.get(TransformTrait)?.position;
            if (!now) throw new Error("No position.");
            const away = Math.hypot(now.x - light.x, now.z - light.z);
            expect(away).toBeLessThanOrEqual(wall);
            expect(Math.abs(away - at)).toBeLessThan(0.5);
            at = away;
        }
        expect(at).toBeCloseTo(wall, 0);
        expect(readUnixSeconds(night.world)).toBeLessThan(
            bellAt + arrival.wall.from,
        );
    }, 60_000);
});

describe("a neighbour's rising wall", () => {
    it("never stands a defender their own night holds out of it", async () => {
        //  Two homes 50 m apart, each arena 32 m round: the home's wall
        //  stands as the neighbour's rises.
        const { night, players } = await openWardNight(
            1,
            [
                [0, 0],
                [50, 0],
            ],
            { isInLead: true },
        );
        night.step(arrival.wall.to + 0.5);
        const neighbour = joinPlayer(night, "neighbour", 52, 0);
        tick(night);
        writeStart(night.world, neighbour);
        tick(night);
        night.step(arrival.wall.from + 0.5);
        const next = findSiegeAt(night, 50, 0);
        expect(next?.get(SiegeTrait)?.stage).toBe(SiegeStage.Ready);
        const [light] = readLanternLights(night.world);
        const wall = light.radius + arenaPastRim;
        //  Inside both arenas, within 2 m of the rising wall's line.
        const defender = characterOf(night, players[0]);
        place(night, defender, 25, 19.9);
        for (let step = 0; step < 3; step++) {
            tick(night);
            const at = defender.get(TransformTrait)?.position;
            if (!at) throw new Error("No position.");
            expect(Math.hypot(at.x, at.z)).toBeLessThanOrEqual(wall);
            expect(at.x).toBeCloseTo(25, 1);
        }
    }, 60_000);

    it.each([
        [
            "the neighbour's wall rises by the home's standing one",
            50,
            false,
            25,
            19.9,
            4,
        ],
        ["both walls rise at once", 50, true, 25, 19.9, 4],
        //  3 cm past the home's rim, inside the neighbour's.
        ["both rise, one rim crossed", 50, true, 25.1, 19.9, 4],
        //  3 cm past the neighbour's rim, inside the home's.
        ["both rise, the other rim crossed", 50, true, 24.9, 19.9, 4],
        //  Walls whose 2 m insides barely meet: the corner inside both lies
        //  9 m off, a step out of one wall 2 m.
        ["both rise, insides barely meeting", 59.99, true, 30.2, 10, 4],
        //  Inside the standing home, 1.5 m outside the rising neighbour:
        //  a step along the home's rim clears it, where its 2 m inside lies
        //  4 m off.
        [
            "by a standing wall, outside the rising one",
            40,
            false,
            18.75,
            25.92,
            1,
        ],
        //  Just outside both rising walls: the nearest wall alone would
        //  stand them on the other's line.
        ["outside both rising walls", 62, true, 30.95, 8.3, 3],
        //  Just outside the standing home and the rising neighbour: the
        //  home's wall alone would stand them 35 cm off the rising line.
        ["outside a standing wall and a rising one", 63, false, 31.4, 6.5, 3],
        //  Just past the hold's reach of the neighbour's wall, whose line
        //  the home's 2 m inside would still stand them on.
        ["just past one wall's reach", 30, true, 14.953, 31.634, 6],
    ])(
        "stands a defender on both rosters clear of every rising line, in a night they defend, in one move: %s",
        async (_, gap, isBothRising, along, across, most) => {
            const { holdAt } = await openTwoRosters(
                gap,
                isBothRising ? "rising" : "neighbour rising",
            );
            const at = holdAt(along, across);
            const lines = isBothRising
                ? [at.fromHome - at.homeWall, at.fromNext - at.nextWall]
                : [at.fromNext - at.nextWall];
            //  The teleport pushes the character clear of what it lands in,
            //  a few centimetres on the meadow.
            for (const past of lines)
                expect(Math.abs(past)).toBeGreaterThanOrEqual(
                    arenaRiseClear - 0.1,
                );
            expect(
                Math.min(at.fromHome - at.homeWall, at.fromNext - at.nextWall),
            ).toBeLessThanOrEqual(0.1);
            expect(
                Math.hypot(at.along - along, at.across - across),
            ).toBeLessThan(most);
        },
        60_000,
    );
});

describe("a defender on two rosters", () => {
    it.each([
        //  The hold's reaches overlap, the walls do not.
        ["walls apart", 66, 32.1, 0],
        //  The walls overlap by a centimetre: 13 cm past both, 3 m off the
        //  line between the posts.
        ["walls barely overlapping", 63.99, 31.995, 3],
    ])(
        "stands one who steps out of both arenas back at the nearer wall: %s",
        async (_, gap, along, across) => {
            const { defender, wall, placeAt, readAt } = await openTwoRosters(
                gap,
                "standing",
            );
            placeAt(along - 0.2, across);
            placeAt(along, across);
            const at = readAt(defender);
            expect(at.fromHome).toBeLessThanOrEqual(wall);
            expect(at.fromHome).toBeCloseTo(wall, 1);
        },
        60_000,
    );

    it("holds one at the coming line in both leads with no long move", async () => {
        const { defender, wall, placeAt, readAt } = await openTwoRosters(
            2 * 32 - 0.1,
            "lead",
        );
        //  Inside the home's line, outside the neighbour's, within its
        //  hold's reach, then a 10 cm step past the home's line: the
        //  neighbour's wall never pulls them to where the two lines cross,
        //  6.7 m off.
        for (const along of [30.9, 31]) {
            placeAt(along, 8);
            const at = readAt(defender);
            expect(at.fromHome).toBeLessThanOrEqual(wall);
            expect(Math.hypot(at.along - along, at.across - 8)).toBeLessThan(
                0.1,
            );
        }
    }, 60_000);
});

describe("the hold's reads of the sieges", () => {
    //  Locks where the hold stands three walkers over drawn places by two
    //  arenas: a defender on both rosters, the neighbour's defender and a
    //  stranger. Every sixth round stands the defender exactly between the
    //  two posts, a tie between its homes. From round 12 the next night's
    //  roster names the defender no more, and from round 18 the next night
    //  names a roster whose record has not arrived, as a page can hold
    //  one. Each tick is read, those two included. The digests pin these
    //  reads at the current wall timings.
    it.each([
        ["lead", "a083c3"],
        ["rising", "j3kgdd"],
        ["standing", "1x75oiz"],
    ] as const)(
        "stands every walker where it stood, tick by tick, in the %s",
        async (timing, digest) => {
            const opened = await openTwoRosters(60, timing);
            const { night, defender, neighbour } = opened;
            const stranger = characterOf(
                night,
                joinPlayer(night, "stranger", -20, 20),
            );
            tick(night);
            const walkers = [defender, neighbour, stranger];
            const draw = createSeededRandom(7);
            const read: string[] = [];
            const readAll = () => {
                for (const walker of walkers) {
                    const at = walker.get(TransformTrait)?.position;
                    read.push(`${at?.x.toFixed(4)},${at?.z.toFixed(4)}`);
                }
            };
            const drawn: [number, number][] = [];
            let held = 0;
            for (let round = 0; round < 24; round++) {
                if (round === 12) {
                    opened.leaveNextRoster();
                    readAll();
                    expect(opened.isDefenderOnNext()).toBe(false);
                }
                if (round === 18) {
                    opened.loseNextRoster();
                    readAll();
                }
                runAuthoritativeSystemForTest(
                    { world: night.world, step: () => tick(night) },
                    (step) => {
                        drawn.length = 0;
                        for (const [index, walker] of walkers.entries()) {
                            let x = -21.2 + (draw() - 0.5) * 90;
                            let z = 21.2 + (draw() - 0.5) * 90;
                            //  The middle of the line between the posts,
                            //  equally far from both.
                            if (index === 0 && round % 6 === 0)
                                [x, z] = opened.middle;
                            drawn.push([x, z]);
                            teleport(step, walker, {
                                position: {
                                    x,
                                    y: readGroundHeight(night.world, x, z),
                                    z,
                                },
                            });
                        }
                    },
                );
                readAll();
                tick(night);
                for (const [index, walker] of walkers.entries()) {
                    const at = walker.get(TransformTrait)?.position;
                    const [x, z] = drawn[index];
                    if (at && Math.hypot(at.x - x, at.z - z) > 0.5) held++;
                }
                readAll();
            }
            //  The hold moved a walker in about one draw of three.
            expect(held).toBeGreaterThan(20);
            expect(hash32(read.join(";")).toString(36)).toBe(digest);
        },
        120_000,
    );

    //  Locks the steer's pushes and the hold's landings over the same three
    //  walkers, each walking at its own drawn velocity each round and every
    //  fourth round knocked away from its nearer post at a knockback's
    //  priority, so the defender on both rosters and the stranger cross a
    //  wall. The digests pin the walker, velocity and landing of each push
    //  and teleport made in the ticks the test steps.
    it.each([
        ["lead", "wzz8br"],
        ["rising", "iw8s82"],
        ["standing", "wzz8br"],
    ] as const)(
        "pushes and lands the same walkers at the same places, walked and knocked, in the %s",
        async (timing, digest) => {
            const opened = await openTwoRosters(60, timing);
            const { night, defender, neighbour, middle } = opened;
            const stranger = characterOf(
                night,
                joinPlayer(night, "stranger", -20, 20),
            );
            tick(night);
            //  The defender 30 m from the home's post, away from the next, and
            //  the neighbour 30 m past the next post, away from the home's.
            const posts = [
                { x: 0, z: 0 },
                { x: 2 * middle[0], z: 2 * middle[1] },
            ];
            place(night, defender, -middle[0], -middle[1]);
            place(night, neighbour, 3 * middle[0], 3 * middle[1]);
            const walkers = [defender, neighbour, stranger];
            const draw = createSeededRandom(11);
            const calls: string[] = [];
            let isTestWriting = false;
            const nameOf = (entity: unknown) =>
                walkers.indexOf(entity as Entity);
            const { pushCharacter, teleport: realTeleport } = core;
            const push = vi
                .spyOn(core, "pushCharacter")
                .mockImplementation((step, character, given) => {
                    if (!isTestWriting)
                        calls.push(
                            `p${nameOf(character)}:${given.velocity.x.toFixed(4)},${given.velocity.z.toFixed(4)}`,
                        );
                    return pushCharacter(step, character, given);
                });
            const move = vi.spyOn(core, "teleport").mockImplementation(((
                step: never,
                entity: Entity,
                given: Parameters<typeof realTeleport>[2],
            ) => {
                if (!isTestWriting)
                    calls.push(
                        `t${nameOf(entity)}:${given.position?.x.toFixed(4)},${given.position?.z.toFixed(4)}`,
                    );
                return realTeleport(step, entity, given);
            }) as typeof realTeleport);
            try {
                for (let round = 0; round < 24; round++) {
                    runAuthoritativeSystemForTest(
                        { world: night.world, step: () => tick(night) },
                        (step) => {
                            isTestWriting = true;
                            try {
                                for (const walker of walkers) {
                                    const at =
                                        walker.get(TransformTrait)?.position;
                                    if (!at) continue;
                                    const isKnock = round % 4 === 3;
                                    const [post] = [...posts].sort(
                                        (a, b) =>
                                            Math.hypot(at.x - a.x, at.z - a.z) -
                                            Math.hypot(at.x - b.x, at.z - b.z),
                                    );
                                    const outX = at.x - post.x;
                                    const outZ = at.z - post.z;
                                    const away = Math.hypot(outX, outZ) || 1;
                                    const angle = draw() * Math.PI * 2;
                                    core.pushCharacter(step, walker, {
                                        velocity: isKnock
                                            ? {
                                                  x: (14 * outX) / away,
                                                  y: 0,
                                                  z: (14 * outZ) / away,
                                              }
                                            : {
                                                  x: 6 * Math.cos(angle),
                                                  y: 0,
                                                  z: 6 * Math.sin(angle),
                                              },
                                        seconds: isKnock ? 0.3 : 0.5,
                                        priority: isKnock ? 1 : 0,
                                    });
                                }
                            } finally {
                                isTestWriting = false;
                            }
                        },
                    );
                    for (let step = 0; step < 4; step++) tick(night);
                }
            } finally {
                push.mockRestore();
                move.mockRestore();
            }
            for (const kind of ["p", "t"])
                for (const walker of [0, 2])
                    expect(
                        calls.some((call) =>
                            call.startsWith(`${kind}${walker}:`),
                        ),
                    ).toBe(true);
            expect(hash32(calls.join(";")).toString(36)).toBe(digest);
        },
        120_000,
    );

    it("takes no writable record of a walker, in the steer or the hold", async () => {
        const { night, defender } = await openTwoRosters(60, "rising");
        place(night, defender, -10, 10);
        const passes = { update: 0, read: 0 };
        runStepForTest(readWritableWorld(night.world), (step) => {
            //  The step's passes counted, the rest of it its own.
            const counted = Object.create(step, {
                updateEachPredicted: {
                    value: (...given: never[]) => {
                        passes.update++;
                        return (
                            step.updateEachPredicted as (
                                ...given: never[]
                            ) => void
                        )(...given);
                    },
                },
                readEachPredicted: {
                    value: (...given: never[]) => {
                        passes.read++;
                        return (
                            step.readEachPredicted as (
                                ...given: never[]
                            ) => void
                        )(...given);
                    },
                },
            }) as PredictedStep;
            steerArena(counted);
            holdArena(counted);
        });
        expect(passes).toEqual({ update: 0, read: 2 });
    }, 60_000);

    it("keeps the state a landing writes: a walker it lands falling onto a walkable floor stands grounded with its fall cleared, on the same tick", async () => {
        const { night, defender, wall } = await openTwoRosters(66, "standing");
        //  Past the home's wall on the side away from the neighbour's, 3 m
        //  up and falling.
        const x = (wall + 1.5) * Math.SQRT1_2;
        const z = -(wall + 1.5) * Math.SQRT1_2;
        let landed: Record<string, unknown> | undefined;
        runAuthoritativeSystemForTest(
            { world: night.world, step: () => tick(night) },
            (step) => {
                teleport(step, defender, {
                    position: {
                        x,
                        y: readGroundHeight(night.world, x, z) + 3,
                        z,
                    },
                });
                setTraitForTest(defender, CharacterTrait, {
                    isGrounded: false,
                    verticalSpeed: -5,
                    airSeconds: 0.5,
                    jumpsSinceGrounded: 1,
                });
                holdArena(step as unknown as PredictedStep);
                const state = defender.get(CharacterTrait);
                landed = state && {
                    isGrounded: state.isGrounded,
                    verticalSpeed: state.verticalSpeed,
                    airSeconds: state.airSeconds,
                    jumpsSinceGrounded: state.jumpsSinceGrounded,
                };
            },
        );
        const at = defender.get(TransformTrait)?.position;
        expect(at && Math.hypot(at.x, at.z)).toBeLessThanOrEqual(wall);
        expect(landed).toEqual({
            isGrounded: true,
            verticalSpeed: 0,
            airSeconds: 0,
            jumpsSinceGrounded: 0,
        });
    }, 60_000);

    it("keeps the state a landing writes: a walker it lands rising keeps its rise, air and jump, and leaves its old base and drop", async () => {
        const { night, defender, neighbour, wall } = await openTwoRosters(
            66,
            "standing",
        );
        const x = (wall + 1.5) * Math.SQRT1_2;
        const z = -(wall + 1.5) * Math.SQRT1_2;
        let landed: Record<string, unknown> | undefined;
        runAuthoritativeSystemForTest(
            { world: night.world, step: () => tick(night) },
            (step) => {
                teleport(step, defender, {
                    position: {
                        x,
                        y: readGroundHeight(night.world, x, z) + 3,
                        z,
                    },
                });
                setTraitForTest(defender, CharacterTrait, {
                    isGrounded: false,
                    verticalSpeed: 4,
                    airSeconds: 0.3,
                    jumpsSinceGrounded: 1,
                    standingOn: neighbour,
                    dropHeight: 2,
                });
                holdArena(step as unknown as PredictedStep);
                const state = defender.get(CharacterTrait);
                landed = state && {
                    isGrounded: state.isGrounded,
                    verticalSpeed: state.verticalSpeed,
                    airSeconds: state.airSeconds,
                    jumpsSinceGrounded: state.jumpsSinceGrounded,
                    standingOn: state.standingOn,
                    dropHeight: state.dropHeight,
                };
            },
        );
        const at = defender.get(TransformTrait)?.position;
        expect(at && Math.hypot(at.x, at.z)).toBeLessThanOrEqual(wall);
        expect(landed).toEqual({
            isGrounded: false,
            verticalSpeed: 4,
            airSeconds: 0.3,
            jumpsSinceGrounded: 1,
            standingOn: null,
            dropHeight: null,
        });
    }, 60_000);

    it("lets a keeper the hold lands jump from the floor on the next tick, which ends a heal on its last tick unspent", async () => {
        const { night, defender, wall } = await openTwoRosters(66, "standing");
        const player = core.findCharacterPlayer(night.world, defender);
        if (!player) throw new Error("No player.");
        const writer = requireAuthority(night.world);
        addItem(writer, defender, { item: HealItem.Tonic, count: 1 });
        core.dealDamage(writer, defender, { amount: 50 });
        const seconds = 1 / core.readTickRate(night.world);
        //  Holds the keeper 3 m up inside the wall with its one jump spent,
        //  or past the wall, where the hold lands it after the move.
        const holdUp = (isPast: boolean) =>
            runAuthoritativeSystemForTest(
                { world: night.world, step: () => tick(night) },
                (step) => {
                    const away = isPast ? wall + 1.5 : wall - 6;
                    const x = away * Math.SQRT1_2;
                    const z = -away * Math.SQRT1_2;
                    teleport(step, defender, {
                        position: {
                            x,
                            y: readGroundHeight(night.world, x, z) + 3,
                            z,
                        },
                    });
                    setTraitForTest(defender, CharacterTrait, {
                        isGrounded: false,
                        verticalSpeed: -1,
                        airSeconds: 1,
                        jumpsSinceGrounded: 1,
                    });
                },
            );
        holdUp(false);
        writeUse(night.world, { player, character: defender }, HealItem.Tonic);
        holdUp(false);
        expect(readHealInUse(defender)).toBe(HealItem.Tonic);
        //  Up to the heal's last two ticks, the next one the landing's.
        for (let ticks = 0; ticks < 400; ticks++) {
            const use = core.readTrait(defender, HealUseTrait);
            if (!use?.item) throw new Error("No heal under way.");
            if (use.secondsLeft - 2 * seconds <= 0) break;
            holdUp(false);
        }
        holdUp(true);
        expect(readHealInUse(defender)).toBe(HealItem.Tonic);
        expect(defender.get(CharacterTrait)?.isGrounded).toBe(true);
        //  One tick of the heal left, the press's.
        const left = core.readTrait(defender, HealUseTrait)?.secondsLeft ?? 0;
        expect(left).toBeGreaterThan(0);
        expect(left - seconds).toBeLessThanOrEqual(0);
        core.sendPlayerInput(defender, characters.inputs.jump, true);
        tick(night);
        //  The movement launched the jump on that tick.
        expect(defender.get(CharacterTrait)?.verticalSpeed).toBeGreaterThan(0);
        expect(defender.get(CharacterTrait)?.jumpsSinceGrounded).toBe(1);
        core.sendPlayerInput(defender, characters.inputs.jump, false);
        tick(night);
        tick(night);
        expect(readHealInUse(defender)).toBeNull();
        expect(countItem(defender, HealItem.Tonic)).toBe(1);
    }, 120_000);

    it("tells no defender where a siege has no roster, or its roster no record yet", async () => {
        const { night } = await openWardNight(1);
        const siege = night.world.queryFirst(sieges);
        const lantern = siege?.get(SiegeTrait)?.lantern;
        if (!siege || !lantern) throw new Error("No siege.");
        expect(isDefender(siege, "p0")).toBe(true);
        //  A roster reference whose record has not arrived, as a page can
        //  hold one: the lantern stands in, an entity with no roster trait.
        setTraitForTest(siege, SiegeTrait, { sealedRoster: lantern });
        expect(isDefender(siege, "p0")).toBe(false);
        setTraitForTest(siege, SiegeTrait, { sealedRoster: null });
        expect(isDefender(siege, "p0")).toBe(false);
    }, 60_000);

    it("builds no siege record to tell a defender, in the steer or the hold", async () => {
        const { night, defender } = await openTwoRosters(60, "rising");
        const reads: unknown[] = [];
        runAuthoritativeSystemForTest(
            { world: night.world, step: () => tick(night) },
            (step) => {
                teleport(step, defender, {
                    position: { x: -21.2, y: 0, z: 21.2 },
                });
                //  The arena's own reads alone, not the tick's other systems.
                const get = vi.spyOn(
                    Number.prototype as unknown as {
                        get(trait: unknown): unknown;
                    },
                    "get",
                );
                try {
                    steerArena(step as unknown as PredictedStep);
                    holdArena(step as unknown as PredictedStep);
                } finally {
                    for (const [trait] of get.mock.calls)
                        if (trait === SiegeTrait || trait === SealedRosterTrait)
                            reads.push(trait);
                    get.mockRestore();
                }
            },
        );
        expect(reads).toHaveLength(0);
    }, 60_000);

    it("reads each active roster once for both predicted passes", async () => {
        const { night } = await openTwoRosters(60, "rising");
        runStepForTest(readWritableWorld(night.world), (step) => {
            const roster = vi.spyOn(siegeRules, "readSealedAccounts");
            try {
                steerArena(step);
                holdArena(step);
                expect(roster).toHaveBeenCalledTimes(2);
            } finally {
                roster.mockRestore();
            }
        });
    }, 60_000);

    it.each([
        { account: "p0", x: 2 },
        { account: "stranger", x: 60 },
    ])(
        "skips the landing region for $account at $x",
        async ({ account, x }) => {
            const { night, players } = await openWardNight(1);
            const player =
                account === "p0"
                    ? players[0]
                    : joinPlayer(night, account, x, 0);
            tick(night);
            const character = characterOf(night, player);
            teleport(requireAuthority(night.world), character, {
                position: { x, y: 0, z: 0 },
            });
            runStepForTest(readWritableWorld(night.world), (step) => {
                const before = character.get(TransformTrait)?.position.x;
                if (before === undefined) throw new Error("No feet.");
                if (account === "stranger") expect(before).toBeGreaterThan(40);
                steerArena(step);
                const legal = vi.spyOn(landing, "isLegalLanding");
                const length = vi.spyOn(core, "measureLength");
                try {
                    holdArena(step);
                    expect(legal).not.toHaveBeenCalled();
                    // The home defender needs one radial read on either row.
                    expect(length).toHaveBeenCalledTimes(1);
                    expect(character.get(TransformTrait)?.position.x).toBe(
                        before,
                    );
                } finally {
                    length.mockRestore();
                    legal.mockRestore();
                }
            });
        },
        60_000,
    );
});

/** Two homes `gap` metres apart, the neighbour's out along a clear
 *  diagonal so both stand inside the meadow, each arena 32 m round, and the home's
 *  player on both nights' rosters, at `timing` of the two walls. Places
 *  and reads `along` the line between the posts and `across` it. */
async function openTwoRosters(
    gap: number,
    timing: "lead" | "rising" | "neighbour rising" | "standing",
) {
    const ux = -Math.SQRT1_2;
    const uz = Math.SQRT1_2;
    const nextX = gap * ux;
    const nextZ = gap * uz;
    const { night, players } = await openWardNight(
        1,
        [
            [0, 0],
            [nextX, nextZ],
        ],
        { isInLead: true },
    );
    if (timing === "neighbour rising") night.step(arrival.wall.to + 0.5);
    const neighbour = joinPlayer(
        night,
        "neighbour",
        nextX - 1.5 * ux,
        nextZ - 1.5 * uz,
    );
    tick(night);
    const authority = requireAuthority(night.world);
    //  The neighbour opens its night, and the home's player, in its circle
    //  as the home's lead runs, asks onto its card before it rings.
    const nextLight = readLanternLights(night.world).find(
        ({ x, z }) => Math.abs(x - nextX) < 0.1 && Math.abs(z - nextZ) < 0.1,
    );
    if (!nextLight) throw new Error("No neighbour's lantern.");
    writeCommand(authority, neighbour, {
        command: nightPlugin.commands.openNight,
        payload: { lantern: nextLight.entity, isOpen: true },
    });
    tick(night);
    const defender = characterOf(night, players[0]);
    place(night, defender, nextX - ux, nextZ - uz);
    writeCommand(authority, players[0], {
        command: nightPlugin.commands.enrol,
        payload: {},
    });
    tick(night);
    writeStart(night.world, neighbour);
    tick(night);
    const home = findSiegeAt(night, 0, 0);
    const next = findSiegeAt(night, nextX, nextZ);
    if (!home || !next) throw new Error("No sieges.");
    expect(isDefender(home, "p0")).toBe(true);
    expect(isDefender(next, "p0")).toBe(true);
    if (timing === "rising" || timing === "neighbour rising")
        night.step(arrival.wall.from + 0.5);
    if (timing === "standing") night.step(arrival.wall.to + 0.5);
    expect(next.get(SiegeTrait)?.stage).toBe(SiegeStage.Ready);
    const [light] = readLanternLights(night.world);
    const wall = light.radius + arenaPastRim;
    expect(wall).toBe(32);
    const placeAt = (along: number, across: number) => {
        const x = along * ux - across * uz;
        const z = along * uz + across * ux;
        place(night, defender, x, z, readGroundHeight(night.world, x, z));
    };
    const readAt = (entity: Entity) => {
        const at = entity.get(TransformTrait)?.position;
        if (!at) throw new Error("No position.");
        return readPoint(at);
    };
    const readPoint = (at: { x: number; z: number }) => {
        return {
            along: at.x * ux + at.z * uz,
            across: -at.x * uz + at.z * ux,
            fromHome: Math.hypot(at.x, at.z),
            fromNext: Math.hypot(at.x - nextX, at.z - nextZ),
        };
    };
    /** Where the hold's first correction stands the defender from
     *  `along`, `across`, read before the physics settles them. */
    const holdAt = (along: number, across: number) => {
        const x = along * ux - across * uz;
        const z = along * uz + across * ux;
        let first: { x: number; z: number } | undefined;
        runAuthoritativeSystemForTest(
            { world: night.world, step: () => tick(night) },
            (step) => {
                if (first) return;
                teleport(step, defender, {
                    position: { x, y: readGroundHeight(night.world, x, z), z },
                });
                holdArena(step as unknown as PredictedStep);
                const at = defender.get(TransformTrait)?.position;
                first = at && { x: at.x, z: at.z };
            },
        );
        if (!first) throw new Error("No position.");
        //  Each wall as the hold read it, since the two homes' lights can
        //  differ.
        const walls = readLanternLights(night.world);
        const wallAt = (atX: number, atZ: number) =>
            (walls.find(
                (light) =>
                    Math.abs(light.x - atX) < 1e-6 &&
                    Math.abs(light.z - atZ) < 1e-6,
            )?.radius ?? Number.NaN) + arenaPastRim;
        return {
            ...readPoint(first),
            homeWall: wallAt(0, 0),
            nextWall: wallAt(nextX, nextZ),
        };
    };
    /** The next night's roster names the home's player no more. */
    const leaveNextRoster = () => {
        const sealedRoster = next.get(SiegeTrait)?.sealedRoster;
        const accounts = sealedRoster?.get(SealedRosterTrait)?.accounts;
        if (!sealedRoster || !accounts) throw new Error("No roster.");
        setTraitForTest(sealedRoster, SealedRosterTrait, {
            accounts: accounts.filter((account) => account !== "p0"),
        });
        tick(night);
    };
    return {
        night,
        defender,
        neighbour: characterOf(night, neighbour),
        middle: [(gap / 2) * ux, (gap / 2) * uz] as [number, number],
        leaveNextRoster,
        isDefenderOnNext: () => isDefender(next, "p0"),
        /** The next night names its lantern as its roster: an entity with
         *  no roster record. */
        loseNextRoster: () => {
            const lantern = next.get(SiegeTrait)?.lantern;
            setTraitForTest(next, SiegeTrait, { sealedRoster: lantern });
            tick(night);
        },
        wall,
        placeAt,
        readAt,
        holdAt,
    };
}
