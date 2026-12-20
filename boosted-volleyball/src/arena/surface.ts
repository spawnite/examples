import { measureLength } from "@spawnite/engine/core";
import { Side } from "../rules/sides";
import type { ArenaNumbers } from "./dimensions";

//  The arena's surface as a car and a ball meet it, in one pure function:
//  the full court's convex shell, every edge rounded by one radius, and
//  each half clipped by its own flat net plane. For a point it gives the
//  signed clearance to the nearest surface, the normal into the clear
//  volume, the nearest point, and the feature, a mask of the planes that
//  make it. A radius of 0 gives the flat court. The colliders use the
//  same planes so contacts agree with the surface query.

/** What a feature of the surface is, as the car and the rules read it. */
export enum SurfaceTag {
    Floor = "floor",
    /** The floor's curve up into a wall or a corner cut, blends included. */
    FootCurve = "foot-curve",
    /** An end or a side wall's flat face. */
    Wall = "wall",
    /** A 45° corner wall's flat face. */
    CornerCut = "corner-cut",
    /** The upright curve where two upright faces meet. */
    Crease = "crease",
    NetPlane = "net-plane",
    /** A top edge's face, or any curve that meets it or the roof. */
    UpperBevel = "upper-bevel",
    Roof = "roof",
}

/** The nearest surface to a point. */
export interface SurfaceHit {
    /** Metres from the point to the surface along `normal`: positive in
     *  the clear volume, negative behind the surface. */
    clearance: number;
    /** The unit normal at the nearest point, into the clear volume. */
    normal: [x: number, y: number, z: number];
    /** The nearest point on the surface. */
    point: [x: number, y: number, z: number];
    /** The planes that make the feature, one bit each (`PlaneBit`). */
    feature: number;
    tag: SurfaceTag;
    /** Whether the feature holds a car, or only blocks it. */
    holds: boolean;
}

/** Each plane's bit in a feature: fixed, whatever the numbers. */
export const PlaneBit = {
    floor: 1 << 0,
    roof: 1 << 1,
    /** The end walls, orange's at -x and blue's at +x. */
    endOrange: 1 << 2,
    endBlue: 1 << 3,
    /** The side walls, at -z and +z. */
    sideNear: 1 << 4,
    sideFar: 1 << 5,
    /** The corner cuts, by the signs of x and z. */
    cornerOrangeNear: 1 << 6,
    cornerOrangeFar: 1 << 7,
    cornerBlueNear: 1 << 8,
    cornerBlueFar: 1 << 9,
    /** The top edges' faces, along the end walls then the side walls. */
    bevelOrange: 1 << 10,
    bevelBlue: 1 << 11,
    bevelNear: 1 << 12,
    bevelFar: 1 << 13,
    netOrange: 1 << 14,
    netBlue: 1 << 15,
} as const;

const corners =
    PlaneBit.cornerOrangeNear |
    PlaneBit.cornerOrangeFar |
    PlaneBit.cornerBlueNear |
    PlaneBit.cornerBlueFar;
const bevels =
    PlaneBit.bevelOrange |
    PlaneBit.bevelBlue |
    PlaneBit.bevelNear |
    PlaneBit.bevelFar;
const upper =
    PlaneBit.roof |
    PlaneBit.bevelOrange |
    PlaneBit.bevelBlue |
    PlaneBit.bevelNear |
    PlaneBit.bevelFar;
const nets = PlaneBit.netOrange | PlaneBit.netBlue;

/** A half-space `normal · p <= offset`, its unit normal pointing out of
 *  the court, and its bit. */
export interface CourtPlane {
    readonly bit: number;
    readonly nx: number;
    readonly ny: number;
    readonly nz: number;
    readonly offset: number;
}

/** The arena's surface for one applied arena: the core's planes, the
 *  shell's planes moved `radius` in, and each half's net plane. Only
 *  `buildArenaSurface` makes one, so a query never meets an empty or
 *  hand-made plane set. */
