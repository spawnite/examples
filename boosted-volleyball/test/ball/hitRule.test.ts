// @vitest-environment node
import { Quaternion, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import {
    computeHit,
    computeTimedHit,
    HitGrade,
    readAcrossShare,
    readCentrality,
    readGrade,
    readPushGain,
    readTiming,
    type HitInput,
    type HitTick,
} from "../../src/ball/hitRule";
import { partedGap, readCarBox } from "../../src/ball/contact";
import { tuningDefaults, type Tuning } from "../../src/tuning/defaults";

//  The hit at the default tuning. The collision, the default, runs a
//  set of worked scenarios through `computeHit` over one tick each. The
//  timed rule, behind the `hitResponse` switch, keeps its own table of the
//  same scenarios at the contact. The numbers pin each rule.

const forward = new Vector3(1, 0, 0);
const { hitPeakSeconds: peak, sweetWindowSeconds: sweet } = tuningDefaults;

/** The tuning with the cone the timed rule's table was worked out with. */
const worked = { ...tuningDefaults, centralityFrom: 0.3, centralityFull: 0.8 };

/** A forward roll `offset` seconds after the peak. */
function rollAt(offset: number) {
    return { ageSeconds: peak + offset, direction: forward };
}

const smashCar = {
    carPosition: new Vector3(-3, 7.2, 0),
    carVelocity: new Vector3(18, 2, 0),
};
const setTop = {
    ballPosition: new Vector3(-1.9, 6.4, 0),
    ballVelocity: new Vector3(0, -1, 0),
};

interface Example {
    name: string;
    input: HitInput;
    closing: number;
    centrality: number;
    timing: number;
    speed: number;
    /** The launch's angle above the floor, degrees: negative is down. */
    elevation: number;
    grade: HitGrade;
}

const examples: Example[] = [
    {
        name: "a dig, a touch off the roof",
        input: {
            carPosition: new Vector3(-18, 0.35, 0),
            carVelocity: new Vector3(),
            ballPosition: new Vector3(-17.6, 1.5, 0),
            ballVelocity: new Vector3(-6, -12, 0),
            roll: null,
        },
        closing: 13.31,
        centrality: 1,
        timing: 0,
        speed: 10.99,
        elevation: 77.19,
        grade: HitGrade.Touch,
    },
    {
        name: "a hand-made set, rising into a falling ball",
        input: {
            carPosition: new Vector3(-6, 3.2, 0),
            carVelocity: new Vector3(0, 3, 0),
            ballPosition: new Vector3(-5.85, 4.4, 0),
            ballVelocity: new Vector3(0, -5, 0),
            roll: null,
        },
        closing: 7.94,
        centrality: 1,
        timing: 0,
        speed: 8.57,
        elevation: 85.25,
        grade: HitGrade.Touch,
    },
    {
        name: "a smash at full boost, at the peak",
        input: { ...smashCar, ...setTop, roll: rollAt(0) },
        closing: 12.79,
        centrality: 0.8,
        timing: 1,
        speed: 22.51,
        elevation: -24.2,
        grade: HitGrade.Clean,
    },
    {
        name: "the same smash, 0.16 s late",
        input: { ...smashCar, ...setTop, roll: rollAt(0.16) },
        closing: 12.79,
        centrality: 0.8,
        timing: 0.43,
        speed: 15.41,
        elevation: -16.47,
        grade: HitGrade.Good,
    },
    {
        name: "the same smash against a fast ball, at the cap",
        input: {
            ...smashCar,
            ballPosition: setTop.ballPosition,
            ballVelocity: new Vector3(-15, 3, 0),
            roll: rollAt(0),
        },
        closing: 27.28,
        centrality: 1,
        timing: 1,
        speed: 36,
        elevation: -24.2,
        grade: HitGrade.Clean,
    },
    {
        name: "the same roll from a standstill",
        input: {
            carPosition: smashCar.carPosition,
            carVelocity: new Vector3(),
            ...setTop,
            roll: rollAt(0),
        },
        closing: 0,
        centrality: 1,
        timing: 1,
        speed: 14,
        elevation: -24.2,
        grade: HitGrade.Clean,
    },
    {
        name: "a diving smash at the peak",
        input: {
            carPosition: smashCar.carPosition,
            carVelocity: new Vector3(18, -6, 0),
            ...setTop,
            roll: rollAt(0),
        },
        closing: 17.5,
        centrality: 1,
        timing: 1,
        speed: 28.87,
        elevation: -24.2,
        grade: HitGrade.Clean,
    },
    {
        //  Three ticks of the car's vertical damping, 0.42 a tick from
        //  0.15 s, have taken the dive: what hitting after it costs.
        name: "the same dive after the damping started, at 0.20 s",
        input: {
            carPosition: smashCar.carPosition,
            carVelocity: new Vector3(18, -6 * 0.42 ** 3, 0),
            ...setTop,
            roll: rollAt(0.1),
        },
        closing: 14.23,
        centrality: 0.98,
        timing: 0.71,
        speed: 21.7,
        elevation: -20.9,
        grade: HitGrade.Good,
    },
];

function readElevation(velocity: Vector3) {
    const across = Math.sqrt(velocity.x ** 2 + velocity.z ** 2);
    return (Math.atan2(velocity.y, across) * 180) / Math.PI;
}

describe("the timed rule", () => {
    it.each(examples)(
        "gives $name",
        ({ input, closing, centrality, timing, speed, elevation, grade }) => {
            const hit = computeTimedHit(input, worked);
            expect(hit.closingSpeed).toBeCloseTo(closing, 1);
            expect(hit.centrality).toBeCloseTo(centrality, 1);
            expect(hit.timing).toBeCloseTo(timing, 2);
            expect(hit.speed).toBeCloseTo(speed, 1);
            expect(hit.velocity.length()).toBeCloseTo(hit.speed, 9);
            expect(readElevation(hit.velocity)).toBeCloseTo(elevation, 1);
            expect(hit.grade).toBe(grade);
        },
    );

    it("multiplies by rally heat before the cap", () => {
        const input = { ...smashCar, ...setTop, roll: rollAt(0) };
        const cold = computeTimedHit(input, tuningDefaults);
        const hot = computeTimedHit(
            { ...input, crossings: 2 },
            { ...tuningDefaults, rallyHeat: 0.05 },
        );
        expect(hot.speed).toBeCloseTo(cold.speed * 1.1, 9);
    });

    it("lifts every contact by how untimed it is", () => {
        const input = { ...smashCar, ...setTop };
        const noPush = { ...tuningDefaults, rollPush: 0 };
        const timed = computeTimedHit({ ...input, roll: rollAt(0) }, noPush);
        const late = computeTimedHit({ ...input, roll: rollAt(0.2) }, noPush);
        const touch = computeTimedHit({ ...input, roll: null }, noPush);
        const rise = (velocity: Vector3) => velocity.y / velocity.length();
        expect(rise(late.velocity)).toBeGreaterThan(rise(timed.velocity));
        expect(rise(touch.velocity)).toBeGreaterThan(rise(late.velocity));
        //  A timed roll is not lifted: it leaves along the contact line.
        expect(rise(timed.velocity)).toBeCloseTo(
            new Vector3(1.1, -0.8, 0).normalize().y,
            9,
        );
    });

    it("returns a fast incoming ball faster than a slow one at the same timing", () => {
        const slow = computeTimedHit(
            { ...smashCar, ...setTop, roll: rollAt(0.1) },
            tuningDefaults,
        );
        const fast = computeTimedHit(
            {
                ...smashCar,
                ballPosition: setTop.ballPosition,
                ballVelocity: new Vector3(-12, -1, 0),
                roll: rollAt(0.1),
            },
            tuningDefaults,
        );
        expect(fast.timing).toBe(slow.timing);
        expect(fast.speed).toBeGreaterThan(slow.speed + 5);
    });

    it("reads a ball leaving the car as no closing speed", () => {
        const hit = computeTimedHit(
            {
                carPosition: new Vector3(0, 1, 0),
                carVelocity: new Vector3(),
                ballPosition: new Vector3(1.5, 1, 0),
                ballVelocity: new Vector3(10, 0, 0),
                roll: null,
            },
            tuningDefaults,
        );
        expect(hit.closingSpeed).toBe(0);
        expect(hit.speed).toBe(tuningDefaults.touchFloorSpeed);
    });
});

describe("readTiming", () => {
    const {
        hitOpenSeconds: open,
        hitCloseSeconds: close,
        timingAtOpen,
        timingAtClose,
    } = tuningDefaults;

    it.each([
        ["at the window's open", open, timingAtOpen],
        ["halfway to the sweet window", (open + peak - sweet) / 2, 0.6],
        ["at the sweet window's early edge", peak - sweet, 1],
        ["at the peak", peak, 1],
        ["at the sweet window's late edge", peak + sweet, 1],
        ["halfway to the close", (peak + sweet + close) / 2, 0.5],
        ["at the window's close", close, timingAtClose],
    ])("gives %s", (_name, age, timing) => {
        expect(readTiming(age, tuningDefaults)).toBeCloseTo(timing, 9);
    });

    it("falls just outside the sweet window", () => {
        expect(readTiming(peak + sweet + 0.001, tuningDefaults)).toBeLessThan(
            1,
        );
    });
});

describe("readCentrality", () => {
    it("is full inside the cone and none outside it", () => {
        expect(readCentrality(0.8, worked)).toBeCloseTo(1, 9);
        expect(readCentrality(0.3, worked)).toBe(0);
        expect(readCentrality(0.55, worked)).toBeCloseTo(0.5, 9);
    });
});

describe("readGrade", () => {
    const clean = { isRoll: true, timing: 1, centrality: 1 };

    it.each([
        ["a timed, central, near roll", clean, HitGrade.Clean],
        ["an off-centre roll", { ...clean, centrality: 0.5 }, HitGrade.Good],
        [
            "a roll under the weak timing",
            { ...clean, timing: 0.3 },
            HitGrade.Weak,
        ],
        ["a contact with no roll", { ...clean, isRoll: false }, HitGrade.Touch],
    ])("grades %s", (_name, contact, grade) => {
        expect(readGrade(contact, tuningDefaults)).toBe(grade);
    });
});

const tick = 1 / 60;
/** A level car with its nose along +x. */
const noseX = new Quaternion().setFromAxisAngle(
    new Vector3(0, 1, 0),
    -Math.PI / 2,
);

/** The car's nose along +x, pitched `radians` about +z: negative is nose
 *  down. */
function pitched(radians: number) {
    return new Quaternion()
        .setFromAxisAngle(new Vector3(0, 0, 1), radians)
        .multiply(noseX);
}

interface Scenario {
    car: Vector3;
    carVelocity?: Vector3;
    ball: Vector3;
    ballVelocity?: Vector3;
    /** The nose's pitch rate over the tick, radians a second. */
    pitchRate?: number;
}

/** One tick of a scenario: the car and the ball from where they stand at
 *  their velocities, the car pitching at its rate. */
function overTick({
    car,
    carVelocity = new Vector3(),
    ball,
    ballVelocity = new Vector3(),
    pitchRate = 0,
}: Scenario): HitTick {
    return {
        carFrom: car,
        carTo: car.clone().addScaledVector(carVelocity, tick),
        carRotationFrom: noseX,
        carRotationTo: pitched(pitchRate * tick),
        ballFrom: ball,
        ballTo: ball.clone().addScaledVector(ballVelocity, tick),
        tickSeconds: tick,
        roll: null,
    };
}

const smash: Scenario = {
    car: new Vector3(-3.35, 7.2, 0),
    carVelocity: new Vector3(18, 2, 0),
    ball: new Vector3(-1.9, 6.4, 0),
    ballVelocity: new Vector3(0, -1, 0),
};

interface CollisionRow {
    name: string;
    scenario: Scenario;
    fraction: number;
    closing: number;
    /** The part of the closing speed the spin gave. */
    spin: number;
    speed: number;
    elevation: number;
    grade: HitGrade;
}

const collisions: CollisionRow[] = [
    {
        name: "a dig, a ball falling onto a still car's roof",
        scenario: {
            car: new Vector3(-18, 0.35, 0),
            ball: new Vector3(-17.6, 1.55, 0),
            ballVelocity: new Vector3(-6, -12, 0),
        },
        fraction: 0.375,
        closing: 12,
        spin: 0,
        speed: 11.55,
        elevation: 80.81,
        grade: HitGrade.Good,
    },
    {
        name: "a set, rising into a falling ball",
        scenario: {
            car: new Vector3(-6, 3.2, 0),
            carVelocity: new Vector3(0, 3, 0),
            ball: new Vector3(-5.85, 4.4, 0),
            ballVelocity: new Vector3(0, -5, 0),
        },
        fraction: 0.5625,
        closing: 8,
        spin: 0,
        speed: 10.96,
        elevation: 83.62,
        grade: HitGrade.Good,
    },
    {
        name: "a smash at full boost, over the ball",
        scenario: smash,
        fraction: 0.5164,
        closing: 11.4,
        spin: 0,
        speed: 26.2,
        elevation: -34.53,
        grade: HitGrade.Clean,
    },
    {
        name: "the same smash with the roll's spin, the nose pitching down at 6 rad/s",
        scenario: { ...smash, pitchRate: -6 },
        fraction: 0.4639,
        closing: 13.19,
        spin: 1.15,
        speed: 28.66,
        elevation: -32.98,
        grade: HitGrade.Clean,
    },
    {
        name: "the same smash against a fast ball",
        scenario: { ...smash, ballVelocity: new Vector3(-15, 3, 0) },
        fraction: 0.2353,
        closing: 26.14,
        spin: 0,
        speed: 35.96,
        elevation: -42.39,
        grade: HitGrade.Clean,
    },
    {
        name: "the roll's spin alone, from a standstill",
        scenario: {
            car: new Vector3(-3, 7.2, 0),
            ball: new Vector3(-2.475, 6.055, 0),
            pitchRate: -6,
        },
        fraction: 0.3664,
        closing: 3.4,
        spin: 3.4,
        speed: 4.66,
        elevation: -87.9,
        grade: HitGrade.Touch,
    },
    {
        name: "a diving smash",
        scenario: { ...smash, carVelocity: new Vector3(18, -6, 0) },
        fraction: 0.3621,
        closing: 17.35,
        spin: 0,
        speed: 34.6,
        elevation: -32.47,
        grade: HitGrade.Clean,
    },
];

/** One tick of `scenario` for the sprung car: Octane's box set where
 *  today's box stands, its centre of mass that far off, and the touch
 *  reading the car's velocity and spin as its record holds them. */
function overSprungTick(scenario: Scenario): HitTick {
    const today = overTick(scenario);
    const box = readCarBox();
    const shift = new Vector3().copy(box.centre).applyQuaternion(noseX);
    const pitchRate = scenario.pitchRate ?? 0;
    return {
        ...today,
        carFrom: new Vector3().copy(today.carFrom).sub(shift),
        carTo: new Vector3().copy(today.carTo).sub(shift),
        carMotion: {
            velocity: scenario.carVelocity ?? new Vector3(),
            spin: new Vector3(0, 0, pitchRate),
        },
        carBox: box,
    };
}

//  The ball the collision rows place against the car: each row's ball
//  stands clear of the box at the tick's start by a 0.9 m ball's radius.
/** Rocket League's collision, whole across the sand: the share across has
 *  rows of its own. */
const rocketLeague = { ...tuningDefaults, hitAcrossShare: 1 };
// The measured speeds and the smash and graze positions use a 1.15 m
// ball. At 0.4 m the same swing can miss the ball entirely.
const measuredHit = { ...rocketLeague, ballRadius: 1.15 };
const tableTuning = { ...rocketLeague, ballRadius: 0.9, ballGravity: 5 };

describe("the collision", () => {
    it.each(collisions)(
        "gives $name",
        ({ scenario, fraction, closing, spin, speed, elevation, grade }) => {
            const hit = computeHit(overTick(scenario), tableTuning);
            if (!hit) throw new Error("No hit.");
            expect(hit.fraction).toBeCloseTo(fraction, 4);
            expect(hit.closingSpeed).toBeCloseTo(closing, 1);
            expect(hit.spinClosingSpeed).toBeCloseTo(spin, 1);
            expect(hit.speed).toBeCloseTo(speed, 1);
            expect(hit.velocity.length()).toBeCloseTo(hit.speed, 9);
            expect(readElevation(hit.velocity)).toBeCloseTo(elevation, 1);
            expect(hit.grade).toBe(grade);
        },
    );

    //  The same rows for the sprung car, measured 2026-12-04 with the touch
    //  narrowed to the box's surface: Octane's box
    //  spins about the centre of mass under and behind it, so the roll's
    //  spin closes faster than about today's box's own centre.
    const sprungRows: Record<string, [number, number, number, number, number]> =
        {
            "a dig, a ball falling onto a still car's roof": [
                12, 0, 11.2, 82.87, 0.5335,
            ],
            "a set, rising into a falling ball": [8, 0, 10.83, 79.73, 0.8003],
            "a smash at full boost, over the ball": [
                10.45, 0, 24.48, -34.21, 0.7258,
            ],
            "the same smash with the roll's spin, the nose pitching down at 6 rad/s":
                [14.37, 2.8, 29.84, -32.65, 0.5694],
            "the same smash against a fast ball": [
                25.22, 0, 34.13, -43.04, 0.3233,
            ],
            "the roll's spin alone, from a standstill": [
                4.39, 4.39, 6.02, -85.75, 0.7409,
            ],
            "a diving smash": [17.14, 0, 33.92, -31.93, 0.4917],
        };
    it.each(collisions)(
        "gives the sprung car $name",
        ({ name, scenario, grade }) => {
            const hit = computeHit(overSprungTick(scenario), tableTuning);
            const row = sprungRows[name];
            if (!hit || !row) throw new Error("No hit.");
            const [closing, spin, speed, elevation, fraction] = row;
            expect(hit.fraction).toBeCloseTo(fraction, 4);
            expect(hit.closingSpeed).toBeCloseTo(closing, 1);
            expect(hit.spinClosingSpeed).toBeCloseTo(spin, 1);
            expect(hit.speed).toBeCloseTo(speed, 1);
            expect(readElevation(hit.velocity)).toBeCloseTo(elevation, 1);
            expect(hit.grade).toBe(grade);
        },
    );

    //  A still ball hit square and level, Rocket League's bounce and push
    //  worked by hand as the 10 m/s case below, capped at the ball's top
    //  speed: the sprung car's centre of mass sits under its box's, so the
    //  touch moves its mass a little less than straight on.
    it.each([
        [14, "today's car", overTick, 27.6],
        [19, "today's car", overTick, 36],
        [14, "the sprung car", overSprungTick, 27.59],
        [19, "the sprung car", overSprungTick, 36],
    ] as const)(
        "sends a still ball hit square and level at %d m/s at Rocket League's speed, %s",
        (speed, _name, over, ballSpeed) => {
            const hit = computeHit(
                over({
                    car: new Vector3(0, 1, 0),
                    carVelocity: new Vector3(speed, 0, 0),
                    ball: new Vector3(
                        0.625 + measuredHit.ballRadius + 0.1,
                        1,
                        0,
                    ),
                }),
                measuredHit,
            );
            const bounce = 1.6 * speed * (180 / 210);
            const push = speed * (0.65 - (0.1 * (speed - 5)) / 18);
            expect(hit?.closingSpeed).toBeCloseTo(speed, 9);
            expect(hit?.speed).toBeCloseTo(ballSpeed, 2);
            expect(hit?.speed).toBeLessThanOrEqual(
                Math.min(bounce + push, tuningDefaults.ballSpeedCap) + 1e-9,
            );
        },
    );

    it("bounces a head-on ball by the masses and pushes it by Rocket League's gain, as worked by hand", () => {
        //  A car at 10 m/s into a still ball square on its nose: the
        //  bounce is 1.6 × 10 × 180/210, the push 10 × 0.6222.
        const hit = computeHit(
            overTick({
                car: new Vector3(0, 1, 0),
                carVelocity: new Vector3(10, 0, 0),
                ball: new Vector3(
                    0.625 + tuningDefaults.ballRadius + 0.1,
                    1,
                    0,
                ),
            }),
            rocketLeague,
        );
        const bounce = 1.6 * 10 * (180 / 210);
        const push = 10 * (0.65 - (0.1 * 5) / 18);
        expect(hit?.closingSpeed).toBeCloseTo(10, 9);
        expect(hit?.velocity.x).toBeCloseTo(bounce + push, 9);
        expect(hit?.velocity.y).toBeCloseTo(0, 9);
    });

    it("gives nothing to a ball leaving the car", () => {
        const hit = computeHit(
            overTick({
                car: new Vector3(0, 1, 0),
                carVelocity: new Vector3(5, 0, 0),
                ball: new Vector3(1.4, 1, 0),
                ballVelocity: new Vector3(12, 0, 0),
            }),
            rocketLeague,
        );
        expect(hit).toBeNull();
    });

    it("sends a slow touch off at the leave speed at least", () => {
        const hit = computeHit(
            overTick({
                car: new Vector3(0, 0.35, 0),
                ball: new Vector3(0, 0.575 + tuningDefaults.ballRadius, 0),
                ballVelocity: new Vector3(0, -0.3, 0),
            }),
            rocketLeague,
        );
        expect(hit?.velocity.y).toBeGreaterThanOrEqual(
            tuningDefaults.hitLeaveSpeed - 1e-9,
        );
    });

    it("hits harder with the spin than without it", () => {
        const still = computeHit(overTick(smash), measuredHit);
        const spun = computeHit(
            overTick({ ...smash, pitchRate: -6 }),
            measuredHit,
        );
        expect(spun?.spinClosingSpeed).toBeGreaterThan(0);
        expect(spun?.speed).toBeGreaterThan(still?.speed ?? Infinity);
    });

    it("caps the launch at the ball's speed cap", () => {
        const hit = computeHit(
            overTick({ ...smash, ballVelocity: new Vector3(-15, 3, 0) }),
            { ...measuredHit, ballSpeedCap: 20 },
        );
        expect(hit?.speed).toBeCloseTo(20, 9);
    });

    it.each([0, 1])(
        "lets a car at 23 m/s leave a held ball past the lowest cap and touch it once, response %i",
        (hitResponse) => {
            const tuning = { ...rocketLeague, ballSpeedCap: 10, hitResponse };
            const carVelocity = new Vector3(23, 0, 0);
            const ball = new Vector3(4, 1, 0);
            let car = new Vector3(-2, 1, 0);
            let hit: ReturnType<typeof computeHit> = null;
            for (let ticks = 0; ticks < 60 && !hit; ticks++) {
                hit = computeHit(overTick({ car, carVelocity, ball }), tuning);
                if (!hit) car = car.clone().addScaledVector(carVelocity, tick);
            }
            if (!hit) throw new Error("No hit.");
            expect(hit.velocity.x).toBeGreaterThanOrEqual(
                carVelocity.x + tuning.hitLeaveSpeed - 1e-9,
            );
            if (hitResponse === 0) expect(hit.grade).toBe(HitGrade.Clean);
            //  The next tick, as the room runs it: the launch starts at the
            //  contact point at the next Input, and the car moves on.
            const next = computeHit(
                overTick({
                    car: car.clone().addScaledVector(carVelocity, tick),
                    carVelocity,
                    ball: hit.position,
                    ballVelocity: hit.velocity,
                }),
                tuning,
            );
            expect(next).toBeNull();
        },
    );

    it.each([0, 1])(
        "keeps the cap on a glancing hit where separation fits under it, response %i",
        (hitResponse) => {
            const tuning = { ...measuredHit, ballSpeedCap: 10, hitResponse };
            const hit = computeHit(
                overTick({
                    car: new Vector3(0, 1, 0),
                    carVelocity: new Vector3(8, 0, 0),
                    ball: new Vector3(1.545, 1, -1 / 24),
                    ballVelocity: new Vector3(0, 0, 10),
                }),
                tuning,
            );
            if (!hit) throw new Error("No hit.");
            expect(hit.speed).toBeLessThanOrEqual(10 + 1e-9);
            expect(hit.velocity.x).toBeGreaterThanOrEqual(
                8 + tuning.hitLeaveSpeed - 1e-9,
            );
        },
    );

    it("answers by the timed rule at the same touch with the switch on", () => {
        const timed = { ...measuredHit, hitResponse: 1 };
        const hit = computeHit(overTick(smash), timed);
        const touched = computeHit(overTick(smash), measuredHit);
        if (!hit || !touched) throw new Error("No hit.");
        expect(hit.fraction).toBe(touched.fraction);
        expect(hit.grade).toBe(HitGrade.Touch);
        expect(hit.timing).toBe(0);
        expect(hit.speed).not.toBeCloseTo(touched.speed, 1);
    });

    it("refuses a touch at or after the floor's moment", () => {
        const tickInput = overTick(smash);
        const touched = computeHit(tickInput, measuredHit)?.fraction ?? 0;
        expect(
            computeHit({ ...tickInput, floorFraction: touched }, measuredHit),
        ).toBeNull();
        expect(
            computeHit(
                { ...tickInput, floorFraction: touched + 0.01 },
                measuredHit,
            ),
        ).not.toBeNull();
    });
});

describe("the share of a hit's speed across the sand", () => {
    const across = (share: number, scenario = smash, isPushSpent = false) => {
        const hit = computeHit(
            { ...overTick(scenario), isPushSpent },
            { ...measuredHit, hitAcrossShare: share },
        );
        if (!hit) throw new Error("No hit.");
        return hit;
    };

    it("keeps the hit's speed up and that share of its speed across", () => {
        const whole = across(1);
        const less = across(0.8);
        expect(less.velocity.y).toBeCloseTo(whole.velocity.y, 9);
        expect(less.velocity.x).toBeCloseTo(0.8 * whole.velocity.x, 9);
        expect(less.velocity.z).toBeCloseTo(0.8 * whole.velocity.z, 9);
        expect(less.speed).toBeCloseTo(less.velocity.length(), 9);
    });

    it("takes its share after a flip's slam and its cap, so the speed up is the whole share's", () => {
        const flip = (share: number) => {
            const hit = computeHit(
                {
                    ...overTick(smash),
                    roll: { ageAtStartSeconds: 0.2, direction: forward },
                },
                {
                    ...measuredHit,
                    hitAcrossShare: share,
                    flipHitGain: 1.75,
                    ballSpeedCap: 36,
                },
            );
            if (!hit) throw new Error("No hit.");
            return hit;
        };
        const whole = flip(1);
        const less = flip(0.8);
        expect(whole.speed).toBeCloseTo(36, 6);
        expect(Math.abs(whole.velocity.y)).toBeGreaterThan(1);
        expect(less.velocity.y).toBeCloseTo(whole.velocity.y, 9);
        expect(less.velocity.x).toBeCloseTo(0.8 * whole.velocity.x, 9);
    });

    it.each([
        { closing: 2.9, share: 1 },
        { closing: 4.5, share: 1 },
        { closing: 5, share: 0.9 },
        { closing: 5.5, share: 0.8 },
        { closing: 23, share: 0.8 },
    ])(
        "keeps a share of $share across for a touch closing at $closing m/s",
        ({ closing, share }) => {
            expect(readAcrossShare(closing, tuningDefaults)).toBeCloseTo(
                share,
                9,
            );
        },
    );

    it("reads a glancing touch as soft by its face's closing speed under either response", () => {
        //  A fast ball grazing the nose's face, closing on it at 3 m/s,
        //  where the timed response reads 7.8 m/s off the car's centre.
        const graze: Scenario = {
            car: new Vector3(0, 1, 0),
            ball: new Vector3(
                0.625 + tuningDefaults.ballRadius + 0.03,
                1,
                -0.6,
            ),
            ballVelocity: new Vector3(-3, 0, 25),
        };
        for (const hitResponse of [0, 1]) {
            const shared = { ...rocketLeague, hitResponse };
            const whole = computeHit(overTick(graze), shared);
            const less = computeHit(overTick(graze), {
                ...shared,
                hitAcrossShare: 0.8,
            });
            if (!whole || !less) throw new Error("No hit.");
            expect(less.velocity, `response ${hitResponse}`).toEqual(
                whole.velocity,
            );
        }
    });

    it("leaves a plain bounce off a spent contact as it is", () => {
        expect(across(0.8, smash, true).velocity).toEqual(
            across(1, smash, true).velocity,
        );
    });

    it("still parts the ball from a car at 23 m/s", () => {
        const tuning = { ...rocketLeague, hitAcrossShare: 0.8 };
        const carVelocity = new Vector3(23, 0, 0);
        const ball = new Vector3(4, 1, 0);
        let car = new Vector3(-2, 1, 0);
        let hit: ReturnType<typeof computeHit> = null;
        for (let ticks = 0; ticks < 60 && !hit; ticks++) {
            hit = computeHit(overTick({ car, carVelocity, ball }), tuning);
            if (!hit) car = car.clone().addScaledVector(carVelocity, tick);
        }
        if (!hit) throw new Error("No hit.");
        expect(hit.velocity.x).toBeGreaterThanOrEqual(
            carVelocity.x + tuningDefaults.hitLeaveSpeed - 1e-9,
        );
    });
});

describe("the flip's slam", () => {
    //  A flip's touch inside the strike window leaves `flipHitGain` times
    //  faster under the collision, to the cap; 1 is Rocket League's. The
    //  smash at 10 m/s, square and level, as a flip's touch `age` seconds
    //  after its press.
    function slam(gain: number, age: number | null, cap = 36, closing = 10) {
        const tickInput = overTick({
            car: new Vector3(0, 1, 0),
            carVelocity: new Vector3(closing, 0, 0),
            ball: new Vector3(0.625 + tuningDefaults.ballRadius + 0.1, 1, 0),
        });
        return computeHit(
            {
                ...tickInput,
                roll:
                    age === null
                        ? null
                        : { ageAtStartSeconds: age, direction: forward },
            },
            { ...rocketLeague, flipHitGain: gain, ballSpeedCap: cap },
        );
    }

    it("hits as Rocket League's at a gain of 1", () => {
        expect(slam(1, 0.2)?.speed).toBeCloseTo(slam(1, null)?.speed ?? 0, 9);
    });

    it("sends a flip's touch in the strike window off faster by the gain", () => {
        const plain = slam(1.3, null);
        const flip = slam(1.3, 0.2);
        if (!plain || !flip) throw new Error("No hit.");
        expect(flip.speed).toBeCloseTo(plain.speed * 1.3, 6);
        expect(
            flip.velocity
                .clone()
                .normalize()
                .dot(plain.velocity.clone().normalize()),
        ).toBeCloseTo(1, 9);
    });

    it("slams a touch on the press's own tick", () => {
        expect(slam(1.3, 0)?.speed).toBeCloseTo(
            (slam(1.3, null)?.speed ?? 0) * 1.3,
            6,
        );
    });

    it("leaves a plain jump's touch as Rocket League's", () => {
        expect(slam(1.3, null)?.speed).toBeCloseTo(
            slam(1, null)?.speed ?? 0,
            9,
        );
    });

    it("leaves a touch 0.6 s into the flip, past the window, as it is", () => {
        expect(slam(1.3, 0.6)?.speed).toBeCloseTo(
            slam(1.3, null)?.speed ?? 0,
            9,
        );
    });

    it("keeps the cap", () => {
        expect(slam(2, 0.2, 25)?.speed).toBeCloseTo(25, 6);
    });

    it("leaves the separation past the cap as it was, at either gain", () => {
        //  At 23 m/s against a cap of 10, the ball must still leave the car
        //  at the car's speed and the leave speed: the gain adds nothing.
        const plain = slam(1, 0.2, 10, 23)?.speed ?? 0;
        expect(plain).toBeCloseTo(23 + tuningDefaults.hitLeaveSpeed, 1);
        expect(slam(1.3, 0.2, 10, 23)?.speed).toBeCloseTo(plain, 6);
    });
});

describe("the car's recoil", () => {
    //  The bounce's impulse on the ball turned back on the car at the
    //  contact point, before the push, the gain and the cap: the smash at
    //  `closing` m/s, square and level, as a flip's touch in its window.
    function recoil(
        tuning: Partial<Tuning>,
        closing = 10,
        aside = 0,
        { ballSpeed = 0, gap = 0.1, pitchRate = 0, isPushSpent = false } = {},
    ) {
        const tickInput = overTick({
            car: new Vector3(0, 1, 0),
            carVelocity: new Vector3(closing, 0, 0),
            ball: new Vector3(
                0.625 + tuningDefaults.ballRadius + gap,
                1,
                aside,
            ),
            ballVelocity: new Vector3(-ballSpeed, 0, 0),
            pitchRate,
        });
        const hit = computeHit(
            {
                ...tickInput,
                roll: { ageAtStartSeconds: 0.2, direction: forward },
                isPushSpent,
            },
            { ...rocketLeague, ...tuning },
        );
        if (!hit) throw new Error("No hit.");
        return hit;
    }

    it.each([
        ["at rest", 0],
        ["coming head on at 6 m/s", 6],
    ])(
        "keeps the pair's momentum along the normal with the ball %s: the car loses what the ball gains",
        (_name, ballSpeed) => {
            //  The push and the leave speed off, the cap out of reach: the
            //  ball's change is the bounce alone.
            const hit = recoil(
                {
                    pushGainSlow: 0,
                    pushGainMid: 0,
                    pushGainFast: 0,
                    hitLeaveSpeed: 0,
                    ballSpeedCap: 100,
                },
                10,
                0,
                { ballSpeed },
            );
            const { carMass, ballMass } = tuningDefaults;
            const car = hit.recoil?.velocity ?? new Vector3(1, 1, 1);
            const ballChange = hit.velocity.x + ballSpeed;
            expect(hit.velocity.x).toBeGreaterThan(10);
            expect(carMass * car.x + ballMass * ballChange).toBeCloseTo(0, 9);
            expect(car.y).toBeCloseTo(0, 9);
            expect(car.z).toBeCloseTo(0, 9);
        },
    );

    it("spins the car only on a strike off its centre line, toward the ball's side", () => {
        expect(recoil({}).recoil?.spin.length()).toBeCloseTo(0, 9);
        //  The nose along +x, its right along +z: the push back on that
        //  side turns the nose toward it, clockwise from above, a negative
        //  spin about the world's up, and the other way on the left.
        const right = recoil({}, 10, 0.4).recoil?.spin ?? new Vector3();
        expect(right.y).toBeLessThan(-0.1);
        expect(Math.abs(right.y)).toBeGreaterThan(Math.abs(right.x));
        expect(recoil({}, 10, -0.4).recoil?.spin.y).toBeCloseTo(-right.y, 9);
    });

    it("resolves the spin at the car's attitude at the touch, not the tick's end", () => {
        //  Pitching 30 rad/s, the car turns 0.5 rad over the tick but
        //  touches early, still near level. Resolved there, the push turns
        //  it about the up, as on the level car. Resolved at the tick's
        //  end, the yaw's and roll's unequal inertia would tip a large
        //  share of the spin onto the world's x.
        const spin = recoil({}, 10, 0.4, { gap: 0.02, pitchRate: 30 }).recoil
            ?.spin;
        if (!spin) throw new Error("No recoil.");
        expect(spin.y).toBeLessThan(-0.1);
        expect(Math.abs(spin.x / spin.y)).toBeLessThan(0.15);
    });

    it("scales by `carRecoil`, none at 0", () => {
        const whole = recoil({}).recoil?.velocity.x ?? 0;
        expect(recoil({ carRecoil: 0.5 }).recoil?.velocity.x).toBeCloseTo(
            whole / 2,
            9,
        );
        expect(recoil({ carRecoil: 0 }).recoil?.velocity.length()).toBe(0);
        expect(recoil({ carRecoil: 0 }, 10, 0.4).recoil?.spin.length()).toBe(0);
    });

    it("takes no part of the slam's gain or the push", () => {
        expect(recoil({ flipHitGain: 1.5 }).recoil?.velocity.x).toBeCloseTo(
            recoil({}).recoil?.velocity.x ?? 0,
            9,
        );
    });

    it("gives none under the timed rule, which is no collision", () => {
        expect(recoil({ hitResponse: 1 }).recoil).toBeNull();
    });
});

describe("a car's push, once a contact", () => {
    //  The same strike as the recoil's, the ball coming head on, the car
    //  still touching the ball it pushed: the bounce alone.
    function strike(tuning: Partial<Tuning>, isPushSpent: boolean) {
        const hit = computeHit(
            {
                ...overTick({
                    car: new Vector3(0, 1, 0),
                    carVelocity: new Vector3(10, 0, 0),
                    ball: new Vector3(
                        0.625 + tuningDefaults.ballRadius + 0.1,
                        1,
                        0,
                    ),
                    ballVelocity: new Vector3(-6, 0, 0),
                }),
                roll: { ageAtStartSeconds: 0.2, direction: forward },
                isPushSpent,
            },
            { ...rocketLeague, ...tuning },
        );
        if (!hit) throw new Error("No hit.");
        return hit;
    }
    //  The push, the slam's gain, the leave speed and the heat off: what
    //  a pushed strike gives from the bounce alone.
    const bounceOnly: Partial<Tuning> = {
        pushGainSlow: 0,
        pushGainMid: 0,
        pushGainFast: 0,
        hitLeaveSpeed: 0,
        flipHitGain: 1,
        ballSpeedCap: 100,
    };

    it("bounces the ball alone, with the same recoil, once the car has pushed it", () => {
        const plain = strike({ ballSpeedCap: 100 }, true);
        const bounce = strike(bounceOnly, false);
        expect(plain.velocity.x).toBeCloseTo(bounce.velocity.x, 9);
        expect(plain.velocity.length()).toBeLessThan(
            strike({ ballSpeedCap: 100 }, false).velocity.length(),
        );
        expect(plain.recoil?.velocity.x).toBeCloseTo(
            bounce.recoil?.velocity.x ?? 0,
            9,
        );
        expect(plain.isPlain).toBe(true);
        expect(strike({ ballSpeedCap: 100 }, false).isPlain).toBe(false);
    });

    it("takes none of the slam's gain on a spent contact", () => {
        expect(
            strike({ ballSpeedCap: 100, flipHitGain: 1.5 }, true).velocity.x,
        ).toBeCloseTo(strike({ ballSpeedCap: 100 }, true).velocity.x, 9);
    });

    it("keeps the pair's momentum along the normal on a plain bounce", () => {
        const { carMass, ballMass } = tuningDefaults;
        const plain = strike({ ballSpeedCap: 100 }, true);
        const car = plain.recoil?.velocity.x ?? 1;
        expect(carMass * car + ballMass * (plain.velocity.x + 6)).toBeCloseTo(
            0,
            9,
        );
    });

    //  A car at `carSpeed` behind a ball going the same way at
    //  `ballSpeed`, square on its nose, `gap` from it: below 0, already
    //  inside the box.
    function chase(
        tuning: Partial<Tuning>,
        { carSpeed = 8, ballSpeed = 6, gap = -0.05, isPushSpent = true } = {},
    ) {
        const hit = computeHit(
            {
                ...overTick({
                    car: new Vector3(0, 1, 0),
                    carVelocity: new Vector3(carSpeed, 0, 0),
                    ball: new Vector3(
                        0.625 + tuningDefaults.ballRadius + gap,
                        1,
                        0,
                    ),
                    ballVelocity: new Vector3(ballSpeed, 0, 0),
                }),
                isPushSpent,
            },
            { ...rocketLeague, ...tuning },
        );
        if (!hit) throw new Error("No hit.");
        //  The nose's face where the car stood at the touch and at the
        //  tick's end: the recoil reaches the car only on the next tick.
        const faceAt = (fraction: number) => 0.625 + carSpeed * fraction * tick;
        return { hit, faceAt, carSpeed };
    }

    it("starts a ball caught inside the box at the box's surface where the car stood at the touch, and keeps it ahead of the face to the tick's end", () => {
        const { hit, faceAt } = chase({ hitRestitution: 0 });
        const { ballRadius } = tuningDefaults;
        expect(
            hit.start.x - ballRadius - faceAt(hit.fraction),
        ).toBeGreaterThanOrEqual(-1e-9);
        const restSeconds = (1 - hit.fraction) * tick;
        expect(
            hit.start.x + hit.velocity.x * restSeconds - ballRadius - faceAt(1),
        ).toBeGreaterThanOrEqual(-1e-9);
        //  The rules read the touch itself, inside the box.
        expect(hit.position.x - ballRadius - faceAt(hit.fraction)).toBeLessThan(
            0,
        );
    });

    it("sends the ball off a spent contact no slower than the car's face, at no bounce", () => {
        //  At a bounce of 0 the impulse leaves the two at one speed, so
        //  it alone would never clear the overlap.
        const { hit, carSpeed } = chase({ hitRestitution: 0 });
        expect(hit.velocity.x).toBeGreaterThanOrEqual(carSpeed - 1e-9);
    });

    it("hops a ball off a spent contact half the gap that parts a contact, so the contact holds and the ball touches a few times a second", () => {
        const { hit, carSpeed } = chase({ hitRestitution: 0 });
        const hop = hit.velocity.x - carSpeed;
        //  Under its gravity, the hop rises half the parting gap.
        expect((hop * hop) / (2 * tuningDefaults.ballGravity)).toBeCloseTo(
            partedGap / 2,
            9,
        );
    });

    it.each([
        ["spent", true],
        ["pushed", false],
    ])(
        "lets the separation pass the cap on a %s contact, so the car never stays closing",
        (_name, isPushSpent) => {
            const { hit, carSpeed } = chase(
                { ballSpeedCap: 10 },
                { carSpeed: 20, ballSpeed: 9, gap: 0.05, isPushSpent },
            );
            expect(hit.velocity.x).toBeGreaterThanOrEqual(carSpeed - 1e-9);
            expect(hit.speed).toBeGreaterThan(10);
        },
    );

    it("leaves the timed rule as it is", () => {
        expect(strike({ hitResponse: 1 }, true).speed).toBeCloseTo(
            strike({ hitResponse: 1 }, false).speed,
            9,
        );
    });
});

describe("readPushGain", () => {
    it.each([
        [0, 0.65],
        [5, 0.65],
        [14, 0.6],
        [23, 0.55],
        [34.5, 0.425],
        [46, 0.3],
        [60, 0.3],
    ])("gives %s m/s a gain of %s", (speed, gain) => {
        expect(readPushGain(speed, tuningDefaults)).toBeCloseTo(gain, 9);
    });
});
