// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    createEngineSound,
    engineLoops,
    readBoostVolume,
    readLiftVolume,
    readBoostEdge,
    readThrusterEdge,
    ThrusterEdge,
    readEngineDetune,
    readEngineGains,
    readEnginePedal,
    readHeardEngineLoops,
    readEnginePitches,
    readFiring,
    readTargetRevs,
    stepEngineSound,
    type EngineLoop,
    type EngineSound,
    type EngineSoundStep,
} from "../../src/sound/engine";

//  The engine's sound as tables: the revs a car's speed and pedal ask for,
//  how they ease, which of the six loops sound at a firing rate and a load,
//  and the boost's fade.

const frame = 1 / 240;
/** The tuning's defaults. */
const caps = { throttleTop: 14.1, boostTop: 23 };

type Held = Pick<EngineSoundStep, "speed" | "isPedalDown"> &
    Partial<Pick<EngineSoundStep, "isBoosting" | "isLifting">>;

/** `sound` stepped `seconds` at `input`, in short frames. */
function hold(sound: EngineSound, input: Held, seconds: number) {
    for (let at = 0; at < seconds - 1e-9; at += frame)
        stepEngineSound(sound, {
            isBoosting: false,
            isLifting: false,
            caps,
            ...input,
            seconds: Math.min(frame, seconds - at),
        });
}

function gainsAt(firing: number, sound: Partial<EngineSound>) {
    const gains = {} as Record<EngineLoop, number>;
    readEngineGains({ ...createEngineSound(), ...sound }, { firing, gains });
    return gains;
}

describe("readTargetRevs", () => {
    it.each([
        { case: "at rest", speed: 0, pedal: false, revs: 0 },
        { case: "the gas at rest", speed: 0, pedal: true, revs: 0.5 },
        {
            case: "rolling at the drive's top",
            speed: 14.1,
            pedal: false,
            revs: 0.7,
        },
        {
            case: "the gas at the drive's top",
            speed: 14.1,
            pedal: true,
            revs: 0.9,
        },
        { case: "the boost's top", speed: 23, pedal: false, revs: 1 },
        { case: "the gas at the boost's top", speed: 23, pedal: true, revs: 1 },
        { case: "past the boost's top", speed: 40, pedal: true, revs: 1 },
    ])("$case: $revs", ({ speed, pedal, revs }) => {
        expect(readTargetRevs({ speed, isPedalDown: pedal, caps })).toBeCloseTo(
            revs,
            6,
        );
    });

    it.each([
        {
            case: "a lower drive's top",
            caps: { throttleTop: 10, boostTop: 23 },
            speed: 10,
            revs: 0.7,
        },
        {
            case: "a lower boost's top",
            caps: { throttleTop: 14.1, boostTop: 18 },
            speed: 18,
            revs: 1,
        },
        {
            case: "equal tops, under them",
            caps: { throttleTop: 14, boostTop: 14 },
            speed: 13.9,
            revs: 0.7 * (13.9 / 14) ** 0.8 + 0.3 * (13.9 / 14),
        },
        {
            case: "equal tops, at them",
            caps: { throttleTop: 14, boostTop: 14 },
            speed: 14,
            revs: 1,
        },
        {
            case: "a boost's top under the drive's, just under it",
            caps: { throttleTop: 14, boostTop: 10 },
            speed: 9.5,
            revs: 0.7 * 0.95 ** 0.8 + 0.3 * 0.95,
        },
        {
            case: "a boost's top under the drive's, at it",
            caps: { throttleTop: 14, boostTop: 10 },
            speed: 10,
            revs: 1,
        },
    ])("reads the tuning's tops: $case", ({ caps, speed, revs }) => {
        expect(readTargetRevs({ speed, isPedalDown: false, caps })).toBeCloseTo(
            revs,
            6,
        );
        expect(
            readTargetRevs({ speed, isPedalDown: true, caps }),
        ).toBeLessThanOrEqual(1);
    });
});

