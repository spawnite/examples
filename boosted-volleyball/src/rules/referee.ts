import { measureLength } from "@spawnite/engine/core";
import type { Tuning } from "../tuning/defaults";
import { findSideAt, readOtherSide, Side } from "./sides";

//  The referee's calls, as pure functions of the rally's record and one
//  tick's reading of the ball: the touches and their faults, the landing,
//  the stall on the net wall's top edge and the side clock. The room's
//  `referee` system reads the tick into them and awards what they call.

/** Why a side lost a point. */
export enum PointReason {
    /** The ball landed on the side's floor. */
    BallDown = "ball-down",
    /** The side touched the ball more times than the limit. */
    TooManyTouches = "too-many-touches",
    /** One of the side's cars touched the ball twice in a row. */
    DoubleTouch = "double-touch",
    /** The serving side touched its own serve before it crossed. */
    ServeTouched = "serve-touched",
    /** The ball stayed on the side's half past the side clock. */
    OutOfTime = "out-of-time",
    /** The side touched the ball last before it stalled on the net wall. */
    Stalled = "stalled",
}

/** A point's loser and why. */
export interface PointCall {
    loser: Side;
    reason: PointReason;
}

/** The rules the referee judges by, from the Rules sliders and the net
 *  wall the arena stands. */
export interface RefereeRules {
    touchLimit: boolean;
    touchesPerSide: number;
    doubleTouchFault: boolean;
    /** Seconds from a car's counted touch inside which its further
     *  contacts are the same touch: a ball hopping on its roof. */
    touchWindowSeconds: number;
    /** 0 for no side clock. */
    sideClockSeconds: number;
    stallSeconds: number;
    stallSpeed: number;
    netHeight: number;
    netThickness: number;
    ballRadius: number;
}

/** The net wall's numbers the stall reads, from the arena record the room
 *  stood rather than the sliders, which wait for a rebuild. */
export interface NetWall {
    netHeight: number;
    netThickness: number;
}

/** The referee's rules from `tuning`, with the net wall `net` gives, the
 *  tuning's own by default. */
export function readRefereeRules(
    tuning: Readonly<Tuning>,
    net: NetWall = tuning,
): RefereeRules {
    return {
        touchLimit: tuning.touchLimit === 1,
        touchesPerSide: tuning.touchesPerSide,
        doubleTouchFault: tuning.doubleTouchFault === 1,
        touchWindowSeconds: tuning.touchWindowSeconds,
        sideClockSeconds: tuning.sideClockSeconds,
        stallSeconds: tuning.stallSeconds,
        stallSpeed: tuning.stallSpeed,
        netHeight: net.netHeight,
        netThickness: net.netThickness,
        ballRadius: tuning.ballRadius,
    };
}

/** What a car's contact is to the rules. */
export enum ContactKind {
    /** A contact over the car's own half: a touch its side counts. */
    Touch = "touch",
    /** A contact past the net wall's plane on a ball the other side
     *  launched: a block, which counts no touch. */
    Block = "block",
    /** A contact past the plane on a ball the car's own side launched, or
     *  that no side launched: none, so the ball refuses it. */
    None = "none",
}

/** The kind of a contact by a car of `side` at `contactX` along the court,
 *  on a ball whose last launch was a touch of `launcher`'s, null before
 *  any. The hit refuses a contact of no kind, and the referee reads the
 *  rest. */
export function readContactKind(
    side: Side,
    contactX: number,
    launcher: Side | null,
): ContactKind {
    if (findSideAt(contactX) === side) return ContactKind.Touch;
    return launcher !== null && launcher !== side
        ? ContactKind.Block
        : ContactKind.None;
}

/** One touch the hit accepted: the car, its side, and whether it was a
 *  block, which counts no touch. A car is any value that tells two cars
 *  apart, such as its entity. */
export interface Touch<Car = unknown> {
    car: Car;
    side: Side;
    isBlock: boolean;
}

/** The ball as the referee reads it at a tick's end. */
export interface BallReading {
    x: number;
    y: number;
    z: number;
    /** Metres a second. */
    speed: number;
    /** Whether it has landed on a half's floor. */
    isLanded: boolean;
}

/** What one tick gives the referee: its time, the touch the hit accepted
 *  in it, if any, and the ball at its end. */
export interface TickReading<Car = unknown> {
    nowSeconds: number;
    touch: Touch<Car> | null;
    ball: BallReading;
}

