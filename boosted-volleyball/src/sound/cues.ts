import { MathUtils } from "three";
import type { HitGrade } from "../ball/hitRule";
import {
    HitTier,
    measureStrength,
    readHitTier,
    type HitStrengthInput,
} from "../ball/hitTier";
import type { Tuning } from "../tuning/defaults";
import type { Booster } from "./boosterPlays";
import { BounceSurface, type Bounce } from "./bounce";

//  Which sound an event plays and how loud: the whole mix of the one-shots
//  in one place. Levels are decibels under the file's own. The hits, jumps
//  and flips are cut to sit against each other as a car-soccer game's do,
//  and the rest to one loudness for their kind, as the library's SOURCES.md
//  lists.

/** A sound of the court. Each has two recordings or more where a player
 *  hears it often. */
export enum CueName {
    HitLight = "ball-light",
    HitMedium = "ball-medium",
    HitHeavy = "ball-heavy",
    BounceSand = "ball-sand",
    /** A smash's layer over a landing on sand. */
    BounceSandHeavy = "ball-sand-heavy",
    BounceBoard = "ball-board",
    BounceNet = "ball-net",
    Jump = "car-jump",
    AirJump = "car-air-jump",
    Flip = "car-flip",
    Land = "car-land",
    /** The sand a landing throws, over its thump. */
    LandSand = "car-land-sand",
}

/** One sound to play now. */
export interface Cue {
    name: CueName;
    /** 1 is the file as recorded. */
    volume: number;
}

/** How far another car's sounds are under the player's own at the same
 *  place, decibels, the distance to it aside. */
export const otherCarLevel = -5;

/** How far the engine's loops sit under their files, decibels: the
 *  player's own at full throttle reads about -33.8 LUFS over 3 s, 7.9 dB
 *  under a heavy hit's loudest 400 ms at 20 m/s, where the car-soccer
 *  recording's drive reads 7.7 to 8.8 dB under its hard hit. That is
 *  2.1 dB under the boost's loop as it plays, 1.8 dB in the engine's own
 *  boosting state, and 1.7 dB under the music in practice, so it carries
 *  under both. */
export const engineLevel = -8;

/** A hit's strengths, metres a second, as `measureStrength` gives them:
 *  under the least it is silent, as a ball that rests on a car, and from the
 *  most it plays at full. The tuning's cut points pick its file. */
const hitStrength = { least: 1.5, most: 28 };
/** The files step up about 8 dB from a light hit to a heavy one, so a soft
 *  touch sounds about 14 dB under the hardest smash. */
const hitLevel = { least: -6, most: 0 };
/** Each file's level over that line. The medium file reads 5 dB under the
 *  heavy one, so a medium hit at 9 m/s sat 7.5 dB under a heavy one at 20,
 *  where the car-soccer recording's normal hit sits 1.4 dB under its hard
 *  one. The medium goes half that way, since that is one hit of each, and
 *  still steps up 2 dB into the heavy file at its cut. */
const hitTierLevel = {
    [HitTier.Light]: 0,
    [HitTier.Medium]: 3,
    [HitTier.Heavy]: 0,
};
/** A set's level, and that of a guess another car may take. */
const setLevel = -7;
const cueLevel = -10;

const bounceSpeed = { least: 1, most: 20 };
/** 3 dB under the levels the first hits were mixed with, which were that
 *  much louder at a medium hit. */
const bounceLevel = { least: -25, most: -8 };
/** The sand landing ends the rally, so it sits below the point sound.
 *  It reaches full level at the median speed of 7.5 m/s. Its loudest
 *  100 ms reads -25 to -26 dBFS, 6 to 7 dB below the Sand Fan call.
 *  A harder landing adds the smash layer (`readThudCue`) while the
 *  base layer stays at full level. */
const sandSpeed = { least: 1, most: 7.5 };
const sandLevel = { least: -24, most: -8.5 };

/** The closing speeds a landing is heard at: a full jump lands at 5.2. */
export const landSpeed = { least: 1, most: 12 };
/** As the bounces', and the hardest landing near a hard hit. */
const landLevel = { least: -21, most: -6 };
/** Each other move's level. Against a heavy hit at 20 m/s, as the
 *  car-soccer recording's moves sit against its hard hit: a jump about 4 dB
 *  under, where its three jumps read 4.4 to 3.9 under, and a flip 2.4 dB
 *  under, the median of its four dodges. The second jump's file reads 1 dB
 *  over the first's. */
const moveLevel = { jump: -8.5, airJump: -9.5, flip: -8, landSand: -5 };

/** How far each booster's start, loop and tail sit under their files,
 *  decibels. The boost's start reads 3.8 dB under a heavy hit at 20 m/s and
 *  its held loop 5.8 under, where the car-soccer recording's read 3 and 4.9
 *  to 7.7 under its hard hit. That game has no lift. */
const boosterLevel = { boost: -4, lift: 0 };

function toVolume(decibels: number) {
    return 10 ** (decibels / 20);
}

/** A booster's start, loop and tail's volume, 1 being the file as
 *  recorded. */
export function readBoosterVolume(booster: Booster, isOwn: boolean) {
    return toVolume(boosterLevel[booster] + (isOwn ? 0 : otherCarLevel));
}

