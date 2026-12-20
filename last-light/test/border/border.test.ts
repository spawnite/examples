// @vitest-environment node
import { afterAll, describe, expect, it, vi } from "vitest";
import {
    addPlayer,
    it as worldIt,
    readHeldEvents,
    runAuthoritativeSystemForTest,
    spawnBareCharacter,
} from "@spawnite/engine/testing";
import {
    addOrSetTrait,
    defineRoom,
    GroundTrait,
    holdInput,
    measureCameraReach,
    readTickIndex,
    readWorldTick,
    requireAuthority,
    spawn,
    TransformTrait,
    writeCommand,
} from "@spawnite/engine/core";
import { game } from "../../src/game";
import { PingKind, PingSentEvent, pings } from "../../src/map/pings.plugin";
import { Color, Vector3 } from "three";
import { playCameraMask } from "../../src/border/border.plugin";
import { findAimedGround } from "../../src/map/WorldMarks";
import { readGroundHeight } from "../../src/night/ground";
import { characters } from "@spawnite/engine/characters";
import {
    borderStopInset,
    borderWidth,
    designMapValley,
    forestEdgeValley,
    gameValley,
    isClearOfValleyBorder,
    isOnValleyMap,
    readStopRadius,
    type Valley,
} from "../../src/lantern/valley";
import { isInsideStop, mapHalfSize, mapRadius } from "../../src/lantern/claims";
import {
    borderStandBack,
    borderWallCount,
    findBorderLanding,
    keepInsideBorder,
    listBorderWalls,
    readPlaceInside,
} from "../../src/border/border";
import { borderAirs, borderKeys } from "../../src/border/BorderDark";
import {
    createHeldStep,
    listBorderStepStarts,
    readBorderStep,
    readStepShare,
} from "../../src/border/darkSteps";
import { downedDistanceShare } from "../../src/camera/playLens";
import { emberReach, isEmberLineNear } from "../../src/border/emberLine";
import {
    readShellRadius,
    readSmokeShare,
    readSmokeWhole,
    readVeilColor,
    smokeDepth,
} from "../../src/border/BorderSmoke";
import { forestEdgeCamera, playLens } from "../../src/scenes/forestEdgeCamera";
import { createGroundSurface } from "@spawnite/engine/core";
import { heightfieldMapSchema, terrainMap } from "@spawnite/schema";
import valleyMap from "../../src/maps/valley.json";
import {
    Band,
    isFellableStandTree,
    isInWedge,
    listDeepSites,
    readBand,
    readSiteId,
    readValleyBand,
} from "../../src/gathering/bands";
import { forestEdge } from "../../src/maps/forestEdgeBiome";
import { findPlaytestPlace, PlaytestPlace } from "../../src/devtools/playtest";
import { listForestSites } from "../../src/gathering/forestSites";
import { NodeKind } from "../../src/gathering/kinds";
import { NodeOriginsTrait } from "../../src/gathering/nodeEntities";
import { readNodeCollider } from "../../src/gathering/nodes";
import {
    findSite,
    GatherSitesTrait,
    readWorldScatter,
} from "../../src/gathering/scatter";
import {
    isInLandmarkCut,
    landmarkSites,
    SiteKind,
} from "../../src/landmarks/sites";
import { signalReach } from "../../src/map/signals.plugin";
import { openDeepNight } from "../deep/nightScene";
import { daySecond, deepShades, readFeet } from "../deep/ceilingScene";

//  The valley's rules, hoisted over the imports, before any module reads
//  its map: the config pins the forest edge.
vi.hoisted(() => {
    vi.stubEnv("SCENE_GAME_MAP", "valley");
});
afterAll(() => {
    vi.unstubAllEnvs();
});

//  The round map's edge: the circle the valley's `radius` sets, the border
//  inside it where nothing stands or spawns, the dark that closes over it,
//  and the walls inside it that stop the character. Every case reads the radius from the valley,
//  and the pure ones run again on a valley 900 m in radius.

/** The design's valley, and a copy at another radius, so nothing reads
 *  1,200 from anywhere but the valley. */
