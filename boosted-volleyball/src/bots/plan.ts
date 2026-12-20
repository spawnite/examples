import { cosine, measureLength, sine } from "@spawnite/engine/core";
import { MathUtils, Quaternion, Vector2, Vector3 } from "three";
import { isInsideCourt, type ArenaNumbers } from "../arena/dimensions";
import { readCurveRadius } from "../arena/surface";
import { createCarState, type CarState } from "../car/car";
import { readFlatFrame } from "../car/drive";
import type { CarControls } from "../car/inputs";
import type { CarCourt } from "../car/sprung";
import type { Tuning } from "../tuning/defaults";
import {
    arriveRadius,
    clampToFlatHalf,
    driveTo,
    estimateDriveSeconds,
    holdOffCorners,
    isBackingOnto,
    recover,
} from "./driving";
import {
    createLaunchOutcome,
    launchSteps,
    weighLaunch,
    type LaunchOutcome,
} from "./flight";
import {
    createMeeting,
    findMeeting,
    meetReach,
    Sweep,
    sweepSteps,
    type Meeting,
    type MeetingCourt,
} from "./meet";
import {
    keepMoves,
    driveMove,
    jumpLead,
    moveStride,
    originStand,
    readMoves,
    readReach,
    readRestHeight,
    Technique,
    turnFlat,
    writeMoveControls,
    type KeptMove,
    type Move,
    type MoveStand,
} from "./moves";
import { readPathIndex, readPathPoint, type BallPath } from "./path";
import {
    readStepsLeft,
    runUnshared,
    sprungStepUnits,
    tickSteps,
} from "./share";

//  The plan for one touch. A bot first looks for a stand: it lays the kept
//  moves under the ball's path from spots it can drive to in time, asks the
//  room's own hit what each contact launches, weighs where each launch
//  comes down, and drives to the stand of the best. At rest there it looks
//  again from where the car really is, every move at every start, and plays
//  the best move's script, so what the car does is what the plan weighed. A
//  car still moving as the ball comes down steps a few moves from its own
//  state instead.

export { Technique };

/** What a touch is for. */
export enum Aim {
    /** Over the net wall, to come down near the aim point. */
    Over = "over",
    /** Across to the uncovered lane before the defender can get there. */
    OpenCourt = "open-court",
    /** To a teammate on this side, high enough to play. */
    Pass = "pass",
}

/** What the bot wants from this touch. */
export interface TouchGoal {
    aim: Aim;
    /** Where the ball should come down. */
    x: number;
    z: number;
    /** Where a pass that crosses the net should come down: a return is a
     *  better touch than a poor pass. */
    overX: number;
    overZ: number;
    /** The least seconds a return should stay up: the time it leaves the
     *  other side. */
    leastSeconds: number;
    /** Where the teammate a pass is for stands, or null for a lone car. */
    mate: { x: number; z: number } | null;
    /** The bot's half: -1 for -x, 1 for +x. */
    sign: -1 | 1;
    techniques: readonly Technique[];
    /** Game seconds before which the bot does not start for this ball: its
     *  reaction. */
    readySeconds: number;
    /** How far off the line the bot stands, metres along and across: its
     *  skill's error, drawn once a launch. */
    errorAlong: number;
    errorAcross: number;
    /** Net crossings this rally so far, which the hit's rally heat
     *  multiplies by: the planner adds those the path makes before each
     *  contact. */
    crossings: number;
    /** Whether a referee counts crossings now: none does in free
     *  practice, so the room's count stays. */
    isCrossingCounted: boolean;
}

/** One touch, as the car plays it: every index counts ticks from the
 *  path's sample 0. */
export interface TouchPlan {
    technique: Technique;
    move: Move;
    /** Where the move starts: at rest here, or, for a car that is not at
     *  rest, the world's own frame. */
    stand: MoveStand;
    /** Whether the move was weighed from where the car really is, so its
     *  script is ready to play, rather than from a stand to drive to. */
    isPlaced: boolean;
    /** The tick the move's script starts on. */
    startIndex: number;
    /** The tick whose move meets the ball. */
    contactIndex: number;
    launch: Vector3;
    outcome: LaunchOutcome;
    score: number;
}

