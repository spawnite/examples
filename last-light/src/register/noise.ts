import { Fn, floor, fract, mix, vec3 } from "three/tsl";
import type { Node } from "three/webgpu";

//  A value noise in three dimensions and its sum over three octaves, for
//  the dark's drifting body and the shades' smoke. Each is a shader
//  function of its own, so a material that reads it several times
//  compiles it once.

/** `hashSmoke`: a hash of a lattice point, 0 to 1. */
const hashSmoke = Fn(([point]: [Node<"vec3">]) => {
    const p = fract(point.mul(0.3183099).add(0.1)).mul(17).toVar();
    return fract(p.x.mul(p.y).mul(p.z).mul(p.x.add(p.y).add(p.z)));
}).setLayout({
    name: "hashSmoke",
    type: "float",
    inputs: [{ name: "point", type: "vec3" }],
});

/** `noiseSmoke`: value noise, 0 to 1, smooth between lattice points. */
const noiseSmoke = Fn(([point]: [Node<"vec3">]) => {
    const cell = floor(point).toVar();
    const inside = fract(point);
    const blend = inside.mul(inside).mul(inside.mul(-2).add(3)).toVar();
    const at = (x: number, y: number, z: number) =>
        hashSmoke(cell.add(vec3(x, y, z)));
    return mix(
        mix(
            mix(at(0, 0, 0), at(1, 0, 0), blend.x),
            mix(at(0, 1, 0), at(1, 1, 0), blend.x),
            blend.y,
        ),
        mix(
            mix(at(0, 0, 1), at(1, 0, 1), blend.x),
            mix(at(0, 1, 1), at(1, 1, 1), blend.x),
            blend.y,
        ),
        blend.z,
    );
}).setLayout({
    name: "noiseSmoke",
    type: "float",
    inputs: [{ name: "point", type: "vec3" }],
});

/** Three octaves of value noise at `point`, 0 to 1. */
export const readSmokeFractal = Fn(([point]: [Node<"vec3">]) =>
    noiseSmoke(point)
        .mul(0.5)
        .add(noiseSmoke(point.mul(2.03).add(11.7)).mul(0.3))
        .add(noiseSmoke(point.mul(4.11).add(3.1)).mul(0.2)),
).setLayout({
    name: "readSmokeFractal",
    type: "float",
    inputs: [{ name: "point", type: "vec3" }],
});
