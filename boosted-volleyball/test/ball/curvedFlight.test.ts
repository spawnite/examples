// @vitest-environment node
import {
    flight,
    FlightTrait,
    launchFlight,
    readFlight,
    readTrait,
    requireAuthority,
    RigidBodyType,
    setGravity,
    spawn,
    sphere,
    type Entity,
} from "@spawnite/engine/core";
import {
    it,
    runAuthoritativeSystemForTest,
    type CreateTestWorldResult,
} from "@spawnite/engine/testing";
import { Vector3, type Vector3Like } from "three";
import { describe, expect } from "vitest";
import {
    ArenaPart,
    buildArena,
    readArenaFlight,
    readArenaNumbers,
    type ArenaNumbers,
} from "../../src/arena/dimensions";
import {
    buildArenaSurface,
    measureShell,
    PlaneBit,
} from "../../src/arena/surface";
import { tuningDefaults } from "../../src/tuning/defaults";
import { pinnedCourtTuning } from "../arena/pinnedCourt";
import { buildNetPanes, buildNetWall } from "../../src/views/court/courtShape";

//  The ball in the engine's own flight against the curved court's facets:
//  it bounces off a curve and stays live, lands only on the flat floor,
//  and crosses the facets' joins with no kick, no tunnel and no spent
//  contact budget. Then the net wall: the box the ball meets against the
//  one drawn, and the ball on its top edge and at its foot.

const defaults = readArenaNumbers(pinnedCourtTuning);
const curved: ArenaNumbers = { ...defaults, curveRadius: 2.56 };
const tick = 1 / 60;
const gravity = 10;

interface Sample {
    position: Vector3;
    velocity: Vector3;
    landed: boolean;
}

interface FlyOptions {
    from: Vector3Like;
    velocity: Vector3Like;
    radius: number;
    restitution?: number;
    contactsPerTick?: number;
    ticks?: number;
}

/** Launches a ball over `numbers`' arena and reads its flight a tick at a
 *  time to its landing. */
function fly(
    made: CreateTestWorldResult,
    numbers: ArenaNumbers,
    {
        from,
        velocity,
        radius,
        restitution = 0.6,
        contactsPerTick,
        ticks = 600,
    }: FlyOptions,
): Sample[] {
    const { world } = made;
    setGravity(requireAuthority(world), { x: 0, y: -gravity, z: 0 });
    let ball: Entity | undefined;
    runAuthoritativeSystemForTest(made, (authority) => {
        ball = spawn(authority, {
            position: [from.x, from.y, from.z],
            body: {
                bodyType: RigidBodyType.Kinematic,
                motion: flight({
                    restitution,
                    ...(contactsPerTick ? { contactsPerTick } : {}),
                    ...readArenaFlight(buildArena(numbers)),
                }),
            },
            collider: { shape: sphere({ radius }) },
        });
        launchFlight(authority, ball, velocity, { position: from });
    });
    if (!ball) throw new Error("No ball.");
    const start = readTrait(ball, FlightTrait)?.atSeconds ?? 0;
    const samples: Sample[] = [];
    for (let at = 0; at <= ticks; at++) {
        const state = readFlight(world, ball, { atSeconds: start + at * tick });
        if (!state) break;
        samples.push({
            position: state.position.clone(),
            velocity: state.velocity.clone(),
            landed: state.landedAtSeconds !== null,
        });
        if (state.landedAtSeconds !== null) break;
    }
    return samples;
}

/** Whether `samples` landed, and the first sample that did. */
function readLanding(samples: readonly Sample[]) {
    return samples.find(({ landed }) => landed) ?? null;
}

/** The outward normals of every plane the ball bounces off. */
function readPlaneNormals(numbers: ArenaNumbers) {
    const boxes = flight(readArenaFlight(buildArena(numbers))).bounceOff;
    const normals: Vector3[] = [new Vector3(1, 0, 0), new Vector3(-1, 0, 0)];
    for (const box of boxes.slice(1)) {
        const [x, y, z, w] = box.rotation;
        const size = Math.sqrt(x * x + y * y + z * z + w * w);
        const [qx, qy, qz, qw] = [x / size, y / size, z / size, w / size];
        normals.push(
            new Vector3(
                2 * (qw * qy + qz * qx),
                2 * (qz * qy - qw * qx),
                1 - 2 * (qx * qx + qy * qy),
            ),
        );
    }
    return normals;
}

/** What a flight over the curved court never does: sink into the curve
 *  deeper than the facets' sag, pass the net wall, gain speed at a
 *  contact, or turn off anything but one of the polytope's planes. */