/** Where a search starts from: the car as it is now. */
export interface PlanFrom {
    position: Vector3;
    car: Readonly<CarState>;
    nowSeconds: number;
}

const tickSeconds = 1 / 60;
/** Seconds a car settles on its stand, and looks again from there, before
 *  its move starts. */
const settleSeconds = 0.32;
/** How far from the ball's line the stands are tried, metres: straight
 *  under it, and off it, where the contact tips the ball that way. */
const standOffs = [0.25, 0.55, 0.85, 1.15] as const;
/** The ways round the ball a stand is tried in. */
const standWays = 8;
/** The clearance over the net wall's top a return aims for, metres: a
 *  car that stands or points a little off its plan still clears it. */
const netMargin = 1.2;
/** How close beside or behind its nose a stand takes a loop to reach,
 *  metres: about twice a slow car's turning radius. */
const loopReach = 5;
/** How far a stand keeps from the walls and the net wall, metres. */
const wallClear = 1.2;
/** The most a stand moves to keep inside the half, metres. */
const mostShift = 2;
/** A launch that stays up longer is one that drifts and is dull to wait
 *  for. */
const longSeconds = 3.4;
/** What a run takes off a stand's score: the car comes to rest a little
 *  off its stand, and a ball met on a run leaves fewer other ways to play
 *  it than one that falls right there. */
const runCost = 15;
/** What a wall or the roof met on the way down takes off a score. */
const bounceCost = 12;
/** How much worse than an attack a pass that crosses the net scores. */
const overPassCost = 45;
/** The seconds a teammate takes to see a pass and to settle under it,
 *  and the turn it is reckoned to start its run with, radians. */
const mateSeconds = 1.1;
const mateTurn = 0.8;
/** The seconds a search that has found no plan runs at most, and ends
 *  before the ball lands, so the bot still has time to chase it. */
export const idleSeconds = 0.5;
/** The ticks a moving car holds its inputs while its move is looked for:
 *  a search's whole run on a share of its own. */
// oxlint-disable-next-line engine/tick-count -- a move is a script of inputs a tick, and the room steps the car 60 times a second
export const lateTicks = 12;
/** Where a held ball's moves start on the path's count: no search's end
 *  waits for them, and the plan is moved to the tick it is played on. */
const heldStart = 100_000;

//  Scratch, written before every read.
const ball = new Vector3();
const face = new Vector3();
const side = new Vector3();
const offset = new Vector3();
const meeting: Meeting = createMeeting();
const weighed = createLaunchOutcome();

/** A search for a plan, run a share of car steps at a time: started
 *  for a bot, then continued each tick until it ends. */
export interface PlanSearch {
    run: Generator<void, void, void>;
    /** What the search reads afresh each tick it runs. */
    context: SearchContext;
    isDone: boolean;
    /** The best plan once done, or null where none touches the ball. */
    plan: TouchPlan | null;
}

/** What a search weighs against, its best so far, and the tick it is
 *  on. */
interface SearchContext extends MeetingCourt {
    goal: TouchGoal;
    /** The path's sample of the tick the search runs on. */
    index: number;
    /** The best plan so far, whose first move the search ends before:
     *  however busy the room's share leaves it, its plan is still ahead
     *  on the tick it ends. */
    best: TouchPlan | null;
    /** The sample past which a search with no plan ends. */
    deadline: number;
    isPlaced: boolean;
}

function makeContext(
    path: BallPath,
    nowIndex: number,
    goal: TouchGoal,
    tuning: Readonly<Tuning>,
    arena: Readonly<ArenaNumbers>,
    isPlaced: boolean,
): SearchContext {
    const crossings = new Int32Array(path.positions.length / 3);
    fillCrossings(
        path,
        nowIndex,
        goal.crossings,
        goal.isCrossingCounted,
        crossings,
    );
    const idle = Math.round(idleSeconds / path.tickSeconds);
    const landIndex = path.landIndex >= 0 ? path.landIndex : Infinity;
    return {
        path,
        crossings,
        sign: goal.sign,
        tuning,
        arena,
        goal: { ...goal },
        //  The first tick it runs on moves it to `nowIndex`.
        index: nowIndex - 1,
        best: null,
        deadline: isPlaced
            ? landIndex - 2
            : Math.min(nowIndex + idle, landIndex - idle),
        isPlaced,
    };
}