class Surface {
    //  Makes the class nominal: a spread or a literal is not a surface.
    declare private readonly built: never;
    readonly radius: number;
    readonly core: readonly CourtPlane[];
    readonly net: Readonly<Record<Side, CourtPlane>>;
    /** The ground outdoors in place of the court's shell, or null for the
     *  court. */
    readonly open: OpenGround | null;

    constructor(numbers: ArenaNumbers, open: OpenGround | null = null) {
        this.open = open;
        const radius = readCurveRadius(numbers);
        const t = numbers.netThickness / 2;
        this.radius = radius;
        const { keepsCorner, keepsBevel } = readKeptCuts(numbers);
        this.core = Object.freeze(
            readCourtPlanes(numbers)
                .filter(
                    ({ bit }) =>
                        (keepsCorner || !(bit & corners)) &&
                        (keepsBevel || !(bit & bevels)),
                )
                .map((plane) =>
                    Object.freeze({ ...plane, offset: plane.offset - radius }),
                ),
        );
        this.net = Object.freeze({
            [Side.Orange]: Object.freeze({
                bit: PlaneBit.netOrange,
                nx: 1,
                ny: 0,
                nz: 0,
                offset: -t,
            }),
            [Side.Blue]: Object.freeze({
                bit: PlaneBit.netBlue,
                nx: -1,
                ny: 0,
                nz: 0,
                offset: -t,
            }),
        });
    }
}

const half = Math.SQRT1_2;

/** Metres every face of the core keeps at the largest radius, so the
 *  floor never meets an upper bevel and a half's floor reaches its net. */
const keptFace = 0.5;

/** The largest radius the court `numbers` leave room for: a wall face
 *  still stands between the floor and the roof or the top edges' faces,
 *  a half's flat floor still reaches the net, and the core keeps the same
 *  cross-section across the net's slab, so the shell beside the net is
 *  the side walls' and never a corner cut's. A corner cut or a top edge
 *  narrower than the curve is not kept: it vanishes into the curve. */
export function measureCurveRadiusLimit({
    length,
    width,
    roofHeight,
    cornerCut,
    topEdge,
    netThickness,
}: ArenaNumbers) {
    //  The core's wall stands from y = R up to the roof moved in, R under
    //  it, and to the top edge's face moved in, which meets the wall
    //  (√2 - 1) R lower than it would at R = 0.
    const underRoof = (roofHeight - keptFace) / 2;
    const underBevel =
        topEdge > 0
            ? (roofHeight - topEdge / Math.SQRT2 - keptFace) / Math.SQRT2
            : underRoof;
    const toNet = length / 2 - netThickness / 2 - keptFace;
    //  The core's corner cut meets its side wall (√2 - 1) R nearer the
    //  net than the shell's does, which must stay outside the net's slab.
    const byNet =
        cornerCut > 0
            ? (length / 2 - cornerCut - netThickness / 2) / (Math.SQRT2 - 1)
            : toNet;
    return Math.max(
        0,
        Math.min(underRoof, underBevel, toNet, byNet, width / 2 - keptFace),
    );
}

/** Whether the corner cuts and the top edges keep a face of their own at
 *  the curve the court is built at. A corner cut or a top edge narrower
 *  than the curve leaves no face on the core: the core's face is the
 *  shell's less 2 (√2 - 1) R, so its plane is left out, and the curve runs
 *  straight from one wall to the next. */
export function readKeptCuts(numbers: ArenaNumbers) {
    const absorbed = 2 * (Math.SQRT2 - 1) * readCurveRadius(numbers) + 1e-9;
    return {
        keepsCorner: numbers.cornerCut * Math.SQRT2 > absorbed,
        keepsBevel: numbers.topEdge > absorbed,
    };
}

/** A point on a wall, level, and the wall's level normal there. */
export interface WallSample {
    at: Pick<Point, "x" | "z">;
    normal: Pick<Point, "x" | "z">;
}

