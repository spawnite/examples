import { MathUtils, Vector3, type Camera, type Vector3Like } from "three";
import type { CueLens } from "../ball/ballCue";
import { clipPolygon, type Point } from "../court/courtShape";

//  World points on the screen, for the marks the game draws over the
//  scene: the ball's arrow in the scene and the HUD's marks in the page.
//  Each reads the camera's matrices as they stand, so the caller updates
//  them once a frame before the first call.
//  ponytail: the game projects its own markers. Engine `WorldMarker`
//  support for projected radii and selected clamp edges would replace it.

/** A point on the canvas, in CSS pixels from its top left. */
export interface ScreenPoint {
    x: number;
    y: number;
    /** The point is behind the eye, where `x` and `y` are mirrored. */
    isBehind: boolean;
}

/** The canvas's size in CSS pixels. */
export interface ScreenSize {
    width: number;
    height: number;
}

const scratch = new Vector3();
const rim = new Vector3();

/** `point` in the camera's own space, looking along −z, into `out`. */
export function toViewSpace(
    point: Vector3Like,
    camera: Camera,
    out: Vector3,
): Vector3 {
    return out.copy(point).applyMatrix4(camera.matrixWorldInverse);
}

/** How far before the eye a polygon's part on the screen starts, metres:
 *  nearer than this its corners run off to the screen's infinity. */
const outlineNear = 0.01;

/** A flat convex `polygon` on the canvas, cut where it passes behind the
 *  eye so only its part in front shows: empty where none is. */
export function readScreenOutline(
    polygon: readonly Vector3Like[],
    camera: Camera,
    { width, height }: ScreenSize,
): { x: number; y: number }[] {
    const inView: Point[] = polygon.map((point) => {
        toViewSpace(point, camera, scratch);
        return [scratch.x, scratch.y, scratch.z];
    });
    return clipPolygon(inView, [0, 0, 1], -outlineNear).map(([x, y, z]) => {
        scratch.set(x, y, z).applyMatrix4(camera.projectionMatrix);
        return {
            x: ((scratch.x + 1) * width) / 2,
            y: ((1 - scratch.y) * height) / 2,
        };
    });
}

/** `point` on the canvas. */
export function readScreenPoint(
    point: Vector3Like,
    camera: Camera,
    { width, height }: ScreenSize,
): ScreenPoint {
    toViewSpace(point, camera, scratch);
    const isBehind = scratch.z > 0;
    scratch.applyMatrix4(camera.projectionMatrix);
    return {
        x: ((scratch.x + 1) * width) / 2,
        y: ((1 - scratch.y) * height) / 2,
        isBehind,
    };
}

/** The pixels a sphere of `radius` at `centre` spans from its middle to
 *  its rim, measured along the screen's up. */
export function readScreenRadius(
    centre: Vector3Like,
    radius: number,
    camera: Camera,
    size: ScreenSize,
): number {
    const middle = readScreenPoint(centre, camera, size);
    rim.set(0, 1, 0)
        .applyQuaternion(camera.quaternion)
        .multiplyScalar(radius)
        .add(centre);
    const top = readScreenPoint(rim, camera, size);
    return Math.hypot(top.x - middle.x, top.y - middle.y);
}

const viewCentre = new Vector3();
const tangentCentre = new Vector3();
const across = new Vector3();
const along = new Vector3();
const tangent = new Vector3();
/** Points sampled round a sphere's outline: 16 keep the sampled reach
 *  within 2% of the outline's own at any place on the screen. */
const outlineSamples = 16;

/** How far a sphere's drawn outline reaches from its projected centre,
 *  in pixels, toward each side a mark can stand: right, left and the two
 *  upper diagonals, screen up. Each is the outline's farthest point along
 *  that direction, so a mark that far out plus its own half clears it. */
export interface OutlineExtents {
    right: number;
    left: number;
    upRight: number;
    upLeft: number;
}

/** How far a sphere's drawn outline reaches from its projected centre
 *  straight along each screen axis, in pixels, screen up as `up`. */
export interface OutlineBounds {
    up: number;
    down: number;
    left: number;
    right: number;
}

/** The outline's sampled points, each across and up from the projected
 *  centre in pixels, written by `sampleOutline`. */
