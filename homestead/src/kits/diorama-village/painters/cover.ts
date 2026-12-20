import {
    definePixelTexture,
    TextureVariation,
    type BlockCover,
    type PixelLayer,
} from "@spawnite/engine";
import { drawWhole, palette } from "../palette";

//  The cover strips, a row of frames each, at 16 texels a metre: a 16-texel
//  frame is a card a metre square before its 0.7 to 1.05 scale. Painted from
//  the frames, the reference's close lawn first: tall single-texel blades
//  dark at the root and lit yellow at the tip, flowers in small clumps on
//  stems, round shrubs with pink buds. Not from the reference's source.

const {
    grass: green,
    grassYellow,
    grassPath,
    grassMuted,
    poppy,
    gold,
    daisy,
    bluebell,
    heather,
    bud,
    cap,
    stem,
    reed,
    stone: stoneRamp,
} = palette.ramps;

/** A strip of `frames` frames, each `size` texels square or a width
 *  by a height, painted by `paint` from its left texel, transparent
 *  wherever the painter leaves it. */
function defineStrip(
    name: string,
    frames: number,
    size: number | readonly [width: number, height: number],
    paint: (layers: StripLayers, left: number, frame: number) => void,
) {
    const [frameWidth, frameHeight] =
        typeof size === "number" ? [size, size] : size;
    return definePixelTexture({
        name,
        width: frames * frameWidth,
        height: frameHeight,
        variation: TextureVariation.None,
        normalScale: 0.3,
        paint: ({ size: [width, height], color, alpha, random }) => {
            for (let y = 0; y < height; y += 1)
                for (let x = 0; x < width; x += 1) alpha.setPixel(x, y, 0);
            for (let frame = 0; frame < frames; frame += 1)
                paint(
                    {
                        color,
                        alpha,
                        random,
                        width: frameWidth,
                        height: frameHeight,
                    },
                    frame * frameWidth,
                    frame,
                );
        },
    });
}

interface StripLayers {
    color: PixelLayer;
    alpha: PixelLayer;
    random: () => number;
    width: number;
    height: number;
}

/** Sets an opaque texel of `colour` at (x, y) inside the frame from
 *  `left`, dropping one past its sides so a frame never bleeds. */
function plot(
    { color, alpha, width, height }: StripLayers,
    left: number,
    x: number,
    y: number,
    colour: number,
) {
    if (x < 0 || x >= width || y < 0 || y >= height) return;
    color.setPixel(left + x, y, colour);
    alpha.setPixel(left + x, y, 1);
}

/** A blade from (x, the frame's bottom) up `tall` texels, leaning `lean`
 *  texels a row, dark at the root and lit at its tip. */
function paintBlade(
    layers: StripLayers,
    left: number,
    {
        x,
        tall,
        lean,
        tip,
        ramp = green,
    }: {
        x: number;
        tall: number;
        lean: number;
        tip: number;
        ramp?: readonly number[];
    },
) {
    const bottom = layers.height - 1;
    for (let up = 0; up < tall; up += 1) {
        const along = up / tall;
        const tone =
            up >= tall - 1
                ? tip
                : up === tall - 2
                  ? Math.min(tip, 6)
                  : along < 0.25
                    ? 3
                    : along < 0.6
                      ? 4
                      : 5;
        plot(layers, left, Math.round(x + lean * up), bottom - up, ramp[tone]);
    }
}

/** One frame of the tuft strip: short or tall, and the ramp its blades
 *  shade from. */
interface TuftFrame {
    isTall: boolean;
    ramp: readonly number[];
}