function startSearch(
    context: SearchContext,
    run: Generator<void, void, void>,
): PlanSearch {
    return { run, context, isDone: false, plan: null };
}

/** Runs `search` on while the tick's share of car steps lasts, under
 *  `tuning`: true once it has ended, its plan in `search.plan`. */
export function continueSearch(
    search: PlanSearch,
    tuning: Readonly<Tuning>,
): boolean {
    if (search.isDone) return true;
    const { context } = search;
    context.tuning = tuning;
    context.index++;
    const next = search.run.next();
    if (!next.done) {
        //  Its best plan's first move comes next, or with none, its time is
        //  out.
        const isDue = context.best
            ? readFirstIndex(context.best) <= context.index + 1
            : context.index + 1 >= context.deadline;
        if (!isDue) return false;
    }
    search.isDone = true;
    search.plan = context.best;
    return true;
}

/** Runs `search` to its end at once, whatever the tick's share. */
export function finishSearch(
    search: PlanSearch,
    tuning: Readonly<Tuning>,
): TouchPlan | null {
    runUnshared(() => {
        while (!continueSearch(search, tuning));
    });
    return search.plan;
}

/** Waits for a tick whose share still holds `steps`, at most a whole
 *  share. */
function* awaitShare(steps: number): Generator<void, void, void> {
    const most = Math.min(steps, tickSteps);
    while (readStepsLeft() < most) yield;
}

/** Waits until the moves for the search's tuning are kept. */
function* awaitMoves(context: SearchContext): Generator<void, void, void> {
    while (!keepMoves(context.tuning, hasRoom)) yield;
}

/** Whether the tick's share holds `units` more, or is whole. */
export function hasRoom(units: number) {
    return readStepsLeft() >= Math.min(units, tickSteps);
}

/** The most one move's weighing counts: the sweep and the launch. */
const weighSteps = launchSteps + sweepSteps;

/** The highest ball a move meets, metres. */
function readHighestBall(tuning: Readonly<Tuning>, canLift: boolean) {
    const { top, lift } = readReach(tuning);
    return (
        (canLift ? Math.max(top, lift) : top) + tuning.ballRadius + meetReach
    );
}

/** The sample at which the ball last falls through each height, a tenth of
 *  a metre apart from the floor, or -1 where it never is that high on its
 *  way down. */
function readFalls(path: BallPath, nowIndex: number, tuning: Readonly<Tuning>) {
    const highestBall = readHighestBall(tuning, true);
    const falls = new Int32Array(Math.ceil(highestBall * 10) + 1).fill(-1);
    let index = path.landIndex >= 0 ? path.landIndex : path.count - 1;
    let height = 0;
    let below = -Infinity;
    for (; index > nowIndex; index--) {
        const y = path.positions[index * 3 + 1] ?? 0;
        if (y < below) break;
        below = y;
        while (height < falls.length && height / 10 <= y)
            falls[height++] = index;
        if (height >= falls.length) break;
    }
    return falls;
}

/** The ticks of `kept` a stand is tried to meet the ball at. */
function readMeetTicks({ technique, shape }: KeptMove): readonly number[] {
    if (technique === Technique.Still) return [0];
    if (technique === Technique.Drive) return [26, 40, 56, 76];
    if (shape.flip)
        return [2, 6, 11].map(
            (since) => shape.runTicks + (shape.flip?.tick ?? 0) + since,
        );
    if (shape.holdTicks < 12) return [6, 14, 22].map((t) => shape.runTicks + t);
    return [8, 15, 23, 33].map((t) => shape.runTicks + t);
}

/** A search for the best stand `from` can drive to in time and the touch to
 *  make there. */
export function startStandSearch(
    path: BallPath,
    from: PlanFrom,
    goal: TouchGoal,
    tuning: Readonly<Tuning>,
    arena: Readonly<ArenaNumbers>,
): PlanSearch {
    const nowIndex = readPathIndex(path, from.nowSeconds);
    const context = makeContext(path, nowIndex, goal, tuning, arena, false);
    const car = createCarState(0, { bars: tuning, isSprung: true });
    copyCarState(from.car, car);
    return startSearch(
        context,
        searchStands(context, {
            car,
            position: from.position.clone(),
            nowSeconds: from.nowSeconds,
        }),
    );
}

