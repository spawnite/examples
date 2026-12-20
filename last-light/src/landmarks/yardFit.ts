import { Euler, Quaternion, Vector3 } from "three";
import type models from "../models.json";

//  How a site's yard stands a model's copy on the valley's slopes: turned
//  out along a bearing, tilted to the ground under its footprint and seated
//  by its turned hull. Every site's yard reads it.

/** The yaw that turns a model's front, +z, out along `bearing`. */
export const faceAlong = (bearing: number) => Math.PI / 2 - bearing;

//  ponytail: the engine seats a copy by its lowest hull point on the ground
//  under its origin and never tilts it, so the yard tilts and seats its
//  props here. An instance placement that tilts to the ground under its
//  footprint and seats by its turned hull would replace `fitToGround`,
//  `seatOnGround` and `turnHull`.
/** What of a model the yard reads from its manifest entry: its box, and
 *  the hull points the engine seats a turned copy by. */
export interface ModelShape {
    bounds: { min: readonly number[]; max: readonly number[] };
    hullPoints: readonly number[];
}

/** The hull and footprint at the same scale as the instance. */
export function scaleModelShape(
    shape: ModelShape,
    scale: readonly [number, number, number],
): ModelShape {
    return {
        bounds: {
            min: shape.bounds.min.map((value, axis) => value * scale[axis]),
            max: shape.bounds.max.map((value, axis) => value * scale[axis]),
        },
        hullPoints: shape.hullPoints.map(
            (value, index) => value * scale[index % 3],
        ),
    };
}

/** The manifest IDs whose hull points a yard can use to seat a model. */
export type HulledModelId = {
    [Id in keyof typeof models]: (typeof models)[Id] extends {
        hullPoints: readonly number[];
    }
        ? Id
        : never;
}[keyof typeof models];

/** `shape`'s hull points, turned by `rotation`, then by `yaw` about y,
 *  as an instance takes them. */
export function turnHull(
    shape: ModelShape,
    rotation: [number, number, number],
    yaw: number,
) {
    const turn = new Quaternion()
        .setFromAxisAngle(new Vector3(0, 1, 0), yaw)
        .multiply(new Quaternion().setFromEuler(new Euler(...rotation)));
    const points: Vector3[] = [];
    for (let index = 0; index + 2 < shape.hullPoints.length; index += 3)
        points.push(
            new Vector3(
                shape.hullPoints[index],
                shape.hullPoints[index + 1],
                shape.hullPoints[index + 2],
            ).applyQuaternion(turn),
        );
    return points;
}

/** The y that stands a copy at `at`, turned by `rotation` and `yaw`, on
 *  the ground with none of its hull under it, where the engine seats a
 *  copy's y at its lowest hull point. */
export function seatOnGround(
    readHeight: (x: number, z: number) => number,
    at: { x: number; z: number },
    shape: ModelShape,
    rotation: [number, number, number],
    yaw: number,
) {
    const points = turnHull(shape, rotation, yaw);
    const lowest = Math.min(...points.map((point) => point.y));
    //  The engine stands the lowest point at y and every other point its
    //  own height above it; the y that keeps each point on or over the
    //  ground under it, so one touches and none sinks.
    return Math.max(
        ...points.map(
            (point) =>
                readHeight(at.x + point.x, at.z + point.z) - (point.y - lowest),
        ),
    );
}

/** How a copy of `shape` lies on the ground at `at`: a tilt about its x
 *  and its z to the ground read at its box's footprint corners, and the y
 *  that seats its hull on the ground there. */
export function fitToGround(
    readHeight: (x: number, z: number) => number,
    at: { x: number; z: number },
    yaw: number,
    shape: ModelShape,
) {
    const { bounds } = shape;
    const up = new Vector3(0, 1, 0);
    //  The ground under the footprint's corner at `x`, `z` of the model's
    //  own space, turned by its yaw alone.
    const read = (x: number, z: number) => {
        const corner = new Vector3(x, 0, z).applyAxisAngle(up, yaw);
        return readHeight(at.x + corner.x, at.z + corner.z);
    };
    const [minX, , minZ] = bounds.min;
    const [maxX, , maxZ] = bounds.max;
    const rise = {
        x:
            (read(maxX, minZ) +
                read(maxX, maxZ) -
                read(minX, minZ) -
                read(minX, maxZ)) /
            2 /
            Math.max(maxX - minX, 0.01),
        z:
            (read(minX, maxZ) +
                read(maxX, maxZ) -
                read(minX, minZ) -
                read(maxX, minZ)) /
            2 /
            Math.max(maxZ - minZ, 0.01),
    };
    //  About x, z's rise turns z up by minus the angle; about z, x's rise
    //  turns x up by the angle.
    const rotation: [number, number, number] = [
        -Math.atan(rise.z),
        0,
        Math.atan(rise.x),
    ];
    return { rotation, y: seatOnGround(readHeight, at, shape, rotation, yaw) };
}

/** A box a copy stands solid as its model is not: its middle in the
 *  model's file, right, ahead and up as the Blender script builds it,
 *  its size along those, and its tilt about the file's right axis, as a
 *  slanted pole or a tipped cart's bed leans. */
export interface CopySolid {
    middle: [right: number, ahead: number, up: number];
    size: [right: number, ahead: number, up: number];
    tiltRadians?: number;
}

/** A solid where the game stands it: its middle, its turn as an Entity
 *  takes it, and its size in its own axes, x, y and z. */
export interface PlacedSolid {
    position: [number, number, number];
    rotation: [number, number, number];
    size: [number, number, number];
}

/** The points and solids of a copy of `shape` turned and lifted as the
 *  copy stands: at `at`, seated at `fit.y`, tilted by `fit.rotation`, then
 *  turned by `yaw`. A point of the file, right, ahead and up, is the
 *  model's x, -z and y, the file's y exporting as -z. */
export function placeOnCopy(
    shape: ModelShape,
    at: { x: number; z: number },
    fit: { y: number; rotation: [number, number, number] },
    yaw: number,
) {
    const turn = new Quaternion()
        .setFromAxisAngle(new Vector3(0, 1, 0), yaw)
        .multiply(new Quaternion().setFromEuler(new Euler(...fit.rotation)));
    //  The engine stands the copy's lowest turned hull point at its y.
    const lowest = Math.min(
        ...turnHull(shape, fit.rotation, yaw).map((point) => point.y),
    );
    const placePoint = (
        right: number,
        ahead: number,
        up: number,
    ): [number, number, number] => {
        const point = new Vector3(right, up, -ahead).applyQuaternion(turn);
        return [at.x + point.x, fit.y - lowest + point.y, at.z + point.z];
    };
    const tilt = new Quaternion();
    const facing = new Euler();
    const placeSolid = (solid: CopySolid): PlacedSolid => {
        const [right, ahead, up] = solid.middle;
        //  A tilt about the file's right axis is the model's x: the file's
        //  ahead toward its up is the model's -z toward its y.
        tilt.setFromAxisAngle(new Vector3(1, 0, 0), solid.tiltRadians ?? 0);
        facing.setFromQuaternion(turn.clone().multiply(tilt));
        return {
            position: placePoint(right, ahead, up),
            rotation: [facing.x, facing.y, facing.z],
            size: [solid.size[0], solid.size[2], solid.size[1]],
        };
    };
    return {
        placePoint,
        placeSolid,
        facing: new Euler().setFromQuaternion(turn),
    };
}
