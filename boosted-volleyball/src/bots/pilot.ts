import { cosine, measureLength, sine } from "@spawnite/engine/core";
import { MathUtils, Vector3, type Vector3Like } from "three";
import { RallyPhase } from "../ball/ball";
import { isInsideCourt, type ArenaNumbers } from "../arena/dimensions";
import { readCurveRadius } from "../arena/surface";
import { createCarState, JumpPhase, noRoll, type CarState } from "../car/car";
import { isRollReady } from "../car/air";
import { readFlatFrame } from "../car/drive";
import {
    pitchWithThrottle,
    restingControls,
    type CarControls,
} from "../car/inputs";
import { stepSprungCar, type CarCourt } from "../car/sprung";
import type { Tuning } from "../tuning/defaults";
import type { CourtCar, CourtRead } from "./court";
import type { BotDecision, BotDraws } from "./decide";
import {
    abeamRadius,
    clampToFlatHalf,
    driveTo,
    isArrived,
    holdOffCorners,
    readSteerToward,
    recover,
    rollToward,
    stop,
    type DriveGoal,
} from "./driving";
import { readRestHeight } from "./moves";
import {
    type Aim,
    continueSearch,
    copyCarState,
    placeHeldPlan,
    readFirstIndex,
    startLateSearch,
    startPlaySearch,
    startStandSearch,
    writePlanControls,
    type PlanSearch,
    type TouchGoal,
    type TouchPlan,
} from "./plan";
import { readPathPoint, type BallPath } from "./path";
import { readStepsLeft, spendSteps, sprungStepUnits } from "./share";
import type { BotSkill } from "./skill";
import type { SetStand } from "./setter";

//  One bot's hands: it turns the tick's decision into the inputs for the
//  next tick. A touch is planned once its launch is seen, after the bot's
//  reaction, driven to, planned again from where the car really stands,
//  then played tick by tick as the plan's script.

/** How near its stand a car at rest looks for its touch, metres, and the
 *  ticks before the stand's move from which it looks wherever it stopped. */
const playReach = abeamRadius;
// oxlint-disable-next-line engine/tick-count -- a plan counts its moves in the path's ticks, 60 a second
const playTicks = 25;
/** How far behind its held ball a server looks for its run, metres. */
const serveReach = 9;
/** Under these a car counts as at rest, m/s and rad/s. */
const restSpeed = 0.06;
const restSpin = 0.06;
/** A touch from the stand that scores under this is worth another stand. */
const poorScore = 30;
/** A stand that scores under this is weighed against a touch from here. */
const fairScore = 65;
/** The stands a bot drives to for one ball, at most. */
const standsMost = 2;
/** The ticks before the ball comes down that another stand needs. */
// oxlint-disable-next-line engine/tick-count -- a plan counts its moves in the path's ticks, 60 a second
const standAgainTicks = 75;
/** The ticks before the ball comes down from which a car still driving
 *  looks for a touch as it moves, where its stand is farther than this,
 *  metres: a nearer one it still reaches. */
const lateWindow = 60;
const lateReach = 2;

/** What a bot's running search is for. */
enum SearchKind {
    /** The stand to drive to. */
    Stand,
    /** The touch from where the car stands at rest. */
    Play,
    /** The touch from where it waits, where no stand in reach is good. */
    Here,
    /** The touch of a car still moving as the ball comes down. */
    Late,
}

/** What a bot carries between ticks. */
export interface BotMind {
    /** The version of the ball's path the bot last saw, so a new one
     *  starts a new plan. */
    launchKey: number;
    /** Game seconds the bot reacts to the launch by. */
    readySeconds: number;
    errorAlong: number;
    errorAcross: number;
    /** How far off it reads its own place as it times the touch, metres. */
    touchErrorX: number;
    touchErrorZ: number;
    draws: BotDraws;
    plan: TouchPlan | null;
    /** The stands looked for on this path. */
    standsTried: number;
    /** Whether the bot looked for its touch from its stand. */
    hasLooked: boolean;
    /** Whether it looked for one on the move. */
    isLate: boolean;
    /** What the car pressed last, which its next tick still runs on. */
    held: CarControls;
    /** The first sample's game seconds of the path the plan was made on, the
     *  tuning it was made under and what it is for. */
    pathStartSeconds: number;
    tuning: Readonly<Tuning> | null;
    purpose: TouchPurpose | null;
    /** The search under way, which runs over a few ticks, and what for. */
    search: PlanSearch | null;
    searchKind: SearchKind;
    /** Where the bot stands to set this launch, or null where it sets
     *  with a touch. */
    setStand: SetStand | null;
    /** The game seconds from which this launch's set stand may be read:
     *  again a moment after a read that found none, as the bot closes on
     *  the ball, and never after one that found one. */
    setReadAtSeconds: number;
    /** Whether the bot pressed the set on this launch. */
    hasPressedSet: boolean;
}

