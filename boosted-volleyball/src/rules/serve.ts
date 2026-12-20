import { cosine, sine } from "@spawnite/engine/core";
import { Vector3, type Vector3Like } from "three";
import type { ArenaNumbers } from "../arena/dimensions";
import { readCurveRadius } from "../arena/surface";
import type { Tuning } from "../tuning/defaults";
import { findSideAt, readOtherSide, readSideSign, type Side } from "./sides";

//  The serve's launches: the room's lob when the serve clock runs out, and
//  the cap and the raise a served hit takes. Each is solved by stepping a
//  launch the way the ball's flight steps it, drag included, since the
//  engine's launch solver leaves drag out and a solved lob lands short.
//  Pure, from + - * /, square roots and the engine's sine and cosine, so
//  the hitter's page and the room shape a served hit alike.

/** Metres a serve lands inside a curved court's sand edge. */
const sandEdgeRoom = 0.05;

/** What a launch is stepped by: the ball's pull, drag and size, the net
 *  wall it must clear, the roof it must stay under, and the tick. */
export interface ServeFlight {
    /** Metres a second squared, downward. */
    gravity: number;
    drag: number;
    radius: number;
    netHeight: number;
    netThickness: number;
    roofHeight: number;
    /** Half the floor's length: the end wall's distance from the net. */
    halfLength: number;
    /** Half the floor's width, and how far each corner wall cuts in. */
    halfWidth: number;
    cornerCut: number;
    /** How far in from each wall the ball's centre lands on the flat
     *  floor: its radius, or the curve's where the walls curve wider, with
     *  room inside the sand's edge, whose toe meets a ball just past it. */
    landingMargin: number;
    deltaSeconds: number;
}

/** The flight a serve is stepped by, from the tuning and the walls the
 *  arena stands. */
export function readServeFlight(
    tuning: Readonly<Tuning>,
    walls: ArenaNumbers,
    deltaSeconds: number,
): ServeFlight {
    return {
        gravity: tuning.ballGravity,
        drag: tuning.ballDrag,
        radius: tuning.ballRadius,
        netHeight: walls.netHeight,
        netThickness: walls.netThickness,
        roofHeight: walls.roofHeight,
        halfLength: walls.length / 2,
        halfWidth: walls.width / 2,
        cornerCut: walls.cornerCut,
        landingMargin:
            readCurveRadius(walls) > 0
                ? Math.max(tuning.ballRadius, readCurveRadius(walls)) +
                  sandEdgeRoom
                : tuning.ballRadius,
        deltaSeconds,
    };
}

/** Where a launch goes, stepped as the flight steps it. */
export interface LaunchPath {
    /** The lowest the ball's centre passes over the net wall, past its
     *  top plus the radius, metres: below 0, it meets the wall. Infinity
     *  for a launch that never passes over it. */
    netClearance: number;
    /** The highest the ball's centre rises, metres. */
    highest: number;
    /** Where the ball's centre stands as it lands, or null for one that
     *  has not landed after `tracedSeconds`. */
    landingX: number | null;
    landingZ: number | null;
}

/** The longest a launch is stepped. */
const tracedSeconds = 20;

/** Steps `velocity` from `from` as the ball's flight steps a tick, gravity,
 *  then drag, then the move, through the open court: no wall or roof turns
 *  it, so a launch that would meet one is read as if it passed.
 *  ponytail: a copy of the engine's flight step, since the engine reads a
 *  flight only from a launched entity; a pure `traceFlight` in the engine
 *  would replace it. */
