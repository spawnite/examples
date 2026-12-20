import { arcCosine, flight, measureLength, sine } from "@spawnite/engine/core";
import type { ArenaNumbers } from "../arena/dimensions";
import {
    buildArenaSurface,
    makeSurfaceHit,
    measureShell,
    PlaneBit,
    readCurveRadius,
    SurfaceTag,
    type ArenaSurface,
} from "../arena/surface";
import { tuningEntries, type Tuning, type TuningKey } from "../tuning/defaults";

// The ball machine supplies the set for Smash and both continuous feeds.

/** A launch as the ball's `launchBall` takes it. */
export interface MachineLaunch {
    position: { x: number; y: number; z: number };
    velocity: { x: number; y: number; z: number };
}

/** A preset the machine launches from the far half. */
export enum MachineFeedKind {
    FastDrive = "fast-drive",
    OffWall = "off-the-wall",
    /** A slow, flat feed a newcomer can read: the lesson's receive and the
     *  Dig's Easy pace. */
    EasyLob = "easy-lob",
}

/** A bound that changes the requested launch or aim. */
export enum MachineFeedLimit {
    Floor = "floor",
    Net = "net",
    Roof = "roof",
    TopEdge = "angled-top-edge",
    EndWall = "end-wall",
    SideWall = "side-wall",
    CornerWall = "corner-wall",
    SpeedCap = "speed-cap",
    BankAngle = "bank-angle",
}

interface MachineFeedOptions {
    kind: MachineFeedKind;
    /** The line across the half the machine aims at: a drill's spawn
     *  line, or where the dig's drive comes down. */
    aimX: number;
    /** The side target asked for on that line, the tuning's by default. */
    aimZ?: number;
    /** The lane the target's slider is measured from, 0 for the centre
     *  line: the side target asked for is the lane plus the slider. */
    laneZ?: number;
    /** Metres past the net, on the receiving half, where a bank meets the
     *  side wall: the launch moves across the far half to put it there,
     *  and its speed is solved to come down on the aim line. An
     *  off-the-wall feed needs it. */
    bankFromNet?: number;
    court: ArenaNumbers;
    tuning: Readonly<Tuning>;
    tickSeconds?: number;
}

interface MachineFeedReadout {
    position: MachineLaunch["position"];
    limits: MachineFeedLimit[];
    targetX: number;
    intervalSeconds: number;
}

/** A playable launch or a hold at the launcher with its obstruction. */
export type MachineFeed = MachineFeedReadout &
    (
        | {
              blockedBy: null;
              velocity: MachineLaunch["velocity"];
              targetZ: number;
              speed: number;
              angleDegrees: number;
          }
        | { blockedBy: MachineFeedLimit; targetZ: null }
    );

interface MachineFeedKeys {
    /** None for the bank, whose speed is solved for its landing. */
    speed: TuningKey | null;
    angle: TuningKey;
    height: TuningKey;
    target: TuningKey;
    interval: TuningKey;
}

const machineFeedKeys = {
    [MachineFeedKind.FastDrive]: {
        speed: "drillDigSpeed",
        angle: "drillDigAngle",
        height: "drillDigHeight",
        target: "drillDigTargetZ",
        interval: "drillDigInterval",
    },
    [MachineFeedKind.OffWall]: {
        speed: null,
        angle: "drillWallReadAngle",
        height: "drillWallReadHeight",
        target: "drillWallReadTargetZ",
        interval: "drillWallReadInterval",
    },
    [MachineFeedKind.EasyLob]: {
        speed: "drillEasyLobSpeed",
        angle: "drillEasyLobAngle",
        height: "drillEasyLobHeight",
        target: "drillEasyLobTargetZ",
        interval: "drillEasyLobInterval",
    },
} satisfies Record<MachineFeedKind, MachineFeedKeys>;

/** The side target `kind` aims at, from its slider. */
export function readMachineFeedTargetZ(
    kind: MachineFeedKind,
    tuning: Readonly<Tuning>,
) {
    return tuning[machineFeedKeys[kind].target];
}

export function readMachineFeedInterval(
    kind: MachineFeedKind,
    tuning: Readonly<Tuning>,
) {
    return tuning[machineFeedKeys[kind].interval];
}

const degreesToRadians = Math.PI / 180;
const feedFromNet = 2.5;
// Halvings of the bank's speed bracket: under a micrometre a second.
const speedSolveRounds = 32;
// A launch this many times the speed cap that still comes down short is
// held by its own path, not the cap: a downward launch's reach levels off.
const unreachableSpeedFactor = 10;
// The room rounds the velocity's components when it writes the launch.
const speedCapClearance = 0.001;
// Leave room for flight quantization and the trace's approximation of contact.
const feedClearanceMargin = 0.03;
// Place a clamped point inside the clearance boundary the trace checks.
const feedBoundInset = 0.001;

