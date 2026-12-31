// @vitest-environment node
import { Vector3 } from "three";
import { describe, expect, it } from "vitest";
import {
    findScoredSpan,
    readServeFlight,
    shapeServe,
    solveServeLob,
    sweepCappedLaunches,
    traceLaunch,
    type ServeFlight,
} from "../../src/rules/serve";
import {
    isInsideCourt,
    readArenaNumbers,
    type ArenaNumbers,
} from "../../src/arena/dimensions";
import { readCurveRadius } from "../../src/arena/surface";
import { readServeSpot } from "../../src/rules/match";
import { Side } from "../../src/rules/sides";
import { tuningDefaults, type Tuning } from "../../src/tuning/defaults";

//  The serve's launches, stepped as the ball's flight steps them: the
//  timeout lob solved to clear the net wall and land past it, the cap on a
//  hard serve, and the raise of a short one. The room test in
//  `rally.test.ts` checks the same launches on the real flight.

const tick = 1 / 60;
// The tight caps and fixed launch angles assume this net and ball.
const referenceCourt = { ...tuningDefaults, ballRadius: 1.15, netHeight: 5 };
const from = new Vector3(-16, tuningDefaults.serveBallHeight, 0);

/** Whether a ball's centre at `x`, `z` lands on `court`'s sand by the
 *  serve's own landing margin: the ball's radius in from a flat court's
 *  walls, and on a curved court past the curve and the toe plane's room. */
function landsOnSand(
    court: ArenaNumbers,
    flight: ServeFlight,
    x: number,
    z: number,
) {
    const inset = flight.landingMargin - readCurveRadius(court);
    return isInsideCourt(court, x, z, inset);
}

function flightOf(tuning: Readonly<Tuning> = tuningDefaults) {
    return readServeFlight(tuning, readArenaNumbers(tuning), tick);
}

/** A light ball under a 10 m roof with no cap, held low 3 m from the
 *  net: its lobs that clear the 5 m wall are slow and high. */
const lightLow: [Partial<Tuning>, { x: number; y: number; z: number }] = [
    {
        ballGravity: 1,
        ballRadius: 1.15,
        netHeight: 5,
        roofHeight: 10,
        serveSpeedCap: 0,
    },
    { x: -3, y: 1.4, z: 0 },
];

/** Whether `velocity` from `held` clears the net wall by the margin under
 *  the roof and lands on the sand of the half `sign` names, never past
 *  the cap. */
function isLegalLob(
    held: Vector3,
    velocity: Vector3,
    sign: number,
    tuning: Readonly<Tuning>,
) {
    const flight = flightOf(tuning);
    const path = traceLaunch(held, velocity, flight);
    return (
        (tuning.serveSpeedCap <= 0 ||
            velocity.length() <= tuning.serveSpeedCap + 1e-9) &&
        path.netClearance >= tuning.serveNetMargin - 1e-9 &&
        path.highest <= tuning.roofHeight - tuning.ballRadius &&
        path.landingX !== null &&
        sign * path.landingX > 0 &&
        landsOnSand(
            readArenaNumbers(tuning),
            flight,
            path.landingX,
            path.landingZ ?? 0,
        )
    );
}

describe("a scored span", () => {
    //  The span where a score that rises to one peak and falls is 0 or
    //  more, found to within a millionth of the range.
    it.each([
        [
            "a narrow peak",
            (at: number) => 0.5 - 100 * (at - 3.1) ** 2,
            [3.1 - Math.sqrt(0.005), 3.1 + Math.sqrt(0.005)],
        ],
        [
            "a narrow peak near the low end",
            (at: number) => 0.1 - 50 * (at - 0.05) ** 2,
            [0.05 - Math.sqrt(0.002), 0.05 + Math.sqrt(0.002)],
        ],
        ["a score that only rises", (at: number) => at - 4, [4, 10]],
        ["a score that only falls", (at: number) => 6 - at, [0, 6]],
        ["a score at 0 or more throughout", () => 1, [0, 10]],
        [
            "a score that never reaches 0",
            (at: number) => -1 - (at - 5) ** 2,
            null,
        ],
    ] as const)("finds %s", (_, score, span) => {
        const found = findScoredSpan(score, 0, 10, 40);
        if (span === null) {
            expect(found).toBeNull();
            return;
        }
        expect(found?.low).toBeCloseTo(span[0], 6);
        expect(found?.high).toBeCloseTo(span[1], 6);
    });
});