export function traceLaunch(
    from: Vector3Like,
    velocity: Vector3Like,
    flight: ServeFlight,
): LaunchPath {
    const { gravity, drag, radius, netHeight, netThickness, deltaSeconds } =
        flight;
    const band = netThickness / 2 + radius;
    const top = netHeight + radius;
    let [x, y, z] = [from.x, from.y, from.z];
    let [vx, vy, vz] = [velocity.x, velocity.y, velocity.z];
    let lowest = Infinity;
    let highest = y;
    for (let elapsed = 0; elapsed < tracedSeconds; elapsed += deltaSeconds) {
        vy -= gravity * deltaSeconds;
        if (drag > 0) {
            const speed = Math.sqrt(vx * vx + vy * vy + vz * vz);
            const kept = 1 / (1 + drag * speed * deltaSeconds);
            vx *= kept;
            vy *= kept;
            vz *= kept;
        }
        const [dx, dy, dz] = [
            vx * deltaSeconds,
            vy * deltaSeconds,
            vz * deltaSeconds,
        ];
        //  The share of the move before the centre comes down to the
        //  floor's top plus the radius.
        const landing = y + dy <= radius && dy < 0 ? (y - radius) / -dy : 1;
        lowest = Math.min(
            lowest,
            readBandLow(x, y, dx * landing, dy * landing, band),
        );
        highest = Math.max(highest, y + dy * landing);
        if (landing < 1)
            return {
                netClearance: lowest - top,
                highest,
                landingX: x + dx * landing,
                landingZ: z + dz * landing,
            };
        x += dx;
        y += dy;
        z += dz;
    }
    return {
        netClearance: lowest - top,
        highest,
        landingX: null,
        landingZ: null,
    };
}

/** The lowest height a straight move from (x, y) by (dx, dy) holds inside
 *  the net wall's band, |x| at most `band`, or Infinity outside it. The
 *  move is straight, so its lowest is at one end of its part inside. */
function readBandLow(
    x: number,
    y: number,
    dx: number,
    dy: number,
    band: number,
): number {
    const [x0, x1] = [x, x + dx];
    if (Math.max(x0, x1) < -band || Math.min(x0, x1) > band) return Infinity;
    if (dx === 0) return Math.min(y, y + dy);
    const heightAt = (at: number) => y + (dy * (at - x)) / dx;
    const enter = Math.min(Math.max(x0, -band), band);
    const leave = Math.min(Math.max(x1, -band), band);
    return Math.min(heightAt(enter), heightAt(leave));
}

/** Whether `path` lands with the ball wholly on the flat floor of
 *  `flight`'s court: inside its end, side and corner walls, and short of
 *  their curves. */
function landsInside(path: LaunchPath, flight: ServeFlight) {
    if (path.landingX === null || path.landingZ === null) return false;
    const { halfLength, halfWidth, cornerCut, landingMargin } = flight;
    const [x, z] = [Math.abs(path.landingX), Math.abs(path.landingZ)];
    return (
        x <= halfLength - landingMargin &&
        z <= halfWidth - landingMargin &&
        (halfLength + halfWidth - cornerCut - x - z) / Math.SQRT2 >=
            landingMargin
    );
}

/** The lob's initial upward speed in metres per second for a ball held at
 *  1.4 m. The solver adds `lobUpStep` when a try fails to clear the net wall
 *  and subtracts it when the arc would hit the roof. */
const lobUpSeed = 6.4;
const lobUpStep = 0.25;
const lobUpMost = 40;
const lobUpLeast = 1;
const upBisections = 12;
/** The bracket the forward speed is solved in, metres a second. */
const lobForwardMost = 60;
const bisections = 48;
/** The widest a raised serve's aim turns across the court: its sideways
 *  speed at most this share of its speed toward the net. */
const widestAim = 0.5;

/** A solved lob: its launch, and whether it is the full solution. */
export interface ServeLob {
    velocity: Vector3;
    /** False where the sliders leave no launch under the serve cap and
     *  the roof that clears the net wall and lands `serveRaiseLanding`
     *  past it, and the dev panel warns. The launch is then the deepest,
     *  none past the cap, that clears the wall under the roof and lands
     *  on the far half's floor, short of the mark or past it, as
     *  `pickDeepestLaunch` picks. */
    isFull: boolean;
}