function expectClean(
    numbers: ArenaNumbers,
    samples: readonly Sample[],
    radius: number,
) {
    const surface = buildArenaSurface(numbers);
    const normals = readPlaneNormals(numbers);
    const half = numbers.netThickness / 2;
    let contacts = 0;
    let alongOne = 0;
    for (const [index, sample] of samples.entries()) {
        const { x, y, z } = sample.position;
        const hit = measureShell(surface, { x, y, z });
        //  The facets' sag: 2.2% of the radius at the floor's curves on
        //  these courts, 8% at the top edges, whose steps are coarser.
        const sag =
            (hit.feature & PlaneBit.floor ? 0.03 : 0.085) * numbers.curveRadius;
        expect(hit.clearance).toBeGreaterThan(radius - sag - 1e-9);
        if (y < numbers.netHeight) expect(Math.abs(x)).toBeGreaterThan(half);
        const next = samples[index + 1];
        if (!next || next.landed) continue;
        const free = sample.velocity
            .clone()
            .setY(sample.velocity.y - gravity * tick);
        const impulse = next.velocity.clone().sub(free);
        if (impulse.length() < 1e-6) continue;
        contacts++;
        expect(next.velocity.length()).toBeLessThanOrEqual(
            free.length() + 1e-9,
        );
        const along = impulse.clone().normalize();
        if (normals.some((normal) => Math.abs(along.dot(normal)) > 1 - 1e-6))
            alongOne++;
    }
    return { contacts, alongOne };
}

/** The same flight with every contact a tick may take: equal, so the
 *  default budget of 4 is never spent. */
function expectBudgetKept(
    made: CreateTestWorldResult,
    remake: () => CreateTestWorldResult,
    numbers: ArenaNumbers,
    options: FlyOptions,
) {
    const kept = fly(made, numbers, options);
    const unbounded = fly(remake(), numbers, {
        ...options,
        contactsPerTick: 64,
    });
    expect(kept).toHaveLength(unbounded.length);
    for (const [index, sample] of kept.entries())
        expect(
            sample.position.distanceTo(unbounded[index].position),
        ).toBeLessThan(1e-9);
    return kept;
}

const radius = tuningDefaults.ballRadius;
const halfLength = curved.length / 2;
const halfWidth = curved.width / 2;