function* searchStands(
    context: SearchContext,
    from: PlanFrom,
): Generator<void, void, void> {
    yield* awaitMoves(context);
    const { path, goal } = context;
    const falls = path.isHeld
        ? null
        : readFalls(path, context.index, context.tuning);
    readPathPoint(path, 0, ball);
    const heldY = ball.y;
    const radius = context.tuning.ballRadius;
    for (const kept of readMoves(context.tuning)) {
        if (!kept.isLead || !goal.techniques.includes(kept.technique)) continue;
        for (const tick of readMeetTicks(kept)) {
            const at = tick * moveStride;
            const centreY = kept.move.frames[at + 1] ?? 0;
            for (const off of standOffs) {
                //  The ball's centre as it meets the roof that far off the
                //  car's own.
                const past = Math.max(0, off - boxReach);
                const ballY =
                    centreY +
                    boxTop +
                    Math.sqrt(Math.max(0, radius * radius - past * past));
                let index = heldStart + tick;
                if (falls) {
                    const fall = falls[Math.round(ballY * 10)] ?? -1;
                    //  A car that drives into the ball meets it as low as
                    //  its nose reaches.
                    if (fall < 0) continue;
                    index = fall;
                } else if (heldY > ballY + 0.3 || heldY < ballY - 0.9) continue;
                const startIndex = index - tick;
                if (startIndex <= context.index + 2) continue;
                readPathPoint(path, index, ball);
                const ballX = ball.x;
                const ballZ = ball.z;
                if (ballX * goal.sign < context.tuning.ballRadius) continue;
                for (let way = 0; way < standWays; way++) {
                    const turn = (way * 2 * Math.PI) / standWays;
                    const stand = layStand(
                        context,
                        from,
                        kept.move,
                        tick,
                        ballX - cosine(turn) * off,
                        ballZ - sine(turn) * off,
                    );
                    if (!stand) continue;
                    if (
                        !path.isHeld &&
                        !canReach(from, stand, path, startIndex, goal)
                    )
                        continue;
                    yield* weighMove(
                        context,
                        kept,
                        kept.move,
                        stand,
                        startIndex,
                        0,
                    );
                }
            }
        }
    }
}

/** The strike box's top over the car's centre, and how far its roof
 *  reaches level, metres: about, for the stands to try. */
const boxTop = 0.4;
const boxReach = 0.5;

/** The stand from which `move` brings the car's centre to `x`, `z` on its
 *  tick `tick`, off by the bot's error, its nose as the drive there leaves
 *  it. Null where the half has no room for it. */
function layStand(
    { goal, arena, path }: SearchContext,
    from: PlanFrom,
    move: Move,
    tick: number,
    x: number,
    z: number,
): MoveStand | null {
    const at = tick * moveStride;
    const moveX = move.frames[at] ?? 0;
    const moveZ = move.frames[at + 2] ?? 0;
    const travels = measureLength(moveX, moveZ) > 0.5;
    let stand: MoveStand = { x, z, ...readArrivalFace(from, x, z) };
    //  A move that runs starts short of the ball, which turns the way
    //  there: twice round settles it.
    for (let round = 0; round < (travels ? 2 : 1); round++) {
        turnFlat(moveX, 0, moveZ, stand, offset);
        const standX = x - offset.x;
        const standZ = z - offset.z;
        stand = {
            x: standX,
            z: standZ,
            //  A held ball waits for a server that lines up behind it.
            ...(path.isHeld
                ? readAimFace(goal, x, z)
                : readArrivalFace(from, standX, standZ)),
        };
    }
    const spot = clampToHalf(
        stand.x + goal.errorAlong,
        stand.z + goal.errorAcross,
        goal.sign,
        arena,
    );
    return spot && { ...stand, ...spot };
}

/** The level way from the ball at `x`, `z` to where it should go: the nose
 *  of a car that runs into it. */
function readAimFace(goal: TouchGoal, x: number, z: number) {
    const toX = goal.x - x;
    const toZ = goal.z - z;
    const length = measureLength(toX, toZ);
    if (length < 3) return { faceX: -goal.sign, faceZ: 0 };
    return { faceX: toX / length, faceZ: toZ / length };
}

