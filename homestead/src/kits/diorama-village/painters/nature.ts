import {
    cosine,
    definePixelTexture,
    measureLength,
    sine,
    TextureVariation,
    type PixelPaintContext,
} from "@spawnite/engine";
import { createNoise, drawWhole, palette } from "../palette";
import { drawOutlined } from "./tools";

//  Stone, bark, leaves and flowers at 16 texels a metre, from the
//  reference's ramps; every layout is our own.

const { boulder, moss, crateWood, leaves, iron } = palette.ramps;

/** Rough grey stone two metres a repeat: soft blotches of the ramp, a few
 *  dark cracks with a lit lip above each, and pale lichen flecks. */
export const boulderStone = definePixelTexture({
    name: "boulder",
    width: 32,
    height: 32,
    normalScale: 0.6,
    variation: TextureVariation.Mirror,
    paint: ({ size: [width, height], color, height: bump, random }) => {
        const noise = createNoise(random, 8);
        for (let y = 0; y < height; y += 1)
            for (let x = 0; x < width; x += 1) {
                const value = noise(x / 4, y / 4);
                const tone = 2 + Math.min(3, Math.floor(value * 4));
                color.setPixel(x, y, boulder[tone]);
                bump.setPixel(x, y, value * 2);
            }
        for (let crack = 0; crack < 5; crack += 1) {
            let x = drawWhole(random, 0, width - 1);
            let y = drawWhole(random, 0, height - 1);
            for (let step = 0; step < drawWhole(random, 4, 9); step += 1) {
                color.setPixel(x, y, boulder[0]);
                color.setPixel(x, y - 1, boulder[6]);
                bump.setPixel(x, y, 0);
                x += 1;
                y += drawWhole(random, -1, 1);
            }
        }
        for (let fleck = 0; fleck < 10; fleck += 1)
            color.setPixel(
                drawWhole(random, 0, width - 1),
                drawWhole(random, 0, height - 1),
                palette.ramps.cream[2],
            );
    },
});

/** The same stone under a mat of moss, for a rock's upward faces: moss in
 *  soft patches where the noise is high, stone showing between. */
export const boulderMoss = definePixelTexture({
    name: "boulder-moss",
    width: 32,
    height: 32,
    normalScale: 0.6,
    variation: TextureVariation.Mirror,
    paint: ({ size: [width, height], color, height: bump, random }) => {
        const noise = createNoise(random, 8);
        const patches = createNoise(random, 4);
        for (let y = 0; y < height; y += 1)
            for (let x = 0; x < width; x += 1) {
                const value = noise(x / 4, y / 4);
                const isMoss = patches(x / 8, y / 8) > 0.38;
                color.setPixel(
                    x,
                    y,
                    isMoss
                        ? moss[2 + Math.min(4, Math.floor(value * 5))]
                        : boulder[2 + Math.min(3, Math.floor(value * 4))],
                );
                bump.setPixel(x, y, isMoss ? 1.5 + value : value * 2);
            }
    },
});

/** A boulder's inside, where a pickaxe split it: pale fresh stone in
 *  soft blotches, a few fine dark cracks and cream grit, with no moss. */
export const splitStone = definePixelTexture({
    name: "split-stone",
    width: 32,
    height: 32,
    normalScale: 0.5,
    variation: TextureVariation.Mirror,
    paint: ({ size: [width, height], color, height: bump, random }) => {
        const { stone, cream } = palette.ramps;
        const noise = createNoise(random, 8);
        for (let y = 0; y < height; y += 1)
            for (let x = 0; x < width; x += 1) {
                const value = noise(x / 4, y / 4);
                color.setPixel(x, y, value < 0.4 ? stone[4] : stone[5]);
                bump.setPixel(x, y, value);
            }
        for (let crack = 0; crack < 3; crack += 1) {
            let x = drawWhole(random, 0, width - 1);
            let y = drawWhole(random, 0, height - 1);
            for (let step = 0; step < drawWhole(random, 3, 6); step += 1) {
                color.setPixel(x, y, stone[2]);
                bump.setPixel(x, y, 0);
                x += 1;
                y += drawWhole(random, -1, 1);
            }
        }
        for (let fleck = 0; fleck < 14; fleck += 1)
            color.setPixel(
                drawWhole(random, 0, width - 1),
                drawWhole(random, 0, height - 1),
                cream[drawWhole(random, 2, 3)],
            );
    },
});

