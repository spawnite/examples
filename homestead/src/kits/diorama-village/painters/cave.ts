import {
    definePixelTexture,
    TextureVariation,
    type PixelPaintContext,
} from "@spawnite/engine";
import { measureLength } from "@spawnite/engine/core";
import { createNoise, drawWhole, palette } from "../palette";

//  A cave's faces at the ground's 16 texels a metre: warm bare earth
//  underfoot and cool violet rock round it, as the mines of Stardew
//  Valley, Core Keeper and Sun Haven set a lit floor against dark walls.

const {
    caveRock,
    caveEarth,
    amethyst,
    glowcap,
    gold,
    poppy,
    ash,
    daisy,
    wood,
} = palette.ramps;

/** A cave's floor: packed tan earth in one even tone, flecked lighter
 *  and darker a texel at a time, with a few fine cracks and pebbles of
 *  the walls' rock lit along their tops, and no grass, so a lit room's
 *  floor reads at a glance. */
export const caveFloor = definePixelTexture({
    name: "cave-floor",
    width: 64,
    height: 64,
    normalScale: 0.5,
    variation: TextureVariation.TurnAndMirror,
    paint: ({ size: [width, height], color, height: bump, random }) => {
        const broad = createNoise(random, 4);
        for (let y = 0; y < height; y += 1)
            for (let x = 0; x < width; x += 1) {
                const shade = broad((x / width) * 4, (y / height) * 4);
                const fleck = random();
                const tone = fleck < 0.06 ? 2 : fleck > 0.93 ? 4 : 3;
                color.setPixel(
                    x,
                    y,
                    fleck > 0.985 ? caveRock[5] : caveEarth[tone],
                );
                bump.setPixel(x, y, shade * 0.4 + (fleck < 0.06 ? 0 : 0.2));
            }
        for (let crack = 0; crack < 4; crack += 1) {
            let x = drawWhole(random, 0, width - 1);
            let y = drawWhole(random, 0, height - 1);
            for (let step = drawWhole(random, 3, 7); step > 0; step -= 1) {
                color.setPixel(x, y, caveEarth[1]);
                bump.setPixel(x, y, 0);
                x = (x + 1) % width;
                y = (y + drawWhole(random, -1, 1) + height) % height;
            }
        }
        for (let pebble = 0; pebble < 36; pebble += 1) {
            const left = drawWhole(random, 0, width - 1);
            const top = drawWhole(random, 0, height - 1);
            const wide = drawWhole(random, 1, 2);
            for (let across = 0; across < wide; across += 1) {
                color.setPixel(left + across, top, caveRock[6]);
                color.setPixel(left + across, top + 1, caveRock[4]);
                color.setPixel(left + across, top + 2, caveEarth[1]);
                bump.setPixel(left + across, top, 1.4);
                bump.setPixel(left + across, top + 1, 1.2);
            }
        }
    },
});

/** A cave's wall: big blocks of rock, a metre to a course, each 10 to 18
 *  texels long and its own tone, bevelled with a lit top edge two texels
 *  deep and a lit left edge, shaded at the bottom and the right between
 *  dark joints, so the wall reads as chunky stone from the play camera. */
export const caveWall = definePixelTexture({
    name: "cave-wall",
    width: 32,
    height: 32,
    normalScale: 0.9,
    variation: TextureVariation.Mirror,
    paint: ({ size: [width, height], color, height: bump, random }) => {
        const course = 16;
        for (let top = 0; top < height; top += course) {
            let x = drawWhole(random, 0, 8);
            while (x < width + 18) {
                const long = drawWhole(random, 10, 18);
                const tone = drawWhole(random, 3, 4);
                for (let along = 0; along < long; along += 1)
                    for (let row = 0; row < course; row += 1) {
                        const isJoint =
                            along === long - 1 || row === course - 1;
                        const isTop = !isJoint && row < 2;
                        const isLeft = !isJoint && along === 0;
                        const isShade =
                            !isJoint &&
                            (row >= course - 3 || along >= long - 2);
                        const fleck = random() < 0.06 ? -1 : 0;
                        const shade = isJoint
                            ? 1
                            : isTop
                              ? tone + 2
                              : isLeft
                                ? tone + 1
                                : isShade
                                  ? tone - 1
                                  : tone + fleck;
                        color.setPixel(
                            (x + along) % width,
                            top + row,
                            caveRock[Math.min(caveRock.length - 1, shade)],
                        );
                        bump.setPixel(
                            (x + along) % width,
                            top + row,
                            isJoint ? 0 : isTop ? 2.4 : 2 - row * 0.05,
                        );
                    }
                x += long;
            }
        }
    },
});