const valleys: readonly Valley[] = [
    designMapValley,
    { ...designMapValley, radius: 900 },
];

/** Metres from the Pine of `point` on `valley`. */
const measureOut = (valley: Valley, point: { x: number; z: number }) =>
    Math.hypot(point.x - valley.pine.x, point.z - valley.pine.z);

/** Metres the play camera's eye stands behind the character at its
 *  longest, level: knocked out, at the shoulder. */
const longestReach = Math.hypot(
    playLens.distance * downedDistanceShare,
    forestEdgeCamera.shoulderOffset,
);

describe.each(valleys)("on a valley of radius $radius", (valley) => {
    const radius = valley.radius ?? 0;
    const stop = readStopRadius(valley) ?? 0;

    it("holds the map inside the circle, and what stands clear of the border", () => {
        const along = (out: number) => [out * 0.6, out * 0.8] as const;
        expect(isOnValleyMap(valley, ...along(radius - 0.5))).toBe(true);
        expect(isOnValleyMap(valley, ...along(radius + 0.5))).toBe(false);
        expect(
            isClearOfValleyBorder(valley, ...along(radius - borderWidth - 0.5)),
        ).toBe(true);
        expect(
            isClearOfValleyBorder(valley, ...along(radius - borderWidth + 0.5)),
        ).toBe(false);
        //  The square's corner inside its half size lies past the circle.
        expect(isOnValleyMap(valley, radius * 0.9, radius * 0.9)).toBe(false);
    });

    it("rings the stop, inside the circle, with walls whose faces stand on it, sagging no more than 0.1 m", () => {
        expect(stop).toBe(radius - borderStopInset);
        const walls = listBorderWalls(valley, () => 0);
        expect(walls).toHaveLength(borderWallCount);
        for (const { position, rotation, size } of walls) {
            //  Its inner face's middle on the stop.
            const out = measureOut(valley, { x: position[0], z: position[2] });
            expect(out - size[2] / 2).toBeCloseTo(stop, 6);
            //  Its thickness along its bearing.
            const bearing = Math.atan2(position[2], position[0]);
            const yaw = rotation[1];
            expect(Math.sin(yaw)).toBeCloseTo(Math.cos(bearing), 6);
            expect(Math.cos(yaw)).toBeCloseTo(Math.sin(bearing), 6);
            //  Each reaches its neighbours' tangents.
            expect(size[0] / 2).toBeGreaterThan(
                stop * Math.tan(Math.PI / borderWallCount),
            );
        }
        //  The farthest the stop lies from a wall's face: at its ends.
        const sag = stop / Math.cos(Math.PI / borderWallCount) - stop;
        expect(sag).toBeLessThan(0.1);
    });

    it("stands a body past the stop back inside it on its bearing, and leaves one inside", () => {
        for (const out of [radius + 100, stop + 1])
            expect(readPlaceInside(valley, out, 0)).toEqual({
                x: stop - borderStandBack,
                z: 0,
            });
        const corner = readPlaceInside(valley, radius, radius);
        expect(corner && measureOut(valley, corner)).toBeCloseTo(
            stop - borderStandBack,
            6,
        );
        expect(corner?.x).toBeCloseTo(corner?.z ?? 0, 6);
        expect(readPlaceInside(valley, stop - 1, 0)).toBeNull();
    });

    it("lands a body past the stop on the nearest clear floor inside it, or at the fallback where none near clears", () => {
        const line = stop - borderStandBack;
        const at = { x: valley.pine.x + radius + 50, z: valley.pine.z };
        const fallback = { x: 0, z: 75 };
        const nearest = readPlaceInside(valley, at.x, at.z);
        expect(
            findBorderLanding(valley, at.x, at.z, () => true, fallback),
        ).toEqual(nearest);
        //  The nearest place blocked, and the floor within 1 m of it, as a
        //  trunk or water would block it: the next clear floor, inside.
        const blocked = (x: number, z: number) =>
            Math.hypot(x - (nearest?.x ?? 0), z - (nearest?.z ?? 0)) <= 1;
        const next = findBorderLanding(
            valley,
            at.x,
            at.z,
            (x, z) => !blocked(x, z),
            fallback,
        );
        expect(next && measureOut(valley, next)).toBeLessThanOrEqual(
            line + 1e-6,
        );
        expect(
            next &&
                Math.hypot(
                    next.x - (nearest?.x ?? 0),
                    next.z - (nearest?.z ?? 0),
                ),
        ).toBeLessThanOrEqual(1.5);
        //  Every floor near the edge blocked: by the fallback, the spot
        //  itself where it clears, the nearest clear one round it where it
        //  does not, and none where nothing clears.
        const nearEdge = (x: number, z: number) =>
            measureOut(valley, { x, z }) > stop - 20;
        expect(
            findBorderLanding(
                valley,
                at.x,
                at.z,
                (x, z) => !nearEdge(x, z),
                fallback,
            ),
        ).toEqual(fallback);
        const besideSpawn = findBorderLanding(
            valley,
            at.x,
            at.z,
            (x, z) =>
                !nearEdge(x, z) &&
                Math.hypot(x - fallback.x, z - fallback.z) > 1,
            fallback,
        );
        expect(
            besideSpawn &&
                Math.hypot(
                    besideSpawn.x - fallback.x,
                    besideSpawn.z - fallback.z,
                ),
        ).toBeCloseTo(Math.hypot(1, 0.5), 6);
        //  The spawn window reaches 12 m and no farther.
        const onlyAt =
            (spot: { x: number; z: number }) => (x: number, z: number) =>
                !nearEdge(x, z) && Math.hypot(x - spot.x, z - spot.z) < 0.01;
        const twelve = { x: fallback.x, z: fallback.z + 12 };
        expect(
            findBorderLanding(valley, at.x, at.z, onlyAt(twelve), fallback),
        ).toEqual(twelve);
        expect(
            findBorderLanding(
                valley,
                at.x,
                at.z,
                onlyAt({ x: fallback.x, z: fallback.z + 12.5 }),
                fallback,
            ),
        ).toBeNull();
        //  A circle, not a square: 9 m east and 9 m south, 12.7 m out.
        expect(
            findBorderLanding(
                valley,
                at.x,
                at.z,
                onlyAt({ x: fallback.x + 9, z: fallback.z + 9 }),
                fallback,
            ),
        ).toBeNull();
        expect(
            findBorderLanding(valley, at.x, at.z, () => false, fallback),
        ).toBeNull();
        //  A fallback by the rim whose only clear floor lies past the
        //  line: never taken either.
        expect(
            findBorderLanding(
                valley,
                at.x,
                at.z,
                (x, z) => measureOut(valley, { x, z }) > stop,
                { x: valley.pine.x + stop - 1, z: valley.pine.z },
            ),
        ).toBeNull();
        //  Only floor along the line's tangent clear, which leans out past
        //  the line: never taken.
        expect(
            findBorderLanding(
                valley,
                at.x,
                at.z,
                (x, z) =>
                    Math.abs(x - (nearest?.x ?? 0)) < 0.01 &&
                    Math.abs(z - (nearest?.z ?? 0)) > 3,
                fallback,
            ),
        ).toBeNull();
        expect(
            findBorderLanding(valley, line, 0, () => true, fallback),
        ).toBeNull();
    });

    it("closes the dark from the border's start to whole 8 m before the stop, each step an equal share over the last", () => {
        const starts = listBorderStepStarts(valley);
        expect(starts[0]).toBe(radius - 60);
        expect(starts[starts.length - 1]).toBe(stop - 8);
        const readShare = (out: number) =>
            readStepShare(readBorderStep(starts, out));
        expect(readShare(starts[0] - 0.01)).toBe(0);
        starts.forEach((start, step) => {
            expect(readBorderStep(starts, start)).toBe(step);
            if (step > 0)
                expect(readBorderStep(starts, start - 0.01)).toBe(step - 1);
        });
        expect(readShare(stop - 8)).toBe(1);
        expect(readShare(radius)).toBe(1);
        //  No step a player would see as one: none needs a fade in time.
        expect(1 / starts.length).toBeLessThanOrEqual(0.04);
        expect(readBorderStep([], radius)).toBe(-1);
    });

    it("gives the sky the share the volumes hold, at every turn round every step's start", () => {
        const starts = listBorderStepStarts(valley);
        const held = createHeldStep(starts, valley.pine);
        //  Each volume is asked of the frame's place in its turn, as the
        //  rig does, and the one that holds it draws its share.
        const expectOneShare = (x: number, z: number) => {
            const drawn = starts
                .map((_, step) => step)
                .filter((step) => held.contains(step, { x, z }));
            expect(drawn.length).toBeLessThanOrEqual(1);
            const share = drawn.length === 0 ? 0 : readStepShare(drawn[0]);
            //  The shell reads it for an eye that stands elsewhere.
            expect(held.readShare({ x: x + 30, z: z - 30 })).toBe(share);
        };
        for (const start of starts)
            for (let turn = 0; turn < 360; turn += 0.45) {
                const angle = (turn * Math.PI) / 180;
                for (const out of [start - 0.001, start, start + 0.001])
                    expectOneShare(
                        valley.pine.x + Math.cos(angle) * out,
                        valley.pine.z + Math.sin(angle) * out,
                    );
            }
        //  A place two ways to measure a length round to two steps.
        expectOneShare(
            valley.pine.x + 1163.9640994985352,
            valley.pine.z + 9.141940634459994,
        );
        //  Before the volumes have looked, the eye's own place.
        const fresh = createHeldStep(starts, valley.pine);
        expect(fresh.readShare({ x: valley.pine.x, z: valley.pine.z })).toBe(0);
        expect(
            fresh.readShare({ x: valley.pine.x + stop, z: valley.pine.z }),
        ).toBe(1);
    });

    it("keeps the play camera's eye, at its longest reach round a character stopped at the wall, inside the dark's whole step", () => {
        const starts = listBorderStepStarts(valley);
        const whole = starts[starts.length - 1];
        //  Behind a character who faces the middle, and the same reach the
        //  other way, out.
        for (const eye of [stop + longestReach, stop - longestReach]) {
            expect(eye).toBeGreaterThanOrEqual(whole);
        }
        //  The ground runs on past the eye for as far as the edge's smoke
        //  lets it see by day and by night, so its end is never in view.
        for (const air of [borderAirs.day, borderAirs.night])
            expect(stop + longestReach + air.fog.far).toBeLessThan(radius);
    });

    it("scatters no sun through the edge's smoke at any hour", () => {
        expect(borderKeys.length).toBeGreaterThan(1);
        for (const { look } of borderKeys)
            expect(look.heightFog).toMatchObject({ sunScatter: 0 });
    });

    it("closes the sky whole before the embers of the stop draw, from any eye near them, and leaves a square map", () => {
        for (let eye = stop - 200; eye <= stop + longestReach; eye += 0.5)
            if (
                isEmberLineNear({
                    radius: stop,
                    middle: valley.pine,
                    eye: { x: valley.pine.x + eye, z: valley.pine.z },
                })
            )
                expect(readSmokeShare(stop, eye)).toBe(1);
        expect(readSmokeShare(stop, stop - emberReach)).toBe(1);
        expect(readSmokeShare(stop, readSmokeWhole(stop) - smokeDepth)).toBe(0);
        expect(readSmokeShare(readStopRadius(forestEdgeValley), 5_000)).toBe(0);
    });

    it("draws the shell over a closed sky in the sky's own colour, and the smoke's once the closing fog gives way", () => {
        const smoke = new Color("#2a241f");
        const sky = new Color("#948672");
        const veil = readVeilColor(
            smoke,
            { color: sky, opacity: 1 },
            new Color(),
        );
        for (const share of [0.1, 0.54, 0.9])
            expect(sky.clone().lerp(veil, share).getHexString()).toBe(
                sky.getHexString(),
            );
        const open = readVeilColor(
            smoke,
            { color: sky, opacity: 0 },
            new Color(),
        );
        expect(open.getHexString()).toBe(smoke.getHexString());
    });

    it("stands the smoke's shell before the ground's end, for any eye near the edge", () => {
        const end = Math.min(radius, valley.halfSize);
        for (
            let eye = readSmokeWhole(stop);
            eye <= stop + longestReach;
            eye += 0.5
        )
            expect(eye + readShellRadius(radius, eye)).toBeLessThanOrEqual(end);
    });

    it("stands no Deep node within the border or past the circle", () => {
        const sites = listDeepSites(valley.halfSize, undefined, valley);
        const farthest = Math.max(
            ...sites.map((site) => measureOut(valley, site)),
        );
        expect(farthest).toBeLessThanOrEqual(radius - borderWidth);
    });
});

