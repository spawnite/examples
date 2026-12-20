import type { ArenaNumbers } from "../arena/dimensions";
import type { Tuning } from "../tuning/defaults";
import { spendSteps } from "./share";

//  Where a launch the bot is weighing would come down: the flight's own
//  step, gravity then drag then the move, over the arena's walls and roof
//  as flat planes, and the net wall swept as the room's flight sweeps it.
//  The corner walls and the top edges are left out, so a ball into a
//  corner reads as off a square corner: a planner's estimate, which the
//  real flight replaces once the launch is made.

/** What a weighed launch does. */
export interface LaunchOutcome {
    /** Where the ball's centre is when it comes down on the floor. */
    landX: number;
    landZ: number;
    /** Seconds from the launch to the landing. */
    landSeconds: number;
    /** The highest the ball's centre rises. */
    apex: number;
    /** The side of the net it comes down on: -1 for -x, 1 for +x. */
    landSign: -1 | 1;
    /** Whether it met the net wall, its face or its top, before it first
     *  crossed the net's plane. */
    isNetted: boolean;
    /** How far the ball's surface passed over the net wall's top the first
     *  time it crossed, metres; Infinity where it never crossed. */
    clearance: number;
    /** The walls and the roof it met on the way down. */
    bounces: number;
}

const tickSeconds = 1 / 60;
const mostTicks = Math.round(8 / tickSeconds);
/** The flight's ticks that cost about one car step: a car step took 22
 *  to 33 times a flight tick on this server (2026-12-02, load 28 to 46). */
const ticksPerStep = 16;
export { ticksPerStep as flightTicksPerStep };
/** The most car steps one launch's weighing counts. */
export const launchSteps = Math.ceil(mostTicks / ticksPerStep);

/** Counts `ticks` of a ball's flight stepped against the tick's share. */
export function spendFlightTicks(ticks: number) {
    spendSteps(Math.ceil(ticks / ticksPerStep));
}

/** Where a sweep first meets the net wall: the share of the move, from 0
 *  to 1, and the wall's outward normal there, in x and y. */
export interface NetContact {
    fraction: number;
    normalX: number;
    normalY: number;
}

/** The smaller root of `a t^2 + b t + c = 0` within the move, or
 *  Infinity: where a sweep first enters the top edge's round. */
function enterRound(a: number, b: number, c: number) {
    if (a === 0 || c <= 0) return Infinity;
    const discriminant = b * b - 4 * a * c;
    if (discriminant < 0) return Infinity;
    const fraction = (-b - Math.sqrt(discriminant)) / (2 * a);
    return fraction >= 0 && fraction <= 1 ? fraction : Infinity;
}

/** Sweeps a ball of `radius` from `x, y` by `dx, dy` against the net wall,
 *  `netFace` either side of the net plane up to `netHeight`, and writes
 *  the first contact into `into`: true where it meets the wall within the
 *  move. The wall spans the court, so this is the room's sphere and box
 *  sweep in the court's cross-section: the two faces, the top and its two
 *  rounded edges. A ball that starts touching meets it at once where it
 *  moves into it, along the nearest way out, and passes where it moves
 *  out, as the room's does. */
export function sweepNet(
    x: number,
    y: number,
    dx: number,
    dy: number,
    radius: number,
    netFace: number,
    netHeight: number,
    into: NetContact,
): boolean {
    const reach = netFace + radius;
    if (Math.min(x, x + dx) > reach || Math.max(x, x + dx) < -reach)
        return false;
    if (Math.min(y, y + dy) > netHeight + radius) return false;
    //  Touching or inside at the start.
    const nearX = Math.min(Math.max(x, -netFace), netFace);
    const nearY = Math.min(y, netHeight);
    const awayX = x - nearX;
    const awayY = y - nearY;
    const gap = awayX * awayX + awayY * awayY;
    if (gap <= radius * radius) {
        let normalX = 0;
        let normalY = 0;
        if (gap > 0) {
            const length = Math.sqrt(gap);
            normalX = awayX / length;
            normalY = awayY / length;
        } else if (netFace - Math.abs(x) < netHeight - y)
            normalX = x >= 0 ? 1 : -1;
        else normalY = 1;
        if (dx * normalX + dy * normalY >= 0) return false;
        into.fraction = 0;
        into.normalX = normalX;
        into.normalY = normalY;
        return true;
    }
    let best = Infinity;
    //  A face, from the side the ball is on, below the top.
    if (dx !== 0) {
        const side = dx < 0 ? 1 : -1;
        const fraction = (side * reach - x) / dx;
        if (fraction >= 0 && fraction <= 1 && y + dy * fraction <= netHeight) {
            best = fraction;
            into.normalX = side;
            into.normalY = 0;
        }
    }
    //  The top, from above, between the faces.
    if (dy < 0) {
        const fraction = (netHeight + radius - y) / dy;
        if (
            fraction >= 0 &&
            fraction < best &&
            Math.abs(x + dx * fraction) <= netFace
        ) {
            best = fraction;
            into.normalX = 0;
            into.normalY = 1;
        }
    }
    //  The top's two edges, each a circle of the radius.
    for (const edge of [-netFace, netFace]) {
        const offX = x - edge;
        const offY = y - netHeight;
        const fraction = enterRound(
            dx * dx + dy * dy,
            2 * (offX * dx + offY * dy),
            offX * offX + offY * offY - radius * radius,
        );
        if (fraction >= best) continue;
        best = fraction;
        into.normalX = (offX + dx * fraction) / radius;
        into.normalY = (offY + dy * fraction) / radius;
    }
    if (best === Infinity) return false;
    into.fraction = best;
    return true;
}

