import { measureLength } from "@spawnite/engine/core";
import { Side } from "../../rules/sides";
import type { ArenaNumbers } from "../../arena/dimensions";
import {
    buildShellMesh,
    measureCoreReach,
    readCoreShape,
    readFacetNormals,
} from "../../arena/facets";
import {
    buildArenaSurface,
    PlaneBit,
    readCourtPlanes,
    readCurveRadius,
    readSurfaceTag,
    SurfaceTag,
} from "../../arena/surface";

//  The court's visible surfaces, cut from the same numbers the arena's
//  boxes stand at. The inside of the court is the space every collider's
//  inner face leaves free, so each face drawn here is one of those inner
//  faces, clipped by all the others: the floor, the four walls, the four
//  corner walls, the four top-edge faces and the roof. A rebuild at other
//  numbers cuts them again, so the look never leaves the boxes.

/** A point in world space, metres. */
export type Point = readonly [x: number, y: number, z: number];

/** What a face of the court is, as a player reads it. */
export enum FaceKind {
    Floor = "floor",
    /** An end wall, across x, or a side wall, across z. */
    Wall = "wall",
    /** A 45° wall cutting a vertical corner. */
    Corner = "corner",
    /** A 45° face along a wall's top edge. */
    TopEdge = "top-edge",
    Roof = "roof",
}

/** One flat face of the court, its corners in order round it. */
export interface CourtFace {
    kind: FaceKind;
    /** The unit normal, pointing out of the court. */
    normal: Point;
    /** The face's corners, convex, in order. */
    corners: Point[];
}

/** A half-space `normal · p <= offset`, its normal pointing out. */
interface Plane {
    kind: FaceKind;
    normal: Point;
    offset: number;
}

/** What each of the arena's planes is, as a player reads it. */
function readKind(bit: number): FaceKind {
    if (bit === PlaneBit.floor) return FaceKind.Floor;
    if (bit === PlaneBit.roof) return FaceKind.Roof;
    if (
        bit &
        (PlaneBit.cornerOrangeNear |
            PlaneBit.cornerOrangeFar |
            PlaneBit.cornerBlueNear |
            PlaneBit.cornerBlueFar)
    )
        return FaceKind.Corner;
    if (
        bit &
        (PlaneBit.bevelOrange |
            PlaneBit.bevelBlue |
            PlaneBit.bevelNear |
            PlaneBit.bevelFar)
    )
        return FaceKind.TopEdge;
    return FaceKind.Wall;
}

/** Every inner face of the arena as a plane, outward: the arena's own
 *  planes, the ones the car's surface is built from. */
function readPlanes(numbers: ArenaNumbers): Plane[] {
    return readCourtPlanes(numbers).map(({ bit, nx, ny, nz, offset }) => ({
        kind: readKind(bit),
        normal: [nx, ny, nz],
        offset,
    }));
}