describe("the timeout lob", () => {
    it("clears the net and lands on the far sand from the configured serve spot", () => {
        const held = new Vector3().copy(
            readServeSpot(tuningDefaults, Side.Orange),
        );
        const flight = flightOf();
        const { velocity, isFull } = solveServeLob(
            held,
            Side.Blue,
            tuningDefaults,
            flight,
        );
        expect(isFull).toBe(true);
        expect(isLegalLob(held, velocity, 1, tuningDefaults)).toBe(true);
        expect(traceLaunch(held, velocity, flight).landingX).toBeCloseTo(
            tuningDefaults.serveRaiseLanding,
            1,
        );
        expect(velocity.z).toBe(0);
    });

    const courts: [string, Partial<Tuning>][] = [
        ["the reference court", { ballRadius: 1.15, netHeight: 5 }],
        ["the tallest, thickest net wall", { netHeight: 6, netThickness: 1 }],
        ["the lowest, thinnest net wall", { netHeight: 1, netThickness: 0.1 }],
        ["the heaviest, draggiest ball", { ballGravity: 12, ballDrag: 0.01 }],
        [
            "the lightest ball under the lowest roof",
            { ballGravity: 1, ballRadius: 1.15, netHeight: 5, roofHeight: 10 },
        ],
    ];
    for (const [name, change] of courts)
        it(`clears the net wall by the margin and lands 8 m past it, on ${name}`, () => {
            const tuning = { ...tuningDefaults, ...change };
            const flight = flightOf(tuning);
            const { velocity, isFull } = solveServeLob(
                from,
                Side.Blue,
                tuning,
                flight,
            );
            expect(isFull).toBe(true);
            expect(velocity.length()).toBeLessThanOrEqual(tuning.serveSpeedCap);
            const path = traceLaunch(from, velocity, flight);
            expect(path.netClearance).toBeGreaterThanOrEqual(
                tuning.serveNetMargin - 1e-9,
            );
            expect(path.landingX).toBeCloseTo(tuning.serveRaiseLanding, 1);
            expect(path.highest).toBeLessThanOrEqual(
                tuning.roofHeight - tuning.ballRadius,
            );
            expect(velocity.z).toBe(0);
        });

    it("lobs over the tallest net wall under the lowest roof, past the mark no arc under the roof reaches", () => {
        //  The 1.15 m ball's centre clears the 6 m wall by the margin only
        //  on an arc that rises near the 10 m roof, and such an arc lands
        //  past the 8 m mark: no full solution, so the fallback picks the
        //  deepest launch that clears and lands inside.
        const tuning = {
            ...tuningDefaults,
            ballRadius: 1.15,
            netHeight: 6,
            roofHeight: 10,
        };
        const flight = flightOf(tuning);
        const { velocity, isFull } = solveServeLob(
            from,
            Side.Blue,
            tuning,
            flight,
        );
        expect(isFull).toBe(false);
        const path = traceLaunch(from, velocity, flight);
        expect(path.netClearance).toBeGreaterThanOrEqual(
            tuning.serveNetMargin - 1e-9,
        );
        expect(path.highest).toBeLessThanOrEqual(
            tuning.roofHeight - tuning.ballRadius,
        );
        expect(path.landingX).toBeGreaterThan(tuning.serveRaiseLanding);
        expect(
            landsOnSand(
                readArenaNumbers(tuning),
                flight,
                path.landingX ?? Infinity,
                path.landingZ ?? 0,
            ),
        ).toBe(true);
    });

    const fallbacks: [
        string,
        Partial<Tuning>,
        { x: number; y: number; z: number },
        { x: number; z: number },
    ][] = [
        //  Close to a 6 m wall under a 10 m roof, every arc that lands on
        //  the mark meets the wall: the lob lands short of the mark.
        [
            "short of the mark, held close to the tallest net wall",
            { ballRadius: 1.15, netHeight: 6, roofHeight: 10 },
            { x: -3, y: 4, z: 0 },
            { x: 1, z: 0 },
        ],
        //  On a short court with no cap, the 1.15 m ball's lowest arc that
        //  clears the tallest, thickest wall at the mark meets the 10 m
        //  roof: the lob lands past the mark, short of the curve's toe.
        [
            "past the mark, on a short uncapped court",
            {
                arenaLength: 44,
                ballRadius: 1.15,
                netHeight: 6,
                netThickness: 1,
                roofHeight: 10,
                serveSpeedCap: 0,
            },
            { x: -16, y: 1.4, z: 0 },
            { x: 1, z: 0 },
        ],
        //  A light ball held low by the net clears it only on a slow, high
        //  arc: at each upward speed the launches that clear are a span a
        //  few centimetres a second wide.
        [
            "short of the mark, a light ball held low by the net",
            ...lightLow,
            { x: 1, z: 0 },
        ],
        //  The same along an aim toward a side wall, whose floor ends at
        //  that wall short of the end wall.
        [
            "along an aim toward a side wall, a light ball held low",
            lightLow[0],
            { x: -3, y: 1.4, z: 18 },
            { x: 1, z: 0.6 },
        ],
    ];
    for (const [name, change, at, heading] of fallbacks)
        it.each([
            [Side.Blue, 1],
            [Side.Orange, -1],
        ])(
            `lobs onto the far sand, clearing the net wall under the roof, ${name}, toward %s`,
            (toward, sign) => {
                const tuning = { ...tuningDefaults, ...change };
                const flight = flightOf(tuning);
                const held = new Vector3(sign * at.x, at.y, at.z);
                const { velocity, isFull } = solveServeLob(
                    held,
                    toward,
                    tuning,
                    flight,
                    { x: sign * heading.x, z: heading.z },
                );
                expect(isFull).toBe(false);
                expect(isLegalLob(held, velocity, sign, tuning)).toBe(true);
            },
        );

    it("starts near 9.4 m/s forward and at least 6.4 m/s up on a low-net court", () => {
        //  A 0.9 m ball at 5 m/s² over a 3.5 m net wall.
        const tuning = {
            ...tuningDefaults,
            ballRadius: 0.9,
            ballGravity: 5,
            netHeight: 3.5,
        };
        const { velocity } = solveServeLob(
            from,
            Side.Blue,
            tuning,
            flightOf(tuning),
        );
        expect(velocity.y).toBeGreaterThanOrEqual(6.4);
        expect(velocity.x).toBeGreaterThan(7);
        expect(velocity.x).toBeLessThan(12);
    });

    it("mirrors for blue's serve", () => {
        const blueFrom = from.clone().setX(16);
        const { velocity } = solveServeLob(
            blueFrom,
            Side.Orange,
            tuningDefaults,
            flightOf(),
        );
        const path = traceLaunch(blueFrom, velocity, flightOf());
        expect(path.landingX).toBeCloseTo(-tuningDefaults.serveRaiseLanding, 1);
    });
});