it("stands Deep nodes up to the border, where a band that holds them reaches it", () => {
    //  At 900 m the border lies in band 3, which holds nodes; band 4, past
    //  the design's 1,050 m, holds none.
    const valley = { ...designMapValley, radius: 900 };
    const farthest = Math.max(
        ...listDeepSites(valley.halfSize, undefined, valley).map((site) =>
            measureOut(valley, site),
        ),
    );
    expect(farthest).toBeGreaterThan(900 - borderWidth - 30);
});

it("reads a supplied valley's bands for its Deep nodes, as it reads its border", () => {
    //  The Pine moved 300 m east: the woods round it hold no Deep node,
    //  where the valley the rules read has band 1 east of its own line.
    const valley = { ...designMapValley, pine: { x: 300, z: 0 } };
    const sites = listDeepSites(valley.halfSize, undefined, valley);
    expect(sites.length).toBeGreaterThan(100);
    expect(
        sites.filter(
            (site) => readValleyBand(valley, site.x, site.z) === Band.Woods,
        ),
    ).toEqual([]);
});

it("takes a waypoint where a player can go, inside the stop", () => {
    expect(isInsideStop(1171, 0)).toBe(true);
    expect(isInsideStop(1173, 0)).toBe(false);
});

worldIt(
    "stands back at the same point when a blocking trunk was queued",
    ({ createTestWorld }) => {
        const stop = readStopRadius(gameValley);
        if (stop === undefined) throw new Error("The fixture needs a border.");
        const outside = {
            x: gameValley.pine.x + stop + 4,
            z: gameValley.pine.z,
        };
        const first = readPlaceInside(gameValley, outside.x, outside.z);
        if (!first) throw new Error("The fixture must stand past the stop.");
        const kind = NodeKind.Blackwood;
        const id = readSiteId(kind, first.x, first.z);
        const surface = createGroundSurface({
            ...terrainMap,
            size: 2560,
            cell: 16,
            sea: -10,
            hills: { ...terrainMap.hills, amplitude: 0 },
            regions: {},
            paths: {},
            props: {},
        });
        const land = (queued: boolean) => {
            const made = createTestWorld({
                plugins: [characters()],
                room: defineRoom({ tickRate: 20 }),
            });
            const { world } = made;
            const writer = requireAuthority(world);
            world.spawn(GroundTrait({ surface }));
            const character = spawnBareCharacter(world, {
                position: { ...outside, y: surface.readHeightAt(outside) },
                facing: 0,
                health: { current: 100, maximum: 100 },
            });
            addPlayer(world, { name: "Ada", controlled: character });
            addOrSetTrait(writer, world, GatherSitesTrait, {
                sites: [{ id, kind, ...first }],
            });
            const scatter = readWorldScatter(world);
            const trunk = scatter && findSite(scatter, id);
            if (!scatter || !trunk)
                throw new Error("The trunk's site is missing.");
            if (!queued) {
                const collider = readNodeCollider(trunk, false);
                if (!collider)
                    throw new Error("The trunk must have a collider.");
                spawn(writer, {
                    position: [trunk.x, trunk.y, trunk.z],
                    collider,
                });
            }
            made.step();
            const tick = readTickIndex(readWorldTick(world));
            made.step((20 - (tick % 20)) % 20);

            if (queued)
                addOrSetTrait(writer, world, NodeOriginsTrait, {
                    originsHash: 0,
                    batch: {
                        scatterKey: scatter.key,
                        firstTick: readTickIndex(readWorldTick(world)),
                        origins: [outside],
                        changes: [
                            { spawns: [], removals: [] },
                            { spawns: [id], removals: [] },
                        ],
                    },
                });
            runAuthoritativeSystemForTest(made, keepInsideBorder);
            const feet = character.get(TransformTrait)?.position;
            if (!feet) throw new Error("The character has no landing.");
            return { x: feet.x, z: feet.z };
        };
        const eager = land(false);
        expect(
            Math.hypot(eager.x - first.x, eager.z - first.z),
        ).toBeGreaterThan(0.5);
        const queued = land(true);
        expect(queued.x).toBeCloseTo(eager.x, 3);
        expect(queued.z).toBeCloseTo(eager.z, 3);
    },
);