//  Stardew Valley's and Sun Haven's ore nodes are a stone shot with
//  bright metal, and Minecraft's copper ore block shows its metal in
//  broad patches, so a seam reads from afar through the view's depth
//  blur, where thin veins smear away: here the boulder's stone with a
//  third of its face in copper patches, lit at their middles, glinting.
/** An ore seam's stone: blotched grey rock with broad copper patches,
 *  rust at their rims, orange within and gold at their middles, and
 *  gold glints. */
export const oreStone = definePixelTexture({
    name: "ore-stone",
    width: 32,
    height: 32,
    normalScale: 0.6,
    variation: TextureVariation.Mirror,
    paint: ({ size: [width, height], color, height: bump, random }) => {
        const { gold, poppy } = palette.ramps;
        const noise = createNoise(random, 8);
        const patches = createNoise(random, 4);
        for (let y = 0; y < height; y += 1)
            for (let x = 0; x < width; x += 1) {
                const value = noise(x / 4, y / 4);
                const patch = patches(x / 6, y / 6);
                const tone =
                    patch > 0.72
                        ? gold[2]
                        : patch > 0.65
                          ? poppy[3]
                          : patch > 0.58
                            ? gold[1]
                            : boulder[1 + Math.min(3, Math.floor(value * 4))];
                color.setPixel(x, y, tone);
                bump.setPixel(x, y, patch > 0.58 ? 2 + value : value * 2);
            }
        for (let glint = 0; glint < 12; glint += 1)
            color.setPixel(
                drawWhole(random, 0, width - 1),
                drawWhole(random, 0, height - 1),
                gold[3],
            );
    },
});

/** The reference's five flowers, each a petal, a shade and a centre. */
//  A mountain's rock, as Sea of Stars' and Eastward's cliffs paint it:
//  bedded strata a hand to a forearm thick, each a tone of its own, split
//  by dark joints and lit along its top, with moss on the ledges the beds
//  leave. Four metres a repeat, so a long face shows no seam at a cell.
/** A mountain face: strata in beds 4 to 14 texels thick, warm sandstone
 *  and grey stone in turn, their bedding lines wavering a texel, a few
 *  short dark joints with a lit edge, and moss caught on a bed's top. */
export const mountainRock = definePixelTexture({
    name: "mountain-rock",
    width: 64,
    height: 64,
    normalScale: 0.8,
    variation: TextureVariation.Mirror,
    paint: ({ size: [width, height], color, height: bump, random }) => {
        const { stone, cliff } = palette.ramps;
        const waver = createNoise(random, 8);
        const grain = createNoise(random, 16);
        const tops: number[] = [];
        for (let top = 0; top < height; top += drawWhole(random, 4, 14))
            tops.push(top);
        //  Each bed a ramp and a tone: the warm beds a step lighter, so the
        //  face reads as layered rock and not as a wall's courses.
        const beds = tops.map(() =>
            random() < 0.45
                ? { ramp: cliff, tone: drawWhole(random, 3, 4) }
                : { ramp: stone, tone: drawWhole(random, 3, 4) },
        );
        for (let x = 0; x < width; x += 1) {
            const shifted = tops.map((top, bed) =>
                bed === 0
                    ? 0
                    : top + Math.round(waver((x / width) * 8, bed) * 2 - 1),
            );
            for (let y = 0; y < height; y += 1) {
                let bed = 0;
                while (bed + 1 < shifted.length && y >= shifted[bed + 1])
                    bed += 1;
                const { ramp, tone } = beds[bed];
                const row = y - shifted[bed];
                const bottom = (shifted[bed + 1] ?? height) - 1;
                const blotch = grain(x / 3, y / 3);
                const shade =
                    y === bottom
                        ? 1
                        : row === 0
                          ? tone + 1
                          : blotch < 0.25
                            ? tone - 1
                            : blotch > 0.8
                              ? tone + 1
                              : tone;
                color.setPixel(x, y, ramp[shade]);
                bump.setPixel(x, y, y === bottom ? 0 : 1.6 + blotch * 0.6);
            }
        }
        tops.forEach((top, bed) => {
            const bottom = (tops[bed + 1] ?? height) - 1;
            const { ramp, tone } = beds[bed];
            //  Joints only in thicker beds, and only part way down.
            if (bottom - top > 6 && random() < 0.6)
                for (
                    let x = drawWhole(random, 0, 15);
                    x < width;
                    x += drawWhole(random, 14, 30)
                ) {
                    const length = drawWhole(random, 2, bottom - top - 1);
                    for (let y = top + 1; y < top + 1 + length; y += 1) {
                        color.setPixel(x, y, ramp[1]);
                        color.setPixel(x - 1, y, ramp[tone + 1]);
                        bump.setPixel(x, y, 0);
                    }
                }
            //  Moss on the ledge the bed above leaves, in short runs.
            for (let x = 0; x < width; x += 1) {
                if (random() > 0.06) continue;
                const run = drawWhole(random, 2, 7);
                for (let along = 0; along < run; along += 1) {
                    color.setPixel(
                        x + along,
                        top,
                        moss[drawWhole(random, 2, 4)],
                    );
                    if (random() < 0.4)
                        color.setPixel(x + along, top + 1, moss[2]);
                    bump.setPixel(x + along, top, 2.2);
                }
                x += run;
            }
        });
    },
});

