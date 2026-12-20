import { arcCosine, cosine, measureLength, sine } from "@spawnite/engine/core";
import {
    Frustum,
    MathUtils,
    Matrix4,
    PerspectiveCamera,
    Quaternion,
    Vector3,
    type Camera,
} from "three";
import type { CoursePad } from "../../practice/activity";
import type { CarBody } from "../car/carBodies";
import type { CourseLayout } from "../../practice/courses";
import { readRingRadius } from "../../practice/courses";
import type { CueLens } from "../ball/ballCue";
import { seaLevel } from "../../arena/coast";
import { readDeckSkirt } from "./courseDecks";
import { readPointerGoal } from "./courseRings";
import { readCarOutline, readOutlineAt } from "../car/drawnCar";
import { isRimInView } from "./ringInView";

//  The course's pointer to the ring to take or the landing deck: where it
//  stands in the frame, and whether the deck it leads to shows already.

/** The pointer's middle and its length in the frame's units, where half
 *  the frame's height is 1: under the frame's centre, just over the car's
 *  roof. */
export const pointerAt = -0.2;
export const pointerSize = 0.14;

/** A point in the frame, -1 to 1 each way. */
export interface PointerPoint {
    x: number;
    y: number;
}

/** Centres `points` on the middle of their box. */
function centreOutline(points: readonly PointerPoint[]) {
    const xs = points.map((point) => point.x);
    const ys = points.map((point) => point.y);
    const x = (Math.min(...xs) + Math.max(...xs)) / 2;
    const y = (Math.min(...ys) + Math.max(...ys)) / 2;
    return points.map((point) => ({ x: point.x - x, y: point.y - y }));
}

/** The arrow's outline, 1 long along +x in the xy plane: a broad head and
 *  a short tail, so turned any way it reads as an arrow and never as an L
 *  or a tick. Round its own middle, so it turns in place. */
export const pointerOutline: readonly PointerPoint[] = centreOutline([
    { x: 0.5, y: 0 },
    { x: 0.02, y: 0.42 },
    { x: 0.02, y: 0.17 },
    { x: -0.5, y: 0.17 },
    { x: -0.5, y: -0.17 },
    { x: 0.02, y: -0.17 },
    { x: 0.02, y: -0.42 },
]);

/** The turn round glyph's bend, its band's half width, the bottom of its
 *  first leg and the arrowhead's half width and tip, in the arrow's
 *  units. */
const bend = { radius: 0.28, half: 0.09, foot: -0.32 };
const bendHead = { half: 0.2, base: -0.08, tip: -0.42 };
const bendSteps = 10;

/** A U turn: a leg up, a bend over the top and a head down on the right,
 *  for a goal behind the eye, so it never reads as a dive. */
function makeTurnRound() {
    const { radius, half, foot } = bend;
    const points: PointerPoint[] = [
        { x: -radius - half, y: foot },
        { x: -radius - half, y: 0.08 },
    ];
    for (let step = 1; step < bendSteps; step++) {
        const turn = Math.PI * (1 - step / bendSteps);
        points.push({
            x: cosine(turn) * (radius + half),
            y: 0.08 + sine(turn) * (radius + half),
        });
    }
    points.push(
        { x: radius + half, y: 0.08 },
        { x: radius + half, y: bendHead.base },
        { x: radius + bendHead.half, y: bendHead.base },
        { x: radius, y: bendHead.tip },
        { x: radius - bendHead.half, y: bendHead.base },
        { x: radius - half, y: bendHead.base },
        { x: radius - half, y: 0.08 },
    );
    for (let step = 1; step < bendSteps; step++) {
        const turn = (Math.PI * step) / bendSteps;
        points.push({
            x: cosine(turn) * (radius - half),
            y: 0.08 + sine(turn) * (radius - half),
        });
    }
    points.push({ x: -radius + half, y: 0.08 }, { x: -radius + half, y: foot });
    return centreOutline(points);
}

/** The turn round glyph, its head on the right. */
export const turnRoundOutline: readonly PointerPoint[] = makeTurnRound();
const turnRoundLeft: readonly PointerPoint[] = turnRoundOutline
    .map(({ x, y }) => ({ x: -x, y }))
    .reverse();

/** The turn round glyph with its head on the side `side`, 1 for right
 *  and -1 for left. */
export function readTurnRoundOutline(side: number) {
    return side < 0 ? turnRoundLeft : turnRoundOutline;
}

/** How far off the look a goal stands before the pointer says turn round
 *  rather than which way to steer, degrees. */
export const turnRoundDegrees = 120;
const turnRoundCosine = cosine((turnRoundDegrees * Math.PI) / 180);

