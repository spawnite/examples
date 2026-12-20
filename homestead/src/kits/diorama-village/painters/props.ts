import {
    definePixelTexture,
    measureLength,
    sine,
    TextureVariation,
    type PixelPaintContext,
} from "@spawnite/engine";
import { createNoise, drawWhole, palette } from "../palette";

//  The props' details at 16 texels a metre, painted from the reference
//  frames and the recorded numbers, not from its source.

const { cream, wood, grass, cloth, plaster } = palette.ramps;

/** Pale canvas with a fine weave and a soft fold every half metre, light
 *  enough that a material's colour tints it: an awning's stripes are one
 *  canvas under two colours. */
export const canvas = definePixelTexture({
    name: "canvas",
    width: 16,
    height: 16,
    normalScale: 0.5,
    variation: TextureVariation.None,
    paint: ({ size: [width, height], color, height: bump }) => {
        for (let y = 0; y < height; y += 1)
            for (let x = 0; x < width; x += 1) {
                const fold = x % 8;
                const tone =
                    fold === 0 ? 2 : fold === 7 ? 3 : (x + y) % 3 === 0 ? 3 : 4;
                color.setPixel(x, y, cream[tone]);
                bump.setPixel(
                    x,
                    y,
                    fold === 0 ? 0 : 0.6 + sine((fold / 8) * Math.PI),
                );
            }
    },
});

/** Hemp rope's twist: strands laid on the diagonal, a dark groove
 *  between each, greyed tan so a rope reads apart from canvas and wood. */
export const rope = definePixelTexture({
    name: "rope",
    width: 8,
    height: 8,
    normalScale: 0.6,
    variation: TextureVariation.None,
    paint: ({ size: [width, height], color, height: bump }) => {
        const tones = [1, 3, 2, 2];
        for (let y = 0; y < height; y += 1)
            for (let x = 0; x < width; x += 1) {
                const strand = (x + y) % 4;
                color.setPixel(x, y, plaster[tones[strand]]);
                bump.setPixel(x, y, strand === 0 ? 0 : 0.6 + strand * 0.2);
            }
    },
});

/** Round goods heaped in a crate's top, a metre square: fruit or
 *  vegetables in `ramps`, each a lit disc two or three texels across over
 *  the crate's dark inside. */
function paintHeap(ramps: readonly (readonly number[])[]) {
    return ({
        size: [width, height],
        color,
        height: bump,
        random,
    }: PixelPaintContext) => {
        for (let y = 0; y < height; y += 1)
            for (let x = 0; x < width; x += 1) {
                color.setPixel(x, y, wood[1]);
                bump.setPixel(x, y, 0);
            }
        for (let item = 0; item < 26; item += 1) {
            const ramp = ramps[drawWhole(random, 0, ramps.length - 1)];
            const cx = Math.floor(random() * width);
            const cy = Math.floor(random() * height);
            const radius = random() < 0.5 ? 1 : 1.5;
            for (let dy = -2; dy <= 2; dy += 1)
                for (let dx = -2; dx <= 2; dx += 1) {
                    if (dx * dx + dy * dy > radius * radius + 0.5) continue;
                    const lit = dx + dy < 0 ? 1 : dx + dy > 1 ? -1 : 0;
                    color.setPixel(
                        cx + dx,
                        cy + dy,
                        ramp[Math.min(ramp.length - 1, 3 + lit)],
                    );
                    bump.setPixel(
                        cx + dx,
                        cy + dy,
                        2 - measureLength(dx, dy) * 0.5,
                    );
                }
        }
    };
}

/** Apples, cabbages and carrots. */
export const produce = definePixelTexture({
    name: "produce",
    width: 16,
    height: 16,
    normalScale: 0.8,
    paint: paintHeap([cloth, grass, palette.ramps.gold]),
});

/** Loaves and rolls. */
export const bread = definePixelTexture({
    name: "bread",
    width: 16,
    height: 16,
    normalScale: 0.8,
    paint: paintHeap([palette.ramps.thatch, palette.ramps.dirt]),
});

/** A whole loaf's golden crust, scored across every quarter metre, for a
 *  loaf drawn as its own shape rather than heaped in a crate's top. */
export const crust = definePixelTexture({
    name: "crust",
    width: 16,
    height: 16,
    normalScale: 0.6,
    paint: ({ size: [width, height], color, height: bump, random }) => {
        const { thatch } = palette.ramps;
        for (let y = 0; y < height; y += 1)
            for (let x = 0; x < width; x += 1) {
                const scored = y % 4 === 0;
                const tone = scored ? 5 : random() < 0.25 ? 3 : 4;
                color.setPixel(x, y, thatch[tone]);
                bump.setPixel(x, y, scored ? 0 : 1);
            }
    },
});

/** Jugs and bowls of fired clay, glazed here and there. */
export const pottery = definePixelTexture({
    name: "pottery",
    width: 16,
    height: 16,
    normalScale: 0.8,
    paint: paintHeap([
        palette.ramps.roofRed,
        palette.ramps.glass,
        palette.ramps.roofRed,
    ]),
});

/** Rough fieldstone for a well's ring or a low wall: rounded stones in a
 *  half-metre course, mossed in the joints. */
export const fieldstone = definePixelTexture({
    name: "fieldstone",
    width: 16,
    height: 16,
    normalScale: 0.8,
    variation: TextureVariation.Mirror,
    paint: ({ size: [width, height], color, height: bump, random }) => {
        const { stone } = palette.ramps;
        const damp = createNoise(random, 2);
        for (let course = 0; course < height / 8; course += 1) {
            let x = course % 2 === 0 ? 0 : -3;
            while (x < width) {
                const long = drawWhole(random, 4, 7);
                const tone = drawWhole(random, 3, 5);
                for (let along = 0; along < long; along += 1)
                    for (let row = 0; row < 8; row += 1) {
                        const edge = Math.min(
                            along,
                            long - 1 - along,
                            row,
                            7 - row,
                        );
                        const y = course * 8 + row;
                        if (edge === 0) {
                            const mossy = damp((x + along) / 8, y / 8) > 0.6;
                            color.setPixel(
                                x + along,
                                y,
                                mossy ? grass[2] : stone[1],
                            );
                            bump.setPixel(x + along, y, 0);
                            continue;
                        }
                        color.setPixel(
                            x + along,
                            y,
                            stone[
                                row <= 1 ? tone + 1 : row >= 6 ? tone - 1 : tone
                            ],
                        );
                        bump.setPixel(
                            x + along,
                            y,
                            1 + Math.min(edge, 3) * 0.6,
                        );
                    }
                x += long;
            }
        }
    },
});

/** Dark water seen down a well, with a glint. */
export const wellWater = definePixelTexture({
    name: "well-water",
    width: 16,
    height: 16,
    normalScale: 0.2,
    paint: ({ size: [width, height], color }) => {
        const { glass } = palette.ramps;
        for (let y = 0; y < height; y += 1)
            for (let x = 0; x < width; x += 1)
                color.setPixel(
                    x,
                    y,
                    (x + y * 3) % 11 === 0 ? glass[3] : glass[1],
                );
    },
});
