import {
    cosine,
    definePixelTexture,
    measureLength,
    TextureVariation,
    type PixelPaintContext,
} from "@spawnite/engine";
import { createNoise, drawWhole, palette } from "../palette";

//  The ground's faces at 16 texels a metre: a 64-texel top repeats every
//  4 m, a 32-texel wall every 2 m, and a wall's 8-texel courses meet the
//  0.5 m steps. Painted from the frames and the recorded numbers, not from
//  the reference's source.

const {
    grass: green,
    grassDark: darkGreen,
    dirt,
    sand,
    stone,
    cliff,
    soil,
    bark,
} = palette.ramps;

/** The meadow's floor: patches of light and shade a metre across under
 *  short blades lit at their tips, each with a dark texel at its root. */
export const grassTop = definePixelTexture({
    name: "grass-top",
    width: 64,
    height: 64,
    normalScale: 0.45,
    paint: ({ size: [width, height], color, height: bump, random }) => {
        const patches = createNoise(random, 4);
        const fine = createNoise(random, 16);
        for (let y = 0; y < height; y += 1)
            for (let x = 0; x < width; x += 1) {
                const shade =
                    patches((x / width) * 4, (y / height) * 4) * 0.7 +
                    fine((x / width) * 16, (y / height) * 16) * 0.3;
                color.setPixel(
                    x,
                    y,
                    green[shade < 0.38 ? 2 : shade < 0.62 ? 3 : 4],
                );
                bump.setPixel(x, y, shade);
            }
        for (let blade = 0; blade < 420; blade += 1) {
            const x = Math.floor(random() * width);
            const root = Math.floor(random() * height);
            const tall = drawWhole(random, 2, 4);
            const lit =
                patches((x / width) * 4, (root / height) * 4) > 0.5 ? 6 : 5;
            color.setPixel(x, root + 1, green[2]);
            bump.setPixel(x, root + 1, 0);
            for (let up = 0; up < tall; up += 1) {
                const tone = up === tall - 1 ? lit : up === 0 ? 4 : 5;
                color.setPixel(x, root - up, green[tone]);
                bump.setPixel(x, root - up, 1 + up * 0.6);
            }
        }
    },
});

/** The ground past the map, under the border forest: the meadow's floor
 *  a step darker and denser, its blades shorter, so it sinks back. The
 *  reference's is 64 texels over 4 m at a normal scale of 0.35. */
export const grassDark = definePixelTexture({
    name: "grass-dark",
    width: 64,
    height: 64,
    normalScale: 0.35,
    paint: ({ size: [width, height], color, height: bump, random }) => {
        const patches = createNoise(random, 4);
        const fine = createNoise(random, 16);
        for (let y = 0; y < height; y += 1)
            for (let x = 0; x < width; x += 1) {
                const shade =
                    patches((x / width) * 4, (y / height) * 4) * 0.65 +
                    fine((x / width) * 16, (y / height) * 16) * 0.35;
                color.setPixel(
                    x,
                    y,
                    darkGreen[shade < 0.35 ? 1 : shade < 0.6 ? 2 : 3],
                );
                bump.setPixel(x, y, shade);
            }
        for (let blade = 0; blade < 520; blade += 1) {
            const x = Math.floor(random() * width);
            const root = Math.floor(random() * height);
            const tall = drawWhole(random, 1, 3);
            const lit =
                patches((x / width) * 4, (root / height) * 4) > 0.55 ? 5 : 4;
            color.setPixel(x, root + 1, darkGreen[1]);
            bump.setPixel(x, root + 1, 0);
            for (let up = 0; up < tall; up += 1) {
                const tone = up === tall - 1 ? lit : 3;
                color.setPixel(x, root - up, darkGreen[tone]);
                bump.setPixel(x, root - up, 1 + up * 0.6);
            }
        }
    },
});

/** The forest's floor under its trees: dark earth mottled in two scales,
 *  moss in its damp patches, and fallen leaves and twigs strewn over it,
 *  so the ground parted round a trunk or a boulder reads as earth. */
