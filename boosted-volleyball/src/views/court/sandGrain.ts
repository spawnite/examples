import {
    DataTexture,
    LinearFilter,
    LinearMipmapLinearFilter,
    RepeatWrapping,
} from "three";

// A tile of loose grains. Red and green store the two
// slopes of the surface, blue the reflectance of the individual grains.
// Alpha picks out larger chips above the surface. The first page to show
// the beach makes it once, with no image download.
const homeSize = 1024;
const courtSize = 128;
let courtGrains: DataTexture | undefined;
let grains: DataTexture | undefined;

/** The shader is built for the filters and wraps of the texture bound
 *  first, so the blank texel and the tile share them. */
function makeTile(data: Uint8Array, across: number) {
    const tile = new DataTexture(data, across, across);
    tile.wrapS = tile.wrapT = RepeatWrapping;
    tile.generateMipmaps = true;
    tile.minFilter = LinearMipmapLinearFilter;
    tile.magFilter = LinearFilter;
    tile.anisotropy = 8;
    tile.needsUpdate = true;
    return tile;
}

/** One texel for a shader that binds the tile before its page has shown
 *  the beach. */
export const blankGrain = makeTile(new Uint8Array(4), 1);

export function readGrains() {
    return (grains ??= buildGrains(homeSize));
}

/** Near the car only the bright grains resolve. Keep their scale with a
 * smaller repeat so joining a match never builds the home texture. */
export const courtGrainWidth = (3.2 * courtSize) / homeSize;

export function readCourtGrains() {
    return (courtGrains ??= buildGrains(courtSize));
}

function buildGrains(size: number) {
    const mask = size - 1;
    const area = (size / homeSize) ** 2;
    let seed = 94328;
    function random() {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return seed / 4294967296;
    }
    const count = size * size;
    const height = new Float32Array(count);
    const data = new Uint8ClampedArray(count * 4);
    for (let i = 0; i < count; i++) {
        height[i] = random() * 0.66;
        data[i * 4 + 2] = 74 + 108 * random();
    }
    // Loose grains clump together. A few larger chips break through,
    // each with a different tilt and a brighter or darker face.
    for (let i = 0; i < 44000 * area; i++) {
        const x = Math.floor(random() * size);
        const z = Math.floor(random() * size);
        const radius = i < 1750 * area ? 2 + 4 * random() : 1 + random() * 1.8;
        const span = Math.ceil(radius);
        const depth = radius * (0.16 + 0.65 * random());
        const tone = 110 * random() - 50;
        const turn = random() - 0.5;
        for (let v = -span; v <= span; v++) {
            for (let u = -span; u <= span; u++) {
                const distance = u * u + v * v + u * v * turn;
                const cap = 1 - distance / (radius * radius);
                if (cap <= 0) continue;
                const index = ((z + v) & mask) * size + ((x + u) & mask);
                height[index] += depth * cap;
                if (i < 1750 * area)
                    data[4 * index + 3] = Math.max(
                        data[4 * index + 3],
                        255 * cap,
                    );
                data[4 * index + 2] += tone * cap;
            }
        }
    }
    for (let i = 0; i < count; i++) {
        const x = i & mask;
        const row = i - x;
        const dx =
            height[row + ((x - 1) & mask)] - height[row + ((x + 1) & mask)];
        const dz =
            height[(i - size) & (count - 1)] - height[(i + size) & (count - 1)];
        data[i * 4] = 128 + dx * 111;
        data[i * 4 + 1] = 128 + dz * 111;
    }
    return makeTile(new Uint8Array(data.buffer), size);
}
