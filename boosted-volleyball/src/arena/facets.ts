import { measureLength } from "@spawnite/engine/core";
import { PlaneBit, type ArenaSurface, type CourtPlane } from "./surface";

//  The rounded shell of `surface.ts` as flat pieces. The core is the
//  court's shell with every plane moved the radius in, so the rounded
//  shell is every point within the radius of the core: each face of the
//  core moved out by the radius, a cylinder along each edge and a sphere
//  piece at each corner. From the core's corners, edges and faces this
//  gives the planes the ball bounces off, each one touching the rounded
//  shell, and the triangles the court is drawn with, each on it. Both come
//  from the same core, so what the ball meets and what a player sees are
//  one shape.

/** A point or a direction, metres. */
export type Vec = readonly [x: number, y: number, z: number];

/** A corner of the core, with the core's faces round it in order. */
export interface CoreCorner {
    point: Vec;
    faces: readonly CourtPlane[];
}

/** An edge of the core, where two of its faces meet. */
export interface CoreEdge {
    a: CourtPlane;
    b: CourtPlane;
    from: Vec;
    to: Vec;
}

/** A face of the core, its corners in order round it. */
export interface CoreFace {
    plane: CourtPlane;
    corners: readonly Vec[];
}

/** The core of a rounded shell: its corners, edges and faces, and the
 *  radius every one of them is rounded by. */
export interface CoreShape {
    radius: number;
    corners: readonly CoreCorner[];
    edges: readonly CoreEdge[];
    faces: readonly CoreFace[];
}

/** How far off a plane a point still lies on it, metres. */
const onPlane = 1e-6;

