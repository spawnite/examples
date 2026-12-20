import {
    DataTexture,
    LinearFilter,
    LinearMipmapLinearFilter,
    RepeatWrapping,
    RGBAFormat,
    UnsignedByteType,
} from "three";
import { float, mix, smoothstep, texture, vec2 } from "three/tsl";
import type { Node } from "three/webgpu";

/** Metres of court one tile of the macro map covers, and the turn of the
 *  wind its streaks run along, radians off the court's length. */
const macroTile = 48;
const windTurn = 0.35;

/** How much of the sand's light the patches and the streaks take at
 *  most. Both only darken so the crests keep their detail before the
 *  floor limits the combined light from the key and the fill. */
const patchShare = 0.09;
const streakShare = 0.03;
/** The wind ripples' strength off the streaks and between them, as a
 *  share of their own, so they lie in swept bands rather than comb the
 *  whole court. */
const rippleInStreak = 1.6;
const rippleOffStreak = 0.4;

/** A hash of a lattice point to 0 to 1, the same for the same point. */
function hash(i: number, j: number, seed: number) {
    let h = (i * 374761393 + j * 668265263 + seed * 2147483647) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Value noise at `u`, `v` (0 to 1 across the map) on a lattice `cellsU`
 *  by `cellsV`, wrapped so the map tiles, smoothly interpolated. */
function periodicNoise(
    u: number,
    v: number,
    cellsU: number,
    cellsV: number,
    seed: number,
) {
    const x = u * cellsU;
    const y = v * cellsV;
    const i = Math.floor(x);
    const j = Math.floor(y);
    const fx = x - i;
    const fy = y - j;
    const sx = fx * fx * (3 - 2 * fx);
    const sy = fy * fy * (3 - 2 * fy);
    const wrap = (n: number, cells: number) => ((n % cells) + cells) % cells;
    const at = (a: number, b: number) =>
        hash(wrap(a, cellsU), wrap(b, cellsV), seed);
    const top = at(i, j) + (at(i + 1, j) - at(i, j)) * sx;
    const bottom = at(i, j + 1) + (at(i + 1, j + 1) - at(i, j + 1)) * sx;
    return top + (bottom - top) * sy;
}

function stretch(value: number, low: number, high: number) {
    const t = Math.min(Math.max((value - low) / (high - low), 0), 1);
    return t * t * (3 - 2 * t);
}

/** The macro map's texels, RGBA bytes, `size` square: red the broad
 *  patches, three octaves of lattice 4, 8 and 16 across (12, 6 and 3 m on
 *  the court), and green the wind's streaks, a lattice 3 by 16 and 6 by
 *  32 bent by the patches, so each streak runs some 16 m along u and 3 m
 *  across. Blue holds the signed relief of broken wind ridges, centred
 *  on half grey so the mip chain settles back to the unmarked sand. */
export function buildSandMacroPixels(size: number) {
    const pixels = new Uint8Array(size * size * 4);
    for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
            const u = x / size;
            const v = y / size;
            const patch =
                periodicNoise(u, v, 4, 4, 1) * 0.5 +
                periodicNoise(u, v, 8, 8, 2) * 0.3 +
                periodicNoise(u, v, 16, 16, 3) * 0.2;
            const bentV = v + (patch - 0.5) * 0.06;
            const streak =
                periodicNoise(u, bentV, 3, 16, 4) * 0.65 +
                periodicNoise(u, bentV, 6, 32, 5) * 0.35;
            const at = (y * size + x) * 4;
            pixels[at] = Math.round(stretch(patch, 0.3, 0.7) * 255);
            pixels[at + 1] = Math.round(stretch(streak, 0.3, 0.7) * 255);
            // Forty wind ridges across 48 m. Two slow bends split and
            // rejoin them. Shorter scrapes interrupt the wind pattern.
            const bend = periodicNoise(u, v, 8, 14, 6);
            const broken = periodicNoise(u, v, 21, 18, 7);
            const phase = 39 * u + 1.7 * bend + 0.52 * broken + patch;
            const cross = 43 * u - 11 * v + streak + broken;
            const shift = stretch(bend, 0.23, 0.77);
            const ridge =
                Math.sin(2 * Math.PI * phase) * (1 - shift) +
                Math.sin(2 * Math.PI * cross) * shift;
            const scrape = periodicNoise(u, v, 18, 57, 8);
            const scuff = stretch(broken, 0.62, 0.87);
            const relief =
                ridge * (0.5 + 0.5 * streak) * (1 - scuff) +
                (scrape * 2 - 1) * scuff;
            pixels[at + 2] = Math.round(127.5 * (1 + relief));
            pixels[at + 3] = 255;
        }
    }
    return pixels;
}