/** Metres up to where a wall's flat face ends, under its top edge or the
 *  roof, at the sampled point of a wall.
 *  The shell is its core grown by the curve's radius R, so the point
 *  stands R along its normal from a point of the core's wall, and its
 *  flat face ends at that core point's top: the lowest of the core's roof
 *  and its top edges' planes there. */
export function measureFlatWallTop(
    numbers: ArenaNumbers,
    { at: { x, z }, normal }: WallSample,
) {
    const radius = readCurveRadius(numbers);
    const roof = numbers.roofHeight - radius;
    if (!readKeptCuts(numbers).keepsBevel) return roof;
    const { sideLine, endLine } = readTopEdgeLines(numbers);
    return Math.min(
        roof,
        sideLine - Math.abs(z) + radius * Math.abs(normal.z),
        endLine - Math.abs(x) + radius * Math.abs(normal.x),
    );
}

/** The core's top edges as |z| + y and |x| + y at their planes: the
 *  shell's lines, the top edge cut topEdge / √2 down from the roof, less
 *  √2 R where the core stands R inside them. */
export function readTopEdgeLines(numbers: ArenaNumbers) {
    const reach = numbers.roofHeight - numbers.topEdge / Math.SQRT2;
    const inset = Math.SQRT2 * readCurveRadius(numbers);
    return {
        sideLine: numbers.width / 2 + reach - inset,
        endLine: numbers.length / 2 + reach - inset,
    };
}

/** Metres up to where a side or end wall's flat face ends, as
 *  `measureFlatWallTop` reads it in a side wall's middle. */
export function readFlatWallTop(numbers: ArenaNumbers) {
    return measureFlatWallTop(numbers, {
        at: { x: 0, z: numbers.width / 2 },
        normal: { x: 0, z: 1 },
    });
}

/** The radius the surface is built at: the slider, clamped to what the
 *  court leaves room for. */
export function readCurveRadius(numbers: ArenaNumbers) {
    return Math.min(
        Math.max(numbers.curveRadius, 0),
        measureCurveRadiusLimit(numbers),
    );
}

/** The court's flat shell, the inner faces the colliders stand at, as
 *  planes pointing out, in the bits' order: the one home of their
 *  equations, which the drawn court reads too. A corner cut or a top edge
 *  of 0 adds no plane. */
export function readCourtPlanes({
    length,
    width,
    roofHeight,
    cornerCut,
    topEdge,
}: ArenaNumbers): CourtPlane[] {
    const halfLength = length / 2;
    const halfWidth = width / 2;
    const planes: CourtPlane[] = [
        { bit: PlaneBit.floor, nx: 0, ny: -1, nz: 0, offset: 0 },
        { bit: PlaneBit.roof, nx: 0, ny: 1, nz: 0, offset: roofHeight },
        { bit: PlaneBit.endOrange, nx: -1, ny: 0, nz: 0, offset: halfLength },
        { bit: PlaneBit.endBlue, nx: 1, ny: 0, nz: 0, offset: halfLength },
        { bit: PlaneBit.sideNear, nx: 0, ny: 0, nz: -1, offset: halfWidth },
        { bit: PlaneBit.sideFar, nx: 0, ny: 0, nz: 1, offset: halfWidth },
    ];
    if (cornerCut > 0) {
        //  Through the points `cornerCut` in from the corner along both
        //  walls: |x| + |z| = L/2 + W/2 - cut.
        const offset = (halfLength + halfWidth - cornerCut) * half;
        const bits = [
            PlaneBit.cornerOrangeNear,
            PlaneBit.cornerOrangeFar,
            PlaneBit.cornerBlueNear,
            PlaneBit.cornerBlueFar,
        ];
        [-1, 1].forEach((sx, i) =>
            [-1, 1].forEach((sz, j) =>
                planes.push({
                    bit: bits[i * 2 + j] ?? 0,
                    nx: sx * half,
                    ny: 0,
                    nz: sz * half,
                    offset,
                }),
            ),
        );
    }
    if (topEdge > 0) {
        //  Cuts topEdge / √2 off the wall and the roof.
        const cut = topEdge / Math.SQRT2;
        const ends = (halfLength + roofHeight - cut) * half;
        const sides = (halfWidth + roofHeight - cut) * half;
        planes.push(
            {
                bit: PlaneBit.bevelOrange,
                nx: -half,
                ny: half,
                nz: 0,
                offset: ends,
            },
            {
                bit: PlaneBit.bevelBlue,
                nx: half,
                ny: half,
                nz: 0,
                offset: ends,
            },
            {
                bit: PlaneBit.bevelNear,
                nx: 0,
                ny: half,
                nz: -half,
                offset: sides,
            },
            {
                bit: PlaneBit.bevelFar,
                nx: 0,
                ny: half,
                nz: half,
                offset: sides,
            },
        );
    }
    return planes;
}