/** A mountain's top: the rock's stone in soft blotches, broken by small
 *  mats of moss and a few pale lichen flecks, each metre turned and
 *  mirrored as the grass is, so a long flat of rock shows no repeat. */
export const mountainRockTop = definePixelTexture({
    name: "mountain-rock-top",
    width: 32,
    height: 32,
    normalScale: 0.6,
    variation: TextureVariation.TurnAndMirror,
    paint: ({ size: [width, height], color, height: bump, random }) => {
        const { stone, cream } = palette.ramps;
        const noise = createNoise(random, 8);
        const patches = createNoise(random, 8);
        for (let y = 0; y < height; y += 1)
            for (let x = 0; x < width; x += 1) {
                const value = noise((x / width) * 8, (y / height) * 8);
                const isMoss =
                    patches((x / width) * 8, (y / height) * 8) > 0.58;
                color.setPixel(
                    x,
                    y,
                    isMoss
                        ? moss[1 + Math.min(3, Math.floor(value * 4))]
                        : stone[2 + Math.min(2, Math.floor(value * 3))],
                );
                bump.setPixel(x, y, isMoss ? 1.6 + value : value * 2);
            }
        for (let fleck = 0; fleck < 8; fleck += 1)
            color.setPixel(
                drawWhole(random, 0, width - 1),
                drawWhole(random, 0, height - 1),
                cream[1],
            );
    },
});

/** The top metre of a mountain face: moss hanging over the edge 1 to 6
 *  texels in clumps, dark beneath, over the face's top bed. */
export const mountainRockLip = definePixelTexture({
    name: "mountain-rock-lip",
    width: 32,
    height: 16,
    normalScale: 0.6,
    variation: TextureVariation.Mirror,
    paint: ({ size: [width, height], color, height: bump, random }) => {
        const { stone } = palette.ramps;
        const clumps = createNoise(random, 8);
        for (let x = 0; x < width; x += 1) {
            const hang = Math.round(1 + clumps((x / width) * 8, 0.5) * 5);
            for (let y = 0; y < height; y += 1) {
                if (y < hang) {
                    color.setPixel(
                        x,
                        y,
                        moss[y === 0 ? 4 : y === hang - 1 ? 1 : 3],
                    );
                    bump.setPixel(x, y, 2.2 - y * 0.1);
                } else {
                    const below = y - hang;
                    color.setPixel(
                        x,
                        y,
                        stone[below === 0 ? 1 : below === 1 ? 4 : 3],
                    );
                    bump.setPixel(x, y, below === 0 ? 0 : 1.6);
                }
            }
        }
    },
});

const flowerColors = [
    ["#e8504a", "#8c2330", "#f7d06a"],
    ["#f7dc5a", "#c98f24", "#fff4b0"],
    ["#f4f1e4", "#b9bccb", "#f2cf52"],
    ["#f5a9c2", "#c9607f", "#fff0c8"],
    ["#b98ad6", "#6b3f8c", "#f5e2a0"],
].map((colors) => colors.map((hex) => parseInt(hex.slice(1), 16)));

/** A flower box's face, a metre square: a planter of boards in its lower
 *  seven rows, and leaves and flowers over it, cut out against the sky. */
