import { CanvasTexture, MathUtils, type Texture } from "three";
import { readNoise } from "../effects/effectSprites";

//  The one lick of flame every fire of the car draws, painted once on a
//  canvas at its first read, which the loading screen makes: a white-hot
//  core that cools through yellow to an orange edge, which thins to
//  nothing over a wide, uneven band, so licks laid over each other merge
//  into one body of light with no outline. In colour for the fire the jump
//  throws, and in grey for the boost's flame, which takes its tint.

/** A texel of the lick: its colour, its cover and its heat, 0 to 1. */
export interface FireLickTexel {
    red: number;
    green: number;
    blue: number;
    alpha: number;
    heat: number;
}

/** The lick's colour by its heat, from the edge in: orange, a deeper
 *  orange, yellow and the white of the hottest gas. Each stays fire's own
 *  light, red whole and no grey in it, so a thin edge over the sand is
 *  never a brown or red rim. */
const heatColors = [
    [0, [1, 0.36, 0.04]],
    [0.4, [1, 0.42, 0.04]],
    [0.7, [1, 0.72, 0.22]],
    [1, [1, 0.96, 0.78]],
] as const;

/** Where the lick turns white-hot, and how far in from its edge its cover
 *  goes from none to whole, in its thickness: about half its radius. */
export const fireLickHeat = { white: 0.85, edge: 1 };

/** Four octaves of noise, 0 to 1: turbulence from the lick's size down to
 *  a twentieth of it. */
function readTurbulence(x: number, y: number) {
    return (
        0.5 * readNoise(x * 2.5 + 11, y * 2.5 + 3) +
        0.27 * readNoise(x * 5 + 5, y * 5 + 17) +
        0.15 * readNoise(x * 10 + 29, y * 10 + 7) +
        0.08 * readNoise(x * 20 + 41, y * 20 + 13)
    );
}

/** Writes into `out` the lick at `x`, `y`, each -1 to 1 across its card.
 *  Its thickness falls from the middle out, torn by turbulence that is
 *  itself pushed about by a coarser noise, and is held up near the middle
 *  so the core always burns; past three quarters of the card's radius it
 *  is pulled down, so nothing reaches the card's edge. */
export function readFireLickTexel(out: FireLickTexel, x: number, y: number) {
    const reach = Math.hypot(x, y);
    const warpX = x + 0.55 * (readNoise(x * 1.5 + 71, y * 1.5 + 23) - 0.5);
    const warpY = y + 0.55 * (readNoise(x * 1.5 + 37, y * 1.5 + 59) - 0.5);
    const thick =
        1.2 -
        1.4 * reach +
        1.1 * (readTurbulence(warpX, warpY) - 0.5) +
        0.6 * (1 - MathUtils.smoothstep(reach, 0, 0.35)) -
        2 * MathUtils.smoothstep(reach, 0.75, 1);
    out.alpha = MathUtils.smoothstep(thick, 0, fireLickHeat.edge);
    //  Faint folds of cooler gas run through it, fine enough that licks
    //  laid over each other merge.
    const folds = readNoise(warpX * 7 + 3, warpY * 7 + 91) - 0.5;
    out.heat = MathUtils.clamp((thick - 0.1) / 1.5 + 0.15 * folds, 0, 1);
    let step = 1;
    while (step < heatColors.length - 1 && out.heat > heatColors[step][0])
        step++;
    const [fromHeat, from] = heatColors[step - 1];
    const [toHeat, to] = heatColors[step];
    const share = (out.heat - fromHeat) / (toHeat - fromHeat);
    out.red = MathUtils.lerp(from[0], to[0], share);
    out.green = MathUtils.lerp(from[1], to[1], share);
    out.blue = MathUtils.lerp(from[2], to[2], share);
    return out;
}

/** The lick's sides in texels: enough for its turbulence on a card a
 *  quarter of the screen high. */
const lickSize = 128;

/** Paints the lick into a texture, each texel's colour from `shade`. */
function paintLick(
    shade: (texel: FireLickTexel) => readonly [number, number, number],
): Texture {
    const canvas = document.createElement("canvas");
    canvas.width = lickSize;
    canvas.height = lickSize;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("the fire lick's canvas has no 2d");
    const image = context.createImageData(lickSize, lickSize);
    const texel: FireLickTexel = {
        red: 0,
        green: 0,
        blue: 0,
        alpha: 0,
        heat: 0,
    };
    for (let row = 0; row < lickSize; row++)
        for (let column = 0; column < lickSize; column++) {
            readFireLickTexel(
                texel,
                (2 * (column + 0.5)) / lickSize - 1,
                (2 * (row + 0.5)) / lickSize - 1,
            );
            const at = (row * lickSize + column) * 4;
            image.data.set(
                [...shade(texel), texel.alpha].map((value) => 255 * value),
                at,
            );
        }
    context.putImageData(image, 0, 0);
    //  Left linear: the colour is light, not a picture's colour.
    return new CanvasTexture(canvas);
}

let colorLick: Texture | undefined;
let greyLick: Texture | undefined;

/** The lick in its own colours. Its blue is near its heat, which the fire
 *  layer reads to burn its core past white. */
export function readFireLick() {
    colorLick ??= paintLick(({ red, green, blue }) => [red, green, blue]);
    return colorLick;
}

/** The lick in grey, brightest where it is hottest, premultiplied by its
 *  cover, for a flame a colour tints that adds its light as it covers. */
export function readGreyFireLick() {
    greyLick ??= paintLick((texel) => {
        const grey = readGreyLickShade(texel);
        return [grey, grey, grey];
    });
    return greyLick;
}

/** The grey lick's light at `texel`, premultiplied by its cover: never
 *  under two thirds of it, so where it hides what is behind it, it gives
 *  back more light than that, and a thin edge never darkens the sand. */
export function readGreyLickShade({
    heat,
    alpha,
}: Pick<FireLickTexel, "heat" | "alpha">) {
    return (0.68 + 0.32 * heat * heat) * alpha;
}
