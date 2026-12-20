import {
    FlightTrait,
    measureLength,
    readCommands,
    readControlled,
    readFlight,
    readGameSeconds,
    readGameSecondsAfter,
    readLocalPlayer,
    readTickRate,
    readTrait,
    sendCommand,
    setTrait,
    TransformTrait,
    type AuthoritativeStep,
    type Entity,
    type PredictedEntity,
    type PredictedStep,
    type TraitRecord,
    type World,
} from "@spawnite/engine/core";
import {
    Quaternion,
    Vector3,
    type QuaternionLike,
    type Vector3Like,
} from "three";
import { readCourtCommands } from "../arena/courts";
import { CarTrait } from "../car/car";
import { findSideAt, readSideSign, Side, SideTrait } from "../rules/sides";
import type { Tuning } from "../tuning/defaults";
import { beginPracticeBallFeed } from "../practice/activityRoom";
import { PracticeActivity, readPracticeActivity } from "../practice/activity";
import { isProductionMatch, readAppliedTuning } from "../tuning/tuning";
import {
    BallTrait,
    findBall,
    launchBall,
    RallyPhase,
    RallyTrait,
} from "./ball";
import { measureDomeShare, placeSetBase, readSetDome } from "./setDome";
import { balls } from "./balls";
import {
    measureCarGap,
    readBlockedLift,
    readCarBox,
    type CarBox,
} from "./contact";
import {
    clampToFlatFloor,
    isInsideCourtVolume,
    readArenaNumbers,
    readBallFacetPlanes,
    type FacetPlane,
} from "../arena/dimensions";
import {
    buildArenaSurface,
    makeSurfaceHit,
    measureShell,
    readCurveRadius,
    SurfaceTag,
    type ArenaSurface,
} from "../arena/surface";
import { FeedBallRefusal, SetRefusal } from "./refusals";

//  The set: a press of F with a slow ball in the dome above the car
//  lifts it on the setter's side, straight up from close, or keeping a cut
//  share of its speed across from further. The press is a predicted
//  command the room resolves with the hits. The pure rule comes first,
//  then the press on the room and the page.

export { SetRefusal };

/** How close the press caught the ball. */
export enum SetTier {
    /** Within the clean reach: straight up, to the clean height. */
    Clean = "clean",
    /** Past it: lower, keeping a share of its speed across. */
    Loose = "loose",
}

/** The ball center's tier at this horizontal distance and height from the
 *  base. Allow for subtraction of world positions at a shared boundary. */
export function readSetTier(
    across: number,
    above: number,
    tuning: Readonly<Tuning>,
    radius = tuning.ballRadius,
) {
    const fits = (reach: number) =>
        measureDomeShare(across, above, readSetDome(reach, tuning, radius)) <=
        1 + 1e-12;
    if (fits(tuning.setCleanReach)) return SetTier.Clean;
    return fits(tuning.setReach) ? SetTier.Loose : null;
}

/** What a press meets, read where it resolves. */
export interface SetPress {
    nowSeconds: number;
    /** The car's set is ready from these game seconds. */
    readyAtSeconds: number;
    /** The ball has landed, or lands within the interval, or the rally is
     *  over. */
    isDead: boolean;
    /** A match plays the ball and did not seat the car. */
    isUnseated: boolean;
    /** The serve has not left, and it is another car's to play: only
     *  the server takes the ball, held or set, until its serve. */
    isOthersServe: boolean;
    /** The setter's side has used its set in this possession. */
    isSideSpent: boolean;
    /** The ball's centre is not clear of the net on the setter's side, as
     *  `isClearOfNet` reads it. */
    isAtNet: boolean;
    /** The set would rise straight up into the setter's own box, as
     *  `isRiseIntoCar` reads it. */
    isIntoCar: boolean;
    /** The dome containing the ball center, or null outside both. */
    tier: SetTier | null;
    /** The ball's speed, metres a second. */
    ballSpeed: number;
}

/** What a press does: a set of a tier, or a refusal, which costs the whiff's
 *  cooldown where `isWhiff` says so. */
export type SetDecision =
    { tier: SetTier } | { refusal: SetRefusal; isWhiff: boolean };

/** Decides `press`: a press that cannot set, or that the side has no set
 *  left for, costs nothing, and one that finds no ball in reach, or one too
 *  fast, costs the whiff. */
export function decideSetPress(
    press: SetPress,
    tuning: Readonly<Tuning>,
): SetDecision {
    if (press.nowSeconds < press.readyAtSeconds)
        return { refusal: SetRefusal.SetCooling, isWhiff: false };
    if (press.isDead) return { refusal: SetRefusal.DeadBall, isWhiff: false };
    if (press.isUnseated)
        return { refusal: SetRefusal.NotInMatch, isWhiff: false };
    if (press.isOthersServe)
        return { refusal: SetRefusal.HeldServe, isWhiff: false };
    if (press.isSideSpent)
        return { refusal: SetRefusal.SideSetSpent, isWhiff: false };
    const tier = press.isAtNet || press.isIntoCar ? null : press.tier;
    if (!tier) return { refusal: SetRefusal.OutOfReach, isWhiff: true };
    if (press.ballSpeed > tuning.setFastestBall)
        return { refusal: SetRefusal.BallTooFast, isWhiff: true };
    return { tier };
}

/** The height a set of `tier` tops out at from a ball at `ballY`: its
 *  tier's rise over the ball, the same pop at any height, never above the
 *  roof at `roofHeight` less the ball's radius and the margin. Below the
 *  ball, the set launches level. */
