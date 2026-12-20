import {
    cosine,
    measureLength,
    sine,
    type PixelTexture,
} from "@spawnite/engine";
import type { MeshBuilder, Point } from "./meshes";

/** What `addBeam` lays. */
export interface BeamOptions {
    from: Point;
    to: Point;
    /** Metres across, level with the ground where the beam allows. */
    width: number;
    /** Metres deep, square to the width and the run. */
    height: number;
    /** Its turn about its own run. */
    rollRadians?: number;
    /** Multiplied into its faces' height shade. */
    shade?: number;
}

const subtract = (a: Point, b: Point): Point => [
    a[0] - b[0],
    a[1] - b[1],
    a[2] - b[2],
];
const cross = (a: Point, b: Point): Point => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
];
const normalize = (a: Point): Point => {
    const length = measureLength(a[0], a[1], a[2]) || 1;
    return [a[0] / length, a[1] / length, a[2] / length];
};
const offset = (a: Point, way: Point, by: number): Point => [
    a[0] + way[0] * by,
    a[1] + way[1] * by,
    a[2] + way[2] * by,
];

/** A box run from `from` to `to` at any angle, its six faces laid on
 *  their own metres so the texels keep their size: a fallen post, a
 *  rafter, a spoke or a plank lying askew, which `addBox`'s level boxes
 *  cannot turn. */
export function addBeam(
    builder: MeshBuilder,
    texture: PixelTexture,
    { from, to, width, height, rollRadians = 0, shade = 1 }: BeamOptions,
) {
    const run = subtract(to, from);
    const length = measureLength(run[0], run[1], run[2]);
    const along = normalize(run);
    let level = cross(along, [0, 1, 0]);
    if (measureLength(...level) < 1e-3) level = [1, 0, 0];
    level = normalize(level);
    const up = normalize(cross(level, along));
    const cos = cosine(rollRadians);
    const sin = sine(rollRadians);
    const side: Point = [
        level[0] * cos + up[0] * sin,
        level[1] * cos + up[1] * sin,
        level[2] * cos + up[2] * sin,
    ];
    const top = normalize(cross(side, along));
    const corner = (end: Point, across: number, rise: number) =>
        offset(
            offset(end, side, (across * width) / 2),
            top,
            (rise * height) / 2,
        );
    const quad = (
        corners: readonly [Point, Point, Point, Point],
        to: readonly [number, number],
    ) => builder.addQuad(texture, { corners, from: [0, 0], to, shade });
    //  Each long face, then each end; corners run counter-clockwise seen
    //  from outside.
    quad(
        [
            corner(from, -1, 1),
            corner(from, 1, 1),
            corner(to, 1, 1),
            corner(to, -1, 1),
        ],
        [width, length],
    );
    quad(
        [
            corner(from, 1, -1),
            corner(from, -1, -1),
            corner(to, -1, -1),
            corner(to, 1, -1),
        ],
        [width, length],
    );
    quad(
        [
            corner(from, 1, 1),
            corner(from, 1, -1),
            corner(to, 1, -1),
            corner(to, 1, 1),
        ],
        [height, length],
    );
    quad(
        [
            corner(from, -1, -1),
            corner(from, -1, 1),
            corner(to, -1, 1),
            corner(to, -1, -1),
        ],
        [height, length],
    );
    quad(
        [
            corner(to, -1, -1),
            corner(to, -1, 1),
            corner(to, 1, 1),
            corner(to, 1, -1),
        ],
        [width, height],
    );
    quad(
        [
            corner(from, 1, -1),
            corner(from, 1, 1),
            corner(from, -1, 1),
            corner(from, -1, -1),
        ],
        [width, height],
    );
}
