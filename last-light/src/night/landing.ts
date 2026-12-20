import { measureLength } from "@spawnite/engine/core";
import {
    visitCircleIntersections,
    type Circle,
    type VisitCircleIntersectionsOptions,
} from "../pvp/light";

//  Where the arena's hold may land a character it stands back, as a list
//  to test in order: the nearest points on the lines that bound them, a
//  window of the floor near those, and one slice of a lattice over the
//  whole legal area. The slice turns with the tick, so every lattice point
//  is tried within a few seconds and no blocked spot is tried twice in a
//  row. Pure and stateless, so the room and the page that predicts the
//  character list the same points on the same tick.

/** A limit a character keeps to: within `radius` of its middle, or
 *  outside it. */
export interface LandingLimit extends Circle {
    isInside: boolean;
}

/** A band round a middle a character's floor is sampled in: from `from`
 *  to `to` metres out. */
export interface LandingArea {
    x: number;
    z: number;
    from: number;
    to: number;
}

/** The legal area one character may land in. */
export interface LandingRegion {
    /** Discs one of which the character must stand in; none asks none. */
    anyOf: Circle[];
    /** Limits the character keeps to, every one. */
    allOf: LandingLimit[];
    /** Rising lines the character keeps `clear` metres off, either side. */
    bands: Circle[];
    clear: number;
    /** The lines whose nearest points, and crossings, are tried first. */
    edges: Circle[];
    /** Where the lattice samples the floor. */
    areas: LandingArea[];
}

/** A point to try, and its distance from the character. */
export interface LandingPoint {
    x: number;
    z: number;
    distance: number;
}

/** Metres between the lattice's points, anchored to the world.
 *  ponytail: a clear pocket narrower than about 1.4 m, a capsule's width
 *  and the lattice's half-diagonal, can fall between its points; a finer
 *  lattice lifts it, at the cost of a longer period. */
export const latticeMetres = 0.5;
/** The edges' nearest points and crossings tried at most, nearest the
 *  character first. */
export const edgeTests = 8;
/** Metres round each edge point the near window takes the lattice's
 *  points from, and how many at most, nearest the character first. */
export const nearReach = 3;
export const nearTests = 32;
/** Lattice points a slice holds at most. */
export const sliceTests = 64;
/** A slice's side for a region of more areas than a slice holds points,
 *  its period 1,024 ticks.
 *  ponytail: such a slice pages through its points, and a region whose
 *  areas change between visits can skip one. No arena layout reaches it,
 *  since a character's areas are the nights that hold them. */
const overflowSliceSide = 32;
/** Metres a limit may be passed by and still count as kept: the margin
 *  the hold's trim stops inside, and the rounding of the arithmetic. */
const limitGive = 0.02;
const bandGive = 1e-6;

/** Whether the point is too close to a rising wall for a landing. */
export function isInLandingBand(distanceFromWall: number, clearance: number) {
    return Math.abs(distanceFromWall) < clearance - bandGive;
}

/** Whether `x`, `z` is legal in `region`. */
export function isLegalLanding(region: LandingRegion, x: number, z: number) {
    if (region.anyOf.length > 0) {
        let isIn = false;
        for (const disc of region.anyOf)
            if (measureLength(x - disc.x, z - disc.z) <= disc.radius) {
                isIn = true;
                break;
            }
        if (!isIn) return false;
    }
    for (const limit of region.allOf) {
        const away = measureLength(x - limit.x, z - limit.z);
        if (
            limit.isInside
                ? away > limit.radius + limitGive
                : away < limit.radius - limitGive
        )
            return false;
    }
    for (const band of region.bands)
        if (
            isInLandingBand(
                measureLength(x - band.x, z - band.z) - band.radius,
                region.clear,
            )
        )
            return false;
    return true;
}

/** The side, in lattice points, of the slices `region`'s areas are cut
 *  into: the least whose slices each hold at most `sliceTests` points, by
 *  a bound on the points each band holds, the lesser of its area's and
 *  its square's. A square holds one point once the spacing passes its
 *  width, so a region of at most `sliceTests` areas always fits, and only
 *  one of more takes `overflowSliceSide`, whose slices page through their
 *  points. Its square is how many ticks pass before a slice comes round
 *  again.
 *  ponytail: the side follows the region, so the search reaches every
 *  point within one period only for a walker whose areas hold for that
 *  period. A cursor kept on the walker, or one whole search after a set
 *  time held, would lift it. */