let macroMap: DataTexture | undefined;

/** The macro map, built once and shared by every court. */
function readSandMacroMap() {
    if (macroMap) return macroMap;
    const size = 256;
    macroMap = new DataTexture(
        buildSandMacroPixels(size),
        size,
        size,
        RGBAFormat,
        UnsignedByteType,
    );
    macroMap.wrapS = RepeatWrapping;
    macroMap.wrapT = RepeatWrapping;
    macroMap.magFilter = LinearFilter;
    macroMap.minFilter = LinearMipmapLinearFilter;
    macroMap.generateMipmaps = true;
    macroMap.needsUpdate = true;
    return macroMap;
}

/** Where `xz` falls on the macro map: turned along the wind and scaled
 *  to the map's tile. */
export function readSandMacroPlace(xz: Node<"vec2">) {
    const cos = Math.cos(windTurn);
    const sin = Math.sin(windTurn);
    const along = xz.x.mul(cos).add(xz.y.mul(sin));
    const across = xz.y.mul(cos).sub(xz.x.mul(sin));
    return vec2(along, across).div(macroTile);
}

/** The sand's broad authored variation at `xz`: patches some 3 to 12 m
 *  across and streaks along the wind, each 0 to 1, from one read of the
 *  macro map, the same at every quality level. */
export function readSandMacro(xz: Node<"vec2">) {
    return readSandMacroAt(readSandMacroPlace(xz));
}

/** The macro variation at `place` on the map, read with the gradients
 *  `across` given, for a read inside a branch, where the shader's own
 *  derivatives are not reliable. */
export function readSandMacroAt(
    place: Node<"vec2">,
    across?: { x: Node<"vec2">; y: Node<"vec2"> },
) {
    const read = texture(readSandMacroMap(), place);
    const texel = across ? read.grad(across.x, across.y) : read;
    return { patches: texel.r, streaks: texel.g, relief: texel.b };
}

/** How much more the patches take seen from the air, and the streaks
 *  seen from a chase camera across the middle of the court, as a share of
 *  their own: from the air, past the ripples' fade, the patches are what
 *  breaks the sand up, and across the middle distance the streaks give a
 *  sense of speed. Both are broad, patches 3 to 12 m across, and read
 *  through the map's mipmaps, so each pixel takes its own footprint. */
const patchAir = 0.8;
const streakChase = 1.5;

/** The share of the sand's light the macro variation `macro` leaves, 1
 *  at most: the patches and the streaks darken. `air`, 0 to 1, lifts the
 *  patches by `patchAir` and `chase`, 0 to 1, the streaks by
 *  `streakChase`. */
export function readSandMacroShade(
    { patches, streaks }: ReturnType<typeof readSandMacro>,
    {
        air = float(0),
        chase = float(0),
    }: { air?: Node<"float">; chase?: Node<"float"> } = {},
) {
    return float(1)
        .sub(
            smoothstep(0.15, 0.85, patches).mul(
                float(patchShare).mul(air.mul(patchAir).add(1)),
            ),
        )
        .mul(
            float(1).sub(
                streaks.mul(
                    float(streakShare).mul(chase.mul(streakChase).add(1)),
                ),
            ),
        );
}

/** How strong the wind ripples run at `streaks`, about 1 on average. */
export function readRippleBand(streaks: Node<"float">) {
    return mix(float(rippleOffStreak), float(rippleInStreak), streaks);
}