/** A mine's timber: warm sawn wood with its grain along it, lit along
 *  its upper edge and shaded along its lower, so a post, a beam, a brace
 *  or a stair's tread reads as wood in a cave's light. */
export const mineTimber = definePixelTexture({
    name: "mine-timber",
    width: 32,
    height: 8,
    normalScale: 0.6,
    variation: TextureVariation.Mirror,
    paint: ({ size: [width, height], color, height: bump, random }) => {
        const grain = createNoise(random, 8);
        for (let y = 0; y < height; y += 1)
            for (let x = 0; x < width; x += 1) {
                const streak = grain((x / width) * 2, y * 1.3);
                const tone =
                    y === 0 ? 5 : y === height - 1 ? 2 : streak < 0.3 ? 3 : 4;
                color.setPixel(x, y, wood[tone]);
                bump.setPixel(x, y, y === height - 1 ? 0.2 : 1 + streak * 0.4);
            }
        for (let knot = 0; knot < 2; knot += 1) {
            const x = drawWhole(random, 2, width - 3);
            const y = drawWhole(random, 2, height - 3);
            color.setPixel(x, y, wood[1]);
            color.setPixel(x + 1, y, wood[2]);
        }
    },
});

/** A chasm's sides: columns of the cave's rock a few texels wide, lit
 *  down their left edge and split by dark joints, a tone under the
 *  room's walls, as the shafts in Stardew Valley's and Core Keeper's
 *  mines drop in pillars. The chasm's shade fades them into the black
 *  toward its floor, so the paint itself stays even down the face. */
export const chasmWall = definePixelTexture({
    name: "chasm-wall",
    width: 32,
    height: 32,
    normalScale: 0.7,
    variation: TextureVariation.Mirror,
    paint: ({ size: [width, height], color, height: bump, random }) => {
        let x = 0;
        while (x < width) {
            const columnWidth = Math.min(drawWhole(random, 4, 8), width - x);
            const tone = drawWhole(random, 2, 3);
            const crack = drawWhole(random, 0, height - 1);
            for (let along = 0; along < columnWidth; along += 1)
                for (let y = 0; y < height; y += 1) {
                    const isJoint = along === columnWidth - 1;
                    const isCrack = !isJoint && y === crack;
                    const fleck = random() < 0.06 ? -1 : 0;
                    const shade = isJoint
                        ? 0
                        : isCrack
                          ? 1
                          : along === 0 || y === (crack + 1) % height
                            ? tone + 1
                            : tone + fleck;
                    color.setPixel(x + along, y, caveRock[shade]);
                    bump.setPixel(
                        x + along,
                        y,
                        isJoint || isCrack ? 0 : 1.6 - along * 0.1,
                    );
                }
            x += columnWidth;
        }
    },
});

/** A chasm's rim, the top metre of its sides: the floor's lit edge, a
 *  course of capstones lit along their tops, and a darker course under
 *  it, so the edge catches the room's light over the columns below. */