export function readSliceSide(region: LandingRegion) {
    if (region.areas.length > sliceTests) return overflowSliceSide;
    for (let side = 1; ; side++) {
        const spacing = side * latticeMetres;
        const reach = spacing * Math.SQRT1_2;
        let bound = 0;
        for (const area of region.areas) {
            const outer = area.to + reach;
            const inner = Math.max(area.from - reach, 0);
            const across = Math.floor((2 * area.to) / spacing) + 1;
            bound += Math.min(
                (Math.PI * (outer * outer - inner * inner)) / spacing ** 2,
                across * across,
            );
        }
        if (bound <= sliceTests) return side;
    }
}

//  The points of each call, pooled, and the lattice points the near
//  window listed.
const pool: LandingPoint[] = [];
let used = 0;
const taken = new Set<number>();
let fromX = 0;
let fromZ = 0;
let region: LandingRegion;
let into: LandingPoint[] = [];

function offer(x: number, z: number) {
    if (!isLegalLanding(region, x, z)) return;
    const point = (pool[used++] ??= { x: 0, z: 0, distance: 0 });
    point.x = x;
    point.z = z;
    point.distance = measureLength(x - fromX, z - fromZ);
    into.push(point);
}

const crossing: VisitCircleIntersectionsOptions = {
    a: { x: 0, z: 0, radius: 0 },
    b: { x: 0, z: 0, radius: 0 },
    visit: offer,
};

/** A key for the lattice point `i`, `j`, unique within a million points
 *  of the world's middle each way. */
const keyOf = (i: number, j: number) => (i + 1e6) * 4e6 + (j + 1e6);

const byDistance = (a: LandingPoint, b: LandingPoint) =>
    a.distance - b.distance || a.x - b.x || a.z - b.z;

//  The edges whose points and crossings a call lists, and the part of
//  the slice it tries, written in place.
const nearEdges: Circle[] = [];
const sliceBatch: LandingPoint[] = [];

/** How far the character stands off `edge`'s line. */
const readLineGap = (edge: Circle) =>
    Math.abs(measureLength(fromX - edge.x, fromZ - edge.z) - edge.radius);

const byLineGap = (a: Circle, b: Circle) =>
    readLineGap(a) - readLineGap(b) || a.x - b.x || a.z - b.z;

/** Writes into `out` the points to try for a character at `x`, `z` on
 *  tick `tick`, in order: the nearest point on each of the `edgeTests`
 *  nearest edges and where two of them cross, the nearest `edgeTests` of
 *  those, then up to `nearTests` lattice points within `nearReach` of
 *  them, then this tick's slice of the lattice over the areas, each part
 *  nearest first and every point legal. A slice past `sliceTests` takes
 *  its next part each period. Pooled: read them before the next call. */
