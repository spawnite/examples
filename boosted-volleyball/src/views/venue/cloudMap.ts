import { setFixedAnisotropy } from "@spawnite/engine";
import {
    ClampToEdgeWrapping,
    DataTexture,
    LinearFilter,
    LinearMipmapLinearFilter,
    RepeatWrapping,
    RGBAFormat,
} from "three";
import { ease, hashPair, sampleNoise, seaSide } from "../../arena/coast";

//  The clouds of the blue-hour sky, painted once when it mounts: banks along
//  the horizon, a few great heaped clouds past each end with gaps between
//  them, and some overhead. A cloud is a level foot and a heaped top, broken
//  up by billows, and then every point is lit by how much cloud stands between
//  it and the low sun, and between it and the sky above. One texture holds the
//  whole round, and the sky reads it once a pixel.

/** Texels round the compass and up the sky, and the height the map reaches,
 *  as the direction's `y`: past it the sky is clear. */
const across = 2048;
const up = 512;
export const cloudTop = 0.82;
/** Texels between the points the light is worked out at. */
const lightStep = 4;

interface Heap {
    /** Where its middle stands, 0 to 1 round the compass from +x by +z. */
    at: number;
    /** Its foot's height, half its width and its height, in radians. */
    foot: number;
    wide: number;
    tall: number;
}

/** The great clouds past an end, as a player there sees them: how far off the
 *  end's middle, in turns to the right, then the foot, the width and the
 *  height. They leave gaps between them, and one over the middle of the court. */
const masses = [
    [-0.116, 0.2, 0.52, 0.085],
    [-0.07, 0.42, 0.56, 0.11],
    [0.03, 0.205, 0.5, 0.065],
    [0.105, 0.34, 0.54, 0.11],
    [-0.19, 0.43, 0.5, 0.11],
    [0.185, 0.2, 0.48, 0.085],
] as const;

function listHeaps(): Heap[] {
    const heaps: Heap[] = [];
    //  Banks that stand on the horizon, some far taller than the rest.
    for (let i = 0; i < 11; i++)
        heaps.push({
            at: (i + hashPair(i, 2) * 0.5) / 11,
            foot: 0.012 + hashPair(i, 3) * 0.02,
            wide: 0.26 + hashPair(i, 4) * 0.22,
            tall: 0.045 + 0.075 * hashPair(i, 1) ** 2,
        });
    for (const [end, turned] of [
        [0, 1],
        [0.5, -1],
    ] as const)
        for (const [off, foot, wide, tall] of masses)
            heaps.push({
                at: end + off * turned,
                foot: foot + (end ? 0.02 : 0),
                wide,
                tall,
            });
    //  Fewer over the sea and the land, and a few overhead.
    for (let i = 0; i < 8; i++)
        heaps.push({
            at: (i % 2 ? 0.25 : 0.75) + (Math.floor(i / 2) - 1.5) * 0.055,
            foot: 0.2 + 0.11 * (i % 3) + hashPair(i, 6) * 0.04,
            wide: 0.26 + hashPair(i, 7) * 0.16,
            tall: 0.07 + hashPair(i, 8) * 0.05,
        });
    for (let i = 0; i < 9; i++)
        heaps.push({
            at: (i + hashPair(i, 9) * 0.6) / 9,
            foot: 0.57 + 0.08 * hashPair(i, 10),
            wide: 0.3 + hashPair(i, 11) * 0.2,
            tall: 0.06 + hashPair(i, 12) * 0.05,
        });
    return heaps;
}

/** Texels each side of the billows' tile, which repeats. */
const billowSize = 256;

/** Round billows at three sizes, as the cells of scattered points: 1 at a
 *  billow's middle and 0 in the creases between them. */
function paintBillows() {
    const tile = new Float32Array(billowSize * billowSize);
    for (const [cells, share] of [
        [7, 0.55],
        [15, 0.29],
        [31, 0.16],
    ] as const) {
        const points = Float32Array.from(
            { length: cells * cells * 2 },
            (_, i) => hashPair(i, cells),
        );
        for (let y = 0; y < billowSize; y++)
            for (let x = 0; x < billowSize; x++) {
                const px = (x / billowSize) * cells;
                const py = (y / billowSize) * cells;
                let nearest = 2;
                for (let oy = -1; oy <= 1; oy++)
                    for (let ox = -1; ox <= 1; ox++) {
                        const cx = Math.floor(px) + ox;
                        const cy = Math.floor(py) + oy;
                        const at =
                            (((cy + cells) % cells) * cells +
                                ((cx + cells) % cells)) *
                            2;
                        const dx = cx + (points[at] ?? 0) - px;
                        const dy = cy + (points[at + 1] ?? 0) - py;
                        nearest = Math.min(nearest, dx * dx + dy * dy);
                    }
                const index = y * billowSize + x;
                tile[index] =
                    (tile[index] ?? 0) + (1 - Math.min(nearest, 1)) * share;
            }
    }
    //  Read between its texels, `u` and `v` in tiles.
    return (u: number, v: number) => {
        const x = (u - Math.floor(u)) * billowSize;
        const y = (v - Math.floor(v)) * billowSize;
        const x0 = Math.floor(x) % billowSize;
        const y0 = Math.floor(y) % billowSize;
        const x1 = (x0 + 1) % billowSize;
        const y1 = (y0 + 1) % billowSize;
        const fx = x - Math.floor(x);
        const fy = y - Math.floor(y);
        const at = (cx: number, cy: number) => tile[cy * billowSize + cx] ?? 0;
        const low = at(x0, y0) + (at(x1, y0) - at(x0, y0)) * fx;
        const high = at(x0, y1) + (at(x1, y1) - at(x0, y1)) * fx;
        return low + (high - low) * fy;
    };
}