export const chasmLip = definePixelTexture({
    name: "chasm-lip",
    width: 32,
    height: 16,
    normalScale: 0.8,
    variation: TextureVariation.Mirror,
    paint: ({ size: [width, height], color, height: bump, random }) => {
        for (let x = 0; x < width; x += 1) {
            color.setPixel(x, 0, caveRock[6]);
            bump.setPixel(x, 0, 2.4);
        }
        //  The capstones from the first row down to the eighth, then the
        //  course under them to the last, each closed by a joint row.
        const courses = [
            { top: 1, rows: 8, tones: [4, 4] as const },
            { top: 9, rows: 7, tones: [2, 3] as const },
        ];
        for (const { top, rows, tones } of courses) {
            let x = drawWhole(random, 0, 6);
            while (x < width + 12) {
                const stoneLength = drawWhole(random, 6, 12);
                const tone = drawWhole(random, tones[0], tones[1]);
                for (let along = 0; along < stoneLength; along += 1)
                    for (let row = 0; row < rows; row += 1) {
                        const isJoint =
                            along === stoneLength - 1 || row === rows - 1;
                        const isTop = !isJoint && row === 0;
                        const fleck = random() < 0.06 ? -1 : 0;
                        const shade = isJoint
                            ? 0
                            : isTop
                              ? tone + 2
                              : along === 0
                                ? tone + 1
                                : tone + fleck;
                        color.setPixel(
                            (x + along) % width,
                            top + row,
                            caveRock[shade],
                        );
                        bump.setPixel(
                            (x + along) % width,
                            top + row,
                            isJoint ? 0 : isTop ? 2.2 : 1.8 - row * 0.1,
                        );
                    }
                x += stoneLength;
            }
        }
    },
});

/** Broken stone seen from above: stones of every size packed together,
 *  each its own tone in `tones`, lit along its upper edge and shaded at
 *  its lower, between dark joints, so a rock's top reads as rough rubble
 *  rather than a paving of tiles. */
function paintRubbleTop(tones: readonly [number, number]) {
    return ({
        size: [width, height],
        color,
        height: bump,
        random,
    }: PixelPaintContext) => {
        const stones = Array.from({ length: 34 }, () => ({
            x: random() * width,
            y: random() * height,
            tone: drawWhole(random, tones[0], tones[1]),
        }));
        for (let y = 0; y < height; y += 1)
            for (let x = 0; x < width; x += 1) {
                let nearest = Infinity;
                let second = Infinity;
                let stone = stones[0];
                for (const each of stones) {
                    const dx = Math.abs(each.x - x - 0.5);
                    const dy = Math.abs(each.y - y - 0.5);
                    const distance = measureLength(
                        Math.min(dx, width - dx),
                        Math.min(dy, height - dy),
                    );
                    if (distance < nearest) {
                        second = nearest;
                        nearest = distance;
                        stone = each;
                    } else if (distance < second) second = distance;
                }
                const edge = second - nearest;
                if (edge < 1) {
                    color.setPixel(x, y, caveRock[Math.max(0, tones[0] - 1)]);
                    bump.setPixel(x, y, 0);
                    continue;
                }
                //  Lit where the stone's middle lies below the texel, shaded
                //  where it lies above, as a lamp over the room lights it.
                let above = stone.y - (y + 0.5);
                if (above > height / 2) above -= height;
                if (above < -height / 2) above += height;
                const step =
                    above > 1.5 && edge < 2.5
                        ? 1
                        : above < -1.5 && edge < 2
                          ? -1
                          : 0;
                color.setPixel(
                    x,
                    y,
                    caveRock[
                        Math.min(
                            caveRock.length - 1,
                            Math.max(0, stone.tone + step),
                        )
                    ],
                );
                bump.setPixel(x, y, Math.min(edge, 3) * 0.8);
            }
    };
}

/** The top of a cave's rock by its floor, where no grass or moss grows:
 *  rough broken stone in the rock's middle tones. */
export const caveRockTop = definePixelTexture({
    name: "cave-rock-top",
    width: 32,
    height: 32,
    normalScale: 0.7,
    variation: TextureVariation.TurnAndMirror,
    paint: paintRubbleTop([2, 4]),
});