/** What a touch is for, as far as a plan for one does not serve another. */
type TouchPurpose = `${Aim} ${"alone" | "with a mate"}`;

function readPurpose(
    decision: Extract<BotDecision, { kind: "touch" }>,
): TouchPurpose {
    return `${decision.aim} ${decision.mate ? "with a mate" : "alone"}`;
}

/** A fresh mind. */
export function createMind(): BotMind {
    return {
        launchKey: -1,
        readySeconds: 0,
        errorAlong: 0,
        errorAcross: 0,
        touchErrorX: 0,
        touchErrorZ: 0,
        draws: { aimX: 0.5, aimZ: 0.5, set: 1 },
        plan: null,
        standsTried: 0,
        hasLooked: false,
        isLate: false,
        held: { ...restingControls },
        pathStartSeconds: -1,
        tuning: null,
        purpose: null,
        search: null,
        searchKind: SearchKind.Stand,
        setStand: null,
        setReadAtSeconds: -Infinity,
        hasPressedSet: false,
    };
}

/** Starts a new launch's mind: the reaction, and the error and aim drawn
 *  once from `draw`, which answers from 0 to 1. The set's draw is taken
 *  only where `isSetDrawn`: the partner sets every second touch and reads
 *  none, so its draws stay as they were before the pair set. */
export function startLaunch(
    mind: BotMind,
    key: number,
    nowSeconds: number,
    skill: BotSkill,
    { draw, isSetDrawn }: { draw: () => number; isSetDrawn: boolean },
) {
    mind.launchKey = key;
    mind.readySeconds = nowSeconds + skill.reactionSeconds;
    const off = skill.standError * Math.sqrt(draw());
    const angle = draw() * 2 * Math.PI;
    mind.errorAlong = off * cosine(angle);
    mind.errorAcross = off * sine(angle);
    const misread = skill.touchError * Math.sqrt(draw());
    const way = draw() * 2 * Math.PI;
    mind.touchErrorX = misread * cosine(way);
    mind.touchErrorZ = misread * sine(way);
    mind.draws = {
        aimX: draw(),
        aimZ: draw(),
        set: isSetDrawn ? draw() : 1,
    };
    forgetPlan(mind);
    mind.setStand = null;
    mind.setReadAtSeconds = -Infinity;
    mind.hasPressedSet = false;
}

/** Drops what `mind` looked up that no longer holds on this tick, its touch
 *  and its set's stand alike, so it looks again: before either is read. A
 *  set already pressed and a touch under way are played out. */
export function dropStale(
    mind: BotMind,
    decision: BotDecision,
    { path, nowIndex }: Pick<CourtRead, "path" | "nowIndex">,
    tuning: Readonly<Tuning>,
) {
    if (!path) return;
    //  A plan counts its ticks on the path it was made on, so a path read
    //  again, from a rebuilt flight, makes it stale, and a spent search may
    //  find a touch on it. So does a number it was weighed under.
    if (mind.pathStartSeconds !== path.startSeconds || mind.tuning !== tuning) {
        mind.pathStartSeconds = path.startSeconds;
        mind.tuning = tuning;
        forgetPlan(mind);
        if (!mind.hasPressedSet) {
            mind.setStand = null;
            mind.setReadAtSeconds = -Infinity;
        }
    }
    if (decision.kind !== "touch") return;
    //  A dig whose teammate left is planned again until its first input is
    //  sent.
    const purpose = readPurpose(decision);
    const isUnderWay =
        !path.isHeld &&
        mind.plan?.isPlaced &&
        nowIndex >= readFirstIndex(mind.plan);
    if (mind.purpose === purpose || isUnderWay) return;
    mind.purpose = purpose;
    forgetPlan(mind);
}