const contact: NetContact = { fraction: 0, normalX: 0, normalY: 0 };

/** Steps a launch from `x, y, z` at `vx, vy, vz` to its landing, into
 *  `into`. */
export function weighLaunch(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    tuning: Readonly<Tuning>,
    arena: Readonly<ArenaNumbers>,
    into: LaunchOutcome,
): LaunchOutcome {
    const radius = tuning.ballRadius;
    const bounce = tuning.ballBounce;
    const drag = tuning.ballDrag;
    const gravity = tuning.ballGravity;
    const endX = arena.length / 2 - radius;
    const sideZ = arena.width / 2 - radius;
    const roof = arena.roofHeight - radius;
    const netTop = arena.netHeight + radius;
    const netFace = arena.netThickness / 2;
    into.apex = y;
    into.isNetted = false;
    into.clearance = Infinity;
    into.bounces = 0;
    /** Notes the first crossing of the net plane on the move from `ax, ay`
     *  to `bx, by`: the surface's clearance over the wall's top there. */
    const cross = (ax: number, ay: number, bx: number, by: number) => {
        if (into.clearance !== Infinity || ax < 0 === bx < 0) return;
        into.clearance = ay + (by - ay) * (ax / (ax - bx)) - netTop;
    };
    let ticks = 0;
    for (; ticks < mostTicks; ticks++) {
        vy -= gravity * tickSeconds;
        if (drag > 0) {
            const kept =
                1 /
                (1 +
                    drag *
                        Math.sqrt(vx * vx + vy * vy + vz * vz) *
                        tickSeconds);
            vx *= kept;
            vy *= kept;
            vz *= kept;
        }
        const dx = vx * tickSeconds;
        const dy = vy * tickSeconds;
        z += vz * tickSeconds;
        //  The net wall, swept: to the contact, off it along its normal,
        //  then the rest of the tick. Met before the ball first crosses,
        //  the launch is netted; met after, it is a return off the far
        //  side.
        if (sweepNet(x, y, dx, dy, radius, netFace, arena.netHeight, contact)) {
            const atX = x + dx * contact.fraction;
            const atY = y + dy * contact.fraction;
            cross(x, y, atX, atY);
            if (into.clearance === Infinity) into.isNetted = true;
            const closing = vx * contact.normalX + vy * contact.normalY;
            vx -= (1 + bounce) * closing * contact.normalX;
            vy -= (1 + bounce) * closing * contact.normalY;
            const left = (1 - contact.fraction) * tickSeconds;
            x = atX + vx * left;
            y = atY + vy * left;
            cross(atX, atY, x, y);
        } else {
            cross(x, y, x + dx, y + dy);
            x += dx;
            y += dy;
        }
        if (y > into.apex) into.apex = y;
        if (x > endX || x < -endX) {
            into.bounces++;
            x = Math.sign(x) * endX;
            vx = -vx * bounce;
        }
        if (z > sideZ || z < -sideZ) {
            into.bounces++;
            z = Math.sign(z) * sideZ;
            vz = -vz * bounce;
        }
        if (y > roof) {
            into.bounces++;
            y = roof;
            vy = -vy * bounce;
        }
        if (y <= radius) break;
    }
    //  The ticks stepped: the landing's own, or every one where the loop
    //  ran out first.
    const stepped = Math.min(ticks + 1, mostTicks);
    spendFlightTicks(stepped);
    into.landX = x;
    into.landZ = z;
    into.landSeconds = stepped * tickSeconds;
    into.landSign = x < 0 ? -1 : 1;
    return into;
}

/** A launch outcome to write into. */
export function createLaunchOutcome(): LaunchOutcome {
    return {
        landX: 0,
        landZ: 0,
        landSeconds: 0,
        apex: 0,
        landSign: 1,
        isNetted: false,
        clearance: Infinity,
        bounces: 0,
    };
}