/** The level at `speed`, rising in a straight line of decibels. */
function readLevel(
    speed: number,
    speeds: { least: number; most: number },
    levels: { least: number; most: number },
) {
    return MathUtils.lerp(
        levels.least,
        levels.most,
        MathUtils.clamp(
            (speed - speeds.least) / (speeds.most - speeds.least),
            0,
            1,
        ),
    );
}

/** A hit of the ball as its sound reads it. */
export interface HitMoment extends HitStrengthInput {
    /** By its value: the car's view reaches this file, and the hit's rule
     *  imports the car. */
    grade: `${HitGrade}`;
    isOwn: boolean;
    /** Whether it is the page's guess of a hit another car may take. */
    isCue: boolean;
    isSet: boolean;
}

const hitCues = {
    [HitTier.Light]: CueName.HitLight,
    [HitTier.Medium]: CueName.HitMedium,
    [HitTier.Heavy]: CueName.HitHeavy,
};

/** The sound of a car's hit, its file by its tier at `tuning`'s cut
 *  points, or null for a touch too soft to hear. */
export function readHitCue(
    { closingSpeed, speed, timing, grade, isOwn, isCue, isSet }: HitMoment,
    tuning: Pick<Tuning, "hitMediumStrength" | "hitHeavyStrength">,
): Cue | null {
    const own = isOwn ? 0 : otherCarLevel;
    if (isCue || isSet)
        return {
            name: CueName.HitLight,
            volume: toVolume((isCue ? cueLevel : setLevel) + own),
        };
    const strength = measureStrength({ closingSpeed, speed, timing });
    //  A roll under the timed response always sounds: only it is weak.
    if (strength < hitStrength.least && timing === 0 && grade !== "weak")
        return null;
    const tier = readHitTier(strength, tuning);
    return {
        name: hitCues[tier],
        volume: toVolume(
            readLevel(strength, hitStrength, hitLevel) +
                hitTierLevel[tier] +
                own,
        ),
    };
}

const bounceCues = {
    [BounceSurface.Sand]: CueName.BounceSand,
    [BounceSurface.Board]: CueName.BounceBoard,
    [BounceSurface.Net]: CueName.BounceNet,
};

/** The sound of the ball's own bounce, or null for one too soft to hear. */
export function readBounceCue({
    surface,
    speed,
}: Pick<Bounce, "surface" | "speed">): Cue | null {
    if (speed < bounceSpeed.least) return null;
    const isSand = surface === BounceSurface.Sand;
    return {
        name: bounceCues[surface],
        volume: toVolume(
            isSand
                ? readLevel(speed, sandSpeed, sandLevel)
                : readLevel(speed, bounceSpeed, bounceLevel),
        ),
    };
}

/** A heavy landing adds a deeper thump and a wide spray of sand that
 *  rains back. The smash layer grows from the heavy landing threshold
 *  through this speed range. With the default threshold and normal pitch,
 *  the two layers together average -19 dBFS at 14 m/s and -16 dBFS at
 *  22 m/s over the loudest 100 ms of each pair. */
const thudReach = 12;
const thudLevel = { least: -5.5, most: 0 };

/** The smash layer over the ball's landing at `speed`, its speed into the
 *  sand, or null under `heavySpeed`, the tuning's heavy landing speed. */
export function readThudCue(speed: number, heavySpeed: number): Cue | null {
    if (speed < heavySpeed) return null;
    return {
        name: CueName.BounceSandHeavy,
        volume: toVolume(
            readLevel(
                speed,
                { least: heavySpeed, most: heavySpeed + thudReach },
                thudLevel,
            ),
        ),
    };
}

/** What a car did this frame, as its drawn motion notes it. */
export interface MoveMoment {
    hasJumped: boolean;
    hasAirJumped: boolean;
    hasFlipped: boolean;
    /** Whether it was put somewhere else, which is no move. */
    isSetDown: boolean;
    /** The speed its wheels met the court at, metres a second, on the frame
     *  they did and 0 on every other. */
    touchdown: number;
    /** Whether the court under it is the sand. */
    isOverSand: boolean;
}

const noCues: readonly Cue[] = [];

/** The sounds of a car's moves this frame, none on most frames. */
export function readMoveCues(
    moment: Readonly<MoveMoment>,
    isOwn: boolean,
): readonly Cue[] {
    const { hasJumped, hasAirJumped, hasFlipped, isSetDown, touchdown } =
        moment;
    const hasLanded = touchdown >= landSpeed.least;
    if (isSetDown || !(hasJumped || hasAirJumped || hasFlipped || hasLanded))
        return noCues;
    const own = isOwn ? 0 : otherCarLevel;
    const cues: Cue[] = [];
    const add = (name: CueName, level: number) =>
        cues.push({ name, volume: toVolume(level + own) });
    if (hasJumped) add(CueName.Jump, moveLevel.jump);
    //  Each is its own dated move: a flip sets no second jump's date, and
    //  with two actions both can fall in one frame.
    if (hasFlipped) add(CueName.Flip, moveLevel.flip);
    if (hasAirJumped) add(CueName.AirJump, moveLevel.airJump);
    if (hasLanded) {
        const level = readLevel(touchdown, landSpeed, landLevel);
        add(CueName.Land, level);
        if (moment.isOverSand)
            add(CueName.LandSand, level + moveLevel.landSand);
    }
    return cues;
}