/** Drops the plan and every search for it, so the next tick plans
 *  afresh. */
function forgetPlan(mind: BotMind) {
    mind.plan = null;
    mind.search = null;
    mind.standsTried = 0;
    mind.hasLooked = false;
    mind.isLate = false;
}

//  Scratch, written before every read.
const forward = new Vector3();
const right = new Vector3();
const point = new Vector3();

/** Writes into `into` what `me`'s car presses next tick for `decision`. */
export function pilotBot(
    mind: BotMind,
    decision: BotDecision,
    read: CourtRead,
    me: CourtCar,
    car: CarState,
    position: Vector3,
    tuning: Readonly<Tuning>,
    arena: Readonly<ArenaNumbers>,
    court: CarCourt,
    into: CarControls,
) {
    steerBot(
        mind,
        decision,
        read,
        me,
        car,
        position,
        tuning,
        arena,
        court,
        into,
    );
    Object.assign(mind.held, pitchWithThrottle(into));
}

function steerBot(
    mind: BotMind,
    decision: BotDecision,
    read: CourtRead,
    me: CourtCar,
    car: CarState,
    position: Vector3,
    tuning: Readonly<Tuning>,
    arena: Readonly<ArenaNumbers>,
    court: CarCourt,
    into: CarControls,
) {
    Object.assign(into, restingControls);
    if (decision.kind === "wait") {
        forgetPlan(mind);
        const spot: DriveGoal = decision.keepClear
            ? readClearSpot(
                  read,
                  position,
                  car,
                  me.sign,
                  arena,
                  decision,
                  tuning,
              )
            : decision;
        if (car.isGrounded) return waitAt(car, position, spot, tuning, into);
        recover(car, tuning, into);
        if (spot === decision) return;
        //  In the air it rolls off its arc where a roll clears the ball,
        //  and otherwise turns its nose to drive off on landing. ponytail:
        //  a car that spent its roll on the touch cannot leave its arc;
        //  the lift's climb could carry it over a low ball.
        const dodge = readAirDodge(
            read,
            position,
            car,
            tuning,
            me.sign,
            arena,
            court,
        );
        if (dodge) rollToward(car, dodge, tuning, into);
        else into.steer = readSteerToward(car, position, spot.x, spot.z);
        return;
    }
    const path = read.path;
    if (!path) return stop(car, tuning, into);
    if (read.nowSeconds < mind.readySeconds) {
        //  Not yet reacted: carry on as before, braking.
        if (car.isGrounded) stop(car, tuning, into);
        else recover(car, tuning, into);
        return;
    }
    const goal: TouchGoal = {
        aim: decision.aim,
        x: decision.x,
        z: decision.z,
        overX: decision.overX,
        overZ: decision.overZ,
        leastSeconds: decision.leastSeconds,
        mate: decision.mate,
        sign: me.sign,
        techniques: decision.techniques,
        readySeconds: mind.readySeconds,
        //  A held ball is served at leisure, lined up.
        errorAlong: path.isHeld ? 0 : mind.errorAlong,
        errorAcross: path.isHeld ? 0 : mind.errorAcross,
        crossings: read.crossings,
        isCrossingCounted: read.phase !== RallyPhase.Free,
    };
    //  A path still reading its flight is planned on once whole.
    if (!path.isWhole) {
        if (car.isGrounded) stop(car, tuning, into);
        else recover(car, tuning, into);
        return;
    }
    const next = read.nowIndex + 1;
    const from = { position, car, nowSeconds: read.nowSeconds };
    const isStill = isAtRest(car);
    //  Stopped as near its stand as it comes.
    const isSettled = !mind.plan || isArrived(car, position, mind.plan.stand);
    const startStand = () => {
        mind.standsTried++;
        mind.searchKind = SearchKind.Stand;
        mind.search = startStandSearch(path, from, goal, tuning, arena);
    };
    const startPlay = (kind: SearchKind) => {
        readFlatFrame(car.rotation, forward, right);
        mind.searchKind = kind;
        mind.search = startPlaySearch(
            path,
            {
                //  A held ball is served at leisure, with no misread.
                x: position.x + (path.isHeld ? 0 : mind.touchErrorX),
                z: position.z + (path.isHeld ? 0 : mind.touchErrorZ),
                faceX: forward.x,
                faceZ: forward.z,
            },
            goal,
            tuning,
            arena,
            read.nowIndex,
        );
    };
    if (!mind.search) {
        //  A server already behind its ball serves from where it is.
        const canServe = path.isHeld && isStill && !mind.hasLooked;
        if (!mind.plan && mind.standsTried === 0 && !canServe) startStand();
        else if (!mind.plan?.isPlaced) {
            const { plan } = mind;
            const spot = readChased(read, plan, arena);
            const off = measureLength(position.x - spot.x, position.z - spot.z);
            if (
                isStill &&
                !mind.hasLooked &&
                ((off < playReach && isSettled) ||
                    (path.isHeld && !plan && off < serveReach) ||
                    (plan !== null &&
                        !path.isHeld &&
                        next >= readFirstIndex(plan) - playTicks))
            ) {
                //  At rest by its stand, or under the ball: look again from
                //  where it really is.
                mind.hasLooked = true;
                startPlay(SearchKind.Play);
            } else if (
                !path.isHeld &&
                !mind.isLate &&
                car.isGrounded &&
                next >= read.dropIndex - lateWindow &&
                off > lateReach
            ) {
                //  Still well short of its stand as the ball comes down.
                mind.isLate = true;
                mind.searchKind = SearchKind.Late;
                mind.search = startLateSearch(
                    path,
                    from,
                    {
                        held: mind.held,
                        chased: spot,
                        misread: {
                            x: mind.touchErrorX,
                            z: mind.touchErrorZ,
                        },
                    },
                    goal,
                    court,
                    tuning,
                    arena,
                    read.nowIndex,
                );
            }
        }
    }
    if (mind.search && !continueSearch(mind.search, tuning)) {
        //  The search runs on next tick. A late one drives on as it weighs,
        //  and any other comes to rest.
        if (mind.searchKind === SearchKind.Late)
            return driveOn(read, car, position, mind.plan, arena, tuning, into);
        if (car.isGrounded) stop(car, tuning, into);
        else recover(car, tuning, into);
        return;
    }
    if (mind.search) {
        const found = mind.search.plan;
        mind.search = null;
        const left = read.dropIndex - next;
        if (
            mind.searchKind === SearchKind.Play &&
            (!found || found.score < poorScore) &&
            mind.standsTried < standsMost &&
            (path.isHeld || left > standAgainTicks)
        ) {
            //  No good touch from here: another stand, with time for it.
            mind.plan = null;
            mind.hasLooked = false;
            startStand();
            stop(car, tuning, into);
            return;
        }
        if (found && path.isHeld && found.isPlaced) placeHeldPlan(found, next);
        if (mind.searchKind === SearchKind.Stand) {
            mind.plan = found;
            if (
                isStill &&
                !mind.hasLooked &&
                (!found || found.score < fairScore)
            ) {
                //  No good stand in its reach: a run straight into the ball
                //  from here may be better.
                mind.hasLooked = true;
                startPlay(SearchKind.Here);
                stop(car, tuning, into);
                return;
            }
        } else if (mind.searchKind === SearchKind.Here) {
            if (found && (!mind.plan || found.score > mind.plan.score))
                mind.plan = found;
            else mind.hasLooked = false;
        } else if (mind.searchKind === SearchKind.Late) {
            //  A poor one is no better than what its stand still gives.
            if (found && found.score > poorScore) mind.plan = found;
        } else mind.plan = found;
    }
    const plan = mind.plan;
    if (plan?.isPlaced) {
        if (next < readFirstIndex(plan)) {
            if (plan.move.script) return writePlanControls(plan, next, into);
            return stop(car, tuning, into);
        }
        if (next <= plan.contactIndex + 3)
            return writePlanControls(plan, next, into);
        //  Played out with no touch: chase the ball from here.
        mind.plan = null;
        mind.isLate = false;
        mind.hasLooked = false;
    }
    if (path.isHeld && plan && car.isGrounded)
        //  Only a server, whose ball waits, lines up behind it.
        return void driveTo(car, position, { ...plan.stand }, tuning, into);
    driveOn(read, car, position, mind.plan, arena, tuning, into);
}