describe("stepEngineSound", () => {
    it("holds idle at rest", () => {
        const sound = createEngineSound();
        hold(sound, { speed: 0, isPedalDown: false }, 1);
        expect(sound.revs).toBe(0);
        expect(sound.load).toBe(0);
        expect(readFiring(sound, 1)).toBeCloseTo(22, 6);
    });

    it.each([
        { case: "rise in 75 ms", from: 0, speed: 23, seconds: 0.075 },
        { case: "fall in 170 ms", from: 1, speed: 0, seconds: 0.17 },
    ])("eases the revs a step's 63% in a $case", ({ from, speed, seconds }) => {
        const sound = { ...createEngineSound(), revs: from };
        hold(sound, { speed, isPedalDown: false }, seconds);
        const target = readTargetRevs({ speed, isPedalDown: false, caps });
        expect((sound.revs - from) / (target - from)).toBeCloseTo(
            1 - Math.exp(-1),
            2,
        );
    });

    it.each([
        { case: "comes on in 16 ms", from: 0, pedal: true, seconds: 0.016 },
        { case: "goes off in 75 ms", from: 1, pedal: false, seconds: 0.075 },
    ])("eases the load, which $case", ({ from, pedal, seconds }) => {
        const sound = { ...createEngineSound(), load: from };
        hold(sound, { speed: 5, isPedalDown: pedal }, seconds);
        expect(Math.abs(sound.load - from)).toBeCloseTo(1 - Math.exp(-1), 2);
    });

    it("pushes for 140 ms on a press, and none while the pedal is up", () => {
        const sound = createEngineSound();
        hold(sound, { speed: 0, isPedalDown: true }, frame);
        expect(sound.push).toBeCloseTo(1 - frame / 0.14, 6);
        hold(sound, { speed: 0, isPedalDown: true }, 0.07);
        expect(sound.push).toBeCloseTo(0.5 - frame / 0.14, 2);
        hold(sound, { speed: 0, isPedalDown: false }, 0.03);
        expect(gainsAt(30, sound).on1).toBe(
            gainsAt(30, { ...sound, push: 0 }).on1,
        );
        hold(sound, { speed: 0, isPedalDown: true }, 0.2);
        expect(sound.push).toBe(0);
    });

    it("fades the boost in over 140 ms and out over 160 ms", () => {
        const sound = createEngineSound();
        hold(sound, { speed: 10, isPedalDown: true, isBoosting: true }, 0.07);
        expect(readBoostVolume(sound)).toBeCloseTo(0.5, 2);
        hold(sound, { speed: 10, isPedalDown: true, isBoosting: true }, 0.07);
        expect(readBoostVolume(sound)).toBeCloseTo(1, 6);
        hold(sound, { speed: 10, isPedalDown: true }, 0.08);
        expect(readBoostVolume(sound)).toBeCloseTo(0.5, 2);
        hold(sound, { speed: 10, isPedalDown: true }, 0.08);
        expect(readBoostVolume(sound)).toBe(0);
    });

    it("fades the lift in over 80 ms and out over 120 ms, apart from the boost", () => {
        const sound = createEngineSound();
        hold(sound, { speed: 0, isPedalDown: false, isLifting: true }, 0.04);
        expect(readLiftVolume(sound)).toBeCloseTo(0.5, 2);
        hold(sound, { speed: 0, isPedalDown: false, isLifting: true }, 0.04);
        expect(readLiftVolume(sound)).toBeCloseTo(1, 6);
        expect(readBoostVolume(sound)).toBe(0);
        hold(sound, { speed: 0, isPedalDown: false }, 0.06);
        expect(readLiftVolume(sound)).toBeCloseTo(0.5, 2);
        hold(sound, { speed: 0, isPedalDown: false }, 0.06);
        expect(readLiftVolume(sound)).toBe(0);
    });
});

