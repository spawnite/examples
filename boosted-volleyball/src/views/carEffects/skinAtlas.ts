import { sine } from "@spawnite/engine/core";
import {
    ClampToEdgeWrapping,
    DataTexture,
    LinearFilter,
    MathUtils,
    type Texture,
} from "three";
import {
    float,
    floor,
    fract,
    mix,
    mod,
    step,
    texture,
    vec2,
    vec4,
} from "three/tsl";
import type { Node } from "three/webgpu";

//  The skins' one atlas, painted from numbers once at its first read, so a
//  test reads it as a page does. Four tiles of 128 texels, each with its
//  shape in alpha and a grey breakup pattern in red: the foam's lumps, a
//  streak with a bright head, the flow's long streaks, and a soft round
//  fall-off. Every tile but the streak tiles both ways, so a pattern
//  scrolled along a ribbon never shows a seam.

/** The atlas's tiles, by the number a vertex names: `plain` samples
 *  nothing and draws its vertex's colour whole. */
export const atlasTiles = {
    foam: 0,
    streak: 1,
    flow: 2,
    soft: 3,
    plain: 4,
} as const;

/** Texels across a tile, and the atlas's two tiles across. */
const tileSize = 128;
const atlasSize = tileSize * 2;

let atlas: Texture | undefined;

/** The atlas, painted at its first read. */
export function readSkinAtlas() {
    if (atlas) return atlas;
    const texels = new Uint8Array(atlasSize * atlasSize * 4);
    for (let row = 0; row < atlasSize; row++)
        for (let column = 0; column < atlasSize; column++) {
            const tile =
                (row >= tileSize ? 2 : 0) + (column >= tileSize ? 1 : 0);
            const x = (column % tileSize) / tileSize;
            const y = (row % tileSize) / tileSize;
            const [grey, shape] = paintTexel(tile, x, y);
            const at = (row * atlasSize + column) * 4;
            const value = Math.round(255 * MathUtils.clamp(grey, 0, 1));
            texels[at] = value;
            texels[at + 1] = value;
            texels[at + 2] = value;
            texels[at + 3] = Math.round(255 * MathUtils.clamp(shape, 0, 1));
        }
    atlas = new DataTexture(texels, atlasSize, atlasSize);
    atlas.wrapS = ClampToEdgeWrapping;
    atlas.wrapT = ClampToEdgeWrapping;
    atlas.magFilter = LinearFilter;
    atlas.minFilter = LinearFilter;
    atlas.needsUpdate = true;
    return atlas;
}

/** One texel of tile `tile` at `x`, `y` across it, 0 to 1: its breakup
 *  grey and its shape. */
export function paintTexel(
    tile: number,
    x: number,
    y: number,
): [number, number] {
    switch (tile) {
        case atlasTiles.foam:
            return [
                0.55 * readTiledNoise(x, y, 6, 6) +
                    0.3 * readTiledNoise(x, y, 13, 13) +
                    0.15 * readTiledNoise(x, y, 29, 29),
                1,
            ];
        case atlasTiles.streak: {
            //  Along x from its tail at 0 to its head at 1, across y.
            const across = 1 - (2 * y - 1) * (2 * y - 1);
            const head = MathUtils.smoothstep(1 - x, 0, 0.12);
            return [
                0.6 + 0.4 * readTiledNoise(x, y, 5, 3),
                across * across * x * Math.sqrt(x) * head,
            ];
        }
        case atlasTiles.flow:
            //  Long along y, fine across x: water and flame pulled along
            //  their way.
            return [
                0.6 * readTiledNoise(x, y, 9, 2) +
                    0.4 * readTiledNoise(x, y, 23, 4),
                1,
            ];
        default: {
            const radius = Math.min(
                (2 * x - 1) * (2 * x - 1) + (2 * y - 1) * (2 * y - 1),
                1,
            );
            return [
                0.6 * readTiledNoise(x, y, 5, 5) +
                    0.4 * readTiledNoise(x, y, 11, 11),
                (1 - radius) * (1 - radius),
            ];
        }
    }
}

/** The atlas's texel of `tile` at `uv`, each tile repeating, with no
 *  bleed from the next tile across: white where `tile` is `plain`. */
export function sampleSkinAtlas(uv: Node<"vec2">, tile: Node<"float">) {
    const origin = vec2(mod(tile, 2), floor(tile.div(2))).mul(0.5);
    const inset = 1 / atlasSize;
    const inside = fract(uv)
        .mul(0.5 - 2 * inset)
        .add(inset)
        .add(origin);
    const plain = step(float(atlasTiles.plain - 0.5), tile);
    return mix(texture(readSkinAtlas(), inside), vec4(1), plain);
}

/** Smooth noise over the unit square, `wide` lumps across and `high`
 *  down, the same at each edge as at the one across from it. */
function readTiledNoise(x: number, y: number, wide: number, high: number) {
    const u = x * wide;
    const v = y * high;
    const left = Math.floor(u);
    const low = Math.floor(v);
    const at = (column: number, row: number) =>
        hash((column % wide) + 101 * wide, (row % high) + 37 * high);
    const across = MathUtils.smoothstep(u - left, 0, 1);
    const up = MathUtils.smoothstep(v - low, 0, 1);
    return MathUtils.lerp(
        MathUtils.lerp(at(left, low), at(left + 1, low), across),
        MathUtils.lerp(at(left, low + 1), at(left + 1, low + 1), across),
        up,
    );
}

/** A repeatable grey for a lattice point. */
function hash(x: number, y: number) {
    const value = sine(x * 127.1 + y * 311.7) * 43_758.545_3;
    return value - Math.floor(value);
}
