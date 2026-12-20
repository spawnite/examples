// @vitest-environment node
import { describe, expect, it } from "vitest";
import { HitGrade } from "../../src/ball/hitRule";
import { tuningDefaults } from "../../src/tuning/defaults";
import { BounceSurface } from "../../src/sound/bounce";
import {
    CueName,
    readBoosterVolume,
    readBounceCue,
    readHitCue,
    readThudCue,
    readMoveCues,
    type Cue,
    type MoveMoment,
} from "../../src/sound/cues";

//  Which sound an event plays and how loud, as tables. Levels are in
//  decibels under the file's own, as the mix is written.

function decibels(cue: Cue | null) {
    return cue === null ? -Infinity : 20 * Math.log10(cue.volume);
}

describe("readHitCue", () => {
    /** A hit that closes and leaves at one speed, its strength. */
    const at = (strength: number) => ({
        closingSpeed: strength,
        speed: strength,
        timing: 0,
        grade: HitGrade.Good,
        isOwn: true,
        isCue: false,
        isSet: false,
    });

    it.each([
        {
            hit: "a ball at rest on the roof",
            closing: 0.3,
            out: 1.3,
            name: "nothing",
        },
        {
            hit: "a ball carried along at speed",
            closing: 0.1,
            out: 14,
            name: "nothing",
        },
        { hit: "a dribble's bounce", closing: 1, out: 12, name: "light" },
        { hit: "a slow touch", closing: 2.5, out: 5.4, name: "light" },
        { hit: "a push", closing: 6, out: 8, name: "light" },
        { hit: "a rally hit", closing: 8, out: 10, name: "medium" },
        { hit: "a drive", closing: 8.9, out: 17.8, name: "heavy" },
        { hit: "a fast ball stopped", closing: 11.1, out: 8.5, name: "medium" },
        { hit: "a glancing smash", closing: 6.8, out: 25.1, name: "heavy" },
        { hit: "a boosted shot", closing: 12.4, out: 24.3, name: "heavy" },
        { hit: "a flip's smash", closing: 21.4, out: 27.3, name: "heavy" },
    ])("sounds $hit as $name", ({ closing, out, name }) => {
        const cue = readHitCue(
            { ...at(1), closingSpeed: closing, speed: out },
            tuningDefaults,
        );
        expect(cue?.name.slice("ball-".length) ?? "nothing").toBe(name);
    });

    it("picks its file by the tuning's cut points", () => {
        const tuning = {
            ...tuningDefaults,
            hitMediumStrength: 3,
            hitHeavyStrength: 5,
        };
        expect(readHitCue(at(4), tuning)?.name).toBe(CueName.HitMedium);
        expect(readHitCue(at(6), tuning)?.name).toBe(CueName.HitHeavy);
    });

    it("sounds a timed roll from a standstill by its timing and speed", () => {
        const roll = { ...at(0), speed: 24 };
        expect(readHitCue({ ...roll, timing: 1 }, tuningDefaults)?.name).toBe(
            CueName.HitHeavy,
        );
        expect(
            readHitCue({ ...roll, speed: 6.2, timing: 0.1 }, tuningDefaults)
                ?.name,
        ).toBe(CueName.HitLight);
        expect(
            readHitCue(
                { ...roll, speed: 5, grade: HitGrade.Weak },
                tuningDefaults,
            )?.name,
        ).toBe(CueName.HitLight);
        expect(readHitCue({ ...roll, timing: 0.4 }, tuningDefaults)?.name).toBe(
            CueName.HitMedium,
        );
    });

    it.each([
        { file: "light", strengths: [2, 3, 5, 7] },
        { file: "medium", strengths: [7.5, 8.5, 9.5, 10.5] },
        { file: "heavy", strengths: [11, 14, 18, 24, 28] },
    ])("grows louder with the strength in the $file file", ({ strengths }) => {
        const levels = strengths.map((strength) =>
            decibels(readHitCue(at(strength), tuningDefaults)),
        );
        for (const [index, level] of levels.slice(1).entries())
            expect(level).toBeGreaterThan(levels[index] ?? 0);
    });

    it("plays the lightest 6 dB under its file and the hardest at its file's level", () => {
        expect(decibels(readHitCue(at(2), tuningDefaults))).toBeLessThan(-5.8);
        expect(decibels(readHitCue(at(40), tuningDefaults))).toBeCloseTo(0);
    });

    it("plays the medium file 3 dB over the line the others follow, under the heavy file's 5 dB step", () => {
        const medium = decibels(readHitCue(at(10.9), tuningDefaults));
        const heavy = decibels(readHitCue(at(11), tuningDefaults));
        expect(medium - heavy).toBeCloseTo(3, 1);
    });

    it("plays another car's hit quieter than the player's own at every strength", () => {
        for (const strength of [2, 8, 16, 30])
            expect(
                decibels(readHitCue(at(strength), tuningDefaults)) -
                    decibels(
                        readHitCue(
                            { ...at(strength), isOwn: false },
                            tuningDefaults,
                        ),
                    ),
            ).toBeGreaterThanOrEqual(4);
    });

    it("plays a guess another car may take as a light touch, whatever its speed", () => {
        const cue = readHitCue({ ...at(30), isCue: true }, tuningDefaults);
        expect(cue?.name).toBe(CueName.HitLight);
        expect(decibels(cue)).toBeLessThan(-6);
    });

    it("plays a set as a light touch at the level of a push", () => {
        const cue = readHitCue({ ...at(0), isSet: true }, tuningDefaults);
        expect(cue?.name).toBe(CueName.HitLight);
        expect(decibels(cue)).toBeGreaterThan(-9);
    });
});

