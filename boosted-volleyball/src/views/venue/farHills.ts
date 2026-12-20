import { mix, smoothstep } from "three/tsl";
import type { Node } from "three/webgpu";
import { tone } from "../light/seasideLight";

/** The land's `color` at `at`, `eye` metres off: past the town the hills
 *  stand as one flat shape, pale in the mist at their feet and close to the
 *  sky over their tops. */
export function readFarHills(
    color: Node<"vec3">,
    at: Node<"vec3">,
    eye: Node<"float">,
): Node<"vec3"> {
    return mix(
        color,
        mix(tone("#7a80b6"), tone("#646da9"), smoothstep(4, 90, at.y)),
        smoothstep(265, 400, eye).mul(0.74),
    );
}