describe("the ball on the curved court", () => {
    it("lands on the flat floor just short of the curve, and bounces off the curve and stays live", ({
        createTestWorld,
    }) => {
        //  The flat floor ends 2.56 m in from the end wall.
        const flat = halfLength - curved.curveRadius;
        const short = fly(createTestWorld(), curved, {
            from: { x: flat - 0.05, y: 6, z: 0 },
            velocity: { x: 0, y: 0, z: 0 },
            radius,
        });
        const shortLanding = readLanding(short);
        expect(shortLanding?.position.x).toBeCloseTo(flat - 0.05, 9);
        expect(shortLanding?.position.y).toBeCloseTo(radius, 6);
        //  Over the curve, it turns back toward the court and lands later,
        //  on the flat floor.
        const over = fly(createTestWorld(), curved, {
            from: { x: halfLength - 1, y: 6, z: 0 },
            velocity: { x: 0, y: 0, z: 0 },
            radius,
        });
        const bounced = over.findIndex(({ velocity }) => velocity.x < -0.1);
        const overLanding = readLanding(over);
        expect(bounced).toBeGreaterThan(0);
        expect(overLanding).not.toBeNull();
        expect(over.indexOf(overLanding!)).toBeGreaterThan(bounced);
        expect(overLanding!.position.x).toBeLessThan(flat);
    });

    //  Each edge of the sand on `numbers`, as a point on it and the way
    //  into the court.
    const readEdges = (numbers: ArenaNumbers) => {
        const r = numbers.curveRadius;
        const cut = numbers.cornerCut;
        const [hl, hw] = [numbers.length / 2, numbers.width / 2];
        return [
            ["the end wall", [hl - r, 0], [-1, 0]],
            ["the side wall", [5, hw - r], [0, -1]],
            [
                "a corner cut",
                [
                    hl - cut / 2 - r * Math.SQRT1_2,
                    hw - cut / 2 - r * Math.SQRT1_2,
                ],
                [-Math.SQRT1_2, -Math.SQRT1_2],
            ],
        ] as const;
    };
    //  The toe tilts 1° and stands at most 0.1 mm inside its plane once
    //  streamed, so a ball comes down on the sand from about half its
    //  radius times 1°, plus 6 mm, inside the edge: under 2 cm.
    for (const [numbers, ballRadius] of [
        [curved, 0.9],
        [curved, 1.15],
        [{ ...defaults, curveRadius: 1 }, 0.9],
        [{ ...defaults, curveRadius: 0.5 }, 0.4],
    ] as const)
        for (const [wall, [ex, ez], [ix, iz]] of readEdges(numbers))
            it(`scores a ${ballRadius} m ball 2 cm inside the sand's edge at ${wall} on a ${numbers.curveRadius} m curve, and bounces one 1 mm past it back to land on the sand`, ({
                createTestWorld,
            }) => {
                const drop = (into: number) =>
                    fly(createTestWorld(), numbers, {
                        from: { x: ex + ix * into, y: 6, z: ez + iz * into },
                        velocity: { x: 0, y: 0, z: 0 },
                        radius: ballRadius,
                    });
                const inside = drop(0.02);
                //  No bounce before it lands.
                const first = inside.findIndex(
                    ({ velocity, landed }, index) =>
                        index > 0 &&
                        !landed &&
                        velocity.y > inside[index - 1].velocity.y,
                );
                const landed = readLanding(inside);
                expect(first).toBe(-1);
                expect(landed?.position.y).toBeCloseTo(ballRadius, 6);
                //  Where it fell, at the four decimals a launch streams.
                expect(landed?.position.x).toBeCloseTo(ex + ix * 0.02, 4);
                const past = drop(-0.001);
                const bounced = past.findIndex(
                    ({ velocity }) => velocity.y > 0,
                );
                const later = readLanding(past);
                expect(bounced).toBeGreaterThan(0);
                expect(later).not.toBeNull();
                expect(past.indexOf(later ?? past[0])).toBeGreaterThan(bounced);
                //  Back on the sand, inside the edge.
                const into =
                    ((later?.position.x ?? ex) - ex) * ix +
                    ((later?.position.z ?? ez) - ez) * iz;
                expect(into).toBeGreaterThan(0);
            });

    for (const [name, from, velocity] of [
        [
            "grazing the foot curve along the end wall",
            { x: 26, y: 1.6, z: 3 },
            { x: 14, y: 0.5, z: 0 },
        ],
        [
            "at speed into the foot curve",
            { x: 22, y: 3, z: -4 },
            { x: 40, y: -2, z: 3 },
        ],
        [
            "along the side wall's foot",
            { x: 5, y: 2, z: halfWidth - 4 },
            { x: 16, y: 1, z: 6 },
        ],
        [
            "into the corner where the floor, the end wall and the corner cut meet",
            { x: 24, y: 2, z: 12 },
            { x: 12, y: 1, z: 12 },
        ],
        [
            "into the join beside the net, along the side wall",
            { x: 8, y: 1.5, z: halfWidth - 3 },
            { x: -30, y: -3, z: 12 },
        ],
    ] as const)
        it(`crosses the facets' joins ${name} with no kick, no tunnel and no spent budget`, ({
            createTestWorld,
        }) => {
            // At 1.5 m the low shots land before reaching the joins.
            const shotRadius = 1.15;
            const options = { from, velocity, radius: shotRadius };
            const samples = expectBudgetKept(
                createTestWorld(),
                createTestWorld,
                curved,
                options,
            );
            const { contacts, alongOne } = expectClean(
                curved,
                samples,
                shotRadius,
            );
            expect(contacts).toBeGreaterThan(0);
            //  Most ticks meet one plane; the rest meet two at a join.
            expect(alongOne / contacts).toBeGreaterThan(0.6);
        });

    it("never rests in the foot curve: a ball let go there rolls down and lands on the sand, a point", ({
        createTestWorld,
    }) => {
        //  Halfway round the end wall's foot curve, its surface 1 cm off it.
        const centre = halfLength - curved.curveRadius;
        const out = curved.curveRadius - radius - 0.01;
        const samples = fly(createTestWorld(), curved, {
            from: {
                x: centre + out * Math.SQRT1_2,
                y: curved.curveRadius - out * Math.SQRT1_2,
                z: 0,
            },
            velocity: { x: 0, y: 0, z: 0 },
            radius,
        });
        const landing = readLanding(samples);
        expect(landing).not.toBeNull();
        expect(landing?.position.x).toBeLessThan(centre);
        expect(landing?.position.y).toBeCloseTo(radius, 6);
    });

    it("runs a ball skimming onto the foot curve up onto the wall", ({
        createTestWorld,
    }) => {
        const samples = fly(createTestWorld(), curved, {
            from: {
                x: halfLength - curved.curveRadius + 0.3,
                y: radius + 0.05,
                z: 0,
            },
            velocity: { x: 12, y: 0, z: 0 },
            radius,
        });
        const top = Math.max(...samples.map(({ position }) => position.y));
        //  Up past the curve's top, onto the flat wall.
        expect(top).toBeGreaterThan(curved.curveRadius);
    });
});

