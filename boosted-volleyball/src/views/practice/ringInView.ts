import { cosine, sine } from "@spawnite/engine/core";
import { Vector3, type Camera } from "three";
import { ringTubeShare } from "../../practice/courses";

//  Whether the ring to take shows in the frame: the course's pointer rests
//  while any of that ring's tube does.

const up = new Vector3();
const axis = new Vector3();
const across = new Vector3();
const seen = new Vector3();

/** A ring as the course lays it out, seen through `camera`. */
export interface RingInView {
    center: readonly [number, number, number];
    normal: readonly [number, number, number];
    radius: number;
    camera: Camera;
}

/** Points the rim is tried at, round its whole circle. */
const rimSamples = 72;

/** The tube's edges each rim point is tried at, as its offsets from the
 *  tube's middle in tube radii: out from the ring's middle and along its
 *  axis, so a near ring whose inner edge alone crosses the frame counts. */
const tubeEdges = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
] as const;

/** Whether any part of the tube of the ring `options` names stands in
 *  `camera`'s frame, so the ring shows and no pointer needs to lead to
 *  it, though its middle may be out of the frame. */
export function isRimInView({ center, normal, radius, camera }: RingInView) {
    axis.set(...normal).normalize();
    up.set(0, 1, 0);
    if (Math.abs(axis.y) > 0.9) up.set(1, 0, 0);
    across.crossVectors(up, axis).normalize();
    up.crossVectors(axis, across).normalize();
    const tube = radius * ringTubeShare;
    for (let sample = 0; sample < rimSamples; sample++) {
        const angle = (sample / rimSamples) * Math.PI * 2;
        const cos = cosine(angle);
        const sin = sine(angle);
        for (const [out, along] of tubeEdges) {
            const reach = radius + out * tube;
            seen.set(...center)
                .addScaledVector(up, cos * reach)
                .addScaledVector(across, sin * reach)
                .addScaledVector(axis, along * tube)
                .project(camera);
            if (seen.z < 1 && Math.abs(seen.x) <= 1 && Math.abs(seen.y) <= 1)
                return true;
        }
    }
    return false;
}
