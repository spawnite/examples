// @vitest-environment node
import { bellLeadSeconds } from "../../src/night/table";
import { describe, expect, it, vi } from "vitest";
import * as core from "@spawnite/engine/core";
import { Vector3 } from "three";
import {
    box,
    CommandStatus,
    createQuery,
    dealDamage,
    definePrefab,
    HealthTrait,
    readPlayerId,
    readTickRate,
    requireAuthority,
    editTrait,
    seedRandom,
    sendCommand,
    setTrait,
    spawn,
    teleportActor,
    TransformTrait,
    type Entity,
} from "@spawnite/engine/core";
import { building, placePiece } from "@spawnite/engine/building";
import { addInventory } from "@spawnite/engine/inventory";
import {
    addPlayer,
    captureWorldForTest,
    restoreWorldForTest,
    runAuthoritativeSystemForTest,
    setTraitForTest,
    spawnBareCharacter,
} from "@spawnite/engine/testing";
import { homePieces } from "../../src/home/kit";
import { linkPieceLantern } from "../../src/home/settle";
import { levelMetres } from "../../src/home/layout";
import { giveMaterials } from "../../src/home/materials";
import { HomePiece, Material } from "../../src/home/pieces";
import { LanternTrait } from "../../src/lantern/lantern";
import { HomeWallTrait } from "../../src/night/shades";
import { SiegeShadeTrait } from "../../src/night/siege";
import { setTestGroup } from "../group/fixtures";
import { cycleSeconds, nightSeconds } from "../../src/night/clock";
import { spawnsPerStep } from "../../src/night/table";
import {
    checkSiegeSpawn,
    checkSpawn,
    readGroundHeight,
    readSpawnSearches,
    SpawnCheck,
    startSpawnSearches,
    WallFaceTrait,
    type SpawnRouteProgress,
} from "../../src/night/ground";
import { openNight, type NightScene } from "./scene";
import { writeStart } from "./startNight";

const siegeCreatures = createQuery(SiegeShadeTrait);

//  Where a shade may come out of the dark: on the navmesh's floor, not
//  inside a rock, and, for a creature that comes for a lantern, where a
//  route joins it to the lantern's foot.

const nightStart = cycleSeconds - nightSeconds;

/** A boulder of 4 m a side the navmesh cuts out and a body stands
 *  inside. */
const boulder = definePrefab("nightTestBoulder", {
    collider: { shape: box({ size: [4, 3, 4] }) },
});

/** The ring's walls, along z and along x. */
const ringSide = definePrefab("nightTestRingSide", {
    collider: { shape: box({ size: [0.4, 2, 12.4] }) },
});
/** A rock nook's sides, along z and along x, closing 4 m round its
 *  middle, half sunk so a slope leaves no gap under them. */
const nookSide = definePrefab("nightTestNookSide", {
    collider: { shape: box({ size: [0.4, 4, 4.4] }) },
});
const nookEnd = definePrefab("nightTestNookEnd", {
    collider: { shape: box({ size: [4.4, 4, 0.4] }) },
});
const ringEnd = definePrefab("nightTestRingEnd", {
    collider: { shape: box({ size: [12.4, 2, 0.4] }) },
});