worldIt(
    "refuses a ping past the circle, and tells one between the stop and the circle",
    ({ createTestWorld }) => {
        const made = createTestWorld({ plugins: game.plugins });
        const ada = addPlayer(made.world, {
            name: "ada",
            account: "ada",
            controlled: spawnBareCharacter(made.world, {
                position: { x: 0, y: 0, z: 0 },
                facing: 0,
                health: { current: 100, maximum: 100 },
            }),
        });
        //  1,281 m out, inside the square's corner, then past the stop, where
        //  a creature may stand.
        for (const [x, z] of [
            [-1000, 800],
            [1177, 0],
        ])
            writeCommand(requireAuthority(made.world), ada, {
                command: pings.commands.ping,
                payload: { x, z, kind: PingKind.Danger },
            });
        made.step();
        expect(
            readHeldEvents(made.world, PingSentEvent).map(({ x, z }) => [x, z]),
        ).toEqual([[1177, 0]]);
    },
);

it("reads a supplied valley's line for its fellable trees, as it reads its border", () => {
    //  The Pine moved 300 m east: a tree 450 m from it lies inside its
    //  line and fells, one 650 m from it lies past it, unmarked.
    const valley = { ...designMapValley, pine: { x: 300, z: 0 } };
    expect(isFellableStandTree({ x: 750, z: 0, pick: 0.5 }, valley)).toBe(true);
    expect(isFellableStandTree({ x: 950, z: 0, pick: 0.5 }, valley)).toBe(
        false,
    );
});