describe("a drive from rest to the boost's top and off the gas", () => {
    /** The gains after a launch, a climb to the drive's top and a boost to
     *  the boost's, the throttle held throughout, then `lifted` seconds
     *  off the gas at the top. */
    function drive(detune: number, lifted: number) {
        const sound = createEngineSound();
        for (let speed = 0; speed < 23; speed += 0.05)
            hold(
                sound,
                { speed, isPedalDown: true, isBoosting: speed > 14 },
                0.01,
            );
        hold(sound, { speed: 23, isPedalDown: true }, 0.5);
        hold(sound, { speed: 23, isPedalDown: false }, lifted);
        const firing = readFiring(sound, detune);
        return { firing, gains: gainsAt(firing, sound) };
    }

    it("tops out on on2, with on3 under a fifth even on a car detuned up 3%", () => {
        const own = drive(1, 0);
        expect(own.firing).toBeCloseTo(22 * 2 ** 1.8, 0);
        expect(own.gains.on2).toBeGreaterThan(0.99);
        expect(own.gains.on3).toBe(0);
        const up = drive(1.03, 0);
        expect(up.gains.on3).toBeGreaterThan(0);
        expect(up.gains.on3).toBeLessThan(0.2);
        expect(drive(0.97, 0).gains.on3).toBe(0);
    });

    it("crosses into the loops off load once the gas lifts", () => {
        const lifted = drive(1, 0.3);
        expect(lifted.gains.off1 + lifted.gains.off2).toBeGreaterThan(0.9);
        expect(lifted.gains.on2).toBeLessThan(0.15);
    });
});

describe("readFiring", () => {
    it.each([
        { revs: 0, detune: 1, firing: 22 },
        { revs: 1, detune: 1, firing: 22 * 2 ** 1.8 },
        { revs: 0.5, detune: 1.02, firing: 22 * 2 ** 0.9 * 1.02 },
    ])("revs $revs, detune $detune: $firing Hz", ({ revs, detune, firing }) => {
        expect(
            readFiring({ ...createEngineSound(), revs }, detune),
        ).toBeCloseTo(firing, 6);
    });

    it("plays each loop at the one firing rate", () => {
        const pitches = {} as Record<EngineLoop, number>;
        readEnginePitches(50, pitches);
        for (const loop of Object.keys(engineLoops) as EngineLoop[])
            expect(pitches[loop] * engineLoops[loop]).toBeCloseTo(50, 9);
    });
});

describe("readEngineGains", () => {
    const silent = { idle: 0, on1: 0, on2: 0, on3: 0, off1: 0, off2: 0 };
    it.each([
        { case: "idle", firing: 22, load: 0, gains: { ...silent, idle: 1 } },
        {
            case: "the gas at rest",
            firing: 22,
            load: 1,
            gains: { ...silent, on1: 1 },
        },
        {
            case: "pulling at on2's rate",
            firing: 70,
            load: 1,
            gains: { ...silent, on2: 1 },
        },
        {
            case: "pulling past on3's rate, which only a higher top reaches",
            firing: 120,
            load: 1,
            gains: { ...silent, on3: 1 },
        },
        {
            case: "coasting high",
            firing: 105,
            load: 0,
            gains: { ...silent, off2: 1 },
        },
        {
            case: "coasting low",
            firing: 45,
            load: 0,
            gains: { ...silent, off1: 1 },
        },
    ])("$case", ({ firing, load, gains }) => {
        const read = gainsAt(firing, { load });
        for (const [loop, gain] of Object.entries(gains))
            expect(read[loop as EngineLoop]).toBeCloseTo(gain, 6);
    });

    it("crossfades on2 into on3 about their middle", () => {
        const middle = gainsAt(Math.sqrt(70 * 110), { load: 1 });
        expect(middle.on2).toBeCloseTo(0.5 ** 0.75, 6);
        expect(middle.on3).toBeCloseTo(0.5 ** 0.75, 6);
    });

    it("lifts the loops on load by 26% at a press's push", () => {
        const pushed = gainsAt(70, { load: 1, push: 1, isPedalDown: true });
        expect(pushed.on2).toBeCloseTo(1.26, 6);
    });
});