const outlinePoints = Array.from({ length: outlineSamples }, () => ({
    across: 0,
    up: 0,
}));

/** Samples the tangent cone's outline into `outlinePoints`, which a near
 *  ball outgrows the radius at its depth by, and which stretches away from
 *  the screen's middle, so one side reaches farther than the other. False
 *  where the sphere reaches the eye's plane. */
function sampleOutline(
    centre: Vector3Like,
    radius: number,
    camera: Camera,
    { width, height }: ScreenSize,
): boolean {
    toViewSpace(centre, camera, viewCentre);
    const distance = viewCentre.length();
    if (distance <= radius) return false;
    const share = (radius * radius) / (distance * distance);
    tangentCentre.copy(viewCentre).multiplyScalar(1 - share);
    const ring = radius * Math.sqrt(1 - share);
    //  Two directions across the cone's axis.
    along.copy(viewCentre).divideScalar(distance);
    across.set(0, 1, 0);
    if (Math.abs(along.y) > 0.9) across.set(1, 0, 0);
    across.cross(along).normalize();
    along.crossVectors(viewCentre, across).normalize();
    scratch.copy(viewCentre).applyMatrix4(camera.projectionMatrix);
    const middleX = ((scratch.x + 1) * width) / 2;
    const middleY = ((1 - scratch.y) * height) / 2;
    for (let index = 0; index < outlineSamples; index++) {
        const angle = (index / outlineSamples) * Math.PI * 2;
        tangent
            .copy(tangentCentre)
            .addScaledVector(across, ring * Math.cos(angle))
            .addScaledVector(along, ring * Math.sin(angle));
        if (tangent.z >= 0) return false;
        tangent.applyMatrix4(camera.projectionMatrix);
        const point = outlinePoints[index];
        point.across = ((tangent.x + 1) * width) / 2 - middleX;
        //  Screen up, as the marks read it.
        point.up = middleY - ((1 - tangent.y) * height) / 2;
    }
    return true;
}

/** The outline's reach toward each side, as `OutlineExtents` says. The
 *  whole screen's height every way where the sphere reaches the eye's
 *  plane. */
export function readOutlineExtents(
    centre: Vector3Like,
    radius: number,
    camera: Camera,
    size: ScreenSize,
): OutlineExtents {
    if (!sampleOutline(centre, radius, camera, size))
        return {
            right: size.height,
            left: size.height,
            upRight: size.height,
            upLeft: size.height,
        };
    const extents = { right: 0, left: 0, upRight: 0, upLeft: 0 };
    for (const { across: dx, up } of outlinePoints) {
        extents.right = Math.max(extents.right, dx);
        extents.left = Math.max(extents.left, -dx);
        extents.upRight = Math.max(extents.upRight, (dx + up) * Math.SQRT1_2);
        extents.upLeft = Math.max(extents.upLeft, (up - dx) * Math.SQRT1_2);
    }
    return extents;
}

/** The outline's reach along each screen axis, as `OutlineBounds` says:
 *  the box round the drawn sphere. The whole screen's height every way
 *  where the sphere reaches the eye's plane. */
export function readOutlineBounds(
    centre: Vector3Like,
    radius: number,
    camera: Camera,
    size: ScreenSize,
): OutlineBounds {
    if (!sampleOutline(centre, radius, camera, size))
        return {
            up: size.height,
            down: size.height,
            left: size.height,
            right: size.height,
        };
    const bounds = { up: 0, down: 0, left: 0, right: 0 };
    for (const { across: dx, up } of outlinePoints) {
        bounds.up = Math.max(bounds.up, up);
        bounds.down = Math.max(bounds.down, -up);
        bounds.right = Math.max(bounds.right, dx);
        bounds.left = Math.max(bounds.left, -dx);
    }
    return bounds;
}

/** The lens of a perspective camera, or null for any other. */
export function readLens(camera: Camera, rows: number): CueLens | null {
    if (!("fov" in camera) || !("aspect" in camera)) return null;
    const { fov, aspect } = camera as Camera & { fov: number; aspect: number };
    return {
        tanHalfHeight: Math.tan(MathUtils.degToRad(fov / 2)),
        aspect,
        rows,
    };
}