//  The reference's tufts, in its 18 by 25 texel cell, bottom-centred: 15
//  blades spread 4 texels either side, a short one 5.5 to 10.5 texels and
//  a tall one 12 to 21, tallest in the middle, a third a shade back, the
//  tall ones' three tallest seeded. A quarter of the tufts take its
//  #e2f2a8 tint, a path's its #d8e0a0, and a tree cell's its #b8c8a0 with
//  a quarter in #e2f2a8. Frames, by index:
//  0 to 3 short (3 the yellow), 4 to 7 tall (7 the yellow), 8 a path's,
//  9 to 12 a tree cell's (12 the yellow).
const tuftFrames: readonly TuftFrame[] = [
    { isTall: false, ramp: green },
    { isTall: false, ramp: green },
    { isTall: false, ramp: green },
    { isTall: false, ramp: grassYellow },
    { isTall: true, ramp: green },
    { isTall: true, ramp: green },
    { isTall: true, ramp: green },
    { isTall: true, ramp: grassYellow },
    { isTall: false, ramp: grassPath },
    { isTall: false, ramp: grassMuted },
    { isTall: false, ramp: grassMuted },
    { isTall: false, ramp: grassMuted },
    { isTall: false, ramp: grassYellow },
];

/** The tuft strip's frames by use: draw them through a cover's
 *  `frames`. */
export const tuftFrame = {
    short: [0, 1, 2, 3],
    tall: [4, 5, 6, 7],
    path: [8],
    forestFloor: [9, 10, 11, 12],
} as const;

/** Grass tufts of fifteen blades from a clump at the middle, short or
 *  tall, their tips lit in the low sun. */
export const tuftStrip = defineStrip(
    "tufts",
    tuftFrames.length,
    [18, 25],
    (layers, left, frame) => {
        const { random } = layers;
        const { isTall, ramp } = tuftFrames[frame];
        const centre = 9;
        const blades: { x: number; tall: number; lean: number }[] = [];
        for (let blade = 0; blade < 15; blade += 1) {
            const from = random() * 2 - 1;
            const tall = Math.round(
                isTall
                    ? (21 - 9 * Math.abs(from)) * (0.7 + random() * 0.35)
                    : (10.5 - 5 * Math.abs(from)) * (0.75 + random() * 0.3),
            );
            //  The tip leans out from the middle, 2.5 to 4.5 texels a side.
            const reach = from * (2.5 + random() * 2) + (random() - 0.5) * 1.6;
            blades.push({ x: centre + from * 4, tall, lean: reach / tall });
        }
        blades.forEach((blade, index) =>
            paintBlade(layers, left, {
                ...blade,
                //  A third of the blades stand a shade back.
                tip: index % 3 === 0 ? 5 : random() < 0.4 ? 7 : 6,
                ramp,
            }),
        );
        if (!isTall) return;
        const bottom = layers.height - 1;
        for (const { x, tall, lean } of [...blades]
            .sort((a, b) => b.tall - a.tall)
            .slice(0, 3))
            for (let up = tall - 3; up < tall; up += 1)
                plot(
                    layers,
                    left,
                    Math.round(x + lean * up),
                    bottom - up,
                    reed[up === tall - 1 ? 5 : 4],
                );
    },
);

/** One blossom's colours, dark to light, and its size in texels. */
interface Blossom {
    ramp: readonly number[];
    size: number;
}

const blossoms: Blossom[] = [
    { ramp: poppy, size: 4 },
    { ramp: gold, size: 3 },
    { ramp: daisy, size: 4 },
    { ramp: bluebell, size: 3 },
    { ramp: heather, size: 3 },
];

/** A blossom centred on (x, y): a rounded head lit on top, dark below,
 *  with a centre of its own on the larger ones. */
function paintBlossom(
    layers: StripLayers,
    left: number,
    x: number,
    y: number,
    { ramp, size }: Blossom,
) {
    const light = ramp.length - 2;
    const last = size - 1;
    for (let down = 0; down < size; down += 1)
        for (let across = 0; across < size; across += 1) {
            //  Rounded: no corner texel on a head of 3 or more.
            const isCorner =
                size >= 3 &&
                (across === 0 || across === last) &&
                (down === 0 || down === last);
            if (isCorner) continue;
            const tone =
                down === 0 ? light : down === last ? light - 2 : light - 1;
            plot(layers, left, x + across, y + down, ramp[tone]);
        }
    //  A centre: gold in a daisy, dark in a poppy.
    if (size === 4) {
        const centre = ramp === daisy ? gold[4] : ramp[1];
        plot(layers, left, x + 1, y + 1, centre);
        plot(layers, left, x + 2, y + 2, ramp === daisy ? gold[3] : ramp[0]);
    }
}