/** The arena's surface for one applied arena, as `buildArenaSurface`
 *  makes it: the type only, so nothing else constructs one. */
export type ArenaSurface = Surface;

/** The surface of the court `numbers` describe, built once a rebuild. */
export function buildArenaSurface(numbers: ArenaNumbers): ArenaSurface {
    return new Surface(numbers);
}

/** A solid box a car meets from any side, such as a platform. */
export interface SolidBox {
    min: readonly [number, number, number];
    max: readonly [number, number, number];
}

/** The ground outside the court: the floor's height at a point on the
 *  land or the sea, and the solid boxes that stand on it. */
export interface OpenGround {
    floorAt: (x: number, z: number) => number;
    /** The floor's highest point anywhere, m: a trace wholly over it
     *  skips the floor's search. */
    floorTop: number;
    boxes: readonly SolidBox[];
}

/** The ground outdoors for the flight course: `open`, with the arena
 *  `numbers` describe standing on it as one more solid box, met from
 *  outside. The net stands nowhere. */
export function buildOpenSurface(
    numbers: ArenaNumbers,
    open: OpenGround,
): ArenaSurface {
    const arena: SolidBox = {
        min: [-numbers.length / 2, -1, -numbers.width / 2],
        max: [numbers.length / 2, numbers.roofHeight, numbers.width / 2],
    };
    return new Surface(numbers, {
        floorAt: open.floorAt,
        floorTop: open.floorTop,
        boxes: Object.freeze([...open.boxes, arena]),
    });
}

/** Clearance a net reports on an open surface: farther than any car goes. */
const noNet = 1e6;

/** The feature a box's face makes, by its outward normal's rise. */
function readBoxFeature(ny: number) {
    if (ny > half) return PlaneBit.floor;
    if (ny < -half) return PlaneBit.roof;
    return PlaneBit.sideNear;
}

/** `open`'s nearest surface to `p`: the floor straight under it, or a
 *  box, whichever is nearer, the floor on a tie. */
function measureOpen(open: OpenGround, p: Point, out: SurfaceHit) {
    fillHit(out, p.y - open.floorAt(p.x, p.z), 0, 1, 0, p, PlaneBit.floor);
    for (const { min, max } of open.boxes) {
        const dx = Math.max(min[0] - p.x, 0, p.x - max[0]);
        const dy = Math.max(min[1] - p.y, 0, p.y - max[1]);
        const dz = Math.max(min[2] - p.z, 0, p.z - max[2]);
        const outsideBy = measureLength(dx, dy, dz);
        if (outsideBy > 0) {
            if (outsideBy >= out.clearance) continue;
            const nx = (p.x < min[0] ? -dx : dx) / outsideBy;
            const ny = (p.y < min[1] ? -dy : dy) / outsideBy;
            const nz = (p.z < min[2] ? -dz : dz) / outsideBy;
            fillHit(out, outsideBy, nx, ny, nz, p, readBoxFeature(ny));
            continue;
        }
        //  Inside: out through the nearest face, the top on a tie.
        let depth = max[1] - p.y;
        let nx = 0;
        let ny = 1;
        let nz = 0;
        if (p.y - min[1] < depth) {
            depth = p.y - min[1];
            ny = -1;
        }
        if (p.x - min[0] < depth) {
            depth = p.x - min[0];
            nx = -1;
            ny = 0;
        }
        if (max[0] - p.x < depth) {
            depth = max[0] - p.x;
            nx = 1;
            ny = 0;
        }
        if (p.z - min[2] < depth) {
            depth = p.z - min[2];
            nx = 0;
            ny = 0;
            nz = -1;
        }
        if (max[2] - p.z < depth) {
            depth = max[2] - p.z;
            nx = 0;
            ny = 0;
            nz = 1;
        }
        if (-depth >= out.clearance) continue;
        fillHit(out, -depth, nx, ny, nz, p, readBoxFeature(ny));
    }
    return out;
}