describe.each([
    ["the flat court", defaults],
    ["the curved court", curved],
])("the net wall on %s", (_name, numbers) => {
    const half = numbers.netThickness / 2;

    it("is played where it is drawn: its thickness, its top and its ends at the side walls", () => {
        const played = buildArena(numbers).bounceOff.find(
            ({ part }) => part === ArenaPart.NetWall,
        );
        expect(played?.size[0]).toBeCloseTo(numbers.netThickness, 9);
        expect(
            (played?.position[1] ?? 0) + (played?.size[1] ?? 0) / 2,
        ).toBeCloseTo(numbers.netHeight, 9);
        const outline = buildNetWall(numbers);
        const top = Math.max(...outline.map(([, y]) => y));
        expect(top).toBeCloseTo(numbers.netHeight, 9);
        //  The drawn wall reaches the court's sides, and the played one
        //  runs on into the walls.
        const across = Math.max(...outline.map(([, , z]) => Math.abs(z)));
        expect(across).toBeCloseTo(numbers.width / 2, 2);
        expect((played?.size[2] ?? 0) / 2).toBeGreaterThan(numbers.width / 2);
        for (const pane of buildNetPanes(numbers))
            for (const [x] of pane.corners)
                expect(Math.abs(x)).toBeCloseTo(half, 9);
    });

    for (const ballRadius of [0.9, 1.15])
        for (const speed of [3, 25])
            it(`turns a ${ballRadius} m ball at ${speed} m/s off its top edge as a sphere off an edge`, ({
                createTestWorld,
            }) => {
                //  In the middle and by the side wall, where the top edge
                //  meets the wall: the net's edge alone turns the ball, no
                //  facet of the wall.
                for (const z of [0, numbers.width / 2 - ballRadius - 0.3]) {
                    //  Straight down onto the middle of the top: back up.
                    const middle = fly(createTestWorld(), numbers, {
                        from: {
                            x: 0,
                            y: numbers.netHeight + ballRadius + 2,
                            z,
                        },
                        velocity: { x: 0, y: -speed, z: 0 },
                        radius: ballRadius,
                        restitution: 0.6,
                    });
                    const up = middle.find(({ velocity }) => velocity.y > 0);
                    expect(up?.velocity.x).toBeCloseTo(0, 9);
                    //  Half a radius past the edge: off along the line from
                    //  the edge to the centre, with the bounce's restitution.
                    const off = half + ballRadius / 2;
                    const edge = fly(createTestWorld(), numbers, {
                        from: {
                            x: off,
                            y: numbers.netHeight + ballRadius + 2,
                            z,
                        },
                        velocity: { x: 0, y: -speed, z: 0 },
                        radius: ballRadius,
                        restitution: 0.6,
                    });
                    const turned = edge.findIndex(
                        ({ velocity }) => velocity.x > 1e-6,
                    );
                    expect(turned).toBeGreaterThan(0);
                    const after = edge[turned].velocity;
                    const normal = new Vector3(
                        ballRadius / 2,
                        Math.sqrt(
                            ballRadius * ballRadius - (ballRadius / 2) ** 2,
                        ),
                        0,
                    ).normalize();
                    //  The fall's velocity that tick, reflected off the edge's
                    //  normal with the bounce's restitution.
                    const free = edge[turned - 1].velocity.clone();
                    free.y -= gravity * tick;
                    const expected = free
                        .clone()
                        .addScaledVector(normal, -1.6 * free.dot(normal));
                    expect(after.distanceTo(expected)).toBeLessThan(1e-6);
                    expectClean(numbers, edge, ballRadius);
                }
            });

    for (const ballRadius of [0.9, 1.15])
        it(`keeps a ${ballRadius} m ball on its side at its foot, slow and fast, and at the side walls`, ({
            createTestWorld,
        }) => {
            //  Falling just clear of its face: lands, untouched.
            const clear = fly(createTestWorld(), numbers, {
                from: { x: half + ballRadius + 0.001, y: 5, z: 0 },
                velocity: { x: 0, y: 0, z: 0 },
                radius: ballRadius,
            });
            expect(readLanding(clear)?.position.x).toBeCloseTo(
                half + ballRadius + 0.001,
                9,
            );
            //  Driven into its foot, slow and fast, in the middle and by
            //  the side wall, where the net meets the wall's curve.
            for (const speed of [2, 40])
                for (const z of [0, numbers.width / 2 - ballRadius - 0.3]) {
                    const samples = fly(createTestWorld(), numbers, {
                        from: { x: 6, y: ballRadius + 0.6, z },
                        velocity: { x: -speed, y: 1, z: 0 },
                        radius: ballRadius,
                    });
                    for (const { position } of samples)
                        if (position.y < numbers.netHeight)
                            expect(position.x).toBeGreaterThan(
                                half + ballRadius - 1e-6,
                            );
                }
        });
});