export function readSetApex(
    ballY: number,
    tier: SetTier,
    tuning: Readonly<Tuning>,
    roofHeight: number,
) {
    const rise = tier === SetTier.Clean ? tuning.setRise : tuning.setLooseRise;
    return Math.min(
        ballY + rise,
        roofHeight - tuning.ballRadius - tuning.setRoofMargin,
    );
}

/** Whether a ball of `ballRadius` at `ballPosition`, lifted straight up
 *  by as much as `rise`, would meet `box` on the setter's car at
 *  `carPosition` turned by `carRotation`: a ball under the car's body, or
 *  under its edge by less than the ball's radius, read in the car's own
 *  pose, so under a tilted, upside-down or wall-riding car too. Such a set
 *  is out of reach, since the car's body would knock it back down. A ball
 *  that rises away from the box, as from the roof or the hood, or along
 *  it, as pressed against the side or the nose's face, is free. */
export function isRiseIntoCar(
    carPosition: Vector3Like,
    carRotation: QuaternionLike,
    ballPosition: Vector3Like,
    ballRadius: number,
    rise: number,
    box: CarBox = readCarBox(),
) {
    if (rise <= 0) return false;
    //  The quick clear cases, as for the set ring's every frame: a ball
    //  whose rise passes farther across from the box's centre than its
    //  corners reach and its own radius, starts above every corner, or
    //  tops out below every corner, meets nothing.
    const [halfX, halfY, halfZ] = box.halves;
    const corner = Math.sqrt(halfX * halfX + halfY * halfY + halfZ * halfZ);
    boxTurn
        .set(carRotation.x, carRotation.y, carRotation.z, carRotation.w)
        .normalize();
    boxAt
        .set(box.centre.x, box.centre.y, box.centre.z)
        .applyQuaternion(boxTurn)
        .add(carPosition);
    const acrossX = ballPosition.x - boxAt.x;
    const acrossZ = ballPosition.z - boxAt.z;
    const across = Math.sqrt(acrossX * acrossX + acrossZ * acrossZ);
    if (
        across >= corner + ballRadius ||
        ballPosition.y >= boxAt.y + corner + ballRadius ||
        ballPosition.y + rise + ballRadius <= boxAt.y - corner
    )
        return false;
    const gap = measureCarGap(
        carPosition,
        carRotation,
        ballPosition,
        ballRadius,
        box,
    );
    return (
        readBlockedLift(
            carPosition,
            carRotation,
            box,
            ballPosition,
            ballRadius,
            gap < 0 ? gap - setGraze : 0,
            rise,
        ) !== null
    );
}

/** Metres a set's rise may sink a ball the press found inside the
 *  setter's box deeper still and be free: a ball pressed into the car's
 *  side or nose rises along the face, about a tenth of a millimetre
 *  deeper as it climbs onto it from the box's lower edge. A ball found
 *  clear is free only where its rise never enters the box. */
const setGraze = 0.001;

//  Scratch, written in place.
const boxTurn = new Quaternion();
const boxAt = new Vector3();
const base = new Vector3();

/** What a set's flight is stepped by: the ball's pull, drag and size, the
 *  court's walls as the arena builds them, the net wall's thickness and
 *  the tick. */
export interface SetCourt {
    /** Metres a second squared, downward. */
    gravity: number;
    drag: number;
    radius: number;
    /** The end wall's distance from the net plane. */
    halfLength: number;
    /** The side wall's distance from the court's middle line. */
    halfWidth: number;
    /** How far each 45° corner wall cuts in along both walls, 0 for
     *  none. */
    cornerCut: number;
    /** The 45° face along each wall's top edge, metres across, 0 for
     *  none. */
    topEdge: number;
    netThickness: number;
    roofHeight: number;
    tickSeconds: number;
    /** The court's surface where its walls curve, which the set keeps off
     *  as it keeps off the faces; none on a flat court. */
    surface?: ArenaSurface;
    /** The inner faces of the ball's facets, which the flight meets in
     *  place of the curves; none on a flat court. */
    facets?: readonly FacetPlane[];
}

/** Where a set's flight goes, stepped to its landing. */
export interface SetPath {
    /** The highest the ball's centre rises. */
    apex: number;
    /** The nearest the ball's centre comes to the net plane, on the
     *  setter's side: below 0, it crossed. */
    nearestToNet: number;
    /** Whether it comes within `setClearance` of a wall, a corner wall,
     *  a top edge or the roof, or nearer to one than it started. */
    touches: boolean;
    /** Where the ball's centre comes down to the floor, measured from the
     *  net plane into the setter's half; Infinity where it stays up. */
    landFromNet: number;
    /** The ball's centre's z where it comes down to the floor. */
    landAcross: number;
    /** The seconds stepped, to the landing where it lands. */
    seconds: number;
}

/** Metres a set keeps off every wall, corner wall, top edge and the roof,
 *  and past the net's line: room for the launch's rounding and for the
 *  engine's sweep within a tick, so the engine's flight meets nothing the
 *  trace's ticks missed. */
const setClearance = 0.05;

/** The longest a set is stepped. */
const tracedSeconds = 20;

/** Every tick a set's trace has stepped since the module loaded, so a
 *  bot counts a solve's work against its tick's share. */
let tracedTicks = 0;
/** The count of traced ticks a capped solve stops at, and whether it
 *  stopped there. */
