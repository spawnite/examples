import { cosine, measureLength } from "@spawnite/engine/core";
import {
    BufferGeometry,
    Float32BufferAttribute,
    Vector3,
    Vector4,
} from "three";
import {
    abs,
    attribute,
    dot,
    float,
    Fn,
    fract,
    fwidth,
    If,
    length,
    max,
    mix,
    positionWorld,
    smoothstep,
    step,
    texture,
    uniform,
    vec2,
    vec3,
} from "three/tsl";
import { MeshBasicNodeMaterial, type Node } from "three/webgpu";
import type { ArenaNumbers } from "../../arena/dimensions";
import { Side } from "../../rules/sides";
import { readBoardTop } from "./boardRun";
import { fadeOut } from "./courtMaterials";
import { mixNormals } from "../../arena/facets";
import { readCurveRadius } from "../../arena/surface";
import {
    buildCourtFaces,
    curveSteps,
    cutFace,
    FaceKind,
    type CourtFace,
    type Point,
} from "./courtShape";
import { lobbyLight } from "../light/lobbyLight";
import { bakeBeachLight, uprightSun } from "../light/beachBake";
import {
    afternoon,
    beachHaze,
    beachView,
    graded,
    hazed,
    lobbyView,
    readLight,
    readNoiseTile,
    tone,
} from "../light/seasideLight";

//  The boards' backs: the face each half's board shows to the world
//  outside the court, a hand's breadth out from the walls' planes, and a
//  cap over its top, in the inside's language: the half's colour in
//  panels, a deeper header under a pale rail, a dark kick at the foot.
//  They stand in the light the world outside the court reads, and draw
//  only while the eye stands outside the court. The chase camera passes
//  outside a wall, as Rocket League's does, and sees the wall solid with a
//  dithered hole round its line to the car and to the ball, as Rocket
//  League turns the wall's pieces near the view see-through. A shot of the
//  player's view, such as the lobby's home, framing something in the
//  court hides them.
//  The cap also draws from inside the court, so a view from on a wall
//  sees the boards' thickness rather than a sheet's edge.

/** Metres the back stands out from the wall's plane. */
const backDepth = 0.3;
/** Metres between the back's panel joints, and their width. */
const panelWidth = 2.4;
const jointWidth = 0.04;
/** From the top down, metres: the rail, then the header under it, and
 *  the kick at the foot. */
const railHeight = 0.14;
const headerHeight = 0.42;
const kickHeight = 0.25;
/** The rail's warm grey, as the inside's cap. */
const railHex = "#d2cabb";

/** The normal `polygon` is wound about, by Newell's sum, unnormalized. */
function readWinding(polygon: readonly Point[]): Point {
    let x = 0;
    let y = 0;
    let z = 0;
    polygon.forEach((a, index) => {
        const b = polygon[(index + 1) % polygon.length] ?? a;
        x += (a[1] - b[1]) * (a[2] + b[2]);
        y += (a[2] - b[2]) * (a[0] + b[0]);
        z += (a[0] - b[0]) * (a[1] + b[1]);
    });
    return [x, y, z];
}

/** The edge of `polygon` that runs along the height `top`. */
function readTopEdge(polygon: readonly Point[], top: number) {
    for (const [index, a] of polygon.entries()) {
        const b = polygon[(index + 1) % polygon.length] ?? a;
        if (Math.abs(a[1] - top) < 1e-4 && Math.abs(b[1] - top) < 1e-4)
            return [a, b] as const;
    }
    return undefined;
}

function isBoard(face: CourtFace) {
    return face.kind === FaceKind.Wall || face.kind === FaceKind.Corner;
}

function isSamePoint(a: Point, b: Point) {
    return Math.abs(a[0] - b[0]) + Math.abs(a[2] - b[2]) < 1e-6;
}

/** The 2D cross product of `a` and `b` on the ground. */
function crossFlat(a: Point, b: Point) {
    return a[0] * b[2] - a[2] * b[0];
}

/** The cap over the ring between the boards' top line at `top` and the
 *  backs' top, as flat polygons. The top line is the rail's: the core's
 *  outline grown `radius` out, straight along each wall and round each
 *  core corner in the curve's chords. Each back's top edge takes a strip
 *  to the stretch of the top line on its wall, and each corner between
 *  two backs a fan to the chords between them. A back the curve absorbs
 *  meets the top line where its normal crosses a chord, so the cap's
 *  inner edge runs on the rail's own chords. */
