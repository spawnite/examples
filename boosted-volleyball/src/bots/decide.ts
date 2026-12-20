import { measureLength } from "@spawnite/engine/core";
import { MathUtils } from "three";
import { RallyPhase } from "../ball/ball";
import { findMate, Presence, type CourtCar, type CourtRead } from "./court";
import { readLoneSpot, readPairSpot } from "./pair";
import { Aim, Technique } from "./plan";
import { BotRole } from "./roles";
import { AttackTarget, type BotSkill } from "./skill";
import {
    partnerSetAim,
    readPartnerSpot,
    setLandingFromNet,
    teamSetFromNet,
    type SetAim,
} from "./setter";

//  One bot's choice on one tick: serve, take the ball with a touch for a
//  purpose, or wait at a spot, out of the ball's way where it may not touch
//  it. The returning pair and the setting partner differ only in their
//  spots and in whom they leave a ball to.

/** What a bot does this tick. */
export type BotDecision =
    | {
          kind: "touch";
          aim: Aim;
          x: number;
          z: number;
          /** Where a pass that crosses the net should come down. */
          overX: number;
          overZ: number;
          /** The least seconds a return should stay up. */
          leastSeconds: number;
          /** Where the teammate a pass is for stands. */
          mate: { x: number; z: number } | null;
          techniques: readonly Technique[];
          /** Whether the touch is a set for the teammate, which the set
           *  button makes in its place where the ball comes into reach. */
          isSet: boolean;
          /** Where the set must come down: near the net for a person to
           *  smash, and near a bot teammate who stands to hit it. */
          setAim: SetAim;
      }
    | {
          kind: "wait";
          x: number;
          z: number;
          /** The clean reach at a set stand, in metres. */
          slack?: number;
          faceX: number;
          faceZ: number;
          /** Whether the bot may not touch the ball, so stays out of its
           *  way. */
          keepClear: boolean;
      };

/** Draws a bot makes once a launch, each from 0 to 1. */
export interface BotDraws {
    aimX: number;
    aimZ: number;
    /** Below the skill's `setShare`, a second touch is a set. */
    set: number;
}

/** Seconds a held ball waits in free practice before a bot serves it. */
const freeServeSeconds = 1.5;
/** How much nearer a bot must be than a person to take a first ball from
 *  them. */
const personMargin = 3;
/** Farther than any two spots on a court, metres. */
const lastChoice = 1000;

/** What `me` does on `read`, at `skill`. */
export function decideBot(
    read: CourtRead,
    me: CourtCar,
    skill: BotSkill,
    draws: BotDraws,
): BotDecision {
    const sign = me.sign;
    if (read.path?.isHeld) {
        //  A bot a scripted feed gives the ball to waits for it where it is.
        if (read.reserved === me.car) return wait(me, sign, false);
        if (isMyServe(read, me))
            return makeAttack(
                readAttackPoint(
                    read,
                    sign,
                    skill.target === AttackTarget.Gap
                        ? AttackTarget.Deep
                        : skill.target,
                    draws,
                ),
                [Technique.Drive, Technique.Jump],
                skill,
            );
        //  The next server keeps to its place behind the ball.
        if (read.phase !== RallyPhase.Free && read.server === me.car)
            return wait(me, sign, false);
        return wait(readSpot(read, me, "serve"), sign, false);
    }
    const path = read.path;
    const hasLanded =
        !path || (path.landIndex >= 0 && read.nowIndex >= path.landIndex);
    const used = read.touchSign === sign ? read.touches : 0;
    const isAllowed = used < 3 && !(used > 0 && read.lastToucher === me.car);
    //  A ball bound across the net still passes this side first: a car
    //  that may not touch it keeps out of its way.
    if (read.dropSign !== sign || read.dropIndex < 0 || hasLanded)
        return wait(
            readSpot(read, me, "ready"),
            sign,
            !isAllowed && !hasLanded,
        );
    const taker = pickTaker(read, sign, used);
    if (!isAllowed || taker !== me.car) {
        //  A teammate's planned pass is this bot's next ball.
        const theirs = read.cars.find((car) => car.car === taker);
        //  A person who may still go for their ball: it holds its place, near
        //  enough to cover the ball where they let it go.
        if (used === 0 && theirs?.presence === Presence.Waiting)
            return wait(me, sign, !isAllowed);
        return wait(
            (isAllowed && theirs?.pass) ||
                readSpot(read, me, used >= 2 ? "cover" : "support"),
            sign,
            !isAllowed,
        );
    }
    const mate = findMate(read, me);
    const over = readAttackPoint(read, sign, skill.target, draws);
    //  The partner sets every second touch, and a bot of the returning pair
    //  sets a share of them, by its skill, where a set can come down near
    //  its teammate: its stand search looks for one.
    const isPartner = me.role === BotRole.Partner;
    const isSet =
        used === 1 && !!mate && (isPartner || draws.set < skill.setShare);
    //  A lone defender has both lanes to cover. Take a short ball
    //  straight over and attack a dig without waiting for a third touch
    //  unless the teammate has a set coming.
    const away =
        read.phase === RallyPhase.Rally &&
        read.cars.find(
            (car) =>
                car.sign !== sign &&
                car.presence === Presence.Away &&
                !car.hasDrivenThisRally,
        );
    const defender = away && findMate(read, away);
    if (
        defender &&
        !skill.isOverFirst &&
        !isSet &&
        (used > 0 ||
            !mate ||
            (mate.bot !== null && Math.abs(read.drop.x) <= 16))
    ) {
        const lane = Math.sign(defender.z) || (draws.aimZ < 0.5 ? -1 : 1);
        return makeAttack(
            {
                x: -sign * (26 + 6 * draws.aimX),
                z: -lane * (16 + 4 * draws.aimZ),
            },
            skill.attacks,
            skill,
            Aim.OpenCourt,
        );
    }
    if ((skill.isOverFirst && !isSet) || used >= 2 || !mate)
        return makeAttack(over, skill.attacks, skill);
    //  The first touch digs toward the teammate, who sets it; the second
    //  sets near the net for the attack.
    if (used === 0)
        return {
            kind: "touch",
            aim: Aim.Pass,
            x: sign * MathUtils.clamp(Math.abs(mate.x) - 2, 5, 14),
            z: MathUtils.clamp(mate.z, -9, 9),
            overX: over.x,
            overZ: over.z,
            leastSeconds: 0,
            mate: { x: mate.x, z: mate.z },
            techniques: skill.passes,
            isSet: false,
            setAim: partnerSetAim,
        };
    return {
        kind: "touch",
        aim: Aim.Pass,
        x: sign * 5,
        z: MathUtils.clamp(read.drop.z, -9, 9),
        overX: over.x,
        overZ: over.z,
        leastSeconds: 0,
        mate: { x: mate.x, z: mate.z },
        techniques: skill.passes,
        isSet,
        setAim: {
            fromNet: mate.bot ? teamSetFromNet : setLandingFromNet,
            mate: isPartner ? null : { x: mate.x, z: mate.z },
        },
    };
}