let traceDeadline = Infinity;
let isTraceCut = false;

/** The ticks every set's trace has stepped so far. */
export function readTracedTicks() {
    return tracedTicks;
}

/** A wall's inner face as the ball's centre meets it, in the setter's
 *  frame, x measured into the setter's half: the centre stays where
 *  `normal · centre` is at most `reach`. */
interface Face {
    normal: Vector3;
    reach: number;
}

/** The faces of the setter's half a set must keep off: its end wall, both
 *  side walls, the roof, the two corner walls and the top edges, each
 *  offset by the ball's radius, as `arena/dimensions.ts` builds them. */
function readFaces(court: SetCourt): Face[] {
    const { halfLength, halfWidth, cornerCut, topEdge, roofHeight, radius } =
        court;
    const root = Math.SQRT1_2;
    const face = (x: number, y: number, z: number, reach: number) => ({
        normal: new Vector3(x, y, z),
        reach,
    });
    const faces: Face[] = [
        face(1, 0, 0, halfLength - radius),
        face(0, 0, 1, halfWidth - radius),
        face(0, 0, -1, halfWidth - radius),
        face(0, 1, 0, roofHeight - radius),
    ];
    if (cornerCut > 0)
        for (const z of [1, -1])
            faces.push(
                face(
                    root,
                    0,
                    z * root,
                    (halfLength + halfWidth - cornerCut) * root - radius,
                ),
            );
    if (topEdge > 0) {
        const cut = topEdge * root;
        faces.push(
            face(
                root,
                root,
                0,
                (halfLength + roofHeight - cut) * root - radius,
            ),
        );
        for (const z of [1, -1])
            faces.push(
                face(
                    0,
                    root,
                    z * root,
                    (halfWidth + roofHeight - cut) * root - radius,
                ),
            );
    }
    return faces;
}

/** A facet whose normal points down more than this is a toe: the floor's
 *  edge tilted 1°. */
const toeUp = 0.99;

/** Each court's facet faces, by the planes it was read with. */
const facetFaces = new WeakMap<readonly FacetPlane[], Face[]>();

/** The inner faces of the ball's facets in the setter's half on a curved
 *  court, before the ball's radius: what the flight meets in place of the
 *  curves. The court is the same either side of the net, so the blue
 *  half's facets, +x into the half, are every setter's. A toe is left to
 *  the landing's own check, since a set lands beside it. */
function readFacetFaces(court: SetCourt): readonly Face[] {
    const planes = court.facets;
    if (!planes) return [];
    let faces = facetFaces.get(planes);
    if (!faces) {
        faces = planes
            .filter(({ normal }) => normal[0] > -1e-9 && normal[1] > -toeUp)
            .map(({ normal, reach }) => ({
                normal: new Vector3(...normal),
                reach,
            }));
        facetFaces.set(planes, faces);
    }
    return faces;
}

/** Whether a ball's centre at `x` is clear of the net on the side of
 *  `sideSign`, -1 for orange: its radius, half the net wall and the
 *  clearance off the plane. A ball nearer stands over the net's top, where
 *  every set would touch the net, or past it. */
export function isClearOfNet(
    x: number,
    sideSign: -1 | 1,
    radius: number,
    netThickness: number,
) {
    return sideSign * x >= radius + netThickness / 2 + setClearance;
}

//  Scratch for the curve's query, written in place.
const curveHit = makeSurfaceHit();
const curvePoint = { x: 0, y: 0, z: 0 };
const landing = new Vector3();

/** How far the ball's surface stands off the court's curves at `at`, in
 *  the setter's frame: Infinity where the floor alone is nearest, which a
 *  set comes down to. */
function measureCurveGap(court: SetCourt, sideSign: -1 | 1, at: Vector3) {
    if (!court.surface) return Infinity;
    curvePoint.x = sideSign * at.x;
    curvePoint.y = at.y;
    curvePoint.z = at.z;
    const hit = measureShell(court.surface, curvePoint, curveHit);
    return hit.tag === SurfaceTag.Floor
        ? Infinity
        : hit.clearance - court.radius;
}

/** Steps a launch at `velocity` from `from` as the ball's flight steps a
 *  tick in the air, gravity, then drag, then the move, to its landing,
 *  noting whether it comes near a face of the setter's half. A set touches
 *  nothing before the floor, so its flight in the air is all there is to
 *  step. `sideSign` is the setter's side, -1 for orange. With `toApex`, it
 *  stops at the top.
 *  ponytail: the set, serve and ball machine each copy the engine's
 *  free-flight step. A public API to step a launch would replace all three. */