export function listLandings(
    of: LandingRegion,
    x: number,
    z: number,
    tick: number,
    out: LandingPoint[],
): LandingPoint[] {
    used = 0;
    fromX = x;
    fromZ = z;
    region = of;
    out.length = 0;
    taken.clear();
    //  The edges' nearest points and crossings, of the nearest edges.
    into = out;
    nearEdges.length = 0;
    for (const edge of of.edges) nearEdges.push(edge);
    if (nearEdges.length > edgeTests) {
        nearEdges.sort(byLineGap);
        nearEdges.length = edgeTests;
    }
    for (const edge of nearEdges) {
        const away = measureLength(x - edge.x, z - edge.z);
        //  On the middle itself, every way out is as near: +x.
        const outX = away > 0 ? (x - edge.x) / away : 1;
        const outZ = away > 0 ? (z - edge.z) / away : 0;
        offer(edge.x + outX * edge.radius, edge.z + outZ * edge.radius);
    }
    for (let first = 0; first < nearEdges.length; first++)
        for (let second = first + 1; second < nearEdges.length; second++) {
            crossing.a = nearEdges[first];
            crossing.b = nearEdges[second];
            visitCircleIntersections(crossing);
        }
    out.sort(byDistance);
    if (out.length > edgeTests) out.length = edgeTests;
    const edges = out.length;
    //  The near window. A point it lists is taken, so a slice skips it.
    const window: LandingPoint[] = [];
    into = window;
    const step = latticeMetres;
    const seen = new Set<number>();
    for (let index = 0; index < edges; index++) {
        const edge = out[index];
        const iFrom = Math.ceil((edge.x - nearReach) / step);
        const jFrom = Math.ceil((edge.z - nearReach) / step);
        for (let i = iFrom; i * step <= edge.x + nearReach; i++)
            for (let j = jFrom; j * step <= edge.z + nearReach; j++) {
                const px = i * step;
                const pz = j * step;
                if (measureLength(px - edge.x, pz - edge.z) > nearReach)
                    continue;
                const key = keyOf(i, j);
                if (seen.has(key)) continue;
                seen.add(key);
                offer(px, pz);
            }
    }
    window.sort(byDistance);
    for (let index = 0; index < Math.min(window.length, nearTests); index++) {
        const point = window[index];
        taken.add(
            keyOf(Math.round(point.x / step), Math.round(point.z / step)),
        );
        out.push(point);
    }
    //  This tick's slice.
    const slice: LandingPoint[] = [];
    seen.clear();
    into = slice;
    const side = readSliceSide(of);
    const period = side * side;
    const turn = ((tick % period) + period) % period;
    const iMod = turn % side;
    const jMod = Math.floor(turn / side);
    for (const area of of.areas) {
        const iLow = Math.ceil((area.x - area.to) / step);
        const jLow = Math.ceil((area.z - area.to) / step);
        const iFrom = iLow + ((((iMod - iLow) % side) + side) % side);
        const jFrom = jLow + ((((jMod - jLow) % side) + side) % side);
        for (let i = iFrom; i * step <= area.x + area.to; i += side)
            for (let j = jFrom; j * step <= area.z + area.to; j += side) {
                const px = i * step;
                const pz = j * step;
                const away = measureLength(px - area.x, pz - area.z);
                if (away < area.from || away > area.to) continue;
                const key = keyOf(i, j);
                if (seen.has(key)) continue;
                seen.add(key);
                offer(px, pz);
            }
    }
    //  A slice past the budget takes its next part each period, in the
    //  lattice's own order, so a character that moves between periods
    //  still meets every point. The part is then tried nearest first,
    //  less the points the near window listed.
    const start =
        slice.length > sliceTests
            ? (Math.floor((tick - turn) / period) * sliceTests) % slice.length
            : 0;
    const from = start < 0 ? start + slice.length : start;
    sliceBatch.length = 0;
    for (let index = 0; index < Math.min(slice.length, sliceTests); index++) {
        const point = slice[(from + index) % slice.length];
        const key = keyOf(
            Math.round(point.x / step),
            Math.round(point.z / step),
        );
        if (!taken.has(key)) sliceBatch.push(point);
    }
    sliceBatch.sort(byDistance);
    for (const point of sliceBatch) out.push(point);
    return out;
}

/** The first of `region`'s points for a character at `x`, `z`, trying
 *  every slice of its lattice from tick `tick` on, that `isClear` lets it
 *  land on, or null. Whole for a region of at most `sliceTests` areas,
 *  whose slices each fit one page; one of more pages through its slices
 *  and can miss a point. */
export function pickWholeLanding(
    of: LandingRegion,
    x: number,
    z: number,
    tick: number,
    isClear: (x: number, z: number) => boolean,
    out: LandingPoint[],
): LandingPoint | null {
    const turns = readSliceSide(of) ** 2;
    for (let turn = 0; turn < turns; turn++) {
        const point = pickLanding(of, x, z, tick + turn, isClear, out);
        if (point) return point;
    }
    return null;
}

/** The first of `region`'s points for a character at `x`, `z` on tick
 *  `tick` that `isClear` lets it land on, or null. */
export function pickLanding(
    of: LandingRegion,
    x: number,
    z: number,
    tick: number,
    isClear: (x: number, z: number) => boolean,
    out: LandingPoint[],
): LandingPoint | null {
    for (const point of listLandings(of, x, z, tick, out))
        if (isClear(point.x, point.z)) return point;
    return null;
}
