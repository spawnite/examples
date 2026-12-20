// @vitest-environment node
import { afterAll, expect, it, onTestFinished, vi } from "vitest";
import {
    createGameWorld,
    mountHeadlessScene,
    stepSeconds,
} from "@spawnite/engine";
import { Line3, Vector3 } from "three";
import { characters } from "@spawnite/engine/characters";
import {
    capsule,
    sphere,
    castRay,
    CharacterCapsuleTrait,
    CharacterTrait,
    createQuery,
    findNavMeshPoint,
    findPath,
    HealthTrait,
    NavMeshAround,
    NavMeshTrait,
    overlapShape,
    sendPlayerInput,
    TransformTrait,
} from "@spawnite/engine/core";
import { addPlayer, spawnBareCharacter } from "@spawnite/engine/testing";
import { game } from "../../src/game";
import { Valley } from "../../src/scenes/Valley";
import { findPinePost } from "../../src/pine/bell";
import { readPineAnchor } from "../../src/pine/event";
import { lanternFloorReach, readGroundHeight } from "../../src/night/ground";
import {
    pineFortDimensions,
    pineFortSides,
    pineFortStair,
    pineFortTowerFrom,
    pineFortWalkMiddle,
    readFortPoint,
} from "../../src/pine/fortLayout";
import { pineSpawnBand } from "../../src/pine/rules";
import { pineTrunk } from "../../src/forest/pineShape";
import { wardenBodyRadius } from "../../src/creatures/kindScales";
import { pineBossBlow, pineBossTree } from "../../src/pine/bossRules";
import { layFortBraziers } from "../../src/pine/FortBraziers";
import { layFortLanterns } from "../../src/pine/FortLanterns";
import { openNight, type NightScene } from "../night/scene";
import { GunCheckStage } from "../../src/weapons/arms";
import { placeStandIn, stages } from "../../src/weapons/check";

vi.hoisted(() => vi.stubEnv("SCENE_GAME_MAP", "valley"));
afterAll(() => vi.unstubAllEnvs());

function point(...args: Parameters<typeof readFortPoint>) {
    const { x, z } = readFortPoint(...args);
    return new Vector3(x, 0, z);
}

function onGround(night: Pick<NightScene, "world">, at: Vector3) {
    return at.setY(readGroundHeight(night.world, at.x, at.z));
}

function openPlaza() {
    return openNight({
        second: 12 * 60 * 60,
        lanterns: [],
        map: "valley",
        navMesh: { around: NavMeshAround.Invokers },
        keeper: [0, 5],
        pine: true,
    });
}

function readGroundMap(night: Pick<NightScene, "world">) {
    const handle = night.world
        .queryFirst(createQuery(NavMeshTrait))
        ?.get(NavMeshTrait)?.handle;
    if (!handle) throw new Error("The plaza has no ground map.");
    return handle;
}

it("leaves headroom and room across every gateway from its road", async () => {
    const night = await openPlaza();
    for (const side of pineFortSides) {
        const inward = new Vector3(
            -Math.cos(side.roadBearing),
            0,
            -Math.sin(side.roadBearing),
        );
        //  Just inside the 7.2 m opening's edges, from 1 m out on the road
        //  to the passage's yard end, so nothing hung in the passage narrows
        //  it.
        for (const across of [-3.55, -3.25, 0, 3.25, 3.55]) {
            const from = onGround(night, point(side, { across, inward: -1 }));
            const ground = from.y;
            //  A heavy stands 2.6 m: the bridge leaves it room.
            for (const height of [0.75, 2.4, 2.75]) {
                from.y = ground + height;
                expect(
                    castRay(night.world, {
                        from,
                        direction: inward,
                        maxDistance:
                            1 +
                            pineFortDimensions.walk.inset +
                            pineFortDimensions.walk.depth -
                            0.05,
                    }),
                    `${across} m across, ${height} m up`,
                ).toBeNull();
            }
        }
        const from = onGround(night, point(side, { across: 8, inward: -1 }));
        from.y += 1.5;
        expect(
            castRay(night.world, { from, direction: inward, maxDistance: 2 }),
        ).not.toBeNull();
    }
}, 60_000);