export const flowerBoxFace = definePixelTexture({
    name: "flower-box",
    width: 16,
    height: 16,
    normalScale: 0.7,
    variation: TextureVariation.None,
    paint: ({ size: [width, height], color, alpha, height: bump, random }) => {
        //  y = 0 is the top row: the planter fills the rows from 9 down.
        const planterTop = height - 7;
        for (let y = 0; y < height; y += 1)
            for (let x = 0; x < width; x += 1) {
                const isPlanter = y >= planterTop;
                alpha.setPixel(x, y, isPlanter ? 1 : 0);
                if (!isPlanter) continue;
                const isSeam = (y - planterTop) % 3 === 2;
                color.setPixel(
                    x,
                    y,
                    y === planterTop
                        ? crateWood[5]
                        : isSeam
                          ? crateWood[1]
                          : crateWood[3],
                );
                bump.setPixel(x, y, isSeam ? 0 : 1);
                if ((x === 1 || x === width - 2) && y === planterTop + 1)
                    color.setPixel(x, y, iron[3]);
            }
        //  Leaves in mounds along the box's top, then flowers on them.
        for (let x = 0; x < width; x += 1) {
            const top = planterTop - drawWhole(random, 2, 5);
            for (let y = top; y < planterTop; y += 1) {
                alpha.setPixel(x, y, 1);
                color.setPixel(
                    x,
                    y,
                    leaves[y === top ? 5 : drawWhole(random, 2, 4)],
                );
                bump.setPixel(x, y, 1);
            }
        }
        for (let flower = 0; flower < 5; flower += 1) {
            const [petal, shade, centre] = flowerColors[flower % 5];
            const cx = 1 + flower * 3 + drawWhole(random, 0, 1);
            const cy = drawWhole(random, planterTop - 6, planterTop - 4);
            for (const [dx, dy, tone] of [
                [0, -1, petal],
                [-1, 0, petal],
                [1, 0, shade],
                [0, 1, shade],
                [0, 0, centre],
            ] as const) {
                alpha.setPixel(cx + dx, cy + dy, 1);
                color.setPixel(cx + dx, cy + dy, tone);
                bump.setPixel(cx + dx, cy + dy, 2);
            }
        }
    },
});

/** Tilled soil two metres a repeat: a ridge and a furrow every half metre
 *  across the rows, wobbling a little, with clods on the ridges. */
export const tilledSoil = definePixelTexture({
    name: "tilled-soil",
    width: 32,
    height: 32,
    normalScale: 0.6,
    variation: TextureVariation.Mirror,
    paint: ({ size: [width, height], color, height: bump, random }) => {
        const { soil } = palette.ramps;
        const wobble = createNoise(random, 8);
        for (let y = 0; y < height; y += 1)
            for (let x = 0; x < width; x += 1) {
                const phase = (y + (wobble(x / 4, y / 8) - 0.5) * 2.4 + 8) % 8;
                const ridge = cosine((phase / 8) * Math.PI * 2);
                const tone = 2 + Math.round((ridge + 1) * 2);
                color.setPixel(x, y, soil[random() < 0.08 ? tone + 1 : tone]);
                bump.setPixel(x, y, ridge + 1);
            }
    },
});

//  Stardew Valley's untilled ground is its grass and dirt, and a hoe
//  turns it into its tilled tile; a field left fallow is flat soil gone
//  over to grass and weeds, with no furrows.
/** Fallow ground two metres a repeat: packed soil with tufts of grass and
 *  clover over it, no ridges, the ground a hoe turns into tilled soil. */
export const fallowSoil = definePixelTexture({
    name: "fallow-soil",
    width: 32,
    height: 32,
    normalScale: 0.5,
    variation: TextureVariation.Mirror,
    paint: ({ size: [width, height], color, height: bump, random }) => {
        const { soil, grass } = palette.ramps;
        const patches = createNoise(random, 6);
        for (let y = 0; y < height; y += 1)
            for (let x = 0; x < width; x += 1) {
                const green = patches(x / 5, y / 5);
                const isGrass = green > 0.45 || random() < 0.12;
                const tone = isGrass
                    ? grass[green > 0.7 ? 4 : random() < 0.3 ? 2 : 3]
                    : soil[random() < 0.2 ? 3 : 4];
                color.setPixel(x, y, tone);
                bump.setPixel(x, y, isGrass ? 0.4 + random() * 0.6 : 0.2);
            }
    },
});

type DrawPlantCard = (
    set: (x: number, y: number, tone: number) => void,
    random: () => number,
) => void;

/** What `paintPlantCard` takes: the card's name, its texels across and
 *  what it draws. */
interface PlantCardOptions {
    name: string;
    texels: number;
    draw: DrawPlantCard;
}

function paintPlantCard({ name, texels, draw }: PlantCardOptions) {
    return definePixelTexture({
        name,
        width: texels,
        height: texels,
        normalScale: 0.5,
        variation: TextureVariation.None,
        paint: ({
            size: [width, height],
            color,
            alpha,
            height: bump,
            random,
        }) => {
            for (let y = 0; y < height; y += 1)
                for (let x = 0; x < width; x += 1) alpha.setPixel(x, y, 0);
            draw((x, y, tone) => {
                if (x < 0 || y < 0 || x >= width || y >= height) return;
                alpha.setPixel(x, y, 1);
                color.setPixel(x, y, tone);
                bump.setPixel(x, y, 1);
            }, random);
        },
    });
}