/** Where a bot with no touch to play yet drives: its stand, or with none
 *  under where the ball comes down, off the walls and their curves. */
function readChased(
    read: CourtRead,
    plan: TouchPlan | null,
    arena: Readonly<ArenaNumbers>,
) {
    if (plan) return { x: plan.stand.x, z: plan.stand.z };
    return clampToFlatHalf(
        read.drop.x,
        read.drop.z,
        read.drop.x < 0 ? -1 : 1,
        chaseClear,
        arena,
    );
}

/** How far a chase keeps from the walls and the net wall, metres. */
const chaseClear = 1;

/** Drives to `plan`'s stand as soon as it can, or with none to where the
 *  ball comes down, its nose as the way there leaves it, which the plan
 *  weighed: lining up on a facing would crawl through the turn. */
function driveOn(
    read: CourtRead,
    car: CarState,
    position: Vector3,
    plan: TouchPlan | null,
    arena: Readonly<ArenaNumbers>,
    tuning: Readonly<Tuning>,
    into: CarControls,
) {
    if (!car.isGrounded) return recover(car, tuning, into);
    driveTo(car, position, readChased(read, plan, arena), tuning, into);
}

/** Drives to `spot` and waits there, at rest where it stopped near it. */
function waitAt(
    car: CarState,
    position: Vector3,
    spot: DriveGoal,
    tuning: Readonly<Tuning>,
    into: CarControls,
) {
    const off = measureLength(position.x - spot.x, position.z - spot.z);
    const reach = Math.min(waitReach, spot.slack ?? waitReach);
    if (off < reach && isAtRest(car)) return stop(car, tuning, into);
    driveTo(car, position, spot, tuning, into);
}