/** The rally's record, from the serve to the point. */
export interface RefereeState<Car = unknown> {
    /** The counted touches of `countSide` since the ball came to it. */
    touches: number;
    /** The side whose touches are counted, null after a crossing. */
    countSide: Side | null;
    /** The car whose touch counted last, for the double touch: null after
     *  a block or a crossing. */
    toucher: Car | null;
    /** The car whose contact, a touch or a block, opened the touch window
     *  last, and when: its contacts inside the window are that same
     *  contact, across a crossing too. */
    contactCar: Car | null;
    contactAtSeconds: number;
    /** Whether the serve has not crossed yet, so the serving side may not
     *  touch it again. */
    isServe: boolean;
    /** The side that touched the ball last, blocks included: the stall's
     *  loser. */
    lastTouchSide: Side;
    /** The half the ball was on at the last tick. */
    ballSide: Side;
    /** The game seconds the ball came onto `ballSide`, for the side
     *  clock. */
    sideClockAtSeconds: number;
    /** The game seconds the ball began to stall, or -1. */
    stallAtSeconds: number;
    /** Net crossings since the serve, for rally heat. */
    crossings: number;
}

/** A touch the referee counted: its number in its side's count, and
 *  whether it was the side's final legal touch. */
export interface CountedTouch {
    count: number;
    isFinal: boolean;
}

/** No stall under way. */
export const noStall = -1;

/** The record at the serve: the server's hit, or the room's own lob, is
 *  the serving side's first touch. */
export function serveRally<Car>({
    server,
    side,
    nowSeconds,
}: {
    server: Car | null;
    side: Side;
    nowSeconds: number;
}): RefereeState<Car> {
    return {
        touches: 1,
        countSide: side,
        toucher: server,
        contactCar: server,
        contactAtSeconds: nowSeconds,
        isServe: true,
        lastTouchSide: side,
        ballSide: side,
        sideClockAtSeconds: nowSeconds,
        stallAtSeconds: noStall,
        crossings: 0,
    };
}

/** The serve as the touch it counts: the serving side's first. */
export function countServe(
    rules: Pick<RefereeRules, "touchLimit" | "touchesPerSide">,
): CountedTouch {
    return {
        count: 1,
        isFinal: rules.touchLimit && rules.touchesPerSide === 1,
    };
}

/** Judges `touch`, at `nowSeconds`, against the record before it: the
 *  fault it is, if any, the record after it, and the touch it counts. A
 *  block counts no touch and frees the next touch of the blocker's side
 *  from the double touch. A contact by the car whose touch or block opened
 *  the touch window, inside it, is that same contact. A fault counts
 *  nothing. */
export function judgeTouch<Car>(
    state: RefereeState<Car>,
    touch: Touch<Car>,
    rules: RefereeRules,
    nowSeconds: number,
): {
    fault: PointReason | null;
    state: RefereeState<Car>;
    counted: CountedTouch | null;
} {
    const { car, side, isBlock } = touch;
    if (
        state.contactCar === car &&
        nowSeconds - state.contactAtSeconds < rules.touchWindowSeconds
    )
        return {
            fault: null,
            state: { ...state, lastTouchSide: side },
            counted: null,
        };
    const isSameSide = state.countSide === side;
    const opened = { contactCar: car, contactAtSeconds: nowSeconds };
    if (isBlock)
        return {
            fault: null,
            state: {
                ...state,
                ...opened,
                touches: isSameSide ? state.touches : 0,
                countSide: side,
                toucher: null,
                isServe: false,
                lastTouchSide: side,
            },
            counted: null,
        };
    const touches = isSameSide ? state.touches + 1 : 1;
    const after: RefereeState<Car> = {
        ...state,
        ...opened,
        touches,
        countSide: side,
        toucher: car,
        isServe: state.isServe && isSameSide,
        lastTouchSide: side,
    };
    const fault =
        state.isServe && isSameSide
            ? PointReason.ServeTouched
            : rules.doubleTouchFault && isSameSide && state.toucher === car
              ? PointReason.DoubleTouch
              : rules.touchLimit && touches > rules.touchesPerSide
                ? PointReason.TooManyTouches
                : null;
    if (fault !== null) return { fault, state: after, counted: null };
    const isFinal = rules.touchLimit && touches === rules.touchesPerSide;
    return { fault: null, state: after, counted: { count: touches, isFinal } };
}

/** Whether `car` of `side` would touch twice in a row with its next
 *  touch: the mark on a car whose next touch loses the point. A side with
 *  no touch left shows it by its empty pips instead. */