/** The tag of the feature the planes in `feature` make. */
export function readSurfaceTag(feature: number): SurfaceTag {
    if (feature & nets) return SurfaceTag.NetPlane;
    if (feature === PlaneBit.roof) return SurfaceTag.Roof;
    if (feature & upper) return SurfaceTag.UpperBevel;
    if (feature & PlaneBit.floor)
        return feature === PlaneBit.floor
            ? SurfaceTag.Floor
            : SurfaceTag.FootCurve;
    if (countBits(feature) > 1) return SurfaceTag.Crease;
    return feature & corners ? SurfaceTag.CornerCut : SurfaceTag.Wall;
}

function countBits(value: number) {
    let count = 0;
    for (let v = value; v; v &= v - 1) count++;
    return count;
}

function isHolding(tag: SurfaceTag) {
    return tag !== SurfaceTag.NetPlane;
}

type Point = Readonly<{ x: number; y: number; z: number }>;

/** A hit to pass as `out`, so a query in a loop allocates nothing. */
export function makeSurfaceHit(): SurfaceHit {
    return {
        clearance: 0,
        normal: [0, 1, 0],
        point: [0, 0, 0],
        feature: PlaneBit.floor,
        tag: SurfaceTag.Floor,
        holds: true,
    };
}

function fillHit(
    out: SurfaceHit,
    clearance: number,
    nx: number,
    ny: number,
    nz: number,
    p: Point,
    feature: number,
) {
    out.clearance = clearance;
    //  + 0 turns a -0 into 0, so a normal compares equal everywhere.
    out.normal[0] = nx + 0;
    out.normal[1] = ny + 0;
    out.normal[2] = nz + 0;
    out.point[0] = p.x - nx * clearance;
    out.point[1] = p.y - ny * clearance;
    out.point[2] = p.z - nz * clearance;
    out.feature = feature;
    out.tag = readSurfaceTag(feature);
    out.holds = isHolding(out.tag);
    return out;
}

/** How far `p` stands beyond `plane`, negative inside it. */
function beyond(plane: CourtPlane, x: number, y: number, z: number) {
    return plane.nx * x + plane.ny * y + plane.nz * z - plane.offset;
}

/** Slack on the core's planes, metres, for a projection that lands on
 *  one. */
const onPlane = 1e-9;

/** Whether (x, y, z) lies inside every plane of the core. */
function isInCore(
    core: readonly CourtPlane[],
    x: number,
    y: number,
    z: number,
) {
    //  Indexed loops here and in `measureShell`: an iterator a query
    //  would leave garbage on every wheel trace.
    for (let index = 0; index < core.length; index++)
        if (beyond(core[index], x, y, z) > onPlane) return false;
    return true;
}

/** The planes the point stands beyond, the scratch the projection reads. */
const outside: CourtPlane[] = [];
const projected = { x: 0, y: 0, z: 0 };

/** `p` projected onto the planes `a`, `b` and `c` where given: written to
 *  `projected`, false where they meet in no point or line. */