/** Paints a plant card a metre square: transparent but for what `draw`
 *  sets, its root on the bottom row. */
export function definePlantCard(name: string, draw: DrawPlantCard) {
    return paintPlantCard({ name, texels: 16, draw });
}

//  The drawn cast stands about 110 texels over 1.8 m, some four times the
//  kit's 16 a metre, so a 16 by 16 card held beside a character, such as
//  a harvest's good, reads as a coarse icon at the farm's closer camera.
/** A plant card of 32 by 32 texels, for a good drawn at about half a
 *  metre beside the cast, near its texel scale. */
export function defineFinePlantCard(name: string, draw: DrawPlantCard) {
    return paintPlantCard({ name, texels: 32, draw });
}

/** A clump of the five flowers on their stems, for a flower bed. */
export const flowerClump = definePlantCard("flower-clump", (set, random) => {
    const { leaves } = palette.ramps;
    for (let stem = 0; stem < 6; stem += 1) {
        const x = 2 + stem * 2 + drawWhole(random, 0, 1);
        const top = drawWhole(random, 4, 9);
        for (let y = top; y < 16; y += 1) set(x, y, leaves[y > 12 ? 2 : 3]);
        if (stem % 2 === 0) set(x + 1, 12, leaves[4]);
        const [petal, shade, centre] = flowerColors[drawWhole(random, 0, 4)];
        for (const [dx, dy, tone] of [
            [0, -1, petal],
            [-1, 0, petal],
            [1, 0, shade],
            [0, 1, shade],
            [0, 0, centre],
        ] as const)
            set(x + dx, top - 1 + dy, tone);
    }
});

/** Rows of young shoots, two or three leaves each. */
export const sprout = definePlantCard("sprout", (set, random) => {
    const { leaves } = palette.ramps;
    for (const x of [4, 8, 12]) {
        const top = drawWhole(random, 9, 11);
        for (let y = top; y < 16; y += 1) set(x, y, leaves[3]);
        set(x - 1, top + 1, leaves[4]);
        set(x + 1, top, leaves[5]);
    }
});

/** A cabbage's round head in its outer leaves. */
export const cabbage = definePlantCard("cabbage", (set) => {
    const { leaves } = palette.ramps;
    for (let y = 6; y < 16; y += 1)
        for (let x = 2; x < 14; x += 1) {
            const dx = x - 7.5;
            const dy = y - 11;
            const reach = dx * dx + dy * dy * 1.6;
            if (reach > 34) continue;
            set(x, y, leaves[reach < 10 ? 5 : reach < 22 ? 4 : 2]);
        }
});

/** Ripe wheat: stalks a metre high with their heads bent over. */
export const wheat = definePlantCard("wheat", (set, random) => {
    const yellow = palette.ramps.thatch;
    for (let stalk = 0; stalk < 7; stalk += 1) {
        const x = 1 + stalk * 2 + drawWhole(random, 0, 1);
        const top = drawWhole(random, 1, 3);
        for (let y = top + 3; y < 16; y += 1) set(x, y, yellow[y > 12 ? 2 : 3]);
        for (let y = top; y < top + 3; y += 1)
            set(x + (y === top ? 1 : 0), y, yellow[5]);
    }
});

/** Dark bark two metres a repeat round and up: ridges running up the
 *  trunk, lit on one edge, with knots here and there. */
export const bark = definePixelTexture({
    name: "bark",
    width: 16,
    height: 32,
    normalScale: 0.7,
    variation: TextureVariation.Mirror,
    paint: ({ size: [width, height], color, height: bump, random }) => {
        const ramp = palette.ramps.bark;
        const offsets = Array.from({ length: width }, () =>
            drawWhole(random, 0, 7),
        );
        for (let y = 0; y < height; y += 1)
            for (let x = 0; x < width; x += 1) {
                const ridge = (x + Math.floor((y + offsets[x]) / 8)) % 4;
                color.setPixel(
                    x,
                    y,
                    ramp[ridge === 0 ? 1 : ridge === 1 ? 4 : 3],
                );
                bump.setPixel(x, y, ridge === 0 ? 0 : 1.5);
            }
        for (let knot = 0; knot < 3; knot += 1) {
            const x = drawWhole(random, 1, width - 2);
            const y = drawWhole(random, 1, height - 2);
            color.setPixel(x, y, ramp[0]);
            color.setPixel(x + 1, y, ramp[2]);
        }
    },
});