/** The actual Valley with a player at the Pine so the plaza tiles bake. */
async function openValleyPlaza() {
    const world = createGameWorld(game);
    const scene = await mountHeadlessScene(Valley, world);
    onTestFinished(async () => {
        await scene.unmount();
        scene.world.destroy();
    });
    const character = spawnBareCharacter(world, {
        position: onGround({ world }, new Vector3(0, 0, 5)),
        facing: 0,
        health: HealthTrait.schema,
    });
    addPlayer(world, { name: "keeper", controlled: character });
    const step = (seconds: number) => stepSeconds(scene, seconds);
    step(1);
    return { world, step };
}

/** Where a route crosses the gateway's wall plane, in metres across the opening. */
function readGateCrossing(
    corners: Vector3[],
    side: (typeof pineFortSides)[number],
) {
    const { gateway, roadBearing } = side;
    const outward = new Vector3(
        Math.cos(roadBearing),
        0,
        Math.sin(roadBearing),
    );
    const centre = new Vector3(gateway.x, 0, gateway.z);
    const distances = corners.map((corner) =>
        outward.dot(corner.clone().sub(centre)),
    );
    const index = distances.findIndex(
        (distance, index) => distance <= 0 && distances[index - 1] > 0,
    );
    if (index < 1) throw new Error("The route never crosses its wall.");
    const fraction =
        distances[index - 1] / (distances[index - 1] - distances[index]);
    const crossing = corners[index - 1].clone().lerp(corners[index], fraction);
    return (
        (crossing.x - gateway.x) * outward.z -
        (crossing.z - gateway.z) * outward.x
    );
}

it("bakes a route from each spawn road through its opening to the live flame", async () => {
    const night = await openValleyPlaza();
    const handle = readGroundMap(night);
    const post = findPinePost(night.world);
    if (!post) throw new Error("The Pine has no bell post.");
    const anchor = readPineAnchor(night.world, post);
    // The solid Pine occupies the center, and no floor stands inside it.
    // The route ends on the walkable ground a live wave's spawn check
    // takes for the flame: the nearest, within its reach.
    const reach = lanternFloorReach;
    const approach = findNavMeshPoint(night.world, anchor, {
        maxDistance: reach,
    });
    if (!approach.point)
        throw new Error(
            `No floor within ${reach.toFixed(2)} m of the flame: ${approach.refusal}`,
        );
    expect(
        Math.hypot(approach.point.x - anchor.x, approach.point.z - anchor.z),
    ).toBeGreaterThan(pineTrunk.solidRadius);
    const { wallDistance } = pineFortDimensions;
    for (const side of pineFortSides) {
        const spawn = onGround(
            night,
            point(side, {
                across: 0,
                inward: wallDistance - pineSpawnBand.from - 1,
            }),
        );
        // Request the route so the invokers' corridor can finish baking.
        findPath(handle, { from: spawn, to: approach.point });
        night.step(1);
        const route = findPath(handle, { from: spawn, to: approach.point });
        expect(route.refusal).toBeUndefined();
        expect(route.partial).toBe(false);
        if (!route.corners) throw new Error("No route corners.");
        const nearEdge = side.gateway.width / 2 - 0.35;
        expect(Math.abs(readGateCrossing(route.corners, side))).toBeLessThan(
            nearEdge,
        );
        const last = route.corners.at(-1);
        expect(last?.distanceTo(approach.point)).toBeLessThan(0.25);
    }
}, 120_000);

const { walk } = pineFortDimensions;