interface FeedPathBounds {
    clearance: number;
    roof: number;
    endWall: number;
    sideWall: number;
    bankWall: number;
    corner: number;
    netHalf: number;
    netTop: number;
    topEnd: number;
    topSide: number;
    /** The court's surface where its walls curve; none on a flat court. */
    surface?: ArenaSurface;
}

type FeedPoint = MachineLaunch["position"];

/** Whether the segment dips below the top of a strip centred on the net. */
function reachesBelow(
    from: FeedPoint,
    to: FeedPoint,
    halfWidth: number,
    height: number,
) {
    if (to.x < -halfWidth || from.x > halfWidth) return false;
    if (to.x === from.x) return Math.min(from.y, to.y) <= height;
    const x =
        to.y < from.y
            ? Math.min(to.x, halfWidth)
            : Math.max(from.x, -halfWidth);
    const y = from.y + ((x - from.x) / (to.x - from.x)) * (to.y - from.y);
    return y <= height;
}

/** The net spans the court, so its sphere sweep reduces to the cross-section
 *  in x/y. Above the floor, the expanded wall is two strips and the rounded
 *  top edges. Project each edge onto the segment to check its closest point. */
function hitsNet(
    from: FeedPoint,
    to: FeedPoint,
    bounds: Pick<FeedPathBounds, "netHalf" | "netTop" | "clearance">,
) {
    const { netHalf, netTop, clearance } = bounds;
    if (to.x < -netHalf - clearance || from.x > netHalf + clearance)
        return false;
    if (
        reachesBelow(from, to, netHalf + clearance, netTop) ||
        reachesBelow(from, to, netHalf, netTop + clearance)
    )
        return true;

    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const lengthSquared = dx * dx + dy * dy;
    return [-netHalf, netHalf].some((edgeX) => {
        const x = from.x - edgeX;
        const y = from.y - netTop;
        const closest = lengthSquared
            ? Math.max(0, Math.min(1, -(x * dx + y * dy) / lengthSquared))
            : 0;
        const gapX = x + dx * closest;
        const gapY = y + dy * closest;
        return gapX * gapX + gapY * gapY <= clearance * clearance;
    });
}

/** The bounds enclose a convex volume above the floor. Each straight step
 *  stays inside if its endpoints do. Sweep the net separately. */
function readFeedSegmentLimit({
    from,
    to,
    bounds,
    allowsBankWall,
}: {
    from: FeedPoint;
    to: FeedPoint;
    bounds: FeedPathBounds;
    allowsBankWall: boolean;
}): MachineFeedLimit | null {
    const x = Math.abs(to.x);
    const z = Math.abs(to.z);
    if (x >= bounds.endWall) return MachineFeedLimit.EndWall;
    if (
        to.z <= -bounds.sideWall ||
        (!allowsBankWall && to.z >= bounds.sideWall)
    )
        return MachineFeedLimit.SideWall;
    if (x + z >= bounds.corner) return MachineFeedLimit.CornerWall;
    if (to.y >= bounds.roof) return MachineFeedLimit.Roof;
    if (x + to.y >= bounds.topEnd || z + to.y >= bounds.topSide)
        return MachineFeedLimit.TopEdge;
    const curve = readCurveLimit(to, bounds, allowsBankWall);
    if (curve) return curve;
    return hitsNet(from, to, bounds) ? MachineFeedLimit.Net : null;
}

//  Scratch for the curve's query, written in place.
const curveHit = makeSurfaceHit();

/** The wall whose curve a feed point comes within the clearance of, or
 *  null: the floor, which a feed comes down to, and the bank wall's own
 *  flat face where the bank is allowed are not curves. */
function readCurveLimit(
    to: FeedPoint,
    { surface, clearance }: FeedPathBounds,
    allowsBankWall: boolean,
): MachineFeedLimit | null {
    if (!surface) return null;
    const hit = measureShell(surface, to, curveHit);
    if (hit.clearance >= clearance || hit.tag === SurfaceTag.Floor) return null;
    if (
        allowsBankWall &&
        hit.tag === SurfaceTag.Wall &&
        hit.feature === PlaneBit.sideFar
    )
        return null;
    const { feature } = hit;
    if (
        feature &
        (PlaneBit.roof |
            PlaneBit.bevelOrange |
            PlaneBit.bevelBlue |
            PlaneBit.bevelNear |
            PlaneBit.bevelFar)
    )
        return feature === PlaneBit.roof
            ? MachineFeedLimit.Roof
            : MachineFeedLimit.TopEdge;
    if (feature & (PlaneBit.endOrange | PlaneBit.endBlue))
        return MachineFeedLimit.EndWall;
    if (feature & (PlaneBit.sideNear | PlaneBit.sideFar))
        return MachineFeedLimit.SideWall;
    return MachineFeedLimit.CornerWall;
}

