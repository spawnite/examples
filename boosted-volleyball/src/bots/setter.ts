import {
    measureLength,
    readGameSecondsAfter,
    writeCommand,
    type AuthoritativeStep,
    type Entity,
} from "@spawnite/engine/core";
import { MathUtils, Vector3 } from "three";
import { balls } from "../ball/balls";
import { readCarBox } from "../ball/contact";
import { readSetDome } from "../ball/setDome";
import {
    isClearOfNet,
    isSetStill,
    readSetCourt,
    readTracedTicks,
    readSetPress,
    readStraightSetLanding,
    SetTier,
    solveWholeSet,
    type SetCandidate,
    type SetCourt,
} from "../ball/set";
import { Side } from "../rules/sides";
import { flightTicksPerStep, spendFlightTicks } from "./flight";
import { readStepsLeft } from "./share";
import type { Tuning } from "../tuning/defaults";
import { readServeSpot, type CourtCar, type CourtRead } from "./court";
import { isBackingOnto } from "./driving";
import { readRestHeight } from "./moves";
import { readPathPoint, type BallPath } from "./path";

//  The setting partner: the person's bot teammate. It waits 4 m behind the
//  net wall, leaves a first ball to the person when the person is nearer,
//  takes the second touch with the set button where the ball comes down
//  within its reach, and covers the back while the person attacks. Whom a ball goes to is the shared choice's, which
//  leaves the person a first ball by its margin.

/** The partner's wait behind the net wall, metres. */
const netGap = 4;

/** Where the partner waits at `moment`: across from the person, so the
 *  two cover the width. */
export function readPartnerSpot(
    read: CourtRead,
    me: CourtCar,
    moment: "serve" | "ready" | "support" | "cover",
) {
    const sign = me.sign;
    const person = read.cars.find(
        (car) => car.bot === null && car.sign === sign,
    );
    //  At a serve, the spot across the court's long axis from the person.
    if (moment === "serve")
        return readServeSpot(read, sign, (person?.z ?? 0) > 0 ? -1 : 1);
    const across = MathUtils.clamp(-(person?.z ?? 0) * 0.6, -8, 8);
    //  The person attacks the third touch: cover the deep court.
    if (moment === "cover") return { x: sign * 18, z: 0 };
    return { x: sign * netGap, z: across };
}

/** Where the partner stands to set a ball: under the ball's path, by the
 *  path's sample `index`, at game seconds `atSeconds`. */
export interface SetStand {
    x: number;
    z: number;
    index: number;
    atSeconds: number;
    /** Horizontal meters of clean reach at this sample. */
    slack: number;
}

/** Where a car stands and faces, and when its set is ready. */
export interface SetterRead {
    x: number;
    z: number;
    /** The car's nose, level. */
    faceX: number;
    faceZ: number;
    /** The bot's half: -1 for -x, 1 for +x. */
    sign: -1 | 1;
    nowIndex: number;
    nowSeconds: number;
    /** Game seconds the car's set is ready from. */
    setReadyAtSeconds: number;
}

/** Metres under the clean reach the stand's sample keeps, so a press finds
 *  the ball clean a tick or two before it comes down there. */
const reachMargin = 0.3;
/** The least gap a stand's sample keeps over the car's roof: below it the
 *  ball would meet the car before the press. */
const leastGap = 0.2;
/** Metres a stand keeps inside the farthest a set may come down from the
 *  net: a clean set comes down under it, and a loose one drifts at most
 *  this much farther. */
const standInside = 2;
/** The share of the throttle's top speed a run under the ball is reckoned
 *  at, and the seconds its start and stop add. */
const runShare = 0.6;
const runStartSeconds = 0.6;
/** The seconds a car turns about in to drive forward to a stand behind it
 *  too far to back onto. */
const turnSeconds = 1;
/** The roof height above the center of a car standing flat. */
const box = readCarBox();
const roof = box.centre.y + box.halves[1];
const sample = new Vector3();

/** The seconds `from`'s car takes to drive to `x`, `z` the way the
 *  driver goes: forward, backing up onto a near spot behind it, or
 *  turning about for a far one. `startSeconds` covers a start and a stop
 *  from rest. */
function readRunSeconds(
    from: SetterRead,
    x: number,
    z: number,
    tuning: Readonly<Tuning>,
    { share = runShare, startSeconds = runStartSeconds, slack = 0 } = {},
) {
    //  The driver chooses a gear by the stand itself. The dome shortens
    //  only the distance it must cover before the press.
    const toStand = measureLength(x - from.x, z - from.z);
    const distance = Math.max(0, toStand - slack);
    if (distance === 0) return 0;
    const forward = distance / (share * tuning.throttleTopSpeed);
    const ahead = (x - from.x) * from.faceX + (z - from.z) * from.faceZ;
    if (ahead >= 0) return startSeconds + forward;
    if (isBackingOnto(ahead, toStand))
        return startSeconds + distance / (share * tuning.reverseTopSpeed);
    return startSeconds + turnSeconds + forward;
}