/** The launch from `from` that lands `serveRaiseLanding` metres past the
 *  net wall on `toward`'s half, its centre clearing the wall's top by
 *  `serveNetMargin`, under the roof and never faster than the serve cap,
 *  heading along `heading` across the floor, straight at the net by
 *  default: the timeout serve, and a short serve's raise. The upward speed
 *  starts at 6.4 m/s and rises until the arc clears the wall, or falls
 *  while the arc would meet the roof and still clears the wall, and the
 *  forward speed is solved for the landing at each. */
export function solveServeLob(
    from: Vector3Like,
    toward: Side,
    tuning: Readonly<Tuning>,
    flight: ServeFlight,
    heading: { x: number; z: number } = { x: readSideSign(toward), z: 0 },
): ServeLob {
    const sign = readSideSign(toward);
    const margin = tuning.serveNetMargin;
    //  The mark, short of the end wall where the floor is short. A mark
    //  moved in is no full solution, so the dev panel still warns.
    const room = flight.landingMargin + margin;
    const mark = Math.min(tuning.serveRaiseLanding, flight.halfLength - room);
    const isMarkKept = mark === tuning.serveRaiseLanding;
    //  The aim turned in where it would land past a side or corner wall at
    //  the mark: the path across the floor is straight, since drag only
    //  slows it.
    const across =
        (sign * mark - from.x) / (heading.x === 0 ? sign : heading.x);
    const widest = Math.max(
        0,
        Math.min(
            flight.halfWidth - room,
            flight.halfLength +
                flight.halfWidth -
                flight.cornerCut -
                room * Math.SQRT2 -
                mark,
        ),
    );
    const landingZ = from.z + across * heading.z;
    const aimZ =
        Math.abs(landingZ) <= widest || across <= 0
            ? heading.z
            : (Math.sign(landingZ) * widest - from.z) / across;
    const length = Math.sqrt(heading.x * heading.x + aimZ * aimZ);
    const [hx, hz] = [heading.x / length, aimZ / length];
    const ceiling = flight.roofHeight - flight.radius - margin;
    const cap = tuning.serveSpeedCap > 0 ? tuning.serveSpeedCap : Infinity;
    const mostUp = Math.min(lobUpMost, cap);
    const beyondOf = (landingX: number | null) =>
        landingX === null ? Infinity : sign * landingX - mark;
    //  A launch traced and let go, written into one scratch, since the
    //  search traces thousands inside a tick.
    const scratch = { x: 0, y: 0, z: 0 };
    const launchAt = (up: number, forward: number) => {
        scratch.x = hx * forward;
        scratch.y = up;
        scratch.z = hz * forward;
        return scratch;
    };
    //  A launch the search keeps.
    const keepLaunch = (up: number, forward: number) =>
        new Vector3(hx * forward, up, hz * forward);
    //  The fastest forward speed at `up` under the cap.
    const mostAt = (up: number) =>
        cap === Infinity
            ? lobForwardMost
            : Math.sqrt(Math.max(0, cap * cap - up * up));
    //  The least forward speed at `up`, at most `most`, that lands
    //  `depth` metres or more past the net's middle on `toward`'s half,
    //  by `steps` halvings. A launch lands deeper the faster it goes.
    const solveForward = (
        up: number,
        depth: number,
        most: number,
        steps: number,
    ) => {
        let [low, high] = [0, most];
        for (let step = 0; step < steps; step++) {
            const middle = (low + high) / 2;
            const landingX = traceLaunch(
                from,
                launchAt(up, middle),
                flight,
            ).landingX;
            if (landingX !== null && sign * landingX < depth) low = middle;
            else high = middle;
        }
        return high;
    };
    //  The launch at `up` that lands on the mark, or at the cap where the
    //  cap leaves it short.
    const solveAt = (up: number) => {
        const most = mostAt(up);
        const atMost = traceLaunch(from, launchAt(up, most), flight);
        const capped = { velocity: keepLaunch(up, most), path: atMost };
        if (beyondOf(atMost.landingX) < 0)
            return { ...capped, reaches: false, capped };
        const velocity = keepLaunch(
            up,
            solveForward(up, mark, most, bisections),
        );
        return {
            velocity,
            path: traceLaunch(from, velocity, flight),
            reaches: true,
            capped,
        };
    };
    //  A ball whose centre rises past this meets the roof.
    const roof = flight.roofHeight - flight.radius;
    const isUnderRoof = (path: LaunchPath) => path.highest <= roof;
    const isClearing = (tried: ReturnType<typeof solveAt>) =>
        tried.reaches && tried.path.netClearance >= margin;
    //  Upward from the seed, then downward, the first launch that clears
    //  the net wall and lands on the mark, never past the cap.
    //  A cap under the lowest lob leaves one launch: 45° at the cap.
    const start =
        mostUp < lobUpLeast ? mostUp / Math.SQRT2 : Math.min(lobUpSeed, mostUp);
    const ups: number[] = [];
    for (let up = start; up <= mostUp; up += lobUpStep) ups.push(up);
    for (let up = start - lobUpStep; up >= lobUpLeast; up -= lobUpStep)
        ups.push(up);
    const tried: (ReturnType<typeof solveAt> & { up: number })[] = [];
    let found: (typeof tried)[number] | undefined;
    for (const up of ups) {
        const each = { up, ...solveAt(up) };
        tried.push(each);
        if (isClearing(each)) {
            found = each;
            break;
        }
    }
    if (!found) return { velocity: pickFallback(), isFull: false };
    let { up, ...solved } = found;
    //  The lowest arc that clears, between the last step short and the
    //  first clear, so a low roof keeps room above it.
    if (up > start) {
        let [short, clear] = [up - lobUpStep, up];
        for (let step = 0; step < upBisections; step++) {
            const middle = (short + clear) / 2;
            const at = solveAt(middle);
            if (isClearing(at)) {
                clear = middle;
                solved = at;
            } else short = middle;
        }
        up = clear;
    }
    while (solved.path.highest > ceiling && up - lobUpStep >= lobUpLeast) {
        const lower = solveAt(up - lobUpStep);
        if (!isClearing(lower)) break;
        up -= lobUpStep;
        solved = lower;
    }
    //  The lowest clearing arc still meets the roof or a wall: no full
    //  solution.
    if (!isUnderRoof(solved.path) || !landsInside(solved.path, flight))
        return { velocity: pickFallback(), isFull: false };
    //  A mark moved in is the configured mark missed: under a cap, the
    //  deepest capped arc (F-18).
    if (!isMarkKept)
        return {
            velocity: cap === Infinity ? solved.velocity : pickFallback(),
            isFull: false,
        };
    return { velocity: solved.velocity, isFull: true };

    /** The fallback (F-18): the deepest of every launch weighed, none
     *  past the cap: the arcs tried, each with its launch at the cap, the
     *  two ends of each upward speed's legal span, and under a cap every
     *  launch at it. */
    function pickFallback(): Vector3 {
        const launches = [
            ...tried.flatMap((each) => [each, each.capped]),
            ...ups.flatMap(readLegalSpan),
            ...(cap === Infinity
                ? []
                : sweepCappedLaunches(from, { x: hx, z: hz }, cap, flight)),
        ];
        return (
            pickDeepestLaunch(launches, { toward, margin, flight })?.velocity ??
            new Vector3()
        );
    }

    /** The shortest and the deepest launch at `up` that clear the net
     *  wall by the margin, stay under the roof and land on the far half's
     *  floor, none past the cap, or none where no launch at `up` does. A
     *  launch lands deeper the faster it goes, so the floor is one span of
     *  forward speeds, from the net wall's far face to where the aim
     *  leaves the floor at an end, side or corner wall. Inside it the
     *  launches that clear are one span too, which may be narrow. */
    function readLegalSpan(up: number): TracedLaunch[] {
        const most = mostAt(up);
        //  The fastest launch at `up` meets the most drag and rises least:
        //  where it meets the roof, every launch at `up` does.
        if (traceLaunch(from, launchAt(up, most), flight).highest > roof)
            return [];
        const near = flight.netThickness / 2 + flight.radius;
        const least = solveForward(up, near, most, spanSteps);
        const isInside = (forward: number) =>
            landsInside(
                traceLaunch(from, launchAt(up, forward), flight),
                flight,
            );
        if (least >= most || !isInside(least)) return [];
        let [inside, outside] = [least, most];
        if (isInside(most)) inside = most;
        else
            for (let step = 0; step < spanSteps; step++) {
                const middle = (inside + outside) / 2;
                if (isInside(middle)) inside = middle;
                else outside = middle;
            }
        const span = findScoredSpan(
            (forward) => {
                const path = traceLaunch(from, launchAt(up, forward), flight);
                return Math.min(
                    path.netClearance - margin,
                    roof - path.highest,
                );
            },
            least,
            inside,
            spanSteps,
        );
        if (!span) return [];
        return [span.low, span.high].map((forward) => {
            const velocity = keepLaunch(up, forward);
            return { velocity, path: traceLaunch(from, velocity, flight) };
        });
    }
}