export function traceSetFlight(
    from: Vector3Like,
    velocity: Vector3Like,
    court: SetCourt,
    sideSign: -1 | 1,
    { toApex = false } = {},
): SetPath {
    const { gravity, drag, radius, tickSeconds } = court;
    const faces = toApex ? [] : readFaces(court);
    //  x measured into the setter's half, from the net plane.
    const at = new Vector3(sideSign * from.x, from.y, from.z);
    const moving = new Vector3(sideSign * velocity.x, velocity.y, velocity.z);
    //  Each face's least gap: the clearance, or the start's own where the
    //  ball is nearer already.
    const least = faces.map(({ normal, reach }) =>
        Math.min(setClearance, reach - normal.dot(at)),
    );
    const curve = toApex ? 0 : (court.surface?.radius ?? 0);
    const leastCurve = Math.min(
        setClearance,
        curve > 0 ? measureCurveGap(court, sideSign, at) : Infinity,
    );
    const facets = curve > 0 ? readFacetFaces(court) : [];
    const leastFacet = facets.map(({ normal, reach }) =>
        Math.min(setClearance, reach - radius - normal.dot(at)),
    );
    let apex = at.y;
    let nearest = at.x;
    let touches = false;
    let landFromNet = Infinity;
    let isLanded = false;
    let elapsed = 0;
    for (; elapsed < tracedSeconds; elapsed += tickSeconds) {
        if (tracedTicks >= traceDeadline) {
            isTraceCut = true;
            break;
        }
        tracedTicks++;
        moving.y -= gravity * tickSeconds;
        if (drag > 0)
            moving.multiplyScalar(
                1 / (1 + drag * moving.length() * tickSeconds),
            );
        if (toApex && moving.y <= 0) break;
        at.addScaledVector(moving, tickSeconds);
        //  In the tick it comes down through its radius's height, the
        //  flight lands where the centre crossed it and goes no lower, so
        //  the faces, the net's margin and the landing are read there: a
        //  whole tick's fall under the floor would meet the curve's lowest
        //  facet, and its move across would pass the margin. A ball already
        //  under it lands at the tick's start, and one level with the floor
        //  or rising runs on along it, as the engine's sweep does.
        const isDown = at.y <= radius && moving.y < 0;
        const back = isDown
            ? Math.max((radius - at.y) / moving.y, -tickSeconds)
            : 0;
        const probe = isDown
            ? landing.copy(at).addScaledVector(moving, back)
            : at;
        let wallGap = Infinity;
        for (const [index, { normal, reach }] of faces.entries()) {
            const gap = reach - normal.dot(probe);
            if (gap < least[index]) touches = true;
            wallGap = Math.min(wallGap, gap);
        }
        //  A curve, and the facets the flight meets in its place, stand
        //  within its radius of a wall's face alone.
        if (wallGap < curve) {
            if (measureCurveGap(court, sideSign, probe) < leastCurve)
                touches = true;
            for (const [index, { normal, reach }] of facets.entries())
                if (
                    reach - radius - normal.dot(probe) <
                    (leastFacet[index] ?? 0)
                )
                    touches = true;
        }
        apex = Math.max(apex, at.y);
        nearest = Math.min(nearest, probe.x);
        if (isDown) {
            //  Where it lands, half the clearance inside the flat floor's
            //  edge: past it, a curve or its toe meets the ball first.
            if (
                curve > 0 &&
                measureFlatInset(court, probe.x, probe.z) < setClearance / 2
            )
                touches = true;
            landFromNet = probe.x;
            isLanded = true;
            elapsed += tickSeconds + back;
            break;
        }
    }
    return {
        apex,
        nearestToNet: nearest,
        touches,
        landFromNet,
        landAcross: isLanded ? landing.z : at.z,
        seconds: elapsed,
    };
}

/** How far a ball's centre at `x`, `z` on the floor stands inside the
 *  flat floor's edge, where a curve's radius in from each wall and corner
 *  wall, or the ball's own radius where that is larger, starts. */
function measureFlatInset(court: SetCourt, x: number, z: number) {
    const { halfLength, halfWidth, cornerCut } = court;
    const along = Math.abs(x);
    const across = Math.abs(z);
    const toCorner =
        cornerCut > 0
            ? (halfLength + halfWidth - cornerCut - along - across) / Math.SQRT2
            : Infinity;
    return (
        Math.min(halfLength - along, halfWidth - across, toCorner) -
        Math.max(court.radius, court.surface?.radius ?? 0)
    );
}

/** Where a ball's centre at `x`, `z` comes down on the flat floor with
 *  the clearance to spare, nearest it on the side of `sideSign`: the
 *  floor's flat part ends the curve's radius in from each wall and corner
 *  wall, or the ball's own radius where that is larger, and the spot keeps
 *  off the net's line as a set must. */
function readFlatLanding(
    court: SetCourt,
    sideSign: -1 | 1,
    x: number,
    z: number,
) {
    const curve = court.surface?.radius ?? 0;
    return clampToFlatFloor(
        {
            length: 2 * court.halfLength,
            width: 2 * court.halfWidth,
            //  The court's clamp reads no net height.
            netHeight: 0,
            roofHeight: court.roofHeight,
            cornerCut: court.cornerCut,
            topEdge: court.topEdge,
            netThickness: court.netThickness,
            curveRadius: curve,
        },
        x,
        z,
        Math.max(court.radius - curve, 0) + setClearance,
        {
            sign: sideSign,
            clear: court.radius + court.netThickness / 2 + 2 * setClearance,
        },
    );
}

/** Whether a set keeps none of the ball's speed across: every clean one,
 *  and a loose one whose kept share, or the ball's speed across, is none. */
export function isSetStill(
    shot: Pick<SetShot, "tier" | "velocity">,
    tuning: Readonly<Tuning>,
) {
    const keep = shot.tier === SetTier.Clean ? 0 : tuning.setLooseKeep;
    return shot.velocity.x * keep === 0 && shot.velocity.z * keep === 0;
}

/** Where a set with no speed across of its own is aimed to come down:
 *  where it rose over the flat floor, or on a curved court, the flat
 *  floor's nearest spot, which the set's drift aims at to within its
 *  three rounds' error, a few centimetres at most. */
