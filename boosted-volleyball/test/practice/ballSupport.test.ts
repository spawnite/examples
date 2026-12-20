// @vitest-environment node
import { describe, expect, it } from "vitest";
import { HitGrade } from "../../src/ball/hitRule";
import {
    BallSupport,
    isPlacementDue,
    placementWaitSeconds,
    readBallSupport,
    watchBall,
    type BallSample,
    type BallSampleHit,
    type BallWatch,
} from "../../src/practice/ballSupport";

//  The lesson's one read of what holds the ball up, which the held-ball
//  verdict and the placement after a result share, on the default court.

const court = { netHeight: 5, netThickness: 0.2, ballRadius: 1.15 };
const tick = 1 / 60;
const gravity = 4.25;

/** A sample on the floor's flight at rest, changed by `change`. */
function sample(change: Partial<BallSample>): BallSample {
    return {
        now: 0,
        isHeld: false,
        launches: 1,
        launchY: court.ballRadius,
        landedAtSeconds: null,
        x: -10,
        y: court.ballRadius,
        speed: 0,
        hits: [],
        ...change,
    };
}

function hit(change: Partial<BallSampleHit>): BallSampleHit {
    return {
        grade: HitGrade.Good,
        launch: 2,
        isCarGrounded: false,
        carSpeed: 10,
        ...change,
    };
}

/** The support read on each of `samples`, a tick apart, as the room
 *  reads it every tick. */
function play(samples: readonly Partial<BallSample>[]) {
    let watch: BallWatch | null = null;
    return samples.map((change, index) => {
        const now = index * tick;
        watch = watchBall(watch, sample({ now, ...change }), court);
        return readBallSupport(watch, now);
    });
}

/** `ticks` samples of one flight from `from`, moving at `velocity`, under
 *  the ball's gravity. */
function fly(
    ticks: number,
    from: { x: number; y: number },
    velocity: { x: number; y: number; z: number },
    flight: Partial<BallSample> = {},
) {
    return Array.from({ length: ticks }, (_, index) => {
        const t = index * tick;
        const vy = velocity.y - gravity * t;
        return {
            ...flight,
            x: from.x + velocity.x * t,
            y: from.y + velocity.y * t - (gravity * t * t) / 2,
            speed: Math.hypot(velocity.x, vy, velocity.z),
        };
    });
}

/** A flight a car's hit launched at `launchY`, high in the air. */
const shot = { launches: 2, launchY: 3, y: 8, speed: 12 };
/** The floor's flight it follows. */
const floor = { launches: 1 };

