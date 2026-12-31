// @vitest-environment node
import { Quaternion, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import {
    findClearLift,
    findTouch,
    isStraightMove,
    measureCarGap,
    readBlockedLift,
    readCarBox,
    type TouchInput,
} from "../../src/ball/contact";
import { strikeBoxCentre, strikeBoxHalf } from "../../src/car/sprung";
import { carSize } from "../../src/car/car";
import {
    commandTargetRange,
    tuningDefaults,
    tuningEntries,
} from "../../src/tuning/defaults";

//  The touch over one tick: the car's box at its full attitude, blended
//  between its two poses, against the ball's sphere along its flight, at
//  the end of each substep, firing only while the two close.

const tick = 1 / 60;
const { ballRadius, hitSubsteps: substeps } = tuningDefaults;
const halves = [carSize[0] / 2, carSize[1] / 2, carSize[2] / 2] as const;
/** Level, the nose along -z. */
const level = new Quaternion();

/** A still car at the origin and a ball moving by `travel` over the tick
 *  from `from`. */
function still(from: Vector3, travel: Vector3, rotation = level): TouchInput {
    return {
        carFrom: new Vector3(),
        carTo: new Vector3(),
        carRotationFrom: rotation,
        carRotationTo: rotation,
        ballFrom: from,
        ballTo: from.clone().add(travel),
        ballRadius,
        tickSeconds: tick,
        substeps,
    };
}

describe("findTouch", () => {
    it("touches at the tick's very end where the two first meet there, which leaves no rest of the tick", () => {
        //  A ball closing on a still nose, its surface on the box only at
        //  the tick's end: a touch at fraction 1, so the launch flies no
        //  rest of the tick and starts at the touch moved out.
        const reach = halves[2] + ballRadius;
        const touch = findTouch(
            still(new Vector3(0, 0, -(reach + 0.5)), new Vector3(0, 0, 0.5)),
        );
        expect(touch?.fraction).toBe(1);
    });

    it("first touches a 36 m/s ball against a car at 23 m/s where the two meet, clear at its start", () => {
        //  Head on along the nose: they close 59 m/s, about 1 m a tick.
        // The end penetration exceeds half a metre with this sphere.
        const ballRadius = 1.15;
        const reach = halves[2] + ballRadius;
        const carFrom = new Vector3(0, 1, 0);
        const ballFrom = new Vector3(0, 1, -(reach + 0.4));
        const input: TouchInput = {
            carFrom,
            carTo: carFrom.clone().add(new Vector3(0, 0, -23 * tick)),
            carRotationFrom: level,
            carRotationTo: level,
            ballFrom,
            ballTo: ballFrom.clone().add(new Vector3(0, 0, 36 * tick)),
            ballRadius,
            tickSeconds: tick,
            substeps,
        };
        const touch = findTouch(input);
        //  They meet after closing the 0.4 m between them: the touch is
        //  narrowed from the substep that finds it to the box's surface.
        expect(touch?.fraction).toBeCloseTo(0.4 / (59 * tick), 4);
        expect(touch?.closingSpeed).toBeCloseTo(59, 9);
        expect(touch?.normal.z).toBeCloseTo(-1, 9);
        expect(touch?.gap).toBeLessThanOrEqual(0);
        expect(touch?.gap).toBeGreaterThan(-1e-4);
        //  Clear of the box at the tick's start and deep inside at its
        //  end: the substeps place the first touch between.
        expect(
            measureCarGap(carFrom, level, ballFrom, ballRadius),
        ).toBeGreaterThan(0);
        expect(
            measureCarGap(input.carTo, level, input.ballTo, ballRadius),
        ).toBeLessThan(-0.5);
    });

    it("misses a ball that passes 0.05 m clear of the box", () => {
        const side = halves[0] + ballRadius + 0.05;
        const touch = findTouch(
            still(new Vector3(side, 0, -2), new Vector3(0, 0, 4)),
        );
        expect(touch).toBeNull();
    });

    it("never touches a ball leaving the car, even inside the box's reach", () => {
        const front = halves[2] + ballRadius - 0.1;
        expect(
            findTouch(
                still(new Vector3(0, 0, -front), new Vector3(0, 0, -0.2)),
            ),
        ).toBeNull();
        expect(
            findTouch(still(new Vector3(0, 0, -front), new Vector3(0, 0, 0.2))),
        ).not.toBeNull();
    });

    it("follows the car as drawn: a ball over the nose of a car pitched up is touched, and over a level one it is not", () => {
        //  Nose -z pitched up 45° about +x.
        const noseUp = new Quaternion().setFromAxisAngle(
            new Vector3(1, 0, 0),
            Math.PI / 4,
        );
        //  A quarter metre over a level roof, over the nose.
        const ball = new Vector3(0, halves[1] + ballRadius + 0.25, -0.55);
        const falling = new Vector3(0, -0.05, 0);
        expect(findTouch(still(ball, falling, level))).toBeNull();
        const touch = findTouch(still(ball, falling, noseUp));
        expect(touch).not.toBeNull();
        expect(touch?.normal.y).toBeGreaterThan(0.5);
    });

    it("adds the spin's speed at the contact point: a nose swinging down into a ball below it", () => {
        //  The nose, -z, pitching down at 6 rad/s about +x: the front of
        //  the box's bottom moves down at about 6 × 0.5 m/s.
        const ball = new Vector3(0, -(halves[1] + ballRadius + 0.02), -0.5);
        const touch = findTouch({
            ...still(ball, new Vector3()),
            carRotationTo: new Quaternion().setFromAxisAngle(
                new Vector3(1, 0, 0),
                -6 * tick,
            ),
        });
        expect(touch?.spinClosingSpeed).toBeGreaterThan(2);
        expect(touch?.closingSpeed).toBeCloseTo(
            touch?.spinClosingSpeed ?? 0,
            9,
        );
    });

    it("tests at the end of each substep: one substep misses a ball that is only inside the box mid-tick", () => {
        //  Across the nose, closing a little, clear of the box's corners
        //  at each end of the tick and inside its reach between.
        const front = halves[2] + ballRadius - 0.05;
        // At x = ±1.2 m even the largest ball clears both corners. At a
        // quarter tick, x = -0.6 m puts even the smallest within reach.
        const across = 1.2;
        const input = still(
            new Vector3(-across, 0, -front),
            new Vector3(2 * across, 0, 0.02),
        );
        for (const [car, ball] of [
            [input.carFrom, input.ballFrom],
            [input.carTo, input.ballTo],
        ] as const)
            expect(measureCarGap(car, level, ball, ballRadius)).toBeGreaterThan(
                0,
            );
        expect(findTouch({ ...input, substeps: 1 })).toBeNull();
        //  The substep at a 4th finds it, and the touch is narrowed to
        //  where the ball first reaches the box before it.
        const touch = findTouch({ ...input, substeps: 4 });
        expect(touch?.fraction).toBeGreaterThan(0);
        expect(touch?.fraction).toBeLessThanOrEqual(0.25);
        expect(touch?.gap).toBeGreaterThan(-1e-4);
    });

    it("passes over a refused moment and takes the next legal substep", () => {
        //  0.05 m off the nose at 0.4 m a tick: they meet an 8th of the
        //  way in.
        const front = halves[2] + ballRadius + 0.05;
        const input = still(new Vector3(0, 0, -front), new Vector3(0, 0, 0.4));
        expect(findTouch(input)?.fraction).toBeCloseTo(0.125, 4);
        expect(findTouch({ ...input, legalFrom: 0.3 })?.fraction).toBe(0.5);
    });

    it("lets the floor win a landing race: a touch at the floor's moment or after it is refused", () => {
        const front = halves[2] + ballRadius + 0.05;
        const input = still(new Vector3(0, 0, -front), new Vector3(0, 0, 0.4));
        expect(
            findTouch({ ...input, floorFraction: 0.25 })?.fraction,
        ).toBeCloseTo(0.125, 4);
        expect(findTouch({ ...input, floorFraction: 0.125 })).toBeNull();
        expect(findTouch({ ...input, floorFraction: 0.1 })).toBeNull();
    });

    it("catches a ball beside a wall while the car turns along it in the tick", () => {
        //  The car meets a wall mid-tick and slides along it, its nose
        //  turned from -z toward +x: the test blends the turn.
        const along = new Quaternion().setFromAxisAngle(
            new Vector3(0, 1, 0),
            -Math.PI / 2,
        );
        const carFrom = new Vector3(9, 0.35, 0.3);
        const carTo = new Vector3(9.6, 0.35, -0.2);
        const ballFrom = new Vector3(
            9.6 + halves[2] + ballRadius + 0.05,
            0.6,
            -0.2,
        );
        const touch = findTouch({
            carFrom,
            carTo,
            carRotationFrom: new Quaternion().setFromAxisAngle(
                new Vector3(0, 1, 0),
                -Math.PI / 4,
            ),
            carRotationTo: along,
            ballFrom,
            ballTo: ballFrom.clone().add(new Vector3(-0.3, -0.1, 0)),
            ballRadius,
            tickSeconds: tick,
            substeps,
        });
        expect(touch).not.toBeNull();
        expect(touch?.fraction).toBeGreaterThan(0.25);
        expect(touch?.spin.y).toBeLessThan(0);
    });
});

describe("the hit command's range", () => {
    it("covers the largest touch the sliders allow, with a tick of travel", () => {
        const {
            ballRadius: radius,
            ballSpeedCap,
            boostTopSpeed,
        } = tuningEntries;
        //  From the car's centre to its box's farthest corner, then the
        //  ball's radius, then a tick of both closing.
        const reach =
            Math.hypot(...halves) +
            radius.max +
            (ballSpeedCap.max + boostTopSpeed.max) * tick;
        expect(commandTargetRange).toBeGreaterThanOrEqual(reach);
    });
});

describe("the car's box", () => {
    const at = new Vector3(0, 0.17, 0);

    it("measures the car's gap to Octane's box off its centre of mass, by default too", () => {
        const box = readCarBox();
        //  Just past the nose of Octane's box, which hangs forward of the
        //  centre of mass, and just past the back of it.
        const nose = strikeBoxCentre.z - strikeBoxHalf.z;
        const tail = strikeBoxCentre.z + strikeBoxHalf.z;
        const height = at.y + strikeBoxCentre.y;
        for (const z of [nose - 0.6, tail + 0.6]) {
            const ball = new Vector3(0, height, z);
            expect(measureCarGap(at, level, ball, 0.5, box)).toBeCloseTo(
                0.1,
                6,
            );
            expect(measureCarGap(at, level, ball, 0.5)).toBeCloseTo(0.1, 6);
        }
    });
});

describe("the lifts a car blocks", () => {
    //  A box the car's size about the transform, a ball of 0.5 m at the
    //  origin.
    const box = { halves, centre: new Vector3() };
    const radius = 0.5;
    const [, up] = halves;
    const blocked = (carAt: Vector3, floor = 0, top = 4) =>
        readBlockedLift(carAt, level, box, new Vector3(), radius, floor, top);
    const rows: {
        name: string;
        carAt: Vector3;
        floor?: number;
        top?: number;
        span: readonly [number, number] | null;
    }[] = [
        {
            name: "a car overhead, from the ball's top on its floor to its bottom on the car's roof",
            carAt: new Vector3(0, 2, 0),
            span: [2 - up - radius, 2 + up + radius],
        },
        {
            name: "a car the ball starts in, up to the ball's bottom on its roof",
            carAt: new Vector3(0, -0.5, 0),
            span: [0, -0.5 + up + radius],
        },
        {
            name: "a car overhead, past the top, up to the top",
            carAt: new Vector3(0, 2, 0),
            top: 2,
            span: [2 - up - radius, 2],
        },
        {
            name: "a car overhead, nearer than a floor under 0",
            carAt: new Vector3(0, 2, 0),
            floor: -0.1,
            span: [2 - up - radius + 0.1, 2 + up + radius - 0.1],
        },
        {
            name: "no lift by a car to the side",
            carAt: new Vector3(3, 0, 0),
            span: null,
        },
        {
            name: "no lift by a car overhead past the top",
            carAt: new Vector3(0, 2, 0),
            top: 0.5,
            span: null,
        },
    ];
    it.each(rows)("$name", ({ carAt, floor, top, span }) => {
        const found = blocked(carAt, floor, top);
        if (span === null) return expect(found).toBeNull();
        expect(found?.[0]).toBeCloseTo(span[0], 6);
        expect(found?.[1]).toBeCloseTo(span[1], 6);
    });
});

describe("the least clear lift", () => {
    const rows: {
        name: string;
        blocked: [number, number][];
        top: number;
        lift: number | null;
    }[] = [
        { name: "no lift where nothing blocks", blocked: [], top: 1, lift: 0 },
        {
            name: "no lift under a span overhead",
            blocked: [[0.2, 0.5]],
            top: 1,
            lift: 0,
        },
        {
            name: "the room between two spans, under the top",
            blocked: [
                [0, 0.3],
                [0.4, 1],
            ],
            top: 0.6,
            lift: 0.301,
        },
        {
            name: "past spans that overlap",
            blocked: [
                [0, 0.3],
                [0.2, 0.5],
            ],
            top: 1,
            lift: 0.501,
        },
        {
            name: "the room between two spans out of order",
            blocked: [
                [0.4, 1],
                [0, 0.3],
            ],
            top: 1,
            lift: 0.301,
        },
        {
            name: "none where the spans reach past the top",
            blocked: [
                [0, 0.3],
                [0.29, 0.7],
            ],
            top: 0.6,
            lift: null,
        },
    ];
    it.each(rows)("$name", ({ blocked, top, lift }) => {
        const found = findClearLift(blocked, top);
        if (lift === null) return expect(found).toBeNull();
        expect(found).toBeCloseTo(lift, 9);
    });
});

describe("a move flown straight", () => {
    //  A millisecond's move from `from` along +x, leaving at `velocity`:
    //  the flight's own after gravity, drag and any bounce.
    const from = new Vector3(1, 2, 3);
    const way = new Vector3(1, 0, 0);
    const seconds = 0.001;
    const rows: {
        name: string;
        velocity: Vector3;
        end: Vector3;
        /** +x where left out. */
        along?: Vector3;
        is: boolean;
    }[] = [
        {
            name: "the whole way along its line",
            velocity: new Vector3(30, 0, 0),
            end: new Vector3(1.03, 2, 3),
            is: true,
        },
        {
            name: "a long clear its drag leaves short of the way asked",
            velocity: new Vector3(149.966, 0, 0),
            end: new Vector3(1.149966, 2, 3),
            is: true,
        },
        {
            name: "a millisecond's gravity off its line",
            velocity: new Vector3(30, -0.005, 0),
            end: new Vector3(1.03, 2 - 5e-6, 3),
            is: true,
        },
        {
            name: "a clear straight down, gravity along it",
            velocity: new Vector3(0, -30.005, 0),
            end: new Vector3(1, 2 - 0.030005, 3),
            along: new Vector3(0, -1, 0),
            is: true,
        },
        {
            name: "not short of a wall it met",
            velocity: new Vector3(-18, 0, 0),
            end: new Vector3(1.01, 2, 3),
            is: false,
        },
        {
            name: "not sent back by the wall",
            velocity: new Vector3(-18, 0, 0),
            end: new Vector3(0.998, 2, 3),
            is: false,
        },
        {
            name: "not sent back off a wall it stood on",
            velocity: new Vector3(-18, 0, 0),
            end: new Vector3(0.982, 2, 3),
            is: false,
        },
        {
            name: "not turned aside by a slope it stood on",
            velocity: new Vector3(30, 1, 0),
            end: new Vector3(1.03, 2.001, 3),
            is: false,
        },
        {
            name: "not turned by a glancing wall half way",
            velocity: new Vector3(25, 0, 5),
            end: new Vector3(1.0275, 2, 3.0025),
            is: false,
        },
        {
            name: "a graze of a wall inside the tolerance, ending within it of the line",
            velocity: new Vector3(150, 0, -0.01),
            end: new Vector3(1.15, 2, 3 - 1e-5),
            is: true,
        },
        {
            name: "a move of nothing",
            velocity: new Vector3(),
            end: from.clone(),
            is: true,
        },
    ];
    it.each(rows)("$name", ({ velocity, end, along = way, is }) => {
        expect(isStraightMove(from, end, { velocity, seconds }, along)).toBe(
            is,
        );
    });
});