export function readStraightSetLanding(
    court: SetCourt,
    sideSign: -1 | 1,
    position: { x: number; z: number },
) {
    if (!court.surface) return position;
    return readFlatLanding(court, sideSign, position.x, position.z);
}

/** A set's speed across that brings a ball pressed over a curve down on
 *  the flat floor: none where the ball's centre stands over the flat part,
 *  so a straight set falls back where it rose. Each round flies the still
 *  set with the drift so far and adds what its landing missed by over its
 *  flight's seconds, which takes the drag in. */
function readSetDrift(
    shot: SetShot,
    apex: number,
    court: SetCourt,
    tuning: Readonly<Tuning>,
) {
    const drift = { x: 0, z: 0 };
    if (!court.surface) return drift;
    const { position, sideSign } = shot;
    const target = readFlatLanding(court, sideSign, position.x, position.z);
    if (target.x === position.x && target.z === position.z) return drift;
    for (let round = 0; round < 3; round++) {
        const path = traceSetFlight(
            position,
            launchSet(shot, apex, 0, court, tuning, drift),
            court,
            sideSign,
        );
        if (!Number.isFinite(path.landFromNet) || !(path.seconds > 0)) break;
        drift.x += (target.x - sideSign * path.landFromNet) / path.seconds;
        drift.z += (target.z - path.landAcross) / path.seconds;
    }
    return drift;
}

/** The upward speed that tops a launch from `from` out at `apex`, with its
 *  speed across, or 0 where the apex is not above the ball. */
function solveRise(
    from: Vector3Like,
    across: { x: number; z: number },
    apex: number,
    court: SetCourt,
) {
    if (apex <= from.y) return 0;
    const climb = (rising: number) =>
        traceSetFlight(
            from,
            { x: across.x, y: rising, z: across.z },
            court,
            1,
            {
                toApex: true,
            },
        ).apex;
    //  The climb grows with the speed, so halve the bracket to a
    //  millimetre.
    let low = 0;
    let high = 80;
    for (let round = 0; round < 40; round++) {
        const rising = (low + high) / 2;
        if (climb(rising) < apex) low = rising;
        else high = rising;
    }
    return (low + high) / 2;
}

/** A press to solve: where the ball is, how it moves, the tier and the
 *  setter's side, -1 for orange. */
export interface SetShot {
    position: Vector3Like;
    velocity: Vector3Like;
    tier: SetTier;
    sideSign: -1 | 1;
}

/** The launch to `apex` that keeps `share` of the tier's speed across,
 *  with the `drift` that brings it down on the flat floor, cut to the
 *  ball's speed cap. */
function launchSet(
    shot: SetShot,
    apex: number,
    share: number,
    court: SetCourt,
    tuning: Readonly<Tuning>,
    drift: { x: number; z: number } = noDrift,
) {
    const keep = shot.tier === SetTier.Clean ? 0 : tuning.setLooseKeep;
    const sideways = {
        x: shot.velocity.x * keep * share + drift.x,
        z: shot.velocity.z * keep * share + drift.z,
    };
    const launch = new Vector3(
        sideways.x,
        solveRise(shot.position, sideways, apex, court),
        sideways.z,
    );
    const speed = launch.length();
    if (speed > tuning.ballSpeedCap)
        launch.multiplyScalar(tuning.ballSpeedCap / speed);
    return launch;
}

const noDrift = { x: 0, z: 0 };

/** Whether a set's flight on `path` keeps off every face and on the
 *  setter's side of the net. */
function isSetClear(path: SetPath, court: SetCourt) {
    const limit = court.radius + court.netThickness / 2 + setClearance;
    return !path.touches && path.nearestToNet >= limit;
}

/** The set's launch: the tier's share of the ball's speed across, cut as a
 *  whole where its flight would carry the ball over the net plane or near
 *  a face of the court, and the rise that tops it out at the tier's apex.
 *  The ball's centre keeps its radius, half the net wall and the clearance
 *  off the plane, where a press finds it, as `isClearOfNet` says, and
 *  touches nothing before the floor, so no bounce turns it. On a curved
 *  court, a ball pressed over a curve drifts in to come down on the flat
 *  floor. Where no share fits,
 *  even straight up, as under a top edge's bevel, the apex comes down
 *  until one does, to a level launch at the least, which still drifts in
 *  to the flat floor. The apex and the
 *  landing it answers are the stepped flight's own. */
export function solveSet(
    shot: SetShot,
    court: SetCourt,
    tuning: Readonly<Tuning>,
) {
    const { position, sideSign } = shot;
    const isStill = isSetStill(shot, tuning);
    const fits = (launch: Vector3) =>
        isSetClear(traceSetFlight(position, launch, court, sideSign), court);
    /** The launch to `apex` with the most of the speed across that fits,
     *  halved to a 4000th, or null where none does. */
    const solveFor = (apex: number) => {
        const drift = readSetDrift(shot, apex, court, tuning);
        const whole = launchSet(shot, apex, 1, court, tuning, drift);
        if (fits(whole)) return whole;
        const still = launchSet(shot, apex, 0, court, tuning, drift);
        if (!fits(still)) return null;
        if (isStill) return still;
        let low = 0;
        let high = 1;
        for (let round = 0; round < 12; round++) {
            const middle = (low + high) / 2;
            if (fits(launchSet(shot, apex, middle, court, tuning, drift)))
                low = middle;
            else high = middle;
        }
        return launchSet(shot, apex, low, court, tuning, drift);
    };
    const apex = readSetApex(position.y, shot.tier, tuning, court.roofHeight);
    let launch = solveFor(apex);
    if (!launch) {
        //  The highest apex that fits, halved to a centimetre or so.
        let low = position.y;
        let high = apex;
        for (let round = 0; round < 12; round++) {
            const middle = (low + high) / 2;
            if (solveFor(middle)) low = middle;
            else high = middle;
        }
        //  None fits, as beside a top edge's curve: a level launch that
        //  still drifts in to the flat floor.
        launch =
            solveFor(low) ??
            launchSet(
                shot,
                position.y,
                0,
                court,
                tuning,
                readSetDrift(shot, position.y, court, tuning),
            );
    }
    const path = traceSetFlight(position, launch, court, sideSign);
    return {
        velocity: launch,
        apex: path.apex,
        landFromNet: path.landFromNet,
    };
}

