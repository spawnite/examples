// @vitest-environment node
import { measureLength } from "@spawnite/engine/core";
import { describe, expect, it } from "vitest";
import { isInsideCourt, readArenaNumbers } from "../../src/arena/dimensions";
import { carFootprintRadius } from "../../src/car/car";
import {
    findMatchWinner,
    firstCountSeconds,
    MatchPhase,
    openServeOrder,
    passServe,
    readCelebrationSpot,
    readCountdownSeconds,
    readFirstCountSeconds,
    readServeLeftSeconds,
    readMatchRules,
    readSeatSpot,
    readServeSpot,
    type ServeOrder,
} from "../../src/rules/match";
import { Side } from "../../src/rules/sides";
import { tuningDefaults } from "../../src/tuning/defaults";

//  The match as pure functions: one set to 7 by two, capped at 9, and the
//  serve order the old volleyball's `passServe` keeps.

const rules = readMatchRules({
    ...tuningDefaults,
    pointsToWin: 7,
    winBy: 2,
    pointsCap: 9,
});
const { Orange, Blue } = Side;

describe("the score", () => {
    it("ends at 7 with a lead of two", () => {
        expect(findMatchWinner({ orange: 7, blue: 5 }, rules)).toBe(Orange);
        expect(findMatchWinner({ orange: 3, blue: 7 }, rules)).toBe(Blue);
        expect(findMatchWinner({ orange: 6, blue: 5 }, rules)).toBeNull();
    });

    it("plays on past 7 until a side leads by two", () => {
        expect(findMatchWinner({ orange: 7, blue: 6 }, rules)).toBeNull();
        expect(findMatchWinner({ orange: 8, blue: 7 }, rules)).toBeNull();
        expect(findMatchWinner({ orange: 6, blue: 8 }, rules)).toBe(Blue);
    });

    it("ends at the cap of 9 whatever the lead", () => {
        expect(findMatchWinner({ orange: 8, blue: 8 }, rules)).toBeNull();
        expect(findMatchWinner({ orange: 9, blue: 8 }, rules)).toBe(Orange);
        expect(findMatchWinner({ orange: 8, blue: 9 }, rules)).toBe(Blue);
    });

    it("reads its numbers from the Rules sliders", () => {
        const short = readMatchRules({
            ...tuningDefaults,
            pointsToWin: 3,
            winBy: 1,
            pointsCap: 3,
        });
        expect(findMatchWinner({ orange: 3, blue: 2 }, short)).toBe(Orange);
    });
});

describe("the serve order", () => {
    it("opens with the first side's first server", () => {
        expect(openServeOrder(Orange)).toMatchObject({
            servingSide: Orange,
            orangeServer: 0,
        });
        expect(openServeOrder(Blue)).toMatchObject({
            servingSide: Blue,
            blueServer: 0,
        });
    });

    it("keeps the server while the serving side wins, and changes it when a side wins the serve back", () => {
        let order: ServeOrder = openServeOrder(Orange);
        const servers: string[] = [];
        const winners = [Orange, Orange, Blue, Blue, Orange, Blue, Orange];
        for (const winner of winners) {
            order = passServe(order, winner);
            const index =
                order.servingSide === Orange
                    ? order.orangeServer
                    : order.blueServer;
            servers.push(`${order.servingSide}${index}`);
        }
        expect(servers).toEqual([
            "orange0",
            "orange0",
            //  Blue's first serve is its first server's.
            "blue0",
            "blue0",
            //  Orange wins the serve back: its other car serves.
            "orange1",
            "blue1",
            "orange0",
        ]);
    });
});

describe("the spots", () => {
    it("stands the server 6 m behind the held ball, the partner behind it away from the last point, and the receivers back", () => {
        const order = openServeOrder(Orange);
        const spot = (side: Side, seat: number, lastPointZ = 0) =>
            readSeatSpot(tuningDefaults, { order, side, seat, lastPointZ });
        expect(spot(Orange, 0)).toMatchObject({ x: -22, z: 0 });
        expect(spot(Orange, 1)).toMatchObject({ x: -28, z: 6 });
        expect(spot(Orange, 1, 5)).toMatchObject({ x: -28, z: -6 });
        expect(spot(Blue, 0)).toMatchObject({ x: 22, z: 8 });
        expect(spot(Blue, 1)).toMatchObject({ x: 22, z: -8 });
        //  Each car faces the net.
        expect(spot(Orange, 0).yaw).toBeCloseTo(-Math.PI / 2);
        expect(spot(Blue, 0).yaw).toBeCloseTo(Math.PI / 2);
    });
});