/** A wall-frame point at its height above the side's gateway's ground. */
function raised(
    night: Pick<NightScene, "world">,
    side: (typeof pineFortSides)[number],
    at: { across: number; inward: number },
    height: number,
) {
    const gate = onGround(night, point(side, { across: 0, inward: 0 }));
    return point(side, at).setY(gate.y + height);
}

it("bakes a route from the plaza up each stair, over its landing, to the walk", async () => {
    const night = await openPlaza();
    night.step(1);
    const handle = readGroundMap(night);
    const { foot, landing, top } = pineFortStair;
    for (const side of pineFortSides) {
        const from = onGround(
            night,
            point(side, { across: foot.across - 1.5, inward: foot.inward }),
        );
        const onWalk = raised(
            night,
            side,
            { across: top.across - 4, inward: pineFortWalkMiddle },
            walk.height,
        );
        const to = findNavMeshPoint(night.world, onWalk, {
            maxDistance: 0.7,
        }).point;
        expect(to, `walk at ${onWalk.toArray().join(", ")}`).toBeDefined();
        if (!to) continue;
        //  Request the route so the invokers' corridor can finish baking.
        findPath(handle, { from, to });
        night.step(1);
        const route = findPath(handle, { from, to });
        expect(route.refusal).toBeUndefined();
        expect(route.partial).toBe(false);
        //  It climbs this stair, not another: it passes over the landing.
        const over = raised(night, side, landing, landing.height);
        const corners = route.corners ?? [];
        const nearest = Math.min(
            ...corners
                .slice(1)
                .map((corner, index) =>
                    new Line3(corners[index], corner)
                        .closestPointToPoint(over, true, new Vector3())
                        .distanceTo(over),
                ),
        );
        expect(
            nearest,
            `side ${side.roadBearing}: ${corners
                .map((c) =>
                    c
                        .toArray()
                        .map((v) => v.toFixed(1))
                        .join(","),
                )
                .join(" ")} landing ${over
                .toArray()
                .map((v) => v.toFixed(1))
                .join(",")}`,
        ).toBeLessThan(1.5);
    }
}, 60_000);

type Walker = ReturnType<typeof spawnBareCharacter>;

/** Steers `walkers` toward their next point each tick until they reach
 *  it, then asserts each stands on it within 0.15 m. */
function walkTo(
    night: NightScene,
    walkers: { character: Walker; to: Vector3 }[],
    onTick?: () => void,
) {
    for (let tick = 0; tick < 360; tick++) {
        for (const walk of walkers) {
            const feet = walk.character.get(TransformTrait)!.position;
            const direction = walk.to.clone().sub(feet).setY(0);
            sendPlayerInput(
                walk.character,
                characters.inputs.heading,
                Math.atan2(-direction.x, -direction.z),
            );
            sendPlayerInput(walk.character, characters.inputs.move, {
                x: 0,
                y: Math.min(direction.length() * 3, 1),
            });
        }
        night.step(1 / 60);
        onTick?.();
    }
    for (const walk of walkers) {
        const feet = walk.character.get(TransformTrait)!.position;
        expect(Math.hypot(feet.x - walk.to.x, feet.z - walk.to.z)).toBeLessThan(
            0.15,
        );
        expect(feet.y).toBeCloseTo(walk.to.y, 1);
        expect(walk.character.get(CharacterTrait)?.isGrounded).toBe(true);
    }
}

it("takes the player controller up every stair, over its landing and onto the walk", async () => {
    const night = await openPlaza();
    const { foot, landing, top } = pineFortStair;
    const legs = pineFortSides.map((side) => {
        const start = onGround(
            night,
            point(side, { across: foot.across - 1.5, inward: foot.inward }),
        );
        const character = spawnBareCharacter(night.world, {
            position: start,
            facing: 0,
            health: HealthTrait.schema,
        });
        return {
            character,
            points: [
                raised(night, side, landing, landing.height),
                raised(night, side, top, top.height),
                raised(
                    night,
                    side,
                    { across: top.across, inward: pineFortWalkMiddle },
                    walk.height,
                ),
            ],
        };
    });
    night.step(0.25);
    for (let leg = 0; leg < 3; leg++)
        walkTo(
            night,
            legs.map(({ character, points }) => ({
                character,
                to: points[leg],
            })),
        );
}, 60_000);