interface FeedPathOptions {
    launch: MachineLaunch;
    targetDepth: number;
    banking: boolean;
    bounds: FeedPathBounds;
    gravity: number;
    drag: number;
    bounce: number;
    tickSeconds: number;
}

/** Steps only the intended path. The engine applies gravity, then drag,
 *  then movement each tick. Allow the requested side-wall contact and use
 *  its restitution for the remainder of that tick. */
function readFeedPathLimit({
    launch,
    targetDepth,
    banking,
    bounds,
    gravity,
    drag,
    bounce,
    tickSeconds,
}: FeedPathOptions): MachineFeedLimit | null {
    const at = { ...launch.position, x: -Math.abs(launch.position.x) };
    const next = { ...at };
    const segment = { from: at, to: next, bounds, allowsBankWall: false };
    let across = Math.abs(launch.velocity.x);
    let up = launch.velocity.y;
    let sideways = launch.velocity.z;
    let banked = !banking;
    while (at.x < targetDepth && at.y > bounds.clearance) {
        up -= gravity * tickSeconds;
        const kept =
            1 / (1 + drag * measureLength(across, up, sideways) * tickSeconds);
        across *= kept;
        up *= kept;
        sideways *= kept;

        let left = tickSeconds;
        while (left > 0) {
            const aimAt = (targetDepth - at.x) / across;
            const floorAt = up < 0 ? (bounds.clearance - at.y) / up : Infinity;
            const bankAt =
                !banked && sideways > 0
                    ? (bounds.bankWall - at.z) / sideways
                    : Infinity;
            const elapsed = Math.min(left, aimAt, floorAt, bankAt);
            next.x = at.x + across * elapsed;
            next.y = at.y + up * elapsed;
            next.z =
                elapsed === bankAt
                    ? bounds.bankWall
                    : at.z + sideways * elapsed;
            // Allow the intended contact and the short retreat out of its buffer.
            segment.allowsBankWall =
                banking && (!banked || at.z >= bounds.sideWall);
            const blockedBy = readFeedSegmentLimit(segment);
            if (blockedBy) return blockedBy;
            if (elapsed === bankAt) {
                sideways *= -bounce;
                banked = true;
            }
            if (elapsed === floorAt)
                return banked && next.x > bounds.netHalf + bounds.clearance
                    ? null
                    : MachineFeedLimit.Floor;
            if (elapsed === aimAt)
                return banked ? null : MachineFeedLimit.BankAngle;
            Object.assign(at, next);
            left -= elapsed;
        }
    }
    return null;
}

/** The machine's launch for a feed: its height, its speed and the part
 *  of it upwards, and how far before the net it stands, each clamped to
 *  the court and the speed cap, with the limits that clamped them. */
export function readFeedLaunch(
    kind: MachineFeedKind,
    court: ArenaNumbers,
    tuning: Readonly<Tuning>,
    /** The bank's solved speed, which has no slider. */
    solvedSpeed?: number,
) {
    const keys = machineFeedKeys[kind];
    const banking = kind === MachineFeedKind.OffWall;
    const limits: MachineFeedLimit[] = [];
    const radius = tuning.ballRadius;
    const clear = radius + feedClearanceMargin;
    const launchRoof = court.roofHeight - 2 * radius;
    //  A wall's join to its top edge or the roof is curved where the
    //  curve's radius is larger than the ball's: the ball's centre meets
    //  the flat wall only below where that curve starts.
    const curve = readCurveRadius(court);
    const bend = Math.max(radius, curve);
    // At side wall contact the ball's centre is one radius from the wall.
    // Keep the arc below the angled face there so the bounce comes off the wall,
    // tan(22.5°) = √2 - 1 of the bend below the crease.
    const bankRoof = !banking
        ? Infinity
        : court.topEdge > 0
          ? court.roofHeight -
            court.topEdge / Math.SQRT2 +
            bend -
            (bend + feedClearanceMargin) * Math.SQRT2 -
            feedBoundInset
          : curve > radius
            ? court.roofHeight - curve - feedClearanceMargin - feedBoundInset
            : Infinity;
    const ceiling = Math.min(launchRoof, bankRoof);
    const ceilingLimit =
        bankRoof < launchRoof && court.topEdge > 0
            ? MachineFeedLimit.TopEdge
            : MachineFeedLimit.Roof;
    const height = tuning[keys.height];
    const launchFloor = clear + feedBoundInset;
    const y = Math.min(Math.max(height, launchFloor), ceiling);
    if (height < launchFloor) limits.push(MachineFeedLimit.Floor);

    const requestedSpeed = keys.speed ? tuning[keys.speed] : solvedSpeed;
    //  As for `readMachineFeed`'s bank depth, the kind is a value here.
    if (requestedSpeed === undefined)
        throw new Error(
            `readFeedLaunch: the ${kind} feed's speed is solved for its landing, so give the solved speed.`,
        );
    const speed = Math.min(
        requestedSpeed,
        tuning.ballSpeedCap - speedCapClearance,
    );
    if (requestedSpeed > tuning.ballSpeedCap)
        limits.push(MachineFeedLimit.SpeedCap);
    const requestedAngle = tuning[keys.angle];
    const requestedRise = speed * sine(requestedAngle * degreesToRadians);
    // Without drag the climb is higher, so this also bounds the stepped flight.
    const rise = Math.min(
        requestedRise,
        Math.sqrt(2 * tuning.ballGravity * (ceiling - y)),
    );
    if (height > ceiling || rise < requestedRise) limits.push(ceilingLimit);

    const netHalf = court.netThickness / 2;
    const launchDepth = Math.max(feedFromNet, netHalf + clear + feedBoundInset);
    return {
        limits,
        y,
        speed,
        rise,
        requestedRise,
        requestedAngle,
        launchDepth,
    };
}