describe("the lob under a tight cap", () => {
    it("stays under the cap and says it is not the full solution where none fits", () => {
        const tuning = { ...tuningDefaults, serveSpeedCap: 8 };
        const { velocity, isFull } = solveServeLob(
            from,
            Side.Blue,
            tuning,
            flightOf(tuning),
        );
        expect(isFull).toBe(false);
        expect(velocity.length()).toBeLessThanOrEqual(8 + 1e-9);
    });

    it("lands deepest among the capped launches that clear, where one clears", () => {
        //  Close to the net: a lob clears it under the cap, but none
        //  reaches 8 m past it.
        const near = new Vector3(-3, tuningDefaults.serveBallHeight, 0);
        const tuning = { ...referenceCourt, serveSpeedCap: 8 };
        const flight = flightOf(tuning);
        const { velocity, isFull } = solveServeLob(
            near,
            Side.Blue,
            tuning,
            flight,
        );
        expect(isFull).toBe(false);
        expect(velocity.length()).toBeCloseTo(8, 6);
        const path = traceLaunch(near, velocity, flight);
        expect(path.netClearance).toBeGreaterThanOrEqual(tuning.serveNetMargin);
        expect(path.landingX).toBeGreaterThan(0);
        expect(path.landingX).toBeLessThan(tuning.serveRaiseLanding);
    });

    for (const cap of [0.5, 4, 6])
        it(`never passes a cap of ${cap} m/s, below the lob's first upward speed`, () => {
            const tuning = { ...tuningDefaults, serveSpeedCap: cap };
            const { velocity, isFull } = solveServeLob(
                from,
                Side.Blue,
                tuning,
                flightOf(tuning),
            );
            expect(isFull).toBe(false);
            expect(velocity.length()).toBeLessThanOrEqual(cap + 1e-9);
        });

    it("calls no arc full that would meet the roof, and keeps its fallback under it", () => {
        //  The ball's centre must pass 9.9 m over the net wall and can rise
        //  only to 9.1 m under the roof.
        const tuning = {
            ...tuningDefaults,
            netHeight: 6,
            roofHeight: 10,
            serveNetMargin: 3,
        };
        const flight = flightOf(tuning);
        const { velocity, isFull } = solveServeLob(
            from,
            Side.Blue,
            tuning,
            flight,
        );
        expect(isFull).toBe(false);
        expect(traceLaunch(from, velocity, flight).highest).toBeLessThanOrEqual(
            tuning.roofHeight - tuning.ballRadius,
        );
    });

    it("falls back on a capped arc that clears the net wall under the roof, past the mark", () => {
        //  No arc lands on the 8 m mark: the slower ones meet the net wall.
        //  A capped arc clears it and lands past the mark.
        const tuning = {
            ...referenceCourt,
            netHeight: 6,
            roofHeight: 10,
            serveNetMargin: 1,
            serveSpeedCap: 12,
        };
        const flight = flightOf(tuning);
        const { velocity, isFull } = solveServeLob(
            from,
            Side.Blue,
            tuning,
            flight,
        );
        expect(isFull).toBe(false);
        const path = traceLaunch(from, velocity, flight);
        expect(path.netClearance).toBeGreaterThanOrEqual(1 - 1e-9);
        expect(path.highest).toBeLessThanOrEqual(
            tuning.roofHeight - tuning.ballRadius,
        );
        expect(path.landingX).toBeGreaterThan(0);
    });

    it("serves the deepest capped arc on the floor when the mark is moved in from the end wall", () => {
        //  A 25 m mark on a 32 m floor: the room serves the arc under the
        //  cap that clears and lands deepest inside the end wall.
        const tuning = {
            ...tuningDefaults,
            arenaLength: 32,
            serveRaiseLanding: 25,
            serveSpeedCap: 11.5,
        };
        const court = readArenaNumbers(tuning);
        const at = readServeSpot(tuning, Side.Orange, court);
        const near = new Vector3(at.x, at.y, at.z);
        const flight = readServeFlight(tuning, court, tick);
        const { velocity, isFull } = solveServeLob(
            near,
            Side.Blue,
            tuning,
            flight,
        );
        expect(isFull).toBe(false);
        expect(velocity.length()).toBeLessThanOrEqual(11.5 + 1e-9);
        const path = traceLaunch(near, velocity, flight);
        expect(path.netClearance).toBeGreaterThanOrEqual(tuning.serveNetMargin);
        //  The sand ends the curve's radius in from the end wall.
        const edge = 16 - Math.max(tuning.ballRadius, readCurveRadius(court));
        expect(path.landingX).toBeGreaterThan(edge - 1.5);
        expect(path.landingX).toBeLessThanOrEqual(edge);
    });

    it("aims the lowest cap's launch at the net, not straight up", () => {
        const tuning = { ...tuningDefaults, serveSpeedCap: 0.5 };
        const { velocity } = solveServeLob(
            from,
            Side.Blue,
            tuning,
            flightOf(tuning),
        );
        expect(velocity.x).toBeGreaterThan(0);
    });

    it("keeps the mark inside the court when the slider puts it past the end wall, and warns", () => {
        const tuning = {
            ...tuningDefaults,
            arenaLength: 32,
            serveRaiseLanding: 25,
        };
        const near = new Vector3(-10, tuning.serveBallHeight, 0);
        const flight = flightOf(tuning);
        const { velocity, isFull } = solveServeLob(
            near,
            Side.Blue,
            tuning,
            flight,
        );
        expect(isFull).toBe(false);
        expect(
            traceLaunch(near, velocity, flight).landingX,
        ).toBeLessThanOrEqual(16 - tuning.ballRadius);
    });

    it("finds the full solution at a cap the default lob fits under", () => {
        const tuning = { ...tuningDefaults, serveSpeedCap: 12 };
        const { velocity, isFull } = solveServeLob(
            from,
            Side.Blue,
            tuning,
            flightOf(tuning),
        );
        expect(isFull).toBe(true);
        expect(velocity.length()).toBeLessThanOrEqual(12);
    });
});