/** Whether `from`'s car can still come within the clean reach of `stand`
 *  by its moment, driving flat out the way the driver goes: past that, the
 *  partner lets the stand go and plays the ball with a touch. */
export function isStandReachable(
    from: SetterRead,
    stand: SetStand,
    tuning: Readonly<Tuning>,
) {
    const left = stand.atSeconds - from.nowSeconds;
    const run = readRunSeconds(from, stand.x, stand.z, tuning, {
        share: 1,
        startSeconds: 0,
        slack: stand.slack,
    });
    return run <= left;
}

/** Where a bot's set must come down: within `fromNet` of the net plane,
 *  and, for a teammate who stands to hit it, within `setMateReach` of
 *  `mate`. */
export interface SetAim {
    fromNet: number;
    mate: { x: number; z: number } | null;
}

/** The farthest a teammate stands from where a set comes down for a bot
 *  to make it for them: a set hangs about 4 s, and a car covers this in
 *  under two. */
export const setMateReach = 14;

/** The farthest from the net plane a bot's set for a person may come
 *  down: the near part of the half, where the person can smash it. */
export const setLandingFromNet = 10;
/** The farthest from the net plane a bot's set for another bot may come
 *  down: anywhere on its half, since a bot attacks a high ball from any
 *  depth, and a second touch comes down 10 to 25 m out (measured in
 *  four-bot matches, 2026-12-10). */
export const teamSetFromNet = Infinity;

/** The partner's aim: near the net, for the person it sets, who comes to
 *  the ball. */
export const partnerSetAim: SetAim = { fromNet: setLandingFromNet, mate: null };

/** Whether a set coming down at `x`, `z` is within `aim`'s teammate's
 *  reach, or whether it has none. */
function isNearMate(aim: SetAim, x: number, z: number) {
    return (
        !aim.mate ||
        measureLength(x - aim.mate.x, z - aim.mate.z) <= setMateReach
    );
}

/** What one stand search counts against the bots' share: a path of 400
 *  samples took about 32 µs on this server at a load of 40 (2026-12-10),
 *  against about 2 µs a unit. */
export const standSearchSteps = 20;

/** Where `from`'s car sets the ball on `path`: under the first sample
 *  after now at which the ball comes down within the clean reach of a car
 *  standing under it, at least `standInside` inside `aim`'s distance from
 *  the net, within its teammate's reach, and clear of the net on the car's
 *  half, slow enough to set, with the car's set ready, and that a run from
 *  where the car is reaches in time. A clean set comes down where it was
 *  pressed. Null where none does, so the bot sets with a touch. */
export function readSetStand(
    path: BallPath,
    from: SetterRead,
    tuning: Readonly<Tuning>,
    netThickness: number,
    aim: SetAim = partnerSetAim,
): SetStand | null {
    if (path.isHeld || !path.isWhole) return null;
    const farthestFromNet = aim.fromNet - standInside;
    const radius = tuning.ballRadius;
    const clean = readSetDome(tuning.setCleanReach, tuning);
    const base = readRestHeight(tuning) + roof;
    //  On a small dome keep at least half the fall between the two margins.
    const quarter = (clean.height - radius) / 4;
    const low = radius + Math.min(leastGap, quarter);
    const high = clean.height - Math.min(reachMargin, quarter);
    const end = path.landIndex >= 0 ? path.landIndex : path.count;
    for (let index = from.nowIndex + 1; index < end; index++) {
        const at = index * 3;
        const vx = path.velocities[at] ?? 0;
        const vy = path.velocities[at + 1] ?? 0;
        const vz = path.velocities[at + 2] ?? 0;
        if (vy >= 0) continue;
        if (measureLength(vx, vy, vz) > tuning.setFastestBall) continue;
        const seconds = (index - from.nowIndex) * path.tickSeconds;
        const atSeconds = from.nowSeconds + seconds;
        if (atSeconds < from.setReadyAtSeconds) continue;
        readPathPoint(path, index, sample);
        if (!isClearOfNet(sample.x, from.sign, radius, netThickness)) continue;
        if (from.sign * sample.x > farthestFromNet) continue;
        if (!isNearMate(aim, sample.x, sample.z)) continue;
        const height = sample.y - base;
        if (height < low || height > high) continue;
        const rise = height / clean.height;
        const slack = clean.radius * Math.sqrt(1 - rise * rise);
        if (
            readRunSeconds(from, sample.x, sample.z, tuning, { slack }) <=
            seconds
        )
            return { x: sample.x, z: sample.z, index, atSeconds, slack };
    }
    return null;
}

/** The car steps a loose set's preview may take of the tick's share: a
 *  rise and one flight trace 3,800 to 4,100 ticks, 240 to 260 steps, at
 *  the default tuning (2026-12-02). A preview that would take more, as
 *  under a low pull, stops there, and the loose set is not pressed. */