function project(p: Point, a: CourtPlane, b?: CourtPlane, c?: CourtPlane) {
    const ra = beyond(a, p.x, p.y, p.z);
    if (!b) {
        projected.x = p.x - a.nx * ra;
        projected.y = p.y - a.ny * ra;
        projected.z = p.z - a.nz * ra;
        return true;
    }
    //  p - Σ λi ni, with the Gram system G λ = r for the planes' residues.
    const rb = beyond(b, p.x, p.y, p.z);
    const ab = a.nx * b.nx + a.ny * b.ny + a.nz * b.nz;
    if (!c) {
        const det = 1 - ab * ab;
        if (det < 1e-9) return false;
        const la = (ra - ab * rb) / det;
        const lb = (rb - ab * ra) / det;
        projected.x = p.x - a.nx * la - b.nx * lb;
        projected.y = p.y - a.ny * la - b.ny * lb;
        projected.z = p.z - a.nz * la - b.nz * lb;
        return true;
    }
    const rc = beyond(c, p.x, p.y, p.z);
    const ac = a.nx * c.nx + a.ny * c.ny + a.nz * c.nz;
    const bc = b.nx * c.nx + b.ny * c.ny + b.nz * c.nz;
    //  Cramer's rule on [[1, ab, ac], [ab, 1, bc], [ac, bc, 1]].
    const det = 1 + 2 * ab * bc * ac - ab * ab - bc * bc - ac * ac;
    if (Math.abs(det) < 1e-9) return false;
    const la =
        (ra * (1 - bc * bc) - ab * (rb - bc * rc) + ac * (rb * bc - rc)) / det;
    const lb =
        (1 * (rb - bc * rc) - ra * (ab - bc * ac) + ac * (ab * rc - ac * rb)) /
        det;
    const lc =
        (1 * (rc - bc * rb) - ab * (ab * rc - ac * rb) + ra * (ab * bc - ac)) /
        det;
    projected.x = p.x - a.nx * la - b.nx * lb - c.nx * lc;
    projected.y = p.y - a.ny * la - b.ny * lb - c.ny * lc;
    projected.z = p.z - a.nz * la - b.nz * lb - c.nz * lc;
    return true;
}

/** The nearest candidate so far, for one query. */
const best = { distance: Infinity, feature: 0, x: 0, y: 0, z: 0 };

/** Keeps `projected` as the best candidate when it lies in the core and
 *  is strictly nearer `p`. */
function consider(core: readonly CourtPlane[], p: Point, bits: number) {
    if (!isInCore(core, projected.x, projected.y, projected.z)) return;
    const d = measureLength(
        p.x - projected.x,
        p.y - projected.y,
        p.z - projected.z,
    );
    if (d < best.distance - 1e-9) {
        best.distance = d;
        best.feature = bits;
        best.x = projected.x;
        best.y = projected.y;
        best.z = projected.z;
    }
}

/** Refuses a point with a coordinate that is not a finite number, which
 *  no surface can answer. */
function checkFinite(p: Point) {
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y) || !Number.isFinite(p.z))
        throw new Error(
            `The arena's surface takes a finite point, not (${p.x}, ${p.y}, ${p.z}).`,
        );
}

/** Samples along a trace that look for the floor's first crossing, 64
 *  intervals, about 8 mm apart on a wheel's 0.49 m of reach, so a dip
 *  into the rock between two clear ends is found.
 *  ponytail: a dip narrower than the samples' spacing, such as a ray that
 *  grazes the islet's crest, is missed. A floor that can bracket its first
 *  crossing along a segment would make the first hit certain. */
const floorSamples = 64;

/** Bisections that then pin the crossing: under 1 micron. */
const floorBisections = 16;

/** A trace's start and unit direction, scratch, so the trace allocates
 *  nothing in the step. */
const trace = { x: 0, y: 0, z: 0, dx: 0, dy: 0, dz: 0 };

/** How far the trace's point at `length` stands over `open`'s floor. */
function riseAt(open: OpenGround, length: number) {
    return (
        trace.y +
        trace.dy * length -
        open.floorAt(trace.x + trace.dx * length, trace.z + trace.dz * length)
    );
}