export const forestFloor = definePixelTexture({
    name: "forest-floor",
    width: 64,
    height: 64,
    normalScale: 0.5,
    paint: ({ size: [width, height], color, height: bump, random }) => {
        const broad = createNoise(random, 4);
        const fine = createNoise(random, 16);
        for (let y = 0; y < height; y += 1)
            for (let x = 0; x < width; x += 1) {
                const damp = broad((x / width) * 4, (y / height) * 4);
                const shade =
                    damp * 0.6 +
                    fine((x / width) * 16, (y / height) * 16) * 0.4;
                color.setPixel(
                    x,
                    y,
                    damp > 0.74
                        ? darkGreen[shade < 0.7 ? 2 : 3]
                        : dirt[shade < 0.35 ? 2 : shade < 0.6 ? 3 : 4],
                );
                bump.setPixel(x, y, shade * 0.6);
            }
        //  Each leaf two texels, lit on its upper one, in the litter's
        //  browns and a few the autumn left pale.
        const litter = [soil[4], soil[5], bark[3], dirt[5]];
        for (let leaf = 0; leaf < 300; leaf += 1) {
            const x = Math.floor(random() * width);
            const y = Math.floor(random() * height);
            const tone = drawWhole(random, 0, litter.length - 2);
            const isAcross = random() < 0.5;
            color.setPixel(x, y, litter[tone + 1]);
            color.setPixel(
                isAcross ? x + 1 : x,
                isAcross ? y : y + 1,
                litter[tone],
            );
            bump.setPixel(x, y, 1.2);
        }
        for (let twig = 0; twig < 16; twig += 1) {
            let x = Math.floor(random() * width);
            let y = Math.floor(random() * height);
            for (let step = 0; step < drawWhole(random, 3, 5); step += 1) {
                color.setPixel(x, y, bark[1]);
                bump.setPixel(x, y, 1);
                x += 1;
                y += drawWhole(random, -1, 1);
            }
        }
    },
});

/** A trodden path: sandy earth mottled in two scales, darker ruts, and
 *  pebbles lit along their tops with a cool fleck here and there. Painted
 *  from the ramp's light end, so a lit path reads well above lit grass. */
export const dirtPath = definePixelTexture({
    name: "dirt-path",
    width: 64,
    height: 64,
    normalScale: 0.6,
    paint: ({ size: [width, height], color, height: bump, random }) => {
        const broad = createNoise(random, 4);
        const fine = createNoise(random, 16);
        for (let y = 0; y < height; y += 1)
            for (let x = 0; x < width; x += 1) {
                const shade =
                    broad((x / width) * 4, (y / height) * 4) * 0.55 +
                    fine((x / width) * 16, (y / height) * 16) * 0.45;
                const tone =
                    shade < 0.3 ? 4 : shade < 0.5 ? 5 : shade < 0.7 ? 6 : 7;
                color.setPixel(
                    x,
                    y,
                    random() < 0.035
                        ? stone[drawWhole(random, 4, 5)]
                        : dirt[tone],
                );
                bump.setPixel(x, y, shade * 0.6);
            }
        for (let pebble = 0; pebble < 70; pebble += 1) {
            const left = Math.floor(random() * width);
            const top = Math.floor(random() * height);
            const wide = drawWhole(random, 1, 3);
            const deep = drawWhole(random, 1, 2);
            const ramp = random() < 0.6 ? stone : dirt;
            const tone = drawWhole(random, 5, 6);
            for (let across = 0; across < wide; across += 1) {
                for (let down = 0; down < deep; down += 1) {
                    color.setPixel(
                        left + across,
                        top + down,
                        ramp[down === 0 ? tone + 1 : tone],
                    );
                    bump.setPixel(left + across, top + down, 1.4);
                }
                color.setPixel(left + across, top + deep, dirt[3]);
                bump.setPixel(left + across, top + deep, 0);
            }
        }
    },
});

/** A beach's sand: drifts of light and shade a metre or two across, fine
 *  grain throughout, and a pale shell or a dark pebble here and there, so
 *  a beach reads as sand rather than a flat colour. */