/** Whether a goal the way `toward` stands so far behind the look `look`
 *  that the player must turn round, both in the world: by their bearings
 *  across the water, so a deck far under and just past the car turns it
 *  round and one far under and just ahead dives. A look straight up or
 *  down, which has no bearing, reads the goal's whole angle off it. */
export function isTurnRound(look: Vector3, toward: Vector3) {
    const lookReach = measureLength(look.x, look.z);
    const isLevel = lookReach > 1e-6;
    const along = isLevel
        ? look.x * toward.x + look.z * toward.z
        : look.dot(toward);
    const reach = isLevel
        ? lookReach * measureLength(toward.x, toward.z)
        : look.length() * toward.length();
    return reach > 1e-6 && along / reach < turnRoundCosine;
}

/** The pointer's outline in a frame `aspect` wide for its height, turned
 *  `angle` radians from pointing right, its middle at `at`: the arrow's, or
 *  the `outline` given. */
export function readPointerOutline(
    angle: number,
    aspect: number,
    at: PointerPoint = { x: 0, y: pointerAt },
    outline: readonly PointerPoint[] = pointerOutline,
) {
    const cos = cosine(angle);
    const sin = sine(angle);
    return outline.map(({ x, y }) => ({
        x: at.x + ((x * cos - y * sin) * pointerSize) / aspect,
        y: at.y + (x * sin + y * cos) * pointerSize,
    }));
}

/** A box in the frame, -1 to 1 each way. */
export interface FrameBox {
    left: number;
    right: number;
    bottom: number;
    top: number;
}

/** The box round the outline `points`. */
export function readOutlineBox(points: readonly PointerPoint[]): FrameBox {
    return {
        left: Math.min(...points.map((point) => point.x)),
        right: Math.max(...points.map((point) => point.x)),
        bottom: Math.min(...points.map((point) => point.y)),
        top: Math.max(...points.map((point) => point.y)),
    };
}

/** How the pointer's body is drawn, in the arrow's own units: a thin
 *  slab whose bevel makes most of its depth, so it reads as a lit wedge,
 *  how much wider its flat soft rim stands, a share, and how far behind
 *  the body the rim sits. */
export const bodyDepth = 0.02;
export const bodyBevel = 0.05;
export const rimGrowth = 1.14;
export const rimBack = 0.08;
/** How deep in front of the eye the pointer stands, metres: nearer than
 *  anything the chase camera frames, so it draws whole over the scene. */
export const pointerDepth = 0.5;
/** How far the arrow leans its tip into the frame toward a goal ahead, and
 *  rolls to show its side, radians. */
export const pointerLean = 0.45;
export const pointerRoll = 0.35;

/** A box in the arrow's own units, each axis's low and high ends. */
export interface PointerExtent {
    x: [number, number];
    y: [number, number];
    z: [number, number];
}

/** A bevel moves an outline's corner out at most this many bevels, as
 *  three's extrusion caps its corner offsets. */
const bevelReach = Math.SQRT2;

/** The box round every point the body of `outline` and its rim draw, in
 *  the arrow's own units before it turns. */
export function readDrawnExtent(
    outline: readonly PointerPoint[],
): PointerExtent {
    const flat = readOutlineBox(outline);
    const grow = bodyBevel * bevelReach;
    const thick = bodyDepth / 2 + bodyBevel;
    return {
        x: [(flat.left - grow) * rimGrowth, (flat.right + grow) * rimGrowth],
        y: [(flat.bottom - grow) * rimGrowth, (flat.top + grow) * rimGrowth],
        z: [-rimBack - thick, thick],
    };
}

/** What the pointer draws: its turn, its outline, and whether it is the
 *  turn round glyph, which leans back rather than rolling. */
export interface PointerShape {
    angle: number;
    outline: readonly PointerPoint[];
    isTurnRound: boolean;
}

const zAxis = new Vector3(0, 0, 1);
const yAxis = new Vector3(0, 1, 0);
const xAxis = new Vector3(1, 0, 0);
const drawnTurn = new Quaternion();
const turnStep = new Quaternion();
const drawnCorner = new Vector3();
/** A corner of the drawn bound in the frame, round the pointer's middle,
 *  and how much its nearness to the eye spreads it from the frame's
 *  middle: it stands at `(at + offset) / near`. */
interface DrawnCorner {
    x: number;
    y: number;
    near: number;
}
const drawnCorners: DrawnCorner[] = Array.from({ length: 8 }, () => ({
    x: 0,
    y: 0,
    near: 1,
}));

