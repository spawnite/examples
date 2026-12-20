// oxlint-disable engine/tick-count -- a move is a script of inputs a tick, and the room steps the car 60 times a second
import { MathUtils, Quaternion, Vector3 } from "three";
import { readArenaNumbers } from "../arena/dimensions";
import { buildArenaSurface } from "../arena/surface";
import { readRollWorldDirection } from "../car/air";
import { createCarState, type CarState } from "../car/car";
import {
    pitchWithThrottle,
    restingControls,
    type CarControls,
} from "../car/inputs";
import { readRest, stepSprungCar, type CarCourt } from "../car/sprung";
import { Side } from "../rules/sides";
import {
    tuningEntries,
    TuningGroup,
    type Tuning,
    type TuningKey,
} from "../tuning/defaults";
import { spendSteps, sprungStepUnits } from "./share";

//  The moves a bot meets the ball with: each a script of inputs from rest on
//  the flat floor, stepped once on the car's own step and kept. The step is
//  the same at any spot and heading, so a kept move laid down anywhere is
//  the car's real motion there, and a plan reads hundreds of them in the
//  time a few steps take.

/** A press of jump in the air with a direction held. */
export interface MoveFlip {
    /** Ticks after the jump's press. */
    tick: number;
    /** Right and forward in the car's own frame, each -1 to 1. */
    steer: number;
    throttle: number;
}

/** A script of inputs from rest. */
export interface MoveShape {
    /** Ticks of the run before the jump, or the whole move for none. */
    runTicks: number;
    /** The run's throttle and steering, each -1 to 1. */
    throttle: number;
    steer: number;
    isBoosted: boolean;
    /** Ticks the jump is held, 0 for no jump. */
    holdTicks: number;
    /** Ticks of lift from the jump. */
    liftTicks: number;
    /** The tilt held in the air from the jump on, for `tiltTicks`: the
     *  pitch, nose down above 0, and the side the air roll tips to. */
    pitch: number;
    roll: number;
    tiltTicks: number;
    flip: MoveFlip | null;
}

/** A move as the car makes it: its pose and its speeds after each tick,
 *  from rest at the origin with its nose along -z. */
export interface Move {
    shape: MoveShape;
    /** What the car presses on each tick, for a move found by driving it,
     *  or null for one its shape says. */
    script: readonly Readonly<CarControls>[] | null;
    /** The ticks at its start the car drives as it did before, while the
     *  move is looked for. */
    leadTicks: number;
    /** The ticks kept. */
    ticks: number;
    /** `moveStride` numbers for the pose before the first tick and after
     *  each: the centre's x, y and z, the attitude's x, y, z and w, the
     *  velocity's and the world spin's x, y and z. Then the flip the car is
     *  in: its age as the tick before the pose started, seconds, or -1 for
     *  none, and its world direction's x, y and z. */
    frames: Float64Array;
}

/** The numbers a frame holds. */
export const moveStride = 17;
const flipAt = 13;
/** The ticks a jump's move runs past its press: down to the floor from a
 *  full jump, with room for the flip. */
const airTicks = 62;

/** A move of `part` and nothing else. */
export function shapeMove(part: Partial<MoveShape>): MoveShape {
    return {
        runTicks: 0,
        throttle: 0,
        steer: 0,
        isBoosted: false,
        holdTicks: 0,
        liftTicks: 0,
        pitch: 0,
        roll: 0,
        tiltTicks: 0,
        flip: null,
        ...part,
    };
}

/** Writes into `into` what `move` presses on its tick `tick`, from 0. */
export function writeMoveControls(
    { shape, script }: Pick<Move, "shape" | "script">,
    tick: number,
    into: CarControls,
) {
    Object.assign(into, restingControls);
    if (tick < 0) return into;
    if (script) return Object.assign(into, script[tick]);
    const { runTicks, holdTicks, ...held } = shape;
    if (tick < runTicks) {
        into.throttle = held.throttle;
        into.steer = held.steer;
        into.boost = held.isBoosted;
        return pitchWithThrottle(into);
    }
    if (holdTicks === 0) return into;
    const since = tick - runTicks;
    into.jump = since < holdTicks;
    into.lift = since < held.liftTicks;
    if (held.flip && since >= held.flip.tick) {
        //  Let go a tick after the press: the torque runs on alone.
        if (since > held.flip.tick) return into;
        into.jump = true;
        into.throttle = held.flip.throttle;
        into.steer = held.flip.steer;
        return pitchWithThrottle(into);
    }
    if (since >= 1 && since <= held.tiltTicks) {
        into.throttle = held.pitch;
        into.steer = held.roll;
        into.slide = held.roll !== 0;
    }
    return pitchWithThrottle(into);
}