/** Flowers, one kind a frame: a few stems with leaves at the root, each
 *  topped by a blossom, poppies, gold, daisies, bluebells and heather. */
export const flowerStrip = defineStrip(
    "flowers",
    blossoms.length,
    16,
    (layers, left, frame) => {
        const { random } = layers;
        const blossom = blossoms[frame];
        const heads = drawWhole(random, 3, 5);
        const bottom = layers.height - 1;
        for (let leaf = 0; leaf < 4; leaf += 1)
            paintBlade(layers, left, {
                x: 5 + random() * 6,
                tall: drawWhole(random, 3, 5),
                lean: (random() - 0.5) * 0.6,
                tip: 6,
            });
        for (let head = 0; head < heads; head += 1) {
            const x = drawWhole(random, 2, 14 - blossom.size);
            const tall = drawWhole(random, 5, 10);
            for (let up = 0; up < tall; up += 1)
                plot(layers, left, x + 1, bottom - up, green[up < 2 ? 3 : 4]);
            paintBlossom(
                layers,
                left,
                x,
                bottom - tall - blossom.size + 1,
                blossom,
            );
        }
    },
);

/** Shrubs: a round mass of leaf texels, lit on its top and shaded under,
 *  dappled, with pink buds. */
export const shrubStrip = defineStrip("shrubs", 2, 16, (layers, left) => {
    const { random } = layers;
    const radiusX = 6 + random();
    const radiusY = 5 + random();
    const centreX = 7.5;
    const centreY = 15 - radiusY;
    for (let y = 0; y < 16; y += 1)
        for (let x = 0; x < 16; x += 1) {
            const dx = (x + 0.5 - centreX) / radiusX;
            const dy = (y + 0.5 - centreY) / radiusY;
            //  A ragged rim: a texel near the edge stays by chance.
            const reach = dx * dx + dy * dy;
            if (reach > 1 || (reach > 0.75 && random() < 0.45)) continue;
            const height = -dy - dx * 0.3;
            const dapple = random() < 0.18 ? -1 : 0;
            const tone =
                (height > 0.55 ? 6 : height > 0.1 ? 5 : height > -0.4 ? 4 : 3) +
                dapple;
            plot(layers, left, x, y, green[tone]);
        }
    const buds = drawWhole(random, 3, 6);
    for (let each = 0; each < buds; each += 1) {
        const x = Math.round(centreX + (random() - 0.5) * radiusX * 1.4);
        const y = Math.round(centreY + (random() - 0.8) * radiusY * 1.1);
        plot(layers, left, x, y, bud[3]);
        plot(layers, left, x + 1, y, bud[2]);
    }
});

/** Mushrooms: a red cap spotted white on a pale stem, in a frame half a
 *  metre square. */
export const mushroomStrip = defineStrip(
    "mushrooms",
    2,
    8,
    (layers, left, frame) => {
        const bottom = 7;
        const width = frame === 0 ? 5 : 4;
        const capLeft = Math.floor((8 - width) / 2);
        for (let up = 0; up < 2; up += 1)
            plot(layers, left, 3, bottom - up, stem[up === 0 ? 1 : 2]);
        plot(layers, left, 4, bottom, stem[1]);
        for (let across = 0; across < width; across += 1) {
            plot(layers, left, capLeft + across, bottom - 2, cap[1]);
            if (across > 0 && across < width - 1)
                plot(layers, left, capLeft + across, bottom - 3, cap[3]);
        }
        plot(layers, left, capLeft + 1, bottom - 3, daisy[3]);
    },
);