describe("readEnginePedal", () => {
    const car = { wheelDrive: 0, wheelBrake: 0, isBoosting: false, slide: 0 };
    const top = 14.1;
    it.each([
        { case: "at rest", car, speed: 0, throttle: 0, isDown: false },
        {
            case: "driving",
            car: { ...car, wheelDrive: 2 },
            speed: 5,
            throttle: 1,
            isDown: true,
        },
        {
            case: "reversing",
            car: { ...car, wheelDrive: -2 },
            speed: 5,
            throttle: -1,
            isDown: true,
        },
        {
            case: "boosting",
            car: { ...car, isBoosting: true },
            speed: 20,
            throttle: 0,
            isDown: true,
        },
        {
            case: "held at the drive's top",
            car,
            speed: 14.08,
            throttle: 1,
            isDown: true,
        },
        {
            case: "held past the drive's top",
            car,
            speed: 18,
            throttle: 1,
            isDown: true,
        },
        {
            case: "let go in a fast slide",
            car: { ...car, slide: 1 },
            speed: 15,
            throttle: 0,
            isDown: false,
        },
        {
            case: "let go with no coast brake",
            car,
            speed: 14.08,
            throttle: 0,
            isDown: false,
        },
        {
            case: "braking at the top",
            car: { ...car, wheelBrake: 9 },
            speed: 14.08,
            throttle: -1,
            isDown: false,
        },
        {
            case: "coasting",
            car: { ...car, wheelBrake: 0.6 },
            speed: 8,
            throttle: 0,
            isDown: false,
        },
    ])("the player's own car $case", ({ car, speed, throttle, isDown }) => {
        expect(readEnginePedal(car, { speed, topSpeed: top, throttle })).toBe(
            isDown,
        );
    });

    it.each([
        { case: "at rest", car, speed: 0, isDown: false },
        {
            case: "driving",
            car: { ...car, wheelDrive: 2 },
            speed: 5,
            isDown: true,
        },
        {
            case: "boosting",
            car: { ...car, isBoosting: true },
            speed: 20,
            isDown: true,
        },
        { case: "held at the drive's top", car, speed: 14.08, isDown: true },
        {
            case: "let go in a fast slide",
            car: { ...car, slide: 1 },
            speed: 15,
            isDown: false,
        },
        {
            //  Its input never reaches the page: the same wheels as let go.
            case: "held in a fast slide, read as let go",
            car: { ...car, slide: 1 },
            speed: 15,
            isDown: false,
        },
        {
            case: "coasting at the top",
            car: { ...car, wheelBrake: 0.6 },
            speed: 14.08,
            isDown: false,
        },
        {
            case: "coasting",
            car: { ...car, wheelBrake: 0.6 },
            speed: 8,
            isDown: false,
        },
    ])("another car $case", ({ car, speed, isDown }) => {
        expect(
            readEnginePedal(car, { speed, topSpeed: top, throttle: null }),
        ).toBe(isDown);
    });
});

describe("readEngineDetune", () => {
    it("keeps each car within 3% and the same car the same", () => {
        const detunes = Array.from({ length: 64 }, (_, seed) =>
            readEngineDetune(seed),
        );
        for (const detune of detunes) {
            expect(detune).toBeGreaterThanOrEqual(0.97);
            expect(detune).toBeLessThanOrEqual(1.03);
        }
        expect(readEngineDetune(7)).toBe(detunes[7]);
        expect(
            new Set(detunes.map((detune) => detune.toFixed(3))).size,
        ).toBeGreaterThan(32);
    });
});