/** Writes the drawn bound's corners for `shape` turned as the view turns
 *  it, through a lens `tanHalfHeight` high, in a frame `aspect` wide. */
function readDrawnCorners(
    shape: PointerShape,
    aspect: number,
    tanHalfHeight: number,
) {
    const extent = readDrawnExtent(shape.outline);
    drawnTurn.setFromAxisAngle(zAxis, shape.angle);
    if (shape.isTurnRound)
        drawnTurn.multiply(turnStep.setFromAxisAngle(xAxis, -pointerLean));
    else
        drawnTurn
            .multiply(turnStep.setFromAxisAngle(yAxis, pointerLean))
            .multiply(turnStep.setFromAxisAngle(xAxis, pointerRoll));
    drawnCorners.forEach((corner, index) => {
        drawnCorner
            .set(
                extent.x[index & 1],
                extent.y[(index >> 1) & 1],
                extent.z[(index >> 2) & 1],
            )
            .applyQuaternion(drawnTurn);
        corner.x = (drawnCorner.x * pointerSize) / aspect;
        corner.y = drawnCorner.y * pointerSize;
        corner.near = 1 - drawnCorner.z * pointerSize * tanHalfHeight;
    });
    return drawnCorners;
}

/** The frame box the pointer `shape` draws inside with its middle at
 *  `at`: its body and rim leaned, rolled and bevelled as the view draws
 *  them, and spread from the frame's middle where they come nearer the
 *  eye, through a lens `tanHalfHeight` high in a frame `aspect` wide. */
export function readDrawnPointerBox(
    shape: PointerShape,
    aspect: number,
    tanHalfHeight: number,
    at: PointerPoint = { x: 0, y: pointerAt },
): FrameBox {
    const box = {
        left: Infinity,
        right: -Infinity,
        bottom: Infinity,
        top: -Infinity,
    };
    for (const { x, y, near } of readDrawnCorners(
        shape,
        aspect,
        tanHalfHeight,
    )) {
        box.left = Math.min(box.left, (at.x + x) / near);
        box.right = Math.max(box.right, (at.x + x) / near);
        box.bottom = Math.min(box.bottom, (at.y + y) / near);
        box.top = Math.max(box.top, (at.y + y) / near);
    }
    return box;
}

/** The gap the pointer keeps from the car, and how far up and out it may
 *  move to keep it: under the HUD's plates along the frame's top, and off
 *  the frame's sides. */
const carGap = 0.03;
export const pointerCeiling = 0.5;
export const pointerSide = 0.9;

/** Where the pointer `shape` stands in a frame `aspect` wide through a
 *  lens `tanHalfHeight` high, its drawn body clear of the car's box `car`:
 *  just over the car's roof, lifted over the car where it would meet it,
 *  moved beside it where the HUD leaves no room over it, the side the
 *  pointer points, or the turn round glyph's head, first. Null where the
 *  car leaves no room: it is then hidden, though the chase camera's boom,
 *  kept long enough to hold the whole car, always leaves some. */
export function readPointerPlace(
    shape: PointerShape,
    aspect: number,
    tanHalfHeight: number,
    car: FrameBox | null,
): PointerPoint | null {
    const rest = { x: 0, y: pointerAt };
    if (!car) return rest;
    const corners = readDrawnCorners(shape, aspect, tanHalfHeight);
    //  The least lift or shift that keeps every corner the gap off the
    //  car, each corner solved alone, as each moves with the middle.
    const reach = (pick: (corner: DrawnCorner) => number, isLow: boolean) => {
        const each = corners.map(pick);
        return isLow ? Math.max(...each) : Math.min(...each);
    };
    const over = reach((c) => (car.top + carGap) * c.near - c.y, true);
    const right = reach((c) => (car.right + carGap) * c.near - c.x, true);
    const left = reach((c) => (car.left - carGap) * c.near - c.x, false);
    const sides = [
        { x: right, y: pointerAt },
        { x: left, y: pointerAt },
    ];
    //  The turn round glyph stands upright, so its head's side picks.
    const isLeft = shape.isTurnRound
        ? shape.outline === turnRoundLeft
        : cosine(shape.angle) < 0;
    if (isLeft) sides.reverse();
    const isClear = (box: FrameBox) =>
        box.left >= car.right + carGap ||
        box.right <= car.left - carGap ||
        box.bottom >= car.top + carGap ||
        box.top <= car.bottom - carGap;
    const isInside = (box: FrameBox) =>
        box.top <= pointerCeiling &&
        box.left >= -pointerSide &&
        box.right <= pointerSide;
    const boxAt = (at: PointerPoint) =>
        readDrawnPointerBox(shape, aspect, tanHalfHeight, at);
    if (isClear(boxAt(rest))) return rest;
    const lifted = { x: 0, y: over };
    if (isInside(boxAt(lifted))) return lifted;
    return sides.find((at) => isInside(boxAt(at))) ?? null;
}

