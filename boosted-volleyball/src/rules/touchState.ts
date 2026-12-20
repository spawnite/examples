import type { RefereeRules, RefereeState } from "./referee";
import type { Side } from "./sides";

//  The touch rule as one player reads it: whether they may touch the ball
//  now, how many touches the side holding it has used, and who must play.
//  Every mark of the rule reads this one function, so the ball's mark, the
//  floor ring, the teammate's chevron, the pips and the set key never
//  disagree, in a match, a lesson or practice alike.

/** Where the ball stands for one player under the touch rule. */
export enum TouchState {
    /** The serve is held: only the server plays it. */
    Serve = "serve",
    /** The ball just reached the player's side: either car may touch. */
    Fresh = "fresh",
    /** The player may touch, with more than one touch left. */
    Yours = "yours",
    /** The player may touch, and it is the side's last. */
    LastTouch = "last-touch",
    /** The player touched last, so the teammate must play. */
    Teammate = "teammate",
    /** No car of the side may touch: the ball must cross. */
    MustCross = "must-cross",
    /** The ball is on the other side's half. */
    TheirSide = "their-side",
}

/** What `readTouchState` answers. */
export interface TouchReading<Car = unknown> {
    state: TouchState;
    /** The half the ball is on. */
    ballSide: Side;
    /** The counted touches of the side holding the ball, 0 on a side the
     *  ball just reached: the pips lit. */
    touchesUsed: number;
    /** The touches the side holding the ball has left, or null with the
     *  touch limit off. */
    touchesLeft: number | null;
    /** The pips drawn, or null with the touch limit off. */
    touchesPerSide: number | null;
    /** Whether the player's touch now is allowed. */
    mayTouch: boolean;
    /** The one car that must play next: the server while the serve is held,
     *  the teammate after the player's own touch, the player where the
     *  teammate touched last. Null where either car may, or none. */
    mustPlay: Car | null;
}

/** The referee record's fields the touch state reads. */
export type TouchRecord<Car> = Pick<
    RefereeState<Car>,
    "touches" | "countSide" | "toucher" | "isServe" | "ballSide"
>;

/** The rules the touch state reads. */
export type TouchRules = Pick<
    RefereeRules,
    "touchLimit" | "touchesPerSide" | "doubleTouchFault"
>;

/** The counted touches `side` has used: its count while it holds the ball,
 *  else none. */
export function readSideTouches<Car>(
    referee: Pick<TouchRecord<Car>, "touches" | "countSide" | "ballSide">,
    side: Side,
): number {
    return referee.ballSide === side && referee.countSide === side
        ? referee.touches
        : 0;
}

/** The touch state `car` of `side` reads, with `teammate` its side's other
 *  car, null alone: whether it may touch, the count of the side holding
 *  the ball, and who must play. While `isServeHeld`, only `server` plays. */
export function readTouchState<Car>({
    referee,
    car,
    side,
    teammate,
    rules,
    isServeHeld,
    server,
}: {
    referee: TouchRecord<Car>;
    car: Car;
    side: Side;
    teammate: Car | null;
    rules: TouchRules;
    isServeHeld: boolean;
    server: Car | null;
}): TouchReading<Car> {
    const { ballSide, toucher } = referee;
    const touchesUsed = isServeHeld
        ? 0
        : readSideTouches(referee, referee.ballSide);
    const touchesPerSide = rules.touchLimit ? rules.touchesPerSide : null;
    const touchesLeft =
        touchesPerSide === null
            ? null
            : Math.max(0, touchesPerSide - touchesUsed);
    const reading = (
        state: TouchState,
        mustPlay: Car | null = null,
    ): TouchReading<Car> => ({
        state,
        ballSide,
        touchesUsed,
        touchesLeft,
        touchesPerSide,
        mayTouch:
            state === TouchState.Serve
                ? server === car
                : state === TouchState.Fresh ||
                  state === TouchState.Yours ||
                  state === TouchState.LastTouch,
        mustPlay,
    });
    if (isServeHeld) return reading(TouchState.Serve, server);
    if (ballSide !== side) return reading(TouchState.TheirSide);
    //  The serve may not be touched by its own side before it crosses.
    if (referee.isServe || touchesLeft === 0)
        return reading(TouchState.MustCross);
    const isLockedOut =
        rules.doubleTouchFault && touchesUsed > 0 && toucher === car;
    if (isLockedOut)
        return teammate === null
            ? reading(TouchState.MustCross)
            : reading(TouchState.Teammate, teammate);
    //  Only this car may play once its teammate touched last.
    const mustPlay =
        rules.doubleTouchFault && touchesUsed > 0 && toucher !== null
            ? car
            : null;
    //  The last touch before a fresh side's, so a one-touch side's only
    //  touch carries its cue.
    if (touchesLeft === 1) return reading(TouchState.LastTouch, mustPlay);
    if (touchesUsed === 0) return reading(TouchState.Fresh);
    return reading(TouchState.Yours, mustPlay);
}