/** Steps of each search of a legal span: its two ends on the floor, its
 *  best launch and the two ends that clear. 24 narrow a 60 m/s range to
 *  a few millimetres a second. */
const spanSteps = 24;

/** The golden ratio's share, which keeps one of the search's two points
 *  at each narrowing. */
const goldenShare = 0.6180339887498949;

/** The span of `[low, high]` where `score` is 0 or more, or null where it
 *  stays below 0, for a score that rises to one peak and falls, either
 *  side of it possibly empty: the peak by a golden-section search of
 *  `steps` narrowings, then each end that scores below 0 by `steps`
 *  halvings toward the peak. A span narrower than the sampling between
 *  `low` and `high` is still found, since the search follows the score
 *  uphill. */
export function findScoredSpan(
    score: (at: number) => number,
    low: number,
    high: number,
    steps: number,
): { low: number; high: number } | null {
    let [from, to] = [low, high];
    let left = to - goldenShare * (to - from);
    let right = from + goldenShare * (to - from);
    let [leftScore, rightScore] = [score(left), score(right)];
    for (let step = 0; step < steps; step++)
        if (leftScore >= rightScore) {
            to = right;
            [right, rightScore] = [left, leftScore];
            left = to - goldenShare * (to - from);
            leftScore = score(left);
        } else {
            from = left;
            [left, leftScore] = [right, rightScore];
            right = from + goldenShare * (to - from);
            rightScore = score(right);
        }
    const [lowScore, highScore] = [score(low), score(high)];
    let [peak, best] =
        leftScore >= rightScore ? [left, leftScore] : [right, rightScore];
    if (lowScore > best) [peak, best] = [low, lowScore];
    if (highScore > best) [peak, best] = [high, highScore];
    if (best < 0) return null;
    //  The last point at or above 0 between `kept`, which scores 0 or
    //  more, and `past`, which scores below.
    const findEnd = (kept: number, past: number) => {
        for (let step = 0; step < steps; step++) {
            const middle = (kept + past) / 2;
            if (score(middle) >= 0) kept = middle;
            else past = middle;
        }
        return kept;
    };
    return {
        low: lowScore >= 0 ? low : findEnd(peak, low),
        high: highScore >= 0 ? high : findEnd(peak, high),
    };
}

