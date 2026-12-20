import { definePalette, hash32 } from "@spawnite/engine";

//  The characters' ramps, five tones each, darkest first, picked by hand
//  to cool in the shadows and warm in the lights as the ground's ramps
//  do; the painters read the five declared tones alone. Their own palette,
//  beside the ground's, never from the reference's sheets.
export const characterPalette = definePalette({
    ramps: {
        "skin-fair": ["#8a4b3c", "#b8705a", "#dc9d7c", "#f2c39e", "#ffe1c4"],
        "skin-warm": ["#7a3f2c", "#a8613f", "#cf8a5d", "#e8b083", "#f8d0a6"],
        "skin-tan": ["#5c2f22", "#85482f", "#ad6a45", "#cc8d5f", "#e2ad7d"],
        "skin-deep": ["#3a1d18", "#5a2e22", "#7d4630", "#9e6342", "#bb8056"],
        "hair-brown": ["#2e1a14", "#4a2a1c", "#6b3f26", "#8e5a34", "#b07c4a"],
        "hair-chestnut": [
            "#3a160e",
            "#62261a",
            "#8c3d22",
            "#b85c2e",
            "#d9843f",
        ],
        "hair-black": ["#121018", "#1e1a26", "#2e2836", "#443c4c", "#5e5466"],
        "hair-blonde": ["#6e4a1c", "#9e7228", "#c99c3c", "#e6c25e", "#f8e08a"],
        "hair-grey": ["#4a4650", "#77737c", "#a29ea4", "#c9c6c8", "#ece9e6"],
        "eyes-brown": ["#1c1218", "#3a2418", "#6a4020", "#8f5e30", "#c08a50"],
        "eyes-green": ["#121a14", "#1d3a24", "#2f6a38", "#4f9a48", "#8cc864"],
        "eyes-blue": ["#121424", "#1d2c52", "#2f4f8a", "#4f7fc0", "#8cb8e8"],
        "coat-ginger": ["#4a1e0c", "#8a3a14", "#c8621e", "#e8903a", "#f8bc6a"],
        "coat-grey": ["#2c2a30", "#4c4a52", "#706e76", "#9a98a0", "#c6c4c8"],
        "coat-black": ["#141218", "#221e28", "#34303c", "#4a4454", "#645c6e"],
        "coat-cream": ["#7a6248", "#a88c6a", "#d0b890", "#ead8b4", "#fbf2dc"],
        "coat-brown": ["#2a1810", "#48291a", "#6a4026", "#8c5a36", "#ae7a4c"],
        "coat-blue": ["#141c3a", "#20306a", "#33509a", "#5078c0", "#82a8e0"],
        red: ["#3e1018", "#6e1c22", "#a03028", "#c85438", "#e8844c"],
        blue: ["#141c3a", "#20306a", "#33509a", "#5078c0", "#82a8e0"],
        teal: ["#0c2a2c", "#134a48", "#1d6e66", "#2e9888", "#58c2aa"],
        green: ["#142614", "#24421e", "#3a6428", "#5a8a34", "#88b04a"],
        cream: ["#6a5a48", "#9a8a70", "#c4b494", "#e2d6b8", "#f6f0dc"],
        brown: ["#2a1810", "#48291a", "#6a4026", "#8c5a36", "#ae7a4c"],
        ochre: ["#4a2a0a", "#7a4a12", "#aa721e", "#d09a32", "#eec25a"],
        plum: ["#2a1430", "#482050", "#6a3474", "#8e5296", "#b47cb8"],
        olive: ["#26260e", "#424218", "#626224", "#868434", "#acaa50"],
        slate: ["#26262e", "#3c3c48", "#585a66", "#7c7e88", "#a6a8b0"],
        leather: ["#1e1410", "#34221a", "#4e3426", "#6a4a34", "#8a6446"],
        metal: ["#2a2c36", "#4a4e5c", "#727888", "#a0a6b4", "#d4d8e0"],
        straw: ["#5a4010", "#8a6a1e", "#b8962e", "#dcbc4c", "#f4dc7c"],
        //  Dark and warm, as the reference's line is, and a ramp of one.
        outline: ["#241820"],
    },
});

type RampName = keyof typeof characterPalette.ramps;
export type SkinRamp = Extract<RampName, `skin-${string}`>;
export type HairRamp = Extract<RampName, `hair-${string}`>;
export type EyeRamp = Extract<RampName, `eyes-${string}`>;
export type CoatRamp = Extract<RampName, `coat-${string}`>;
/** A ramp a garment, a hat or a belt takes: every ramp but skin, hair,
 *  eyes, coats and the outline. */
export type ClothRamp = Exclude<
    RampName,
    SkinRamp | HairRamp | EyeRamp | CoatRamp | "outline"
>;

/** A whole number from 0 below `count`, the same for a seed and a part on
 *  every page: each part its own hash, so naming one part never rerolls
 *  another. */
export const pickIndex = (seed: number, part: string, count: number) =>
    hash32(`${String(seed)}:${part}`) % count;

/** Throws, naming `option` and the values it takes, unless `value` is one
 *  of them. A creator's option is no type at run time where a script or a
 *  saved file passes it. */
export function requireOneOf<Value extends string>(
    option: string,
    value: string,
    values: readonly Value[],
): Value {
    if (!(values as readonly string[]).includes(value))
        throw new Error(
            `The ${option} "${value}" is not one this painter draws: give one of ${values.join(", ")}.`,
        );
    return value as Value;
}

/** Throws unless `seed` is a whole number a hash keeps apart. */
export function requireSeed(seed: number) {
    if (!Number.isSafeInteger(seed))
        throw new Error(
            `A painted sheet's seed ${String(seed)} is no whole number: give one such as 8.`,
        );
}