/** How near its spot a bot at rest stays where it is, metres. */
const waitReach = 1.5;

/** Whether the car stands still on its wheels, as a kept move starts. */
function isAtRest(car: CarState) {
    return (
        car.isGrounded &&
        car.velocity.lengthSq() < restSpeed * restSpeed &&
        car.angularVelocity.lengthSq() < restSpin * restSpin
    );
}

/** How near the ball's surface comes to a bot that may not touch it, in its
 *  low flight, before the bot gets out of the way, metres, and how far it
 *  goes. */
const clearGap = 1.7;
const clearStep = 4;
/** How far from the walls and the net wall an escape stays, metres. */
const clearWall = 2;

/** Where a bot that may not touch the ball goes: its spot, unless the
 *  ball's low flight comes within reach of where the car will be or of
 *  its drive to the spot, then a few metres away, held on its half. The
 *  car will be where it drifts as it stops: on through the air until it
 *  lands, then braking. A ball straight above it sends it toward the
 *  middle of its half. */
export function readClearSpot(
    read: CourtRead,
    position: Vector3,
    car: Readonly<Pick<CarState, "velocity" | "isGrounded">>,
    sign: -1 | 1,
    arena: Readonly<ArenaNumbers>,
    spot: { x: number; z: number },
    tuning: Readonly<Tuning>,
) {
    const path = read.path;
    if (!path) return spot;
    const clearReach = tuning.ballRadius + clearGap;
    const clearHeight = tuning.ballRadius + clearRise;
    const last = path.landIndex >= 0 ? path.landIndex : path.count - 1;
    let threat = -1;
    for (let index = read.nowIndex; index <= last; index += 3) {
        readPathPoint(path, index, point);
        if (point.y > clearHeight) continue;
        const seconds = (index - read.nowIndex) * path.tickSeconds;
        readDrift(position, car, tuning, seconds, drift);
        if (
            measureLength(drift.x - point.x, drift.z - point.z) > clearReach &&
            measureToSegment(point, drift, spot) > clearReach
        )
            continue;
        threat = index;
        break;
    }
    if (threat < 0) return spot;
    //  It escapes from where it comes to a stop.
    readDrift(position, car, tuning, Infinity, origin);
    readPathPoint(path, threat, point);
    let dx = origin.x - point.x;
    let dz = origin.z - point.z;
    if (measureLength(dx, dz) < 0.5) {
        dx = sign * 16 - origin.x;
        dz = -origin.z;
    }
    //  Away from the ball, or where a wall or a corner stops that, the
    //  way of eight round that keeps farthest from all its low flight.
    let best = readHeldEscape(origin, dx, dz, sign, arena);
    let bestGap = measureFromLowFlight(
        path,
        read.nowIndex,
        last,
        best,
        clearHeight,
    );
    for (let turn = 0; turn < 8 && bestGap <= clearReach; turn++) {
        const angle = (turn * Math.PI) / 4;
        const escape = readHeldEscape(
            origin,
            cosine(angle),
            sine(angle),
            sign,
            arena,
        );
        const gap = measureFromLowFlight(
            path,
            read.nowIndex,
            last,
            escape,
            clearHeight,
        );
        if (gap > bestGap) {
            best = escape;
            bestGap = gap;
        }
    }
    return best;
}