/** The numbers a car's motion reads: a move is kept for one set of them. */
const motionKeys = (Object.keys(tuningEntries) as TuningKey[]).filter((key) =>
    [
        TuningGroup.Car,
        TuningGroup.Body,
        TuningGroup.Air,
        TuningGroup.Boosters,
    ].includes(tuningEntries[key].group),
);
const keys = new WeakMap<Readonly<Tuning>, string>();

/** What tells two tunings' moves apart. */
function readMovesKey(tuning: Readonly<Tuning>) {
    let key = keys.get(tuning);
    if (key === undefined) {
        key = motionKeys.map((each) => tuning[each]).join();
        keys.set(tuning, key);
    }
    return key;
}

/** The ticks `shape` is kept for. */
function readMoveTicks(shape: MoveShape) {
    return shape.runTicks + (shape.holdTicks > 0 ? airTicks : 0);
}

const controls: CarControls = { ...restingControls };
const spin = new Vector3();
const flipWay = new Vector3();

/** Steps `shape` from rest on a flat floor without end. */
export function recordMove(shape: MoveShape, tuning: Readonly<Tuning>): Move {
    const rest = readRest(tuning);
    const car = createCarState(0, {
        bars: tuning,
        at: new Vector3(0, rest.height, 0),
        isSprung: true,
    });
    car.rotation.copy(rest.attitude);
    car.centre.x = openSpot;
    const ticks = readMoveTicks(shape);
    const write = { shape, script: null };
    const frames = stepFrames(
        car,
        ticks,
        (tick) => writeMoveControls(write, tick, controls),
        readOpenCourt(tuning),
        tuning,
        0,
    );
    for (let at = 0; at < frames.length; at += moveStride)
        frames[at] = (frames[at] ?? 0) - openSpot;
    return { ...write, leadTicks: 0, ticks, frames };
}

/** Steps `car` itself as a bot drives it, on `court`, and keeps its motion
 *  where it is: the move of a car that is not at rest, laid on
 *  `originStand`. The first tick runs on `held`, sent before, and each later
 *  one on what `drive` wrote from the car a tick earlier, as the room's
 *  input arrives. From `jumpTick` on, -1 for never, it jumps and presses
 *  nothing else. */
export function driveMove(
    car: CarState,
    {
        ticks,
        leadTicks,
        jumpTick,
        held,
        drive,
    }: {
        ticks: number;
        leadTicks: number;
        jumpTick: number;
        held: Readonly<CarControls>;
        drive: (car: CarState, tick: number, into: CarControls) => void;
    },
    court: CarCourt,
    tuning: Readonly<Tuning>,
    nowSeconds: number,
): Move {
    const script: CarControls[] = [{ ...held }];
    const holdTicks = jumpTick < 0 ? 0 : fullHold;
    const frames = stepFrames(
        car,
        ticks,
        (tick) => {
            const next = { ...restingControls };
            const nextTick = tick + 1;
            if (jumpTick < 0 || nextTick < jumpTick) drive(car, tick, next);
            else next.jump = nextTick < jumpTick + holdTicks;
            script.push(pitchWithThrottle(next));
            return Object.assign(controls, script[tick]);
        },
        court,
        tuning,
        nowSeconds,
    );
    return {
        shape: shapeMove({
            runTicks: jumpTick < 0 ? ticks : jumpTick,
            holdTicks,
        }),
        script,
        leadTicks,
        ticks,
        frames,
    };
}

/** The ticks a full jump is held. */
const fullHold = 12;