/** A launch's height, speed and the part of it upwards, as
 *  `readFeedLaunch` clamps them. */
export type FeedLaunch = Pick<
    ReturnType<typeof readFeedLaunch>,
    "y" | "speed" | "rise"
>;

interface FeedReachOptions {
    launch: FeedLaunch;
    /** The height of the ball's centre where it meets the floor. */
    floor: number;
    gravity: number;
    /** The flight's quadratic drag, as `flight` stores it. */
    drag: number;
    tickSeconds: number;
}

/** How far across the floor a launch carries before the ball's centre
 *  comes down to `floor`, stepped as the engine steps a flight: gravity,
 *  then the quadratic drag on the whole speed, then the move, a tick at a
 *  time, and the last tick cut where it crosses. */
export function readFeedReach({
    launch: { y, speed, rise },
    floor,
    gravity,
    drag,
    tickSeconds,
}: FeedReachOptions) {
    let height = y;
    let across = Math.sqrt(Math.max(0, speed * speed - rise * rise));
    let up = rise;
    let reach = 0;
    for (;;) {
        up -= gravity * tickSeconds;
        const kept = 1 / (1 + drag * measureLength(across, up) * tickSeconds);
        across *= kept;
        up *= kept;
        const next = height + up * tickSeconds;
        if (next <= floor)
            return (
                reach +
                (across * tickSeconds * (height - floor)) / (height - next)
            );
        height = next;
        reach += across * tickSeconds;
    }
}

interface BankReachOptions extends FeedReachOptions {
    /** The launch's sideways distance to the bank wall over its distance
     *  across, and the bounce that scales the sideways speed there. */
    sidewaysPerAcross: number;
    approach: number;
    bounce: number;
}

/** How far across the floor a banked launch carries before the ball's
 *  centre comes down to `floor`. Unfolded at the bank, the path across the
 *  floor is straight and keeps its speed along it, as `readBankApproach`
 *  says; only the drag, which reads the ball's true speed, changes there.
 *  Stepped as `readFeedReach` steps a flight. */
function readBankReach({
    launch: { y, speed, rise },
    floor,
    gravity,
    drag,
    tickSeconds,
    sidewaysPerAcross,
    approach,
    bounce,
}: BankReachOptions) {
    const horizontal = Math.sqrt(Math.max(0, speed * speed - rise * rise));
    let across = horizontal / Math.sqrt(1 + sidewaysPerAcross ** 2);
    let sideways = across * sidewaysPerAcross;
    let height = y;
    let up = rise;
    let reach = 0;
    let travelled = 0;
    for (;;) {
        up -= gravity * tickSeconds;
        const trueSideways =
            travelled >= approach ? sideways * bounce : sideways;
        const kept =
            1 /
            (1 + drag * measureLength(across, up, trueSideways) * tickSeconds);
        across *= kept;
        up *= kept;
        sideways *= kept;
        const next = height + up * tickSeconds;
        if (next <= floor)
            return (
                reach +
                (across * tickSeconds * (height - floor)) / (height - next)
            );
        height = next;
        reach += across * tickSeconds;
        travelled += sideways * tickSeconds;
    }
}

interface BankSpeedOptions extends Omit<BankReachOptions, "launch"> {
    /** The launch at a speed, as `readFeedLaunch` clamps it. */
    launchAt: (speed: number) => FeedLaunch;
    /** How far across the court the aim line is from the machine. */
    run: number;
    /** The fastest launch the speed cap allows. */
    fastest: number;
}

/** The launch speed that brings a bank down on its aim line, or the bound
 *  that stops it: the speed cap where a faster launch would reach, the
 *  floor where no speed does. A faster launch carries farther at the
 *  slider's angle, so halve the bracket. */