/** The level way a car in the air rolls to clear the ball's low flight,
 *  or null where no roll clears it better than its arc: each of eight
 *  ways pressed on a copy of the car through its own step, the roll's
 *  kick as the car gets it, and its drift on from there. A way whose
 *  drift comes to rest off the court or off the bot's half is left out.
 *  Null with no roll left, a jump still held, whose press would not
 *  register, or too little of the tick's share left for the eight steps. */
export function readAirDodge(
    read: CourtRead,
    position: Vector3,
    car: Readonly<CarState>,
    tuning: Readonly<Tuning>,
    sign: -1 | 1,
    arena: Readonly<ArenaNumbers>,
    court: CarCourt,
) {
    const path = read.path;
    if (
        !path ||
        !isRollReady(car, tuning) ||
        car.jumpPhase !== JumpPhase.Airborne ||
        car.rollStartSeconds !== noRoll ||
        car.isJumpDown
    )
        return null;
    const arc = measureDriftGap(read, path, position, car, tuning);
    if (arc > tuning.ballRadius + clearGap || readStepsLeft() < dodgeSteps)
        return null;
    spendSteps(dodgeSteps);
    const kept = createCarState(0, { bars: tuning, isSprung: true });
    copyCarState(car, kept);
    const rolled = createCarState(0, { bars: tuning, isSprung: true });
    let best: { x: number; z: number } | null = null;
    let bestGap = arc;
    for (let turn = 0; turn < dodgeWays; turn++) {
        const angle = (turn * Math.PI * 2) / dodgeWays;
        const way = { x: cosine(angle), z: sine(angle) };
        copyCarState(kept, rolled);
        Object.assign(dodgeControls, restingControls);
        if (!rollToward(rolled, way, tuning, dodgeControls)) continue;
        stepSprungCar(
            rolled,
            pitchWithThrottle(dodgeControls),
            court,
            tuning,
            read.nowSeconds,
            path.tickSeconds,
        );
        //  A press the car refused, such as one past the second action's
        //  window, rolls nothing.
        if (rolled.rollStartSeconds === noRoll) continue;
        readDrift(position, rolled, tuning, Infinity, drift);
        if (
            drift.x * sign < clearWall ||
            !isInsideCourt(arena, drift.x, drift.z, clearWall)
        )
            continue;
        const gap = measureDriftGap(read, path, position, rolled, tuning);
        if (gap > bestGap) {
            best = way;
            bestGap = gap;
        }
    }
    return best;
}

/** The ways round a car in the air tries a roll in. */
const dodgeWays = 8;
const dodgeSteps = dodgeWays * sprungStepUnits;
const dodgeControls: CarControls = { ...restingControls };

/** The nearest the ball's low flight comes, level, to a car drifting from
 *  `position` as `car` moves, at the same moments, metres. */