function buildCapPieces(
    backs: readonly CourtFace[],
    cores: readonly CourtFace[],
    top: number,
    radius: number,
): Point[][] {
    const coreEdges = cores.flatMap((core) => {
        const edge = readTopEdge(cutFace(core, { below: top }), top);
        return edge ? [{ normal: core.normal, edge }] : [];
    });
    const corners: Point[] = [];
    for (const { edge } of coreEdges)
        for (const p of edge)
            if (!corners.some((q) => isSamePoint(p, q))) corners.push(p);
    //  The rail round a core corner: the curve's chords between the
    //  normals of the two core faces that meet there, as the shell steps.
    const railAround = (corner: Point): Point[] => {
        const [first, second] = coreEdges
            .filter(({ edge }) => edge.some((p) => isSamePoint(p, corner)))
            .map(({ normal }) => normal);
        if (!first || !second) return [];
        return Array.from({ length: curveSteps + 1 }, (_, step) => {
            const [x, , z] = mixNormals(
                first,
                second,
                [0, 0, 0],
                curveSteps - step,
                step,
                0,
            );
            return [corner[0] + x * radius, top, corner[2] + z * radius];
        });
    };
    //  Where the line out of `corner` along `direction` meets its chords.
    const railHit = (corner: Point, direction: Point): Point => {
        const rail = railAround(corner);
        for (const [index, p] of rail.entries()) {
            const q = rail[index + 1];
            if (!q) break;
            const run: Point = [q[0] - p[0], 0, q[2] - p[2]];
            const across = crossFlat(direction, run);
            if (Math.abs(across) < 1e-12) continue;
            const gap: Point = [p[0] - corner[0], 0, p[2] - corner[2]];
            const share = crossFlat(gap, direction) / across;
            if (share < -1e-9 || share > 1 + 1e-9) continue;
            if (crossFlat(gap, run) / across <= 0) continue;
            if (share < 1e-9) return p;
            if (share > 1 - 1e-9) return q;
            return [p[0] + run[0] * share, top, p[2] + run[2] * share];
        }
        return [
            corner[0] + direction[0] * radius,
            top,
            corner[2] + direction[2] * radius,
        ];
    };
    //  The core's corners furthest along `normal`: where the top line runs
    //  along the wall of that normal.
    const supports = (normal: Point) => {
        const reach = (p: Point) => p[0] * normal[0] + p[2] * normal[2];
        const most = Math.max(...corners.map(reach));
        return corners.filter((p) => reach(p) > most - 1e-6);
    };
    const pieces: Point[][] = [];
    const edges = backs.flatMap((back) => {
        const edge = readTopEdge(cutFace(back, { below: top }), top);
        return edge ? [{ normal: back.normal, edge }] : [];
    });
    for (const { normal, edge } of edges) {
        const [a, b] = edge;
        const along = supports(normal);
        if (along.length === 0) continue;
        const nearest = (to: Point) =>
            along.reduce((best, p) =>
                measureLength(
                    p[0] + normal[0] * radius - to[0],
                    p[2] + normal[2] * radius - to[2],
                ) <
                measureLength(
                    best[0] + normal[0] * radius - to[0],
                    best[2] + normal[2] * radius - to[2],
                )
                    ? p
                    : best,
            );
        const near = (to: Point) => railHit(nearest(to), normal);
        //  A face the curve absorbs touches the top line at one point.
        pieces.push(
            along.length === 1 ? [a, b, near(b)] : [a, b, near(b), near(a)],
        );
        //  The corner past `b`, to the next back that shares it.
        const next = edges.find(
            (other) =>
                other.edge !== edge &&
                other.edge.some((p) => isSamePoint(p, b)),
        );
        if (!next || next.normal === normal || radius <= 0) continue;
        const corner = nearest(b);
        const turn = crossFlat(normal, next.normal) < 0 ? -1 : 1;
        const isBetween = (p: Point) => {
            const away: Point = [p[0] - corner[0], 0, p[2] - corner[2]];
            const size = measureLength(away[0], away[2]) || 1;
            return (
                (turn * crossFlat(normal, away)) / size > 1e-7 &&
                (turn * crossFlat(away, next.normal)) / size > 1e-7
            );
        };
        const fromNormal = (p: Point) =>
            -((p[0] - corner[0]) * normal[0] + (p[2] - corner[2]) * normal[2]);
        const line = [
            railHit(corner, normal),
            ...railAround(corner)
                .filter(isBetween)
                .sort((p, q) => fromNormal(p) - fromNormal(q)),
            railHit(corner, next.normal),
        ];
        for (const [index, p] of line.entries()) {
            const q = line[index + 1];
            if (q) pieces.push([b, p, q]);
        }
    }
    return pieces;
}

