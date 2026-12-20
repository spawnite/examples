import { LessonId } from "./activity";

/** A control on the checklist. */
export enum ControlItem {
    Drive = "drive",
    Steer = "steer",
    Boost = "boost",
    Jump = "jump",
    Flip = "flip",
    Lift = "lift",
    Set = "set",
    Smash = "smash",
}

/** Only the controls this step asks the player to use, in order. */
const rows: Readonly<Record<LessonId, readonly ControlItem[]>> = {
    [LessonId.Drive]: [ControlItem.Drive, ControlItem.Steer],
    [LessonId.Boost]: [ControlItem.Boost],
    [LessonId.Flip]: [ControlItem.Jump, ControlItem.Flip],
    [LessonId.Lift]: [ControlItem.Lift, ControlItem.Boost],
    [LessonId.Set]: [ControlItem.Drive, ControlItem.Set],
    [LessonId.Smash]: [ControlItem.Lift, ControlItem.Boost, ControlItem.Smash],
    [LessonId.Rally]: [],
    [LessonId.Serve]: [],
    [LessonId.Receive]: [],
};

export function listShownItems(lessonId: LessonId) {
    return rows[lessonId];
}

/** What the page reads of its own car in one frame. */
export interface CarSample {
    /** The frame's seconds. */
    seconds: number;
    isGrounded: boolean;
    /** Metres a second along the ground, forward. */
    speed: number;
    /** Radians a second the car's path turns on the ground. */
    headingRate: number;
    isBoosting: boolean;
    isLifting: boolean;
    flipsSpent: number;
    /** Whether the car is off the floor on a jump of its own, not off a
     *  wall's edge or a knock. */
    isJumped: boolean;
}

/** The ticked controls, and the seconds each held control has run. */
export interface ChecklistState {
    done: readonly ControlItem[];
    held: Readonly<Partial<Record<ControlItem, number>>>;
}

export const emptyChecklist: ChecklistState = Object.freeze({
    done: Object.freeze([]),
    held: Object.freeze({}),
});

/** The controls a held action ticks, and how long it must run, seconds:
 *  long enough that a brush of the key is not a use. */
const holdSeconds: Partial<Record<ControlItem, number>> = {
    [ControlItem.Drive]: 0.5,
    [ControlItem.Steer]: 0.4,
    [ControlItem.Boost]: 0.5,
    [ControlItem.Lift]: 0.5,
    [ControlItem.Jump]: 0,
    [ControlItem.Flip]: 0,
    [ControlItem.Smash]: 0,
};

/** Speeds and rates under which the car is not driving or turning on purpose. */
const drivingSpeed = 3;
const steeringSpeed = 2;
const steeringRate = 0.35;

/** Whether `sample` shows `item` in use this frame. */
function isInUse(item: ControlItem, sample: CarSample) {
    const { isGrounded } = sample;
    switch (item) {
        case ControlItem.Drive:
            return isGrounded && sample.speed > drivingSpeed;
        case ControlItem.Steer:
            return (
                isGrounded &&
                sample.speed > steeringSpeed &&
                Math.abs(sample.headingRate) > steeringRate
            );
        case ControlItem.Boost:
            return sample.isBoosting;
        case ControlItem.Jump:
            return sample.isJumped;
        case ControlItem.Flip:
        case ControlItem.Smash:
            return sample.flipsSpent > 0;
        case ControlItem.Lift:
            return !isGrounded && sample.isLifting;
        case ControlItem.Set:
            return false;
    }
}

/** Where the car's path pointed when its state last moved, the seconds
 *  since, and how fast it turned. The car moves on the room's ticks, so
 *  a page drawn faster than they come sees frames where it stands. */
export interface TurnMark {
    x: number;
    z: number;
    heading: number;
    sinceMove: number;
    rate: number;
}

export const noTurn: TurnMark = Object.freeze({
    x: Number.NaN,
    z: Number.NaN,
    heading: Number.NaN,
    sinceMove: 0,
    rate: 0,
});

/** How long a turn holds over frames where the car's state stands: a few
 *  ticks, so a held world's last turn runs on no longer. */
const turnHoldSeconds = 0.05;

/** The turn after one frame of the car's ground velocity. */
export function measureTurn(
    mark: TurnMark,
    velocity: { x: number; z: number },
    seconds: number,
): TurnMark {
    const sinceMove = mark.sinceMove + seconds;
    if (velocity.x === mark.x && velocity.z === mark.z)
        return {
            ...mark,
            sinceMove,
            rate: sinceMove > turnHoldSeconds ? 0 : mark.rate,
        };
    const heading = Math.atan2(velocity.z, velocity.x);
    let turn = heading - mark.heading;
    if (turn > Math.PI) turn -= 2 * Math.PI;
    if (turn < -Math.PI) turn += 2 * Math.PI;
    //  Over the whole time since the last move, however long a slow page's
    //  frame: the hold only lets a stopped car's turn go.
    const rate = sinceMove > 0 && Number.isFinite(turn) ? turn / sinceMove : 0;
    return { x: velocity.x, z: velocity.z, heading, sinceMove: 0, rate };
}

/** A hair under a frame, so a hold of a whole number of frames counts. */
const frameSlack = 1e-6;

/** Counts time spent steering across turns. Other held actions need one
 *  continuous hold. Returns the same state when nothing changes. */
export function sampleChecklist(
    state: ChecklistState,
    sample: CarSample,
): ChecklistState {
    let done = state.done;
    let held = state.held;
    for (const [key, needs] of Object.entries(holdSeconds)) {
        const item = key as ControlItem;
        if (done.includes(item)) continue;
        if (!isInUse(item, sample)) {
            // The path bends both ways. Count short turns on either side
            // of a straight stretch without asking for a sustained turn.
            if (item === ControlItem.Steer) continue;
            if (held[item] !== undefined) {
                held = { ...held };
                delete (held as Partial<Record<ControlItem, number>>)[item];
            }
            continue;
        }
        const ran = (held[item] ?? 0) + sample.seconds;
        if (ran + frameSlack >= (needs ?? 0)) done = [...done, item];
        else held = { ...held, [item]: ran };
    }
    return done === state.done && held === state.held ? state : { done, held };
}

/** Tick a control confirmed by the room, such as a successful set. */
export function markDone(
    state: ChecklistState,
    item: ControlItem,
): ChecklistState {
    return state.done.includes(item)
        ? state
        : { ...state, done: [...state.done, item] };
}