it("keeps two players who walk straight up a stair's open half and on past its top from falling", async () => {
    const night = await openPlaza();
    const { foot, landing, top, width } = pineFortStair;
    const side = pineFortSides[0];
    //  Side by side in the half away from the walk, a capsule apart.
    const walkers = [
        foot.inward + width / 4 - 0.35,
        foot.inward + width / 4 + 0.35,
    ].map((inward) => {
        const character = spawnBareCharacter(night.world, {
            position: onGround(
                night,
                point(side, { across: foot.across - 1.5, inward }),
            ),
            facing: 0,
            health: HealthTrait.schema,
        });
        return {
            character,
            points: [
                raised(
                    night,
                    side,
                    { across: landing.across, inward },
                    landing.height,
                ),
                raised(night, side, { across: top.across, inward }, top.height),
            ],
            past: raised(
                night,
                side,
                { across: pineFortDimensions.wallDistance, inward },
                top.height,
            ),
        };
    });
    night.step(0.25);
    for (let leg = 0; leg < 2; leg++)
        walkTo(
            night,
            walkers.map(({ character, points }) => ({
                character,
                to: points[leg],
            })),
        );
    //  They keep walking at the tower's side for two seconds.
    let lowest = Infinity;
    for (let tick = 0; tick < 120; tick++) {
        for (const { character, past } of walkers) {
            const feet = character.get(TransformTrait)!.position;
            const direction = past.clone().sub(feet);
            sendPlayerInput(
                character,
                characters.inputs.heading,
                Math.atan2(-direction.x, -direction.z),
            );
            sendPlayerInput(character, characters.inputs.move, { x: 0, y: 1 });
        }
        night.step(1 / 60);
        for (const { character, points } of walkers)
            lowest = Math.min(
                lowest,
                character.get(TransformTrait)!.position.y - points[1].y,
            );
    }
    expect(lowest).toBeGreaterThan(-0.1);
}, 60_000);

it("shows a Warden kneeling at the tree, on any side of it, to most of the wall-walk", async () => {
    const night = await openPlaza();
    const { wallDistance } = pineFortDimensions;
    const { x, z } = pineTrunk;
    const ground = (px: number, pz: number) =>
        readGroundHeight(night.world, px, pz);
    //  Viewers stand round the walk's middle at eye height.
    const viewers = pineFortSides.flatMap((side) =>
        Array.from({ length: 20 }, (_, index) => {
            const across =
                -wallDistance +
                pineFortWalkMiddle +
                ((index + 0.5) * 2 * (wallDistance - pineFortWalkMiddle)) / 20;
            return raised(
                night,
                side,
                { across, inward: pineFortWalkMiddle },
                walk.height + 1.6,
            );
        }),
    );
    const ring = pineTrunk.solidRadius + pineBossTree.footing;
    const shares: number[] = [];
    for (let index = 0; index < 8; index++) {
        const bearing = (index * Math.PI) / 4 + 0.1;
        const centre = new Vector3(
            x + ring * Math.cos(bearing),
            0,
            z + ring * Math.sin(bearing),
        );
        centre.y = ground(centre.x, centre.z);
        //  Its chest, kneeling, and its two shoulders.
        const side = new Vector3(
            -Math.sin(bearing),
            0,
            Math.cos(bearing),
        ).multiplyScalar(wardenBodyRadius * 0.7);
        const marks = [0, 1, -1].map((share) =>
            centre
                .clone()
                .addScaledVector(side, share)
                .setY(centre.y + 2.5),
        );
        const seen = viewers.filter((eye) =>
            marks.some((mark) => {
                const direction = mark.clone().sub(eye);
                const length = direction.length();
                const hit = castRay(night.world, {
                    from: eye,
                    direction: direction.normalize(),
                    maxDistance: length,
                });
                return !hit || hit.distance >= length - 0.05;
            }),
        );
        shares.push(seen.length / viewers.length);
    }
    //  The trunk hides it from the few viewers behind it: 93% see it, measured.
    expect(
        Math.min(...shares),
        shares.map((share) => share.toFixed(2)).join(" "),
    ).toBeGreaterThan(0.85);
}, 60_000);