function solveBankSpeed({
    launchAt,
    run,
    fastest,
    ...reach
}: BankSpeedOptions) {
    const carry = (speed: number) =>
        readBankReach({ ...reach, launch: launchAt(speed) });
    if (carry(fastest) < run)
        return carry(fastest * unreachableSpeedFactor) < run
            ? MachineFeedLimit.Floor
            : MachineFeedLimit.SpeedCap;
    let low = 0;
    let high = fastest;
    for (let round = 0; round < speedSolveRounds; round++) {
        const speed = (low + high) / 2;
        if (carry(speed) < run) low = speed;
        else high = speed;
    }
    return high;
}

interface FeedNetOptions {
    launch: Pick<
        ReturnType<typeof readFeedLaunch>,
        "y" | "speed" | "rise" | "launchDepth"
    >;
    /** How far past the net the feed is aimed, as `aimX` gives it. */
    targetDepth: number;
    /** How far along the net it is aimed, as `aimZ` gives it. */
    targetZ: number;
    court: ArenaNumbers;
    tuning: Readonly<Tuning>;
    tickSeconds: number;
}

interface FeedVelocityOptions {
    launch: Pick<FeedLaunch, "speed" | "rise">;
    /** How far across the court the aim is from the machine. */
    run: number;
    /** How far along the net it is. */
    travel: number;
    /** -1 for a machine on the far side of +x. */
    sideSign: -1 | 1;
}

/** A feed's launch velocity aimed `run` across the court and `travel`
 *  along it from the machine: the launch's speed along the floor split
 *  between the two, and its rise. */
function readFeedVelocity({
    launch: { speed, rise },
    run,
    travel,
    sideSign,
}: FeedVelocityOptions) {
    const horizontal = Math.sqrt(speed * speed - rise * rise);
    const horizontalScale = horizontal / measureLength(run, travel);
    return {
        x: sideSign * horizontalScale * run,
        y: rise,
        z: horizontalScale * travel,
    };
}

/** Whether a feed that does not bank, launched as `launch` and aimed as
 *  the machine aims it, clears the net and comes down past it: the
 *  trace's own net sweep and floor rule on the trace's own steps, the
 *  same arithmetic to the last digit, with no wall. */
export function isFeedClearOfNet({
    launch,
    targetDepth,
    targetZ,
    court,
    tuning,
    tickSeconds,
}: FeedNetOptions) {
    const clearance = tuning.ballRadius + feedClearanceMargin;
    const bounds = {
        netHalf: court.netThickness / 2,
        netTop: court.netHeight,
        clearance,
    };
    const past = bounds.netHalf + clearance;
    const { drag } = flight({
        drag: tuning.ballDrag,
        restitution: tuning.ballBounce,
    });
    const velocity = readFeedVelocity({
        launch,
        run: launch.launchDepth + targetDepth,
        travel: targetZ,
        sideSign: 1,
    });
    let across = Math.abs(velocity.x);
    let up = velocity.y;
    let sideways = velocity.z;
    const at = { x: -launch.launchDepth, y: launch.y, z: 0 };
    const next = { ...at };
    //  Past the net and its clearance, the sweep finds nothing more.
    while (at.x <= past) {
        up -= tuning.ballGravity * tickSeconds;
        const kept =
            1 / (1 + drag * measureLength(across, up, sideways) * tickSeconds);
        across *= kept;
        up *= kept;
        sideways *= kept;
        const floorAt = up < 0 ? (clearance - at.y) / up : Infinity;
        const elapsed = Math.min(tickSeconds, floorAt);
        next.x = at.x + across * elapsed;
        next.y = at.y + up * elapsed;
        if (hitsNet(at, next, bounds)) return false;
        if (elapsed === floorAt) return next.x > past;
        Object.assign(at, next);
    }
    return true;
}

interface FeedSideOptions {
    kind: MachineFeedKind;
    court: ArenaNumbers;
    tuning: Readonly<Tuning>;
    /** How far from the net the aim line is. */
    targetDepth: number;
    /** The lane the target's slider is measured from, 0 for the centre
     *  line. */
    laneZ?: number;
}

/** The side targets a feed can come down at on its aim line: a curve's
 *  radius off the side walls and the corner walls, and within the
 *  target's slider. No target fits where `targetLimit` is below 0. */
export function readFeedSideRange({
    kind,
    court,
    tuning,
    targetDepth,
    laneZ = 0,
}: FeedSideOptions) {
    //  At the aim line the ball comes down by the car, where a curve
    //  keeps its centre the curve's radius off each wall.
    const bend = Math.max(tuning.ballRadius, readCurveRadius(court));
    const landClear = bend + feedClearanceMargin;
    const landSide = court.width / 2 - landClear;
    const cornerLimit =
        court.cornerCut > 0
            ? court.length / 2 +
              court.width / 2 -
              court.cornerCut -
              landClear * Math.SQRT2 -
              targetDepth
            : Infinity;
    const targetLimit = Math.min(landSide, cornerLimit) - feedBoundInset;
    const slider = tuningEntries[machineFeedKeys[kind].target];
    return {
        landSide,
        cornerLimit,
        targetLimit,
        /** The widest side target by the side walls alone. */
        sideBound: landSide - feedBoundInset,
        /** The most a landing's side and depth from the net add up to by
         *  the corner walls alone: Infinity on a court with none. */
        cornerBound: cornerLimit + targetDepth - feedBoundInset,
        firstTarget: Math.max(-targetLimit, laneZ + slider.min),
        lastTarget: Math.min(targetLimit, laneZ + slider.max),
    };
}