/** How thick the cloud is at each texel, 0 to 1. */
function heapClouds() {
    const cloud = new Float32Array(across * up);
    const readBillow = paintBillows();
    listHeaps().forEach((heap, order) => {
        //  A step along the map is shorter the higher it stands, and one up it
        //  longer.
        const flat = Math.sqrt(1 - heap.foot * heap.foot);
        const halfWide = heap.wide / (Math.PI * 2) / flat;
        const from = Math.max(
            Math.floor(((heap.foot - 0.03) / cloudTop) * up),
            0,
        );
        const to = Math.min(
            ((heap.foot + heap.tall * flat * 1.35) / cloudTop) * up,
            up,
        );
        for (
            let c = Math.floor((heap.at - halfWide) * across);
            c < (heap.at + halfWide) * across;
            c++
        ) {
            const along = (c / across - heap.at) / halfWide;
            const wide = along * heap.wide;
            //  Two or three heads of their own heights, torn low at its ends.
            const top =
                Math.max(1 - Math.abs(along) ** 2.2, 0) ** 0.8 *
                (0.42 +
                    0.86 * sampleNoise(along * 2.6 + order * 9, order * 1.3));
            const ends = ease(1, 0.72, Math.abs(along));
            for (let r = from; r < to; r++) {
                const high = ((r / up) * cloudTop - heap.foot) / flat;
                const share = high / heap.tall;
                const billow = readBillow(
                    wide * 1.5 + order * 0.37,
                    high * 1.9 + order * 0.61,
                );
                const body = ease(
                    0,
                    0.34,
                    top - share + (billow - 0.62) * 0.62,
                );
                const foot = ease(-0.1, 0.16, share + (billow - 0.6) * 0.3);
                const index = r * across + ((c + across) % across);
                cloud[index] = Math.max(
                    cloud[index] ?? 0,
                    body * foot * (0.62 + 0.5 * billow) * ends,
                );
            }
        }
    });
    return cloud;
}

/** The map: red how much of the sunset reaches a point through the cloud, green
 *  how much of the sky above does, and alpha the cloud. */
export function paintClouds() {
    const cloud = heapClouds();
    const read = (c: number, r: number) =>
        r < 0 || r >= up
            ? 0
            : (cloud[
                  Math.floor(r) * across + ((Math.floor(c) + across) % across)
              ] ?? 0);
    const sun = seaSide < 0 ? 0.75 : 0.25;
    const columns = across / lightStep;
    const rows = up / lightStep + 1;
    const light = new Float32Array(columns * rows * 2);
    for (let row = 0; row < rows; row++) {
        const y = ((row * lightStep) / up) * cloudTop;
        const flat = Math.sqrt(1 - y * y);
        //  Texels a radian of the sky takes, along and up.
        const perAlong = across / (Math.PI * 2) / flat;
        const perUp = (up / cloudTop) * flat;
        for (let column = 0; column < columns; column++) {
            const c = column * lightStep;
            const r = row * lightStep;
            const turn = (((sun - c / across + 1.5) % 1) - 0.5) * Math.PI * 2;
            //  Toward the sun along the sky, and down to it, as it stands low.
            const aside = Math.min(Math.max(turn * 1.6, -1), 1);
            const down = -0.45 - 0.5 * (1 - Math.abs(aside));
            let toSun = 0;
            let toSky = 0;
            let reach = 0;
            for (let i = 1; i <= 9; i++) {
                const step = 0.0032 * i;
                reach += step;
                toSun +=
                    read(
                        c + aside * reach * perAlong,
                        r + down * reach * perUp,
                    ) * step;
                toSky += read(c, r + reach * perUp) * step;
            }
            light[(row * columns + column) * 2] = Math.exp(-toSun * 26);
            light[(row * columns + column) * 2 + 1] = Math.exp(-toSky * 22);
        }
    }
    const data = new Uint8Array(across * up * 4);
    for (let r = 0; r < up; r++) {
        const row = Math.floor(r / lightStep);
        const fy = r / lightStep - row;
        for (let c = 0; c < across; c++) {
            const column = Math.floor(c / lightStep);
            const fx = c / lightStep - column;
            const next = (column + 1) % columns;
            const lit = (cx: number, cy: number, channel: number) =>
                light[(cy * columns + cx) * 2 + channel] ?? 0;
            const at = (r * across + c) * 4;
            for (let channel = 0; channel < 2; channel++) {
                const low =
                    lit(column, row, channel) * (1 - fx) +
                    lit(next, row, channel) * fx;
                const high =
                    lit(column, row + 1, channel) * (1 - fx) +
                    lit(next, row + 1, channel) * fx;
                data[at + channel] = (low * (1 - fy) + high * fy) * 255;
            }
            data[at + 3] = Math.min(cloud[r * across + c] ?? 0, 1) * 255;
        }
    }
    const map = new DataTexture(data, across, up, RGBAFormat);
    map.wrapS = RepeatWrapping;
    map.wrapT = ClampToEdgeWrapping;
    map.magFilter = LinearFilter;
    map.minFilter = LinearMipmapLinearFilter;
    map.generateMipmaps = true;
    // ponytail: keep the blended dome at 0.2.5's rate until the sky
    // can mark its clouds as decoration.
    setFixedAnisotropy(map, 4);
    map.needsUpdate = true;
    return map;
}