export const beachSand = definePixelTexture({
    name: "beach-sand",
    width: 64,
    height: 64,
    normalScale: 0.4,
    paint: ({ size: [width, height], color, height: bump, random }) => {
        const broad = createNoise(random, 2);
        const fine = createNoise(random, 32);
        for (let y = 0; y < height; y += 1)
            for (let x = 0; x < width; x += 1) {
                const shade =
                    broad((x / width) * 2, (y / height) * 2) * 0.6 +
                    fine((x / width) * 32, (y / height) * 32) * 0.4;
                const grain = random();
                const tone =
                    grain < 0.06 ? 2 : shade < 0.4 ? 3 : shade < 0.68 ? 4 : 5;
                color.setPixel(x, y, sand[tone]);
                bump.setPixel(x, y, shade * 0.4 + (grain < 0.06 ? 0 : 0.2));
            }
        for (let fleck = 0; fleck < 24; fleck += 1) {
            const left = Math.floor(random() * width);
            const top = Math.floor(random() * height);
            const isShell = random() < 0.6;
            color.setPixel(
                left,
                top,
                isShell ? stone[5] : stone[drawWhole(random, 2, 3)],
            );
            bump.setPixel(left, top, 1);
        }
    },
});

/** Cobbles a third of a metre across, each its own grey or warm brown, lit along the
 *  top and dark at the bottom, set in earth with moss in the damp joints. */
export const cobblestone = definePixelTexture({
    name: "cobblestone",
    width: 64,
    height: 64,
    normalScale: 0.6,
    paint: paintCobbles,
});

function paintCobbles({
    size: [width, height],
    color,
    height: bump,
    random,
}: PixelPaintContext) {
    const across = 11;
    const down = 11;
    const cellWidth = width / across;
    const cellHeight = height / down;
    const stones = Array.from({ length: across * down }, (_, index) => ({
        x: ((index % across) + 0.2 + random() * 0.6) * cellWidth,
        y: (Math.floor(index / across) + 0.2 + random() * 0.6) * cellHeight,
        tone: drawWhole(random, 4, 5),
        //  Near half the stones warm brown, so the violet fill's shade reads
        //  lilac on the square, not blue.
        ramp: random() < 0.45 ? cliff : stone,
        warmth: (random() - 0.5) * 0.2,
    }));
    const damp = createNoise(random, 4);
    for (let y = 0; y < height; y += 1)
        for (let x = 0; x < width; x += 1) {
            let nearest = Infinity;
            let second = Infinity;
            let nearestStone = stones[0];
            const column = Math.floor(x / cellWidth);
            const row = Math.floor(y / cellHeight);
            for (let stepY = -1; stepY <= 1; stepY += 1)
                for (let stepX = -1; stepX <= 1; stepX += 1) {
                    const each =
                        stones[
                            ((row + stepY + down) % down) * across +
                                ((column + stepX + across) % across)
                        ];
                    const dx = Math.abs(each.x - x - 0.5);
                    const dy = Math.abs(each.y - y - 0.5);
                    const distance = measureLength(
                        Math.min(dx, width - dx),
                        Math.min(dy, height - dy),
                    );
                    if (distance < nearest) {
                        second = nearest;
                        nearest = distance;
                        nearestStone = each;
                    } else if (distance < second) second = distance;
                }
            const edge = second - nearest;
            if (edge < 1.1) {
                const mossy = damp((x / width) * 4, (y / height) * 4) > 0.62;
                color.setPixel(
                    x,
                    y,
                    mossy ? green[3] : dirt[random() < 0.5 ? 2 : 3],
                );
                bump.setPixel(x, y, 0);
                continue;
            }
            const above = nearestStone.y - (y + 0.5);
            const step = edge < 2 && above < 0 ? -1 : above > 1.2 ? 1 : 0;
            color.setPixel(
                x,
                y,
                palette.shade(
                    nearestStone.ramp[nearestStone.tone + step],
                    nearestStone.warmth,
                ),
            );
            bump.setPixel(x, y, Math.min(edge, 3) * 0.9);
        }
}

/** A cliff of earth and rock in 8-texel courses, the 0.5 m step, each
 *  course of blocks 5 to 12 texels long lit on top and cracked beneath. */
export const cliffFace = definePixelTexture({
    name: "cliff-face",
    width: 32,
    height: 32,
    normalScale: 0.7,
    variation: TextureVariation.Mirror,
    paint: ({ size: [width, height], color, height: bump, random }) => {
        for (let course = 0; course < height / 8; course += 1) {
            let x = Math.floor(random() * 6);
            const top = course * 8;
            while (x < width + 6) {
                const long = drawWhole(random, 5, 12);
                const tone = drawWhole(random, 3, 5);
                for (let along = 0; along < long; along += 1)
                    for (let row = 0; row < 8; row += 1) {
                        const isCrack = along === long - 1 || row === 7;
                        const lit = row === 0 && !isCrack;
                        const speck = random() < 0.08 ? -1 : 0;
                        const shade = isCrack
                            ? 1
                            : lit
                              ? tone + 1
                              : row >= 5
                                ? tone - 1 + speck
                                : tone + speck;
                        color.setPixel(x + along, top + row, cliff[shade]);
                        bump.setPixel(
                            x + along,
                            top + row,
                            isCrack ? 0 : 2 - row * 0.15,
                        );
                    }
                x += long;
            }
        }
    },
});

