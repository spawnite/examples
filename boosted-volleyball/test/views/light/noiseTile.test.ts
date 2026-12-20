// @vitest-environment node
import { expect, it } from "vitest";
import { readNoiseTile } from "../../../src/views/light/seasideLight";

/** The tile as painted one lookup per texel, hashing every lattice corner
 *  each time: the output any faster painter must match byte for byte. */
function paintTileByTexel() {
    const size = 256;
    const hash = (x: number, y: number, seed: number) => {
        const h = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453;
        return h - Math.floor(h);
    };
    const value = (x: number, y: number, cells: number, seed: number) => {
        const px = (x / size) * cells;
        const py = (y / size) * cells;
        const ix = Math.floor(px);
        const iy = Math.floor(py);
        const bend = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
        const fx = bend(px - ix);
        const fy = bend(py - iy);
        const at = (a: number, b: number) =>
            hash((ix + a) % cells, (iy + b) % cells, seed);
        const top = at(0, 0) + (at(1, 0) - at(0, 0)) * fx;
        const bottom = at(0, 1) + (at(1, 1) - at(0, 1)) * fx;
        return top + (bottom - top) * fy;
    };
    const layered = (x: number, y: number, cells: number, seed: number) => {
        const wrapX = (x + size) % size;
        const wrapY = (y + size) % size;
        let sum = 0;
        let share = 0.5;
        for (let octave = 0; octave < 4; octave++) {
            sum += value(wrapX, wrapY, cells << octave, seed + octave) * share;
            share /= 2;
        }
        return sum / (1 - share * 2);
    };
    const data = new Uint8Array(size * size * 4);
    for (let y = 0; y < size; y++)
        for (let x = 0; x < size; x++) {
            const slopeX = layered(x + 1, y, 8, 40) - layered(x - 1, y, 8, 40);
            const slopeY = layered(x, y + 1, 8, 40) - layered(x, y - 1, 8, 40);
            const at = (y * size + x) * 4;
            data[at] = layered(x, y, 4, 0) * 255;
            data[at + 1] = layered(x, y, 16, 20) * 255;
            data[at + 2] = Math.min(Math.max(0.5 + slopeX * 4, 0), 1) * 255;
            data[at + 3] = Math.min(Math.max(0.5 + slopeY * 4, 0), 1) * 255;
        }
    return data;
}

it("paints the noise tile byte for byte as a lookup per texel does", () => {
    let hashes = 0;
    const original = Math.sin;
    Math.sin = (value) => {
        hashes++;
        return original(value);
    };
    const { image } = (() => {
        try {
            return readNoiseTile();
        } finally {
            Math.sin = original;
        }
    })();
    expect(hashes).toBeLessThan(256 * 256);
    expect(image.width).toBe(256);
    expect(image.height).toBe(256);
    const painted = image.data;
    if (!(painted instanceof Uint8Array))
        throw new Error("Expected RGBA bytes.");
    const expected = paintTileByTexel();
    let differing = 0;
    for (let index = 0; index < expected.length; index++)
        if (painted[index] !== expected[index]) differing++;
    expect(differing).toBe(0);
});