describe("readBallSupport", () => {
    it.for([
        {
            case: "a held ball",
            samples: [{ isHeld: true }],
            support: BallSupport.Held,
        },
        {
            case: "a shot a car's hit sent high",
            samples: [floor, { ...shot, hits: [hit({})] }],
            support: BallSupport.Air,
        },
        {
            case: "a low re-hit rising from 2 m",
            samples: [
                floor,
                {
                    launches: 2,
                    launchY: 2,
                    y: 2,
                    speed: 9,
                    hits: [hit({ grade: HitGrade.Weak, carSpeed: 6 })],
                },
                { launches: 2, launchY: 2, y: 2.1, speed: 9 },
            ],
            support: BallSupport.Air,
        },
        {
            case: "a ball falling past a roof's height with no car under it",
            samples: [
                floor,
                { ...shot, hits: [hit({})] },
                { ...shot, y: 2.4 },
                { ...shot, y: 1.6 },
            ],
            support: BallSupport.Air,
        },
        {
            case: "the same ball once it lands",
            samples: [
                floor,
                { ...shot, hits: [hit({})] },
                { ...shot, y: 1.15, landedAtSeconds: 2 * tick },
            ],
            support: BallSupport.Floor,
        },
        {
            case: "a bounce off the floor",
            samples: [
                { ...shot },
                { launches: 3, launchY: 1.15, y: 1.2, speed: 5 },
            ],
            support: BallSupport.Floor,
        },
        {
            case: "a clean set",
            samples: [
                { isHeld: true },
                {
                    launches: 2,
                    launchY: 2.8,
                    y: 2.8,
                    speed: 15,
                    hits: [
                        hit({
                            grade: HitGrade.Set,
                            isCarGrounded: true,
                            carSpeed: 0,
                        }),
                    ],
                },
            ],
            support: BallSupport.Air,
        },
        {
            case: "the set meeting the parked car's roof, on the tick it meets it",
            samples: [
                { isHeld: true },
                {
                    launches: 2,
                    launchY: 2.8,
                    y: 2.8,
                    speed: 15,
                    hits: [
                        hit({
                            grade: HitGrade.Set,
                            isCarGrounded: true,
                            carSpeed: 0,
                        }),
                    ],
                },
                { launches: 2, launchY: 2.8, y: 2.4, speed: 14 },
                {
                    launches: 3,
                    launchY: 1.79,
                    y: 1.79,
                    speed: 13,
                    hits: [
                        hit({
                            grade: HitGrade.Touch,
                            launch: 3,
                            isCarGrounded: true,
                            carSpeed: 0,
                        }),
                    ],
                },
            ],
            support: BallSupport.Roof,
        },
        {
            case: "the same set rebounding off the roof, a tick later",
            samples: [
                { isHeld: true },
                {
                    launches: 2,
                    launchY: 2.8,
                    y: 2.8,
                    speed: 15,
                    hits: [
                        hit({
                            grade: HitGrade.Set,
                            isCarGrounded: true,
                            carSpeed: 0,
                        }),
                    ],
                },
                { launches: 2, launchY: 2.8, y: 2.4, speed: 14 },
                {
                    launches: 3,
                    launchY: 1.79,
                    y: 1.79,
                    speed: 13,
                    hits: [
                        hit({
                            grade: HitGrade.Touch,
                            launch: 3,
                            isCarGrounded: true,
                            carSpeed: 0,
                        }),
                    ],
                },
                { launches: 3, launchY: 1.79, y: 2, speed: 13 },
            ],
            support: BallSupport.Air,
        },
        {
            case: "a touch from a car that drives into the ball",
            samples: [
                floor,
                {
                    launches: 2,
                    launchY: 1.4,
                    y: 1.4,
                    speed: 7,
                    hits: [
                        hit({
                            grade: HitGrade.Touch,
                            isCarGrounded: true,
                            carSpeed: 8,
                        }),
                    ],
                },
            ],
            support: BallSupport.Air,
        },
        {
            case: "a launch the room placed high, as the teammate step's drop",
            samples: [
                { isHeld: true },
                { launches: 2, launchY: 9, y: 9, speed: 0 },
            ],
            support: BallSupport.Air,
        },
        {
            case: "a ball resting on the net's top for 0.5 s",
            samples: [
                shot,
                ...fly(
                    32,
                    { x: 0, y: 6.17 },
                    { x: 0, y: 0, z: 0 },
                    { ...shot },
                ).map((each) => ({ ...each, y: 6.17, speed: 0 })),
            ],
            support: BallSupport.Net,
        },
        {
            case: "the same ball for under 0.5 s",
            samples: [
                shot,
                ...fly(
                    20,
                    { x: 0, y: 6.17 },
                    { x: 0, y: 0, z: 0 },
                    { ...shot },
                ).map((each) => ({ ...each, y: 6.17, speed: 0 })),
            ],
            support: BallSupport.Air,
        },
        {
            case: "a ball falling slowly beside the net, along it",
            samples: [
                shot,
                ...fly(
                    40,
                    { x: 1.2, y: 6.44 },
                    { x: 0, y: 0, z: 0.3 },
                    { ...shot },
                ),
            ],
            support: BallSupport.Air,
        },
        {
            case: "a low ball passing over the net",
            samples: [
                shot,
                ...fly(
                    40,
                    { x: 1.1, y: 6.39 },
                    { x: 2.5, y: 0, z: 0 },
                    { ...shot },
                ),
            ],
            support: BallSupport.Air,
        },
    ])("reads $case as $support", ({ samples, support }) => {
        const supports = play(samples);
        expect(supports.at(-1)).toBe(support);
        //  A ball that is not resting on the net never reads as on it.
        if (support !== BallSupport.Net)
            expect(supports).not.toContain(BallSupport.Net);
    });
});

describe("isPlacementDue", () => {
    const beatSeconds = 1.5;
    it.for([
        {
            case: "never while the attempt runs, however long, with the ball up",
            isResult: false,
            shownSeconds: 60,
            support: BallSupport.Air,
            isDue: false,
        },
        {
            case: "not before the result's beat",
            isResult: true,
            shownSeconds: 1,
            support: BallSupport.Floor,
            isDue: false,
        },
        {
            case: "at the beat with the ball down",
            isResult: true,
            shownSeconds: beatSeconds,
            support: BallSupport.Floor,
            isDue: true,
        },
        {
            case: "at the beat with the ball on a parked roof",
            isResult: true,
            shownSeconds: beatSeconds,
            support: BallSupport.Roof,
            isDue: true,
        },
        {
            case: "not at the beat with the ball in the air",
            isResult: true,
            shownSeconds: beatSeconds,
            support: BallSupport.Air,
            isDue: false,
        },
        {
            case: "not just short of the wait's end",
            isResult: true,
            shownSeconds: beatSeconds + placementWaitSeconds - tick,
            support: BallSupport.Air,
            isDue: false,
        },
        {
            case: "once the wait is up, the ball still in the air",
            isResult: true,
            shownSeconds: beatSeconds + placementWaitSeconds,
            support: BallSupport.Air,
            isDue: true,
        },
    ])("is $isDue $case", ({ isResult, shownSeconds, support, isDue }) => {
        expect(
            isPlacementDue({
                isResult,
                shownSeconds,
                beatSeconds,
                tickSeconds: tick,
                support,
            }),
        ).toBe(isDue);
    });
});
