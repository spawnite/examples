import type { Vector3 } from "three";
import {
    readBakedFrame,
    type BakedClip,
    type ShadeBake,
    type SkinnedPoint,
} from "../shadeBake";
import { clamp } from "./shadeHerdMath";
import type { Drawn } from "./shadeHerdDrawn";

/** A clip as the shader reads it: its first row, its frames, negative
 *  where it holds its last frame rather than loops, and the frame it
 *  stands on, which the shader turns into two rows, a strand's tip lagging
 *  its root. */
export function readSpan(baked: BakedClip, isLooped: boolean, seconds: number) {
    return [
        baked.firstRow,
        isLooped ? baked.frames : -baked.frames,
        readBakedFrame(baked, isLooped, seconds),
    ] as const;
}

/** The two rows and the share between them of `clip` at `seconds`. */
export function readFrames(
    baked: BakedClip,
    isLooped: boolean,
    seconds: number,
    into: Float32Array,
) {
    const last = baked.frames - 1;
    let frame = readBakedFrame(baked, isLooped, seconds);
    frame = isLooped ? ((frame % last) + last) % last : clamp(frame, 0, last);
    const whole = Math.floor(frame);
    const next = isLooped ? (whole + 1) % last : Math.min(whole + 1, last);
    into[0] = baked.firstRow + whole;
    into[1] = baked.firstRow + next;
    into[2] = frame - whole;
}

export const clipRows = new Float32Array(4);
export const fadingRows = new Float32Array(4);

/** Where `point` stands this frame on `drawn`'s body, skinned as the
 *  shader skins the vertex it was taken from, in the world: its clip's
 *  rows in `clipRows` and its fading clip's in `fadingRows`. */
export function carry(
    bake: ShadeBake,
    point: SkinnedPoint,
    drawn: Drawn,
    into: Vector3,
) {
    const clip = clipRows;
    const fading = fadingRows;
    const { matrices, boneCount } = bake;
    const width = boneCount * 3 * 4;
    let x = 0;
    let y = 0;
    let z = 0;
    const { bind } = point;
    for (let lane = 0; lane < 4; lane++) {
        const weight = point.weights[lane];
        if (weight <= 0) continue;
        const bone = point.bones[lane];
        const out = [0, 0, 0];
        for (let k = 0; k < 3; k++) {
            const read = (row: number, c: number) =>
                matrices[row * width + (bone * 3 + k) * 4 + c];
            let sum = 0;
            for (let c = 0; c < 4; c++) {
                const a =
                    read(clip[0], c) +
                    (read(clip[1], c) - read(clip[0], c)) * clip[2];
                const b =
                    read(fading[0], c) +
                    (read(fading[1], c) - read(fading[0], c)) * fading[2];
                const value = a + (b - a) * clip[3];
                sum +=
                    value *
                    (c === 0
                        ? bind.x
                        : c === 1
                          ? bind.y
                          : c === 2
                            ? bind.z
                            : 1);
            }
            out[k] = sum;
        }
        x += out[0] * weight;
        y += out[1] * weight;
        z += out[2] * weight;
    }
    //  Scaled about the feet, as the skinning draws the body.
    x *= bake.drawScale;
    y *= bake.drawScale;
    z *= bake.drawScale;
    const c = Math.cos(drawn.heading);
    const s = Math.sin(drawn.heading);
    return into.set(
        c * x + s * z + drawn.feet.x,
        y + drawn.feet.y,
        -s * x + c * z + drawn.feet.z,
    );
}