/** A geometry of flat polygons fanned into triangles, each wound to face
 *  its normal. */
function createFans() {
    const positions: number[] = [];
    const normals: number[] = [];
    const fan = (polygon: readonly Point[], normal: Point) => {
        const winding = readWinding(polygon);
        const facing =
            winding[0] * normal[0] +
            winding[1] * normal[1] +
            winding[2] * normal[2];
        const corners = facing < 0 ? [...polygon].reverse() : polygon;
        const first = corners[0];
        if (!first) return;
        for (let i = 1; i + 1 < corners.length; i++)
            for (const p of [first, corners[i], corners[i + 1]]) {
                if (!p) continue;
                positions.push(...p);
                normals.push(...normal);
            }
    };
    const finish = () => {
        const geometry = new BufferGeometry();
        geometry.setAttribute(
            "position",
            new Float32BufferAttribute(positions, 3),
        );
        geometry.setAttribute("normal", new Float32BufferAttribute(normals, 3));
        geometry.computeBoundingSphere();
        return geometry;
    };
    return { fan, finish };
}

/** Each half's board backs: the court's walls and corners pushed
 *  `backDepth` out, so neighbours meet at their edges, each wound to face
 *  out. */
export function buildBoardBacks(numbers: ArenaNumbers, side: Side) {
    const top = readBoardTop(numbers);
    const { fan, finish } = createFans();
    const backs = buildCourtFaces(numbers, { grow: backDepth }).filter(isBoard);
    for (const back of backs) {
        const outside = cutFace(back, { below: top, side });
        if (outside.length >= 3) fan(outside, back.normal);
    }
    return bakeBeachLight(finish(), []);
}

/** The boards' cap, whole round the court: the ring between the boards'
 *  top line, rounded at the corners as the curved court's rail is, and
 *  the backs' top, wound up. It draws apart from the backs, since it shows
 *  from inside the court as well, as the walls' thickness from above. */
export function buildBoardCap(numbers: ArenaNumbers) {
    const top = readBoardTop(numbers);
    const { fan, finish } = createFans();
    const backs = buildCourtFaces(numbers, { grow: backDepth }).filter(isBoard);
    const radius = readCurveRadius(numbers);
    const cores = buildCourtFaces(numbers, { grow: -radius }).filter(isBoard);
    for (const piece of buildCapPieces(backs, cores, top, radius))
        fan(piece, [0, 1, 0]);
    return bakeBeachLight(finish(), []);
}

/** Whether `position` stands inside the boards' rail in plan: the core's
 *  outline grown by the curve's radius, where the cap's inner edge runs,
 *  less the most a chord of the rail cuts inside the curve. Everything in
 *  the court stands inside it in plan and the cap outside it, so the cap
 *  never stands between such an eye and anything in the court. The walls'
 *  flat planes run outside the rail at a rounded corner, so they cannot
 *  stand in for it. */
export function readInsideRail(numbers: ArenaNumbers) {
    const radius = readCurveRadius(numbers);
    const reach = radius * cosine(Math.PI / 4 / curveSteps);
    const edges = buildCourtFaces(numbers, { grow: -radius })
        .filter(isBoard)
        .map(({ normal, corners }) => {
            const along = (p: Point) => p[0] * -normal[2] + p[2] * normal[0];
            const ends = [...corners].sort((p, q) => along(p) - along(q));
            const a = ends[0] ?? corners[0];
            const b = ends.at(-1) ?? a;
            return { normal, a, b };
        });
    return (position: Point) => {
        const [x, , z] = position;
        const isInsideCore = edges.every(
            ({ normal, a }) =>
                (x - a[0]) * normal[0] + (z - a[2]) * normal[2] <= 0,
        );
        if (isInsideCore) return true;
        const nearest = Math.min(
            ...edges.map(({ a, b }) => {
                const runX = b[0] - a[0];
                const runZ = b[2] - a[2];
                const run = runX * runX + runZ * runZ;
                const share =
                    run < 1e-12
                        ? 0
                        : Math.min(
                              Math.max(
                                  ((x - a[0]) * runX + (z - a[2]) * runZ) / run,
                                  0,
                              ),
                              1,
                          );
                return measureLength(
                    x - a[0] - runX * share,
                    z - a[2] - runZ * share,
                );
            }),
        );
        return nearest < reach;
    };
}