/** The top of the rock deep past a cave's walls: the same rough stone in
 *  the rock's darkest tones, so the rock falls off toward black away from
 *  the room. */
export const caveDeepTop = definePixelTexture({
    name: "cave-deep-top",
    width: 32,
    height: 32,
    normalScale: 0.5,
    variation: TextureVariation.TurnAndMirror,
    paint: paintRubbleTop([1, 1]),
});

/** A rock face cracked open: the wall's blocks crossed by dark cracks
 *  three texels deep that branch from a point near the middle, lit along
 *  one edge, so a breakable wall reads from the play camera. */
export const crackedRock = definePixelTexture({
    name: "cracked-rock",
    width: 32,
    height: 32,
    normalScale: 0.8,
    variation: TextureVariation.None,
    paint: ({ size: [width, height], color, height: bump, random }) => {
        for (let y = 0; y < height; y += 1)
            for (let x = 0; x < width; x += 1) {
                const tone = (x >> 3) % 2 === (y >> 3) % 2 ? 5 : 4;
                color.setPixel(
                    x,
                    y,
                    caveRock[tone + (random() < 0.08 ? -1 : 0)],
                );
                bump.setPixel(x, y, 1.6);
            }
        for (let branch = 0; branch < 6; branch += 1) {
            let x = 16 + drawWhole(random, -2, 2);
            let y = 16 + drawWhole(random, -2, 2);
            const [stepX, stepY] = [
                [1, 0],
                [-1, 0],
                [0, 1],
                [0, -1],
                [1, 1],
                [-1, -1],
            ][branch];
            for (let step = 0; step < drawWhole(random, 9, 15); step += 1) {
                if (x < 1 || y < 1 || x >= width - 1 || y >= height - 1) break;
                color.setPixel(x, y, ash[0]);
                color.setPixel(
                    x + (stepY === 0 ? 0 : 1),
                    y + (stepY === 0 ? 1 : 0),
                    caveRock[1],
                );
                color.setPixel(
                    x - (stepY === 0 ? 0 : 1),
                    y - (stepY === 0 ? 1 : 0),
                    caveRock[6],
                );
                bump.setPixel(x, y, 0);
                x += stepX + (random() < 0.3 ? drawWhole(random, -1, 1) : 0);
                y += stepY + (random() < 0.3 ? drawWhole(random, -1, 1) : 0);
            }
        }
    },
});

/** The ores a seam shows, each a ramp from its shade to its glint. */
export enum OreLook {
    Copper = "copper",
    Coal = "coal",
    Iron = "iron",
}

const oreRamps: Record<OreLook, readonly number[]> = {
    [OreLook.Copper]: [poppy[1], gold[0], poppy[2], gold[2], gold[3]],
    [OreLook.Coal]: [ash[0], ash[1], ash[2], ash[3], daisy[1]],
    [OreLook.Iron]: [caveRock[3], daisy[0], daisy[1], daisy[2], daisy[3]],
};

/** One ore's nuggets: faceted lumps of its ramp, lit on the upper left
 *  with a bright glint, dark toward the lower right, so each lump reads
 *  as a gem of metal or coal set proud of the rock. */
function defineOreTexture(look: OreLook) {
    const ramp = oreRamps[look];
    return definePixelTexture({
        name: `ore-${look}`,
        width: 8,
        height: 8,
        normalScale: 0.9,
        variation: TextureVariation.None,
        paint: ({ size: [width, height], color, height: bump }) => {
            for (let y = 0; y < height; y += 1)
                for (let x = 0; x < width; x += 1) {
                    const light = (width - 1 - x + (height - 1 - y)) / 14;
                    const tone =
                        x + y <= 2
                            ? 4
                            : light > 0.7
                              ? 3
                              : light > 0.4
                                ? 2
                                : light > 0.15
                                  ? 1
                                  : 0;
                    color.setPixel(x, y, ramp[tone]);
                    bump.setPixel(x, y, 1 + light);
                }
        },
    });
}