/** A search for the best touch from where a car at rest stands. */
export function startPlaySearch(
    path: BallPath,
    stand: MoveStand,
    goal: TouchGoal,
    tuning: Readonly<Tuning>,
    arena: Readonly<ArenaNumbers>,
    nowIndex: number,
): PlanSearch {
    const context = makeContext(path, nowIndex, goal, tuning, arena, true);
    return startSearch(context, searchPlays(context, { ...stand }));
}

function* searchPlays(
    context: SearchContext,
    stand: MoveStand,
): Generator<void, void, void> {
    yield* awaitMoves(context);
    const { path, goal } = context;
    const last = path.landIndex >= 0 ? path.landIndex : path.count - 1;
    const highestBall = readHighestBall(
        context.tuning,
        goal.techniques.includes(Technique.LiftRoll),
    );
    let low = context.index + 1;
    while (low < last && (path.positions[low * 3 + 1] ?? 0) > highestBall)
        low++;
    //  A ball that meets the car as it stands leaves no later start.
    let end = last;
    const standing = readMoves(context.tuning).find(
        ({ move }) => move.ticks === 0,
    );
    if (
        standing &&
        !path.isHeld &&
        (yield* sweep(context, standing.move, stand, low, low))
    )
        end = meeting.index;
    for (const kept of readMoves(context.tuning)) {
        if (!goal.techniques.includes(kept.technique)) continue;
        const { move } = kept;
        if (path.isHeld || move.ticks === 0) {
            const start = path.isHeld ? heldStart : context.index + 3;
            yield* weighMove(context, kept, move, stand, start, 0);
            continue;
        }
        const first = low - move.ticks;
        for (let start = first; start < end; start += 2) {
            if (start <= context.index + 2) continue;
            yield* weighMove(context, kept, move, stand, start, low);
        }
    }
    //  The ticks between the starts tried, about the best.
    const best = context.best;
    if (!best || path.isHeld || best.move.ticks === 0) return;
    for (const shift of [-1, 1]) {
        if (best.startIndex + shift >= end) continue;
        yield* weighMove(
            context,
            best,
            best.move,
            stand,
            best.startIndex + shift,
            low,
        );
    }
}

/** A search for the touch a car that is not at rest can still make. While it
 *  runs the car goes on driving to `chased`, as `driveTo` drives it, and
 *  then to one of a few spots about where the ball comes down, under it or
 *  into a jump. Each is driven on the car's own step, and the plan presses
 *  what that drive pressed. */
export function startLateSearch(
    path: BallPath,
    from: PlanFrom,
    { held, chased, misread }: LateDrive,
    goal: TouchGoal,
    court: CarCourt,
    tuning: Readonly<Tuning>,
    arena: Readonly<ArenaNumbers>,
    nowIndex: number,
): PlanSearch {
    const context = makeContext(path, nowIndex, goal, tuning, arena, true);
    const car = createCarState(0, { bars: tuning, isSprung: true });
    copyCarState(from.car, car);
    return startSearch(
        context,
        searchLate(
            context,
            {
                car,
                position: from.position.clone(),
                nowSeconds: from.nowSeconds,
            },
            {
                held: { ...held },
                chased: { x: chased.x, z: chased.z },
                misread: { x: misread.x, z: misread.z },
            },
            { surface: court.surface, side: court.side },
        ),
    );
}

/** What a car on the move drives on as a late search runs: the inputs sent
 *  before, which its next tick still runs on, the spot it drives to, and how
 *  far off it reads its own place. */
export interface LateDrive {
    held: Readonly<CarControls>;
    chased: { x: number; z: number };
    misread: { x: number; z: number };
}