function stepFrames(
    car: CarState,
    ticks: number,
    press: (tick: number) => CarControls,
    court: CarCourt,
    tuning: Readonly<Tuning>,
    nowSeconds: number,
) {
    spendSteps(ticks * sprungStepUnits);
    const frames = new Float64Array((ticks + 1) * moveStride);
    keepFrame(car, frames, 0, nowSeconds);
    for (let tick = 0; tick < ticks; tick++) {
        const seconds = nowSeconds + tick / 60;
        stepSprungCar(car, press(tick), court, tuning, seconds, 1 / 60);
        keepFrame(car, frames, tick + 1, seconds);
    }
    return frames;
}

/** Keeps the car after a tick that started at `seconds`. */
function keepFrame(
    car: CarState,
    frames: Float64Array,
    frame: number,
    seconds: number,
) {
    spin.copy(car.angularVelocity).applyQuaternion(car.rotation);
    //  A press the car took as a second jump, or refused, is no flip.
    const isFlip = readRollWorldDirection(car, flipWay).lengthSq() > 1e-6;
    frames.set(
        [
            car.centre.x,
            car.centre.y,
            car.centre.z,
            car.rotation.x,
            car.rotation.y,
            car.rotation.z,
            car.rotation.w,
            car.velocity.x,
            car.velocity.y,
            car.velocity.z,
            spin.x,
            spin.y,
            spin.z,
            isFlip ? Math.max(0, seconds - car.rollStartSeconds) : -1,
            flipWay.x,
            flipWay.y,
            flipWay.z,
        ],
        frame * moveStride,
    );
}

/** Where a move is stepped: far from the net wall and every other wall. */
const openSpot = -200;
let openCourt: { key: string; court: CarCourt } | null = null;

/** A flat floor with every wall out of a move's reach. */
function readOpenCourt(tuning: Readonly<Tuning>): CarCourt {
    const key = readMovesKey(tuning);
    if (openCourt?.key === key) return openCourt.court;
    const court = {
        surface: buildArenaSurface({
            ...readArenaNumbers(tuning),
            length: 800,
            width: 400,
            cornerCut: 0,
            curveRadius: 0,
        }),
        side: Side.Orange,
    };
    openCourt = { key, court };
    return court;
}

/** A pose and its speeds, as a move laid on a stand gives them. */
export interface MoveFrame {
    centre: Vector3;
    rotation: Quaternion;
    velocity: Vector3;
    /** Radians a second about the world's axes. */
    spin: Vector3;
}

export function createMoveFrame(): MoveFrame {
    return {
        centre: new Vector3(),
        rotation: new Quaternion(),
        velocity: new Vector3(),
        spin: new Vector3(),
    };
}

/** Where a move starts: at rest at `x`, `z` with the nose level along
 *  `faceX`, `faceZ`, 1 long. */
export interface MoveStand {
    x: number;
    z: number;
    faceX: number;
    faceZ: number;
}

/** The half turn about +y that takes -z onto `stand`'s facing. */
const turned = { y: 0, w: 1 };
function readStandTurn({ faceX, faceZ }: MoveStand) {
    //  cos(yaw) = -faceZ and sin(yaw) = -faceX, halved without a sine.
    const cosine = MathUtils.clamp(-faceZ, -1, 1);
    turned.w = Math.sqrt((1 + cosine) / 2);
    turned.y = Math.sqrt((1 - cosine) / 2) * (faceX > 0 ? -1 : 1);
    return turned;
}

/** Writes into `into` the car after `frame` ticks of `move` from
 *  `stand`. */
export function readMoveFrame(
    move: Move,
    frame: number,
    stand: MoveStand,
    into: MoveFrame,
): MoveFrame {
    const { frames } = move;
    const at = Math.min(frame, move.ticks) * moveStride;
    const read = (index: number) => frames[at + index] ?? 0;
    turnFlat(read(0), read(1), read(2), stand, into.centre);
    into.centre.x += stand.x;
    into.centre.z += stand.z;
    turnFlat(read(7), read(8), read(9), stand, into.velocity);
    turnFlat(read(10), read(11), read(12), stand, into.spin);
    const { y, w } = readStandTurn(stand);
    const qx = read(3);
    const qy = read(4);
    const qz = read(5);
    const qw = read(6);
    into.rotation.set(
        w * qx + y * qz,
        w * qy + y * qw,
        w * qz - y * qx,
        w * qw - y * qy,
    );
    return into;
}

