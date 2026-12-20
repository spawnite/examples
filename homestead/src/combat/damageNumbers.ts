//  One number a target at a time: a new hit's takes the older one's place
//  at once, just over the head, rises a short way and is gone in half a
//  second, so a new number never shows under an older one and none climbs
//  far over the target, as the maintainer asked.
//  ponytail: drawn by the game over the engine's floating text, which has
//  no layout on the world's clock. An engine layout for a text pool lifts it.

import { measureLength } from "@spawnite/engine/core";
import type { Vector3Like } from "three";
import { gateRootVariants, type GateRootVariant } from "./gateRoot";

/** Metres over a plain Gate Root's feet a number starts: over its head. */
const plainHeadHeight = 1.7;

/** Metres over a struck body's feet its number starts: over its own head,
 *  a Gate Root's by its kind's size, else a plain one's. */
export function readHeadHeight(root: { variant: GateRootVariant } | undefined) {
    return plainHeadHeight * (root ? gateRootVariants[root.variant].scale : 1);
}

/** The numbers' motion and limits, which the devtools' Damage numbers row
 *  tunes live: seconds, and lines of a light hit's text size. */
export const damageNumberTuning = {
    /** Seconds a number shows, from its pop to the end of its fade. */
    seconds: 0.5,
    /** A light hit's text size in pixels on a screen 1080 pixels high,
     *  scaled with the screen's height as the character is. */
    fontPixels: 56,
    /** Its size as it shows, and at the pop's peak, against its rest: a
     *  small quick pop, as MapleStory shows none. */
    startScale: 1,
    popScale: 1.15,
    /** Seconds to the pop's peak, and to its rest from the show. */
    peakSeconds: 0.04,
    settleSeconds: 0.12,
    /** The share of its life it shows whole before it fades. */
    holdShare: 0.42,
    /** Its size at the end of its fade against its rest: it shrinks a
     *  little as it fades, as the maintainer liked. */
    fadeScale: 0.85,
    /** Lines a number may stand to either side of the head, varied from
     *  one to the next so a run of equal hits reads as many. */
    sideLines: 0.3,
    /** Lines it rises over its life, at one pace from its first frame:
     *  about a third of a Gate Root's height at the play camera. */
    riseLines: 0.6,
    /** A finisher's size against a light hit's, and an empowered one's:
     *  MapleStory's critical is about 1.2 times its normal hit. */
    finisherScale: 1.12,
    empoweredScale: 1.3,
    /** The most numbers showing at once: past it, the oldest fades early. */
    cap: 16,
    /** Metres a number stands clear of the other fighter's middle, across
     *  the screen, for the face: about half the boss's, the widest. */
    faceClearance: 0.4,
    /** Screen pixels it stands clear for itself: half a two-digit number
     *  at its pop, so it rises past the face of the one who dealt or took
     *  the blow. */
    textClearance: 36,
};

/** Where a number's motion stands: lines risen from its start, its scale
 *  and its opacity. */
export interface NumberFrame {
    rise: number;
    scale: number;
    opacity: number;
}

/** Writes the frame `age` seconds in into `out`. With `isReduced`, no
 *  pop. */
export function readNumberFrame(
    age: number,
    out: NumberFrame,
    isReduced = false,
): NumberFrame {
    const tuning = damageNumberTuning;
    if (isReduced) out.scale = 1;
    else if (age < tuning.peakSeconds)
        out.scale =
            tuning.startScale +
            ((tuning.popScale - tuning.startScale) * Math.max(0, age)) /
                tuning.peakSeconds;
    else {
        const settled = Math.min(
            1,
            (age - tuning.peakSeconds) /
                (tuning.settleSeconds - tuning.peakSeconds),
        );
        out.scale = 1 + (tuning.popScale - 1) * (1 - settled) * (1 - settled);
    }
    const life = Math.min(1, Math.max(0, age / tuning.seconds));
    out.rise = tuning.riseLines * life;
    const faded = Math.max(
        0,
        (life - tuning.holdShare) / (1 - tuning.holdShare),
    );
    out.opacity = 1 - faded;
    if (!isReduced) out.scale *= 1 - (1 - tuning.fadeScale) * faded;
    return out;
}

/** Lines the `serial`th number stands to the side of the head, within
 *  `sideLines` either way: steps of the golden ratio, so no two in a row
 *  stand close. */
export function readNumberSide(serial: number) {
    const turn = (serial * 0.618034) % 1;
    return (turn * 2 - 1) * damageNumberTuning.sideLines;
}

/** A number showing over a target: when it showed and its size against a
 *  light hit's. */
export interface BoardNumber<Target> {
    target: Target;
    shownSeconds: number;
    sizeScale: number;
}

/** Shows `number` on `board`, the numbers showing, and answers the ones it
 *  takes off for the view to end: its target's older number, and the
 *  oldest past the cap. */
export function showOnBoard<Target, Shown extends BoardNumber<Target>>(
    board: Shown[],
    number: Shown,
) {
    const evicted: Shown[] = [];
    for (let index = board.length - 1; index >= 0; index--)
        if (board[index].target === number.target)
            evicted.push(...board.splice(index, 1));
    board.push(number);
    evicted.push(
        ...board.splice(0, Math.max(0, board.length - damageNumberTuning.cap)),
    );
    return evicted;
}

/** What `stepBoard` takes: the time now. */
export interface StepBoardOptions {
    now: number;
}

/** Steps `board` a frame: drops the numbers whose time ended and answers
 *  them. */
export function stepBoard<Target, Shown extends BoardNumber<Target>>(
    board: Shown[],
    { now }: StepBoardOptions,
) {
    const ended: Shown[] = [];
    for (let index = board.length - 1; index >= 0; index--) {
        if (now - board[index].shownSeconds < damageNumberTuning.seconds)
            continue;
        ended.push(...board.splice(index, 1));
    }
    return ended;
}

/** What `readNumberShift` takes: the camera's right, and the side the
 *  number's own drift leans to, which it takes when the two line up. */
export interface NumberShiftOptions {
    right: Readonly<Vector3Like>;
    lean: number;
    /** Metres one screen pixel covers where the number stands. */
    metresPerPixel: number;
}

/** How far a number moves along the camera's right, and which way, -1 or
 *  1, is away from the other fighter, the way its drift leans. */
export interface NumberShiftResult {
    shift: number;
    away: number;
}

/** Metres a number shown at `at` moves along the camera's right to stand
 *  clear across the screen of `other`, the fighter on the other end of
 *  the blow: `faceClearance` and `textClearance` at this screen's
 *  scale, away from it, and none where they stand that far apart
 *  already. */
export function readNumberShift(
    at: Readonly<Vector3Like>,
    other: Readonly<Vector3Like>,
    { right, lean, metresPerPixel }: NumberShiftOptions,
): NumberShiftResult {
    //  The camera's right on the ground: a tilt toward the ground leaves
    //  the screen's across unchanged.
    const length = measureLength(right.x, right.z) || 1;
    const across =
        ((at.x - other.x) * right.x + (at.z - other.z) * right.z) / length;
    const { faceClearance, textClearance } = damageNumberTuning;
    const clear = faceClearance + textClearance * metresPerPixel;
    const away = across !== 0 ? Math.sign(across) : lean < 0 ? -1 : 1;
    const short = clear - Math.abs(across);
    return { shift: short > 0 ? away * short : 0, away };
}
