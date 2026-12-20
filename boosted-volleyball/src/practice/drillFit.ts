import { flight } from "@spawnite/engine/core";
import { readCurveRadius } from "../arena/surface";
import type { ArenaNumbers } from "../arena/dimensions";
import {
    MachineFeedKind,
    isFeedClearOfNet,
    readFeedLaunch,
    readFeedReach,
    readFeedSideRange,
    readMachineFeedTargetZ,
    MachineFeedLimit,
} from "../bots/machine";
import type { Tuning } from "../tuning/defaults";

/** The farthest a car stands on the flat floor along the line `z` off
 *  the centre, the centre line by default, by the end wall and by a
 *  corner wall, as `isInsideCourt` measures, a hair inside so a fitted
 *  spot passes the floor's own test. */
export function readFloorEnd(
    court: ArenaNumbers,
    footprintRadius: number,
    z = 0,
) {
    const margin = footprintRadius + readCurveRadius(court);
    const halfLength = court.length / 2;
    return (
        Math.min(
            halfLength - margin,
            court.cornerCut > 0
                ? halfLength +
                      court.width / 2 -
                      court.cornerCut -
                      Math.abs(z) -
                      margin * Math.SQRT2
                : Infinity,
        ) - 1e-6
    );
}

/** Run-up in metres for the hanging-ball drill, so the car reaches the
 *  assisted flip's jump at full throttle. */
export const hangRunUp = 10;

interface HangFitOptions {
    court: ArenaNumbers;
    tuning: Pick<
        Tuning,
        "drillHangFromNet" | "drillHangHeight" | "ballRadius" | "practiceSpawnX"
    >;
    footprintRadius: number;
    /** The ball's place off the centre line a wide shot asks for, signed:
     *  0 by default. */
    askedZ?: number;
}

/** Where the hanging-ball drill puts its car and its ball on `court`, the
 *  car on the centre line of the practice spawn's half, facing the net.
 *  The ball hangs `drillHangFromNet` from the net, at least its radius
 *  clear of it, and `drillHangHeight` up, at least its radius over the
 *  floor. The car starts `hangRunUp` behind it. Where the flat floor ends
 *  short of that, the car stands at its end and the ball comes in towards
 *  the net, and only a floor too short for the whole run-up past the net's
 *  clearance shortens it. The keys' ranges then keep the ball clear of the
 *  roof and the end wall's top edge. A wide shot hangs the ball `askedZ`
 *  off the centre line, or as far as the side wall, its foot curve, its top
 *  edge and the corner wall leave room for. */
export function fitHangDrill({
    court,
    tuning,
    footprintRadius,
    askedZ = 0,
}: HangFitOptions) {
    const side = tuning.practiceSpawnX <= 0 ? -1 : 1;
    const netClear = court.netThickness / 2 + tuning.ballRadius;
    const fromNet = Math.max(tuning.drillHangFromNet, netClear);
    const carAlong = Math.min(
        fromNet + hangRunUp,
        readFloorEnd(court, footprintRadius),
    );
    const ballAlong = Math.max(netClear, carAlong - hangRunUp);
    const y = Math.max(tuning.drillHangHeight, tuning.ballRadius);
    const across = Math.min(
        Math.abs(askedZ),
        readHangSideRoom({
            court,
            radius: tuning.ballRadius,
            along: ballAlong,
            y,
        }),
    );
    return {
        car: { x: side * carAlong, z: 0 },
        ball: { x: side * ballAlong, y, z: Math.sign(askedZ) * across },
    };
}

interface HangSideRoom {
    court: ArenaNumbers;
    radius: number;
    /** The ball's distance from the net. */
    along: number;
    /** The ball's height. */
    y: number;
}

/** How far off the centre line the hanging ball may stand, never below
 *  0: over the flat floor inside the side wall's foot curve and the corner
 *  wall, as `isInsideCourt` reads them for the ball's radius, and a radius
 *  off the side wall's top edge, the face where the distances to the wall
 *  and to the roof sum to topEdge / √2, as the machine's set keeps off the
 *  end wall's. A hair inside each, so a fitted ball passes their tests. */
function readHangSideRoom({ court, radius, along, y }: HangSideRoom) {
    const inset = radius + readCurveRadius(court);
    const halfWidth = court.width / 2;
    const byWall = halfWidth - inset;
    const byCorner =
        court.cornerCut > 0
            ? court.length / 2 +
              halfWidth -
              court.cornerCut -
              inset * Math.SQRT2 -
              along
            : Infinity;
    const byEdge =
        court.topEdge > 0
            ? halfWidth +
              court.roofHeight -
              y -
              court.topEdge / Math.SQRT2 -
              radius * Math.SQRT2
            : Infinity;
    return Math.max(0, Math.min(byWall, byCorner, byEdge) - 1e-6);
}

/** Metres the dig's car starts behind where the drive comes down: W at
 *  full throttle, pressed at the launch, meets the default drive, and
 *  pressed 0.2 to 0.3 s after it sends it back over the net. The floor's
 *  end shortens it on a short court. Measured in a room on the default
 *  court. */