describe("what each car that does not serve faces", () => {
    //  A camera behind the car, the ball camera's included, looks down the
    //  court: the held ball stands ahead of the car, within 45 degrees of
    //  its nose, for both sides' servers and the receivers alike.
    const cases = [Orange, Blue].flatMap((first) =>
        [0, 1].map((server) => [first, server] as const),
    );
    it.each(cases)("%s serving from seat %i", (first, server) => {
        const order = {
            ...openServeOrder(first),
            orangeServer: server,
            blueServer: server,
        };
        const ball = readServeSpot(tuningDefaults, first);
        for (const side of [Orange, Blue])
            for (const seat of [0, 1]) {
                if (side === first && seat === server) continue;
                for (const lastPointZ of [-3, 3]) {
                    const car = readSeatSpot(tuningDefaults, {
                        order,
                        side,
                        seat,
                        lastPointZ,
                    });
                    //  A yaw about +y from -z: the nose's x and z.
                    const noseX = -Math.sin(car.yaw);
                    const noseZ = -Math.cos(car.yaw);
                    const toX = ball.x - car.x;
                    const toZ = ball.z - car.z;
                    const cosine =
                        (noseX * toX + noseZ * toZ) / measureLength(toX, toZ);
                    expect(cosine).toBeGreaterThan(Math.SQRT1_2);
                }
            }
    });
});

describe("the celebration's line-up", () => {
    //  The drawn car's half length and half width, `car.ts`'s bounds.
    const halfLength = 0.641;
    const halfWidth = 0.46;
    it.each([Orange, Blue])(
        "stands %s's winners close as a staggered line-up, facing their own end, each nose turned in toward the other",
        (side) => {
            const spots = [0, 1].map((seat) =>
                readCelebrationSpot(tuningDefaults, side, seat),
            );
            const ownEnd = side === Orange ? -1 : 1;
            for (const spot of spots) {
                //  The way the car faces: -z turned by its yaw about +y.
                const facing = {
                    x: -Math.sin(spot.yaw),
                    z: -Math.cos(spot.yaw),
                };
                expect(Math.sign(facing.x)).toBe(ownEnd);
                //  Turned in by 15 to 35 degrees, toward the pair's middle.
                const turn = Math.asin(Math.abs(facing.z));
                expect(turn).toBeGreaterThan((15 * Math.PI) / 180);
                expect(turn).toBeLessThan((35 * Math.PI) / 180);
                expect(Math.sign(facing.z)).toBe(-Math.sign(spot.z));
            }
            const [a, b] = spots;
            if (!a || !b) throw new Error("Two spots.");
            //  Close: their sides under 1 m apart, never touching, and the
            //  cars' footprints clear of each other.
            const reach = (yaw: number) =>
                halfWidth * Math.abs(Math.sin(yaw)) +
                halfLength * Math.abs(Math.cos(yaw));
            const gap = Math.abs(a.z - b.z) - reach(a.yaw) - reach(b.yaw);
            expect(gap).toBeGreaterThan(0.3);
            expect(gap).toBeLessThan(1);
            expect(Math.abs(a.z - b.z)).toBeGreaterThanOrEqual(
                2 * carFootprintRadius,
            );
            //  Staggered: the car on the end camera's right, which looks
            //  from the side's own end toward the net, stands 1.2 m
            //  nearer that end.
            const right = side === Orange ? 1 : -1;
            const near = spots.find((spot) => Math.sign(spot.z) === right);
            const far = spots.find((spot) => Math.sign(spot.z) === -right);
            if (!near || !far) throw new Error("One car each side.");
            expect(Math.abs(near.x) - Math.abs(far.x)).toBeCloseTo(1.2);
        },
    );
    it.each([
        [Orange, 0],
        [Orange, 1],
        [Blue, 0],
        [Blue, 1],
    ])(
        "stands %s's seat %i, the best player's, as the near car on the camera's right",
        (side, best) => {
            const right = side === Orange ? 1 : -1;
            const near = readCelebrationSpot(
                tuningDefaults,
                side,
                best,
                undefined,
                best,
            );
            const far = readCelebrationSpot(
                tuningDefaults,
                side,
                1 - best,
                undefined,
                best,
            );
            expect(Math.sign(near.z)).toBe(right);
            expect(Math.sign(far.z)).toBe(-right);
            expect(Math.abs(near.x) - Math.abs(far.x)).toBeCloseTo(1.2);
        },
    );
});

