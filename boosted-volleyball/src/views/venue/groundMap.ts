import { DataTexture, LinearFilter, RGBAFormat } from "three";

//  The light and shade the fair lays on the ground round the court, painted
//  once from its pieces: red, green and blue hold the warm pools under its
//  lamps and lit windows, and alpha how much a piece's foot darkens the
//  ground beside and under it. One texture, read by the ground alone.

/** Metres the map spans each way, and its middle along z. */
export const groundMapSize = 480;
export const groundMapMiddle = 55;
const texels = 512;
/** The light a full texel stands for. */
export const groundMapGain = 5;

/** A lamp, or a cluster of lit faces: where it is, its colour and how much
 *  lit face it has, square metres. */
export interface VenueLight {
    x: number;
    y: number;
    z: number;
    color: readonly [number, number, number];
    area: number;
}

/** A broad pool of light on the ground: its middle, its color and metres it
 *  reaches. */
export interface GroundPool {
    x: number;
    z: number;
    color: readonly [number, number, number];
    reach: number;
}

let map: DataTexture | undefined;

/** The map: dark and bare until the fair paints it. */
export function readGroundMap() {
    if (map) return map;
    map = new DataTexture(
        new Uint8Array(texels * texels * 4),
        texels,
        texels,
        RGBAFormat,
    );
    map.magFilter = LinearFilter;
    map.minFilter = LinearFilter;
    map.needsUpdate = true;
    return map;
}

const readColumn = (x: number) => (x / groundMapSize + 0.5) * texels - 0.5;
const readRow = (z: number) =>
    ((z - groundMapMiddle) / groundMapSize + 0.5) * texels - 0.5;

/** Sets the texels of `field` under a triangle, its corners' columns and rows
 *  by turns, unless it is thinner than `thinnest` texels: a post shades
 *  nothing. */
function fillTriangle(
    field: Float32Array,
    corners: Float64Array,
    thinnest: number,
) {
    const a = corners[0] ?? 0;
    const b = corners[1] ?? 0;
    const x1 = (corners[2] ?? 0) - a;
    const y1 = (corners[3] ?? 0) - b;
    const x2 = (corners[4] ?? 0) - a;
    const y2 = (corners[5] ?? 0) - b;
    const longest = Math.sqrt(
        Math.max(
            x1 * x1 + y1 * y1,
            x2 * x2 + y2 * y2,
            (x2 - x1) ** 2 + (y2 - y1) ** 2,
        ),
    );
    if (Math.abs(x1 * y2 - y1 * x2) < longest * thinnest) return;
    //  Filled by points closer together than a texel.
    const steps = Math.max(Math.min(Math.ceil(longest * 1.5), 160), 1);
    for (let u = 0; u <= steps; u++)
        for (let v = 0; v <= steps - u; v++) {
            const column = Math.floor(a + 0.5 + (x1 * u + x2 * v) / steps);
            const row = Math.floor(b + 0.5 + (y1 * u + y2 * v) / steps);
            if (row >= 0 && column >= 0 && row < texels && column < texels)
                field[row * texels + column] = 1;
        }
}

/** Blurs `field` by a box of `reach` texels each way, along both axes. */
function blur(field: Float32Array, reach: number) {
    const side = reach * 2 + 1;
    for (const [step, line] of [
        [1, texels],
        [texels, 1],
    ] as const) {
        // Pad both ends with zero so the sliding window stays in bounds.
        const copy = new Float32Array(texels + side);
        for (let at = 0; at < texels; at++) {
            for (let i = 0; i < texels; i++)
                copy[i + reach] = field[at * line + i * step] ?? 0;
            let sum = 0;
            for (let i = 0; i < side; i++) sum += copy[i] ?? 0;
            for (let i = 0; i < texels; i++) {
                field[at * line + i * step] = sum / side;
                sum += (copy[i + side] ?? 0) - (copy[i] ?? 0);
            }
        }
    }
}

/** How far along x and z the sunset's light carries the shade of a point a
 *  metre up. */
const cast = { x: -0.3, z: 1.35 };

/** Paints the map from the fair's `lights` and its broad `pools`, and from
 *  `feet`, the corners of the pieces' triangles: x, height over the ground and z
 *  by turns. What is near the ground darkens it, what is higher shuts some of
 *  the sky off from what lies under it, and throws a fainter shade. */
