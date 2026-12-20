import {
    definePixelTexture,
    TextureVariation,
    type PixelPaintContext,
} from "@spawnite/engine";
import { palette } from "../kits/diorama-village/palette";

//  The season's pieces in the kit's palette. The small ones, a wreath, a
//  bulb or a bow, are painted at 32 texels a metre, the characters' own
//  density, so a wreath on a door reads as drawn and not as a blot.

const { pine, cloth, gold, daisy, cream, iron, bluebell } = palette.ramps;

/** The texels a metre of the season's small pieces. */
const fine = 32;

type Ramp = readonly (typeof cloth)[number][];

/** A colour of bulb: its ramp, darkest first. */
export enum BulbColor {
    Warm = "warm",
    Red = "red",
    Green = "green",
    Gold = "gold",
    Blue = "blue",
}

/** Each bulb colour's ramp, and the glow its emissive takes at night. */
export const bulbColors: Record<BulbColor, { ramp: Ramp; glow: string }> = {
    [BulbColor.Warm]: { ramp: [gold[2], gold[3], daisy[3]], glow: "#ffd98a" },
    [BulbColor.Red]: { ramp: [cloth[1], cloth[2], cloth[3]], glow: "#ff4a3a" },
    [BulbColor.Green]: { ramp: [pine[5], pine[6], pine[7]], glow: "#5cff7a" },
    [BulbColor.Gold]: { ramp: [gold[1], gold[2], gold[3]], glow: "#ffb22e" },
    [BulbColor.Blue]: {
        ramp: [bluebell[1], bluebell[2], bluebell[3]],
        glow: "#4f8bff",
    },
};

/** Paints every texel clear, so a card shows only what is drawn on it. */
function clear({ size: [width, height], alpha }: PixelPaintContext) {
    for (let y = 0; y < height; y += 1)
        for (let x = 0; x < width; x += 1) alpha.setPixel(x, y, 0);
}

/** Paints a red bow centred at `cx`, `cy`: two loops, a knot and two
 *  tails, about nine texels across. */
function paintBow(
    { color, alpha, height: bump }: PixelPaintContext,
    cx: number,
    cy: number,
) {
    const set = (x: number, y: number, tone: number) => {
        color.setPixel(x, y, cloth[tone]);
        alpha.setPixel(x, y, 1);
        bump.setPixel(x, y, tone * 0.4);
    };
    for (const side of [-1, 1])
        for (let dy = -2; dy <= 1; dy += 1)
            for (let dx = 1; dx <= 4; dx += 1) {
                const isLoop = Math.abs(dy + 0.5) <= 2 - (dx === 4 ? 1 : 0);
                if (!isLoop) continue;
                const isEdge = dx === 4 || dy === -2 || dy === 1;
                set(cx + side * dx, cy + dy, isEdge ? 1 : dy < 0 ? 3 : 2);
            }
    for (let dy = -1; dy <= 0; dy += 1) set(cx, cy + dy, 3);
    for (let step = 1; step <= 4; step += 1)
        for (const side of [-1, 1])
            set(cx + side * Math.ceil(step / 2), cy + step, step === 4 ? 0 : 1);
}

/** A wreath for a door, 0.625 m across: a ring of fir in the pine ramp,
 *  lit from the top left, red berries in threes, and a bow at its foot. */