/** A birch's pale bark, a metre round and two up: white with short dark
 *  marks across it and a scar or two. */
export const birchBark = definePixelTexture({
    name: "birch-bark",
    width: 16,
    height: 32,
    normalScale: 0.6,
    variation: TextureVariation.None,
    paint: ({ size: [width, height], color, height: bump, random }) => {
        const ramp = palette.ramps.birch;
        for (let y = 0; y < height; y += 1)
            for (let x = 0; x < width; x += 1) {
                color.setPixel(x, y, ramp[drawWhole(random, 4, 5)]);
                bump.setPixel(x, y, 1);
            }
        for (let mark = 0; mark < 16; mark += 1) {
            const x = drawWhole(random, 0, width - 1);
            const y = drawWhole(random, 0, height - 1);
            for (let step = 0; step < drawWhole(random, 2, 6); step += 1) {
                color.setPixel(x + step, y, palette.ramps.iron[2]);
                bump.setPixel(x + step, y, 0);
            }
        }
    },
});

/** A leaf card 2.5 m square, 40 texels across: one ragged mass of small leaf tufts,
 *  each lit along its top and shaded under it, with a few holes through
 *  it. The card carries no light of its own across it: `LeafCards` lights
 *  each card by its crown's centre, so a crown shades as one mass. */
function paintLeafCard(ramp: readonly number[]) {
    return ({
        size: [width, height],
        color,
        alpha,
        height: bump,
        random,
    }: PixelPaintContext) => {
        for (let y = 0; y < height; y += 1)
            for (let x = 0; x < width; x += 1) alpha.setPixel(x, y, 0);
        const middle = width / 2;
        //  Packed toward the middle, so the mass thins to a ragged edge.
        const tufts = Array.from({ length: drawWhole(random, 50, 58) }, () => {
            const angle = random() * Math.PI * 2;
            const out = Math.sqrt(random()) * (middle - 5.5);
            return {
                x: middle + cosine(angle) * out,
                y: middle + sine(angle) * out * 0.9,
                radius: 2 + random() * 1.6,
                tone: random() < 0.55 ? 3 : 2,
            };
        }).sort((first, second) => first.y - second.y);
        //  The lower tufts lie over the upper ones' feet, as leaves hang.
        for (const tuft of tufts)
            for (
                let y = Math.floor(tuft.y - tuft.radius);
                y <= tuft.y + tuft.radius;
                y += 1
            )
                for (
                    let x = Math.floor(tuft.x - tuft.radius);
                    x <= tuft.x + tuft.radius;
                    x += 1
                ) {
                    if (x < 0 || y < 0 || x >= width || y >= height) continue;
                    const dx = x + 0.5 - tuft.x;
                    const dy = y + 0.5 - tuft.y;
                    if (measureLength(dx, dy) > tuft.radius) continue;
                    const lift =
                        dy < -0.4 * tuft.radius
                            ? 1
                            : dy > 0.35 * tuft.radius
                              ? -1
                              : 0;
                    const fleck = random() < 0.07 ? 1 : 0;
                    alpha.setPixel(x, y, 1);
                    color.setPixel(
                        x,
                        y,
                        ramp[
                            Math.max(1, Math.min(4, tuft.tone + lift + fleck))
                        ],
                    );
                    bump.setPixel(x, y, 1);
                }
        //  Single leaves past the edge, so it breaks into texels.
        for (let leaf = 0; leaf < 20; leaf += 1) {
            const angle = random() * Math.PI * 2;
            const out = middle - 3.5 + random() * 1.5;
            const x = Math.round(middle + cosine(angle) * out);
            const y = Math.round(middle + sine(angle) * out * 0.9);
            alpha.setPixel(x, y, 1);
            color.setPixel(x, y, ramp[drawWhole(random, 2, 3)]);
            bump.setPixel(x, y, 1);
        }
        //  A few holes the light shows through.
        for (let hole = 0; hole < 3; hole += 1) {
            const x = Math.round(middle + (random() - 0.5) * 18);
            const y = Math.round(middle + (random() - 0.5) * 15);
            alpha.setPixel(x, y, 0);
            if (random() < 0.5) alpha.setPixel(x + 1, y, 0);
        }
    };
}