describe("readHeardEngineLoops", () => {
    const all = Object.keys(engineLoops);
    const allButOn3 = all.filter((loop) => loop !== "on3");
    it.each([
        { case: "the player's own, not detuned", detune: 1, heard: all },
        { case: "one detuned down 3%", detune: 0.97, heard: allButOn3 },
        { case: "one detuned down 1.5%", detune: 0.985, heard: allButOn3 },
        { case: "one detuned down 1%", detune: 0.99, heard: all },
        { case: "one detuned up 3%", detune: 1.03, heard: all },
    ])("keeps each loop the revs reach on $case", ({ detune, heard }) => {
        expect(readHeardEngineLoops(detune)).toEqual(heard);
    });

    it.each([0.97, 0.98, 0.985, 0.99, 1, 1.03])(
        "leaves out only loops silent at the top with the drift at its cap, detuned %s",
        (detune) => {
            const sound = createEngineSound();
            //  The boost's top, the pedal down, every draw far past the cap.
            for (let at = 0; at < 3; at += frame)
                stepEngineSound(sound, {
                    speed: 23,
                    isPedalDown: true,
                    isBoosting: true,
                    isLifting: false,
                    caps,
                    seconds: frame,
                    draw: 1e6,
                });
            const gains = gainsAt(readFiring(sound, detune), sound);
            const heard = readHeardEngineLoops(detune);
            for (const loop of Object.keys(engineLoops) as EngineLoop[])
                if (!heard.includes(loop)) expect(gains[loop]).toBe(0);
        },
    );
});

describe("the firing rate's drift", () => {
    it.each([1e6, -1e6])("stops at its cap on a draw of %s", (draw) => {
        const sound = createEngineSound();
        stepEngineSound(sound, {
            speed: 0,
            isPedalDown: false,
            isBoosting: false,
            isLifting: false,
            caps,
            seconds: frame,
            draw,
        });
        expect(Math.abs(sound.wobble)).toBeCloseTo(0.0175, 6);
    });
});

describe("readBoostEdge", () => {
    /** The boost's edge each frame, from its record: whether it fires and
     *  the date its start was stamped at. */
    function hear(frames: [boolean, number][]) {
        const heard = { was: false, newest: -Infinity };
        return frames.map(([isBoosting, startSeconds]) =>
            readBoostEdge(heard, isBoosting, startSeconds),
        );
    }

    it("plays a boost's start once where a correction shows it off for a frame, then replays it", () => {
        expect(
            hear([
                [true, 5],
                [false, -1],
                [true, 5],
            ]),
        ).toEqual([ThrusterEdge.Start, ThrusterEdge.Stop, null]);
    });

    it("plays a boost's start once that the room lit a tick later, shown lit throughout", () => {
        expect(
            hear([
                [true, 5],
                [true, 5 + 1 / 60],
            ]),
        ).toEqual([ThrusterEdge.Start, null]);
    });

    it("plays a late boost's start twice where a correction shows it off for a frame, and misses one never drawn off", () => {
        //  ponytail: a correction can replay a late boost's start sound.
        //  A new boost can go unheard if the view never draws an off frame.
        //  Keying playback to the press tick would distinguish the two.
        expect(
            hear([
                [true, 5],
                [false, -1],
                [true, 5 + 1 / 60],
            ]),
        ).toEqual([ThrusterEdge.Start, ThrusterEdge.Stop, ThrusterEdge.Start]);
        //  A boost lit again with no off frame drawn plays no start.
        expect(
            hear([
                [true, 5],
                [true, 6],
            ]),
        ).toEqual([ThrusterEdge.Start, null]);
        //  Nor does that boost's start play when a correction then shows it
        //  off for a frame and replays it, where the base played it then.
        expect(
            hear([
                [true, 5],
                [true, 6],
                [false, 5],
                [true, 6],
            ]),
        ).toEqual([ThrusterEdge.Start, null, ThrusterEdge.Stop, null]);
    });

    it("plays the start of a real boost after the last", () => {
        expect(
            hear([
                [true, 5],
                [false, 5],
                [true, 6],
            ]),
        ).toEqual([ThrusterEdge.Start, ThrusterEdge.Stop, ThrusterEdge.Start]);
    });
});

describe("readThrusterEdge", () => {
    it.each([
        { case: "fires", was: false, is: true, edge: ThrusterEdge.Start },
        { case: "stops", was: true, is: false, edge: ThrusterEdge.Stop },
        { case: "keeps firing", was: true, is: true, edge: null },
        { case: "stays off", was: false, is: false, edge: null },
    ])("answers $edge as a booster $case", ({ was, is, edge }) => {
        expect(readThrusterEdge(was, is)).toBe(edge);
    });
});