/** A launch and where it goes. */
export interface TracedLaunch {
    velocity: Vector3;
    path: LaunchPath;
}

/** The elevations the capped sweep tries, degrees: from 45° down to
 *  89.5° up, every half degree, so a shallow arc from a high hold and a
 *  steep one over a tall net wall are both among them. */
const sweepLowest = -45;
const sweepHighest = 89.5;
const sweepStep = 0.5;

/** Every launch at `cap` from `from`, along `heading`, a unit direction
 *  across the floor, at each elevation of the sweep, traced. */
export function sweepCappedLaunches(
    from: Vector3Like,
    heading: { x: number; z: number },
    cap: number,
    flight: ServeFlight,
): TracedLaunch[] {
    const launches: TracedLaunch[] = [];
    for (
        let degrees = sweepLowest;
        degrees <= sweepHighest;
        degrees += sweepStep
    ) {
        const angle = (degrees * Math.PI) / 180;
        const forward = cap * cosine(angle);
        const velocity = new Vector3(
            heading.x * forward,
            cap * sine(angle),
            heading.z * forward,
        );
        launches.push({ velocity, path: traceLaunch(from, velocity, flight) });
    }
    return launches;
}

/** The fallback's pick among `launches` toward `toward`'s half (F-18): the
 *  deepest that clears the net wall by `margin` under the roof and lands
 *  on that half's floor, or else the shallowest that clears under the
 *  roof, or else the deepest under the roof, or else the deepest. Null
 *  for no launch. */