it("keeps the forest edge's square, with no circle, no walls and no dark", () => {
    expect(forestEdgeValley.radius).toBeUndefined();
    expect(isOnValleyMap(forestEdgeValley, 299, 299)).toBe(true);
    expect(isClearOfValleyBorder(forestEdgeValley, 299, 299)).toBe(true);
    expect(listBorderWalls(forestEdgeValley, () => 0)).toEqual([]);
    expect(readPlaceInside(forestEdgeValley, 1000, 1000)).toBeNull();
    expect(listBorderStepStarts(forestEdgeValley)).toEqual([]);
});

describe("on the valley the rules read", () => {
    it("reads the design's circle of 1,200 m inside its square", () => {
        expect(gameValley).toBe(designMapValley);
        expect(mapRadius).toBe(1200);
        expect(mapHalfSize).toBe(1200);
    });

    const surface = createGroundSurface(heightfieldMapSchema.parse(valleyMap));
    const ground = {
        readHeight: (x: number, z: number) => surface.readHeightAt({ x, z }),
        readSlope: (x: number, z: number) => surface.readSlopeAt({ x, z }),
        half: surface.size / 2,
    };

    it("keeps plain Wood within the walkable smoke and other nodes before the border", () => {
        expect((designMapValley.radius ?? 0) - borderWidth).toBe(1_140);
        expect(listBorderStepStarts(designMapValley).at(-1)).toBe(1_164);
        for (const valley of valleys) {
            //  A site's own nodes stand in its yard, which the sites' case
            //  below holds clear of the border.
            const sites = listForestSites(ground, surface.sea, valley).filter(
                (site) => !isInLandmarkCut(site.x, site.z),
            );
            const reserve = (valley.radius ?? 0) - borderWidth;
            const wood = sites.filter(
                ({ kind }) => kind === NodeKind.MarkedTree,
            );
            const other = sites.filter(
                ({ kind }) => kind !== NodeKind.MarkedTree,
            );
            const farthest = Math.max(
                ...other.map((site) => measureOut(valley, site)),
            );
            expect(farthest).toBeLessThanOrEqual(reserve);
            expect(farthest).toBeGreaterThan(reserve - 10);
            const woodEdge = Math.max(
                ...wood.map((site) => measureOut(valley, site)),
            );
            if (valley === designMapValley) {
                expect(woodEdge).toBeGreaterThan(reserve);
                expect(woodEdge).toBeLessThan(1_164);
            } else expect(woodEdge).toBeLessThanOrEqual(reserve);
        }
    });

    it("leaves every stand tree from full smoke to the dressing on the Valley", () => {
        const stand = forestEdge.listStand(
            ground,
            ground.half * Math.SQRT2,
            (x, z) => Math.max(Math.abs(x), Math.abs(z)) <= ground.half,
        );
        for (const valley of valleys) {
            const limit =
                valley === designMapValley
                    ? 1_164
                    : (valley.radius ?? 0) - borderWidth;
            const outer = stand.filter(
                (tree) => measureOut(valley, tree) > limit,
            );
            expect(outer.length).toBeGreaterThan(1000);
            //  The dressing skips a tree the gathering draws, so a tree the
            //  gathering leaves out here is the dressing's, never neither's.
            expect(
                outer.filter((tree) => isFellableStandTree(tree, valley)),
            ).toEqual([]);
            //  Short of the border, the marked trees still fell.
            expect(
                stand.filter(
                    (tree) =>
                        measureOut(valley, tree) <= limit &&
                        isFellableStandTree(tree, valley),
                ).length,
            ).toBeGreaterThan(1000);
        }
    });

    it("stands every site's yard clear of the border, and the heart's signal ring inside the stop", () => {
        const limit = (mapRadius ?? 0) - borderWidth;
        for (const site of landmarkSites)
            expect(
                measureOut(gameValley, site.middle) + site.clearing.radius,
                site.id,
            ).toBeLessThanOrEqual(limit);
        const heart = landmarkSites.find(
            (site) => site.kind === SiteKind.Heart,
        );
        expect(heart).toBeDefined();
        if (heart)
            expect(
                measureOut(gameValley, heart.middle) + signalReach,
            ).toBeLessThanOrEqual(readStopRadius(gameValley) ?? 0);
    });

    it("holds a character walking outward at the stop, sliding along it", async () => {
        const scene = await openDeepNight({ second: daySecond, map: "valley" });
        //  South of east, where the stop lies 193 m inside the square's
        //  east side: a stop there is the ring's, not the map's wall.
        const z = 600;
        const startX = 1000;
        const { character } = scene.join("ada", startX, z);
        holdInput(scene, characters.inputs.move, { x: 1, y: 0 });
        let farthest = 0;
        //  About 10 s to the stop at a side-step, then pressed on it.
        for (let tick = 0; tick < 30 * 20; tick++) {
            scene.step(1 / 20);
            farthest = Math.max(
                farthest,
                measureOut(gameValley, readFeet(character)),
            );
        }
        holdInput(scene, characters.inputs.move, { x: 0, y: 0 });
        const feet = readFeet(character);
        //  It reached the stop and went no farther.
        expect(farthest).toBeLessThanOrEqual(1172);
        expect(measureOut(gameValley, feet)).toBeGreaterThan(1170);
        //  Pressed east into a face that leans south-east, it slid north,
        //  toward -z, along the stop.
        expect(feet.z).toBeLessThan(z - 30);
    }, 120_000);

    it("lets the play camera's eye stand back past the walls, which stop the engine's own camera", async () => {
        const scene = await openDeepNight({ second: daySecond, map: "valley" });
        scene.step(1 / 20);
        //  1 m inside the stop, 1.5 m up, looking out along the bearing.
        const bearing = Math.atan2(600, 1000);
        const x = gameValley.pine.x + Math.cos(bearing) * 1171;
        const z = gameValley.pine.z + Math.sin(bearing) * 1171;
        const from = { x, y: readGroundHeight(scene.world, x, z) + 1.5, z };
        const direction = { x: Math.cos(bearing), y: 0, z: Math.sin(bearing) };
        const sweep = {
            from,
            direction,
            maxDistance: 6,
            cameraCollision: false,
        };
        expect(
            measureCameraReach(scene.world, {
                ...sweep,
                collisionMask: playCameraMask,
            }),
        ).toBeNull();
        expect(measureCameraReach(scene.world, sweep)).toBeLessThan(2);
    }, 120_000);

    it("stands a character past the stop back inside on the recovery tick", async () => {
        const scene = await openDeepNight({
            second: daySecond,
            map: "valley",
            tickRate: 20,
        });
        const { world } = scene;
        const { character } = scene.join("ada", 1000, 600);
        const tick = readTickIndex(readWorldTick(world));
        const untilBoundary = (20 - (tick % 20)) % 20;
        scene.step((untilBoundary + 1) / 20);
        //  As a save from before the circle, or a revive, could stand it.
        scene.moveTo(character, 1150, 700);
        scene.step(18 / 20);
        const before = character.get(TransformTrait)?.position;
        expect(before && measureOut(gameValley, before)).toBeGreaterThan(1172);
        scene.step(1 / 20);
        const feet = character.get(TransformTrait)?.position;
        expect(feet && measureOut(gameValley, feet)).toBeCloseTo(
            1172 - borderStandBack,
            0,
        );
        expect((feet?.z ?? 0) / (feet?.x ?? 1)).toBeCloseTo(700 / 1150, 3);
    }, 120_000);

    it("aims a world ping at ground inside the circle, and at none past it", async () => {
        const scene = await openDeepNight({ second: daySecond, map: "valley" });
        scene.step(1 / 20);
        const lookDown = (x: number, z: number) => ({
            position: new Vector3(
                x,
                readGroundHeight(scene.world, x, z) + 3,
                z,
            ),
            getWorldDirection: (target: Vector3) => target.set(0, -1, 0),
        });
        //  1,199.9 m out, where the hit to the metre, (960, 721), lies
        //  past the circle: the ping keeps the hit itself.
        const inside = findAimedGround(scene.world, lookDown(959.51, 720.51));
        expect(inside).not.toBeNull();
        expect(inside && measureOut(gameValley, inside)).toBeLessThanOrEqual(
            1200,
        );
        expect(findAimedGround(scene.world, lookDown(961, 722))).toBeNull();
    }, 120_000);

    it("stands the playtest's world's edge 10 m short of the border, outside the zone, facing out", async () => {
        const scene = await openDeepNight({ second: daySecond, map: "valley" });
        const { player } = scene.join("ada", 1000, 400);
        const spot = findPlaytestPlace(
            scene.world,
            player,
            PlaytestPlace.WorldEdge,
        );
        expect(spot && measureOut(gameValley, spot)).toBeCloseTo(1130, 6);
        expect(spot && readBand(spot.x, spot.z)).toBe(Band.Fourth);
        expect(spot && isInWedge(spot.x, spot.z)).toBe(false);
        //  Facing out along its bearing from the Pine: the engine's
        //  forward, -z, turned by the yaw.
        const facing = spot?.facing ?? 0;
        const out = {
            x: (spot?.x ?? 0) - gameValley.pine.x,
            z: (spot?.z ?? 0) - gameValley.pine.z,
        };
        const along =
            (-Math.sin(facing) * out.x - Math.cos(facing) * out.z) /
            Math.hypot(out.x, out.z);
        expect(along).toBeCloseTo(1, 6);
    }, 120_000);

    it("spawns no shade within the border", async () => {
        const scene = await openDeepNight({ second: daySecond, map: "valley" });
        //  On the circle's east-north-east, band 4, outside the zone.
        const { character } = scene.join("ada", 1080, 400);
        scene.step(3);
        const shades = scene.world.query(deepShades);
        expect(shades.length).toBeGreaterThan(0);
        for (const shade of shades) {
            const at = shade.get(TransformTrait)?.position;
            expect(at && measureOut(gameValley, at)).toBeLessThanOrEqual(
                1200 - borderWidth,
            );
        }
        expect(measureOut(gameValley, readFeet(character))).toBeLessThan(1172);
    }, 120_000);
});