/** Whether the boards' cap draws, and whether it takes the chase's holes
 *  round its car and ball. It draws wherever the backs do, from any eye
 *  inside the rail, which `insideRail` reads, and throughout the player's
 *  chase, so the ring never drops out as the chase crosses the strip
 *  between the rail and the walls' flat planes at a rounded corner. Past
 *  the rail it can stand in front of the court, so it is holed there as
 *  the backs are. */
export function readCapSight(
    insideRail: (position: Point) => boolean,
    view: { eye: Point; isBacksShown: boolean; isChase: boolean },
) {
    const isInside = insideRail(view.eye);
    const isShown = view.isBacksShown || isInside || view.isChase;
    return { isShown, isHoled: isShown && !isInside };
}

/** A band `from` to `to` metres up, filtered by the pixel's height. */
function readBand(y: Node<"float">, from: number, to: number) {
    const pixel = max(fwidth(y), 1e-4);
    return smoothstep(float(from).sub(pixel), float(from).add(pixel), y).mul(
        fadeOut(float(to).sub(pixel), float(to).add(pixel), y),
    );
}

/** The backs' paint in `hex`, unlit, in the outside's light and haze. */
export function createBoardBackMaterial(hex: string, numbers: ArenaNumbers) {
    const top = readBoardTop(numbers);
    const normal = attribute("normal", "vec3") as unknown as Node<"vec3">;
    const y = positionWorld.y;
    //  Along the face, level, so the joints stand upright.
    const tangent = vec2(normal.z.negate(), normal.x);
    const along = dot(vec2(positionWorld.x, positionWorld.z), tangent);
    const panel = fract(along.div(panelWidth));
    const fromJoint = abs(panel.sub(0.5)).mul(-1).add(0.5).mul(panelWidth);
    const alongPixel = max(fwidth(along), 1e-4);
    const joint = fadeOut(
        float(jointWidth / 2).sub(alongPixel.mul(0.5)),
        float(jointWidth / 2).add(alongPixel.mul(0.5)),
        fromJoint,
    ).mul(fadeOut(jointWidth, jointWidth * 4, alongPixel));
    const side = tone(hex);
    const rail = max(
        readBand(y, top - railHeight, top + 1),
        smoothstep(0.5, 0.9, normal.y),
    );
    const header = readBand(
        y,
        top - railHeight - headerHeight,
        top - railHeight,
    );
    const kick = readBand(y, -1, kickHeight);
    let albedo = side.mul(0.8);
    albedo = mix(albedo, side.mul(0.5), header);
    albedo = mix(albedo, side.mul(0.2), joint.mul(float(1).sub(header)));
    albedo = mix(albedo, side.mul(0.3), kick);
    albedo = mix(albedo, tone(railHex), rail);
    const lit = albedo.mul(readLight(normal, positionWorld, numbers));
    const material = new MeshBasicNodeMaterial({ fog: false, alphaHash: true });
    const light = attribute<"vec3">("beachLight", "vec3");
    // At the beach eye the long side faces the sun almost edge on.
    // The rail shades the top of each panel. A rolled shoulder at
    // each join catches the key on the seaward side of the groove.
    const face = rail.oneMinus();
    const shade = smoothstep(0, 0.54, y)
        .mul(0.28)
        .add(0.72)
        .mul(
            smoothstep(0, 0.38, float(top - railHeight).sub(y))
                .mul(0.38)
                .add(0.62),
        );
    // A shallow bow across the satin panel turns the sunlight from
    // one end to the other. The return inside the seam faces the
    // opposite way. Fade both once a pixel spans the joint.
    const { sun } = lobbyLight;
    const raking = dot(tangent, vec2(sun.direction[0], sun.direction[2]));
    const across = panel.sub(0.5).mul(2);
    const lip = fadeOut(0.03, 0.095, fromJoint);
    const turn = across
        .mul(raking)
        .mul(float(0.18).sub(lip.mul(0.5)))
        .mul(fadeOut(0.07, 0.22, alongPixel))
        .mul(face);
    // Warm sand fills the bottom of the outward face, beneath the
    // shoulder where the direct sun turns away from the viewer.
    const reflected = light
        .add(
            vec3(...sun.linear)
                .mul(turn)
                .mul(uprightSun),
        )
        .add(
            vec3(...lobbyLight.sand.linear)
                .mul(fadeOut(0, 0.64, y))
                .mul(0.3),
        );
    const beach = albedo
        .mul(max(reflected, vec3(...lobbyLight.sky.linear).mul(0.32)))
        .mul(mix(float(1), shade, face));
    // Past the banners the long return fills the wide shot. The satin
    // paint picks up the sky above and the sand along its lower edge.
    // Keep the seams and rail but soften their contrast in the haze.
    const returnWall = lobbyView.mul(
        fadeOut(-numbers.length * 0.32, 0, positionWorld.x),
    );
    const bounce = fadeOut(0, top, y);
    const wash = mix(tone("#99869c"), tone("#d99264"), bounce);
    const outside = mix(beach, wash.mul(0.72), returnWall.mul(0.56));
    // From the beach the outer boards face the parked cars. Weathered
    // blue paint picks up the sand at the foot and wears off at each lip.
    // Keep the team colors from the court and during play.
    const course = y.mul(2.8);
    const reveal = abs(fract(course).sub(0.5)).mul(2);
    material.colorNode = Fn(() => {
        const resolve = fadeOut(0.11, 0.55, fwidth(course)).toVar();
        const paint = outside.toVar();
        If(beachView.greaterThan(0.5), () => {
            const wood = texture(
                readNoiseTile(),
                vec2(along.mul(0.077), y.mul(1.34)),
            ).level(float(0));
            const salt = smoothstep(
                0.23,
                0.86,
                wood.g.add(wood.r.sub(0.5).mul(0.16)),
            );
            const grain = mix(tone("#507481"), tone("#618691"), salt)
                .mul(shade)
                .mul(joint.mul(-0.56).add(1))
                .mul(
                    smoothstep(0.76, 1, reveal).mul(resolve).mul(-0.34).add(1),
                );
            const trim = tone("#c29264").mul(bounce.mul(0.42).add(0.52));
            const edge = mix(grain, trim, kick.mul(0.7)).add(
                tone("#bc9068").mul(lip).mul(0.16),
            );
            const board = edge.mul(
                max(reflected, vec3(...lobbyLight.sky.linear).mul(0.45)),
            );
            paint.assign(mix(board, beach, rail));
        });
        return mix(
            graded(hazed(lit, positionWorld)),
            beachHaze(paint, positionWorld),
            afternoon,
        );
    })();
    //  Dithered, so the backs stay in the opaque pass.
    //  The upright backs near the eye go see-through as well, so a chase
    //  backed past a wall looks through the wall it stands behind, while
    //  the cap, seen from above, keeps the wall's thickness.
    const level = positionWorld.xz.sub(holeUniforms.eye.xz);
    const isUpright = fadeOut(0.5, 0.9, normal.y);
    const near = fadeOut(nearClear, nearSolid, length(level))
        .mul(isUpright)
        .mul(holeUniforms.near);
    material.opacityNode = float(1).sub(
        max(max(readHole(holeUniforms.car), readHole(holeUniforms.ball)), near),
    );
    material.name = "Board back";
    return material;
}