//  The shortest, narrowest floor with the deepest corner walls, flat and
//  with its walls curved, where the flat floor ends the radius further in.
const smallCourt = readArenaNumbers({
    ...tuningDefaults,
    arenaLength: 32,
    arenaWidth: 30,
    cornerCut: 14,
});
describe.each([
    ["", smallCourt],
    [" with its walls curved 2.5 m", { ...smallCourt, curveRadius: 2.5 }],
])("the spots on a small court%s", (_name, court) => {
    //  At the default spots and at the widest spots the sliders allow.
    const spotTunings: [string, typeof tuningDefaults][] = [
        ["the default spots", tuningDefaults],
        [
            "the widest spots",
            {
                ...tuningDefaults,
                serverX: -50,
                partnerX: -50,
                partnerZ: 40,
                receiverX: -50,
                receiverZ: 40,
            },
        ],
    ];
    for (const [name, tuning] of spotTunings)
        for (const first of [Orange, Blue])
            it(`keeps every car and the ball inside the court at ${name}, ${first} serving`, () => {
                const order = openServeOrder(first);
                const spots = [Orange, Blue].flatMap((side) =>
                    [0, 1].map((seat) =>
                        readSeatSpot(tuning, {
                            order,
                            side,
                            seat,
                            lastPointZ: 3,
                            court,
                        }),
                    ),
                );
                for (const spot of spots) {
                    expect(
                        isInsideCourt(
                            court,
                            spot.x,
                            spot.z,
                            carFootprintRadius,
                        ),
                    ).toBe(true);
                    expect(Math.abs(spot.x)).toBeGreaterThanOrEqual(
                        court.netThickness / 2 + carFootprintRadius,
                    );
                }
                for (const [i, a] of spots.entries())
                    for (const b of spots.slice(i + 1))
                        expect(
                            measureLength(a.x - b.x, a.z - b.z),
                        ).toBeGreaterThanOrEqual(2 * carFootprintRadius);
                const ball = readServeSpot(tuning, first, court);
                expect(
                    isInsideCourt(court, ball.x, ball.z, tuning.ballRadius),
                ).toBe(true);
                //  The server stands behind the held ball, farther from
                //  the net.
                const server = readSeatSpot(tuning, {
                    order,
                    side: first,
                    seat:
                        first === Orange
                            ? order.orangeServer
                            : order.blueServer,
                    lastPointZ: 0,
                    court,
                });
                expect(Math.abs(server.x)).toBeGreaterThan(Math.abs(ball.x));
            });
});

describe("a formation the sliders would overlap", () => {
    const formations: [string, Partial<typeof tuningDefaults>][] = [
        ["a server in front of the held ball", { serverX: -2 }],
        ["receivers on one spot", { receiverZ: 0 }],
        ["a partner on the server's spot", { partnerX: -22, partnerZ: 0 }],
        ["a ball held at the roof", { serveBallHeight: 10, roofHeight: 10 }],
        [
            "a far partner on the server's spot on a short floor",
            { arenaLength: 32, partnerX: -50, partnerZ: 0 },
        ],
    ];
    for (const [name, change] of formations)
        for (const first of [Orange, Blue])
            it(`resolves ${name}, ${first} serving`, () => {
                const tuning = { ...tuningDefaults, ...change };
                const court = readArenaNumbers(tuning);
                const order = openServeOrder(first);
                const spot = (side: Side, seat: number) =>
                    readSeatSpot(tuning, {
                        order,
                        side,
                        seat,
                        lastPointZ: 0,
                        court,
                    });
                for (const side of [Orange, Blue]) {
                    const [a, b] = [spot(side, 0), spot(side, 1)];
                    expect(
                        measureLength(a.x - b.x, a.z - b.z),
                    ).toBeGreaterThanOrEqual(2 * carFootprintRadius);
                }
                const ball = readServeSpot(tuning, first, court);
                const server = spot(
                    first,
                    first === Orange ? order.orangeServer : order.blueServer,
                );
                expect(Math.abs(server.x)).toBeGreaterThanOrEqual(
                    Math.abs(ball.x) + carFootprintRadius + tuning.ballRadius,
                );
                expect(ball.y - tuning.ballRadius).toBeGreaterThanOrEqual(0);
                expect(ball.y + tuning.ballRadius).toBeLessThanOrEqual(
                    court.roofHeight,
                );
            });
});

describe("readCountdownSeconds", () => {
    it.each([
        [
            "the first serve, the tuned count shorter",
            0,
            0,
            1,
            firstCountSeconds,
        ],
        ["the first serve, the tuned count longer", 0, 0, 4, 4],
        ["a later serve", 1, 0, 1, 1],
        ["a later serve at a level score", 2, 2, 1, 1],
    ])("counts %s", (_, orange, blue, countdownSeconds, seconds) => {
        expect(
            readCountdownSeconds({ orange, blue }, { countdownSeconds }),
        ).toBe(seconds);
    });
});

describe("readServeLeftSeconds", () => {
    it.each([
        ["a first serve's count", MatchPhase.Countdown, 0, 1.5, 1.5],
        ["a later serve's count", MatchPhase.Countdown, 3, 0.25, 0.75],
        ["a count past its GO!", MatchPhase.Countdown, 3, 1.25, -0.25],
        ["the play after it", MatchPhase.Playing, 3, 0.5, -0.5],
    ])("reads %s", (_, phase, orange, sinceSeconds, leftSeconds) => {
        expect(
            readServeLeftSeconds(
                { phase, orange, blue: 0, isWaitingForPages: false },
                sinceSeconds,
                { countdownSeconds: 1 },
            ),
        ).toBe(leftSeconds);
    });

    it("reads no serve in sight while the first count waits for the pages", () => {
        expect(
            readServeLeftSeconds(
                {
                    phase: MatchPhase.Countdown,
                    orange: 0,
                    blue: 0,
                    isWaitingForPages: true,
                },
                20,
                { countdownSeconds: 1 },
            ),
        ).toBe(Infinity);
    });
});

describe("readFirstCountSeconds", () => {
    it.each([
        [1, firstCountSeconds],
        [3, 3],
        [4, 4],
    ])(
        "counts the first serve's beats from a tuned %s s",
        (countdownSeconds, seconds) => {
            expect(readFirstCountSeconds({ countdownSeconds })).toBe(seconds);
        },
    );
});