export const wreath = definePixelTexture({
    name: "christmas-wreath",
    width: 20,
    height: 20,
    pixelsPerMetre: fine,
    variation: TextureVariation.None,
    paint: (context) => {
        const {
            size: [width, height],
            color,
            alpha,
            height: bump,
            random,
        } = context;
        clear(context);
        const center = (width - 1) / 2;
        for (let y = 0; y < height; y += 1)
            for (let x = 0; x < width; x += 1) {
                const dx = x - center;
                const dy = y - center;
                const reach = Math.hypot(dx, dy);
                const ragged = 0.6 * (random() - 0.5);
                if (reach > 9.4 + ragged || reach < 4.2 + ragged) continue;
                //  Lit toward the top left, darker at the inner and outer
                //  rims, with a needle's fleck of the lightest green.
                const lit = (-dx - dy) / (reach || 1);
                const rim = reach > 8.4 || reach < 5.2 ? -1.5 : 0;
                const fleck = random() < 0.14 ? 1.5 : 0;
                const tone = Math.round(5 + lit * 1.4 + rim + fleck);
                color.setPixel(x, y, pine[Math.max(3, Math.min(7, tone))]);
                alpha.setPixel(x, y, 1);
                bump.setPixel(x, y, 1 + random());
            }
        //  Berries in threes round the ring, clear of the bow.
        for (const angle of [0.3, 1.5, 2.6, 3.7, 5.3]) {
            const bx = Math.round(center + Math.cos(angle) * 7);
            const by = Math.round(center - Math.sin(angle) * 7);
            for (const [ox, oy] of [
                [0, 0],
                [1, 0],
                [0, 1],
            ]) {
                color.setPixel(bx + ox, by + oy, cloth[ox + oy === 0 ? 3 : 2]);
                bump.setPixel(bx + ox, by + oy, 2);
            }
        }
        paintBow(context, Math.round(center), height - 5);
    },
});

/** A swag of fir for over a door, a metre wide and 0.375 m deep: a
 *  rope of needles sagging between two bows. */
export const garland = definePixelTexture({
    name: "christmas-garland",
    width: 32,
    height: 12,
    pixelsPerMetre: fine,
    variation: TextureVariation.None,
    paint: (context) => {
        const {
            size: [width],
            color,
            alpha,
            height: bump,
            random,
        } = context;
        clear(context);
        for (let x = 0; x < width; x += 1) {
            const along = x / (width - 1);
            //  The rope's middle row: high at the ends, low in the middle.
            const middle = 2.5 + 5 * Math.sin(along * Math.PI);
            for (let dy = -2; dy <= 2; dy += 1) {
                const y = Math.round(middle + dy);
                if (Math.abs(dy) === 2 && random() < 0.45) continue;
                const tone = 5 - dy + (random() < 0.15 ? 2 : 0);
                color.setPixel(x, y, pine[Math.max(3, Math.min(7, tone))]);
                alpha.setPixel(x, y, 1);
                bump.setPixel(x, y, 1 + random());
            }
        }
        //  A gold bauble at the lowest point.
        const cx = width / 2;
        for (const [ox, oy, tone] of [
            [-1, 0, 2],
            [0, 0, 3],
            [-1, 1, 1],
            [0, 1, 2],
        ] as const) {
            color.setPixel(cx + ox, 9 + oy, gold[tone]);
            alpha.setPixel(cx + ox, 9 + oy, 1);
        }
        paintBow(context, 4, 2);
        paintBow(context, width - 5, 2);
    },
});

/** Where a string's sockets sit in its metre's repeat, in texels. */
const sockets = [3, 11, 19, 27];

/** The wire a string of bulbs hangs from, a metre a repeat: dark, so it
 *  reads against a plaster wall and against the sky. */
export const lightWire = definePixelTexture({
    name: "christmas-light-wire",
    width: 32,
    height: 6,
    pixelsPerMetre: fine,
    variation: TextureVariation.None,
    paint: (context) => {
        const {
            size: [width],
            color,
            alpha,
        } = context;
        clear(context);
        for (let x = 0; x < width; x += 1) {
            color.setPixel(x, 0, iron[1]);
            alpha.setPixel(x, 0, 1);
        }
        for (const x of sockets) {
            color.setPixel(x, 1, iron[2]);
            alpha.setPixel(x, 1, 1);
            color.setPixel(x + 1, 1, iron[3]);
            alpha.setPixel(x + 1, 1, 1);
        }
    },
});