export const loosePreviewSteps = 300;

/** Whether the set `press` makes comes down on its side where `aim`
 *  asks, on the room's ball and court, or null
 *  where the tick's share has no room to weigh it yet. A clean set, and a
 *  loose one that keeps no speed across, rises straight up and comes down
 *  where it was pressed, or, pressed over a curve, where its drift takes
 *  it on the flat floor. A loose one that keeps some is weighed
 *  where its whole drift fits, as the room's solve answers it then, and
 *  not pressed where the solve would cut its drift, the solve's costly
 *  case. The weighing counts against the bots' share, and never takes
 *  more of it than `loosePreviewSteps`. */
export function previewSetLanding(
    press: SetCandidate,
    court: SetCourt,
    tuning: Readonly<Tuning>,
    aim: SetAim = partnerSetAim,
): boolean | null {
    const sign = press.side === Side.Orange ? -1 : 1;
    const isNear = (fromNet: number, across: number) =>
        fromNet >= 0 &&
        fromNet <= aim.fromNet &&
        isNearMate(aim, sign * fromNet, across);
    //  A set that keeps no speed across, as the room's solve reads it:
    //  every clean one, and a loose one at the defaults or on a ball with
    //  none. It comes down where it was pressed, or near the spot its drift
    //  aims at from over a curve: read with no trace.
    if (isSetStill(press, tuning)) {
        const landing = readStraightSetLanding(court, sign, press.position);
        return isNear(sign * landing.x, landing.z);
    }
    if (readStepsLeft() < loosePreviewSteps) return null;
    const before = readTracedTicks();
    const whole = solveWholeSet(
        {
            position: press.position,
            velocity: press.velocity,
            tier: press.tier,
            sideSign: sign,
        },
        court,
        tuning,
        loosePreviewSteps * flightTicksPerStep,
    );
    spendFlightTicks(readTracedTicks() - before);
    return whole !== null && isNear(whole.landFromNet, whole.landAcross);
}

/** Presses the set for `bot` through `car` on `ball` where a press, which
 *  the room admits next tick, sets it and comes down near the net: at once
 *  where it sets clean, and a loose set only once the ball comes no
 *  nearer. A press that would be refused, or land deep, is not made, so the
 *  bot never whiffs or sets the person a ball they cannot smash: it waits
 *  for a later press. Answers whether it pressed. */
export function pressBotSet(
    step: AuthoritativeStep,
    bot: Entity,
    car: Entity,
    ball: Entity,
    tuning: Readonly<Tuning>,
    aim: SetAim = partnerSetAim,
): boolean {
    const tick = step.deltaSeconds;
    const press = readSetPress(step.world, car, ball, {
        toSeconds: readGameSecondsAfter(step, tick),
        tuning,
    });
    if ("refusal" in press) return false;
    if (press.tier === SetTier.Loose) {
        const later = readSetPress(step.world, car, ball, {
            toSeconds: readGameSecondsAfter(step, 2 * tick),
            tuning,
        });
        if ("tier" in later && later.gap < press.gap) return false;
    }
    const court = readSetCourt(step.world, ball, tick);
    if (!previewSetLanding(press, court, tuning, aim)) return false;
    writeCommand(step, bot, {
        command: balls.commands.set,
        payload: { ball },
        entity: car,
    });
    return true;
}

/** Seconds past its moment a stand with no press is let go, and one
 *  whose press the room refused. */
const lateSeconds = 0.1;
const refusedSeconds = 0.4;

/** What a bot keeps of its set: the stand it waits at, and whether it
 *  pressed. */
export interface SetHold {
    setStand: SetStand | null;
    hasPressedSet: boolean;
}

/** The stand `hold` keeps this tick, from `from`: it first tries the
 *  press, by `tryPress`, so a press due this tick is made before the run
 *  estimate lets its stand go. A stand the car can no longer reach by its
 *  moment, or whose moment passes with no press, or with a refused one,
 *  is let go, so the bot plays the ball with a touch while there is time.
 *  Until then a press that would land deep waits for a later one. */
export function keepSetStand(
    hold: SetHold,
    from: SetterRead,
    tuning: Readonly<Tuning>,
    tryPress: () => boolean,
): SetStand | null {
    const stand = hold.setStand;
    if (!stand) return null;
    if (!hold.hasPressedSet) hold.hasPressedSet = tryPress();
    //  A press the room took launches the ball, a new launch: one still
    //  on this launch was refused.
    const late = hold.hasPressedSet ? refusedSeconds : lateSeconds;
    if (
        from.nowSeconds > stand.atSeconds + late ||
        (!hold.hasPressedSet && !isStandReachable(from, stand, tuning))
    )
        hold.setStand = null;
    return hold.setStand;
}