/** The set's launch where the tier's whole share of the speed across fits
 *  at the tier's apex, the first launch `solveSet` tries and the one it
 *  answers then, or null where it does not fit and the solve would cut it,
 *  or where its traces would step more than `mostTicks`. The solve's cheap
 *  case, a rise and one flight. */
export function solveWholeSet(
    shot: SetShot,
    court: SetCourt,
    tuning: Readonly<Tuning>,
    mostTicks = Infinity,
) {
    const { position, tier, sideSign } = shot;
    const apex = readSetApex(position.y, tier, tuning, court.roofHeight);
    traceDeadline = tracedTicks + mostTicks;
    isTraceCut = false;
    let launch: Vector3;
    let path: SetPath;
    try {
        launch = launchSet(
            shot,
            apex,
            1,
            court,
            tuning,
            readSetDrift(shot, apex, court, tuning),
        );
        path = traceSetFlight(position, launch, court, sideSign);
    } finally {
        traceDeadline = Infinity;
    }
    if (isTraceCut || !isSetClear(path, court)) return null;
    return {
        velocity: launch,
        apex: path.apex,
        landFromNet: path.landFromNet,
        landAcross: path.landAcross,
    };
}

/** The court a set on `ball` is solved against: the ball's flight as it
 *  was built and the arena as it stands. */
export function readSetCourt(
    world: World,
    ball: Entity,
    tickSeconds: number,
): SetCourt {
    const applied = readAppliedTuning(world);
    const numbers = readArenaNumbers(applied);
    const built = ball.get(BallTrait);
    const pull = readTrait(ball, FlightTrait)?.gravity;
    return {
        gravity: pull ? -pull.y : applied.ballGravity,
        //  At the precision the flight's record streams.
        drag: Math.round((built?.drag ?? applied.ballDrag) * 1e4) / 1e4,
        radius: built?.radius ?? applied.ballRadius,
        halfLength: applied.arenaLength / 2,
        halfWidth: applied.arenaWidth / 2,
        cornerCut: applied.cornerCut,
        topEdge: applied.topEdge,
        netThickness: applied.netThickness,
        roofHeight: applied.roofHeight,
        tickSeconds,
        ...(readCurveRadius(numbers) > 0
            ? {
                  surface: buildArenaSurface(numbers),
                  facets: readBallFacetPlanes(numbers),
              }
            : {}),
    };
}

/** The rally's fields a possession is keyed by. */
export type PossessionFields = Pick<
    TraitRecord<typeof RallyTrait>,
    "phase" | "phaseAtSeconds"
>;

/** The key of the rally `rally` keeps sides' sets in, which changes with
 *  each new rally, or null where no rules run, in free practice, so no
 *  side's set is kept. Inside a rally, `keepSetSpend` ends a side's spend
 *  as its possession ends. It is the rally's starting tick at `tickRate`:
 *  the stream carries the start's seconds rounded, so the page reads the
 *  room's key only from a whole tick. */
export function readPossessionKey(
    rally: PossessionFields,
    tickRate: number,
): string | null {
    if (rally.phase === RallyPhase.Free) return null;
    return String(Math.round(rally.phaseAtSeconds * tickRate));
}

/** The key of the rally `ball` keeps sides' sets in, as
 *  `readPossessionKey` gives it. */
export function readPossession(ball: Entity): string | null {
    const rally = ball.get(RallyTrait);
    return rally ? readPossessionKey(rally, readTickRate(ball)) : null;
}

/** The side whose set stays spent after a tick in which the ball's centre
 *  is on `ballSide`'s half and `toucher`'s side, or null, touched it: a
 *  side's possession ends as the ball crosses the net or a car of the
 *  other side touches it, a block included, and the side's set comes back.
 *  Cars never pass the net plane, so a car's half is its side. */
export function keepSetSpend(
    spent: Side | null,
    ballSide: Side,
    toucher: Side | null,
): Side | null {
    if (spent === null || ballSide !== spent) return null;
    return toucher !== null && toucher !== spent ? null : spent;
}

/** Ends a side's spent set on the room once the ball has left its half,
 *  after the tick's hits. */
export function keepSetSpends(step: AuthoritativeStep) {
    const ball = findBall(step.world);
    const rally = ball?.get(RallyTrait);
    if (!ball || !rally || rally.setSide === null) return;
    const flown = readFlight(step, ball);
    if (!flown) return;
    const kept = keepSetSpend(
        rally.setSide,
        findSideAt(flown.position.x),
        null,
    );
    if (kept !== rally.setSide)
        setTrait(step, ball, RallyTrait, { setSide: kept });
}

/** The side `car` sets for: the side the match seated it on, or in free
 *  practice the half it stands on. */