/** A banked feed's distances, each from the launch: across the court to
 *  the aim line and to the bank, and sideways after the bank, unfolded. */
interface BankRun {
    run: number;
    toBank: number;
    afterBank: number;
}

/** The sideways distance from the launch to the bank wall that puts the
 *  bank `toBank` along a feed's `run`, both measured from the launch
 *  across the court. Drag slows the ball along its path and keeps its
 *  heading, and the bank keeps the speed across and scales the speed
 *  sideways, so with the sideways distance after the bank divided by the
 *  bounce, `afterBank`, the unfolded path is a straight line: the bank
 *  falls at the share of the run that the approach is of the whole
 *  sideways travel. Infinity where the bank lies at or past the aim. */
function readBankApproach({ run, toBank, afterBank }: BankRun) {
    if (toBank >= run) return Infinity;
    return (toBank * afterBank) / (run - toBank);
}

/** Decides the feed on the drill's aim line, `aimX`. A bank target must
 *  fit the slider, the court and the allowed angle before its path is
 *  traced. */
export function readMachineFeed({
    kind,
    aimX,
    aimZ,
    laneZ = 0,
    bankFromNet,
    court,
    tuning,
    tickSeconds = 1 / 60,
}: MachineFeedOptions): MachineFeed {
    const keys = machineFeedKeys[kind];
    const banking = kind === MachineFeedKind.OffWall;
    //  The drill picks the feed's kind as it runs, so the options' type
    //  cannot tie the bank depth to it.
    if (banking && bankFromNet === undefined)
        throw new Error(
            "readMachineFeed: an off-the-wall feed banks where bankFromNet asks, so give it.",
        );
    //  A bank's speed is solved below, and its height and depth do not
    //  depend on it.
    const placed = readFeedLaunch(kind, court, tuning, banking ? 0 : undefined);
    const { limits, y, launchDepth } = placed;
    let { speed, rise, requestedRise } = placed;
    const { requestedAngle } = placed;
    const halfLength = court.length / 2;
    const halfWidth = court.width / 2;
    const radius = tuning.ballRadius;
    const clear = radius + feedClearanceMargin;
    const roof = court.roofHeight - clear;
    const bend = Math.max(radius, readCurveRadius(court));
    const netHalf = court.netThickness / 2;
    const targetDepth = Math.abs(aimX);
    const sideSign: -1 | 1 = aimX < 0 ? -1 : 1;
    const endWall = halfLength - clear;
    const sideWall = halfWidth - clear;
    const corner =
        court.cornerCut > 0
            ? halfLength + halfWidth - court.cornerCut - clear * Math.SQRT2
            : Infinity;
    const wallZ = halfWidth - radius;
    const requestedTarget = aimZ ?? laneZ + tuning[keys.target];
    const { restitution: bounce } = flight({
        drag: tuning.ballDrag,
        restitution: tuning.ballBounce,
    });
    const { landSide, cornerLimit, targetLimit, firstTarget, lastTarget } =
        readFeedSideRange({ kind, court, tuning, targetDepth, laneZ });
    //  A bank solves its launch for the target the side walls and the
    //  slider fit, so the launch and the landing are one solve.
    const fittedTarget = Math.min(
        Math.max(requestedTarget, firstTarget),
        lastTarget,
    );
    const solvedBankZ = banking
        ? wallZ -
          readBankApproach({
              run: launchDepth + targetDepth,
              toBank: launchDepth + (bankFromNet ?? 0),
              afterBank: (wallZ - fittedTarget) / bounce,
          })
        : 0;
    //  A bank with no straight path, or one whose launch stands past a side
    //  wall, holds the ball inside the walls: at the nearer one, or the far
    //  one where no path exists.
    const isBankReachable =
        Number.isFinite(solvedBankZ) && Math.abs(solvedBankZ) <= sideWall;
    const bankZ = Number.isFinite(solvedBankZ)
        ? Math.min(Math.max(solvedBankZ, -sideWall), sideWall)
        : -sideWall;
    //  Inside the corner walls on whichever side the launch stands.
    const z = banking
        ? Math.sign(bankZ) *
          Math.min(Math.abs(bankZ), corner - launchDepth - feedBoundInset)
        : 0;
    if (banking && z !== bankZ) limits.push(MachineFeedLimit.CornerWall);

    const readout = {
        position: { x: -sideSign * launchDepth, y, z },
        limits,
        targetX: aimX,
        intervalSeconds: tuning[keys.interval],
    };
    const hold = (blockedBy: MachineFeedLimit): MachineFeed => ({
        ...readout,
        blockedBy,
        targetZ: null,
    });
    //  At the aim line the ball comes down by the car, where a curve
    //  keeps its centre the curve's radius off each wall.
    const landClear = bend + feedClearanceMargin;
    if (targetDepth >= halfLength - landClear)
        return hold(MachineFeedLimit.EndWall);

    if (targetLimit < 0) return hold(MachineFeedLimit.CornerWall);
    if (banking && !isBankReachable) return hold(MachineFeedLimit.BankAngle);
    if (Math.abs(requestedTarget) > targetLimit) {
        const limit =
            landSide <= cornerLimit
                ? MachineFeedLimit.SideWall
                : MachineFeedLimit.CornerWall;
        if (!limits.includes(limit)) limits.push(limit);
    }
    const run = launchDepth + targetDepth;
    const approach = wallZ - z;
    const { drag } = flight({
        drag: tuning.ballDrag,
        restitution: tuning.ballBounce,
    });
    //  With no bounce, nothing comes off the wall towards the lane.
    if (banking && (bounce === 0 || firstTarget > lastTarget))
        return hold(MachineFeedLimit.BankAngle);
    const targetZ = Math.min(
        Math.max(requestedTarget, firstTarget),
        lastTarget,
    );
    const travel = banking ? approach + (wallZ - targetZ) / bounce : targetZ;
    //  The bank falls at the approach's share of the unfolded run. A launch
    //  the corner moved can bank short of the net, on the machine's half.
    const bankX = readout.position.x + (sideSign * run * approach) / travel;
    if (banking && sideSign * bankX < netHalf)
        return hold(MachineFeedLimit.BankAngle);
    if (banking) {
        //  The unfolded path is fixed, so the speed alone sets where the
        //  ball comes down along it: solve it for the aim line, where the
        //  lane is. A softer wall sends more of the speed sideways, so the
        //  same bank flies faster.
        const solved = solveBankSpeed({
            //  Past the cap only to ask whether any speed would reach.
            launchAt: (trial) =>
                readFeedLaunch(
                    kind,
                    court,
                    trial > tuning.ballSpeedCap
                        ? { ...tuning, ballSpeedCap: trial + 1 }
                        : tuning,
                    trial,
                ),
            run,
            fastest: tuning.ballSpeedCap - speedCapClearance,
            floor: radius,
            gravity: tuning.ballGravity,
            drag,
            tickSeconds,
            sidewaysPerAcross: travel / run,
            approach,
            bounce,
        });
        if (typeof solved !== "number") return hold(solved);
        const launch = readFeedLaunch(kind, court, tuning, solved);
        ({ speed, rise, requestedRise } = launch);
        for (const limit of launch.limits)
            if (!limits.includes(limit)) limits.push(limit);
    }
    const velocity = readFeedVelocity({
        launch: { speed, rise },
        run,
        travel,
        sideSign,
    });
    const topCut =
        court.topEdge > 0
            ? court.topEdge / Math.SQRT2 + clear * Math.SQRT2
            : -Infinity;
    const blockedBy = readFeedPathLimit({
        launch: { position: readout.position, velocity },
        targetDepth,
        banking,
        bounds: {
            clearance: clear,
            roof,
            endWall,
            sideWall,
            bankWall: wallZ,
            corner,
            netHalf,
            netTop: court.netHeight,
            topEnd: halfLength + court.roofHeight - topCut,
            topSide: halfWidth + court.roofHeight - topCut,
            ...(readCurveRadius(court) > 0
                ? { surface: buildArenaSurface(court) }
                : {}),
        },
        gravity: tuning.ballGravity,
        drag,
        bounce,
        tickSeconds,
    });
    if (blockedBy) return hold(blockedBy);
    return {
        ...readout,
        velocity,
        blockedBy: null,
        targetZ,
        speed,
        angleDegrees:
            rise < requestedRise
                ? (Math.PI / 2 - arcCosine(rise / speed)) / degreesToRadians
                : requestedAngle,
    };
}

