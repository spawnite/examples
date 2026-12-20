import {
    createQuery,
    measureLength,
    ReadOnly,
    readEach,
    TransformTrait,
    type TickSource,
} from "@spawnite/engine/core";
import {
    readLandmarkSites,
    readPostLights,
    type ClaimLight,
} from "../landmarks/sites";
import { readLanternLights, type LanternLight } from "../night/lanterns";
import { isRunning, SiegeTrait } from "../night/siege";
import { PineEventTrait } from "../pine/eventTrait";
import { pineWard } from "../pine/rules";

//  A claim's light as every rule reads it: every burning lantern's circle
//  and every road post's, as the design page's "what counts as light"
//  names it. The PvP rules, healing (`deep/healing.ts`), the Deep's
//  creatures (`deep/population.ts`) and a ward night's hunt, hold and hit
//  rule (`night/siege.ts`, `night/ward.ts`, `night/wardRule.ts`) read this
//  one list. A carried lamp lights the picture and is never safe ground,
//  so it does not count here. Lights overlap, so the rules read their
//  union: a point is lit when any circle holds it.
//  The Pine's ward joins them while its event runs.
//  ponytail: the game has no ruin glow yet; it joins here as it lands.

export type { ClaimLight } from "../landmarks/sites";

/** A point on the ground. */
export interface GroundPoint {
    x: number;
    z: number;
}

interface ClaimLightPool {
    lanterns: LanternLight[];
    pine: ClaimLight[];
}

const claimLightPools = new WeakMap<ClaimLight[], ClaimLightPool>();
const burning: ClaimLight[] = [];

/** Every claim's light burning at `source`'s tick, written into `into`:
 *  each burning lantern's, and each road post's, which burns at every
 *  hour. An output array and its pooled records may be reused on its next
 *  read. */
export function readClaimLights(
    source: TickSource,
    into?: ClaimLight[],
): ClaimLight[] {
    const world = "tick" in source ? source.world : source;
    const lights = into ?? [];
    let pool = into && claimLightPools.get(into);
    if (!pool) {
        pool = { lanterns: [], pine: [] };
        if (into) claimLightPools.set(into, pool);
    }
    const { lanterns, pine } = pool;
    readLanternLights(source, lanterns);
    lights.length = 0;
    for (const light of lanterns) if (light.isLit) lights.push(light);
    //  A road post's light, which no siege puts out.
    for (const post of readPostLights(readLandmarkSites(world)))
        lights.push(post);
    let pineCount = 0;
    readEach(world, pineEvents, ([, , { position }], siege) => {
        if (!isRunning(siege)) return;
        const ward = (pine[pineCount++] ??= { x: 0, z: 0, radius: 0 });
        ward.x = position.x;
        ward.z = position.z;
        ward.radius = pineWard.radius.start;
        lights.push(ward);
    });
    return lights;
}

//  The Pine's ward while its event runs, written in place.
const pineEvents = createQuery(
    ReadOnly(PineEventTrait, SiegeTrait, TransformTrait),
);

/** Whether `lights` hold `x`, `z`: inside any circle or on its rim, as
 *  healing reads it. */
export function isInLights(
    lights: readonly ClaimLight[],
    x: number,
    z: number,
): boolean {
    return lights.some(
        (light) => measureLength(x - light.x, z - light.z) <= light.radius,
    );
}

/** Whether `x`, `z` stands inside a burning claim's light. */
export function isInClaimLightAt(source: TickSource, x: number, z: number) {
    return isInLights(readClaimLights(source, burning), x, z);
}

/** A circle on the ground, such as a light grown by the hold's margin. */
export interface Circle {
    x: number;
    z: number;
    radius: number;
}

//  The grown circles of each call, written in place.
const circles: Circle[] = [];

/** Metres a candidate may sit inside a grown circle and still count as
 *  past it: the rounding of the arithmetic that put it on the rim. */
const tolerance = 1e-6;