export function readSetterSide(car: Entity): Side {
    return (
        car.get(SideTrait)?.side ??
        findSideAt(car.get(TransformTrait)?.position.x ?? 0)
    );
}

/** Whether `side` has used its set in `ball`'s possession. */
export function isSideSetSpent(ball: Entity, side: Side) {
    const possession = readPossession(ball);
    const rally = ball.get(RallyTrait);
    return (
        possession !== null &&
        rally?.setSide === side &&
        rally.setPossession === possession
    );
}

/** A press that sets, waiting on the tick's contest. */
export interface SetCandidate {
    car: Entity;
    tier: SetTier;
    /** Metres from the ball's surface to the car's box. */
    gap: number;
    /** The ball's centre at the press, the set's start. */
    position: Vector3;
    velocity: Vector3;
    /** The share of the interval it takes its place at: its end, or the
     *  car's own contact in the interval. */
    fraction: number;
    side: Side;
    fromLaunch: number;
    fromLaunchSeconds: number;
}

/** A press `readSetPress` refused, and whether the ball stood in the dome,
 *  so that only the net, the car or the ball's speed refused it. */
export type SetRefused = Exclude<SetDecision, { tier: SetTier }> & {
    isReached?: boolean;
};

/** Reads `car`'s press on `ball` at the end of the interval to
 *  `toSeconds`, where the press resolves: a candidate, or the decision
 *  that refuses it. */
export function readSetPress(
    world: World,
    car: Entity,
    ball: Entity,
    { toSeconds, tuning }: { toSeconds: number; tuning: Readonly<Tuning> },
): SetCandidate | SetRefused {
    const state = car.get(CarTrait);
    const pose = car.get(TransformTrait);
    const rally = ball.get(RallyTrait);
    const flight = readTrait(ball, FlightTrait);
    const flown = readFlight(world, ball, { atSeconds: toSeconds });
    if (!state || !pose || !flown)
        return { refusal: SetRefusal.DeadBall, isWhiff: false };
    const position = new Vector3().copy(flown.position);
    const velocity = new Vector3().copy(flown.velocity);
    const landedAt = flown.landedAtSeconds;
    const side = readSetterSide(car);
    const radius = ball.get(BallTrait)?.radius ?? tuning.ballRadius;
    placeSetBase(pose.position, state.rotation, base);
    const dx = position.x - base.x;
    const dz = position.z - base.z;
    const tier = readSetTier(
        measureLength(dx, dz),
        position.y - base.y,
        tuning,
        radius,
    );
    const decision = decideSetPress(
        {
            nowSeconds: toSeconds,
            readyAtSeconds: state.setReadyAtSeconds,
            isDead:
                rally?.phase === RallyPhase.Dead ||
                (landedAt !== null && landedAt <= toSeconds),
            isUnseated:
                rally !== undefined &&
                rally.phase !== RallyPhase.Free &&
                !car.has(SideTrait),
            isOthersServe:
                rally?.phase === RallyPhase.Serving && rally.server !== car,
            isSideSpent: isSideSetSpent(ball, side),
            //  The net as the court was built, as the launch reads it.
            isAtNet: !isClearOfNet(
                position.x,
                readSideSign(side),
                radius,
                readAppliedTuning(world).netThickness,
            ),
            //  The upright dome already starts above the whole box. Keep
            //  the lift check independent of the shape of the reach.
            isIntoCar: isRiseIntoCar(
                pose.position,
                state.rotation,
                position,
                radius,
                readSetRise(position.y, tier, tuning, world),
            ),
            tier,
            ballSpeed: flown.isHeld ? 0 : velocity.length(),
        },
        tuning,
    );
    if (!("tier" in decision)) return { ...decision, isReached: tier !== null };
    return {
        car,
        tier: decision.tier,
        gap: measureCarGap(pose.position, state.rotation, position, radius),
        position,
        velocity: flown.isHeld ? new Vector3() : velocity,
        fraction: 1,
        side,
        fromLaunch: flight?.launches ?? 0,
        fromLaunchSeconds: flight?.atSeconds ?? 0,
    };
}

/** How far a press of this tier would lift a ball at
 *  `ballY`: its tier's rise under the roof, or none out of reach. */
function readSetRise(
    ballY: number,
    tier: SetTier | null,
    tuning: Readonly<Tuning>,
    world: World,
) {
    if (!tier) return 0;
    const roof = readAppliedTuning(world).roofHeight;
    return Math.max(0, readSetApex(ballY, tier, tuning, roof) - ballY);
}

/** Starts `car`'s set cooldown of `seconds` from now. */
export function coolSet(step: PredictedStep, car: Entity, seconds: number) {
    setTrait(step, car as PredictedEntity, CarTrait, {
        setReadyAtSeconds: readGameSecondsAfter(step, seconds),
    });
}

/** Where the local car's set stands, for its icon. */
export enum SetState {
    Ready = "ready",
    Cooling = "cooling",
    /** The car's side has used its set in this possession. */
    Spent = "spent",
}

/** The local car's set: its state, the seconds left while it cools, and
 *  the game second its cooldown ends, or null with no car. */