/** The height a ball's centre tops out at, launched from `y` at
 *  `velocity`, stepped as the engine's flight steps it: gravity, then the
 *  quadratic drag on the whole speed, then the move, a tick at a time. */
export function readFlightApex(
    y: number,
    velocity: { x: number; y: number; z: number },
    gravity: number,
    drag: number,
    tickSeconds: number,
) {
    let height = y;
    let { x: across, y: rising, z: along } = velocity;
    while (rising > 0) {
        rising -= gravity * tickSeconds;
        const kept =
            1 / (1 + drag * measureLength(across, rising, along) * tickSeconds);
        across *= kept;
        rising *= kept;
        along *= kept;
        if (rising > 0) height += rising * tickSeconds;
    }
    return height;
}

/** The highest a ball launched straight up at `speed` climbs above where
 *  it started. */
function climbOf(
    speed: number,
    gravity: number,
    drag: number,
    tickSeconds: number,
) {
    return readFlightApex(
        0,
        { x: 0, y: speed, z: 0 },
        gravity,
        drag,
        tickSeconds,
    );
}

/** A bound the court put on the set's numbers. */
export enum MachineSetLimit {
    /** The set stands a ball's radius off the net wall. */
    Net = "net",
    /** The set stands a ball's radius inside the end wall and off the
     *  angled top edge's face. */
    EndWall = "end wall",
    /** The set tops out a ball's radius under the roof. */
    Roof = "roof",
    /** The launch is at least a radius off the floor and under the apex. */
    Launch = "launch height",
    /** The launch is at the ball's speed cap, so it tops out lower. */
    SpeedCap = "speed cap",
}