/** A bulb, two texels wide and three tall, under its socket at `x`. */
function paintBulb(
    { color, alpha, emissive }: PixelPaintContext,
    x: number,
    { ramp }: (typeof bulbColors)[BulbColor],
) {
    for (let dy = 0; dy < 3; dy += 1)
        for (let dx = 0; dx < 2; dx += 1) {
            const tone = dy === 2 ? 0 : dx === 0 && dy === 0 ? 2 : 1;
            color.setPixel(x + dx, 2 + dy, ramp[tone]);
            alpha.setPixel(x + dx, 2 + dy, 1);
            emissive.setPixel(x + dx, 2 + dy, dy === 2 ? 0.7 : 1);
        }
}

/** A string's bulbs of one colour, a metre a repeat over `lightWire`:
 *  `slots` names which of the repeat's four sockets carry this colour, so
 *  strings of other colours fill the rest without overlapping. Each
 *  colour is its own texture, since an emissive mask glows one colour. */
export function defineBulbs(name: string, bulb: BulbColor, slots: number[]) {
    return definePixelTexture({
        name: `christmas-bulbs-${name}`,
        width: 32,
        height: 6,
        pixelsPerMetre: fine,
        variation: TextureVariation.None,
        paint: (context) => {
            clear(context);
            for (const slot of slots)
                paintBulb(context, sockets[slot], bulbColors[bulb]);
        },
    });
}

/** A solid bulb's face for a tree's lights, every texel lit: a small box
 *  wears it whole. */
export function defineTreeBulb(bulb: BulbColor) {
    const { ramp } = bulbColors[bulb];
    return definePixelTexture({
        name: `christmas-tree-bulb-${bulb}`,
        width: 2,
        height: 2,
        pixelsPerMetre: fine,
        variation: TextureVariation.None,
        paint: ({ color, emissive }) => {
            for (let y = 0; y < 2; y += 1)
                for (let x = 0; x < 2; x += 1) {
                    color.setPixel(x, y, ramp[x + y === 0 ? 2 : 1]);
                    emissive.setPixel(x, y, 1);
                }
        },
    });
}

/** A glass bauble's face, 0.125 m square: its colour, a highlight in the
 *  top left and a dark lower rim. */
function defineBauble(name: string, ramp: Ramp) {
    return definePixelTexture({
        name: `christmas-bauble-${name}`,
        width: 4,
        height: 4,
        pixelsPerMetre: fine,
        normalScale: 0.4,
        variation: TextureVariation.None,
        paint: ({ color }) => {
            for (let y = 0; y < 4; y += 1)
                for (let x = 0; x < 4; x += 1) {
                    const tone =
                        x === 1 && y === 2
                            ? ramp.length - 1
                            : y === 0
                              ? 0
                              : Math.min(ramp.length - 2, 1 + ((x + y) % 2));
                    color.setPixel(x, y, ramp[tone]);
                }
        },
    });
}

export const baubles = {
    red: defineBauble("red", cloth),
    gold: defineBauble("gold", gold),
    blue: defineBauble("blue", bluebell),
} as const;

/** A tree's star, 0.75 m across, gold with a pale core, its whole face
 *  its emissive mask so it shines at night. */
