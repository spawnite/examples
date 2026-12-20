import { abs, float, luminance, max, min, output, vec4 } from "three/tsl";
import type { Node } from "three/webgpu";

export const courtBloomThreshold = 1.25;

/** Limit reflected and emitted light together, after shading. Keep the
 *  colours in proportion and leave a little room for half-float rounding.
 *  The lamps and hit effects can still bloom over the court. */
export function belowCourtBloom(shoulder = 0, ceiling = courtBloomThreshold) {
    const share = readBloomScale(output.rgb, shoulder, ceiling);
    return vec4(output.rgb.mul(share), output.a);
}

/** Scale for a surface's final colour, including any light added after shading. */
export function readBloomScale(
    color: Node<"vec3">,
    shoulder = 0,
    ceiling = courtBloomThreshold,
) {
    const limit = float(ceiling - 0.005);
    const light = luminance(color);
    let share = limit.div(max(light, limit));
    if (shoulder > 0) {
        // Round the join from full shading to the ceiling with a parabola.
        // Its slope falls from one to zero across twice the shoulder.
        const near = max(float(shoulder).sub(abs(light.sub(limit))), 0);
        const eased = min(light, limit).sub(near.mul(near).div(4 * shoulder));
        share = eased.div(max(light, 1e-6));
    }
    return share;
}