/** A touch over the net to `point`. */
function makeAttack(
    point: { x: number; z: number },
    techniques: readonly Technique[],
    skill: BotSkill,
    aim = Aim.Over,
): BotDecision {
    return {
        kind: "touch",
        aim,
        ...point,
        overX: point.x,
        overZ: point.z,
        leastSeconds: skill.leastSeconds,
        mate: null,
        techniques,
        isSet: false,
        setAim: partnerSetAim,
    };
}

function wait(
    { x, z }: { x: number; z: number },
    sign: -1 | 1,
    keepClear: boolean,
): BotDecision {
    return { kind: "wait", x, z, faceX: -sign, faceZ: 0, keepClear };
}

/** Whether `me` serves the held ball: the room's server in a match, or in
 *  free practice the bot nearest a ball held over a half no person plays
 *  on, once it has waited. */
function isMyServe(read: CourtRead, me: CourtCar) {
    if (read.phase === RallyPhase.Serving) return read.server === me.car;
    if (read.phase !== RallyPhase.Free) return false;
    if (read.dropSign !== me.sign) return false;
    if (read.cars.some((car) => car.bot === null && car.sign === me.sign))
        return false;
    if (
        read.heldSinceSeconds === null ||
        read.nowSeconds - read.heldSinceSeconds < freeServeSeconds
    )
        return false;
    return pickTaker(read, me.sign, 0) === me.car;
}

/** The car of `sign`'s side that takes the ball: the nearest to where it
 *  comes down that may touch it, a person's car winning a first ball it
 *  is near enough to. A person who is away or let the ball go takes it only
 *  where nobody else may. A ball reserved for a car of that side is its
 *  alone, and nobody's where it may not touch next. */
export function pickTaker(read: CourtRead, sign: -1 | 1, used: number) {
    const reserved = read.cars.find(
        ({ car, sign: side }) => car === read.reserved && side === sign,
    );
    if (reserved)
        return used > 0 && reserved.car === read.lastToucher
            ? null
            : reserved.car;
    let best: CourtCar | null = null;
    let bestDistance = Infinity;
    for (const car of read.cars) {
        if (car.sign !== sign) continue;
        if (used > 0 && car.car === read.lastToucher) continue;
        let distance = measureLength(car.x - read.drop.x, car.z - read.drop.z);
        if (car.presence === Presence.Away || car.presence === Presence.LetGo)
            distance += lastChoice;
        else if (car.bot === null && used === 0) distance -= personMargin;
        if (distance < bestDistance) {
            best = car;
            bestDistance = distance;
        }
    }
    return best?.car ?? null;
}

/** Where a bot of `me`'s role waits. */
function readSpot(
    read: CourtRead,
    me: CourtCar,
    moment: "serve" | "ready" | "support" | "cover",
) {
    if (!findMate(read, me)) return readLoneSpot(read, me, moment);
    if (me.role === BotRole.Partner) return readPartnerSpot(read, me, moment);
    return readPairSpot(read, me, moment);
}

/** Where an attack from `sign`'s side aims, by `target`. */
export function readAttackPoint(
    read: CourtRead,
    sign: -1 | 1,
    target: AttackTarget,
    draws: BotDraws,
) {
    const far = -sign;
    if (target === AttackTarget.Middle) return { x: far * 16, z: 0 };
    if (target === AttackTarget.Deep)
        return { x: far * (18 + 8 * draws.aimX), z: (draws.aimZ * 2 - 1) * 10 };
    //  The point of the far half farthest from every defender.
    let best = { x: far * 16, z: 0 };
    let bestGap = -1;
    for (let depth = 6; depth <= 28; depth += 4)
        for (let across = -14; across <= 14; across += 4) {
            let gap = Infinity;
            for (const car of read.cars)
                if (car.sign === far)
                    gap = Math.min(
                        gap,
                        measureLength(car.x - far * depth, car.z - across),
                    );
            if (gap > bestGap) {
                bestGap = gap;
                best = { x: far * depth, z: across };
            }
        }
    return best;
}
