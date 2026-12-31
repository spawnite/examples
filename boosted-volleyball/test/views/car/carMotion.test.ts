// @vitest-environment node
import { Euler, MathUtils, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { noRoll, type CarState } from "../../../src/car/car";
import type { CarControls } from "../../../src/car/inputs";
import {
    readRestTravel,
    readWheelTravel,
    strikeBoxCorners,
} from "../../../src/car/sprung";
import {
    tuningDefaults,
    tuningEntries,
    tuningKeys,
    TuningGroup,
    type Tuning,
} from "../../../src/tuning/defaults";
import {
    createCarMotion,
    readCarEffectTuning,
    readSpringRate,
    stepCarMotion,
    stepMotionSpring,
    type CarMotion,
} from "../../../src/views/car/carMotion";
import { carBody, readCarBodyShape } from "../../../src/views/car/carBodies";
import { referenceJump } from "../../car/simulate";
import {
    runSprung,
    startSprung,
    type SprungDrive,
} from "../../car/sprungDrive";

//  The drawn car's motion over the sprung car's own step: the body answers
//  the throttle, the brake, the turn and the landing, comes back to rest,
//  and never writes the car.

const frame = 1 / 60;
/** The sprung hatch's hubs, front left, front right, rear left, rear
 *  right. */
const hubs = [
    { x: -0.36, z: -0.4825 },
    { x: 0.36, z: -0.4825 },
    { x: -0.36, z: 0.3075 },
    { x: 0.36, z: 0.3075 },
];
/** The drawn car's travel: what its model's parts clear. */
const travel = readCarBodyShape(carBody).travel ?? { bump: 0, droop: 0 };

/** A car with its drawn layer beside it. */
function startDrawn(
    tuning: Partial<Tuning> = {},
    //  With 40 m of floor ahead of the nose, so a drive meets no wall.
    at = new Vector3(-8, 0.17, 18),
    yaw = 0,
) {
    const drive = startSprung(tuning, { at, yaw });
    const motion = createCarMotion();
    const springs = [0, 0, 0, 0];
    const places = { teleports: 0 };
    const draw = (seconds = frame, isStaged = false) => {
        readWheelTravel(drive.car, drive.court, springs);
        const rest = readRestTravel();
        for (let index = 0; index < springs.length; index++)
            springs[index] = (springs[index] ?? 0) - (rest[index] ?? 0);
        stepCarMotion(
            motion,
            drive.car,
            {
                attitude: drive.car.rotation,
                springs,
                hubs,
                travel,
                teleports: places.teleports,
                tickSeconds: drive.seconds,
                isStaged,
                tuning: drive.tuning,
                strike: drive.hullStrike,
            },
            seconds,
        );
    };
    return { drive, motion, springs, draw, places };
}

type Drawn = ReturnType<typeof startDrawn>;

/** Runs the car `seconds` on `controls`, drawing each tick, and answers
 *  what `read` gives each time. */
function play<Read>(
    { drive, motion, draw }: Drawn,
    seconds: number,
    controls: Parameters<typeof runSprung>[2],
    read: (motion: CarMotion, drive: SprungDrive) => Read,
) {
    const reads: Read[] = [];
    runSprung(drive, Math.round(seconds / frame), controls, () => {
        draw();
        reads.push(read(motion, drive));
    });
    return reads;
}

/** Runs the car `seconds` on `controls` drawn `rate` times a second, its
 *  ticks at 60, and answers what `read` gives at each thirtieth. */
function playAt(
    { drive, motion, draw }: Drawn,
    { rate, seconds }: { rate: number; seconds: number },
    controls: Parameters<typeof runSprung>[2],
    read: (motion: CarMotion, drive: SprungDrive) => number,
) {
    const reads: number[] = [];
    let ticks = 0;
    for (let drawn = 1; drawn <= Math.round(seconds * rate); drawn++) {
        const due = Math.floor((drawn * 60) / rate + 1e-6) - ticks;
        runSprung(drive, due, controls);
        ticks += due;
        draw(1 / rate);
        if (drawn % (rate / 30) === 0) reads.push(read(motion, drive));
    }
    return reads;
}

const readPitch = (motion: CarMotion) => MathUtils.radToDeg(motion.drawn.pitch);
const readRoll = (motion: CarMotion) => MathUtils.radToDeg(motion.drawn.roll);
const still = { motionTremble: 0 };

describe("the body's spring", () => {
    it("moves alike at 60 and at 240 frames a second", () => {
        const slow = { at: 0.03, speed: -0.2 };
        const fast = { ...slow };
        const step = { target: 0.01, rate: 9, damping: 0.5 };
        for (let index = 0; index < 12; index++)
            stepMotionSpring(slow, step, 1 / 60);
        for (let index = 0; index < 48; index++)
            stepMotionSpring(fast, step, 1 / 240);
        expect(fast.at).toBeCloseTo(slow.at, 9);
        expect(fast.speed).toBeCloseTo(slow.speed, 9);
    });

    it("passes its rest the time given after its furthest", () => {
        const spring = { at: 0, speed: -1 };
        const step = {
            target: 0,
            rate: readSpringRate(0.38, 0.55),
            damping: 0.55,
        };
        const heights: number[] = [];
        for (let index = 0; index < 1000; index++) {
            stepMotionSpring(spring, step, 0.001);
            heights.push(spring.at);
        }
        const deepest = heights.indexOf(Math.min(...heights));
        const back = heights.findIndex(
            (height, index) => index > deepest && height >= 0,
        );
        expect((back - deepest) / 1000).toBeCloseTo(0.38, 2);
    });
});

describe("the body under power", () => {
    it("lifts its nose on a throttle start, near the degrees its key gives, and settles as the push tapers", () => {
        const car = startDrawn(still);
        play(car, 0.3, {}, readPitch);
        const pitches = play(car, 1.5, { throttle: 1 }, readPitch);
        const most = Math.max(...pitches);
        expect(most).toBeGreaterThan(tuningDefaults.motionNoseLift * 0.7);
        expect(most).toBeLessThan(tuningDefaults.motionNoseLift * 1.3);
        //  Within a fifth of a second of the throttle.
        expect(pitches.indexOf(most) * frame).toBeLessThan(0.3);
        expect(Math.abs(pitches.at(-1) ?? 1)).toBeLessThan(most / 2);
    });

    it("lifts it more under boost, and gives it back on the release", () => {
        const throttled = startDrawn(still);
        const boosted = startDrawn(still);
        const lift = Math.max(
            ...play(throttled, 0.6, { throttle: 1 }, readPitch),
        );
        const boostLift = Math.max(
            ...play(boosted, 0.6, { throttle: 1, boost: true }, readPitch),
        );
        expect(boostLift).toBeGreaterThan(lift + 0.5);
        const after = play(boosted, 2, {}, readPitch);
        //  What the coast's own braking dives it by.
        expect(Math.abs(after.at(-1) ?? 1)).toBeLessThan(lift / 3);
    });

    it("dives on a brake, and leans out of a turn by its key, the outside down", () => {
        const car = startDrawn(still);
        const lean = tuningDefaults.motionLean;
        expect(lean).toBeGreaterThan(1);
        play(car, 2, { throttle: 1 }, readPitch);
        const left = play(car, 0.7, { throttle: 1, steer: -1 }, readRoll);
        //  A turn to the left: the right side goes down.
        expect(Math.min(...left)).toBeLessThan(-lean / 2);
        const right = play(car, 0.8, { throttle: 1, steer: 1 }, readRoll);
        expect(Math.max(...right)).toBeGreaterThan(lean / 2);
        const braking = startDrawn(still);
        play(braking, 1.3, { throttle: 1 }, readPitch);
        const braked = play(braking, 0.4, { throttle: -1 }, readPitch);
        expect(Math.min(...braked)).toBeLessThan(
            -tuningDefaults.motionNoseDive * 0.6,
        );
    });

    it("stays level in the air, so the car's own attitude aims a flight", () => {
        const car = startDrawn(still, new Vector3(-8, 8, 0));
        const turns = play(
            car,
            0.8,
            { throttle: 1, boost: true, steer: 1 },
            (motion) =>
                Math.abs(motion.drawn.pitch) +
                Math.abs(motion.drawn.roll) +
                Math.abs(motion.drawn.heave),
        );
        expect(Math.max(...turns)).toBeLessThan(1e-9);
    });
});

describe("a powerslide", () => {
    it("leans the body onto the side it slides toward, by its key", () => {
        /** The most the body leans, outside down positive, through a
         *  boosted right turn held into a slide. */
        const readSlideLean = (tuning: Partial<Tuning>) => {
            const car = startDrawn({ ...still, ...tuning });
            play(car, 1.2, { throttle: 1, boost: true }, readRoll);
            play(car, 0.3, { throttle: 1, steer: 1 }, readRoll);
            //  A slide to the right turns the tail out to the left, the
            //  side the car slides toward: it goes down.
            return Math.max(
                ...play(
                    car,
                    0.6,
                    { throttle: 1, steer: 1, slide: true },
                    readRoll,
                ),
            );
        };
        const lean = tuningDefaults.motionSlideLean;
        expect(lean).toBeGreaterThan(1);
        const leaned = readSlideLean({});
        const flat = readSlideLean({ motionSlideLean: 0 });
        expect(leaned).toBeGreaterThan(flat + lean / 2);
        expect(leaned).toBeLessThan(flat + lean * 1.3);
    });
});

describe("the drawn body against the box", () => {
    const turned = new Vector3();
    const euler = new Euler();
    /** How far the drawn body takes the furthest corner of the box, as the
     *  car's view turns and lifts its shell, metres. */
    const readLeave = ({ drawn }: CarMotion) => {
        euler.set(drawn.pitch, 0, drawn.roll);
        let most = 0;
        for (const corner of strikeBoxCorners) {
            turned.copy(corner).applyEuler(euler);
            turned.y += drawn.heave;
            most = Math.max(most, turned.sub(corner).length());
        }
        return most;
    };

    it("leaves it by no more than its key at the car's ends, through a hard landing, a start, a brake, a turn and a slide, at twice the motion", () => {
        const most = tuningDefaults.motionMostLeave;
        expect(most).toBeGreaterThan(0.02);
        expect(most).toBeLessThanOrEqual(0.06);
        const tuning = { ...still, carMotion: 2, motionLandingDip: 0.08 };
        const dropped = startDrawn(tuning, new Vector3(-8, 15, 0));
        const leaves = play(dropped, 3, {}, readLeave);
        const driven = startDrawn(tuning);
        leaves.push(
            ...play(driven, 1.2, { throttle: 1, boost: true }, readLeave),
            ...play(driven, 0.5, { throttle: 1, steer: 1 }, readLeave),
            ...play(
                driven,
                0.6,
                { throttle: 1, steer: 1, slide: true },
                readLeave,
            ),
            ...play(driven, 0.6, { throttle: -1 }, readLeave),
        );
        expect(Math.max(...leaves)).toBeLessThanOrEqual(most + 1e-6);
        //  And it does move: the bound holds it, not a still body.
        expect(Math.max(...leaves)).toBeGreaterThan(most * 0.8);
    });
});

describe("the page's frame rate", () => {
    const moves = [
        {
            name: "a throttle start",
            controls: { throttle: 1 },
            read: readPitch,
        },
        {
            name: "a turn",
            controls: { throttle: 1, steer: 1 },
            read: readRoll,
        },
        {
            name: "a fall's landing",
            controls: {},
            read: (motion: CarMotion) => 100 * motion.drawn.heave,
            from: new Vector3(-8, 1, 18),
        },
    ];
    for (const { name, controls, read, from } of moves)
        it(`draws ${name} alike at 30, 60 and 240 frames a second`, () => {
            const [slow = [], middle = [], fast = []] = [30, 60, 240].map(
                (rate) =>
                    playAt(
                        startDrawn({ ...still, motionLean: 3 }, from),
                        { rate, seconds: 1.2 },
                        controls,
                        read,
                    ),
            );
            const most = Math.max(...fast.map(Math.abs));
            expect(most).toBeGreaterThan(1);
            //  A body damped at half of critical rings past its target, and
            //  a page that reads two ticks at once meets its crest a little
            //  lower.
            for (const other of [slow, middle]) {
                expect(Math.max(...other.map(Math.abs))).toBeGreaterThan(
                    most * 0.96,
                );
                expect(Math.max(...other.map(Math.abs))).toBeLessThan(
                    most * 1.04,
                );
                //  No later or sooner than about the tick it is drawn at.
                other.forEach((value, index) =>
                    expect(Math.abs(value - (fast[index] ?? 0))).toBeLessThan(
                        most * 0.2,
                    ),
                );
            }
        });
});

describe("a jump from a loaded body", () => {
    it("levels the body soon after take-off, with no snap", () => {
        const car = startDrawn(still);
        play(car, 0.2, { throttle: 1, boost: true }, readPitch);
        const loaded = readPitch(car.motion);
        expect(loaded).toBeGreaterThan(2);
        const pitches = play(
            car,
            0.5,
            { throttle: 1, boost: true, jump: true },
            readPitch,
        );
        expect(pitches[0]).toBeGreaterThan(loaded / 2);
        for (const pitch of pitches.slice(16))
            expect(Math.abs(pitch)).toBeLessThan(0.5);
    });
});

it("draws the physics alone from the frame its scale goes to 0, on a loaded body", () => {
    const car = startDrawn(still, new Vector3(-8, 1, 18));
    play(car, 0.75, { throttle: 1 }, () => 0);
    expect(car.motion.drawn.heave).toBeLessThan(-0.002);
    car.drive.tuning.carMotion = 0;
    car.draw();
    const { pitch, roll, heave } = car.motion.drawn;
    expect([pitch, roll, heave].map(Math.abs)).toEqual([0, 0, 0]);
});

it("reads the brake from 0 to 1 for the car's lamps, and none in the air", () => {
    const car = startDrawn(still);
    play(car, 1, { throttle: 1 }, () => 0);
    expect(car.motion.brake).toBe(0);
    play(car, 0.1, { throttle: -1 }, () => 0);
    expect(car.motion.brake).toBe(1);
    play(car, 0.1, {}, () => 0);
    expect(car.motion.brake).toBe(0);
    //  The physics holds a car still with its whole brake.
    play(car, 4, {}, () => 0);
    expect(car.drive.car.wheelBrake).toBeGreaterThan(1);
    expect(car.motion.brake).toBe(0);
    const flying = startDrawn(still, new Vector3(-8, 8, 0));
    flying.drive.car.velocity.set(0, 0, -10);
    expect(
        Math.max(...play(flying, 0.3, { throttle: -1 }, (m) => m.brake)),
    ).toBe(0);
});

describe("a landing", () => {
    /** The drawn body's height over its rest on the court. */
    const readHeight = (motion: CarMotion, { car }: SprungDrive) =>
        car.centre.y + motion.drawn.heave;

    /** A full jump's landing: the body's heights over its rest from the
     *  first contact on. */
    function land(tuning: Partial<Tuning>) {
        const car = startDrawn({ ...still, ...referenceJump, ...tuning });
        const before = play(car, 0.5, {}, readHeight);
        const rest = before.at(-1) ?? 0;
        play(car, 0.3, { jump: true }, readHeight);
        //  From the tick a wheel first meets the court again.
        const heights: number[] = [];
        let touchdown = 0;
        let isFlying = false;
        runSprung(car.drive, 150, {}, () => {
            car.draw();
            const isDown = car.motion.isTouching.some(Boolean);
            isFlying ||= !isDown;
            if (isFlying && (isDown || heights.length > 0))
                heights.push(readHeight(car.motion, car.drive) - rest);
            touchdown = Math.max(touchdown, car.motion.touchdown);
        });
        const lowest = Math.min(...heights);
        const deepest = heights.indexOf(lowest);
        const highest = Math.max(...heights.slice(deepest));
        const crest = heights.indexOf(highest, deepest);
        /** The furthest the body turns back on its way along `trace`. */
        const readBack = (trace: number[]) =>
            Math.max(
                ...trace.map(
                    (height, index) =>
                        Math.max(...trace.slice(0, index + 1)) - height,
                ),
            );
        return {
            dip: -lowest,
            most: Math.max(...heights.slice(deepest)),
            /** How far it rises again on the way down, and sinks again on
             *  the way up. */
            rebounds: readBack(
                heights.slice(0, deepest + 1).map((height) => -height),
            ),
            sinks: readBack(heights.slice(deepest)),
            /** How far it sinks under its rest again after it rebounds. */
            sinksAgain: -Math.min(0, ...heights.slice(crest)),
            /** Seconds from the contact to within a tenth of the dip for
             *  good. */
            back:
                (heights.reduce(
                    (last, height, index) =>
                        Math.abs(height) > 0.1 * -lowest ? index : last,
                    0,
                ) +
                    1) *
                frame,
            touchdown,
        };
    }

    it("dips by about its key past the physics' springs, rebounds once past its rest, and settles", () => {
        const physics = land({ carMotion: 0 });
        const drawn = land({});
        const dip = tuningDefaults.motionLandingDip;
        //  The two dips crest apart, so the drawn one adds less than its
        //  whole key to the physics' own.
        expect(drawn.dip).toBeGreaterThan(physics.dip + dip * 0.4);
        expect(drawn.back).toBeGreaterThan(physics.back * 2);
        //  One squeeze on the way down, no flutter.
        expect(drawn.rebounds).toBeLessThan(0.001);
        //  One rise a player sees past the rest, and no second sink.
        expect(drawn.most).toBeGreaterThan(0.003);
        expect(drawn.most).toBeLessThan(drawn.dip / 2);
        expect(drawn.sinksAgain).toBeLessThan(0.002);
        expect(drawn.back).toBeGreaterThan(0.36);
        expect(drawn.back).toBeLessThan(1);
        expect(drawn.touchdown).toBeGreaterThan(4);
    });

    it("dips deeper the harder it lands", () => {
        const soft = startDrawn(still, new Vector3(-8, 1, 0));
        const hard = startDrawn(still, new Vector3(-8, 3, 0));
        const readDip = (car: Drawn) =>
            -Math.min(...play(car, 2, {}, (motion) => motion.drawn.heave));
        const softDip = readDip(soft);
        const hardDip = readDip(hard);
        expect(softDip).toBeGreaterThan(0.005);
        expect(hardDip).toBeGreaterThan(softDip * 1.3);
    });

    it("gives its touchdown once, on the first frame a wheel meets the court", () => {
        const car = startDrawn({ ...still, ...referenceJump });
        play(car, 0.5, {}, () => 0);
        play(car, 0.3, { jump: true }, () => 0);
        const reads = play(car, 2, {}, ({ touchdown, isTouching }) => ({
            touchdown,
            isDown: isTouching.some(Boolean),
        }));
        const heard = reads.filter(({ touchdown }) => touchdown > 0.5);
        expect(heard).toHaveLength(1);
        expect(heard[0]?.touchdown).toBeGreaterThan(4);
        const first = reads.findIndex(({ isDown }) => isDown);
        expect(reads.findIndex(({ touchdown }) => touchdown > 0.5)).toBe(first);
    });

    it.each<{
        name: string;
        /** The closing speed and the wheels down, a tick each. */
        ticks: [closing: number, wheels: number][];
        heard: number[];
    }>([
        {
            name: "a hard landing after a wheel brushed the court and rested",
            ticks: [
                [0.6, 0],
                [0.8, 0],
                [0.3, 1],
                [0.35, 1],
                [2.4, 1],
                [0.9, 4],
            ],
            heard: [2.4],
        },
        {
            name: "a hard landing after a brush that never rested",
            ticks: [
                [0.8, 0],
                [0.6, 1],
                [0.75, 1],
                [2.4, 1],
                [0.9, 4],
            ],
            heard: [2.4],
        },
        {
            name: "one landing on one wheel and then on four",
            ticks: [
                [2.4, 0],
                [0.2, 1],
                [0.3, 1],
                [2.8, 1],
                [0.9, 4],
            ],
            heard: [2.4],
        },
        {
            name: "a brush, and then a curve that pushes the settled car",
            ticks: [
                [0.8, 0],
                [0.2, 4],
                [0, 4],
                [0, 4],
                [1.5, 4],
                [0.2, 4],
            ],
            heard: [],
        },
    ])("hears $name once a fall", ({ ticks, heard }) => {
        const motion = createCarMotion();
        const { car } = startSprung(still, { at: new Vector3(-8, 1, 0) });
        let seconds = 0;
        const touchdowns = [[0, 0] as const, ...ticks].map(
            ([closing, wheels]) => {
                car.velocity.set(0, -closing, 0);
                car.isGrounded = wheels > 2;
                seconds += frame;
                stepCarMotion(
                    motion,
                    car,
                    {
                        attitude: car.rotation,
                        //  A hang past the free one is a wheel off the court.
                        springs: hubs.map((_, index) =>
                            index < wheels ? 0 : 1,
                        ),
                        hubs,
                        travel,
                        teleports: 0,
                        tickSeconds: seconds,
                        isStaged: false,
                        tuning: { ...tuningDefaults, ...still },
                        strike: null,
                    },
                    frame,
                );
                return motion.touchdown;
            },
        );
        expect(touchdowns.filter((speed) => speed > 0)).toEqual(
            heard.map((speed) => expect.closeTo(speed, 5)),
        );
    });

    it("gives no touchdown to a car that drives up a curve with its wheels on the court", () => {
        const car = startDrawn(still, new Vector3(-8, 0.17, 0));
        const reads = play(
            car,
            3,
            { throttle: 1, boost: true },
            ({ touchdown }, { car: { centre } }) => ({
                touchdown,
                height: centre.y,
            }),
        );
        expect(Math.max(...reads.map(({ height }) => height))).toBeGreaterThan(
            2,
        );
        expect(Math.max(...reads.map(({ touchdown }) => touchdown))).toBe(0);
    });

    it("never draws a tyre past the model's travel and the sand's give by the body's own move", () => {
        const car = startDrawn(
            { ...still, carMotion: 2 },
            new Vector3(-8, 4, 0),
        );
        runSprung(car.drive, 150, {}, () => {
            car.draw();
            hubs.forEach((hub, index) => {
                const { pitch, roll, heave } = car.motion.drawn;
                const rise =
                    heave - hub.z * Math.sin(pitch) + hub.x * Math.sin(roll);
                //  The physics alone may be past it.
                const alone = Math.min(car.springs[index] ?? 0, -travel.bump);
                expect((car.springs[index] ?? 0) + rise).toBeGreaterThan(
                    alone - 0.013,
                );
            });
        });
    });
});

describe("the wheels", () => {
    it("hang to the model's stop over the time given once the car is off the floor, and follow the court up at once", () => {
        const car = startDrawn({ ...still, ...referenceJump });
        play(car, 0.5, {}, () => 0);
        const drops = play(
            car,
            0.5,
            { jump: true },
            (motion) => motion.drops[2] ?? 0,
        );
        expect(Math.max(...drops)).toBeGreaterThan(travel.droop * 0.9);
        expect(Math.max(...drops)).toBeLessThanOrEqual(travel.droop);
        //  Half the drop shows after the first frame or two, not at once.
        expect(drops[2]).toBeLessThan(travel.droop / 2);
        //  On the landing each wheel stands where the court has it.
        play(car, 2, {}, (motion) => {
            if (!car.drive.car.isGrounded) return;
            motion.drops.forEach((drop, index) => {
                const { pitch, roll, heave } = motion.drawn;
                const hub = hubs[index];
                expect(drop).toBeCloseTo(
                    MathUtils.clamp(
                        (car.springs[index] ?? 0) +
                            heave -
                            hub.z * Math.sin(pitch) +
                            hub.x * Math.sin(roll),
                        -travel.bump,
                        travel.droop,
                    ),
                    9,
                );
            });
        });
    });

    it("roll with the court, the rear pair ahead on a hard start, and spin up in the air on the throttle", () => {
        const car = startDrawn(still);
        play(car, 0.1, { throttle: 1 }, () => 0);
        expect(car.motion.treadRear).toBeGreaterThan(car.motion.treadFront + 2);
        play(car, 1.5, { throttle: 1 }, () => 0);
        expect(car.motion.treadRear).toBeCloseTo(car.motion.treadFront, 6);

        const flying = startDrawn(still, new Vector3(-8, 8, 0));
        play(flying, 0.6, { throttle: 1 }, () => 0);
        expect(flying.motion.treadFront).toBeGreaterThan(8);
    });
});

describe("the exhaust and the sand", () => {
    it("pops twice on a throttle from rest and stays dark while it is held", () => {
        const car = startDrawn(still);
        const flashes = play(
            car,
            1.5,
            { throttle: 1 },
            (motion) => motion.flash,
        );
        const starts = flashes.filter(
            (flash, index) =>
                flash > 0 && !((flashes[index - 1] ?? 0) >= flash),
        );
        expect(starts).toHaveLength(2);
        expect(Math.max(...flashes.slice(12))).toBe(0);
    });

    it("stays dark on a throttle in the air, which a forward flip's key presses", () => {
        const flying = startDrawn(still, new Vector3(-8, 8, 0));
        const flashes = play(flying, 0.4, { throttle: 1 }, (m) => m.flash);
        expect(Math.max(...flashes)).toBe(0);
    });

    it.each([
        { name: "its first pop", pressed: 0.02 },
        { name: "its two pops", pressed: 0.067 },
    ])(
        "puts out a throttle's pops as the car jumps during $name",
        ({ pressed }) => {
            const car = startDrawn(still);
            play(car, pressed, { throttle: 1 }, () => 0);
            const reads = play(
                car,
                0.3,
                { throttle: 1, jump: true },
                (motion) => ({
                    flash: motion.flash,
                    isAloft: !motion.isPowerGrounded,
                }),
            );
            const aloft = reads.filter(({ isAloft }) => isAloft);
            expect(aloft.length).toBeGreaterThan(0);
            expect(Math.max(...aloft.map(({ flash }) => flash))).toBe(0);
        },
    );

    it("stays dark on a brake, and as a throttle held at speed pulls harder in a turn", () => {
        const car = startDrawn(still);
        play(car, 0.9, { throttle: 1, boost: true }, () => 0);
        const flashes = [
            ...play(car, 0.7, { throttle: 1, steer: 1 }, (m) => m.flash),
            ...play(car, 0.4, { throttle: -1 }, (m) => m.flash),
        ];
        expect(Math.max(...flashes)).toBe(0);
    });

    it("ends a throttle's pops as a brake takes over", () => {
        const car = startDrawn(still);
        play(car, 0.4, { throttle: 1 }, () => 0);
        play(car, 0.3, {}, () => 0);
        play(car, 0.03, { throttle: 1 }, () => 0);
        expect(car.motion.flash).toBeGreaterThan(0);
        const flashes = play(car, 0.3, { throttle: -1 }, (m) => m.flash);
        expect(Math.max(...flashes.slice(1))).toBe(0);
    });

    it("keeps its wait between two throttles past a brake that ended one", () => {
        const car = startDrawn(still);
        play(car, 0.4, { throttle: 1 }, () => 0);
        play(car, 0.3, {}, () => 0);
        play(car, 0.03, { throttle: 1 }, () => 0);
        play(car, 0.02, { throttle: -1 }, () => 0);
        const flashes = play(car, 0.2, { throttle: 1 }, (m) => m.flash);
        expect(Math.max(...flashes)).toBe(0);
    });

    it("grows the boost's plume over 0.18 s and lets it die", () => {
        const car = startDrawn(still);
        const grown = play(
            car,
            0.4,
            { throttle: 1, boost: true },
            (motion) => motion.boost,
        );
        expect(grown[0]).toBeGreaterThan(0.3);
        expect(grown[0]).toBeLessThan(0.6);
        expect(grown[15]).toBe(1);
        play(car, 0.5, {}, () => 0);
        expect(car.motion.boost).toBe(0);
    });

    it("throws sand on a hard start and in a slide, a little at speed, and none at rest or in the air", () => {
        const car = startDrawn(still);
        expect(Math.max(...play(car, 0.3, {}, (m) => m.sand))).toBeLessThan(
            0.01,
        );
        expect(
            Math.max(...play(car, 0.2, { throttle: 1 }, (m) => m.sand)),
        ).toBeGreaterThan(0.7);
        play(car, 2, { throttle: 1 }, () => 0);
        expect(car.motion.sand).toBeGreaterThan(0.2);
        expect(car.motion.sand).toBeLessThan(0.4);
        expect(
            Math.max(
                ...play(
                    car,
                    0.6,
                    { throttle: 1, steer: 1, slide: true },
                    (m) => m.sand,
                ),
            ),
        ).toBeGreaterThan(0.3);
        const flying = startDrawn(still, new Vector3(-8, 8, 0));
        expect(
            Math.max(...play(flying, 0.4, { throttle: 1 }, (m) => m.sand)),
        ).toBe(0);
    });
});

it("throws and marks no sand where the floor curves up into a wall", () => {
    const car = startDrawn({ ...still, curveRadius: 2.56, boostSeconds: 5 });
    const rises = play(
        car,
        3,
        { throttle: 1, boost: true },
        (motion, { car: { centre, isGrounded } }) => ({
            isOnSand: motion.isOnSand,
            isGrounded,
            rise: centre.y - 0.17,
        }),
    );
    //  It climbs the curve with its wheels on it.
    expect(rises.some(({ rise, isGrounded }) => isGrounded && rise > 0.5)).toBe(
        true,
    );
    for (const { isOnSand, rise } of rises)
        if (isOnSand) expect(rise).toBeLessThan(0.08);
});

describe("a flip", () => {
    const forward = { x: 0, y: 1 };
    /** A car flipping at 15 m/s, `direction` in its own frame, whose touch
     *  clock moves on `touchAt` ticks in, as the step's touch moves it. */
    function flip({
        tuning = {},
        touchAt = 12,
        direction = forward,
        setSeconds,
    }: {
        tuning?: Partial<Tuning>;
        touchAt?: number;
        direction?: { x: number; y: number };
        /** The cooldown a set press starts on the touch's tick. */
        setSeconds?: number;
    }) {
        const car = startDrawn({ ...still, ...tuning }, new Vector3(-8, 3, 18));
        const { drive, motion } = car;
        drive.car.velocity.set(0, 0, -15);
        car.draw();
        drive.car.rollStartSeconds = drive.seconds;
        drive.car.rollDirection.set(direction.x, direction.y);
        const reads = [];
        for (let tick = 0; tick < 90; tick++) {
            drive.seconds += frame;
            if (tick === touchAt) {
                drive.car.touchReadyAtSeconds =
                    drive.seconds + drive.tuning.retouchGapSeconds;
                if (setSeconds !== undefined)
                    drive.car.setReadyAtSeconds = drive.seconds + setSeconds;
            }
            car.draw();
            const { hasFlipped, struck, flash, drawn } = motion;
            reads.push({
                hasFlipped,
                struck,
                flash,
                pitch: MathUtils.radToDeg(drawn.pitch),
            });
        }
        return reads;
    }
    const countStrikes = (reads: ReturnType<typeof flip>) =>
        reads.filter(({ struck }) => struck > 0).length;

    it("is read once, at its press, with no pop of the exhaust", () => {
        const reads = flip({});
        expect(reads.filter((read) => read.hasFlipped)).toHaveLength(1);
        expect(reads[0]).toMatchObject({ hasFlipped: true, flash: 0 });
    });

    it("strikes the ball once in its window, with no flash at the exhaust", () => {
        const reads = flip({});
        expect(countStrikes(reads)).toBe(1);
        expect(reads[12]?.struck).toBeGreaterThan(0.8);
        expect(Math.max(...reads.map(({ flash }) => flash))).toBe(0);
    });

    it.each([
        { name: "a side flip", flipped: { direction: { x: 1, y: 0 } } },
        { name: "a back flip", flipped: { direction: { x: 0, y: -1 } } },
        //  The window ends at 0.4 s, 24 ticks in, and the touch is made in
        //  the tick its clock ends.
        { name: "a touch after its window", flipped: { touchAt: 25 } },
        {
            name: "a set",
            flipped: { setSeconds: tuningDefaults.setCooldownSeconds },
        },
    ])("is no strike on $name", ({ flipped }) => {
        const reads = flip(flipped);
        expect(countStrikes(reads)).toBe(0);
        expect(Math.max(...reads.map(({ flash }) => flash))).toBe(0);
        expect(reads[0]?.hasFlipped).toBe(true);
    });

    it.each([
        { name: "in its window's last tick", flipped: { touchAt: 23 } },
        {
            name: "beside a refused set",
            flipped: { setSeconds: tuningDefaults.setWhiffSeconds },
        },
    ])("is a strike $name", ({ flipped }) => {
        expect(countStrikes(flip(flipped))).toBe(1);
    });

    it("rocks the shell a little at the strike, level again soon after, by both its scales", () => {
        const readMost = (tuning: Partial<Tuning>) => {
            const pitches = flip({ tuning }).map(({ pitch }) => pitch);
            expect(Math.max(...pitches.slice(0, 12))).toBe(0);
            expect(Math.abs(pitches[35] ?? 1)).toBeLessThan(0.25);
            return Math.max(...pitches);
        };
        const most = readMost({});
        expect(most).toBeGreaterThan(1.4);
        expect(most).toBeLessThan(2.2);
        expect(readMost({ carMotion: 0.5 })).toBeCloseTo(most / 2, 6);
        expect(readMost({ motionStrike: 0 })).toBe(0);
        expect(readMost({ carMotion: 0 })).toBe(0);
    });

    it("is no strike where the car touches the ball with no flip", () => {
        const car = startDrawn(still);
        car.draw();
        car.drive.car.touchReadyAtSeconds = 5;
        car.draw();
        expect(car.motion.struck).toBe(0);
    });
});

describe("a move the room's correction sets again", () => {
    //  A move plays when its record's state turns it on and its date is
    //  new. A correction can show the car's record from before a press for
    //  a frame, then the press replayed: the same date, read once. A press
    //  the room applied late shows the move running on with a later date,
    //  and no state turns it on, so it plays once, as the base did.

    /** The frames' first tick, game seconds. */
    const start = 10;
    /** The date of tick `tick` of a row. */
    const at = (tick: number) => start + tick * frame;
    /** A frame's write to the car's record: the move running, pressed at
     *  tick `on`; the move off, its date at tick `off` or none at null; the
     *  record held; or the car set down with the move running. */
    type Write =
        { on: number } | { off: number | null } | "held" | { setDown: number };

    /** Writes `move`'s state into `car` at `seconds`. */
    function show(car: CarState, move: Move, seconds: number, write: Write) {
        if (write === "held") return;
        const isOn = !("off" in write);
        const tick =
            "on" in write
                ? write.on
                : "setDown" in write
                  ? write.setDown
                  : write.off;
        const date = tick === null ? noRoll : at(tick);
        car.isGrounded = !isOn && move === "jump";
        if (move === "jump") {
            car.jumpStartSeconds = date;
            car.jumpSubsteps = isOn
                ? Math.max(1, Math.round((seconds - date) * 120) + 1)
                : 0;
        } else if (move === "secondJump") {
            car.secondJumpSeconds = date;
            car.hasSecondJump = !isOn;
        } else if (move === "flip") car.rollStartSeconds = isOn ? date : noRoll;
        else {
            car.boostStartSeconds = date;
            car.isBoosting = isOn;
        }
    }

    /** Each frame's write to an airborne car's record, a tick apart, and
     *  whether the layer read the move each frame. */
    function correct(move: Move, writes: Write[]) {
        const motion = createCarMotion();
        const { car } = startSprung(still, { at: new Vector3(-8, 3, 0) });
        car.isGrounded = false;
        car.hasSecondJump = true;
        let teleports = 0;
        const step = (write: Write | undefined, index: number) => {
            const seconds = at(index - 1);
            if (
                write !== undefined &&
                typeof write === "object" &&
                "setDown" in write
            )
                teleports += 1;
            if (write !== undefined) show(car, move, seconds, write);
            stepCarMotion(
                motion,
                car,
                {
                    attitude: car.rotation,
                    springs: hubs.map(() => 1),
                    hubs,
                    travel,
                    teleports,
                    tickSeconds: seconds,
                    isStaged: false,
                    tuning: { ...tuningDefaults, ...still },
                    strike: null,
                },
                frame,
            );
            return motion[readKeys[move]];
        };
        //  The layer's first frame sets the car down, and reads no move.
        step(undefined, 0);
        return writes.map((write, index) => step(write, index + 1));
    }

    /** What the layer reads of each move. */
    const readKeys = {
        jump: "hasJumped",
        secondJump: "hasAirJumped",
        flip: "hasFlipped",
        boost: "wasBoostLit",
    } as const;
    type Move = keyof typeof readKeys;
    const moves = Object.keys(readKeys) as Move[];

    it.each(moves)("plays a real %s once, and the next one", (move) => {
        expect(
            correct(move, [
                { off: null },
                { on: 1 },
                "held",
                { off: 1 },
                { on: 4 },
                "held",
            ]),
        ).toEqual([false, true, false, false, true, false]);
    });

    it.each(moves)(
        "plays a %s once that a correction shows gone for a frame, then replays on its own tick",
        (move) => {
            expect(
                correct(move, [{ on: 0 }, { off: null }, { on: 0 }, "held"]),
            ).toEqual([true, false, false, false]);
        },
    );

    it.each(moves)(
        "plays a %s once that the room applied one, two or five ticks late, shown running throughout",
        (move) => {
            expect(correct(move, [{ on: 0 }, { on: 1 }, { on: 1 }])).toEqual([
                true,
                false,
                false,
            ]);
            expect(correct(move, [{ on: 0 }, "held", { on: 2 }])).toEqual([
                true,
                false,
                false,
            ]);
            expect(
                correct(move, [
                    { on: 0 },
                    "held",
                    "held",
                    "held",
                    "held",
                    { on: 5 },
                ]),
            ).toEqual([true, false, false, false, false, false]);
        },
    );

    it.each(moves)(
        "plays no %s where a correction restores an earlier one, however many came since",
        (move) => {
            expect(
                correct(move, [
                    { on: 0 },
                    { off: 0 },
                    { on: 2 },
                    { off: 2 },
                    { on: 4 },
                    { off: 4 },
                    { on: 0 },
                    { off: 0 },
                    { on: 4 },
                ]),
            ).toEqual([
                true,
                false,
                true,
                false,
                true,
                false,
                false,
                false,
                false,
            ]);
        },
    );

    it.each(moves)(
        "plays no %s first shown after a newer one, as a stale move a correction shows late",
        (move) => {
            expect(
                correct(move, [
                    { off: null },
                    { off: null },
                    { on: 2 },
                    { off: 2 },
                    { on: 1 },
                ]),
            ).toEqual([false, false, true, false, false]);
        },
    );

    it.each(moves)(
        "plays a %s once over a held record, as a remote car's between two packets",
        (move) => {
            expect(correct(move, [{ on: 0 }, "held", "held", "held"])).toEqual([
                true,
                false,
                false,
                false,
            ]);
        },
    );

    it.each(moves)("plays no %s at a set-down, then the next one", (move) => {
        expect(
            correct(move, [
                { on: 0 },
                { setDown: 1 },
                "held",
                { off: 1 },
                { on: 4 },
            ]),
        ).toEqual([true, false, false, false, true]);
    });

    it.each(moves)(
        "plays a late %s twice only where its state turns on again, and misses a real one whose off frame was never drawn, as the base did",
        (move) => {
            //  ponytail: a late move can replay and a new move can miss its
            //  cue. Keying playback to the press tick would distinguish them.
            //  A late press whose correction shows the record from before it
            //  plays twice, as the base did.
            expect(
                correct(move, [{ on: 0 }, { off: null }, { on: 1 }]),
            ).toEqual([true, false, true]);
            //  A real move whose off frame the view never drew reads none,
            //  as the base did.
            expect(
                correct(move, [
                    { on: 0 },
                    "held",
                    "held",
                    "held",
                    "held",
                    "held",
                    { on: 6 },
                ]),
            ).toEqual([true, false, false, false, false, false, false]);
            //  Nor does it play when a correction then shows that move gone
            //  for a frame and replays it, where the base played it then:
            //  its date was read on the frame it showed no edge.
            expect(
                correct(move, [
                    { on: 0 },
                    "held",
                    "held",
                    "held",
                    "held",
                    "held",
                    { on: 6 },
                    { off: 0 },
                    { on: 6 },
                ]),
            ).toEqual([
                true,
                false,
                false,
                false,
                false,
                false,
                false,
                false,
                false,
            ]);
        },
    );

    it("plays a late jump twice where its count drops as a new jump's would, as the base did", () => {
        //  ponytail: the predicted jump runs on. The room's jump starts five
        //  ticks late with a count of one, which looks like a new jump on
        //  landing. Keying playback to the press tick would prevent the replay.
        expect(
            correct("jump", [
                { on: 0 },
                { on: 0 },
                { on: 0 },
                { on: 0 },
                { on: 0 },
                { on: 5 },
            ]),
        ).toEqual([true, false, false, false, false, true]);
    });

    it("reads another car's move in the same frame", () => {
        expect(correct("jump", [{ on: 0 }])).toEqual([true]);
        expect(correct("jump", [{ on: 0 }])).toEqual([true]);
    });
});

it("never writes the car's record: the same keys drive the same car with the layer at its most and with none", () => {
    const run = (isDrawn: boolean) => {
        const car = startDrawn({ carMotion: 2, motionTremble: 5 });
        runSprung(
            car.drive,
            240,
            (tick) => ({
                throttle: tick < 160 ? 1 : -1,
                steer: tick > 60 ? 1 : 0,
                jump: tick > 100 && tick < 110,
                boost: tick < 40,
            }),
            () => {
                if (isDrawn) car.draw();
            },
        );
        return car.drive.car;
    };
    expect(run(true)).toEqual(run(false));
});

it("keeps the fast engine tremble off the parked body at Home only", () => {
    const car = startDrawn();
    play(car, 2, {}, () => 0);
    for (const isStaged of [true, false]) {
        let heave = 0;
        let roll = 0;
        for (let frame = 0; frame < 120; frame++) {
            car.draw(1 / 120, isStaged);
            heave = Math.max(heave, Math.abs(car.motion.drawn.heave));
            roll = Math.max(roll, Math.abs(car.motion.drawn.roll));
        }
        expect(heave > 0.0005).toBe(!isStaged);
        expect(roll > 0.00025).toBe(!isStaged);
        expect(roll).toBeLessThan(0.0004);
    }
});

it("comes to rest with the car, and draws the physics alone at a scale of 0", () => {
    const car = startDrawn(still);
    play(car, 1, { throttle: 1, steer: 1 }, () => 0);
    play(car, 5, {}, () => 0);
    expect(Math.abs(car.motion.drawn.pitch)).toBeLessThan(1e-3);
    expect(Math.abs(car.motion.drawn.roll)).toBeLessThan(1e-3);
    expect(Math.abs(car.motion.drawn.heave)).toBeLessThan(1e-4);

    const plain = startDrawn({ carMotion: 0 });
    const moves = play(
        plain,
        1.5,
        (tick) => ({ throttle: 1, steer: 1, jump: tick > 60 && tick < 70 }),
        ({ drawn }) =>
            Math.abs(drawn.pitch) +
            Math.abs(drawn.roll) +
            Math.abs(drawn.heave),
    );
    expect(Math.max(...moves)).toBe(0);
});

it("stands level on a car set down somewhere else", () => {
    const car = startDrawn(still);
    play(car, 1, { throttle: 1, steer: 1 }, () => 0);
    car.drive.car.centre.set(-12, 0.17, 4);
    car.drive.car.velocity.set(0, 0, 0);
    car.draw();
    expect(car.motion.drawn).toEqual({ pitch: 0, roll: 0, heave: 0 });
});

it.each([
    { name: "far away", x: -12, teleports: 0 },
    { name: "where it stands", x: undefined, teleports: 1 },
])("carries no flash to a car set down $name", ({ x, teleports }) => {
    const car = startDrawn(still);
    play(car, 0.03, { throttle: 1, boost: true }, () => 0);
    car.drive.car.rollStartSeconds = car.drive.seconds;
    car.draw();
    const { motion } = car;
    expect(motion.hasFlipped).toBe(true);
    expect(Math.min(motion.flash, motion.boost)).toBeGreaterThan(0);
    Object.assign(car.drive.car, {
        rollStartSeconds: -1,
        isBoosting: false,
        wheelDrive: 0,
    });
    if (x !== undefined) car.drive.car.centre.x = x;
    car.places.teleports = teleports;
    car.draw();
    expect([motion.flash, motion.boost]).toEqual([0, 0]);
    expect(motion.hasFlipped).toBe(false);
    //  The sand ends its tracks on this frame alone.
    expect(motion.isSetDown).toBe(true);
    car.draw();
    expect(motion.isSetDown).toBe(false);
});

describe("a jump's burst", () => {
    const read = ({ hasJumped, hasAirJumped, hasFlipped }: CarMotion) => ({
        hasJumped,
        hasAirJumped,
        hasFlipped,
    });

    it("fires once as the car leaves the floor, and none as it lands", () => {
        const car = startDrawn({ ...still, ...referenceJump });
        play(car, 0.2, {}, read);
        const reads = [
            ...play(car, 0.2, { jump: true }, read),
            ...play(car, 1.5, {}, read),
        ];
        expect(reads[0]?.hasJumped).toBe(true);
        expect(reads.filter(({ hasJumped }) => hasJumped)).toHaveLength(1);
        expect(reads.some(({ hasAirJumped }) => hasAirJumped)).toBe(false);
        expect(car.drive.car.isGrounded).toBe(true);
    });

    it("fires at a jump made on the tick the car lands, with no frame on the floor", () => {
        const car = startDrawn(still);
        play(car, 0.2, {}, read);
        play(car, 0.2, { jump: true }, read);
        play(car, 0.2, {}, read);
        const { car: state } = car.drive;
        expect(state.jumpSubsteps).toBeGreaterThan(40);
        /** Draws the car `ticks` on with its jump `jumpSubsteps` old, dated
         *  by the tick its count started on, as the step dates it. */
        const drawAt = (ticks: number, jumpSubsteps: number) => {
            car.drive.seconds += ticks * frame;
            state.jumpSubsteps = jumpSubsteps;
            state.jumpStartSeconds =
                car.drive.seconds - Math.floor((jumpSubsteps - 1) / 2) * frame;
            car.draw();
            return car.motion.hasJumped;
        };
        //  The step publishes the new jump alone.
        expect(drawAt(1, 1)).toBe(true);
        expect(drawAt(1, 3)).toBe(false);
        //  The soonest landing, on a page at 30 frames a second.
        expect(drawAt(2, 8)).toBe(false);
        expect(drawAt(2, 4)).toBe(true);
        //  The room's correction of a jump under way is none.
        expect(drawAt(18, 40)).toBe(false);
        expect(drawAt(1, 38)).toBe(false);
        //  Nor is one just after its press.
        expect(drawAt(20, 1)).toBe(true);
        expect(drawAt(1, 3)).toBe(false);
        expect(drawAt(1, 2)).toBe(false);
    });

    it("fires its own at a double jump, and none of it at a flip", () => {
        const pressTwice = (second: Partial<CarControls>) => {
            const car = startDrawn(still);
            play(car, 0.2, { jump: true }, read);
            play(car, 0.1, {}, read);
            return play(car, 0.3, { jump: true, ...second }, read);
        };
        const doubled = pressTwice({});
        expect(doubled[0]?.hasAirJumped).toBe(true);
        expect(doubled.filter((one) => one.hasAirJumped)).toHaveLength(1);
        const flipped = pressTwice({ throttle: 1, pitch: 1 });
        expect(flipped[0]).toMatchObject({
            hasAirJumped: false,
            hasFlipped: true,
        });
    });
});

it("marks every key of its group a view's own", () => {
    const keys = tuningKeys.filter(
        (key) => tuningEntries[key].group === TuningGroup.CarMotion,
    );
    expect(keys.length).toBeGreaterThan(10);
    for (const key of keys)
        expect(tuningEntries[key], key).toMatchObject({ isView: true });
});

describe("the pad's cues", () => {
    /** A car flung at 12 m/s from `x` into the net's barrier, 3 m up, its
     *  hull's strikes as the layer reads them each frame, drawn 60 or 30
     *  times a second. */
    const fling = (x: number, rate: 60 | 30) => {
        const car = startDrawn(still, new Vector3(x, 3, 0));
        car.drive.car.velocity.set(12, 0, 0);
        const read = ({ hullStrikeSpeed }: CarMotion) => hullStrikeSpeed;
        return rate === 60
            ? play(car, 1.5, {}, read)
            : playAt(car, { rate, seconds: 1.5 }, {}, read);
    };

    it.each([
        [-6, 60],
        [-6.05, 60],
        [-6.1, 60],
        [-6.15, 60],
        [-6, 30],
        [-6.1, 30],
    ] as const)(
        "reads one strike of about 12 m/s from a car flung from x %d m into the net's barrier, drawn %d times a second",
        (x, rate) => {
            const strikes = fling(x, rate);
            expect(strikes.filter((speed) => speed >= 7)).toHaveLength(1);
            expect(Math.max(...strikes)).toBeGreaterThan(10);
            expect(Math.max(...strikes)).toBeLessThan(13);
        },
    );

    it.each([
        [3, false],
        [12, true],
    ])(
        "over a %d m/s strike on the net's barrier, keeps the record's unread hard strike unless the new one rumbles too: %s",
        (speed, isKept) => {
            const { drive } = startDrawn(still, new Vector3(-1.5, 3, 0));
            drive.hullStrike.speed = 9;
            drive.hullStrike.atSeconds = 0;
            drive.car.velocity.set(speed, 0, 0);
            let touches = 0;
            runSprung(drive, 30, {}, ({ car }) => {
                if (car.isHullTouching) touches++;
            });
            expect(touches).toBeGreaterThan(0);
            if (isKept) {
                expect(drive.hullStrike.speed).toBeGreaterThan(10);
                expect(drive.hullStrike.atSeconds).toBeGreaterThan(0);
            } else {
                expect(drive.hullStrike).toEqual({ speed: 9, atSeconds: 0 });
            }
        },
    );

    it("reads one hard strike from a car that lands on its side from 6 m", () => {
        const car = startDrawn(still, new Vector3(-8, 6, 18));
        car.drive.car.rotation.setFromAxisAngle(
            new Vector3(0, 0, 1),
            Math.PI / 2,
        );
        play(car, 0.02, {}, () => 0);
        const strikes = play(car, 3, {}, (motion) => motion.hullStrikeSpeed);
        expect(strikes.filter((speed) => speed >= 7)).toHaveLength(1);
    });

    it("reads one hard strike from a car boosted off a side wall's top that lands on its roof and rebounds", () => {
        //  The roof meets the floor at about 20 m/s and the rebound at
        //  about 8, 0.2 s on, on this ride up a 2.56 m curve.
        const car = startDrawn(
            { ...still, boostSeconds: 5, curveRadius: 2.56 },
            new Vector3(-8, 0.17, 0),
        );
        const strikes = play(
            car,
            6.6,
            (tick) => ({ throttle: tick < 186 ? 1 : 0, boost: tick < 156 }),
            (motion) => motion.hullStrikeSpeed,
        );
        expect(strikes.filter((speed) => speed >= 7)).toEqual([
            expect.closeTo(20.5, 0),
        ]);
    });

    it.each([
        {
            name: "no rebound 0.2 s after a harder strike",
            strikes: [
                [0, 20],
                [0.2, 8],
            ],
            heard: [20],
        },
        {
            name: "a harder strike 0.3 s after a softer one",
            strikes: [
                [0, 9],
                [0.3, 16],
            ],
            heard: [9, 16],
        },
        {
            name: "a strike 0.25 s on four fifths as hard",
            strikes: [
                [0, 15],
                [0.25, 12],
            ],
            heard: [15, 12],
        },
    ])("reads $name", ({ strikes, heard }) => {
        const motion = createCarMotion();
        const { car } = startSprung(still, { at: new Vector3(-8, 1, 0) });
        const strike = { speed: 0, atSeconds: -1 };
        const read: number[] = [];
        for (let tick = 0; tick < 60; tick++) {
            const seconds = 1 + tick * frame;
            for (const [at, speed] of strikes)
                //  After the layer's first frame, which sets the car down.
                if (Math.abs(1.1 + (at ?? 0) - seconds) < frame / 2)
                    Object.assign(strike, { speed, atSeconds: seconds });
            stepCarMotion(
                motion,
                car,
                {
                    attitude: car.rotation,
                    springs: hubs.map(() => 1),
                    hubs,
                    travel,
                    teleports: 0,
                    tickSeconds: seconds,
                    isStaged: false,
                    tuning: { ...tuningDefaults, ...still },
                    strike,
                },
                frame,
            );
            if (motion.hullStrikeSpeed > 0) read.push(motion.hullStrikeSpeed);
        }
        expect(read).toEqual(heard);
    });

    it("reads no hard strike from a car that rides the end wall's curves at boost speed, its hull grazing them", () => {
        //  The hull grazes the curves for under 15 ticks on this ride
        //  (test/car/sprung.test.ts).
        const car = startDrawn(
            { ...still, boostUnlimited: 1 },
            new Vector3(-32.44, 0.17, 0),
            Math.PI / 2,
        );
        play(car, 0.5, {}, () => 0);
        car.drive.car.velocity.set(-23, 0, 0);
        const reads = play(
            car,
            2.5,
            { throttle: 1, boost: true },
            ({ hullStrikeSpeed }, { car: { centre } }) => ({
                strike: hullStrikeSpeed,
                height: centre.y,
            }),
        );
        expect(Math.max(...reads.map(({ height }) => height))).toBeGreaterThan(
            20,
        );
        expect(Math.max(...reads.map(({ strike }) => strike))).toBeLessThan(7);
    });

    it("leaves a hard landing on the wheels from 15 m to the touchdown, with no strike", () => {
        const car = startDrawn(still, new Vector3(-8, 15, 18));
        const reads = play(car, 4, {}, ({ hullStrikeSpeed, touchdown }) => ({
            strike: hullStrikeSpeed,
            touchdown,
        }));
        expect(
            Math.max(...reads.map(({ touchdown }) => touchdown)),
        ).toBeGreaterThan(7);
        expect(Math.max(...reads.map(({ strike }) => strike))).toBe(0);
    });

    it("reads no strike the record shows past 0.1 s late, nor one from before a set-down", () => {
        const car = startDrawn(still);
        play(car, 0.3, {}, () => 0);
        const record = car.drive.hullStrike;
        record.speed = 12;
        record.atSeconds = car.drive.seconds - 0.25;
        const late = play(car, 0.1, {}, (motion) => motion.hullStrikeSpeed);
        car.places.teleports += 1;
        record.atSeconds = car.drive.seconds;
        const placed = play(car, 0.1, {}, (motion) => motion.hullStrikeSpeed);
        expect(Math.max(...late, ...placed)).toBe(0);
    });

    it("reads a strike a correction moves by a tick once, and a strike 0.15 s later again", () => {
        const car = startDrawn(still);
        play(car, 0.3, {}, () => 0);
        const record = car.drive.hullStrike;
        const read = () => play(car, 1 / 60, {}, (m) => m.hullStrikeSpeed)[0];
        record.speed = 9;
        record.atSeconds = car.drive.seconds;
        const first = read();
        record.atSeconds += 1 / 60;
        const moved = read();
        play(car, 0.1, {}, () => 0);
        record.atSeconds = car.drive.seconds;
        const next = read();
        expect([first, moved, next]).toEqual([9, 0, 9]);
    });

    it("notes the boost's start on the frame it lights, and again only after a release", () => {
        const car = startDrawn({ ...still, boostUnlimited: 1 });
        play(car, 0.3, {}, () => 0);
        const lit = [
            ...play(car, 0.4, { boost: true }, (motion) => motion.wasBoostLit),
            ...play(car, 0.3, {}, (motion) => motion.wasBoostLit),
            ...play(car, 0.4, { boost: true }, (motion) => motion.wasBoostLit),
        ];
        expect(lit.filter(Boolean)).toHaveLength(2);
        expect(lit[0]).toBe(true);
    });
});

describe("readCarEffectTuning", () => {
    it("takes the default for a key a record kept from before it lacks", () => {
        expect(readCarEffectTuning({})).toEqual({
            motionBoostStart: tuningDefaults.motionBoostStart,
            motionSpeedTrailFrom: tuningDefaults.motionSpeedTrailFrom,
            motionSpeedTrailSeconds: tuningDefaults.motionSpeedTrailSeconds,
        });
    });

    it("keeps a record's own values", () => {
        const own = {
            motionBoostStart: 0.5,
            motionSpeedTrailFrom: 18,
            motionSpeedTrailSeconds: 0.2,
        };
        expect(readCarEffectTuning(own)).toEqual(own);
    });
});