/** The trace's first crossing of `open`'s floor within `reach`, or -1. */
function crossFloor(open: OpenGround, reach: number) {
    if (trace.y + Math.min(0, trace.dy * reach) > open.floorTop) return -1;
    if (riseAt(open, 0) <= 0) return -1;
    let low = 0;
    for (let sample = 1; sample <= floorSamples; sample++) {
        const high = (reach * sample) / floorSamples;
        if (riseAt(open, high) > 0) {
            low = high;
            continue;
        }
        let under = high;
        for (let step = 0; step < floorBisections; step++) {
            const middle = (low + under) / 2;
            if (riseAt(open, middle) > 0) low = middle;
            else under = middle;
        }
        return under;
    }
    return -1;
}

/** A box's entry along the trace, scratch: its length, and the axis it
 *  enters through, 0, 1 or 2, with -1 for none. */
const entry = { near: 0, far: 0, axis: -1 };

/** Narrows `entry` by one axis's slab, from `low` to `high`, the trace at
 *  `from` moving `along` it: false where the trace misses the slab. */
function clipSlab(
    axis: number,
    from: number,
    along: number,
    low: number,
    high: number,
) {
    if (along === 0) return from >= low && from <= high;
    const one = (low - from) / along;
    const other = (high - from) / along;
    const enters = one < other ? one : other;
    const leaves = one < other ? other : one;
    if (enters > entry.near) {
        entry.near = enters;
        entry.axis = axis;
    }
    if (leaves < entry.far) entry.far = leaves;
    return entry.near <= entry.far;
}

/** Whether the trace enters `box` within `reach`, its length and axis then
 *  in `entry`: the slabs' latest entry before their earliest exit. A trace
 *  that starts inside it enters nothing. */
function enterBox({ min, max }: SolidBox, reach: number) {
    entry.near = 0;
    entry.far = reach;
    entry.axis = -1;
    return (
        clipSlab(0, trace.x, trace.dx, min[0], max[0]) &&
        clipSlab(1, trace.y, trace.dy, min[1], max[1]) &&
        clipSlab(2, trace.z, trace.dz, min[2], max[2]) &&
        entry.axis >= 0
    );
}

/** The trace's point at its crossing, scratch. */
const crossing = { x: 0, y: 0, z: 0 };

/** The first surface of `open` the trace from `start` along unit
 *  `direction` crosses within `reach`, written into `out` at the crossing:
 *  its length, or -1 where it crosses none. Outdoors the clear space is
 *  not convex, so a wheel's trace takes the first crossing, as a box's
 *  edge would otherwise hide its top. */
export function traceOpen(
    open: OpenGround,
    start: Point,
    direction: Point,
    reach: number,
    out: SurfaceHit,
): number {
    checkFinite(start);
    trace.x = start.x;
    trace.y = start.y;
    trace.z = start.z;
    trace.dx = direction.x;
    trace.dy = direction.y;
    trace.dz = direction.z;
    let best = crossFloor(open, reach);
    let nx = 0;
    let ny = 1;
    let nz = 0;
    let feature = PlaneBit.floor;
    for (const box of open.boxes) {
        if (!enterBox(box, reach)) continue;
        if (best >= 0 && entry.near >= best) continue;
        best = entry.near;
        const along =
            entry.axis === 0
                ? trace.dx
                : entry.axis === 1
                  ? trace.dy
                  : trace.dz;
        const sign = along > 0 ? -1 : 1;
        nx = entry.axis === 0 ? sign : 0;
        ny = entry.axis === 1 ? sign : 0;
        nz = entry.axis === 2 ? sign : 0;
        feature = readBoxFeature(ny);
    }
    if (best < 0) return -1;
    crossing.x = trace.x + trace.dx * best;
    crossing.y = trace.y + trace.dy * best;
    crossing.z = trace.z + trace.dz * best;
    fillHit(out, 0, nx, ny, nz, crossing, feature);
    return best;
}