const flip = { ageAtStartSeconds: 0, direction: new Vector3() };

/** The flip the car is in on tick `tick` of `move` from `stand`, as the room
 *  hands one to the hit, or null. Written over by the next read. */
export function readMoveFlip(
    { frames }: Move,
    tick: number,
    stand: MoveStand,
): Readonly<typeof flip> | null {
    const at = (tick + 1) * moveStride + flipAt;
    const age = frames[at] ?? -1;
    if (age < 0) return null;
    flip.ageAtStartSeconds = age;
    turnFlat(
        frames[at + 1] ?? 0,
        frames[at + 2] ?? 0,
        frames[at + 3] ?? 0,
        stand,
        flip.direction,
    );
    return flip;
}

/** The centre's height of a sprung car at rest, for each tuning. */
const restHeights = new WeakMap<Readonly<Tuning>, number>();

/** How high the centre of a car at rest on the flat floor is under
 *  `tuning`, metres. */
export function readRestHeight(tuning: Readonly<Tuning>) {
    let height = restHeights.get(tuning);
    if (height === undefined) {
        height = readRest(tuning).height;
        restHeights.set(tuning, height);
    }
    return height;
}

/** Turns `x`, `y`, `z` from a move's own frame onto `stand`'s facing. */
export function turnFlat(
    x: number,
    y: number,
    z: number,
    { faceX, faceZ }: MoveStand,
    into: Vector3,
) {
    //  -z goes to the facing and +x to its right.
    return into.set(-x * faceZ - z * faceX, y, x * faceX - z * faceZ);
}

/** How a move meets the ball, which a bot's skill allows or not. */
export enum Technique {
    /** Stands under the ball and lets it fall onto the car. */
    Still = "still",
    /** Drives into the ball, wheels on the floor. */
    Drive = "drive",
    /** Jumps into the ball, from rest or from a run. */
    Jump = "jump",
    /** Jumps, then flips into the ball. */
    Flip = "flip",
    /** Lifts through the jump and rolls forward into a high ball. */
    LiftRoll = "lift-roll",
}

/** A move of the library, and whether a bot looks for a stand by it: the
 *  rest are tried once it stands there. */
interface LibraryMove {
    technique: Technique;
    shape: MoveShape;
    isLead: boolean;
}

/** Every move a bot tries, the plainest first. */
function makeLibrary(): LibraryMove[] {
    const library: LibraryMove[] = [];
    const add = (
        technique: Technique,
        part: Partial<MoveShape>,
        isLead = false,
    ) => library.push({ technique, shape: shapeMove(part), isLead });
    const { Still, Drive, Jump, Flip } = Technique;
    const full = { holdTicks: fullHold };
    add(Still, {}, true);
    add(Jump, full, true);
    add(Jump, { holdTicks: 5 }, true);
    for (const holdTicks of [2, 3, 8]) add(Jump, { holdTicks });
    add(Drive, { runTicks: 90, throttle: 1 }, true);
    add(Drive, { runTicks: 90, throttle: 1, isBoosted: true }, true);
    for (const way of [-1, 1]) {
        add(Jump, { ...full, pitch: way, tiltTicks: 8 }, true);
        add(Jump, { ...full, pitch: way, tiltTicks: 4 });
        add(Jump, { ...full, pitch: way, tiltTicks: 14 });
        add(Jump, { holdTicks: 5, pitch: way, tiltTicks: 8 });
        add(Jump, { ...full, roll: way, tiltTicks: 8 }, true);
        add(Jump, { ...full, roll: way, tiltTicks: 4 });
        add(Jump, { ...full, roll: way, tiltTicks: 14 });
        add(Jump, { holdTicks: 5, roll: way, tiltTicks: 6 });
        add(Drive, { runTicks: 70, throttle: 1, steer: way * 0.4 });
    }
    for (const runTicks of [8, 16, 26, 38])
        for (const steer of [0, -0.7, 0.7])
            add(
                Jump,
                { ...full, runTicks, throttle: 1, steer },
                steer === 0 && runTicks > 20,
            );
    //  A serve's longer runs.
    for (const runTicks of [46, 52])
        for (const steer of [0, -0.2, 0.2])
            add(Jump, { ...full, runTicks, throttle: 1, steer }, steer === 0);
    //  Round to a ball beside the car, and back to one behind it.
    for (const runTicks of [30, 42, 54])
        for (const steer of [-1, 1])
            add(Jump, { ...full, runTicks, throttle: 1, steer });
    for (const runTicks of [12, 22, 34])
        for (const steer of [0, -0.8, 0.8])
            add(Jump, { ...full, runTicks, throttle: -1, steer });
    for (const tick of [13, 22])
        for (const [steer, throttle] of [
            [0, 1],
            [0, -1],
            [1, 0],
            [-1, 0],
        ] as const)
            add(
                Flip,
                {
                    holdTicks: Math.min(12, tick - 2),
                    flip: { tick, steer, throttle },
                },
                tick === 13,
            );
    add(Flip, {
        runTicks: 26,
        throttle: 1,
        holdTicks: 10,
        flip: { tick: 13, steer: 0, throttle: 1 },
    });
    for (const tick of [35, 50])
        add(
            Technique.LiftRoll,
            {
                ...full,
                liftTicks: tick,
                flip: { tick, steer: 0, throttle: 1 },
            },
            true,
        );
    return library;
}

