import {
    MathUtils,
    Quaternion,
    Vector3,
    type QuaternionLike,
    type Vector3Like,
} from "three";
import { readCarBox } from "../../ball/contact";

//  Where a hit's effects play: at the launch the hit made, from the
//  launches the page noted of the ball. The room's launch event brings
//  every launch in order, and the page's own guess of a hit notes its
//  predicted launch first; the room's record of a count wins over a guess.

/** One launch of the ball as the page noted it. */
interface HeldLaunch {
    launches: number;
    position: Vector3;
    velocity: Vector3;
    /** Whether the room's launch event brought it, not the page's guess. */
    isConfirmed: boolean;
}

/** The newest launches a page noted of one ball. */
export interface LaunchLog {
    records: HeldLaunch[];
}

/** Launches a log keeps: a hit's word arrives within a few launches of the
 *  one it made. */
const logLength = 8;

/** Balls the logs keep: a court has one, and a reset may make another. */
const ballsKept = 4;

/** A page's logs, one a ball, by the ball's handle, a number at run time. */
export function createLaunchLogs<Ball>(): Map<Ball, LaunchLog> {
    return new Map();
}

/** `ball`'s log, made on first use, dropping the oldest ball's past the
 *  few kept. */
export function readLaunchLog<Ball>(logs: Map<Ball, LaunchLog>, ball: Ball) {
    let log = logs.get(ball);
    if (log) return log;
    logs.set(ball, (log = { records: [] }));
    for (const old of logs.keys()) {
        if (logs.size <= ballsKept) break;
        logs.delete(old);
    }
    return log;
}

/** How far apart a guess and the room's record of one launch are the same
 *  launch, metres and metres a second: over a float's rounding. */
const sameLaunch = { position: 0.01, velocity: 0.01 };

/** Notes a copy of `record` in `log`, one entry a launch count, and answers
 *  whether the room's record corrected the page's guess of it: a launch
 *  from elsewhere or at another velocity. The room's record,
 *  `isConfirmed`, replaces a guess of the same count and any earlier record
 *  of it, and a guess never replaces the room's. Past the log's length the
 *  lowest count goes. */
export function noteLaunch(
    log: LaunchLog,
    record:
        | Readonly<{
              launches: number;
              position: Vector3Like;
              velocity: Vector3Like;
          }>
        | undefined,
    { isConfirmed = false }: { isConfirmed?: boolean },
): boolean {
    if (!record) return false;
    const held = log.records.find(
        (entry) => entry.launches === record.launches,
    );
    if (held?.isConfirmed && !isConfirmed) return false;
    const isCorrection =
        !!held &&
        !held.isConfirmed &&
        isConfirmed &&
        (held.position.distanceTo(record.position) > sameLaunch.position ||
            held.velocity.distanceTo(record.velocity) > sameLaunch.velocity);
    const entry = {
        launches: record.launches,
        position: new Vector3().copy(record.position),
        velocity: new Vector3().copy(record.velocity),
        isConfirmed,
    };
    if (held) Object.assign(held, entry);
    else log.records.push(entry);
    if (log.records.length > logLength) {
        const lowest = log.records.reduce((low, next) =>
            next.launches < low.launches ? next : low,
        );
        log.records.splice(log.records.indexOf(lowest), 1);
    }
    return isCorrection;
}

/** Where a hit's effects play, and the heading they throw along. */
export interface HitAnchor {
    at: Vector3;
    /** The ball's velocity as the hit launched it, or null where the log
     *  no longer holds that launch, or it left with no speed. */
    heading: Vector3 | null;
}

/** The anchor of a hit that made launch `hit.launch`: the launch point and
 *  the heading the ball left with, from `log`, however late the hit's word
 *  arrives. Where the log no longer holds that launch, as for a view
 *  mounted after it or a launch older than the log's newest few, the
 *  ball's place, `ballAt`, with no heading. Null where the page has
 *  neither. */
export function findHitAnchor({
    hit,
    log,
    ballAt,
}: {
    hit: { launch: number };
    log: LaunchLog;
    ballAt: Vector3Like | undefined;
}): HitAnchor | null {
    const made = log.records.find((held) => held.launches === hit.launch);
    const from = made?.position ?? ballAt;
    if (!from) return null;
    const at = new Vector3().copy(from);
    const heading =
        made && made.velocity.lengthSq() > 1e-4 ? made.velocity.clone() : null;
    return { at, heading };
}

const turn = new Quaternion();
const unturn = new Quaternion();
const ballAt = new Vector3();
const leaving = new Vector3();

/** How far off the ball's surface a hitter's box still counts as at it,
 *  metres: what a car moves in a tick. */
const touchReach = 0.5;

/** Writes into `out` where the hitter met the ball: a place on the ball's
 *  surface. A hitter still at the ball, or one that set it from a reach, met
 *  it on the side of its box's nearest point, whatever the ball's heading: a
 *  glancing touch keeps the speed along the box. One that has driven on
 *  since, as when the room's word comes late, or whose box holds the ball's
 *  centre, met it on the side the ball leaves, seen from the hitter: an
 *  estimate. With no hitter on the page it is the side the ball flies away
 *  from, and with no heading either, the ball's centre.
 *  ponytail: it reads the hitter where it stands now, so a late hit can take
 *  the far side of a car just past the ball. The contact's own direction on
 *  the hit's event would lift that. */
export function placeTouch(
    {
        at,
        radius,
        hitter,
        heading,
        isSet,
    }: {
        /** The ball's centre as the hit launched it. */
        at: Vector3Like;
        radius: number;
        hitter:
            | {
                  position: Vector3Like;
                  rotation: QuaternionLike;
                  velocity: Vector3Like;
              }
            | undefined;
        heading: Vector3Like | null;
        isSet: boolean;
    },
    out: Vector3,
): Vector3 {
    out.set(0, 0, 0);
    if (heading) leaving.copy(heading);
    else leaving.set(0, 0, 0);
    if (hitter) {
        if (heading) leaving.sub(hitter.velocity);
        const { halves, centre } = readCarBox();
        const { x, y, z, w } = hitter.rotation;
        turn.set(x, y, z, w).normalize();
        ballAt
            .copy(at)
            .sub(hitter.position)
            .applyQuaternion(unturn.copy(turn).invert())
            .sub(centre);
        out.set(
            MathUtils.clamp(ballAt.x, -halves[0], halves[0]),
            MathUtils.clamp(ballAt.y, -halves[1], halves[1]),
            MathUtils.clamp(ballAt.z, -halves[2], halves[2]),
        )
            .sub(ballAt)
            .applyQuaternion(turn);
    }
    const gap = out.length();
    if (gap < 1e-3 || (!isSet && gap > radius + touchReach))
        out.copy(leaving).negate();
    return out.setLength(radius).add(at);
}