function* searchLate(
    context: SearchContext,
    from: PlanFrom,
    { held, chased, misread }: LateDrive,
    court: CarCourt,
): Generator<void, void, void> {
    const { path, goal, tuning } = context;
    const startIndex = context.index;
    //  The moves' heights are read below.
    yield* awaitMoves(context);
    const falls = readFalls(path, startIndex, tuning);
    const stepped = createCarState(0, { bars: tuning, isSprung: true });
    const leadTicks = lateTicks + 1;
    for (const { x, z, index, isJump } of readLateSpots(
        goal,
        path,
        falls,
        tuning,
    )) {
        const technique = isJump ? Technique.Jump : Technique.Drive;
        if (!goal.techniques.includes(technique)) continue;
        const jumpTick = isJump ? index - jumpLead - startIndex : -1;
        if (isJump && jumpTick < leadTicks) continue;
        const ticks = index - startIndex + 6;
        yield* awaitShare(ticks * sprungStepUnits);
        if (context.index + 1 > startIndex + leadTicks) return;
        copyCarState(from.car, stepped);
        const move = driveMove(
            stepped,
            {
                ticks,
                leadTicks,
                jumpTick,
                held,
                drive: (car, tick, into) => {
                    if (!car.isGrounded) return recover(car, tuning, into);
                    //  Its own spot from the input the plan's first tick
                    //  runs on.
                    const spot = tick < leadTicks - 1 ? chased : { x, z };
                    driveTo(car, car.centre, spot, tuning, into);
                },
            },
            court,
            tuning,
            from.nowSeconds,
        );
        yield* weighMove(
            context,
            { technique },
            move,
            { ...originStand, ...misread },
            startIndex,
            startIndex + leadTicks,
        );
    }
}

/** How far off the ball's line, toward and beside its aim, a late car
 *  drives to, metres. */
const lateOffs = [
    [0.55, 0],
    [0, 0],
    [1, 0],
    [0.45, 0.45],
    [0.45, -0.45],
] as const;

/** The spots a late car drives to about the ball's fall: behind it from its
 *  aim, under it and off to either side, to stand under it or jump. */
function readLateSpots(
    goal: TouchGoal,
    path: BallPath,
    falls: Int32Array,
    tuning: Readonly<Tuning>,
) {
    //  The ball's centre where it meets the roof of a car on its wheels, and
    //  of one `jumpLead` ticks into its jump.
    const onRoof = boxTop + tuning.ballRadius;
    const floorHeight = readRestHeight(tuning) + onRoof;
    const jumpHeight = readReach(tuning).jump + onRoof;
    const spots: { x: number; z: number; index: number; isJump: boolean }[] =
        [];
    for (const [along, across] of lateOffs)
        for (const isJump of [false, true]) {
            const height = isJump ? jumpHeight : floorHeight;
            const index = falls[Math.round(height * 10)] ?? -1;
            if (index < 0) continue;
            readPathPoint(path, index, ball);
            const { faceX, faceZ } = readAimFace(goal, ball.x, ball.z);
            spots.push({
                x: ball.x - faceX * along + faceZ * across,
                z: ball.z - faceZ * along - faceX * across,
                index,
                isJump,
            });
        }
    return spots;
}

/** Sweeps `move` from `stand` on `startIndex` for the ball, over as many
 *  ticks as its share takes: true where it meets one, in `meeting`, with
 *  room in the share to weigh the launch. */
function* sweep(
    context: SearchContext,
    move: Move,
    stand: MoveStand,
    startIndex: number,
    firstIndex: number,
): Generator<void, boolean, void> {
    let from = firstIndex;
    for (;;) {
        yield* awaitShare(weighSteps);
        const end = findMeeting(
            move,
            stand,
            startIndex,
            from,
            context,
            meeting,
        );
        if (end !== Sweep.Paused) return end === Sweep.Met;
        //  Read before another bot's search writes it.
        from = meeting.index;
    }
}

/** Weighs `move` from `stand` on `startIndex` and keeps it in the context
 *  where it meets the goal better. */