/** The holes a material reads: the eye, each target's centre with the
 *  radius of the hole round it, 0 for none, and 1 where the upright backs
 *  near the eye clear, for the chase alone. One player's view draws at a
 *  time, so every mesh of a kind shares them. */
function createHoleUniforms() {
    return {
        eye: uniform(new Vector3()),
        car: uniform(new Vector4()),
        ball: uniform(new Vector4()),
        near: uniform(0),
    };
}

/** The backs' and the cap's holes, and the glass's own: a chase whose eye
 *  stands outside a rounded edge but inside the walls' planes sees no back
 *  and still looks through the glass from outside. */
const holeUniforms = createHoleUniforms();
const glassHoles = createHoleUniforms();

/** 1 where a back stands between the eye and `target`'s sphere, within
 *  the cone from the eye to it, fading to 0 from `solid` of its radius
 *  out: the whole sphere shows through, with the wall round it. */
function readHole(
    target: Node<"vec4">,
    { eye, solid }: { eye: Node<"vec3">; solid: number } = {
        eye: holeUniforms.eye,
        solid: 0.75,
    },
) {
    const toTarget = target.xyz.sub(eye);
    const reach = max(length(toTarget), 1e-4);
    const toPoint = positionWorld.sub(eye);
    const along = dot(toPoint, toTarget).div(reach);
    const off = length(toPoint.sub(toTarget.mul(along.div(reach))));
    //  Never zero or less, so an unused hole or a point behind the eye
    //  meets a defined falloff that its masks then zero.
    const radius = max(target.w.mul(along).div(reach), 1e-3);
    return fadeOut(radius.mul(solid), radius, off)
        .mul(step(0, along))
        .mul(step(along, reach))
        .mul(step(1e-3, target.w));
}