/** Whether no circle holds `x`, `z` deeper than `tolerance`. */
function isClearOf(x: number, z: number) {
    return circles.every(
        (circle) =>
            measureLength(x - circle.x, z - circle.z) >=
            circle.radius - tolerance,
    );
}

/** The point at least `margin` metres past every one of `lights` nearest
 *  `x`, `z`. The nearest point outside a union of circles lies on one
 *  circle's rim straight out from its middle, or where two rims cross, so
 *  the call grows each circle by `margin`, tries each such point, and
 *  keeps the nearest no grown circle holds. Null only for a point no light
 *  holds. */
export function findNearestUnlit(
    lights: readonly ClaimLight[],
    x: number,
    z: number,
    margin: number,
): GroundPoint | null {
    if (!isInLights(lights, x, z)) return null;
    return findNearestClear(lights, x, z, margin);
}

/** Where two circles' rims cross, and what to call with each point. */
export interface VisitCircleIntersectionsOptions {
    a: Circle;
    b: Circle;
    visit: (x: number, z: number) => void;
}

/** Calls `visit` with each point where the rims of `a` and `b` cross,
 *  none where they do not: along the line between the middles, then out
 *  to either side. */
export function visitCircleIntersections({
    a,
    b,
    visit,
}: VisitCircleIntersectionsOptions) {
    const apart = measureLength(b.x - a.x, b.z - a.z);
    if (
        apart === 0 ||
        apart > a.radius + b.radius ||
        apart < Math.abs(a.radius - b.radius)
    )
        return;
    const along =
        (a.radius * a.radius - b.radius * b.radius + apart * apart) /
        (2 * apart);
    const out = Math.sqrt(Math.max(0, a.radius * a.radius - along * along));
    const unitX = (b.x - a.x) / apart;
    const unitZ = (b.z - a.z) / apart;
    const footX = a.x + unitX * along;
    const footZ = a.z + unitZ * along;
    visit(footX - unitZ * out, footZ + unitX * out);
    visit(footX + unitZ * out, footZ - unitX * out);
}

/** `findNearestUnlit` for any point, lit or not, such as one on a rim the
 *  arithmetic left a hair outside it. */
function findNearestClear(
    lights: readonly ClaimLight[],
    x: number,
    z: number,
    margin: number,
): GroundPoint | null {
    circles.length = 0;
    for (const light of lights)
        circles.push({ x: light.x, z: light.z, radius: light.radius + margin });
    let best: GroundPoint | null = null;
    let bestAway = Infinity;
    const offer = (candidateX: number, candidateZ: number) => {
        if (!isClearOf(candidateX, candidateZ)) return;
        const away = measureLength(candidateX - x, candidateZ - z);
        if (away >= bestAway) return;
        best = { x: candidateX, z: candidateZ };
        bestAway = away;
    };
    for (const circle of circles) {
        const across = x - circle.x;
        const along = z - circle.z;
        const away = measureLength(across, along);
        //  At the post itself, every way out is as near: east.
        if (away === 0) offer(circle.x + circle.radius, circle.z);
        else {
            const scale = circle.radius / away;
            offer(circle.x + across * scale, circle.z + along * scale);
        }
    }
    const one = circles[0];
    const two = circles[1];
    if (!one || !two) return best;
    const pair: VisitCircleIntersectionsOptions = {
        a: one,
        b: two,
        visit: offer,
    };
    for (let first = 0; first < circles.length; first++)
        for (let second = first + 1; second < circles.length; second++) {
            const a = circles[first];
            const b = circles[second];
            if (!a || !b) continue;
            pair.a = a;
            pair.b = b;
            visitCircleIntersections(pair);
        }
    return best;
}

/** Where a move from `from`, unlit, to `to` first enters `lights`, and
 *  the light it enters there; null where the move enters none. */