function* weighMove(
    context: SearchContext,
    { technique }: { technique: Technique },
    move: Move,
    stand: MoveStand,
    startIndex: number,
    firstIndex: number,
): Generator<void, void, void> {
    //  Its first input is sent the tick before: one already due is too late,
    //  as it may be once the sweep has waited for its share.
    const isTooLate = () =>
        move.ticks > 0 && startIndex + move.leadTicks <= context.index;
    if (isTooLate()) return;
    const from = Math.max(firstIndex, context.index + 1);
    if (!(yield* sweep(context, move, stand, startIndex, from))) return;
    if (isTooLate() || meeting.index <= context.index) return;
    //  A ball caught on the way up gets no roll.
    if (
        technique === Technique.LiftRoll &&
        meeting.index - startIndex < move.shape.liftTicks
    )
        return;
    const { position, velocity } = meeting;
    weighLaunch(
        position.x,
        position.y,
        position.z,
        velocity.x,
        velocity.y,
        velocity.z,
        context.tuning,
        context.arena,
        weighed,
    );
    const score =
        scoreOutcome(weighed, context.goal) -
        (context.path.isHeld
            ? 0
            : meeting.index * tickSeconds * 0.5 +
              (context.isPlaced || move.shape.runTicks === 0 ? 0 : runCost));
    if (score === -Infinity || (context.best && score <= context.best.score))
        return;
    context.best = {
        technique,
        move,
        stand,
        isPlaced: context.isPlaced,
        startIndex: move.ticks === 0 ? meeting.index - 6 : startIndex,
        contactIndex: meeting.index,
        launch: velocity.clone(),
        outcome: { ...weighed },
        score,
    };
}

/** How well `outcome` meets `goal`: the nearer the landing to the aim the
 *  higher, less for a launch too short to reach or too long to wait for and
 *  for each wall it meets. A pass that crosses the net scores as a lesser
 *  return, and a return that stays on its own side as a poor pass. A launch
 *  into the net wall scores -Infinity, so no plan makes it: its rebound
 *  comes back at the car that sent it, a double touch. */
export function scoreOutcome(outcome: LaunchOutcome, goal: TouchGoal) {
    if (outcome.isNetted) return -Infinity;
    const isOver = outcome.landSign !== goal.sign;
    const isPass = goal.aim === Aim.Pass;
    const isReturn = isPass && isOver;
    const miss = measureLength(
        outcome.landX - (isReturn ? goal.overX : goal.x),
        outcome.landZ - (isReturn ? goal.overZ : goal.z),
    );
    const shared =
        100 -
        miss -
        bounceCost * outcome.bounces -
        10 * Math.max(0, outcome.landSeconds - longSeconds);
    if (isOver) {
        //  A launch over the net wall by less than its margin is one a small
        //  error nets: weighed down so the bot prefers a safer arc.
        const tight = Math.max(0, netMargin - outcome.clearance);
        const short = isPass
            ? 0
            : Math.max(0, goal.leastSeconds - outcome.landSeconds);
        //  A lone defender can recover about 14 metres for every extra
        //  second the ball hangs over the open lane.
        const recovery =
            goal.aim === Aim.OpenCourt
                ? 14 * Math.max(0, outcome.landSeconds - goal.leastSeconds)
                : 0;
        return (
            shared -
            tight * 30 -
            short * 25 -
            recovery -
            (isPass ? overPassCost : 0)
        );
    }
    if (!isPass) return shared - 250;
    if (!goal.mate) return shared;
    //  A pass its teammate has no time to reach is no pass.
    const run = measureLength(
        outcome.landX - goal.mate.x,
        outcome.landZ - goal.mate.z,
    );
    const needed = mateSeconds + estimateDriveSeconds(run, { turn: mateTurn });
    return shared - 60 * Math.max(0, needed - outcome.landSeconds);
}

/** The tick of the plan's first own input: past what a moving car holds
 *  while its move is looked for. */
export function readFirstIndex({ startIndex, move }: TouchPlan) {
    return startIndex + move.leadTicks;
}

/** Moves a held ball's plan to start on sample `startIndex`. */
export function placeHeldPlan(plan: TouchPlan, startIndex: number) {
    plan.contactIndex += startIndex - plan.startIndex;
    plan.startIndex = startIndex;
}

/** Writes the inputs the plan presses on the tick of the ball's sample
 *  `index`. */
export function writePlanControls(
    plan: TouchPlan,
    index: number,
    into: CarControls,
) {
    writeMoveControls(plan.move, index - plan.startIndex, into);
}

/** Whether a car can drive from `from` to `stand` and settle there before
 *  sample `startIndex`. */
