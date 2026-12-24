import {
    DataTexture,
    LinearFilter,
    LinearMipmapLinearFilter,
    MathUtils,
    RepeatWrapping,
} from "three";
import { hashPoint } from "../../views/scatter";

/** Pixels along each side of the repeating pattern. */
const size = 256;

/** Smooth noise that meets itself at the edges of the square. */
function readNoise(u: number, v: number, cells: number, seed: number) {
    const x = u * cells;
    const y = v * cells;
    const left = Math.floor(x);
    const top = Math.floor(y);
    const across = MathUtils.smoothstep(x - left, 0, 1);
    const down = MathUtils.smoothstep(y - top, 0, 1);
    const corner = (column: number, row: number) =>
        hashPoint((left + column) % cells, (top + row) % cells, seed);
    return MathUtils.lerp(
        MathUtils.lerp(corner(0, 0), corner(1, 0), across),
        MathUtils.lerp(corner(0, 1), corner(1, 1), across),
        down,
    );
}

interface StampOptions {
    pixels: Uint8Array;
    channel: number;
    u: number;
    v: number;
    /** Half the stamp's box, in pixels. */
    reach: number;
    /** How much of a pixel the shape covers, from its middle in pixels. */
    cover: (x: number, y: number) => number;
}

function stamp({ pixels, channel, u, v, reach, cover }: StampOptions) {
    const middleX = u * size;
    const middleY = v * size;
    for (let y = Math.floor(-reach); y <= reach; y++)
        for (let x = Math.floor(-reach); x <= reach; x++) {
            const column = (Math.floor(middleX) + x + size) % size;
            const row = (Math.floor(middleY) + y + size) % size;
            const at = 4 * (row * size + column) + channel;
            const amount = MathUtils.clamp(cover(x, y), 0, 1);
            pixels[at] = Math.max(pixels[at], Math.round(255 * amount));
        }
}

/** How far a point is from a blade that leans from its root to its tip. */
function readBlade(x: number, y: number, lean: number, length: number) {
    const along = MathUtils.clamp(
        (x * lean - y * length) / (lean * lean + length * length),
        0,
        1,
    );
    const away = Math.hypot(x - lean * along, y + length * along);
    return 1.9 * (1 - 0.8 * along) + 0.5 - away;
}

/** Cloudy patches, grass tufts, pebbles and the bright web that sun makes
 * on shallow water, one to a channel. The ground and the sea share it. */
export function createGroundTexture() {
    const pixels = new Uint8Array(4 * size * size);
    // The nearest and second nearest of one point in each cell of a grid.
    const cells = 7;
    for (let row = 0; row < size; row++)
        for (let column = 0; column < size; column++) {
            const u = column / size;
            const v = row / size;
            const cloud =
                0.56 * readNoise(u, v, 4, 11) +
                0.29 * readNoise(u, v, 9, 23) +
                0.15 * readNoise(u, v, 21, 37);
            let first = 9;
            let second = 9;
            const cellX = Math.floor(u * cells);
            const cellY = Math.floor(v * cells);
            for (let y = cellY - 1; y <= cellY + 1; y++)
                for (let x = cellX - 1; x <= cellX + 1; x++) {
                    const wrapX = (x + cells) % cells;
                    const wrapY = (y + cells) % cells;
                    const away = Math.hypot(
                        x + hashPoint(wrapX, wrapY, 3) - u * cells,
                        y + hashPoint(wrapX, wrapY, 5) - v * cells,
                    );
                    if (away < first) [first, second] = [away, first];
                    else second = Math.min(second, away);
                }
            const at = 4 * (row * size + column);
            pixels[at] = Math.round(
                255 * MathUtils.clamp((cloud - 0.22) / 0.56, 0, 1),
            );
            pixels[at + 3] = Math.round(
                255 * (1 - MathUtils.smoothstep(second - first, 0.02, 0.22)),
            );
        }
    for (let index = 0; index < 46; index++) {
        const length = 7 + 5 * hashPoint(index, 4, 7);
        stamp({
            pixels,
            channel: 1,
            u: hashPoint(index, 1, 7),
            v: hashPoint(index, 2, 7),
            reach: 15,
            cover: (x, y) =>
                Math.max(
                    readBlade(x, y, 0.8, length),
                    readBlade(x + 1.5, y, -5.5, length * 0.72),
                    readBlade(x - 1.5, y, 6, length * 0.66),
                ),
        });
    }
    for (let index = 0; index < 34; index++) {
        const width = 1.3 + 2.1 * hashPoint(index, 4, 9);
        stamp({
            pixels,
            channel: 2,
            u: hashPoint(index, 1, 9),
            v: hashPoint(index, 2, 9),
            reach: 5,
            cover: (x, y) => width + 0.5 - Math.hypot(x, 1.45 * y),
        });
    }
    const texture = new DataTexture(pixels, size, size);
    texture.wrapS = texture.wrapT = RepeatWrapping;
    texture.minFilter = LinearMipmapLinearFilter;
    texture.magFilter = LinearFilter;
    texture.generateMipmaps = true;
    texture.anisotropy = 4;
    texture.needsUpdate = true;
    return texture;
}