export const star = definePixelTexture({
    name: "christmas-star",
    width: 24,
    height: 24,
    pixelsPerMetre: fine,
    variation: TextureVariation.None,
    paint: (context) => {
        const {
            size: [width, height],
            color,
            alpha,
            emissive,
        } = context;
        clear(context);
        const center = (width - 1) / 2;
        for (let y = 0; y < height; y += 1)
            for (let x = 0; x < width; x += 1) {
                const dx = x - center;
                const dy = center - y;
                const angle = Math.atan2(dx, dy);
                const reach = Math.hypot(dx, dy);
                //  Five points: the edge swings from 11.5 at a tip to 4.6
                //  between two.
                const tip = Math.abs(
                    (((((angle / (Math.PI * 2)) * 5) % 1) + 1) % 1) - 0.5,
                );
                const edge = 4.6 + (11.5 - 4.6) * (tip * 2) ** 1.6;
                if (reach > edge) continue;
                const tone =
                    reach < 2.4 ? 3 : reach > edge - 1.2 ? 1 : dx < 0 ? 3 : 2;
                color.setPixel(
                    x,
                    y,
                    tone === 3 && reach < 2.4 ? daisy[3] : gold[tone],
                );
                alpha.setPixel(x, y, 1);
                emissive.setPixel(x, y, reach > edge - 1.2 ? 0.6 : 1);
            }
    },
});

/** Wrapping paper with a ribbon crossing it, half a metre square, so a
 *  box half a metre on a side shows the ribbon's cross on every face. */
function defineWrap(name: string, paper: Ramp, ribbon: Ramp) {
    return definePixelTexture({
        name: `christmas-wrap-${name}`,
        width: 16,
        height: 16,
        pixelsPerMetre: fine,
        normalScale: 0.5,
        variation: TextureVariation.None,
        paint: ({ size: [width, height], color, height: bump }) => {
            for (let y = 0; y < height; y += 1)
                for (let x = 0; x < width; x += 1) {
                    const isRibbon = x === 7 || x === 8 || y === 7 || y === 8;
                    const isEdge = x === 6 || x === 9 || y === 6 || y === 9;
                    if (isRibbon) {
                        color.setPixel(
                            x,
                            y,
                            ribbon[x === 7 || y === 7 ? 2 : 1],
                        );
                        bump.setPixel(x, y, 1.5);
                        continue;
                    }
                    //  A pattern of dots on the paper, a quarter turn apart
                    //  each row.
                    const isDot = (x + 2 * y) % 5 === 0 && y % 3 === 1;
                    color.setPixel(
                        x,
                        y,
                        isDot ? paper[paper.length - 1] : paper[isEdge ? 0 : 1],
                    );
                    bump.setPixel(x, y, isEdge ? 0.4 : 0.8);
                }
        },
    });
}

export const wraps = {
    red: defineWrap("red", cloth, gold),
    green: defineWrap("green", [pine[3], pine[4], pine[6]], cloth),
    cream: defineWrap("cream", [cream[1], cream[2], cream[3]], cloth),
    blue: defineWrap("blue", bluebell, daisy),
} as const;

/** A candle's wax, a cream column. */
export const candleWax = definePixelTexture({
    name: "christmas-candle-wax",
    width: 2,
    height: 6,
    pixelsPerMetre: fine,
    variation: TextureVariation.None,
    paint: ({ size: [width, height], color }) => {
        for (let y = 0; y < height; y += 1)
            for (let x = 0; x < width; x += 1)
                color.setPixel(x, y, cream[y === 0 ? 3 : x === 0 ? 2 : 1]);
    },
});

/** A candle's flame, every texel lit. */
export const candleFlame = definePixelTexture({
    name: "christmas-candle-flame",
    width: 2,
    height: 2,
    pixelsPerMetre: fine,
    variation: TextureVariation.None,
    paint: ({ color, emissive }) => {
        const { fire } = palette.ramps;
        for (let y = 0; y < 2; y += 1)
            for (let x = 0; x < 2; x += 1) {
                color.setPixel(x, y, fire[y === 0 ? 5 : 4]);
                emissive.setPixel(x, y, 1);
            }
    },
});

/** A candle's brass dish. */
export const brass = definePixelTexture({
    name: "christmas-brass",
    width: 2,
    height: 2,
    pixelsPerMetre: fine,
    variation: TextureVariation.None,
    paint: ({ color }) => {
        for (let y = 0; y < 2; y += 1)
            for (let x = 0; x < 2; x += 1) color.setPixel(x, y, gold[y + 1]);
    },
});
