import { CanvasTexture, MathUtils, type Texture } from "three";

//  The court effects' sprites, each painted once on a canvas at its first
//  read: a page makes them, and a room never reads one. Each texel's grey
//  and alpha are one value, so a sprite reads the same as an additive
//  map, a blended map and an alpha map, which samples the green channel.
//  The fire alone carries colour.

/** Paints `size` square with `paint`, into a texture. */
function paintTexture(
    size: number,
    paint: (context: CanvasRenderingContext2D, size: number) => void,
): Texture {
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("the effect sprite's canvas has no 2d");
    paint(context, size);
    //  Left linear: the grey is a share of light and of cover, not a colour.
    return new CanvasTexture(canvas);
}

/** A radial gradient from the centre to the edge through `stops`, each an
 *  offset and an alpha. */
function paintRadial(stops: readonly (readonly [number, number])[]) {
    return (context: CanvasRenderingContext2D, size: number) => {
        const half = size / 2;
        const gradient = context.createRadialGradient(
            half,
            half,
            0,
            half,
            half,
            half,
        );
        for (const [offset, alpha] of stops) {
            const grey = Math.round(255 * alpha);
            gradient.addColorStop(
                offset,
                `rgba(${grey},${grey},${grey},${alpha})`,
            );
        }
        context.fillStyle = gradient;
        context.fillRect(0, 0, size, size);
    };
}

let softDot: Texture | undefined;
let glow: Texture | undefined;
let blob: Texture | undefined;
let puff: Texture | undefined;
let fire: Texture | undefined;
let ring: Texture | undefined;
let thinRing: Texture | undefined;
let hotCore: Texture | undefined;
let column: Texture | undefined;

/** A spark's dot: a hot centre with a short soft edge. */
export function readSoftDot() {
    softDot ??= paintTexture(
        32,
        paintRadial([
            [0, 1],
            [0.25, 0.95],
            [0.6, 0.35],
            [1, 0],
        ]),
    );
    return softDot;
}

/** A wide glow: a light falling off from its centre to nothing at the
 *  edge, for a flash or a pool of light on the sand. */
export function readGlow() {
    glow ??= paintTexture(
        64,
        paintRadial([
            [0, 1],
            [0.2, 0.7],
            [0.5, 0.22],
            [0.8, 0.05],
            [1, 0],
        ]),
    );
    return glow;
}

/** A contact shadow: dense under its centre and soft to its edge, so it
 *  grounds what stands on it without a hard rim. */
export function readBlob() {
    blob ??= paintTexture(
        64,
        paintRadial([
            [0, 1],
            [0.45, 0.85],
            [0.75, 0.35],
            [1, 0],
        ]),
    );
    return blob;
}

/** How many lumps of cover a puff has, and the turn from one to the next,
 *  radians: a sunflower's, which fills a round with no row in it. */
const puffLumps = 18;
const puffTurn = 2.4;

/** A puff of dust: white everywhere with lumps of cover, so a blended
 *  particle keeps its own colour out to a ragged edge. */
export function readPuff() {
    puff ??= paintTexture(64, (context, size) => {
        for (let lump = 0; lump < puffLumps; lump++) {
            const out = 0.3 * Math.sqrt(lump / (puffLumps - 1));
            //  Lumps of uneven size and cover, smaller toward the edge.
            const uneven = 0.5 + 0.5 * Math.sin(lump * 5.3);
            const radius = 0.19 - 0.25 * out + 0.06 * uneven;
            const alpha = 0.2 + 0.18 * uneven;
            const at = [
                size * (0.5 + out * Math.cos(lump * puffTurn)),
                size * (0.5 + out * Math.sin(lump * puffTurn)),
            ] as const;
            const gradient = context.createRadialGradient(
                ...at,
                0,
                ...at,
                size * radius,
            );
            gradient.addColorStop(0, `rgba(255,255,255,${alpha})`);
            gradient.addColorStop(0.5, `rgba(255,255,255,${alpha * 0.6})`);
            gradient.addColorStop(1, "rgba(255,255,255,0)");
            context.fillStyle = gradient;
            context.fillRect(0, 0, size, size);
        }
    });
    return puff;
}

