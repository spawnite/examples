import {
    Box3,
    Matrix4,
    Ray,
    Triangle,
    Vector3,
    WebGPUCoordinateSystem,
    type Camera,
} from "three";

const local = new Matrix4();

// Five centimetres of clearance keep a grazing car from blinking in and out.
const clearance = 0.05;
const expanded = new Box3();
const line = new Ray();
const hit = new Vector3();
const driverAt = new Vector3();
const upperLeft = new Vector3(),
    upperRight = new Vector3(),
    lowerLeft = new Vector3(),
    lowerRight = new Vector3();
const upper = new Triangle(upperLeft, upperRight, lowerLeft);
const lower = new Triangle(lowerLeft, upperRight, lowerRight);

const projected = new Vector3();
const forecast = new Ray();
const destination = new Vector3();
const fadeSeconds = 0.12;
const samples = 8;

interface Crossing {
    matrix: Matrix4;
    bounds: Box3;
    driver: Readonly<Vector3>;
}

export function createCarFade() {
    return {
        eye: new Vector3(),
        car: new Vector3(),
        shown: 1,
        isPlaced: false,
    };
}

type CarFade = ReturnType<typeof createCarFade>;

/** Forecast the finite line in the body's frame at its current relative
 *  speed. A turn can cancel the approach. Never wait on a forecast once
 *  the actual body reaches the driver or the lens. */
export function stepCarFade(
    camera: Camera,
    input: Crossing & { seconds: number; fade: CarFade },
) {
    const { fade, seconds, bounds } = input;
    const isBlocked = isCarBlockingView(camera, {
        ...input,
        hidden: fade.shown === 0,
    });
    const step = seconds / fadeSeconds;
    let wanted = 1;
    if (
        !isBlocked &&
        fade.isPlaced &&
        step > 0 &&
        step < 1 &&
        isDriverInView(camera, input.driver)
    ) {
        for (let index = 1; index < samples; index++) {
            const share = index / samples;
            forecast.origin.lerpVectors(line.origin, fade.eye, -share / step);
            destination.lerpVectors(driverAt, fade.car, -share / step);
            if (
                bounds.containsPoint(forecast.origin) ||
                isLineCut(forecast, { bounds, end: destination })
            ) {
                wanted = share;
                break;
            }
        }
    }
    fade.eye.copy(line.origin);
    fade.car.copy(driverAt);
    fade.isPlaced = true;
    fade.shown = isBlocked
        ? 0
        : Math.max(fade.shown - step, Math.min(fade.shown + step, wanted));
    return fade.shown;
}

interface SegmentEnd {
    bounds: Box3;
    end: Vector3;
}

function isLineCut(ray: Ray, { bounds, end }: SegmentEnd) {
    ray.direction.subVectors(end, ray.origin).normalize();
    return (
        ray.intersectBox(bounds, hit) !== null &&
        ray.origin.distanceToSquared(hit) < ray.origin.distanceToSquared(end)
    );
}

function isDriverInView(camera: Camera, driver: Readonly<Vector3>) {
    const { x, y, z } = projected.copy(driver).project(camera);
    const depth = camera.coordinateSystem === WebGPUCoordinateSystem ? 0 : -1;
    return Math.abs(x) <= 1 && Math.abs(y) <= 1 && z >= depth && z <= 1;
}

/** Test the lens and the line to the driver's centre in the passing
 *  body's own frame. Only a car already hidden gets the extra margin. */
export function isCarBlockingView(
    camera: Camera,
    { matrix, bounds, driver, hidden }: Crossing & { hidden: boolean },
) {
    camera.updateWorldMatrix(true, false);
    local.copy(matrix).invert();
    const body = hidden
        ? expanded.copy(bounds).expandByScalar(clearance)
        : bounds;
    line.origin.setFromMatrixPosition(camera.matrixWorld).applyMatrix4(local);
    driverAt.copy(driver).applyMatrix4(local);
    if (body.containsPoint(line.origin)) return true;
    if (
        isLineCut(line, { bounds: body, end: driverAt }) &&
        (hidden || isDriverInView(camera, driver))
    )
        return true;

    const depth = camera.coordinateSystem === WebGPUCoordinateSystem ? 0 : -1;
    // A corner of the near plane can clip the body beside the line.
    local.multiply(camera.matrixWorld);
    local.multiply(camera.projectionMatrixInverse);
    upperLeft.set(-1, 1, depth).applyMatrix4(local);
    upperRight.set(1, 1, depth).applyMatrix4(local);
    lowerLeft.set(-1, -1, depth).applyMatrix4(local);
    lowerRight.set(1, -1, depth).applyMatrix4(local);
    return body.intersectsTriangle(upper) || body.intersectsTriangle(lower);
}