describe("readBoosterVolume", () => {
    it.each([
        { booster: "boost", isOwn: true, level: -4 },
        { booster: "boost", isOwn: false, level: -9 },
        { booster: "lift", isOwn: true, level: 0 },
        { booster: "lift", isOwn: false, level: -5 },
    ] as const)(
        "plays the $booster's start, loop and tail at $level dB, the player's own: $isOwn",
        ({ booster, isOwn, level }) => {
            expect(
                20 * Math.log10(readBoosterVolume(booster, isOwn)),
            ).toBeCloseTo(level);
        },
    );
});

describe("readThudCue", () => {
    it("adds a smash's layer to a landing from the heavy landing speed alone, louder as it is faster", () => {
        expect(readThudCue(11.9, 12)).toBeNull();
        const soft = readThudCue(12, 12);
        const hard = readThudCue(25, 12);
        expect(soft?.name).toBe(CueName.BounceSandHeavy);
        expect(decibels(hard)).toBeGreaterThan(decibels(soft));
        expect(decibels(hard)).toBeCloseTo(0, 5);
    });
});

describe("readBounceCue", () => {
    it("is silent under a metre a second, as a ball that rolls up a curve", () => {
        const surface = BounceSurface.Board;
        expect(readBounceCue({ surface, speed: 0.9 })).toBeNull();
        expect(readBounceCue({ surface, speed: 1.1 })).not.toBeNull();
    });

    it.each([
        { surface: BounceSurface.Sand, name: CueName.BounceSand },
        { surface: BounceSurface.Board, name: CueName.BounceBoard },
        { surface: BounceSurface.Net, name: CueName.BounceNet },
    ])("$surface has a sound of its own", ({ surface, name }) => {
        const soft = readBounceCue({ surface, speed: 2 });
        const hard = readBounceCue({ surface, speed: 18 });
        expect(soft?.name).toBe(name);
        expect(hard?.name).toBe(name);
        expect(decibels(hard) - decibels(soft)).toBeGreaterThan(6);
    });

    it("sounds a landing on sand at full from the median landing up, and softer under it", () => {
        const sand = (speed: number) =>
            decibels(readBounceCue({ surface: BounceSurface.Sand, speed }));
        expect(sand(7.5)).toBeCloseTo(-8.5, 5);
        expect(sand(20)).toBeCloseTo(-8.5, 5);
        expect(sand(1)).toBeCloseTo(-24, 5);
        expect(sand(4)).toBeLessThan(sand(7.5) - 6);
    });

    it("stays under the player's own hit of the same speed", () => {
        for (const speed of [4, 10, 20])
            expect(
                decibels(
                    readBounceCue({ surface: BounceSurface.Board, speed }),
                ),
            ).toBeLessThan(
                decibels(
                    readHitCue(
                        {
                            closingSpeed: speed,
                            speed,
                            timing: 0,
                            grade: HitGrade.Good,
                            isOwn: true,
                            isCue: false,
                            isSet: false,
                        },
                        tuningDefaults,
                    ),
                ),
            );
    });
});