function dot(a: Point, b: Point) {
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function cross(a: Point, b: Point): Point {
    return [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ];
}

function normalize(a: Point): Point {
    const size = measureLength(...a);
    return [a[0] / size, a[1] / size, a[2] / size];
}

/** A square on `plane`, far larger than any court, wound so its normal is
 *  the plane's. */
function spanPlane({ normal, offset }: Plane): Point[] {
    const reach = 1e4;
    const helper: Point = Math.abs(normal[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    const u = normalize(cross(helper, normal));
    const v = cross(normal, u);
    const centre: Point = [
        normal[0] * offset,
        normal[1] * offset,
        normal[2] * offset,
    ];
    return [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
    ].map(([a = 0, b = 0]) => [
        centre[0] + (u[0] * a + v[0] * b) * reach,
        centre[1] + (u[1] * a + v[1] * b) * reach,
        centre[2] + (u[2] * a + v[2] * b) * reach,
    ]);
}

/** `polygon` cut to the side of `plane` its normal points away from:
 *  Sutherland and Hodgman's clip against one plane. */
export function clipPolygon(
    polygon: readonly Point[],
    normal: Point,
    offset: number,
): Point[] {
    const kept: Point[] = [];
    const epsilon = 1e-9;
    polygon.forEach((point, index) => {
        const next = polygon[(index + 1) % polygon.length] ?? point;
        const here = dot(normal, point) - offset;
        const there = dot(normal, next) - offset;
        if (here <= epsilon) kept.push(point);
        if (
            (here < -epsilon && there > epsilon) ||
            (here > epsilon && there < -epsilon)
        ) {
            const share = here / (here - there);
            kept.push([
                point[0] + (next[0] - point[0]) * share,
                point[1] + (next[1] - point[1]) * share,
                point[2] + (next[2] - point[2]) * share,
            ]);
        }
    });
    return kept;
}

/** The area of a flat polygon, square metres. */
export function measureArea(polygon: readonly Point[]): number {
    let sum: Point = [0, 0, 0];
    const first = polygon[0];
    if (!first) return 0;
    for (let i = 1; i + 1 < polygon.length; i++) {
        const b = polygon[i] ?? first;
        const c = polygon[i + 1] ?? first;
        const edge = cross(
            [b[0] - first[0], b[1] - first[1], b[2] - first[2]],
            [c[0] - first[0], c[1] - first[1], c[2] - first[2]],
        );
        sum = [sum[0] + edge[0], sum[1] + edge[1], sum[2] + edge[2]];
    }
    return measureLength(...sum) / 2;
}

/** Every face of the court `numbers` describe, the inside the arena's
 *  colliders leave free. A face the others cut away entirely is left
 *  out. With `grow`, the walls and corners stand that many metres further
 *  out, so the faces of a shell round the court meet at its edges. */
export function buildCourtFaces(
    numbers: ArenaNumbers,
    { grow = 0 }: { grow?: number } = {},
): CourtFace[] {
    const planes = readPlanes(numbers).map((plane) =>
        plane.kind === FaceKind.Wall || plane.kind === FaceKind.Corner
            ? { ...plane, offset: plane.offset + grow }
            : plane,
    );
    const faces: CourtFace[] = [];
    for (const plane of planes) {
        let polygon = spanPlane(plane);
        for (const other of planes)
            if (other !== plane)
                polygon = clipPolygon(polygon, other.normal, other.offset);
        if (polygon.length >= 3 && measureArea(polygon) > 1e-4)
            faces.push({
                kind: plane.kind,
                normal: plane.normal,
                corners: polygon,
            });
    }
    return faces;
}

/** How far `position` stands outside the court `numbers` describe, in
 *  metres past the face it stands furthest beyond, the roof's included,
 *  and below 0 inside it. */
export function readOutsideCourt(numbers: ArenaNumbers) {
    const planes = readPlanes(numbers).filter(
        (plane) => plane.kind !== FaceKind.Floor,
    );
    return (position: Point) =>
        Math.max(
            ...planes.map(
                (plane) => dot(plane.normal, position) - plane.offset,
            ),
        );
}

/** How many pieces each drawn curve turns through, at every edge and
 *  corner alike, so their pieces meet: about 6° a piece on a 90° edge,
 *  fine enough that a corner's foot shows no facets from the chase
 *  camera. */
export const curveSteps = 16;
/** The chord between neighbouring normals of the planes that cut the net
 *  wall to a curved court: about 6°, a centimetre off a 2.5 m curve. */
const netCurveChord = 0.1;

/** What each tag of the curved court is, as a player reads it. */
const tagKinds: Record<SurfaceTag, FaceKind> = {
    [SurfaceTag.Floor]: FaceKind.Floor,
    [SurfaceTag.FootCurve]: FaceKind.Wall,
    [SurfaceTag.Wall]: FaceKind.Wall,
    [SurfaceTag.CornerCut]: FaceKind.Corner,
    [SurfaceTag.Crease]: FaceKind.Corner,
    [SurfaceTag.NetPlane]: FaceKind.Wall,
    [SurfaceTag.UpperBevel]: FaceKind.TopEdge,
    [SurfaceTag.Roof]: FaceKind.Roof,
};

/** One triangle of a curved court, or a part of one, with the surface's
 *  normal at each corner, pointing into the court. */
export interface ShadedPolygon {
    corners: Point[];
    normals: Point[];
}

/** A curved court's surface: its flat floor, and every other triangle of
 *  its rounded shell with what a player reads it as. */
export interface CurvedCourt {
    /** The flat floor's outline at y = 0, where the sand ends and the
     *  curves start, wound outward like a face. */
    floor: Point[];
    /** The rest, each with its kind and whether it is a curve at the foot
     *  of a wall, which rises from the floor. */
    pieces: (ShadedPolygon & { kind: FaceKind; isFoot: boolean })[];
}

/** The curved court `numbers` describe, drawn from the same rounded shell
 *  the car meets and the ball's facets hold, or null at a radius of 0,
 *  which draws the flat court's faces. */
export function buildCurvedCourt(numbers: ArenaNumbers): CurvedCourt | null {
    if (readCurveRadius(numbers) <= 0) return null;
    const shape = readCoreShape(buildArenaSurface(numbers));
    const floorFace = shape.faces.find(
        ({ plane }) => plane.bit === PlaneBit.floor,
    );
    const floor = (floorFace?.corners ?? []).map(
        ([x, , z]) => [x, 0, z] as Point,
    );
    const pieces: CurvedCourt["pieces"] = [];
    for (const { feature, positions, normals } of buildShellMesh(
        shape,
        curveSteps,
    )) {
        const tag = readSurfaceTag(feature);
        if (tag === SurfaceTag.Floor) continue;
        const read = (list: number[], at: number): Point => [
            list[at] ?? 0,
            list[at + 1] ?? 0,
            list[at + 2] ?? 0,
        ];
        for (let at = 0; at < positions.length; at += 9)
            pieces.push({
                corners: [0, 3, 6].map((step) => read(positions, at + step)),
                normals: [0, 3, 6].map((step) => read(normals, at + step)),
                kind: tagKinds[tag],
                isFoot: tag === SurfaceTag.FootCurve,
            });
    }
    return { floor, pieces };
}

/** `polygon` cut to the side of a plane its normal points away from, each
 *  new corner's normal blended from the corners it lies between. */
export function clipShaded(
    { corners, normals }: ShadedPolygon,
    normal: Point,
    offset: number,
): ShadedPolygon {
    const kept: ShadedPolygon = { corners: [], normals: [] };
    const epsilon = 1e-9;
    corners.forEach((point, index) => {
        const nextIndex = (index + 1) % corners.length;
        const next = corners[nextIndex] ?? point;
        const here = dot(normal, point) - offset;
        const there = dot(normal, next) - offset;
        const own = normals[index] ?? normal;
        if (here <= epsilon) {
            kept.corners.push(point);
            kept.normals.push(own);
        }
        if (
            (here < -epsilon && there > epsilon) ||
            (here > epsilon && there < -epsilon)
        ) {
            const share = here / (here - there);
            const other = normals[nextIndex] ?? own;
            kept.corners.push([
                point[0] + (next[0] - point[0]) * share,
                point[1] + (next[1] - point[1]) * share,
                point[2] + (next[2] - point[2]) * share,
            ]);
            kept.normals.push(
                normalize([
                    own[0] + (other[0] - own[0]) * share,
                    own[1] + (other[1] - own[1]) * share,
                    own[2] + (other[2] - own[2]) * share,
                ]),
            );
        }
    });
    return kept;
}

/** The planes that hold a curved court from outside, each touching its
 *  curves, closely enough to cut the net wall to them. */
function readCurvedPlanes(numbers: ArenaNumbers): Plane[] {
    const surface = buildArenaSurface(numbers);
    const shape = readCoreShape(surface);
    return readFacetNormals(shape, {
        foot: netCurveChord,
        upper: netCurveChord,
    }).map((normal) => ({
        kind: FaceKind.Wall,
        normal,
        offset: measureCoreReach(shape, normal) + surface.radius,
    }));
}

/** The net wall's outline, on its middle plane from side wall to side
 *  wall and up to its top: the inside the court's faces leave free, so a
 *  low roof or a deep top edge cuts its upper corners, and a curved
 *  court's curves cut its feet. */
export function buildNetWall(numbers: ArenaNumbers): Point[] {
    let polygon = spanPlane({
        kind: FaceKind.Wall,
        normal: [1, 0, 0],
        offset: 0,
    });
    const planes =
        readCurveRadius(numbers) > 0
            ? readCurvedPlanes(numbers)
            : readPlanes(numbers);
    for (const plane of planes)
        polygon = clipPolygon(polygon, plane.normal, plane.offset);
    polygon = clipPolygon(polygon, [0, 1, 0], numbers.netHeight);
    return measureArea(polygon) > 1e-4 ? polygon : [];
}

/** The net wall's two panes, one on each face of its collider, each
 *  wound to face out to its own half. */
export function buildNetPanes(numbers: ArenaNumbers): CourtFace[] {
    const outline = buildNetWall(numbers);
    if (outline.length === 0) return [];
    return [-1, 1].map((s) => {
        //  The outline faces +x, so the -x pane runs the other way round.
        const moved = outline.map(
            ([, y, z]) => [(s * numbers.netThickness) / 2, y, z] as Point,
        );
        return {
            kind: FaceKind.Wall,
            normal: [s, 0, 0],
            corners: s > 0 ? moved : moved.reverse(),
        };
    });
}

/** A face's part between two heights, or its part on one half of the
 *  court. */
export function cutFace(
    face: CourtFace,
    { below, above, side }: { below?: number; above?: number; side?: Side },
): Point[] {
    let polygon = face.corners;
    if (below !== undefined) polygon = clipPolygon(polygon, [0, 1, 0], below);
    if (above !== undefined) polygon = clipPolygon(polygon, [0, -1, 0], -above);
    if (side !== undefined)
        polygon = clipPolygon(
            polygon,
            [side === Side.Orange ? 1 : -1, 0, 0],
            0,
        );
    return measureArea(polygon) > 1e-4 ? polygon : [];
}

/** The floor's outline, as (x, z) round it. */
export function readFloorOutline(
    faces: readonly CourtFace[],
): [number, number][] {
    const floor = faces.find((face) => face.kind === FaceKind.Floor);
    return floor ? floor.corners.map((p) => [p[0], p[2]]) : [];
}