function findFirstEntry(
    lights: readonly ClaimLight[],
    from: GroundPoint,
    to: GroundPoint,
): { light: ClaimLight; x: number; z: number } | null {
    const stepX = to.x - from.x;
    const stepZ = to.z - from.z;
    const span = stepX * stepX + stepZ * stepZ;
    if (span === 0) return null;
    let first: ClaimLight | null = null;
    let earliest = Infinity;
    for (const light of lights) {
        //  The share t of the move at which it meets the rim, the smaller
        //  root of |from + t * step - middle| = radius.
        const offsetX = from.x - light.x;
        const offsetZ = from.z - light.z;
        const half = offsetX * stepX + offsetZ * stepZ;
        const rest =
            offsetX * offsetX + offsetZ * offsetZ - light.radius * light.radius;
        const reach = half * half - span * rest;
        if (reach < 0) continue;
        const share = (-half - Math.sqrt(reach)) / span;
        if (share < 0 || share > 1 || share >= earliest) continue;
        first = light;
        earliest = share;
    }
    return first
        ? {
              light: first,
              x: from.x + stepX * earliest,
              z: from.z + stepZ * earliest,
          }
        : null;
}

/** Where the hold stands a character, and whether it stops there, its
 *  sideways speed spent against the light, or slides on along the rim. */
export interface HoldPoint extends GroundPoint {
    isStop: boolean;
}

/** Where the hold stands a character whose move from `from`, unlit, to
 *  `to` entered a light anywhere along it: on the side the move came in
 *  by, `margin` metres past every light. Where the move ends on the half of the light it entered
 *  that it came in by, the character slides along that light's rim to the
 *  point nearest `to`; past that light's middle it stops where it entered,
 *  so even a shove that carries it past the middle in one tick never comes
 *  out on the far side, nor does one that crosses the light whole. Null for
 *  a move that enters no light. */
export function findHoldPoint(
    lights: readonly ClaimLight[],
    from: GroundPoint,
    to: GroundPoint,
    margin: number,
): HoldPoint | null {
    //  The whole move, not its end alone: a move may cross a light and end
    //  unlit beyond it.
    const entry = findFirstEntry(lights, from, to);
    if (!entry) {
        const out = findNearestUnlit(lights, to.x, to.z, margin);
        return out && { ...out, isStop: true };
    }
    const { light } = entry;
    const grown = light.radius + margin;
    circles.length = 0;
    for (const each of lights)
        circles.push({ x: each.x, z: each.z, radius: each.radius + margin });
    //  The entry's direction from the light's middle, and the end's.
    const inX = entry.x - light.x;
    const inZ = entry.z - light.z;
    const endX = to.x - light.x;
    const endZ = to.z - light.z;
    const endAway = measureLength(endX, endZ);
    if (endAway > 0 && inX * endX + inZ * endZ > 0) {
        const slideX = light.x + (endX / endAway) * grown;
        const slideZ = light.z + (endZ / endAway) * grown;
        if (isClearOf(slideX, slideZ))
            return { x: slideX, z: slideZ, isStop: false };
    }
    const inAway = measureLength(inX, inZ);
    if (inAway > 0) {
        const stopX = light.x + (inX / inAway) * grown;
        const stopZ = light.z + (inZ / inAway) * grown;
        if (isClearOf(stopX, stopZ))
            return { x: stopX, z: stopZ, isStop: true };
    }
    //  Where the entry meets a second light, such as where two rims cross,
    //  the nearest unlit ground to the entry itself.
    const out = findNearestClear(lights, entry.x, entry.z, margin);
    return out && { ...out, isStop: true };
}

/** Metres from `point` to the nearest point of the segment from `from` to
 *  `to`. */
export function measureToSegment(
    point: GroundPoint,
    from: GroundPoint,
    to: GroundPoint,
): number {
    const stepX = to.x - from.x;
    const stepZ = to.z - from.z;
    const span = stepX * stepX + stepZ * stepZ;
    const share =
        span === 0
            ? 0
            : Math.min(
                  1,
                  Math.max(
                      0,
                      ((point.x - from.x) * stepX +
                          (point.z - from.z) * stepZ) /
                          span,
                  ),
              );
    return measureLength(
        point.x - (from.x + stepX * share),
        point.z - (from.z + stepZ * share),
    );
}