describe("readMoveCues", () => {
    const still: MoveMoment = {
        hasJumped: false,
        hasAirJumped: false,
        hasFlipped: false,
        isSetDown: false,
        touchdown: 0,
        isOverSand: true,
    };
    const rows: {
        name: string;
        moment: Partial<MoveMoment>;
        plays: CueName[];
    }[] = [
        { name: "a frame with no move", moment: {}, plays: [] },
        {
            name: "a jump from the floor",
            moment: { hasJumped: true },
            plays: [CueName.Jump],
        },
        {
            name: "a second jump in the air",
            moment: { hasAirJumped: true },
            plays: [CueName.AirJump],
        },
        {
            name: "a flip",
            moment: { hasFlipped: true },
            plays: [CueName.Flip],
        },
        {
            name: "a second jump and a flip on one frame, as two actions allow",
            moment: { hasFlipped: true, hasAirJumped: true },
            plays: [CueName.Flip, CueName.AirJump],
        },
        {
            name: "a landing on the sand",
            moment: { touchdown: 5 },
            plays: [CueName.Land, CueName.LandSand],
        },
        {
            name: "a landing on a wall, with no sand under it",
            moment: { touchdown: 5, isOverSand: false },
            plays: [CueName.Land],
        },
        {
            name: "a settle too soft to hear",
            moment: { touchdown: 0.6 },
            plays: [],
        },
        {
            name: "a landing and a jump within one frame",
            moment: { touchdown: 5, hasJumped: true },
            plays: [CueName.Jump, CueName.Land, CueName.LandSand],
        },
        {
            name: "a car put somewhere else",
            moment: { touchdown: 5, isSetDown: true },
            plays: [],
        },
    ];

    it.each(rows)("$name", ({ moment, plays }) => {
        const cues = readMoveCues({ ...still, ...moment }, true);
        expect(cues.map(({ name }) => name)).toEqual(plays);
    });

    it.each([
        { move: "jump", moment: { hasJumped: true }, under: 8.5 },
        { move: "second jump", moment: { hasAirJumped: true }, under: 9.5 },
        { move: "flip", moment: { hasFlipped: true }, under: 8 },
    ])("plays a $move $under dB under its file", ({ moment, under }) => {
        const [cue] = readMoveCues({ ...still, ...moment }, true);
        expect(decibels(cue ?? null)).toBeCloseTo(-under);
    });

    it("lands louder the faster the wheels meet the court", () => {
        const levels = [1.5, 3, 5, 8, 12].map((touchdown) =>
            decibels(readMoveCues({ ...still, touchdown }, true)[0] ?? null),
        );
        for (const [index, level] of levels.slice(1).entries())
            expect(level).toBeGreaterThan(levels[index] ?? 0);
    });

    it("plays another car's moves quieter than the player's own", () => {
        const moment = { ...still, hasFlipped: true, touchdown: 6 };
        const own = readMoveCues(moment, true);
        const other = readMoveCues(moment, false);
        expect(other).toHaveLength(own.length);
        for (const [index, cue] of own.entries())
            expect(
                decibels(cue) - decibels(other[index] ?? null),
            ).toBeGreaterThanOrEqual(4);
    });
});