const seen = new Vector3();
const outlineAt = new Vector3();

/** The car to project: its body, its centre of mass, its turn, and the
 *  camera that draws it. */
export interface CarInView {
    body: CarBody;
    centre: Vector3;
    attitude: Quaternion;
    camera: Camera;
}

/** Writes into `out` the frame box of every point the car `options`
 *  names can draw, through the camera as it stands, so the box follows
 *  the player's boom and lens. A point behind the eye is left out. */
export function readCarInFrame(
    { body, centre, attitude, camera }: CarInView,
    out: FrameBox,
): FrameBox {
    readOutlineAt(body, centre, attitude, outlineAt);
    out.left = Infinity;
    out.right = -Infinity;
    out.bottom = Infinity;
    out.top = -Infinity;
    for (const corner of readCarOutline(body)) {
        seen.copy(corner).applyQuaternion(attitude).add(outlineAt);
        seen.project(camera);
        if (seen.z >= 1) continue;
        out.left = Math.min(out.left, seen.x);
        out.right = Math.max(out.right, seen.x);
        out.bottom = Math.min(out.bottom, seen.y);
        out.top = Math.max(out.top, seen.y);
    }
    return out;
}

const frustum = new Frustum();
const viewProjection = new Matrix4();
const insetProjection = new Matrix4();
const corners = Array.from({ length: 8 }, () => new Vector3());
/** Each face of a box by its corners, a corner's index reading its x, y
 *  and z ends as bits. */
const boxFaces = [
    [0, 1, 3, 2],
    [4, 6, 7, 5],
    [0, 4, 5, 1],
    [2, 3, 7, 6],
    [0, 2, 6, 4],
    [1, 5, 7, 3],
] as const;
/** Scratch polygons for clipping a face: a quad gains at most one corner
 *  at each of a frustum's six planes. */
const polygons = [0, 1].map(() =>
    Array.from({ length: 10 }, () => new Vector3()),
);

/** The share of the frame, each way from its middle, the deck must reach
 *  into to count as seen: a sliver in the outer band, as under the HUD's
 *  meters in a corner, leaves the pointer up. */
export const deckSeenInset = 0.9;

/** Whether the landing deck `pad`, its top and its skirt down to the sea,
 *  shows in `camera`'s frame inside its outer band, so the pointer can
 *  rest: some of a face of the deck's box stands inside the frustum of the
 *  frame's inner part, each face clipped by its planes. */
export function isDeckInView(pad: CoursePad, camera: Camera) {
    if (!(camera instanceof PerspectiveCamera)) return true;
    const [x, , z] = pad.center;
    const [width, depth] = pad.size;
    const { top, bottom } = readDeckSkirt(pad);
    const foot = Math.max(bottom, seaLevel);
    for (let index = 0; index < 8; index++)
        corners[index].set(
            index & 1 ? x + width / 2 : x - width / 2,
            index & 2 ? top : foot,
            index & 4 ? z + depth / 2 : z - depth / 2,
        );
    //  The projection's rows across and up, narrowed to the inner part.
    const inset = insetProjection.copy(camera.projectionMatrix).elements;
    for (const at of [0, 4, 8, 12, 1, 5, 9, 13]) inset[at] /= deckSeenInset;
    frustum.setFromProjectionMatrix(
        viewProjection.multiplyMatrices(
            insetProjection,
            camera.matrixWorldInverse,
        ),
        camera.coordinateSystem,
        camera.reversedDepth,
    );
    return boxFaces.some((face) => isFaceInFrustum(face));
}

/** Whether the face of `corners` that `face` names keeps any area inside
 *  `frustum`, clipped plane by plane. */
function isFaceInFrustum(face: readonly number[]) {
    let [from, to] = polygons;
    let count = face.length;
    face.forEach((corner, index) => from[index].copy(corners[corner]));
    for (const plane of frustum.planes) {
        let kept = 0;
        for (let index = 0; index < count; index++) {
            const here = from[index];
            const next = from[(index + 1) % count];
            const hereAt = plane.distanceToPoint(here);
            const nextAt = plane.distanceToPoint(next);
            if (hereAt >= 0) to[kept++].copy(here);
            if (hereAt >= 0 !== nextAt >= 0)
                to[kept++].lerpVectors(here, next, hereAt / (hereAt - nextAt));
        }
        count = kept;
        if (count < 3) return false;
        [from, to] = [to, from];
    }
    return true;
}