describe("a shade's spawn point", () => {
    it("is clear on open floor, blocked inside a boulder, and joined to a lantern a route reaches", async () => {
        const night = await openNight({ second: nightStart });
        const y = readGroundHeight(night.world, 20, 0);
        spawn(requireAuthority(night.world), boulder, {
            position: [20, y + 1.5, 0],
        });
        //  The boulder's tiles rebake, two a tick.
        night.step(1);
        startSpawnSearches();
        expect(checkSpawn(night.world, 26, 0)).toBe(SpawnCheck.Clear);
        expect(checkSpawn(night.world, 20, 0)).toBe(SpawnCheck.Blocked);
        expect(checkSpawn(night.world, 26, 0, { x: 0, z: 0 })).toBe(
            SpawnCheck.Clear,
        );
    });

    it("is joined to a lantern a ring of walls closes off only where the route's end is one the caller takes, as a building a creature breaks", async () => {
        const night = await openNight({ second: nightStart });
        const authority = requireAuthority(night.world);
        //  Four walls 6 m out round the lantern at the origin.
        for (const [x, z, prefab] of [
            [6, 0, ringSide],
            [-6, 0, ringSide],
            [0, 6, ringEnd],
            [0, -6, ringEnd],
        ] as const)
            spawn(authority, prefab, {
                position: [x, readGroundHeight(night.world, x, z) + 1, z],
            });
        night.step(1);
        startSpawnSearches();
        expect(checkSpawn(night.world, 20, 0, { x: 0, z: 0 })).toBe(
            SpawnCheck.Unjoined,
        );
        const ends: { x: number; z: number }[] = [];
        expect(
            checkSpawn(night.world, 20, 0, { x: 0, z: 0 }, (end) => {
                ends.push({ x: end.x, z: end.z });
                return true;
            }),
        ).toBe(SpawnCheck.Clear);
        //  The route ends at the ring's outer face.
        expect(Math.hypot(ends[0].x, ends[0].z)).toBeGreaterThan(6);
        expect(Math.hypot(ends[0].x, ends[0].z)).toBeLessThan(7.5);
    });

    it("joins floor a route reaches with no route search, so open floor spends none of the step's budget", async () => {
        const night = await openNight({ second: nightStart });
        startSpawnSearches();
        const checks = Array.from({ length: 9 }, () =>
            checkSpawn(night.world, 26, 0, { x: 0, z: 0 }),
        );
        expect(checks).toEqual(Array(9).fill(SpawnCheck.Clear));
        expect(readSpawnSearches()).toBe(0);
    });

    it("reports unbuilt floor and a loading route separately from the step's budget", async () => {
        const night = await openNight({ second: nightStart });
        const lantern = night.world.queryFirst(createQuery(LanternTrait));
        if (!lantern) throw new Error("No lantern.");
        const check = (
            reportUnavailable: boolean,
            routeProgress?: SpawnRouteProgress,
        ) =>
            runAuthoritativeSystemForTest(
                { world: night.world, step: () => night.step(1 / 60) },
                (step) => {
                    startSpawnSearches();
                    return checkSiegeSpawn(step, {
                        x: 26,
                        z: 0,
                        to: { x: 0, z: 0 },
                        lantern,
                        isEndJoined: () => true,
                        routeProgress: reportUnavailable
                            ? (routeProgress ?? {
                                  remaining: null,
                                  isOtherRouteUnavailable: false,
                              })
                            : undefined,
                    });
                },
            );
        const floor = vi.spyOn(core, "isNavMeshBuilt").mockReturnValue(false);
        try {
            expect(check(true)).toBe(SpawnCheck.Unavailable);
            expect(check(false)).toBe(SpawnCheck.Spent);
        } finally {
            floor.mockRestore();
        }
        const reach = vi
            .spyOn(core, "readNavMeshReachability")
            .mockReturnValue(core.NavMeshReachability.TilesNotBuilt);
        const path = vi
            .spyOn(core, "findPath")
            .mockReturnValue({ refusal: core.WalkRefusal.TilesNotBuilt });
        try {
            expect(check(true)).toBe(SpawnCheck.Unavailable);
            expect(check(false)).toBe(SpawnCheck.Spent);
            const limited = {
                corners: [new Vector3(26, 0, 0)],
                partial: true,
                isSearchLimited: true,
            };
            path.mockReturnValue(limited);
            expect(check(true)).toBe(SpawnCheck.Spent);

            core.addTrait(
                requireAuthority(night.world),
                lantern,
                WallFaceTrait,
                {
                    x: 6,
                    y: 0,
                    z: 0,
                    isKnown: true,
                },
            );
            path.mockReturnValue({ refusal: core.WalkRefusal.NoRoute });
            path.mockReturnValueOnce(limited);
            expect(check(true)).toBe(SpawnCheck.Spent);

            const joined = {
                corners: [new Vector3(26, 0, 0), new Vector3(0, 0, 0)],
                partial: false,
                isSearchLimited: false,
            };
            path.mockReturnValueOnce(limited).mockReturnValueOnce(joined);
            expect(check(true)).toBe(SpawnCheck.Clear);

            const noRoute = { refusal: core.WalkRefusal.NoRoute };
            const waitingForTiles = { refusal: core.WalkRefusal.TilesNotBuilt };
            for (const [faceRoute, lanternRoute, expected] of [
                [noRoute, joined, SpawnCheck.Clear],
                [noRoute, noRoute, SpawnCheck.Unjoined],
                [waitingForTiles, joined, SpawnCheck.Clear],
                [waitingForTiles, noRoute, SpawnCheck.Unavailable],
            ] as const) {
                const routeProgress: SpawnRouteProgress = {
                    remaining: null,
                    isOtherRouteUnavailable: false,
                };
                let isLongSearchSpent = false;
                path.mockImplementation((_handle, { to }) => {
                    if (to.x > 3) {
                        isLongSearchSpent = true;
                        return faceRoute;
                    }
                    return isLongSearchSpent ? limited : lanternRoute;
                });
                expect(check(true, routeProgress)).toBe(SpawnCheck.Spent);
                isLongSearchSpent = false;
                expect(check(true, routeProgress)).toBe(expected);
            }

            const waitingForFace: SpawnRouteProgress = {
                remaining: null,
                isOtherRouteUnavailable: false,
            };
            path.mockReturnValueOnce(limited).mockReturnValueOnce(noRoute);
            expect(check(true, waitingForFace)).toBe(SpawnCheck.Spent);
            path.mockReturnValue(limited).mockReturnValueOnce(noRoute);
            expect(check(true, waitingForFace)).toBe(SpawnCheck.Unjoined);

            path.mockReturnValue(waitingForTiles);
            path.mockReturnValueOnce(waitingForTiles).mockReturnValueOnce(
                joined,
            );
            expect(check(true)).toBe(SpawnCheck.Clear);
            path.mockReturnValueOnce(waitingForTiles).mockReturnValueOnce(
                limited,
            );
            expect(check(true)).toBe(SpawnCheck.Spent);
            expect(check(true)).toBe(SpawnCheck.Unavailable);
            expect(check(false)).toBe(SpawnCheck.Spent);
        } finally {
            reach.mockRestore();
            path.mockRestore();
        }
    });

    it("spends the step's route searches, then answers Spent until the next step", async () => {
        const night = await openNight({ second: nightStart });
        const authority = requireAuthority(night.world);
        //  A ring of walls round the lantern, so each check searches for
        //  where its route stops.
        for (const [x, z, prefab] of [
            [6, 0, ringSide],
            [-6, 0, ringSide],
            [0, 6, ringEnd],
            [0, -6, ringEnd],
        ] as const)
            spawn(authority, prefab, {
                position: [x, readGroundHeight(night.world, x, z) + 1, z],
            });
        night.step(1);
        const check = () =>
            checkSpawn(night.world, 20, 0, { x: 0, z: 0 }, () => true);
        startSpawnSearches();
        const checks = Array.from({ length: 9 }, check);
        expect(checks.slice(0, 8)).toEqual(Array(8).fill(SpawnCheck.Clear));
        expect(checks[8]).toBe(SpawnCheck.Spent);
        startSpawnSearches();
        expect(check()).toBe(SpawnCheck.Clear);
    });
});

