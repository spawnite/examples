import { createSeededRandom, type PixelTexture } from "@spawnite/engine";
import type { MeshBuilder, Point } from "../meshes";
import { drawBetween } from "../palette";
import { amethystCrystal } from "../painters/cave";

//  The cave's pieces set into rock stand as a wall torch does: the wall
//  behind the object's position, the piece out along +z, on the floor in
//  front of the wall.

/** The floor's height in front of a wall, where a piece set into it
 *  stands: 0.6 m out, as a wall torch reads it. */
export const measureWallFoot = (
    readGroundHeight: (x: number, z: number) => number,
) => readGroundHeight(0, 0.6);

/** What `addNuggets` lays: the face's least and greatest corner across
 *  and up, the face's depth out from the wall, how many lumps a square
 *  metre holds, and the seed that places them. */
export interface NuggetsOptions {
    from: readonly [number, number];
    to: readonly [number, number];
    face: number;
    perSquareMetre: number;
    seed: number;
    /** The share of the lumps laid, from 0 for none to 1 for all, spread
     *  evenly through them. A lower share lays some of the same lumps a
     *  whole one does, in the same places.
     *  @defaultValue `1` */
    share?: number;
    /** Moves each corner laid, as `addBox` takes it, such as a turn that
     *  lays the lumps on another face than the wall's. */
    transform?: (corner: Point) => Point;
}

/** Lumps of `texture` set proud of a face: each a box 0.1 to 0.22 m
 *  across on a jittered grid, 0.04 to 0.12 m out, so a seam's ore reads
 *  as gems in the rock from the play camera. */
export function addNuggets(
    builder: MeshBuilder,
    texture: PixelTexture,
    {
        from,
        to,
        face,
        perSquareMetre,
        seed,
        share = 1,
        transform,
    }: NuggetsOptions,
) {
    const random = createSeededRandom(seed);
    const width = to[0] - from[0];
    const height = to[1] - from[1];
    const across = Math.max(1, Math.round(Math.sqrt(perSquareMetre) * width));
    const up = Math.max(1, Math.round(Math.sqrt(perSquareMetre) * height));
    for (let column = 0; column < across; column += 1)
        for (let row = 0; row < up; row += 1) {
            const size = drawBetween(random, 0.1, 0.22);
            const x =
                from[0] +
                ((column + drawBetween(random, 0.25, 0.75)) * width) / across;
            const y =
                from[1] +
                ((row + drawBetween(random, 0.25, 0.75)) * height) / up;
            const half = Math.min(
                size / 2,
                to[0] - x,
                x - from[0],
                to[1] - y,
                y - from[1],
            );
            if (half < 0.04) continue;
            const out = face + drawBetween(random, 0.04, 0.12);
            //  Drawn before it is left out, so every lump laid stands
            //  where a whole share lays it.
            const index = column * up + row;
            if (Math.floor((index + 1) * share) <= Math.floor(index * share))
                continue;
            builder.addBox(
                texture,
                [x - half, y - half, face - 0.02],
                [x + half, y + half, out],
                ["back"],
                transform,
            );
        }
}

/** What `addCrystal` grows: its foot, its length, its radius at the
 *  foot, and the lean of its tip from straight up, along x and z. */
export interface CrystalOptions {
    foot: Point;
    length: number;
    radius: number;
    lean: readonly [number, number];
}

/** One amethyst crystal: a six-sided prism from its foot to a shoulder
 *  at four fifths of its length, then a point. */
export function addCrystal(
    builder: MeshBuilder,
    { foot, length, radius, lean }: CrystalOptions,
) {
    const along = (share: number): Point => [
        foot[0] + lean[0] * length * share,
        foot[1] + length * share,
        foot[2] + lean[1] * length * share,
    ];
    builder.addRings(amethystCrystal, {
        rings: [
            { center: along(0), radius },
            { center: along(0.8), radius, shade: 1.15 },
            { center: along(1), radius: 0.001, shade: 1.3 },
        ],
        sides: 6,
    });
}