export function* paintGroundMap(
    lights: readonly VenueLight[],
    feet: readonly number[],
    pools: readonly GroundPool[],
) {
    const light = new Float32Array(texels * texels * 3);
    const shade = new Float32Array(texels * texels);
    const data = new Uint8Array(texels * texels * 4);
    const thrown = new Float32Array(texels * texels);
    const over = new Float32Array(texels * texels);
    const foot = new Float64Array(6);
    const shadow = new Float64Array(6);
    const metres = groundMapSize / texels;
    const lay = (
        x: number,
        z: number,
        [red, green, blue]: readonly [number, number, number],
        reach: number,
        gain: number,
    ) => {
        const column = readColumn(x);
        const row = readRow(z);
        const lastRow = Math.min(row + reach, texels - 1);
        const lastColumn = Math.min(column + reach, texels - 1);
        for (let r = Math.max(Math.ceil(row - reach), 0); r <= lastRow; r++)
            for (
                let c = Math.max(Math.ceil(column - reach), 0);
                c <= lastColumn;
                c++
            ) {
                const away =
                    ((r - row) * (r - row) + (c - column) * (c - column)) /
                    (reach * reach);
                if (away >= 1) continue;
                const share = (1 - away) * (1 - away) * gain;
                const at = (r * texels + c) * 3;
                light[at] = (light[at] ?? 0) + share * red;
                light[at + 1] = (light[at + 1] ?? 0) + share * green;
                light[at + 2] = (light[at + 2] ?? 0) + share * blue;
            }
    };
    for (const { x, y, z, color, area } of lights)
        lay(
            x,
            z,
            color,
            Math.min((3.6 + y * 1.3) / metres, 18),
            (0.2 + Math.min(area, 4) * 0.85) / (1 + y * y * 0.07),
        );
    for (const { x, z, color, reach } of pools)
        lay(x, z, color, reach / metres, 1);
    // Keep the triangle loop out of the generator. A flight can still
    // yield between batches without saving each corner across a yield.
    const paintFeet = (start: number, end: number) => {
        for (let vertex = start; vertex < end; vertex += 9) {
            const first = feet[vertex + 1] ?? 0;
            const second = feet[vertex + 4] ?? 0;
            const third = feet[vertex + 7] ?? 0;
            //  What lies flat on the ground shades none of it.
            if (Math.max(first, second, third) < 0.3) continue;
            for (let corner = 0; corner < 3; corner++) {
                const up = Math.max(feet[vertex + corner * 3 + 1] ?? 0, 0);
                const x = feet[vertex + corner * 3] ?? 0;
                const z = feet[vertex + corner * 3 + 2] ?? 0;
                foot[corner * 2] = readColumn(x);
                foot[corner * 2 + 1] = readRow(z);
                // Preserve contact under a thin post, including a sloping
                // leg. A broad wall can project to a line too, so measure
                // the edge on the sand rather than the triangle's area.
                const next = (corner + 1) % 3;
                if (up < 0.15 && (feet[vertex + next * 3 + 1] ?? 0) < 0.15) {
                    const dx = (feet[vertex + next * 3] ?? 0) - x;
                    const dz = (feet[vertex + next * 3 + 2] ?? 0) - z;
                    if (dx * dx + dz * dz < metres * metres) {
                        const column = Math.round(readColumn(x + dx / 2));
                        const row = Math.round(readRow(z + dz / 2));
                        if (
                            column >= 0 &&
                            column < texels &&
                            row >= 0 &&
                            row < texels
                        )
                            data[4 * (row * texels + column) + 3] = 255;
                    }
                }
                shadow[corner * 2] = readColumn(x + up * cast.x);
                shadow[corner * 2 + 1] = readRow(z + up * cast.z);
            }
            const lowest = Math.min(first, second, third);
            fillTriangle(lowest < 1.4 ? shade : over, foot, 0);
            fillTriangle(thrown, shadow, 0.45);
        }
    };
    const batch = 9 * 2048;
    for (let start = 0; start < feet.length; start += batch) {
        yield;
        paintFeet(start, Math.min(start + batch, feet.length));
    }
    yield;
    blur(shade, 1);
    yield;
    blur(shade, 2);
    yield;
    blur(thrown, 1);
    yield;
    blur(thrown, 1);
    yield;
    blur(over, 2);
    yield;
    blur(over, 2);
    for (let i = 0; i < texels * texels; i++) {
        if (i % (texels * 64) === 0) yield;
        for (let k = 0; k < 3; k++) {
            const value = light[i * 3 + k] ?? 0;
            //  Many lamps close together level off.
            data[i * 4 + k] =
                Math.min(
                    (value * 2.1) / (value * 0.45 + 1) / groundMapGain,
                    1,
                ) * 255;
        }
        //  A post is thinner than a texel and still stands in its own shade.
        if (data[i * 4 + 3]) continue;
        data[i * 4 + 3] =
            Math.max(
                1 - Math.exp((shade[i] ?? 0) * -6),
                (thrown[i] ?? 0) * 0.6,
                0.8 * (1 - Math.exp((over[i] ?? 0) * -1.8)),
            ) * 255;
    }
    return data;
}

/** Keep the texture bound to the shore and switch its already painted
 *  pixels when the home and court trade places. */
export function showGroundMap(data: Uint8Array<ArrayBuffer>) {
    const texture = readGroundMap();
    texture.image.data = data;
    texture.needsUpdate = true;
}