/** Green leaf cards. */
export const leafCard = definePixelTexture({
    name: "leaves",
    width: 40,
    height: 40,
    normalScale: 0.8,
    variation: TextureVariation.None,
    paint: paintLeafCard(palette.ramps.leaves),
});

/** Autumn leaf cards. */
export const autumnLeafCard = definePixelTexture({
    name: "leaves-autumn",
    width: 40,
    height: 40,
    normalScale: 0.8,
    variation: TextureVariation.None,
    paint: paintLeafCard(palette.ramps.leavesAutumn),
});

/** Blossom leaf cards, pink to white. */
export const blossomLeafCard = definePixelTexture({
    name: "leaves-blossom",
    width: 40,
    height: 40,
    normalScale: 0.8,
    variation: TextureVariation.None,
    paint: paintLeafCard(palette.ramps.leavesBlossom),
});

/** A pine's needles two metres a repeat: four bands of drooping fronds,
 *  dark at their roots and lit at their tips, cut out between them. */
export const pineNeedles = definePixelTexture({
    name: "pine-needles",
    width: 32,
    height: 32,
    normalScale: 0.8,
    variation: TextureVariation.None,
    paint: ({ size: [width, height], color, alpha, height: bump, random }) => {
        const ramp = palette.ramps.pine;
        for (let band = 0; band < 4; band += 1)
            for (let x = 0; x < width; x += 1) {
                //  Each frond hangs a few texels further than its neighbour.
                const hang =
                    5 + Math.round(Math.abs(sine((x + band * 3) * 0.7)) * 3);
                for (let row = 0; row < 8; row += 1) {
                    const y = band * 8 + row;
                    const isNeedle = row < hang;
                    alpha.setPixel(x, y, isNeedle ? 1 : 0);
                    if (!isNeedle) continue;
                    const tone = Math.min(
                        ramp.length - 2,
                        2 + Math.round(((hang - row) / hang) * 5),
                    );
                    color.setPixel(
                        x,
                        y,
                        ramp[random() < 0.08 ? tone - 1 : tone],
                    );
                    bump.setPixel(x, y, (hang - row) / 4);
                }
            }
    },
});

/** Fallen leaves two metres square from `ramp`: small marks `length`
 *  texels long scattered round the middle, cut out against the ground. */
function paintLitter(ramp: readonly number[], length: number) {
    return ({
        size: [width, height],
        color,
        alpha,
        height: bump,
        random,
    }: PixelPaintContext) => {
        for (let y = 0; y < height; y += 1)
            for (let x = 0; x < width; x += 1) alpha.setPixel(x, y, 0);
        for (let leaf = 0; leaf < 70; leaf += 1) {
            const angle = random() * Math.PI * 2;
            const reach = Math.sqrt(random()) * 14;
            const x = Math.round(width / 2 + cosine(angle) * reach);
            const y = Math.round(height / 2 + sine(angle) * reach);
            const tone = drawWhole(random, 1, ramp.length - 1 - length);
            for (let step = 0; step < length; step += 1) {
                alpha.setPixel(x + step, y, 1);
                color.setPixel(x + step, y, ramp[tone + step]);
                bump.setPixel(x + step, y, 1);
            }
        }
    };
}

/** Fallen autumn leaves. */
export const leafLitter = definePixelTexture({
    name: "leaf-litter",
    width: 32,
    height: 32,
    normalScale: 0.4,
    variation: TextureVariation.None,
    paint: paintLitter(palette.ramps.leavesAutumn, 2),
});

/** Fallen green leaves, under a green tree asked for them. */
export const greenLeafLitter = definePixelTexture({
    name: "green-leaf-litter",
    width: 32,
    height: 32,
    normalScale: 0.4,
    variation: TextureVariation.None,
    paint: paintLitter(palette.ramps.leaves, 2),
});

/** Fallen needles under a pine: longer, darker marks. */
export const needleLitter = definePixelTexture({
    name: "needle-litter",
    width: 32,
    height: 32,
    normalScale: 0.4,
    variation: TextureVariation.None,
    paint: paintLitter(palette.ramps.pine, 3),
});

/** Loose straw a metre a repeat: stalks lying mostly across, gold lit on
 *  top and brown in the gaps, for a haystack's layers. */