describe("a spawn point at a home its keeper walled in", () => {
    //  The forest edge's flattest ground in the line, about 1 m of fall
    //  over 20 m, so a low wall leaves no gap under it.
    const post = { x: 197, z: 49 };

    /** The forest edge's night at `post`'s lantern at level 11, closed by
     *  its keeper's own 16 low walls, 8 m out, the keeper inside; open,
     *  with no wall, where `isWalled` is false. */
    async function openWalledHome(isWalled = true) {
        const night = await openNight({
            second: nightStart,
            map: "forest-edge",
            lanterns: [[post.x, post.z]],
            level: 11,
        });
        const authority = requireAuthority(night.world);
        seedRandom(authority, 1);
        const character = spawnBareCharacter(night.world, {
            position: new Vector3(
                post.x + 1.5,
                readGroundHeight(night.world, post.x + 1.5, post.z),
                post.z,
            ),
            facing: 0,
            health: HealthTrait.schema,
        });
        const keeper = addPlayer(night.world, {
            name: "keeper",
            account: "keeper",
            controlled: character,
        });
        addInventory(authority, character, 16);
        giveMaterials(authority, character, { [Material.Wood]: 400 });
        const lantern = night.world.queryFirst(createQuery(LanternTrait));
        if (!lantern) throw new Error("No lantern.");
        setTrait(authority, lantern, LanternTrait, {
            planter: readPlayerId(keeper),
        });
        setTestGroup(night.world, lantern, {
            leader: readPlayerId(keeper),
            members: [readPlayerId(keeper)],
        });
        night.step(1 / 60);
        const centreX = Math.floor(post.x / 2);
        const centreZ = Math.floor(post.z / 2);
        //  A wall is 4 m, two cells: one along z stands on its cell's west
        //  edge, and one turned along x on the cell's north edge.
        const walls: [number, number, number][] = [];
        for (let along = -4; isWalled && along < 4; along += 2)
            walls.push(
                [centreX - 4, centreZ + along, 0],
                [centreX + 4, centreZ + along, 0],
                [centreX + along, centreZ - 5, 1],
                [centreX + along, centreZ + 3, 1],
            );
        for (const [x, z, quarterTurns] of walls) {
            await placeWall(night, character, { x, z, quarterTurns });
        }
        standAt(night, character, post.x + 1.5, post.z);
        //  Their tiles rebake, two a tick.
        night.step(2);
        return { night, keeper, character, walls };
    }

    /** Stands a low wall at cell `x`, `z` as the room stands a saved one,
     *  the keeper's character 2.5 m on the post's side of it: a player no
     *  longer builds the low wall. */
    async function placeWall(
        night: NightScene,
        character: Entity,
        { x, z, quarterTurns }: { x: number; z: number; quarterTurns: number },
    ) {
        standAt(
            night,
            character,
            x * 2 + Math.sign(post.x - x * 2) * 2.5,
            z * 2 + Math.sign(post.z - z * 2) * 2.5,
        );
        night.step(0.5);
        const placed = runAuthoritativeSystemForTest(
            { world: night.world, step: () => night.step(1 / 60) },
            (step) => {
                const result = placePiece(step, homePieces[HomePiece.LowWall], {
                    cell: [
                        x,
                        Math.round(
                            readGroundHeight(night.world, x * 2, z * 2) /
                                levelMetres,
                        ),
                        z,
                    ],
                    quarterTurns,
                });
                if (result.entity) linkPieceLantern(step, result.entity);
                return result;
            },
        );
        night.step(1 / 60);
        expect(placed.refusal).toBeUndefined();
    }

    /** Stands `character`'s feet at `x`, `z` on the ground. */
    function standAt(
        night: NightScene,
        character: Entity,
        x: number,
        z: number,
    ) {
        const authority = requireAuthority(night.world);
        editTrait(authority, character, TransformTrait).position.set(
            x,
            readGroundHeight(night.world, x, z),
            z,
        );
        teleportActor(authority, character);
    }

    /** Whether a route's end stands at one of the keeper's walls, as a
     *  siege's route stops short at one. */
    const isAtPiece = (night: NightScene) => (end: { x: number; z: number }) =>
        night.world
            .query(createQuery(HomeWallTrait, TransformTrait))
            .some((piece) => {
                const at = piece.get(TransformTrait)!.position;
                return Math.hypot(at.x - end.x, at.z - end.z) <= 3;
            });

    /** One tick's 8 checks from points 34 m out round the post, as the
     *  siege makes them. */
    function checkTick(night: NightScene, turn: number) {
        const lantern = night.world.queryFirst(createQuery(LanternTrait));
        if (!lantern) throw new Error("No lantern.");
        startSpawnSearches();
        return runAuthoritativeSystemForTest(
            { world: night.world, step: () => night.step(1 / 60) },
            (step) =>
                Array.from({ length: spawnsPerStep }, (_, index) => {
                    const angle = turn + index * 0.7;
                    return checkSiegeSpawn(step, {
                        x: post.x + Math.cos(angle) * 34,
                        z: post.z + Math.sin(angle) * 34,
                        to: post,
                        lantern,
                        isEndJoined: isAtPiece(night),
                    });
                }),
        );
    }

    //  A route search to the lantern took about 1.6 ms a check at an open
    //  home, 8 a tick; the floor's island answers with none.
    it("answers every check of a tick at an open home with no route search", async () => {
        const { night } = await openWalledHome(false);
        for (let turn = 0; turn < 3; turn++) {
            expect(checkTick(night, turn)).toEqual(
                Array(spawnsPerStep).fill(SpawnCheck.Clear),
            );
            expect(readSpawnSearches()).toBe(0);
        }
    }, 120_000);

    //  A world's waves come out over several ticks rather than one.
    it("brings out at most spawnsPerStep siege creatures a step, then answers Spent until the next step", async () => {
        const { night } = await openWalledHome(false);
        const lantern = night.world.queryFirst(createQuery(LanternTrait))!;
        const checks = (count: number) =>
            runAuthoritativeSystemForTest(
                { world: night.world, step: () => night.step(1 / 60) },
                (step) => {
                    startSpawnSearches();
                    return Array.from({ length: count }, (_, index) =>
                        checkSiegeSpawn(step, {
                            x: post.x + Math.cos(index * 0.7) * 34,
                            z: post.z + Math.sin(index * 0.7) * 34,
                            to: post,
                            lantern,
                            isEndJoined: isAtPiece(night),
                            routeProgress: {
                                remaining: null,
                                isOtherRouteUnavailable: false,
                            },
                        }),
                    );
                },
            );
        expect(checks(spawnsPerStep + 1)).toEqual([
            ...Array(spawnsPerStep).fill(SpawnCheck.Clear),
            SpawnCheck.Spent,
        ]);
        expect(checks(1)).toEqual([SpawnCheck.Clear]);
    }, 120_000);

    //  The first check floods the map for the wall's face; every later
    //  one reads the face's island rather than routing to it.
    it("answers every check of a tick, the first finding the wall's face and the rest reading its island", async () => {
        const { night } = await openWalledHome();
        for (let turn = 0; turn < 3; turn++) {
            expect(checkTick(night, turn)).toEqual(
                Array(spawnsPerStep).fill(SpawnCheck.Clear),
            );
            expect(readSpawnSearches()).toBe(turn === 0 ? 1 : 0);
        }
    }, 120_000);

    it("answers every check of a tick after a wall is taken down, and after it is built again", async () => {
        const { night, character, walls } = await openWalledHome();
        expect(checkTick(night, 0)).toEqual(
            Array(spawnsPerStep).fill(SpawnCheck.Clear),
        );
        //  One wall down: the ring opens, so a route reaches the post.
        const pieces = createQuery(HomeWallTrait, TransformTrait);
        const [taken] = night.world.query(pieces);
        const at = taken.get(TransformTrait)!.position;
        const cell = walls.find(([x, z, quarterTurns]) =>
            quarterTurns === 0
                ? at.x === x * 2 && at.z === z * 2 + 2
                : at.x === x * 2 + 2 && at.z === (z + 1) * 2,
        );
        if (!cell) throw new Error("No taken wall's cell.");
        //  The keeper 2.5 m on the post's side of it, in the hammer's reach.
        standAt(
            night,
            character,
            at.x + Math.sign(post.x - at.x) * 2.5,
            at.z + Math.sign(post.z - at.z) * 2.5,
        );
        night.step(0.5);
        const removed = sendCommand(night.world, building.commands.remove, {
            piece: taken,
            store: false,
        });
        night.step(1 / 60);
        expect(await removed).toMatchObject({ status: CommandStatus.Accepted });
        night.step(2);
        expect(checkTick(night, 1)).toEqual(
            Array(spawnsPerStep).fill(SpawnCheck.Clear),
        );
        //  Built again: the tick's first check finds the face once more,
        //  and the other seven route to it.
        await placeWall(night, character, {
            x: cell[0],
            z: cell[1],
            quarterTurns: cell[2],
        });
        standAt(night, character, post.x + 1.5, post.z);
        night.step(2);
        expect(checkTick(night, 2)).toEqual(
            Array(spawnsPerStep).fill(SpawnCheck.Clear),
        );
    }, 180_000);

    //  A start the face does not join says nothing of the face, so the
    //  next tick still routes to it rather than flooding the map again.
    it("keeps the wall's face after a check from floor the face does not join", async () => {
        const { night } = await openWalledHome();
        expect(checkTick(night, 0)).toEqual(
            Array(spawnsPerStep).fill(SpawnCheck.Clear),
        );
        //  A nook of rock 50 m out, closed on its own, whose floor no
        //  route from outside reaches.
        const nook = { x: post.x - 50, z: post.z };
        const authority = requireAuthority(night.world);
        for (const [x, z, prefab] of [
            [nook.x + 2, nook.z, nookSide],
            [nook.x - 2, nook.z, nookSide],
            [nook.x, nook.z + 2, nookEnd],
            [nook.x, nook.z - 2, nookEnd],
        ] as const)
            spawn(authority, prefab, {
                position: [x, readGroundHeight(night.world, x, z), z],
            });
        night.step(2);
        const lantern = night.world.queryFirst(createQuery(LanternTrait))!;
        const shelf = runAuthoritativeSystemForTest(
            { world: night.world, step: () => night.step(1 / 60) },
            (step) => {
                startSpawnSearches();
                return checkSiegeSpawn(step, {
                    ...nook,
                    to: post,
                    lantern,
                    isEndJoined: isAtPiece(night),
                });
            },
        );
        expect(shelf).toBe(SpawnCheck.Unjoined);
        //  Forgotten, the next tick's first check would flood the map
        //  for it again with the tick's one long search.
        expect(lantern.get(WallFaceTrait)?.isKnown).toBe(true);
        expect(checkTick(night, 1)).toEqual(
            Array(spawnsPerStep).fill(SpawnCheck.Clear),
        );
    }, 120_000);

    //  The face is the room's own state, so a continue from a checkpoint
    //  reads it as the room did and answers the same tick alike.
    it("answers the tick after a checkpoint's restore as the room did", async () => {
        const { night } = await openWalledHome();
        checkTick(night, 0);
        const checkpoint = captureWorldForTest(night.world);
        expect(checkpoint.skipped.map(({ trait }) => trait)).not.toContain(
            "nightWallFace",
        );
        const room = checkTick(night, 1);
        const lantern = night.world.queryFirst(createQuery(LanternTrait))!;
        //  A later night forgot the face.
        setTraitForTest(lantern, WallFaceTrait, {
            isKnown: false,
        });
        expect(restoreWorldForTest(night.world, checkpoint).problems).toEqual(
            [],
        );
        expect(checkTick(night, 1)).toEqual(room);
        expect(room).toEqual(Array(spawnsPerStep).fill(SpawnCheck.Clear));
    }, 120_000);

    //  A walled home's siege brought one creature out a tick: the check
    //  after the long one answered `Spent`, which ends the step's pass.
    it("brings a wave out at its own rate, more than one creature a tick", async () => {
        const { night, keeper } = await openWalledHome();
        writeStart(night.world, keeper);
        night.step(bellLeadSeconds + 1 / 60);
        const tick = 1 / readTickRate(night.world);
        const seen = new Set<Entity>();
        let most = 0;
        for (let step = 0; step < 10 / tick; step++) {
            let fresh = 0;
            for (const creature of night.world.query(siegeCreatures))
                if (!seen.has(creature)) {
                    seen.add(creature);
                    fresh++;
                }
            most = Math.max(most, fresh);
            for (const creature of night.world.query(siegeCreatures))
                dealDamage(requireAuthority(night.world), creature, {
                    amount: 100_000,
                });
            night.step(tick);
        }
        expect(seen.size).toBeGreaterThan(0);
        expect(most).toBeGreaterThan(1);
    }, 180_000);
});
