import { Vector3, type Quaternion } from "three";
import { carSize } from "../../car/car";
import { carRideHeight } from "../../car/rideHeight";
import models from "../../models.json";
import { CarBody, readCarBodyShape, readCarSeat } from "./carBodies";

//  The car as the page draws it: where it stands and every point it can
//  draw, which the view and the camera share, so the camera frames what
//  the view draws.

/** The front wheels' widest steer, radians. */
export const wheelSteerRadians = 0.45;

/** The stand-in box's wheels' radius and width, metres. */
export const standInWheelRadius = 0.17;
export const standInWheelWidth = 0.12;
/** Metres from each end of the box to the stand-in's axles. */
const standInAxleInset = 0.22;

/** Where each of the stand-in's wheels sits under the box, in the car's
 *  frame: the tyres meet the floor at the ride height, their outer faces
 *  inside the box. Read on use, since the car's module names the view that
 *  imports this one. */
export function readStandInWheels() {
    const [width, , length] = carSize;
    const y = standInWheelRadius - carRideHeight;
    const x = width / 2 - standInWheelWidth / 2;
    const z = length / 2 - standInAxleInset;
    return [
        [-x, y, -z],
        [x, y, -z],
        [-x, y, z],
        [x, y, z],
    ] as const;
}

/** A tyre for `tyrePoints`, in the car's frame. */
interface Tyre {
    centre: readonly [number, number, number];
    radius: number;
    halfWidth: number;
    /** The steers it is drawn at, radians about its upright axis. */
    steers: readonly number[];
}

/** Sides of the polygon drawn round a tyre's circle. */
const tyreSides = 16;

/** Points round both faces of a tyre, on a polygon drawn round its circle
 *  so the circle lies inside it, turned by each steer about the hub's
 *  upright axis. Five steers across the range leave the arcs between them
 *  within about a millimetre of the points. */
function tyrePoints({ centre, radius, halfWidth, steers }: Tyre) {
    const reach = radius / Math.cos(Math.PI / tyreSides);
    const points: Vector3[] = [];
    for (const steer of steers) {
        const cos = Math.cos(steer);
        const sin = Math.sin(steer);
        for (const face of [-halfWidth, halfWidth])
            for (let side = 0; side < tyreSides; side++) {
                const angle = ((side + 0.5) / tyreSides) * 2 * Math.PI;
                const up = reach * Math.cos(angle);
                const along = reach * Math.sin(angle);
                points.push(
                    new Vector3(
                        centre[0] + face * cos + along * sin,
                        centre[1] + up,
                        centre[2] - face * sin + along * cos,
                    ),
                );
            }
    }
    return points;
}

const steers = [-1, -0.5, 0, 0.5, 1].map((share) => share * wheelSteerRadians);

const outlines = new Map<CarBody, readonly Readonly<Vector3>[]>();

/** Writes into `out` where the car's outline stands, which reads its
 *  points about the body's own seat: the centre of mass `centre`, less
 *  that seat, plus the body's seat on the car, along the car's turn
 *  `attitude`. */
export function readOutlineAt(
    body: CarBody,
    centre: Vector3,
    attitude: Quaternion,
    out: Vector3,
) {
    const [x, y, z] = readCarSeat(body);
    const [todayX, todayY, todayZ] = readCarBodyShape(body).seat;
    return out
        .set(x - todayX, y - todayY, z - todayZ)
        .applyQuaternion(attitude)
        .add(centre);
}

/** Every point the drawn car can reach in its own frame, its nose along
 *  -z, as `body`: each corner of the body's convex hull from
 *  `models.json`, whose projection holds the whole model, and the front
 *  tyres at every steer, all at the body's seat, with the stand-in box and
 *  its wheels, drawn while the model loads. */
export function readCarOutline(
    body: CarBody = CarBody.RallyHatch,
): readonly Readonly<Vector3>[] {
    let outline = outlines.get(body);
    if (!outline) outlines.set(body, (outline = drawOutline(body)));
    return outline;
}

function drawOutline(body: CarBody) {
    const hull = models[body].hullPoints;
    const { seat, frontHubs, frontTyre } = readCarBodyShape(body);
    const [x, y, z] = seat;
    const model = [
        ...Array.from(
            { length: hull.length / 3 },
            (_, index) =>
                new Vector3(
                    hull[index * 3],
                    hull[index * 3 + 1],
                    hull[index * 3 + 2],
                ),
        ),
        ...frontHubs.flatMap((centre) =>
            tyrePoints({
                centre,
                radius: frontTyre.radius,
                halfWidth: frontTyre.halfWidth,
                steers,
            }),
        ),
    ];
    for (const point of model) point.add({ x, y, z });
    return [
        ...model,
        ...[-1, 1].flatMap((x) =>
            [-1, 1].flatMap((y) =>
                [-1, 1].map(
                    (z) =>
                        new Vector3(
                            (x * carSize[0]) / 2,
                            (y * carSize[1]) / 2,
                            (z * carSize[2]) / 2,
                        ),
                ),
            ),
        ),
        ...readStandInWheels().flatMap((centre) =>
            tyrePoints({
                centre,
                radius: standInWheelRadius,
                halfWidth: standInWheelWidth / 2,
                steers: [0],
            }),
        ),
    ];
}