function dot(a: Vec, b: Vec) {
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function cross(a: Vec, b: Vec): Vec {
    return [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ];
}

function normalOf(plane: CourtPlane): Vec {
    return [plane.nx, plane.ny, plane.nz];
}

function distance(a: Vec, b: Vec) {
    return measureLength(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

/** The point three planes share, or null where two are parallel. */
function meet(a: CourtPlane, b: CourtPlane, c: CourtPlane): Vec | null {
    const na = normalOf(a);
    const nb = normalOf(b);
    const nc = normalOf(c);
    const bc = cross(nb, nc);
    const det = dot(na, bc);
    if (Math.abs(det) < 1e-9) return null;
    const ca = cross(nc, na);
    const ab = cross(na, nb);
    return [
        (a.offset * bc[0] + b.offset * ca[0] + c.offset * ab[0]) / det,
        (a.offset * bc[1] + b.offset * ca[1] + c.offset * ab[1]) / det,
        (a.offset * bc[2] + b.offset * ca[2] + c.offset * ab[2]) / det,
    ];
}

function gap(plane: CourtPlane, p: Vec) {
    return plane.nx * p[0] + plane.ny * p[1] + plane.nz * p[2] - plane.offset;
}

/** `points` in order round `normal`, the first the one `start` picks. */
function orderRound<T>(
    items: readonly T[],
    readPoint: (item: T) => Vec,
    normal: Vec,
): T[] {
    const points = items.map(readPoint);
    const centre: Vec = [0, 1, 2].map(
        (axis) =>
            points.reduce((sum, p) => sum + (p[axis] ?? 0), 0) / points.length,
    ) as unknown as Vec;
    const helper: Vec = Math.abs(normal[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    const u = cross(helper, normal);
    const v = cross(normal, u);
    const angle = (p: Vec) => {
        const d: Vec = [p[0] - centre[0], p[1] - centre[1], p[2] - centre[2]];
        return Math.atan2(dot(d, v), dot(d, u));
    };
    return items
        .map((item, index) => ({ item, angle: angle(points[index] ?? centre) }))
        .sort((first, second) => first.angle - second.angle)
        .map(({ item }) => item);
}

/** The core of `surface`: every corner where three or more of its planes
 *  meet, every edge two faces share, and every face with an area. */
export function readCoreShape(surface: ArenaSurface): CoreShape {
    const planes = surface.core;
    const found: { point: Vec; planes: Set<CourtPlane> }[] = [];
    for (let i = 0; i < planes.length; i++)
        for (let j = i + 1; j < planes.length; j++)
            for (let k = j + 1; k < planes.length; k++) {
                const a = planes[i];
                const b = planes[j];
                const c = planes[k];
                if (!a || !b || !c) continue;
                const point = meet(a, b, c);
                if (!point) continue;
                if (planes.some((plane) => gap(plane, point) > onPlane))
                    continue;
                if (
                    found.some(
                        (corner) => distance(corner.point, point) < onPlane,
                    )
                )
                    continue;
                found.push({
                    point,
                    planes: new Set(
                        planes.filter(
                            (plane) => Math.abs(gap(plane, point)) <= onPlane,
                        ),
                    ),
                });
            }
    const faces: CoreFace[] = [];
    for (const plane of planes) {
        const on = found.filter((corner) => corner.planes.has(plane));
        if (on.length < 3) continue;
        faces.push({
            plane,
            corners: orderRound(
                on,
                (corner) => corner.point,
                normalOf(plane),
            ).map((corner) => corner.point),
        });
    }
    const isFace = (plane: CourtPlane) =>
        faces.some((face) => face.plane === plane);
    const edges: CoreEdge[] = [];
    for (const [index, first] of faces.entries())
        for (const second of faces.slice(index + 1)) {
            const shared = found.filter(
                (corner) =>
                    corner.planes.has(first.plane) &&
                    corner.planes.has(second.plane),
            );
            //  The edge's two ends: the corners on it furthest apart.
            let from = shared[0];
            let to = shared[1];
            for (const [at, one] of shared.entries())
                for (const other of shared.slice(at + 1))
                    if (
                        from &&
                        to &&
                        distance(one.point, other.point) >
                            distance(from.point, to.point)
                    ) {
                        from = one;
                        to = other;
                    }
            if (!from || !to || distance(from.point, to.point) < onPlane)
                continue;
            edges.push({
                a: first.plane,
                b: second.plane,
                from: from.point,
                to: to.point,
            });
        }
    const corners = found.map(({ point, planes: around }) => {
        const own = [...around].filter(isFace);
        const sum: Vec = own.reduce<Vec>(
            (total, plane) => [
                total[0] + plane.nx,
                total[1] + plane.ny,
                total[2] + plane.nz,
            ],
            [0, 0, 0],
        );
        //  Round the corner's outward direction, its lowest plane first,
        //  so every world fans its piece the same way.
        const ordered = orderRound(own, normalOf, sum);
        const lowest = ordered.reduce(
            (best, plane, index) =>
                plane.bit < (ordered[best]?.bit ?? Infinity) ? index : best,
            0,
        );
        return {
            point,
            faces: [...ordered.slice(lowest), ...ordered.slice(0, lowest)],
        };
    });
    return { radius: surface.radius, corners, edges, faces };
}

/** The unit direction `wa a + wb b + wc c` points in: one point of a curve
 *  between faces whose outward normals are `a`, `b` and `c`. */
export function mixNormals(
    a: Vec,
    b: Vec,
    c: Vec,
    wa: number,
    wb: number,
    wc: number,
): Vec {
    const x = wa * a[0] + wb * b[0] + wc * c[0];
    const y = wa * a[1] + wb * b[1] + wc * c[1];
    const z = wa * a[2] + wb * b[2] + wc * c[2];
    const size = measureLength(x, y, z);
    return [x / size + 0, y / size + 0, z / size + 0];
}

/** How many pieces a curve between unit normals `a` and `b` takes so no
 *  piece turns through a chord longer than `chord`. */
function countSteps(a: Vec, b: Vec, chord: number) {
    return Math.max(1, Math.ceil(distance(a, b) / chord - 1e-9));
}

/** Each spherical piece at a corner as triangles of three face normals,
 *  fanned from the corner's first face. */
function* fanCorner(corner: CoreCorner) {
    const [first, ...rest] = corner.faces.map(normalOf);
    if (!first) return;
    for (let index = 0; index + 1 < rest.length; index++) {
        const b = rest[index];
        const c = rest[index + 1];
        if (b && c) yield [first, b, c] as const;
    }
}

/** How finely the ball's planes follow the curve: the most distance
 *  between two neighbouring unit normals (2 sin of half the angle), at the
 *  floor's corners and at the rest. */
export interface FacetChords {
    foot: number;
    upper: number;
}

/** The outward normals of the planes that bound the rounded shell from
 *  outside, every face's own included: each corner's piece, and through it
 *  each edge's, cut so no two neighbouring normals are further apart than
 *  the corner's chord. In a fixed order, with no repeat. */
export function readFacetNormals(
    shape: CoreShape,
    { foot, upper }: FacetChords,
): Vec[] {
    const normals: Vec[] = [];
    const seen = new Set<string>();
    const add = (normal: Vec) => {
        const key = normal.map((value) => value.toFixed(9)).join(",");
        if (seen.has(key)) return;
        seen.add(key);
        normals.push(normal);
    };
    for (const face of shape.faces) add(normalOf(face.plane));
    for (const corner of shape.corners) {
        const chord = corner.faces.some(({ bit }) => bit === PlaneBit.floor)
            ? foot
            : upper;
        for (const [a, b, c] of fanCorner(corner)) {
            const steps = Math.max(
                countSteps(a, b, chord),
                countSteps(b, c, chord),
                countSteps(a, c, chord),
            );
            for (let i = 0; i <= steps; i++)
                for (let j = 0; i + j <= steps; j++)
                    add(mixNormals(a, b, c, steps - i - j, i, j));
        }
    }
    return normals;
}

/** The outward normals of the toe planes, one through each edge of the
 *  flat floor where the curve starts, `angle` radians up from the floor
 *  toward that edge's wall. Each plane touches the rounded shell along the
 *  edge, so the floor a ball meets ends where the drawn sand ends, and a
 *  contact past it meets a plane that tilts it back toward the court. A
 *  toe plane stands at the core's reach plus the radius times the cosine
 *  of `angle`: inside the curve by at most the radius times
 *  tan²(angle) / 2. */
export function readToeNormals(shape: CoreShape, angle: number): Vec[] {
    const floor = shape.faces.find(({ plane }) => plane.bit === PlaneBit.floor);
    if (!floor) return [];
    const { corners } = floor;
    const middle = corners.reduce<Vec>(
        (sum, [x, , z]) => [
            sum[0] + x / corners.length,
            0,
            sum[2] + z / corners.length,
        ],
        [0, 0, 0],
    );
    const up = Math.cos(angle);
    const out = Math.sin(angle);
    return corners.map((from, index) => {
        const to = corners[(index + 1) % corners.length] ?? from;
        let nx = to[2] - from[2];
        let nz = from[0] - to[0];
        const size = Math.sqrt(nx * nx + nz * nz);
        nx /= size;
        nz /= size;
        //  Away from the floor's middle.
        if (nx * (from[0] - middle[0]) + nz * (from[2] - middle[2]) < 0) {
            nx = -nx;
            nz = -nz;
        }
        return [nx * out, -up, nz * out];
    });
}

/** How far the core reaches along `normal`: the plane with that normal
 *  that touches the rounded shell stands at this plus the radius. */
export function measureCoreReach(shape: CoreShape, normal: Vec) {
    let reach = -Infinity;
    for (const corner of shape.corners)
        reach = Math.max(reach, dot(normal, corner.point));
    return reach;
}

/** Triangles of the rounded shell, each corner a point on it and each
 *  normal the shell's own there, pointing into the court, grouped by the
 *  feature they belong to: a face, an edge's curve or a corner's piece. */
export interface ShellPiece {
    /** The bit mask of the core's planes the piece belongs to, as
     *  `SurfaceHit.feature` reads it. */
    feature: number;
    /** Three numbers a point, three points a triangle, wound to face into
     *  the court. */
    positions: number[];
    normals: number[];
}

/** The rounded shell as triangles, each curve cut into `steps` pieces
 *  along its turn, the same at every edge and corner so their pieces meet
 *  with no gap. */
export function buildShellMesh(shape: CoreShape, steps: number): ShellPiece[] {
    const pieces = new Map<number, ShellPiece>();
    const { radius } = shape;
    const add = (
        feature: number,
        points: readonly Vec[],
        outward: readonly Vec[],
    ) => {
        let piece = pieces.get(feature);
        if (!piece) {
            piece = { feature, positions: [], normals: [] };
            pieces.set(feature, piece);
        }
        const [p, q, r] = points;
        const [np, nq, nr] = outward;
        if (!p || !q || !r || !np || !nq || !nr) return;
        //  Wound so the triangle faces against the outward normal.
        const facing = cross(
            [q[0] - p[0], q[1] - p[1], q[2] - p[2]],
            [r[0] - p[0], r[1] - p[1], r[2] - p[2]],
        );
        const mean: Vec = [
            np[0] + nq[0] + nr[0],
            np[1] + nq[1] + nr[1],
            np[2] + nq[2] + nr[2],
        ];
        const order: [Vec, Vec][] =
            dot(facing, mean) > 0
                ? [
                      [p, np],
                      [r, nr],
                      [q, nq],
                  ]
                : [
                      [p, np],
                      [q, nq],
                      [r, nr],
                  ];
        for (const [point, normal] of order) {
            piece.positions.push(point[0], point[1], point[2]);
            piece.normals.push(-normal[0] + 0, -normal[1] + 0, -normal[2] + 0);
        }
    };
    const out = (point: Vec, normal: Vec): Vec => [
        point[0] + radius * normal[0],
        point[1] + radius * normal[1],
        point[2] + radius * normal[2],
    ];
    for (const { plane, corners } of shape.faces) {
        const normal = normalOf(plane);
        const [first, ...rest] = corners.map((corner) => out(corner, normal));
        if (!first) continue;
        for (let index = 0; index + 1 < rest.length; index++) {
            const b = rest[index];
            const c = rest[index + 1];
            if (b && c) add(plane.bit, [first, b, c], [normal, normal, normal]);
        }
    }
    for (const { a, b, from, to } of shape.edges) {
        const na = normalOf(a);
        const nb = normalOf(b);
        const none: Vec = [0, 0, 0];
        const feature = a.bit | b.bit;
        for (let step = 0; step < steps; step++) {
            const m0 = mixNormals(na, nb, none, steps - step, step, 0);
            const m1 = mixNormals(na, nb, none, steps - step - 1, step + 1, 0);
            add(
                feature,
                [out(from, m0), out(to, m0), out(to, m1)],
                [m0, m0, m1],
            );
            add(
                feature,
                [out(from, m0), out(to, m1), out(from, m1)],
                [m0, m1, m1],
            );
        }
    }
    for (const corner of shape.corners) {
        const feature = corner.faces.reduce(
            (bits, plane) => bits | plane.bit,
            0,
        );
        for (const [a, b, c] of fanCorner(corner)) {
            const normalAt = (i: number, j: number) =>
                mixNormals(a, b, c, steps - i - j, i, j);
            for (let i = 0; i < steps; i++)
                for (let j = 0; i + j < steps; j++) {
                    const n0 = normalAt(i, j);
                    const n1 = normalAt(i + 1, j);
                    const n2 = normalAt(i, j + 1);
                    add(
                        feature,
                        [
                            out(corner.point, n0),
                            out(corner.point, n1),
                            out(corner.point, n2),
                        ],
                        [n0, n1, n2],
                    );
                    if (i + j + 1 < steps) {
                        const n3 = normalAt(i + 1, j + 1);
                        add(
                            feature,
                            [
                                out(corner.point, n1),
                                out(corner.point, n3),
                                out(corner.point, n2),
                            ],
                            [n1, n3, n2],
                        );
                    }
                }
        }
    }
    return [...pieces.values()];
}