export const digRunUp = 10;

interface DigFitOptions {
    court: ArenaNumbers;
    tuning: Readonly<Tuning>;
    footprintRadius: number;
    tickSeconds: number;
    /** The feed the car is fitted to: the Match drive by default. */
    kind?: MachineFeedKind;
    /** The side target asked for, the feed's slider by default. */
    askedZ?: number;
}

/** What moved the dig's side target off the one asked for: a wall the
 *  machine names, or the drive's widest angle, 60° off the cross-court
 *  line, which no wall sets. */
export type DigSideLimit = MachineFeedLimit | "widest-angle";

interface DigHeadingBounds {
    /** How far across the floor the drive carries before it comes down. */
    reach: number;
    /** How far before the net the machine launches it. */
    launchDepth: number;
    /** The widest heading whose drive clears the net and comes down past
     *  it, by the machine's own check; below 0 where none does. */
    netLimitRadians: number;
    /** The most depth past the net its landing may have, with room for a
     *  car behind it. */
    deepest: number;
    /** The most its landing may stand to either side. */
    sideBound: number;
    /** The most its landing's side and depth may add up to. */
    cornerBound: number;
    /** The widest heading off the cross-court line. */
    widest: number;
}

/** The headings off the cross-court line, unsigned, whose landing on the
 *  reach's circle fits every bound, as closed intervals. The net's is a
 *  widest heading. Each other bound is a condition on the heading's
 *  cosine or sine, solved exactly. The corner
 *  wall's, side plus depth, peaks at 45°, so it can leave an interval on
 *  each side of it. */
export function readDigHeadings({
    reach,
    launchDepth,
    netLimitRadians,
    deepest,
    sideBound,
    cornerBound,
    widest,
}: DigHeadingBounds): [number, number][] {
    //  The landing's depth falls as the heading widens, and its side rises.
    const cosineAtMost = (deepest + launchDepth) / reach;
    const sineAtMost = sideBound / reach;
    if (cosineAtMost < -1 || sineAtMost < 0) return [];
    const low = cosineAtMost >= 1 ? 0 : Math.acos(cosineAtMost);
    const high = Math.min(
        widest,
        netLimitRadians,
        sineAtMost >= 1 ? Math.PI / 2 : Math.asin(sineAtMost),
    );
    if (low > high) return [];
    //  reach · (sin + cos) = reach · √2 · sin(heading + 45°).
    const peak = (cornerBound + launchDepth) / (reach * Math.SQRT2);
    if (peak >= 1) return [[low, high]];
    if (peak < Math.SQRT1_2) return [];
    const nearEnd = Math.asin(peak) - Math.PI / 4;
    const farStart = (3 * Math.PI) / 4 - Math.asin(peak);
    const near: [number, number] = [low, Math.min(high, nearEnd)];
    const far: [number, number] = [Math.max(low, farStart), high];
    return [near, far].filter(([from, to]) => from <= to);
}

/** The widest heading, up to `widestRadians`, whose dig drive clears
 *  the net and comes down past it, `isClearAt` checking one heading, or -1
 *  where even the straight drive does not. The dig's angle tops out at 0°,
 *  so its drive never rises, and a wider heading is lower at every point
 *  past the machine: the headings that clear run from 0 to one edge, found
 *  by bisection. The edge returned is one `isClearAt` passed. */
function readDigNetLimitRadians(
    isClearAt: (heading: number) => boolean,
    widestRadians: number,
) {
    if (!isClearAt(0)) return -1;
    if (isClearAt(widestRadians)) return widestRadians;
    let [low, high] = [0, widestRadians];
    for (let pass = 0; pass < 50; pass++) {
        const middle = (low + high) / 2;
        if (isClearAt(middle)) low = middle;
        else high = middle;
    }
    return low;
}

/** The heading nearest `asked` among `intervals`, the unsigned closed
 *  intervals of headings that fit, on either side of the cross-court line,
 *  the asked side first; null where there are none. An interval's edge
 *  away from the straight drive is a bound the machine also checks, so a
 *  heading on it or within a hair of it moves a hair inside, or to the
 *  middle of an interval narrower than two hairs, so a rounding in the
 *  machine's own aim keeps it inside. */
export function pickDigHeading(
    intervals: readonly (readonly [number, number])[],
    asked: number,
) {
    const hair = 1e-9;
    const side = asked < 0 ? -1 : 1;
    let heading: number | null = null;
    for (const [from, to] of intervals) {
        const inset = Math.min(hair, (to - from) / 2);
        const lowest = from > 0 ? from + inset : from;
        for (const sign of [side, -side]) {
            const wanted = sign * asked;
            const nearest =
                sign * Math.min(Math.max(wanted, lowest), to - inset);
            if (
                heading === null ||
                Math.abs(nearest - asked) < Math.abs(heading - asked)
            )
                heading = nearest;
        }
    }
    return heading;
}

//  The dig's widest heading, 60° off the cross-court direction.
const maxDigSidewaysPerMetre = Math.sqrt(3);

