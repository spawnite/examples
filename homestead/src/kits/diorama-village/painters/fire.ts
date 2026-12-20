import {
    definePixelTexture,
    TextureVariation,
    type PixelPaintContext,
} from "@spawnite/engine";
import { createNoise, drawWhole, palette } from "../palette";

//  Fire and ash at 16 texels a metre. The reference's flame is a shader of
//  its fire ramp; ours paints six frames of the same ramp, which the kit's
//  flame swaps at twelve a second.

/** How many frames a flame atlas holds, side by side. */
export const flameFrames = 6;

/** Paints `flameFrames` frames of a flame `width` by `height` texels: each
 *  column's tongue a height from noise that drifts frame to frame, its
 *  bands from the dark outer edge to the white core at its foot. */
function paintFlame(width: number, height: number) {
    return ({ color, alpha, emissive, random }: PixelPaintContext) => {
        const fire = palette.ramps.fire;
        const noise = createNoise(random, 8);
        for (let frame = 0; frame < flameFrames; frame += 1)
            for (let x = 0; x < width; x += 1) {
                const across = Math.abs(x + 0.5 - width / 2) / (width / 2);
                const tongue =
                    height *
                    (1 - across * across) *
                    (0.55 + 0.45 * noise(x / 2, frame * 1.3));
                for (let y = 0; y < height; y += 1) {
                    const at = frame * width + x;
                    //  y = 0 is the top row; the flame rises from the bottom.
                    const up = height - 1 - y;
                    const isFlame = up < tongue;
                    alpha.setPixel(at, y, isFlame ? 1 : 0);
                    if (!isFlame) continue;
                    const heat = (1 - up / tongue) * (1 - across * 0.8);
                    const band = Math.min(
                        fire.length - 1,
                        1 + Math.floor(heat * (fire.length - 1)),
                    );
                    color.setPixel(at, y, fire[band]);
                    emissive.setPixel(at, y, heat);
                }
            }
    };
}

/** A wall torch's flame, 0.56 by 0.8 m a frame. */
export const torchFlame = definePixelTexture({
    name: "torch-flame",
    width: 9 * flameFrames,
    height: 13,
    normalScale: 0.2,
    variation: TextureVariation.None,
    paint: paintFlame(9, 13),
});

/** A campfire's flame, 1.15 by 1.3 m a frame. */
export const campfireFlame = definePixelTexture({
    name: "campfire-flame",
    width: 18 * flameFrames,
    height: 21,
    normalScale: 0.2,
    variation: TextureVariation.None,
    paint: paintFlame(18, 21),
});

/** Grey ash two metres a repeat, with embers glowing in it. */
export const ash = definePixelTexture({
    name: "ash",
    width: 32,
    height: 32,
    normalScale: 0.4,
    variation: TextureVariation.Mirror,
    paint: ({
        size: [width, height],
        color,
        emissive,
        height: bump,
        random,
    }) => {
        const ramp = palette.ramps.ash;
        const noise = createNoise(random, 8);
        for (let y = 0; y < height; y += 1)
            for (let x = 0; x < width; x += 1) {
                const value = noise(x / 4, y / 4);
                color.setPixel(x, y, ramp[1 + Math.floor(value * 5)]);
                bump.setPixel(x, y, value);
            }
        for (let ember = 0; ember < 12; ember += 1) {
            const x = drawWhole(random, 0, width - 1);
            const y = drawWhole(random, 0, height - 1);
            color.setPixel(x, y, palette.ramps.fire[4]);
            emissive.setPixel(x, y, 1);
        }
    },
});