export function readLocalSet(world: World) {
    const player = readLocalPlayer(world);
    const [car] = player ? readControlled(world, player, CarTrait) : [];
    const state = car?.get(CarTrait);
    if (!car || !state) return null;
    const ball = findBall(world);
    const readyAtSeconds = state.setReadyAtSeconds;
    if (ball && isSideSetSpent(ball, readSetterSide(car)))
        return { state: SetState.Spent, secondsLeft: 0, readyAtSeconds };
    const left = readyAtSeconds - readGameSeconds(world);
    return left > 0
        ? { state: SetState.Cooling, secondsLeft: left, readyAtSeconds }
        : { state: SetState.Ready, secondsLeft: 0, readyAtSeconds };
}

/** Sends the local car's set press, whatever the ball: the room charges a
 *  whiff. A press while the set cools sends nothing. */
export function pressSet(world: World) {
    const player = readLocalPlayer(world);
    const [car] = player ? readControlled(world, player, CarTrait) : [];
    const ball = findBall(world);
    if (!car || !ball) return;
    const local = readLocalSet(world);
    if (local?.state === SetState.Cooling) return;
    void sendCommand(world, balls.commands.set, { ball }, { entity: car });
}

/** Metres the slow feed keeps off every wall, the net and the roof. */
const feedClearance = 0.5;
/** The share of the fastest ball the slow feed comes in at, at most. */
const feedSpeedShare = 0.8;
/** The feed's flight times tried, seconds, the shortest first. */
const feedSeconds = [1, 1.25, 1.5, 1.75, 2, 2.5, 3];

/** The slow feed onto a car at `carPosition` on the half `sideSign` names,
 *  with the court's numbers in `tuning`: from `feedDistance` toward the
 *  half's middle and `feedHeight` over the target, halfway through the
 *  clean drop above the roof, in the shortest flight that comes in
 *  under 80% of the fastest ball the set takes, under the ball's gravity
 *  before drag. Its start keeps clear of the walls, the net and the roof.
 *  Null where no such feed fits under the roof. */
export function readSlowFeed(
    carPosition: Vector3Like,
    sideSign: -1 | 1,
    tuning: Readonly<Tuning>,
    rotation: QuaternionLike,
) {
    const radius = tuning.ballRadius;
    const gravity = tuning.ballGravity;
    const top = tuning.roofHeight - radius - feedClearance;
    const target = placeSetBase(carPosition, rotation, new Vector3());
    const clean = readSetDome(tuning.setCleanReach, tuning);
    target.y += (radius + clean.height) / 2;
    if (target.y > top) return null;
    const toMiddle = new Vector3(
        (sideSign * tuning.arenaLength) / 4 - carPosition.x,
        0,
        -carPosition.z,
    );
    if (toMiddle.lengthSq() < 1) toMiddle.set(0, 0, 1);
    toMiddle.normalize().multiplyScalar(tuning.feedDistance);
    const nearNet = radius + tuning.netThickness / 2 + feedClearance;
    const numbers = readArenaNumbers(tuning);
    //  The start, drawn in toward the car until the ball fits the court's
    //  volume, its corner walls and top edges included.
    let position: Vector3 | null = null;
    for (let share = 1; share > 0.1 && !position; share /= 2) {
        const start = new Vector3()
            .copy(carPosition)
            .addScaledVector(toMiddle, share)
            .setY(Math.min(target.y + tuning.feedHeight * share, top));
        start.x = sideSign * Math.max(sideSign * start.x, nearNet);
        if (isInsideCourtVolume(numbers, start, radius + feedClearance))
            position = start;
    }
    if (!position) return null;
    const fastest = feedSpeedShare * tuning.setFastestBall;
    for (const seconds of feedSeconds) {
        const velocity = new Vector3()
            .subVectors(target, position)
            .divideScalar(seconds);
        velocity.y += (gravity * seconds) / 2;
        const falling = velocity.y - gravity * seconds;
        const arriving = Math.sqrt(
            velocity.x * velocity.x +
                velocity.z * velocity.z +
                falling * falling,
        );
        const rise =
            velocity.y > 0 ? (velocity.y * velocity.y) / (2 * gravity) : 0;
        if (
            Math.max(velocity.length(), arriving) <= fastest &&
            position.y + rise <= top
        )
            return { position, velocity };
    }
    return null;
}

/** Answers each creator's `feedSlowBall`: a slow ball onto the sender's
 *  car. */
export function feedBalls(step: AuthoritativeStep) {
    const phase = findBall(step.world)?.get(RallyTrait)?.phase;
    const inMatch =
        isProductionMatch(step.world) ||
        readPracticeActivity(step.world).activity !== PracticeActivity.Open ||
        (phase !== undefined && phase !== RallyPhase.Free);
    for (const command of readCourtCommands(
        step.world,
        readCommands(step, balls.commands.feedSlowBall),
    )) {
        if (inMatch) {
            command.refuse(FeedBallRefusal.InMatch);
            continue;
        }
        const [car] = readControlled(step.world, command.player, CarTrait);
        const at = car?.get(TransformTrait)?.position;
        const state = car?.get(CarTrait);
        if (!car || !at || !state) {
            command.refuse(FeedBallRefusal.NoCar);
            continue;
        }
        const side = readSetterSide(car);
        const feed = readSlowFeed(
            at,
            side === Side.Orange ? -1 : 1,
            readAppliedTuning(step.world),
            state.rotation,
        );
        if (!feed) {
            command.refuse(FeedBallRefusal.NoRoom);
            continue;
        }
        if (findBall(step.world)) beginPracticeBallFeed(step, "creator-feed");
        if (launchBall(step, feed)) command.accept();
        else command.refuse(FeedBallRefusal.NoBall);
    }
}