/** Where the dig drill aims its drive and puts its car on `court`. The
 *  machine's fast drive comes down where its stepped flight meets the
 *  floor, `reach` from the machine, so each heading lands on one point of
 *  that circle. The fit takes the heading whose landing comes nearest the
 *  side target asked for among those that fit: over the net and past it
 *  by the machine's own check, inside the side and corner walls the
 *  machine clamps to, at most 60° off the cross-court line, and with
 *  room for a car behind it, solved as intervals by
 *  `readDigHeadings`. The machine aims at that landing, and the car
 *  starts `digRunUp` behind its line on the centre line, facing the net,
 *  or at the flat floor's end. With no heading that fits, the straight
 *  drive goes to the machine, which holds it with its obstruction.
 *  ponytail: one run-up for every drive. A much slower or faster drive
 *  still comes down ahead of the car, but the press that meets it low
 *  moves; a run-up timed to the flight would lift it. */
export function fitDigDrill({
    court,
    tuning,
    footprintRadius,
    tickSeconds,
    kind = MachineFeedKind.FastDrive,
    askedZ,
}: DigFitOptions) {
    const launch = readFeedLaunch(kind, court, tuning);
    const { drag } = flight({
        drag: tuning.ballDrag,
        restitution: tuning.ballBounce,
    });
    const reach = readFeedReach({
        launch,
        floor: tuning.ballRadius,
        gravity: tuning.ballGravity,
        drag,
        tickSeconds,
    });
    const widest = Math.atan(maxDigSidewaysPerMetre);
    const netHalf = court.netThickness / 2;
    const radius = tuning.ballRadius;
    const floorEnd = readFloorEnd(court, footprintRadius);
    const carRoom = footprintRadius + radius;
    const land = (heading: number) => ({
        depth: reach * Math.cos(heading) - launch.launchDepth,
        side: reach * Math.sin(heading),
    });
    //  The aim the machine is given for a heading, as the return below
    //  gives it, so the net's check is the machine's to the last digit.
    const isClearAt = (heading: number) => {
        const { depth, side } = land(heading);
        return isFeedClearOfNet({
            launch,
            targetDepth: Math.max(depth, netHalf),
            targetZ: side,
            court,
            tuning,
            tickSeconds,
        });
    };
    const range = readFeedSideRange({ kind, court, tuning, targetDepth: 0 });
    const bounds: DigHeadingBounds = {
        reach,
        launchDepth: launch.launchDepth,
        netLimitRadians: readDigNetLimitRadians(isClearAt, widest),
        deepest: floorEnd - carRoom,
        sideBound: range.sideBound,
        cornerBound: range.cornerBound,
        widest,
    };
    /** The first bound a heading's landing misses, or null where it
     *  fits: the name the preview gives what moved the side target. */
    const readMiss = (heading: number): MachineFeedLimit | null => {
        const { depth, side } = land(heading);
        if (Math.abs(heading) > bounds.netLimitRadians)
            return MachineFeedLimit.Net;
        if (depth > bounds.deepest) return MachineFeedLimit.EndWall;
        if (Math.abs(side) > bounds.sideBound) return MachineFeedLimit.SideWall;
        if (Math.abs(side) + depth > bounds.cornerBound)
            return MachineFeedLimit.CornerWall;
        return null;
    };
    const asked = askedZ ?? readMachineFeedTargetZ(kind, tuning);
    const sineWidest = Math.sin(bounds.widest);
    const askedHeading = Math.asin(
        Math.min(Math.max(asked / reach, -sineWidest), sineWidest),
    );
    let heading = pickDigHeading(readDigHeadings(bounds), askedHeading);
    //  A heading a hair inside the net's edge that rounding still holds
    //  takes the edge itself, which the bisection checked.
    if (heading !== null && !isClearAt(heading))
        heading = (heading < 0 ? -1 : 1) * bounds.netLimitRadians;
    const miss = readMiss(askedHeading);
    const sideLimit: DigSideLimit | null =
        miss ?? (Math.abs(asked) > reach * sineWidest ? "widest-angle" : null);
    const fitted = heading === null || readMiss(heading) ? null : land(heading);
    const { depth } = fitted ?? land(0);
    const carAlong = Math.max(
        Math.min(depth + digRunUp, floorEnd),
        court.netThickness / 2 + footprintRadius,
    );
    //  With no heading that fits and no room for a car behind the straight
    //  drive, the machine aims at the end wall, whose check holds the feed.
    //  A drive that comes down short of the net still aims past it, so the
    //  machine's trace finds it on the floor or the net.
    const aimAlong =
        fitted || depth <= bounds.deepest
            ? Math.max(depth, netHalf)
            : court.length / 2;
    return {
        car: { x: -carAlong, z: 0 },
        aimX: -aimAlong,
        landing: { x: -depth, z: fitted?.side ?? 0 },
        /** Whether a heading's landing fits; the straight drive's where not. */
        fits: fitted !== null,
        /** Null where the drive comes down at the side target asked for. */
        sideLimit:
            fitted && Math.abs(fitted.side - asked) > 1e-9 ? sideLimit : null,
    };
}