export const oreTextures: Record<
    OreLook,
    ReturnType<typeof defineOreTexture>
> = {
    [OreLook.Copper]: defineOreTexture(OreLook.Copper),
    [OreLook.Coal]: defineOreTexture(OreLook.Coal),
    [OreLook.Iron]: defineOreTexture(OreLook.Iron),
};

/** An amethyst crystal's faces: violet bands along its length, light at
 *  one edge and deep at the other, with a pale core. Its emissive mask
 *  covers every texel, the core brightest, so a cluster glows with its
 *  lamp in the dark. */
export const amethystCrystal = definePixelTexture({
    name: "amethyst-crystal",
    width: 8,
    height: 16,
    normalScale: 0.5,
    variation: TextureVariation.None,
    paint: ({ size: [width, height], color, height: bump, emissive }) => {
        for (let y = 0; y < height; y += 1)
            for (let x = 0; x < width; x += 1) {
                const tone =
                    x === 0
                        ? 4
                        : x === width - 1
                          ? 1
                          : x === 2 || x === 3
                            ? 4
                            : 2;
                const tipped = y < 3 && tone < 4 ? tone + 1 : tone;
                color.setPixel(x, y, amethyst[tipped]);
                bump.setPixel(x, y, 1 + (x === 2 || x === 3 ? 0.5 : 0));
                emissive.setPixel(
                    x,
                    y,
                    tipped >= 4 ? 1 : tipped >= 3 ? 0.65 : 0.35,
                );
            }
    },
});

/** A glowcap's cap: teal rings from a pale crown to a deep rim, flecked
 *  pale, all of it glowing; its stem and gills are the pale stem ramp
 *  under a faint glow. */
export const glowcapCap = definePixelTexture({
    name: "glowcap-cap",
    width: 8,
    height: 8,
    normalScale: 0.4,
    variation: TextureVariation.None,
    paint: ({
        size: [width, height],
        color,
        height: bump,
        emissive,
        random,
    }) => {
        for (let y = 0; y < height; y += 1)
            for (let x = 0; x < width; x += 1) {
                const reach =
                    measureLength(x + 0.5 - width / 2, y + 0.5 - height / 2) /
                    (width / 2);
                const tone =
                    random() < 0.1 ? 4 : reach < 0.4 ? 3 : reach < 0.75 ? 2 : 1;
                color.setPixel(x, y, glowcap[tone]);
                bump.setPixel(x, y, 1.2 - reach * 0.6);
                emissive.setPixel(x, y, tone >= 3 ? 1 : 0.7);
            }
    },
});

export const glowcapStem = definePixelTexture({
    name: "glowcap-stem",
    width: 4,
    height: 8,
    normalScale: 0.3,
    variation: TextureVariation.None,
    paint: ({ size: [width, height], color, height: bump, emissive }) => {
        const { stem } = palette.ramps;
        for (let y = 0; y < height; y += 1)
            for (let x = 0; x < width; x += 1) {
                color.setPixel(x, y, x === 0 ? stem[2] : stem[1]);
                bump.setPixel(x, y, 1);
                emissive.setPixel(x, y, 0.3);
            }
    },
});

/** A rail's iron: a dark bar lit along its top, worn bright where wheels
 *  ran. */
export const railIron = definePixelTexture({
    name: "rail-iron",
    width: 16,
    height: 4,
    normalScale: 0.4,
    variation: TextureVariation.None,
    paint: ({ size: [width, height], color, height: bump }) => {
        const { iron } = palette.ramps;
        for (let y = 0; y < height; y += 1)
            for (let x = 0; x < width; x += 1) {
                color.setPixel(
                    x,
                    y,
                    y === 0 ? daisy[0] : iron[y === 1 ? 3 : 2],
                );
                bump.setPixel(x, y, y === 0 ? 1.4 : 1);
            }
    },
});