function canReach(
    from: PlanFrom,
    stand: MoveStand,
    path: BallPath,
    startIndex: number,
    goal: TouchGoal,
) {
    readFlatFrame(from.car.rotation, face, side);
    const startSeconds = Math.max(from.nowSeconds, goal.readySeconds);
    const readyBy =
        path.startSeconds + startIndex * tickSeconds - settleSeconds;
    const toX = stand.x - from.position.x;
    const toZ = stand.z - from.position.z;
    const distance = measureLength(toX, toZ);
    //  The turn before the run: none backing up, else the angle off the
    //  nose, read from its cosine.
    const ahead = distance > 0 ? (toX * face.x + toZ * face.z) / distance : 1;
    if (isBackingOnto(ahead * distance, distance))
        return (
            startSeconds +
                estimateDriveSeconds(distance, { isBacking: true }) <=
            readyBy
        );
    //  A stand close beside or behind the nose that it does not back onto
    //  takes a loop round: unreachable in a plan's time.
    if (distance > arriveRadius && distance < loopReach && ahead < 0.75)
        return false;
    const turn = (1 - ahead) * 1.6;
    return startSeconds + estimateDriveSeconds(distance, { turn }) <= readyBy;
}

/** The way a car's nose points once it has driven from `from` to `x`,
 *  `z` and stopped: along the way there, or as it points now where it
 *  backs up to a stand behind it or is already there. */
function readArrivalFace(from: PlanFrom, x: number, z: number) {
    readFlatFrame(from.car.rotation, face, side);
    const toX = x - from.position.x;
    const toZ = z - from.position.z;
    const distance = measureLength(toX, toZ);
    const ahead = toX * face.x + toZ * face.z;
    if (distance < 1 || isBackingOnto(ahead, distance))
        return { faceX: face.x, faceZ: face.z };
    return { faceX: toX / distance, faceZ: toZ / distance };
}

/** The spot at `x`, `z` held on the bot's half, clear of the walls by
 *  `wallClear`, or null where that moves it more than `mostShift`: a
 *  ball near a wall or a corner leaves no room behind it, and a stand a
 *  little further in may still meet it. */
export function clampToHalf(
    x: number,
    z: number,
    sign: -1 | 1,
    arena: Readonly<ArenaNumbers>,
) {
    //  The flat floor ends the curve's radius in from each wall, which a
    //  stand keeps off as well, and may move that much further.
    const curve = readCurveRadius(arena);
    const clear = wallClear + curve;
    const across = MathUtils.clamp(
        x * sign,
        wallClear,
        arena.length / 2 - clear,
    );
    const sideZ = arena.width / 2 - clear;
    //  The court is convex, so a straight run between two stands inside
    //  it stays inside.
    const { x: heldX, z: heldZ } =
        curve > 0
            ? clampToFlatHalf(x, z, sign, wallClear, arena)
            : holdOffCorners(
                  across * sign,
                  MathUtils.clamp(z, -sideZ, sideZ),
                  clear,
                  arena,
              );
    if (measureLength(heldX - x, heldZ - z) > mostShift + curve) return null;
    if (!isInsideCourt(arena, heldX, heldZ, wallClear - 1e-6)) return null;
    return { x: heldX, z: heldZ };
}

/** Copies every field of `from` into `into`, the vectors by value. */
export function copyCarState(from: Readonly<CarState>, into: CarState) {
    const target = into as unknown as Record<string, unknown>;
    for (const [key, value] of Object.entries(from)) {
        const held = target[key];
        if (held instanceof Vector3 || held instanceof Quaternion)
            held.copy(value as Vector3 & Quaternion);
        else if (held instanceof Vector2) held.copy(value as Vector2);
        else target[key] = value;
    }
}

/** Counts the net crossings by each sample from `nowIndex` on, `base`
 *  already made, into `into`: a ball still over the other half,
 *  or one that crosses and comes back, crosses before a contact. Only
 *  where `isCounted`, as a referee counts them, with the centreline on
 *  blue's side as the referee reads it. */
function fillCrossings(
    path: BallPath,
    nowIndex: number,
    base: number,
    isCounted: boolean,
    into: Int32Array,
) {
    let count = base;
    let side = (path.positions[nowIndex * 3] ?? 0) < 0 ? -1 : 1;
    for (let index = 0; index < path.count; index++) {
        if (isCounted && index > nowIndex) {
            const now = (path.positions[index * 3] ?? 0) < 0 ? -1 : 1;
            if (now !== side) count++;
            side = now;
        }
        into[index] = count;
    }
}