it("leaves every gun stage's lanes on the plaza clear of the fort and the trunk", async () => {
    const night = await openValleyPlaza();
    const plazaStages = [
        GunCheckStage.StartRim,
        GunCheckStage.RevolverRim,
        GunCheckStage.RifleRange,
        GunCheckStage.NightRim,
    ] as const;
    const blocked: string[] = [];
    for (const name of plazaStages) {
        const stage = stages[name];
        const eye = onGround(night, new Vector3(stage.at.x, 0, stage.at.z));
        eye.y += 1.6;
        for (const standIn of stage.standIns) {
            const { x, z } = placeStandIn(stage, standIn);
            const chest = onGround(night, new Vector3(x, 0, z));
            chest.y += 1.2;
            const direction = chest.clone().sub(eye);
            const length = direction.length();
            const hit = castRay(night.world, {
                from: eye,
                direction: direction.normalize(),
                maxDistance: length,
            });
            if (hit && hit.distance < length - 0.05)
                blocked.push(
                    `${name}: ${standIn.ahead} m ahead, ${standIn.right} m right, hit ${hit.distance.toFixed(1)} m out`,
                );
        }
    }
    expect(blocked).toEqual([]);
}, 60_000);

it("walks the whole wall-walk round, through every tower and over every gateway, without stepping down", async () => {
    const night = await openPlaza();
    const { wallDistance } = pineFortDimensions;
    //  The walks' middles cross inside each corner tower.
    const turn = wallDistance - pineFortWalkMiddle;
    //  A wall's right end meets the wall before it in the roads' order.
    const round = [0, 3, 2, 1].map((index) => pineFortSides[index]);
    const points = round.flatMap((side) =>
        [-12, 0, 12, turn].map((across) =>
            raised(
                night,
                side,
                { across, inward: pineFortWalkMiddle },
                walk.height,
            ),
        ),
    );
    const character = spawnBareCharacter(night.world, {
        position: points.at(-1)!,
        facing: 0,
        health: HealthTrait.schema,
    });
    night.step(0.25);
    let lowest = Infinity;
    const floor = Math.min(...points.map(({ y }) => y));
    for (const to of points)
        walkTo(night, [{ character, to }], () => {
            lowest = Math.min(
                lowest,
                character.get(TransformTrait)!.position.y - floor,
            );
        });
    expect(lowest).toBeGreaterThan(-0.1);
}, 120_000);

