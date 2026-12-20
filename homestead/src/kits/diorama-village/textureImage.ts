import {
    createSeededRandom,
    type PixelLayer,
    type PixelTexture,
} from "@spawnite/engine";

//  A HUD's `Counter` takes an image URL, and a kit card has none: this
//  paints the card's colour and coverage onto a canvas, each texel a
//  square of `scale` pixels, as Stardew Valley's and Hay Day's counts show
//  each item's own picture.
// ponytail: the card's painter runs again on the page's main thread, a
// 16 by 16 card in well under a millisecond; an engine read of the
// painted texture's pixels would share the scene's paint.

/** One of a painter's layers, kept as plain numbers. */
function createLayer(width: number, height: number, start: number) {
    const values = new Float64Array(width * height).fill(start);
    const at = (x: number, y: number) =>
        (((Math.floor(y) % height) + height) % height) * width +
        (((Math.floor(x) % width) + width) % width);
    const layer: PixelLayer = {
        setPixel: (x, y, value) => {
            values[at(x, y)] = value;
        },
        readPixel: (x, y) => values[at(x, y)],
    };
    return { layer, values };
}

/** What `paintTextureImage` takes. */
export interface PaintTextureImageOptions {
    /** Pixels a texel across. @defaultValue `4` */
    scale?: number;
}

/** `texture` painted as a PNG data URL, crisp at `scale` pixels a texel,
 *  for an `<img>` or a `Counter`'s `image`; undefined off a page or for a
 *  texture drawn from files, which has an image of its own. */
export function paintTextureImage(
    texture: PixelTexture,
    { scale = 4 }: PaintTextureImageOptions = {},
): string | undefined {
    const { source } = texture;
    if (typeof document === "undefined" || !("paint" in source))
        return undefined;
    const { width, height } = source;
    const color = createLayer(width, height, 0);
    const alpha = createLayer(width, height, 1);
    const unused = createLayer(width, height, 0);
    source.paint({
        size: [width, height],
        color: color.layer,
        alpha: alpha.layer,
        height: unused.layer,
        emissive: unused.layer,
        random: createSeededRandom(texture.name.length),
    });
    const canvas = document.createElement("canvas");
    canvas.width = width * scale;
    canvas.height = height * scale;
    //  On the CPU: a GPU canvas's toDataURL waits behind the scene's first
    //  pipelines on the GPU process, 50 ms or more of the mount.
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) return undefined;
    for (let y = 0; y < height; y += 1)
        for (let x = 0; x < width; x += 1) {
            const index = y * width + x;
            const coverage = alpha.values[index];
            if (coverage <= 0) continue;
            const packed = color.values[index];
            context.fillStyle = `rgba(${(packed >> 16) & 0xff}, ${(packed >> 8) & 0xff}, ${packed & 0xff}, ${coverage})`;
            context.fillRect(x * scale, y * scale, scale, scale);
        }
    return canvas.toDataURL("image/png");
}