function measureDriftGap(
    read: CourtRead,
    path: BallPath,
    position: Vector3,
    car: Readonly<Pick<CarState, "velocity" | "isGrounded">>,
    tuning: Readonly<Tuning>,
) {
    const last = path.landIndex >= 0 ? path.landIndex : path.count - 1;
    const clearHeight = tuning.ballRadius + clearRise;
    let nearest = Infinity;
    for (let index = read.nowIndex; index <= last; index += 3) {
        readPathPoint(path, index, point);
        if (point.y > clearHeight) continue;
        const seconds = (index - read.nowIndex) * path.tickSeconds;
        readDrift(position, car, tuning, seconds, drift);
        nearest = Math.min(
            nearest,
            measureLength(drift.x - point.x, drift.z - point.z),
        );
    }
    return nearest;
}

/** How far over a ball on the floor a bot keeps clear of it, metres. */
const clearRise = 2.6;
const drift = new Vector3();
const origin = new Vector3();

/** The nearest the ball's low flight from sample `from` to `last` comes
 *  to `spot`, level, metres. */
function measureFromLowFlight(
    path: BallPath,
    from: number,
    last: number,
    spot: { x: number; z: number },
    clearHeight: number,
) {
    let nearest = Infinity;
    for (let index = from; index <= last; index += 3) {
        readPathPoint(path, index, point);
        if (point.y > clearHeight) continue;
        nearest = Math.min(
            nearest,
            measureLength(spot.x - point.x, spot.z - point.z),
        );
    }
    return nearest;
}

/** Where the car is, level, `seconds` from now as it stops as soon as it
 *  can: on through the air at its level speed until it lands, then
 *  braking, written into `into`. */
export function readDrift(
    position: Vector3Like,
    car: Readonly<Pick<CarState, "velocity" | "isGrounded">>,
    tuning: Readonly<Tuning>,
    seconds: number,
    into: Vector3,
) {
    const speed = measureLength(car.velocity.x, car.velocity.z);
    const rest = readRestHeight(tuning);
    into.set(position.x, rest, position.z);
    if (speed < 1e-6) return into;
    let airSeconds = 0;
    if (!car.isGrounded) {
        const gravity = tuning.carGravity;
        const rise = car.velocity.y;
        const height = Math.max(0, position.y - rest);
        airSeconds =
            (rise + Math.sqrt(rise * rise + 2 * gravity * height)) / gravity;
    }
    const flying = Math.min(seconds, airSeconds);
    const braking = Math.min(
        Math.max(0, seconds - airSeconds),
        speed / tuning.brakeDeceleration,
    );
    const along =
        speed * (flying + braking) -
        0.5 * tuning.brakeDeceleration * braking * braking;
    return into.set(
        position.x + (car.velocity.x / speed) * along,
        rest,
        position.z + (car.velocity.z / speed) * along,
    );
}

/** How far `point` lies, level, from the segment from `from` to `to`. */
function measureToSegment(
    point: Vector3,
    from: { x: number; z: number },
    to: { x: number; z: number },
) {
    const ax = to.x - from.x;
    const az = to.z - from.z;
    const lengthSq = ax * ax + az * az;
    const t =
        lengthSq > 1e-9
            ? MathUtils.clamp(
                  ((point.x - from.x) * ax + (point.z - from.z) * az) /
                      lengthSq,
                  0,
                  1,
              )
            : 0;
    return measureLength(point.x - from.x - ax * t, point.z - from.z - az * t);
}

/** `clearStep` metres from `position` along `dx`, `dz`, held inside the
 *  half `sign` plays on. */
function readHeldEscape(
    position: Vector3,
    dx: number,
    dz: number,
    sign: -1 | 1,
    arena: Readonly<ArenaNumbers>,
) {
    const length = measureLength(dx, dz);
    const x = length > 1e-6 ? dx / length : sign;
    const z = length > 1e-6 ? dz / length : 0;
    //  Off the walls' curves too, onto the flat floor.
    if (readCurveRadius(arena) > 0)
        return clampToFlatHalf(
            position.x + x * clearStep,
            position.z + z * clearStep,
            sign,
            clearWall,
            arena,
        );
    const clear = clearWall;
    const sideZ = arena.width / 2 - clear;
    return holdOffCorners(
        sign *
            MathUtils.clamp(
                (position.x + x * clearStep) * sign,
                clearWall,
                arena.length / 2 - clear,
            ),
        MathUtils.clamp(position.z + z * clearStep, -sideZ, sideZ),
        clear,
        arena,
    );
}