const library = makeLibrary();

/** A library move as kept for a tuning. */
export interface KeptMove extends LibraryMove {
    move: Move;
}

/** The library as kept for each set of the numbers a car's motion reads,
 *  the latest last. */
const libraries = new Map<string, KeptMove[]>();
/** The tunings kept: a tuning session lets the old ones go. */
const librariesMost = 4;

/** Keeps the library's next moves for `tuning` while `hasRoom` says the
 *  tick's share holds one more: true once it is whole. */
export function keepMoves(
    tuning: Readonly<Tuning>,
    hasRoom: (units: number) => boolean,
): boolean {
    const key = readMovesKey(tuning);
    let kept = libraries.get(key);
    if (!kept) {
        kept = [];
        libraries.set(key, kept);
        for (const oldest of libraries.keys()) {
            if (libraries.size <= librariesMost) break;
            libraries.delete(oldest);
        }
    }
    while (kept.length < library.length) {
        const next = library[kept.length];
        if (!next || !hasRoom(readMoveTicks(next.shape) * sprungStepUnits))
            return false;
        kept.push({ ...next, move: recordMove(next.shape, tuning) });
    }
    return true;
}

/** How high the moves kept for `tuning` bring the car's centre, metres: at
 *  the top with and without lift, and `jumpLead` ticks into a full jump. */
export function readReach(tuning: Readonly<Tuning>) {
    let reach = reaches.get(tuning);
    if (!reach) {
        reach = { top: 0, lift: 0, jump: 0 };
        for (const { shape, move } of readMoves(tuning)) {
            const key = shape.liftTicks ? "lift" : "top";
            for (let at = 1; at < move.frames.length; at += moveStride)
                reach[key] = Math.max(reach[key], move.frames[at] ?? 0);
            if (shape.holdTicks === fullHold && shape.runTicks === 0)
                reach.jump ||= move.frames[jumpLead * moveStride + 1] ?? 0;
        }
        //  Read before they are all kept, it is read again.
        if (readMoves(tuning).length === library.length)
            reaches.set(tuning, reach);
    }
    return reach;
}

const reaches = new WeakMap<
    Readonly<Tuning>,
    { top: number; lift: number; jump: number }
>();
/** The ticks into a full jump at which a car on the move meets the ball. */
export const jumpLead = 16;

/** The library for `tuning`, as far as it is kept. */
export function readMoves(tuning: Readonly<Tuning>): readonly KeptMove[] {
    return libraries.get(readMovesKey(tuning)) ?? [];
}

/** The stand a move stepped where the car is lies on: its frames are the
 *  world's already. */
export const originStand: Readonly<MoveStand> = Object.freeze({
    x: 0,
    z: 0,
    faceX: 0,
    faceZ: -1,
});