const goalAway = new Vector3();

/** Where the car is and its heading across the water, the ring to take,
 *  and whether the pointer shows the turn round glyph. */
export interface GoalAndCar {
    at: Vector3;
    forward: Vector3;
    goal: Vector3;
    isPointerTurnRound: boolean;
}

/** Whether the ring to take stands behind the car, so no other ring
 *  should pull the eye: its bearing across the water from the car's
 *  heading past the turn round line, or the pointer turning round. The chase
 *  camera stands back from the car, so a ring just missed can read more
 *  nearly ahead from the camera than from the car. */
export function isGoalBehindCar({
    at,
    forward,
    goal,
    isPointerTurnRound,
}: GoalAndCar) {
    return (
        isPointerTurnRound || isTurnRound(forward, goalAway.copy(goal).sub(at))
    );
}

/** The pointer's turn toward a goal at `view`, its place in the camera's
 *  own space looking along -z, radians from pointing right: across the
 *  frame toward it, and straight down for one straight behind. */
export function readPointerAngle(
    view: Vector3,
    { tanHalfHeight }: Pick<CueLens, "tanHalfHeight">,
) {
    const ahead = -view.z;
    const reach = ahead > 0 ? ahead : 1;
    let across = view.x / reach / tanHalfHeight;
    let up = view.y / reach / tanHalfHeight;
    if (across === 0 && up === 0) up = -1;
    const length = measureLength(across, up);
    across /= length;
    up /= length;
    const turn = arcCosine(MathUtils.clamp(across, -1, 1));
    return up < 0 ? -turn : turn;
}

const goalView = new Vector3();
const goalToward = new Vector3();
const eyeLook = new Vector3();

/** What the pointer shows: its turn from pointing right, its shape, the
 *  turn round glyph for a goal behind the look, and whether it leads to
 *  the landing deck, which draws it checked. */
export interface PointerTurn extends PointerShape {
    isLanding: boolean;
}

/** What the pointer shows for the circuit `layout` with the ring at
 *  `gateIndex` to take, or null while it rests: on the result, while any
 *  of the ring's tube shows, while the ring's middle stands ahead in the
 *  frame as the car flies through it, and while the landing deck shows
 *  inside the frame's outer band. */
export function readPointerTurn(
    layout: CourseLayout,
    gateIndex: number,
    isResult: boolean,
    camera: Camera,
) {
    const goal = readPointerGoal(layout, gateIndex, isResult);
    if (!goal || !(camera instanceof PerspectiveCamera)) return null;
    const ring = layout.gates[gateIndex];
    const isGoalSeen = ring
        ? isRimInView({
              center: ring.center,
              normal: ring.normal,
              radius: readRingRadius(ring.aperture),
              camera,
          })
        : isDeckInView(layout.endPad, camera);
    if (isGoalSeen) return null;
    goalView.fromArray(goal).applyMatrix4(camera.matrixWorldInverse);
    const { elements } = camera.projectionMatrix;
    const tanHalfHeight = 1 / elements[5];
    const tanHalfWidth = 1 / elements[0];
    const ahead = -goalView.z;
    if (
        ring &&
        ahead > 0 &&
        Math.abs(goalView.x / ahead) <= tanHalfWidth &&
        Math.abs(goalView.y / ahead) <= tanHalfHeight
    )
        return null;
    const isLanding = !ring;
    goalToward.fromArray(goal).sub(camera.getWorldPosition(eyeLook));
    if (isTurnRound(camera.getWorldDirection(eyeLook), goalToward)) {
        const side = goalView.x < 0 ? -1 : 1;
        return {
            angle: 0,
            outline: readTurnRoundOutline(side),
            isTurnRound: true,
            isLanding,
        };
    }
    return {
        angle: readPointerAngle(goalView, { tanHalfHeight }),
        outline: pointerOutline,
        isTurnRound: false,
        isLanding,
    };
}

/** The landing deck's beacon: how near the camera comes before it is
 *  gone, and from how far it stands at full strength, metres. From about
 *  30 m the deck's trim and lamps find it alone, and a column would stand
 *  over the pad and behind the clock. */
export const beaconFade = { gone: 30, full: 60 };

/** The beacon's strength, 0 to 1, for a camera `distance` metres across
 *  the water from the deck's middle: eased in between the two. */
export function readBeaconStrength(distance: number) {
    const share = MathUtils.clamp(
        (distance - beaconFade.gone) / (beaconFade.full - beaconFade.gone),
        0,
        1,
    );
    return share * share * (3 - 2 * share);
}