/** The hole the player's chase cuts round its car and the ball in glass
 *  the eye stands outside of: the backs' holes, with a softer edge, from
 *  half the radius out, so it never reads as a hard disc moving through
 *  the lattice. 0 where no chase holes the view. */
export function readChaseHole() {
    const soft = { eye: glassHoles.eye, solid: 0.5 };
    return max(readHole(glassHoles.car, soft), readHole(glassHoles.ball, soft));
}

/** Level metres from the eye within which the upright backs are clear,
 *  and from which they are solid: a chase backed against a wall stands
 *  about a metre from the back behind it. */
const nearClear = 4;
const nearSolid = 8;
/** Metres round the car's centre its hole reaches: past the drawn car's
 *  outline, about 0.8 m from its centre, with the fade outside it. */
const carHoleRadius = 1.4;
/** Metres the ball's hole reaches past its own radius. */
const ballHoleMargin = 0.4;

/** What the chase frames: its car's drawn centre, and the ball's, null
 *  with no ball in play, with its radius. */
export interface ChaseSight {
    car: Point;
    ball: Point | null;
    ballRadius: number;
}

/** The holes a view cuts in the backs: the eye, and the car's and the
 *  ball's centres each with its hole's radius, 0 for none. Only the
 *  player's own chase holes them. */
export function readBackHoles(view: {
    eye: Point;
    chase: ChaseSight | null;
    isOwnView: boolean;
}) {
    const chase = view.isOwnView ? view.chase : null;
    const car = chase?.car;
    const ball = chase?.ball;
    return {
        eye: view.eye,
        car: car
            ? ([car[0], car[1], car[2], carHoleRadius] as const)
            : ([0, 0, 0, 0] as const),
        ball:
            chase && ball
                ? ([
                      ball[0],
                      ball[1],
                      ball[2],
                      chase.ballRadius + ballHoleMargin,
                  ] as const)
                : ([0, 0, 0, 0] as const),
        //  The backs near the eye clear for the chase alone.
        near: chase ? 1 : 0,
    };
}

/** Writes a view's holes into the uniforms the backs read. */
export function placeBackHoles(holes: ReturnType<typeof readBackHoles>) {
    placeHoles(holeUniforms, holes);
}

/** Writes a view's holes into the uniforms the glass reads, whichever
 *  boards show: only a face seen from outside reads them. */
export function placeGlassHoles(holes: ReturnType<typeof readBackHoles>) {
    placeHoles(glassHoles, holes);
}

function placeHoles(
    uniforms: ReturnType<typeof createHoleUniforms>,
    holes: ReturnType<typeof readBackHoles>,
) {
    const [x, y, z] = holes.eye;
    uniforms.eye.value.set(x, y, z);
    for (const key of ["car", "ball"] as const) {
        const [cx, cy, cz, radius] = holes[key];
        uniforms[key].value.set(cx, cy, cz, radius);
    }
    uniforms.near.value = holes.near;
}

/** Whether the boards' backs draw for a camera at `eye`: only from outside
 *  the court. In the player's own view a shot, such as the lobby's home,
 *  shows them only while every subject it frames, its cars and target,
 *  stands outside too, so no back stands between it and anything in the
 *  court. The chase always shows them from outside, holed round its car
 *  and ball by `readBackHoles`. */
export function readBacksShown(
    outside: (position: Point) => number,
    view: {
        eye: Point;
        framed: readonly Point[];
        isOwnView: boolean;
        isChase: boolean;
    },
) {
    if (outside(view.eye) <= 0) return false;
    if (!view.isOwnView || view.isChase) return true;
    return view.framed.every((subject) => outside(subject) > 0);
}