/** Pebbles: one to three stones at the frame's foot, each lit on top and
 *  dark under, in a frame half a metre square: large and pale enough to
 *  read on dark ground from the game's camera. */
export const pebbleStrip = defineStrip("pebbles", 3, 8, (layers, left) => {
    const { random } = layers;
    const stones = drawWhole(random, 1, 3);
    for (let each = 0; each < stones; each += 1) {
        const width = drawWhole(random, 3, 6);
        const tall = drawWhole(random, 2, 3);
        const x = drawWhole(random, 0, 8 - width);
        const bottom = 7 - drawWhole(random, 0, 2);
        for (let up = 0; up < tall; up += 1)
            for (let across = 0; across < width; across += 1) {
                //  Rounded: the top row's corners stay open.
                const isTop = up === tall - 1;
                if (isTop && tall > 1 && (across === 0 || across === width - 1))
                    continue;
                const tone = up === 0 ? 3 : isTop ? 5 : 4;
                plot(layers, left, x + across, bottom - up, stoneRamp[tone]);
            }
    }
});

/** Reeds: tall stalks, some with a brown head, by the water. */
export const reedStrip = defineStrip("reeds", 2, 16, (layers, left) => {
    const { random } = layers;
    const stalks = drawWhole(random, 5, 7);
    const bottom = 15;
    for (let each = 0; each < stalks; each += 1) {
        const x = 4 + random() * 8;
        const tall = drawWhole(random, 10, 15);
        const lean = (x - 8) * 0.05;
        for (let up = 0; up < tall; up += 1)
            plot(
                layers,
                left,
                Math.round(x + lean * up),
                bottom - up,
                reed[up < 3 ? 2 : up > tall - 3 ? 5 : 3],
            );
        if (random() < 0.45)
            for (let up = tall - 4; up < tall - 1; up += 1)
                plot(
                    layers,
                    left,
                    Math.round(x + lean * up),
                    bottom - up,
                    stem[0],
                );
    }
});

//  The reference's meadow, read from its build: one clump field a map,
//  over which a cell grows 3 tufts, or 5 where the field passes 0.55, 45%
//  of them tall past 0.58, a flower in a quarter of the cells and one in
//  every cell past 0.6, three on the flowered meadow but in its clearings,
//  colours in zones; shrubs at 0.05,
//  mushrooms at 0.035, reeds on 60% of the cells beside water, a tuft on
//  12% of a path's cells. One threshold, 0.55, stands for its 0.55 and
//  0.58, and 3 tall in 7 for its 45%. Scales as its kinds': tufts 0.7 to
//  1.05, a path's 0.5 to 0.7, flowers 0.75 to 1, shrubs 0.8 to 1.2, reeds
//  0.75 to 1.1. Sway as its: shrubs 0.5, tufts 1, flowers 1.1, reeds 1.4.

/** Draws each of `frames` `times` over, so a patch's frames weigh as the
 *  reference's shares do. */
const repeat = (frames: readonly number[], times: number) =>
    Array.from({ length: times }, () => frames).flat() as [number, ...number[]];

