import { arcCosine, cosine, measureLength, sine } from "@spawnite/engine/core";
import { MathUtils } from "three";

/** `Math.atan2(across, along)` on the engine's exact arc cosine, which a
 *  game's lint asks for: radians from +along toward +across, 0 at the
 *  origin. */
function measureAngle(across: number, along: number) {
    const length = measureLength(across, along);
    if (length === 0) return 0;
    return (
        (across < 0 ? -1 : 1) *
        arcCosine(MathUtils.clamp(along / length, -1, 1))
    );
}
/** Degrees right of straight ahead in the spawn view, from the spot. */
export const bearing = (right: number, ahead: number) =>
    (measureAngle(right, ahead) * 180) / Math.PI;

/** A map point, x and z in metres. */
export type MapPoint = readonly [x: number, z: number];

/** Where an authored region stands: its anchor on the map and the turn of
 *  its own axes, radians left of the map's +z, so its shape reads as
 *  metres right of the anchor and ahead of it. */
export interface RegionAnchor {
    anchor: MapPoint;
    yawRadians: number;
}

/** An ellipse round its anchor: metres across, right and left, and along,
 *  ahead and behind. */
export interface Ellipse extends RegionAnchor {
    across: number;
    along: number;
}

/** Each turn's cosine and sine, as `cosine` and `sine` give them: the
 *  dressing's placement turns a map point into a region's axes hundreds of
 *  thousands of times over a few turns, and the exact trigonometry took
 *  about 0.2 s of its 1.1 s (measured 2026-10-21). */
const turnAxes = new Map<number, readonly [cosine: number, sine: number]>();
function readTurnAxes(turn: number) {
    let axes = turnAxes.get(turn);
    if (axes === undefined) {
        axes = [cosine(turn), sine(turn)];
        turnAxes.set(turn, axes);
    }
    return axes;
}

/** A map point in an anchor's axes: metres right of it and ahead of it. */
export function toRegion(
    { anchor, yawRadians: turn }: RegionAnchor,
    x: number,
    z: number,
): [number, number] {
    const dx = x - anchor[0];
    const dz = z - anchor[1];
    const [turnCosine, turnSine] = readTurnAxes(turn);
    return [-dx * turnCosine + dz * turnSine, dx * turnSine + dz * turnCosine];
}

/** A point in an anchor's axes as the map's x and z. */
export function fromRegion(
    { anchor, yawRadians: turn }: RegionAnchor,
    right: number,
    ahead: number,
): [number, number] {
    const [turnCosine, turnSine] = readTurnAxes(turn);
    return [
        anchor[0] - right * turnCosine + ahead * turnSine,
        anchor[1] + right * turnSine + ahead * turnCosine,
    ];
}