export function wouldDoubleTouch<Car>(
    state: RefereeState<Car>,
    { car, side }: { car: Car; side: Side },
    rules: Pick<RefereeRules, "doubleTouchFault">,
): boolean {
    return (
        rules.doubleTouchFault &&
        state.countSide === side &&
        state.toucher === car
    );
}

/** Whether the ball's centre at `at` sits within one radius of the net
 *  wall's top edge, on top of it or against a face just under it. */
export function isNearNetTop(
    at: { x: number; y: number; z: number },
    { netHeight, netThickness, ballRadius }: RefereeRules,
): boolean {
    const across = Math.max(0, Math.abs(at.x) - netThickness / 2);
    const above = at.y - netHeight;
    return measureLength(across, above) <= ballRadius + 1e-6;
}

/** A crossing of the net wall's plane: the new half takes the side clock
 *  and starts its count. */
function cross<Car>(
    state: RefereeState<Car>,
    side: Side,
    nowSeconds: number,
): RefereeState<Car> {
    if (side === state.ballSide) return state;
    return {
        ...state,
        ballSide: side,
        sideClockAtSeconds: nowSeconds,
        touches: 0,
        countSide: null,
        toucher: null,
        isServe: false,
        crossings: state.crossings + 1,
    };
}

/** The half a contact stands over: the toucher's, or the other half for
 *  a block. */
export function readContactSide(touch: { side: Side; isBlock: boolean }) {
    return touch.isBlock ? readOtherSide(touch.side) : touch.side;
}

/** Judges one tick of a live rally: the ball's crossing up to the touch,
 *  the touch, then the landing, the crossing to where the ball ends, the
 *  side clock and the stall. A touch the hit accepted this tick launched
 *  the ball again, so it wins over a landing read on the same tick: the
 *  hit's sweep already put the contact before the floor. */
export function judgeRally<Car>(
    state: RefereeState<Car>,
    { nowSeconds, touch, ball }: TickReading<Car>,
    rules: RefereeRules,
): {
    state: RefereeState<Car>;
    call: PointCall | null;
    /** The touch this tick counted, called or not by the ball after it. */
    counted: CountedTouch | null;
} {
    let next = state;
    let counted: CountedTouch | null = null;
    if (touch) {
        next = cross(next, readContactSide(touch), nowSeconds);
        const judged = judgeTouch(next, touch, rules, nowSeconds);
        next = judged.state;
        counted = judged.counted;
        if (judged.fault)
            return {
                state: next,
                call: { loser: touch.side, reason: judged.fault },
                counted,
            };
    } else if (ball.isLanded) {
        return {
            state: next,
            call: { loser: findSideAt(ball.x), reason: PointReason.BallDown },
            counted,
        };
    }
    next = cross(next, findSideAt(ball.x), nowSeconds);
    if (
        rules.sideClockSeconds > 0 &&
        nowSeconds - next.sideClockAtSeconds >= rules.sideClockSeconds
    )
        return {
            state: next,
            call: { loser: next.ballSide, reason: PointReason.OutOfTime },
            counted,
        };
    const isStalling =
        !touch && ball.speed < rules.stallSpeed && isNearNetTop(ball, rules);
    if (!isStalling)
        return {
            state: { ...next, stallAtSeconds: noStall },
            call: null,
            counted,
        };
    const stallAtSeconds =
        next.stallAtSeconds === noStall ? nowSeconds : next.stallAtSeconds;
    next = { ...next, stallAtSeconds };
    if (nowSeconds - stallAtSeconds >= rules.stallSeconds)
        return {
            state: next,
            call: { loser: next.lastTouchSide, reason: PointReason.Stalled },
            counted,
        };
    return { state: next, call: null, counted };
}

/** The point flash's words for `reason`, two or three of them. */
export function describePoint(
    reason: PointReason,
    { touchesPerSide }: Pick<RefereeRules, "touchesPerSide">,
): string {
    switch (reason) {
        case PointReason.BallDown:
            return "Ball down";
        case PointReason.TooManyTouches:
            return touchesPerSide === 3 ? "Fourth touch" : "Too many touches";
        case PointReason.DoubleTouch:
            return "Double touch";
        case PointReason.ServeTouched:
            return "Serve touched";
        case PointReason.OutOfTime:
            return "Out of time";
        case PointReason.Stalled:
            return "Ball stalled";
    }
}