describe("a served hit", () => {
    it("is capped at the serve cap, its direction kept", () => {
        //  Steep enough that the capped launch still clears the net wall.
        const hard = new Vector3(30, 12, 2);
        const shaped = shapeServe(
            hard,
            from,
            referenceCourt,
            flightOf(referenceCourt),
        );
        expect(shaped.length()).toBeCloseTo(referenceCourt.serveSpeedCap, 6);
        expect(
            shaped.clone().normalize().dot(hard.clone().normalize()),
        ).toBeCloseTo(1, 9);
    });

    it("keeps its speed with the cap at 0", () => {
        const hard = new Vector3(30, 12, 2);
        const tuning = { ...referenceCourt, serveSpeedCap: 0 };
        //  It crosses under the roof, so the raise leaves it alone too.
        const path = traceLaunch(from, hard, flightOf(tuning));
        expect(path.netClearance).toBeGreaterThan(0);
        expect(path.highest).toBeLessThan(
            tuning.roofHeight - tuning.ballRadius,
        );
        const shaped = shapeServe(hard, from, tuning, flightOf(tuning));
        expect(shaped.toArray()).toEqual(hard.toArray());
    });

    it("leaves a serve that crosses alone", () => {
        const good = new Vector3(14, 7, 1);
        expect(
            traceLaunch(from, good, flightOf(referenceCourt)).landingX,
        ).toBeGreaterThan(0);
        expect(
            shapeServe(
                good,
                from,
                referenceCourt,
                flightOf(referenceCourt),
            ).toArray(),
        ).toEqual(good.toArray());
    });

    it("raises a short serve to land 8 m past the net wall, clear of it", () => {
        for (const short of [
            new Vector3(3, 2, 0),
            //  Into the net wall.
            new Vector3(20, 0.5, 0),
            //  Backwards: raised straight at the net.
            new Vector3(-6, 3, 1),
        ]) {
            expect(
                traceLaunch(from, short, flightOf()).netClearance < 0 ||
                    (traceLaunch(from, short, flightOf()).landingX ?? 0) < 0,
            ).toBe(true);
            const raised = shapeServe(short, from, tuningDefaults, flightOf());
            const path = traceLaunch(from, raised, flightOf());
            expect(path.netClearance).toBeGreaterThanOrEqual(
                tuningDefaults.serveNetMargin - 1e-9,
            );
            expect(path.landingX).toBeCloseTo(
                tuningDefaults.serveRaiseLanding,
                1,
            );
        }
    });

    it("raises a served hit that would meet the roof, to land past the net wall under it", () => {
        const flight = flightOf();
        const shaped = shapeServe(
            new Vector3(1, 30, 0),
            from,
            tuningDefaults,
            flight,
        );
        const path = traceLaunch(from, shaped, flight);
        expect(path.highest).toBeLessThanOrEqual(
            tuningDefaults.roofHeight - tuningDefaults.ballRadius,
        );
        expect(path.landingX).toBeCloseTo(tuningDefaults.serveRaiseLanding, 1);
    });

    it.each([0, 2.56])(
        "turns a raised serve's aim in, to land inside a corner wall curved %f m",
        (curveRadius) => {
            const tuning = {
                ...tuningDefaults,
                arenaLength: 32,
                arenaWidth: 30,
                cornerCut: 14,
                serveRaiseLanding: 25,
                curveRadius,
            };
            const court = readArenaNumbers(tuning);
            const at = readServeSpot(tuning, Side.Orange, court);
            const near = new Vector3(at.x, at.y, at.z);
            const flight = readServeFlight(tuning, court, tick);
            const shaped = shapeServe(
                new Vector3(4, 2, 2),
                near,
                tuning,
                flight,
            );
            const path = traceLaunch(near, shaped, flight);
            expect(path.landingX).toBeGreaterThan(0);
            expect(
                landsOnSand(
                    court,
                    flight,
                    path.landingX ?? 0,
                    path.landingZ ?? 0,
                ),
            ).toBe(true);
        },
    );

    it("keeps a short serve's aim across the court", () => {
        const angled = new Vector3(4, 2, 2);
        const raised = shapeServe(angled, from, tuningDefaults, flightOf());
        expect(raised.z).toBeGreaterThan(0);
        expect(raised.z / raised.x).toBeCloseTo(0.5, 6);
    });

    it("leaves a short serve short with the raise off", () => {
        const tuning = { ...tuningDefaults, serveRaise: 0 };
        const short = new Vector3(3, 2, 0);
        expect(
            shapeServe(short, from, tuning, flightOf(tuning)).toArray(),
        ).toEqual(short.toArray());
    });

    it("checks the raise on the capped launch", () => {
        //  Hard and flat into the net wall: the cap slows it, and the
        //  capped launch is still short, so it is raised.
        const flat = new Vector3(40, -2, 0);
        const raised = shapeServe(flat, from, tuningDefaults, flightOf());
        const path = traceLaunch(from, raised, flightOf());
        expect(path.landingX).toBeCloseTo(tuningDefaults.serveRaiseLanding, 1);
    });
});