/** The top metre of a face under grass: blades hang from the top row 5 to
 *  12 texels in clumps, lit at the top and tipped light, over a dark band
 *  of roots and the cliff's earth below. */
export const grassLip = definePixelTexture({
    name: "grass-lip",
    width: 32,
    height: 16,
    normalScale: 0.5,
    variation: TextureVariation.Mirror,
    paint: ({ size: [width, height], color, height: bump, random }) => {
        const clumps = createNoise(random, 8);
        for (let x = 0; x < width; x += 1) {
            const hang = Math.round(
                5 + clumps((x / width) * 8, 0.5) * 6 + (random() < 0.2 ? 2 : 0),
            );
            for (let y = 0; y < height; y += 1) {
                if (y < hang) {
                    const tone =
                        y === 0
                            ? 7
                            : y === hang - 1
                              ? 6
                              : y < 3
                                ? 5
                                : 4 - (y > hang - 4 ? 1 : 0);
                    color.setPixel(x, y, green[tone]);
                    bump.setPixel(x, y, 2 - y * 0.1);
                } else {
                    const below = y - hang;
                    color.setPixel(
                        x,
                        y,
                        below < 2 ? cliff[1] : cliff[random() < 0.15 ? 2 : 3],
                    );
                    bump.setPixel(x, y, below < 2 ? 0 : 0.6);
                }
            }
        }
    },
});

/** Ploughed farmland: a ridge and a furrow every half metre along x,
 *  wobbling a little, with small green crop marks along the ridges and a
 *  gap here and there where a seed failed. No crop stands on it as an
 *  object, as the reference's field draws none. */
export const farmland = definePixelTexture({
    name: "farmland",
    width: 64,
    height: 64,
    normalScale: 0.7,
    //  Turned or mirrored cell by cell, the rows would cross each other.
    variation: TextureVariation.None,
    paint: ({ size: [width, height], color, height: bump, random }) => {
        const { soil } = palette.ramps;
        const wobble = createNoise(random, 8);
        const damp = createNoise(random, 4);
        for (let y = 0; y < height; y += 1)
            for (let x = 0; x < width; x += 1) {
                const bend =
                    (wobble((x / width) * 8, (y / height) * 8) - 0.5) * 2;
                const phase = (y + bend + 8) % 8;
                const ridge = cosine((phase / 8) * Math.PI * 2);
                const wet = damp((x / width) * 4, (y / height) * 4) < 0.35;
                const tone = 1 + Math.round((ridge + 1) * 1.6) + (wet ? 0 : 1);
                color.setPixel(
                    x,
                    y,
                    soil[Math.min(random() < 0.07 ? tone + 1 : tone, 6)],
                );
                bump.setPixel(x, y, ridge + 1);
            }
        //  A sprout every six texels along each ridge's crest, three
        //  texels across and up to three tall, lit on its top, with a gap
        //  here and there where a seed failed.
        for (let row = 0; row < height / 8; row += 1)
            for (let x = 2; x < width; x += 6) {
                if (random() < 0.15) continue;
                const along = x + drawWhole(random, -1, 1);
                const bend =
                    (wobble((along / width) * 8, ((row * 8) / height) * 8) -
                        0.5) *
                    2;
                const y =
                    (((row * 8 - Math.round(bend) - 1) % height) + height) %
                    height;
                const at = (dx: number, dy: number, tone: number) => {
                    const px = (along + dx + width) % width;
                    const py = (y + dy + height) % height;
                    color.setPixel(px, py, green[tone]);
                    bump.setPixel(px, py, 2.4);
                };
                const tall = drawWhole(random, 2, 3);
                for (let up = 0; up < tall; up += 1)
                    at(0, -up, up === tall - 1 ? 6 : 3 + up);
                at(-1, 0, 3);
                at(1, 0, 3);
                at(-1, -1, 5);
                at(1, -1, random() < 0.5 ? 5 : 4);
            }
    },
});