it("lets two players pass head-on over a gateway and through a corner tower, side by side on the walk", async () => {
    const night = await openPlaza();
    const { wallDistance } = pineFortDimensions;
    const [side, next] = [pineFortSides[0], pineFortSides[3]];
    //  Each keeps 0.6 m to one side of the walk's middle, so the two pass
    //  1.2 m apart, centre to centre.
    const lane = (offset: number) => ({
        inward: pineFortWalkMiddle + offset,
        corner: wallDistance - pineFortWalkMiddle - offset,
    });
    const along = (
        wall: (typeof pineFortSides)[number],
        across: number,
        offset: number,
    ) =>
        raised(
            night,
            wall,
            { across, inward: lane(offset).inward },
            walk.height,
        );
    //  Over the gateway: from 7 m either side of it, through its middle.
    //  Through the tower: from 6 m short of the corner on one wall to 6 m
    //  past it on the next, the walks' middles crossing inside it.
    const passes = [
        [
            [-7, 0, 7].map((across) => along(side, across, 0.6)),
            [7, 0, -7].map((across) => along(side, across, -0.6)),
        ],
        [
            [
                along(side, lane(0.6).corner - 6, 0.6),
                along(side, lane(0.6).corner, 0.6),
                along(next, 6 - lane(0.6).corner, 0.6),
            ],
            [
                along(next, 6 - lane(-0.6).corner, -0.6),
                along(side, lane(-0.6).corner, -0.6),
                along(side, lane(-0.6).corner - 6, -0.6),
            ],
        ],
    ];
    for (const [first, second] of passes) {
        const walkers = [first, second].map((points) => ({
            points,
            character: spawnBareCharacter(night.world, {
                position: points[0],
                facing: 0,
                health: HealthTrait.schema,
            }),
        }));
        night.step(0.25);
        let closest = Infinity;
        let lowest = Infinity;
        for (let leg = 1; leg < 3; leg++)
            walkTo(
                night,
                walkers.map(({ character, points }) => ({
                    character,
                    to: points[leg],
                })),
                () => {
                    const [a, b] = walkers.map(
                        ({ character }) =>
                            character.get(TransformTrait)!.position,
                    );
                    closest = Math.min(
                        closest,
                        Math.hypot(a.x - b.x, a.z - b.z),
                    );
                    lowest = Math.min(
                        lowest,
                        a.y - first[0].y,
                        b.y - first[0].y,
                    );
                },
            );
        //  They met abreast on the way, 1.2 m apart on a wall and 1.7 m
        //  across the corner, and neither stepped down off the walk.
        expect(closest).toBeLessThan(1.8);
        expect(lowest).toBeGreaterThan(-0.1);
        for (const { character } of walkers) character.destroy();
        night.step(0.25);
    }
}, 120_000);

it("stands each gate's fire bowl in the yard on its line, off its path, the stair's lane and the trunk's ring, clear of the fort's solids", async () => {
    const night = await openPlaza();
    const { foot, top, width } = pineFortStair;
    //  The bowl's rim and a player's capsule beside it.
    const room = 0.45 + 0.4;
    const bowls = layFortBraziers(({ x, z }) =>
        readGroundHeight(night.world, x, z),
    );
    bowls.forEach((bowl, index) => {
        const side = pineFortSides[index];
        const origin = point(side, { across: 0, inward: 0 });
        const across = point(side, { across: 1, inward: 0 }).sub(origin);
        const inward = point(side, { across: 0, inward: 1 }).sub(origin);
        const at = new Vector3(bowl.x, 0, bowl.z).sub(origin);
        const [a, i] = [at.dot(across), at.dot(inward)];
        //  Its distance to the stair's lane, from a step before its foot
        //  to its top.
        const gapAcross = Math.max(foot.across - 1 - a, a - top.across, 0);
        const gapInward = Math.max(
            foot.inward - width / 2 - i,
            i - foot.inward - width / 2,
            0,
        );
        expect(
            Math.hypot(gapAcross, gapInward),
            `side ${index}`,
        ).toBeGreaterThan(room);
        //  Seen from the road through the opening, a step off the middle
        //  a player walks to the tree, and past the slam of a Warden at the
        //  trunk.
        expect(Math.abs(a), `side ${index}`).toBeLessThan(
            side.gateway.width / 2 - room,
        );
        expect(Math.abs(a), `side ${index}`).toBeGreaterThan(1 + room);
        //  In the yard: its whole rim past the covered gateway's yard end,
        //  the walk's inner edge and the gatehouse's posts.
        const { walk, gatehouse } = pineFortDimensions;
        expect(i - 0.45, `side ${index}`).toBeGreaterThan(
            walk.inset + walk.depth + gatehouse.post,
        );
        expect(
            Math.hypot(bowl.x - pineTrunk.x, bowl.z - pineTrunk.z),
            `side ${index}`,
        ).toBeGreaterThan(
            pineTrunk.solidRadius +
                pineBossTree.footing +
                pineBossBlow.reach +
                room,
        );
        const met = overlapShape(night.world, {
            shape: capsule({ radius: 0.45, height: 1.2 }),
            position: { x: bowl.x, y: bowl.y + 0.75, z: bowl.z },
        }).filter(({ entity }) => !entity.has(CharacterCapsuleTrait));
        expect(
            met.map(({ entity }) => entity.id()),
            `side ${index}`,
        ).toEqual([]);
    });
}, 60_000);