describe("the capped fallback", () => {
    //  Sliders that leave no lob landing on the 8 m mark under the cap,
    //  where a capped arc still clears the net wall under the roof and
    //  lands on the far floor: the fallback serves the deepest such arc.
    const cases: [string, Partial<Tuning>, Side][] = [
        [
            "a tight cap from a hold near the net wall",
            {
                netHeight: 5,
                ballRadius: 1.15,
                serveSpeedCap: 8,
                serveBallX: -3,
                serverX: -9,
            },
            Side.Orange,
        ],
        [
            "a tall net wall under a low roof",
            {
                ballRadius: 1.15,
                netHeight: 6,
                roofHeight: 10,
                serveNetMargin: 1,
                serveSpeedCap: 12,
            },
            Side.Blue,
        ],
        [
            "a mark past a short floor's end wall",
            { arenaLength: 32, serveRaiseLanding: 25, serveSpeedCap: 11.5 },
            Side.Orange,
        ],
        [
            "a mark past a short curved floor's end wall",
            {
                arenaLength: 32,
                serveRaiseLanding: 25,
                serveSpeedCap: 11.5,
                curveRadius: 2.56,
            },
            Side.Orange,
        ],
        ...[Side.Orange, Side.Blue].map(
            (side): [string, Partial<Tuning>, Side] => [
                "the least cap from a high hold at a low net wall",
                {
                    serveSpeedCap: 0.5,
                    netHeight: 1,
                    ballRadius: 0.4,
                    ballGravity: 1,
                    serveBallHeight: 7,
                    serverX: -2,
                    serveBallX: -2,
                },
                side,
            ],
        ),
    ];
    for (const [name, change, server] of cases)
        it(`serves the deepest clearing arc at the cap with ${name}, ${server} serving`, () => {
            const tuning = { ...tuningDefaults, ...change };
            const court = readArenaNumbers(tuning);
            const at = readServeSpot(tuning, server, court);
            const hold = new Vector3(at.x, at.y, at.z);
            const flight = readServeFlight(tuning, court, tick);
            const toward = server === Side.Orange ? Side.Blue : Side.Orange;
            const { velocity, isFull } = solveServeLob(
                hold,
                toward,
                tuning,
                flight,
            );
            expect(isFull).toBe(false);
            expect(velocity.length()).toBeLessThanOrEqual(
                tuning.serveSpeedCap + 1e-9,
            );
            const path = traceLaunch(hold, velocity, flight);
            expect(path.netClearance).toBeGreaterThanOrEqual(
                tuning.serveNetMargin - 1e-9,
            );
            expect(path.highest).toBeLessThanOrEqual(
                court.roofHeight - tuning.ballRadius,
            );
            const sign = toward === Side.Blue ? 1 : -1;
            expect(sign * (path.landingX ?? 0)).toBeGreaterThan(0);
            expect(
                landsOnSand(
                    court,
                    flight,
                    path.landingX ?? 0,
                    path.landingZ ?? 0,
                ),
            ).toBe(true);
            //  No capped arc of the sweep that clears and lands on the
            //  floor lands deeper.
            const deepest = sweepCappedLaunches(
                hold,
                { x: sign, z: 0 },
                tuning.serveSpeedCap,
                flight,
            )
                .filter(
                    ({ path: each }) =>
                        each.netClearance >= tuning.serveNetMargin &&
                        each.highest <= court.roofHeight - tuning.ballRadius &&
                        each.landingX !== null &&
                        each.landingZ !== null &&
                        sign * each.landingX > 0 &&
                        landsOnSand(
                            court,
                            flight,
                            each.landingX,
                            each.landingZ,
                        ),
                )
                .reduce(
                    (most, { path: each }) =>
                        Math.max(most, sign * (each.landingX ?? 0)),
                    0,
                );
            expect(sign * (path.landingX ?? 0)).toBeGreaterThanOrEqual(
                deepest - 1e-9,
            );
        });
});