const limitOrder = Object.values(MachineSetLimit);

/** Metres the set keeps past a ball's radius off the walls and faces:
 *  the room's rounding of a launch, not a number to tune. */
const surfaceClearance = 0.01;

/** The set as the machine launches it, with the apex its centre reaches
 *  and every bound the court put on it, in `MachineSetLimit`'s order. */
export interface MachineSet extends MachineLaunch {
    apex: number;
    limits: MachineSetLimit[];
}

/** The machine's set at the net on the half `sideSign` names, -1 for
 *  orange: from `drillSetFromNet` off the net wall at
 *  `machineLaunchHeight`, straight up, so the ball's centre rises
 *  `setRise` over it under the ball's gravity and drag, as the room's
 *  `tickSeconds` steps them. The applied `court` bounds it: clear of the
 *  net, the end wall, its angled top edge and the roof by a ball's
 *  radius, launched under the apex, no faster than the speed cap. */
export function readMachineSet(
    tuning: Readonly<Tuning>,
    sideSign: -1 | 1,
    court: ArenaNumbers,
    tickSeconds = 1 / 60,
): MachineSet {
    const radius = tuning.ballRadius;
    const limits: MachineSetLimit[] = [];
    //  The ball's top stays a radius under the roof, clear of a touch.
    const ceiling = court.roofHeight - 2 * radius;
    const wanted =
        Math.max(tuning.machineLaunchHeight, radius) + tuning.setRise;
    if (wanted > ceiling) limits.push(MachineSetLimit.Roof);
    const target = Math.max(Math.min(wanted, ceiling), 2 * radius);
    const from = Math.min(
        Math.max(tuning.machineLaunchHeight, radius),
        target - radius,
    );
    if (from !== tuning.machineLaunchHeight)
        limits.push(MachineSetLimit.Launch);
    const climbOfSpeed = (speed: number) =>
        climbOf(speed, tuning.ballGravity, tuning.ballDrag, tickSeconds);
    //  The climb grows with the speed, so halve the bracket until the
    //  speed's climb meets the height to a millimetre.
    let low = 0;
    let high = 100;
    for (let round = 0; round < 40; round++) {
        const speed = (low + high) / 2;
        if (climbOfSpeed(speed) < target - from) low = speed;
        else high = speed;
    }
    let speed = (low + high) / 2;
    if (speed > tuning.ballSpeedCap) {
        speed = tuning.ballSpeedCap;
        limits.push(MachineSetLimit.SpeedCap);
    }
    const apex = from + climbOfSpeed(speed);
    //  The top edge's face is the plane where the distances to the wall
    //  and to the roof sum to topEdge / √2: the apex keeps a radius off it.
    //  A ball's radius off each face, and a little more, since the room
    //  quantizes the launch and a set grazing a face turns.
    const clear = radius + surfaceClearance;
    const fromFace =
        court.topEdge > 0
            ? court.length / 2 +
              court.roofHeight -
              apex -
              court.topEdge / Math.SQRT2 -
              clear * Math.SQRT2
            : Infinity;
    const nearest = court.netThickness / 2 + clear;
    //  The ball comes back down where it rose: off the end wall's foot
    //  curve, its centre the curve's radius in where that is larger.
    const fromEnd =
        court.length / 2 -
        Math.max(radius, readCurveRadius(court)) -
        surfaceClearance;
    const farthest = Math.max(nearest, Math.min(fromEnd, fromFace));
    if (tuning.drillSetFromNet < nearest) limits.push(MachineSetLimit.Net);
    if (tuning.drillSetFromNet > farthest) limits.push(MachineSetLimit.EndWall);
    const reach = Math.min(Math.max(tuning.drillSetFromNet, nearest), farthest);
    return {
        position: { x: sideSign * reach, y: from, z: 0 },
        velocity: { x: 0, y: speed, z: 0 },
        apex,
        limits: limitOrder.filter((limit) => limits.includes(limit)),
    };
}