it("hangs each gate lantern under its bracket, over a player's head and off the opening", async () => {
    const night = await openPlaza();
    const gates = layFortLanterns(({ x, z }) =>
        readGroundHeight(night.world, x, z),
    ).filter(({ kind }) => kind === "gate");
    expect(gates).toHaveLength(pineFortSides.length * 2);
    gates.forEach((lantern, index) => {
        const side = pineFortSides[Math.floor(index / 2)];
        const origin = point(side, { across: 0, inward: 0 });
        const across = point(side, { across: 1, inward: 0 }).sub(origin);
        const inward = point(side, { across: 0, inward: 1 }).sub(origin);
        const at = new Vector3(lantern.x, 0, lantern.z).sub(origin);
        //  Beside the opening, on the road's side of the wall.
        expect(Math.abs(at.dot(across)), `lantern ${index}`).toBeGreaterThan(
            pineFortDimensions.gatewayWidth / 2,
        );
        expect(at.dot(inward), `lantern ${index}`).toBeLessThan(0);
        //  Its foot over a heavy's head.
        const ground = readGroundHeight(night.world, lantern.x, lantern.z);
        expect(lantern.bottom - ground, `lantern ${index}`).toBeGreaterThan(2);
        //  The bracket's solid just over its glass.
        const hit = castRay(night.world, {
            from: new Vector3(lantern.x, lantern.glass, lantern.z),
            direction: new Vector3(0, 1, 0),
            maxDistance: 0.6,
        });
        expect(hit, `lantern ${index}`).not.toBeNull();
    });
}, 60_000);

it("hangs the walk's, the walls', the yard's, the gatehouses' and the towers' lanterns clear of every solid, over a player's head", async () => {
    const night = await openPlaza();
    const hung = layFortLanterns(({ x, z }) =>
        readGroundHeight(night.world, x, z),
    ).filter(({ kind }) => kind !== "gate");
    //  Eight in each side's gallery bays, three along each run's road
    //  face, two off the crib's yard face, one at the stair's foot, one
    //  under each gatehouse, two in each tower and two off its outer faces.
    expect(hung).toHaveLength(pineFortSides.length * 22);
    hung.forEach((lantern, index) => {
        //  Its foot over a heavy's head on the floor its pool lies on.
        expect(
            lantern.bottom - lantern.floor,
            `lantern ${index}`,
        ).toBeGreaterThan(2.2);
        //  Its glass meets no solid: it hangs in the open.
        const met = overlapShape(night.world, {
            shape: sphere({ radius: 0.2 }),
            position: { x: lantern.x, y: lantern.glass, z: lantern.z },
        }).filter(({ entity }) => !entity.has(CharacterCapsuleTrait));
        expect(met, `lantern ${index}`).toEqual([]);
        //  Its floor stands under it: a deck, a tower's, the yard or the
        //  ground outside a tower.
        const floor = castRay(night.world, {
            from: new Vector3(lantern.x, lantern.bottom, lantern.z),
            direction: new Vector3(0, -1, 0),
            maxDistance: 6,
        });
        expect(floor, `lantern ${index}`).not.toBeNull();
        expect(
            Math.abs(lantern.bottom - floor!.distance - lantern.floor),
            `lantern ${index}`,
        ).toBeLessThan(0.1);
    });
}, 60_000);