const tufts: BlockCover = {
    texture: tuftStrip,
    columns: tuftFrames.length,
    perCell: 3,
    frames: [...tuftFrame.short],
    //  5 a cell, 3 in 7 tall, a quarter of each the yellow.
    patches: {
        above: 0.55,
        perCell: 5,
        frames: [...repeat(tuftFrame.short, 4), ...repeat(tuftFrame.tall, 3)],
    },
};
const shrubs: BlockCover = {
    texture: shrubStrip,
    columns: 2,
    perCell: 0.05,
    castShadow: true,
    windWeight: 0.5,
    scale: [0.8, 1.2],
    rootDarkening: 0.25,
};
const mushrooms: BlockCover = {
    texture: mushroomStrip,
    columns: 2,
    perCell: 0.035,
    scale: [0.8, 1.2],
};
const reeds: BlockCover = {
    texture: reedStrip,
    columns: 2,
    perCell: 0.6,
    besideWater: true,
    windWeight: 1.4,
    scale: [0.75, 1.1],
};
//  Luminati's flowers take their colours by zone from palettes of red,
//  yellow, white and blue; each of ours is one colour with a few of a
//  second among them, as a drift of poppies holds a daisy or two. Frames
//  by the strip: poppy, gold, daisy, bluebell, heather. Gildhaven's
//  drifts stand a few metres across with plain grass between, so a
//  flower grows only in a clump, and a zone of 6 m keeps the red, the
//  white and the blue each in a frame, with a few poppies among the gold.
const flowerZones = {
    frames: [
        [0, 0, 0, 0, 2],
        [1, 1, 1, 0, 2],
        [2, 2, 2, 2, 1],
        [3, 3, 3, 3, 4],
    ],
    size: 6,
} as const;
const flowers: BlockCover = {
    texture: flowerStrip,
    columns: blossoms.length,
    perCell: 0.02,
    windWeight: 1.1,
    //  A tell's gust takes the heads, as the frames streaming petals show.
    strippable: true,
    scale: [0.75, 1],
    patches: { above: 0.62, perCell: 2 },
    zones: flowerZones,
};

/** Grass: tufts thick and tall in clumps, flowers with them, shrubs,
 *  mushrooms and reeds. */
export const grassCover: readonly BlockCover[] = [
    tufts,
    flowers,
    shrubs,
    mushrooms,
    reeds,
];

/** The flowered meadow: the grass's cover with three flowers a cell in
 *  its drifts, where the patch field passes 0.45, and none between. */
export const meadowCover: readonly BlockCover[] = [
    tufts,
    { ...flowers, perCell: 0, patches: { above: 0.45, perCell: 3 } },
    shrubs,
    mushrooms,
    reeds,
];

/** A path: a small pale tuft on one cell in eight. */
export const pathCover: readonly BlockCover[] = [
    {
        texture: tuftStrip,
        columns: tuftFrames.length,
        perCell: 0.12,
        frames: [...tuftFrame.path],
        scale: [0.5, 0.7],
    },
];

/** Fallow ground a farm has not cleared yet: muted and green tufts,
 *  never tall, and a mushroom here and there, with nothing in flower, so the
 *  weeds, rocks and stumps on it read. */
export const fallowCover: readonly BlockCover[] = [
    {
        texture: tuftStrip,
        columns: tuftFrames.length,
        perCell: 3,
        frames: [...tuftFrame.forestFloor, ...tuftFrame.short],
    },
    mushrooms,
];

/** Stony fallow ground: the fallow's tufts thinned to one a cell, and
 *  pebbles strewn among them, so a field of stones reads apart from a
 *  field of weeds on the same dark ground. */
export const stonyCover: readonly BlockCover[] = [
    {
        texture: tuftStrip,
        columns: tuftFrames.length,
        perCell: 1,
        frames: [...tuftFrame.forestFloor, ...tuftFrame.short],
    },
    {
        texture: pebbleStrip,
        columns: 3,
        perCell: [1, 3],
        windWeight: 0,
        scale: [0.8, 1.2],
        rootDarkening: 0.2,
    },
];

/** A grove's floor a farm keeps clear between its planted trees: a short
 *  tuft on half the cells and a mushroom here and there, so its planting
 *  spots and their saplings read over it. */
export const groveCover: readonly BlockCover[] = [
    {
        texture: tuftStrip,
        columns: tuftFrames.length,
        perCell: 0.5,
        frames: [...tuftFrame.short],
    },
    mushrooms,
];

/** The forest's floor under its trees: 2 muted tufts, never tall, a
 *  quarter of them yellow, and a shrub on more than half the cells. */
export const forestFloorCover: readonly BlockCover[] = [
    {
        texture: tuftStrip,
        columns: tuftFrames.length,
        perCell: 2,
        frames: [...tuftFrame.forestFloor],
    },
    { ...shrubs, perCell: 0.55 },
];