export function pickDeepestLaunch(
    launches: readonly TracedLaunch[],
    {
        toward,
        margin,
        flight,
    }: { toward: Side; margin: number; flight: ServeFlight },
): TracedLaunch | null {
    const sign = readSideSign(toward);
    const roof = flight.roofHeight - flight.radius;
    const depthOf = ({ path }: TracedLaunch) =>
        path.landingX === null ? Infinity : sign * path.landingX;
    const under = launches.filter(({ path }) => path.highest <= roof);
    const clearing = under.filter(
        (each) => each.path.netClearance >= margin && depthOf(each) > 0,
    );
    const inside = clearing.filter(({ path }) => landsInside(path, flight));
    const [pool, isDeepest] =
        inside.length > 0
            ? [inside, true]
            : clearing.length > 0
              ? [clearing, false]
              : under.length > 0
                ? [under, true]
                : [launches, true];
    let best: TracedLaunch | null = pool[0] ?? null;
    for (const each of pool)
        if (
            best &&
            (isDeepest
                ? depthOf(each) > depthOf(best)
                : depthOf(each) < depthOf(best))
        )
            best = each;
    return best;
}

/** The launch a served hit takes: capped at the serve cap first, its
 *  direction kept, then, with the raise on, a launch that would meet the
 *  net wall or land on the server's own half is raised to land past the
 *  wall, along the hit's aim where it points across the net. */
export function shapeServe(
    velocity: Vector3Like,
    from: Vector3Like,
    tuning: Readonly<Tuning>,
    flight: ServeFlight,
): Vector3 {
    const shaped = new Vector3(velocity.x, velocity.y, velocity.z);
    const cap = tuning.serveSpeedCap;
    if (cap > 0 && shaped.length() > cap) shaped.setLength(cap);
    if (tuning.serveRaise !== 1) return shaped;
    const toward = readOtherSide(findSideAt(from.x));
    const sign = readSideSign(toward);
    const path = traceLaunch(from, shaped, flight);
    //  A launch that meets the roof comes down where the open-court trace
    //  cannot tell, so it is raised too. A side wall turns only the speed
    //  across the court, so the landing's half stands.
    const isShort =
        path.netClearance < 0 ||
        path.highest > flight.roofHeight - flight.radius ||
        (path.landingX !== null && sign * path.landingX < 0);
    if (!isShort) return shaped;
    const isAcross = sign * shaped.x > 0;
    const heading = isAcross
        ? {
              x: shaped.x,
              z: Math.min(
                  Math.max(shaped.z, -widestAim * Math.abs(shaped.x)),
                  widestAim * Math.abs(shaped.x),
              ),
          }
        : { x: sign, z: 0 };
    return solveServeLob(from, toward, tuning, flight, heading).velocity;
}