it("stops a shot at every tower window's lit pane and on its roof's flare, and lets one through a doorway and over the flare", async () => {
    const night = await openPlaza();
    const {
        log,
        tower,
        walk,
        wallDistance,
        window: opening,
    } = pineFortDimensions;
    const towerMiddle = pineFortTowerFrom + tower.size / 2;
    //  Each pane's plane, src/pine/FortLanterns.tsx's.
    const face = tower.outset - 2 * log + 0.06;
    const across = (from: Vector3, to: Vector3) =>
        castRay(night.world, {
            from,
            direction: to.clone().sub(from).normalize(),
            maxDistance: from.distanceTo(to),
        });
    for (const side of pineFortSides) {
        const deck =
            readGroundHeight(night.world, side.gateway.x, side.gateway.z) +
            walk.height;
        const middle = deck + (opening.sill + opening.head) / 2;
        for (const sign of [-1, 1]) {
            const along = towerMiddle + sign * opening.apart;
            //  From 1 m out on the road to 0.3 m behind the pane, on this
            //  side's face and on the face the tower turns onto.
            for (const [outside, behind] of [
                [
                    { across: along, inward: -(face + 1) },
                    { across: along, inward: -face + 0.3 },
                ],
                [
                    {
                        across: wallDistance + face + 1,
                        inward: wallDistance - along,
                    },
                    {
                        across: wallDistance + face - 0.3,
                        inward: wallDistance - along,
                    },
                ],
            ]) {
                const from = point(side, outside).setY(middle);
                const to = point(side, behind).setY(middle);
                expect(across(from, to), `pane ${along}`).not.toBeNull();
            }
        }
        //  From past the gallery's end into the tower's passage, under the
        //  doorway's lintel beam, and back out.
        const over = deck + 2.4;
        const walkIn = point(side, {
            across: pineFortTowerFrom - 0.3,
            inward: pineFortWalkMiddle,
        }).setY(over);
        const roomIn = point(side, {
            across: pineFortTowerFrom + 1,
            inward: pineFortWalkMiddle,
        }).setY(over);
        expect(across(walkIn, roomIn)?.point ?? null, "doorway in").toBeNull();
        expect(across(roomIn, walkIn)?.point ?? null, "doorway out").toBeNull();
        //  The room a storey over the passage is closed to the walk.
        const high = deck + tower.room + 1.2;
        expect(
            across(walkIn.clone().setY(high), roomIn.clone().setY(high)),
            "room closed",
        ).not.toBeNull();
        //  The roof's flare, on the road face and on the turned face: a shot
        //  rising from the road under the eave meets the skirt between the
        //  eave and the kick, and a level one just over the kick, short of
        //  the steep slab, passes, as models/pine_fort_kit.py draws them.
        for (const [rise, level] of [
            [
                [
                    { across: towerMiddle, inward: -2 },
                    { across: towerMiddle, inward: 0.2 },
                ],
                [
                    { across: towerMiddle, inward: -2 },
                    { across: towerMiddle, inward: -0.5 },
                ],
            ],
            [
                [
                    {
                        across: wallDistance + 2,
                        inward: wallDistance - towerMiddle,
                    },
                    {
                        across: wallDistance - 0.2,
                        inward: wallDistance - towerMiddle,
                    },
                ],
                [
                    {
                        across: wallDistance + 2,
                        inward: wallDistance - towerMiddle,
                    },
                    {
                        across: wallDistance + 0.5,
                        inward: wallDistance - towerMiddle,
                    },
                ],
            ],
        ]) {
            const under = point(side, rise[0]).setY(deck + tower.eave - 1);
            const above = point(side, rise[1]).setY(deck + tower.eave + 1.3);
            expect(across(under, above), "flare from under").not.toBeNull();
            const by = deck + tower.eave + 0.8;
            expect(
                across(
                    point(side, level[0]).setY(by),
                    point(side, level[1]).setY(by),
                )?.point ?? null,
                "over the flare",
            ).toBeNull();
        }
    }
}, 60_000);