export const straw = definePixelTexture({
    name: "straw",
    width: 16,
    height: 16,
    normalScale: 0.8,
    variation: TextureVariation.None,
    paint: ({ size: [width, height], color, height: bump, random }) => {
        const { thatch } = palette.ramps;
        for (let y = 0; y < height; y += 1)
            for (let x = 0; x < width; x += 1) {
                color.setPixel(x, y, thatch[3]);
                bump.setPixel(x, y, 0);
            }
        //  Stalks two to five texels long, each a texel lit on its top.
        for (let stalk = 0; stalk < 70; stalk += 1) {
            const x = Math.floor(random() * width);
            const y = Math.floor(random() * height);
            const length = drawWhole(random, 2, 5);
            const slant = random() < 0.3 ? (random() < 0.5 ? -1 : 1) : 0;
            const tone = y % 4 === 0 ? 5 : random() < 0.6 ? 4 : 2;
            for (let along = 0; along < length; along += 1) {
                const px = (x + along) % width;
                const py =
                    (y + Math.round((along * slant) / 2) + height) % height;
                color.setPixel(px, py, thatch[tone]);
                bump.setPixel(px, py, 1 + tone * 0.2);
            }
        }
    },
});

//  Stardew Valley paints a sprout of its own for a tree's first stage, as
//  the oak scaled to its first share reads as a stick from the default
//  zoom.
/** A tree's sprout: a stem with two seed leaves and a bud between them,
 *  lit on the left, in a dark outline. */
export const sproutCard = definePlantCard("sprout", (set) => {
    const { leaves } = palette.ramps;
    const texels = new Map<number, number>();
    const put = (x: number, y: number, tone: number) =>
        texels.set(y * 16 + x, tone);
    for (let y = 7; y < 16; y += 1) put(8, y, leaves[y > 12 ? 2 : 3]);
    //  The seed leaves, an oval each side of the stem's top.
    for (const [middleX, middleY, isLit] of [
        [4.5, 6.5, true],
        [11.5, 5.5, false],
    ] as const)
        for (let y = 3; y < 10; y += 1)
            for (let x = 1; x < 16; x += 1) {
                const dx = (x - middleX) / 3.2;
                const dy = (y - middleY) / 2;
                const reach = dx * dx + dy * dy;
                if (reach > 1) continue;
                put(x, y, leaves[isLit ? (dy < 0 ? 5 : 4) : dy < 0 ? 4 : 3]);
            }
    put(8, 6, leaves[4]);
    put(8, 5, leaves[5]);
    drawOutlined(set, texels, leaves[0]);
});

/** What a fruit card paints: each fruit's ramp, and its shape's half
 *  widths down its rows from the top. */
interface FruitCardOptions {
    ramp: readonly number[];
    rows: readonly number[];
}

/** Two fruits and a third behind them hanging from a twig with a leaf,
 *  each lit at its upper left, in a dark outline. */
function drawFruitCluster(
    set: (x: number, y: number, tone: number) => void,
    { ramp, rows }: FruitCardOptions,
) {
    const { leaves, bark } = palette.ramps;
    const texels = new Map<number, number>();
    //  Each fruit's top middle: one behind and higher, two before it.
    for (const [middle, top] of [
        [8, 3],
        [5, 6],
        [10.5, 7],
    ] as const)
        rows.forEach((half, row) => {
            const y = top + row;
            for (
                let x = Math.ceil(middle - half);
                x <= Math.floor(middle + half);
                x += 1
            ) {
                const isLit = x < middle && row < rows.length / 2;
                const isFoot = row >= rows.length - 2 || x > middle + half - 1;
                texels.set(y * 16 + x, ramp[isLit ? 3 : isFoot ? 1 : 2]);
            }
        });
    //  The twig over them and a leaf on it.
    for (const [x, y] of [
        [7, 2],
        [8, 1],
        [9, 1],
    ] as const)
        texels.set(y * 16 + x, bark[2]);
    for (const [x, y] of [
        [10, 1],
        [11, 1],
        [11, 2],
        [12, 2],
    ] as const)
        texels.set(y * 16 + x, leaves[x === 10 ? 3 : 2]);
    drawOutlined(set, texels, bark[0]);
}

/** Apples in a tree's crown: three round reds on a twig. */
export const appleCard = definePlantCard("apple-cluster", (set) =>
    drawFruitCluster(set, {
        ramp: palette.ramps.poppy,
        rows: [1, 2, 2.5, 2.5, 2, 1],
    }),
);

/** Pears in a tree's crown: three yellow-green pears, narrow at the top,
 *  on a twig. */
export const pearCard = definePlantCard("pear-cluster", (set) =>
    drawFruitCluster(set, {
        ramp: palette.ramps.grassYellow.slice(3),
        rows: [0.5, 1, 1, 2, 2.5, 2.5, 2],
    }),
);