/** The rounded shell's nearest surface to `p`, the net aside. */
export function measureShell(
    surface: ArenaSurface,
    p: Point,
    out: SurfaceHit = makeSurfaceHit(),
): SurfaceHit {
    checkFinite(p);
    if (surface.open) return measureOpen(surface.open, p, out);
    const { core, radius } = surface;
    outside.length = 0;
    for (let index = 0; index < core.length; index++) {
        const plane = core[index];
        if (beyond(plane, p.x, p.y, p.z) > onPlane) outside.push(plane);
    }
    if (outside.length === 0) {
        //  Inside the core: the nearest core face, plus the radius. The
        //  first plane wins a tie, in the bits' order.
        let nearest = core[0];
        let distance = Infinity;
        for (let index = 0; index < core.length; index++) {
            const plane = core[index];
            const d = -beyond(plane, p.x, p.y, p.z);
            if (d < distance) {
                distance = d;
                nearest = plane;
            }
        }
        if (!nearest) throw new Error("The arena's surface has no planes.");
        return fillHit(
            out,
            radius + distance,
            -nearest.nx,
            -nearest.ny,
            -nearest.nz,
            p,
            nearest.bit,
        );
    }
    //  Outside the core, its nearest point lies on the planes the point
    //  stands beyond: the court's neighbouring faces' normals never point
    //  apart, so no other plane bounds the projection. Every set of one,
    //  two or three of them is tried, and the nearest point inside the
    //  core wins. A larger set wins only when strictly nearer, so a tie
    //  goes to the feature with fewer planes, then to the lower bits.
    best.distance = Infinity;
    const n = outside.length;
    for (let i = 0; i < n; i++) {
        const a = outside[i];
        if (project(p, a)) consider(core, p, a.bit);
    }
    for (let i = 0; i < n; i++)
        for (let j = i + 1; j < n; j++) {
            const a = outside[i];
            const b = outside[j];
            if (project(p, a, b)) consider(core, p, a.bit | b.bit);
        }
    for (let i = 0; i < n; i++)
        for (let j = i + 1; j < n; j++)
            for (let k = j + 1; k < n; k++) {
                const a = outside[i];
                const b = outside[j];
                const c = outside[k];
                if (project(p, a, b, c))
                    consider(core, p, a.bit | b.bit | c.bit);
            }
    const d = best.distance;
    if (d === Infinity)
        throw new Error(
            `The arena's surface found no nearest point for (${p.x}, ${p.y}, ${p.z}): the core's planes meet in no point it stands beyond.`,
        );
    return fillHit(
        out,
        radius - d,
        (best.x - p.x) / d,
        (best.y - p.y) / d,
        (best.z - p.z) / d,
        p,
        best.feature,
    );
}

/** `side`'s flat net plane alone. */
export function measureNet(
    surface: ArenaSurface,
    side: Side,
    p: Point,
    out: SurfaceHit = makeSurfaceHit(),
): SurfaceHit {
    checkFinite(p);
    if (surface.open)
        return fillHit(out, noNet, 0, 1, 0, p, PlaneBit.netOrange);
    const plane = surface.net[side];
    return fillHit(
        out,
        -beyond(plane, p.x, p.y, p.z),
        -plane.nx,
        -plane.ny,
        -plane.nz,
        p,
        plane.bit,
    );
}

const netScratch = makeSurfaceHit();

/** The nearest surface of `side`'s half to `p`: the rounded shell's or
 *  the net plane's, whichever is nearer, the shell on a tie. */
export function measureSurface(
    surface: ArenaSurface,
    side: Side,
    p: Point,
    out: SurfaceHit = makeSurfaceHit(),
): SurfaceHit {
    measureShell(surface, p, out);
    const net = measureNet(surface, side, p, netScratch);
    if (net.clearance < out.clearance)
        fillHit(
            out,
            net.clearance,
            net.normal[0],
            net.normal[1],
            net.normal[2],
            p,
            net.feature,
        );
    return out;
}