/** A burning gas's light by how thick it is, from its edge to its middle:
 *  a dull red, orange and two ambers. Any paler reads as white, since the
 *  frame's tone curve pales what is bright. */
const fireHeat = [
    [0.5, 0.1, 0.005],
    [0.9, 0.24, 0.008],
    [1, 0.36, 0.01],
    [1, 0.46, 0.02],
] as const;

/** A steady number from 0 to 1 for a whole `x` and `y`. */
function hash(x: number, y: number) {
    const turned = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
    return turned - Math.floor(turned);
}

/** Smooth noise from 0 to 1 over the plane, its lumps a unit across. */
function readNoise(x: number, y: number) {
    const left = Math.floor(x);
    const low = Math.floor(y);
    const across = MathUtils.smoothstep(x - left, 0, 1);
    const up = MathUtils.smoothstep(y - low, 0, 1);
    return MathUtils.lerp(
        MathUtils.lerp(hash(left, low), hash(left + 1, low), across),
        MathUtils.lerp(hash(left, low + 1), hash(left + 1, low + 1), across),
        up,
    );
}

/** A lick of burning gas: torn at its edge, with holes and folds in it, its
 *  colour its heat. */
export function readFire() {
    fire ??= paintTexture(96, paintFire);
    return fire;
}

function paintFire(context: CanvasRenderingContext2D, size: number) {
    const image = context.createImageData(size, size);
    const texels = image.data;
    for (let row = 0; row < size; row++)
        for (let column = 0; column < size; column++) {
            const x = (2 * (column + 0.5)) / size - 1;
            const y = (2 * (row + 0.5)) / size - 1;
            const folds =
                0.6 * readNoise(x * 2 + 11, y * 2 + 3) +
                0.3 * readNoise(x * 5 + 5, y * 5 + 17) +
                0.1 * readNoise(x * 10 + 29, y * 10 + 7);
            const thick = MathUtils.clamp(
                1.1 - 1.25 * Math.hypot(x, y) + 1.7 * (folds - 0.5),
                0,
                1,
            );
            const heat = thick * (fireHeat.length - 1);
            const step = Math.min(Math.floor(heat), fireHeat.length - 2);
            const from = fireHeat[step] ?? fireHeat[0];
            const to = fireHeat[step + 1] ?? from;
            const at = (row * size + column) * 4;
            for (const channel of [0, 1, 2] as const)
                texels[at + channel] =
                    255 *
                    MathUtils.lerp(from[channel], to[channel], heat - step);
            //  None at the card's edge, whatever the noise says there.
            const rim = 1 - MathUtils.smoothstep(Math.hypot(x, y), 0.8, 1);
            texels[at + 3] = 255 * rim * MathUtils.smoothstep(thick, 0, 0.7);
        }
    context.putImageData(image, 0, 0);
}

/** A ring with a bright edge and a soft glow either side of it, the band
 *  at 80% of the radius: a shock ring or the landing marker. */
export function readRing() {
    ring ??= paintTexture(
        128,
        paintRadial([
            [0, 0],
            [0.45, 0.04],
            [0.7, 0.35],
            [0.8, 1],
            [0.86, 0.4],
            [1, 0],
        ]),
    );
    return ring;
}

/** A thin ring at 90% of the radius with a short glow, for a fast outer
 *  shock line. */
export function readThinRing() {
    thinRing ??= paintTexture(
        128,
        paintRadial([
            [0, 0],
            [0.82, 0],
            [0.88, 0.5],
            [0.9, 1],
            [0.93, 0.3],
            [1, 0],
        ]),
    );
    return thinRing;
}

/** A hot point of light: white only near its centre at a few times its
 *  brightness, falling off steeply and smoothly with no plateau, so a
 *  bright contact never reads as a flat disc. */
export function readHotCore() {
    hotCore ??= paintTexture(
        128,
        paintRadial([
            [0, 1],
            [0.12, 0.7],
            [0.3, 0.3],
            [0.55, 0.08],
            [1, 0],
        ]),
    );
    return hotCore;
}

/** The share of a set's column's light at its foot, which stands on the
 *  setter's roof: enough to tie the setter to the ball, while the lift's
 *  shape fades the column off the bottom over its life. */
export const columnFootLight = 0.4;

/** The column's light `along` its length, from its foot (0) to its head
 *  (1): rising smoothly from `columnFootLight` to whole. */
export function readColumnLight(along: number) {
    const rise = along * along * (3 - 2 * along);
    return columnFootLight + (1 - columnFootLight) * rise;
}

/** A column of light: a thin bright core across it with soft sides,
 *  brightening from its foot to its head as `readColumnLight` reads it. */
export function readColumn() {
    column ??= paintTexture(64, (context, size) => {
        const image = context.createImageData(size, size);
        for (let y = 0; y < size; y++)
            for (let x = 0; x < size; x++) {
                const across = Math.max(
                    1 - Math.abs((x + 0.5) / size - 0.5) * 2,
                    0,
                );
                const value =
                    across ** 2.5 * readColumnLight(1 - (y + 0.5) / size);
                const at = 4 * (y * size + x);
                image.data.fill(Math.round(255 * value), at, at + 4);
            }
        context.putImageData(image, 0, 0);
    });
    return column;
}

//  The car's fire lick paints with the same noise.
export { readNoise };

/** How many rays a point's fan has, and the widest a ray leans from
 *  straight up, radians. */
const fanRays = 56;
const fanLean = 1.05;

let fanRaysTexture: Texture | undefined;

/** A fan of rays from the middle of its foot: thin streaks of uneven
 *  length and brightness leaning out to either side, over a soft glow, all
 *  brightest at the foot. The point's fan of sand at a size the far end of
 *  the court still reads. */
export function readFanRays() {
    fanRaysTexture ??= paintTexture(256, (context, size) => {
        const rays = Array.from({ length: fanRays }, (_, index) => {
            //  Spread evenly, then shaken, and weighted toward upright.
            const even = (index + 0.5) / fanRays - 0.5;
            const shake = (0.5 * Math.sin(index * 12.9898)) / fanRays;
            return {
                angle: 2 * fanLean * (even + shake),
                reach: 0.55 + 0.45 * (0.5 + 0.5 * Math.sin(index * 7.31)),
                light: 0.55 + 0.45 * (0.5 + 0.5 * Math.sin(index * 3.77)),
            };
        });
        const image = context.createImageData(size, size);
        for (let y = 0; y < size; y++)
            for (let x = 0; x < size; x++) {
                //  From the foot's middle: across to either side, up to 1.
                const across = ((x + 0.5) / size - 0.5) * 2;
                const up = 1 - (y + 0.5) / size;
                const out = Math.hypot(across, up);
                const angle = Math.atan2(across, up);
                let streak = 0;
                for (const ray of rays) {
                    const off = (angle - ray.angle) * out * 40;
                    const along = out / ray.reach;
                    if (along > 1) continue;
                    streak = Math.max(
                        streak,
                        ray.light * Math.exp(-off * off) * (1 - along),
                    );
                }
                const glow =
                    0.35 *
                    Math.exp(-out * 3) *
                    Math.max(0, 1 - Math.abs(angle) / (fanLean * 1.2));
                const value = Math.min(1, streak + glow);
                const at = 4 * (y * size + x);
                image.data.fill(Math.round(255 * value), at, at + 4);
            }
        context.putImageData(image, 0, 0);
    });
    return fanRaysTexture;
}
