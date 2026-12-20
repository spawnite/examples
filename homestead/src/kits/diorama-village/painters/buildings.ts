import {
    definePixelTexture,
    TextureVariation,
    type PixelPaintContext,
} from "@spawnite/engine";
import { createNoise, drawWhole, palette } from "../palette";

//  The buildings' faces at 16 texels a metre, laid on each face's own
//  metres, so a 32-texel wall repeats every 2 m and its 8-texel courses
//  meet the plinth's 0.5 m. y = 0 is a texture's top row. Painted from the
//  reference frames and the recorded numbers, not from its source.

const {
    stone,
    masonry,
    plaster: lime,
    wood,
    roofRed,
    slate: slateRamp,
} = palette.ramps;

/** Fills a rectangle of `context`'s colour and height layers. */
function fillRect(
    { color, height }: PixelPaintContext,
    rect: { x: number; y: number; width: number; height: number },
    value: { color: number; height: number },
) {
    for (let y = rect.y; y < rect.y + rect.height; y += 1)
        for (let x = rect.x; x < rect.x + rect.width; x += 1) {
            color.setPixel(x, y, value.color);
            height.setPixel(x, y, value.height);
        }
}

/** Lime plaster in mottles a metre across, with hairline cracks and a few
 *  chips that show the stone under it. */
export const plaster = definePixelTexture({
    name: "plaster",
    width: 32,
    height: 32,
    normalScale: 0.35,
    variation: TextureVariation.None,
    paint: paintPlaster,
});

function paintPlaster(context: PixelPaintContext) {
    const { size, color, height: bump, random } = context;
    const [width, height] = size;
    const mottle = createNoise(random, 4);
    for (let y = 0; y < height; y += 1)
        for (let x = 0; x < width; x += 1) {
            const shade = mottle((x / width) * 4, (y / height) * 4);
            const speck = random() < 0.06 ? -1 : 0;
            color.setPixel(
                x,
                y,
                lime[(shade < 0.35 ? 4 : shade < 0.7 ? 5 : 6) + speck],
            );
            bump.setPixel(x, y, 1 + shade * 0.4);
        }
    for (let crack = 0; crack < 3; crack += 1) {
        let x = Math.floor(random() * width);
        let y = Math.floor(random() * height);
        for (let step = drawWhole(random, 3, 7); step > 0; step -= 1) {
            color.setPixel(x, y, lime[3]);
            bump.setPixel(x, y, 0.6);
            x += drawWhole(random, -1, 1);
            y += 1;
        }
    }
    for (let chip = 0; chip < 1; chip += 1) {
        const left = Math.floor(random() * width);
        const top = Math.floor(random() * height);
        fillRect(
            context,
            { x: left, y: top, width: drawWhole(random, 2, 4), height: 2 },
            { color: stone[4], height: 0.5 },
        );
        fillRect(
            context,
            { x: left, y: top + 2, width: 3, height: 1 },
            { color: lime[3], height: 0.3 },
        );
    }
}

/** An upper storey's timber frame, 2 m tall: a sill and a head beam, a
 *  post at each edge and one braced either side of the middle, over lime
 *  infill. Each beam is lit along its top and dark beneath. */
export const timberFrame = definePixelTexture({
    name: "timber-frame",
    width: 32,
    height: 32,
    normalScale: 0.6,
    variation: TextureVariation.None,
    paint: (context) => {
        paintPlaster(context);
        const { size, color, height: bump, random } = context;
        const [width, height] = size;
        const beam = (x: number, y: number) => {
            const grain = random() < 0.2 ? -1 : 0;
            color.setPixel(x, y, wood[3 + grain]);
            bump.setPixel(x, y, 2.5);
        };
        for (let x = 0; x < width; x += 1)
            for (const y of [0, 1, 2, height - 3, height - 2, height - 1])
                beam(x, y);
        for (let y = 0; y < height; y += 1)
            for (const x of [0, 1, 15, 16]) beam(x, y);
        //  A brace from each post's foot to the middle of the head.
        for (let step = 0; step < height - 6; step += 1) {
            const y = height - 4 - step;
            const reach = Math.round((step / (height - 6)) * 12);
            for (let thick = 0; thick < 2; thick += 1) {
                beam(2 + reach + thick, y);
                beam(29 - reach - thick, y);
            }
        }
        //  Lit tops and shadowed undersides of the two beams.
        for (let x = 0; x < width; x += 1) {
            color.setPixel(x, 0, wood[5]);
            color.setPixel(x, height - 3, wood[5]);
            color.setPixel(x, 3, lime[2]);
            bump.setPixel(x, 3, 0.4);
        }
    },
});

/** Dressed stone in 8-texel courses, the 0.5 m step: blocks 6 to 14 texels
 *  long in a cool grey, each lit along its top, set in dark mortar. */
export const stoneWall = definePixelTexture({
    name: "stone-wall",
    width: 32,
    height: 32,
    normalScale: 0.7,
    variation: TextureVariation.Mirror,
    paint: ({ size: [width, height], color, height: bump, random }) => {
        for (let course = 0; course < height / 8; course += 1) {
            let x = -Math.floor(random() * 8);
            const top = course * 8;
            while (x < width) {
                const long = drawWhole(random, 6, 14);
                const tone = drawWhole(random, 3, 5);
                const warmth = (random() - 0.5) * 0.16;
                for (let along = 0; along < long; along += 1)
                    for (let row = 0; row < 8; row += 1) {
                        const isMortar = along === long - 1 || row === 7;
                        const shade = isMortar
                            ? 1
                            : row === 0
                              ? tone + 1
                              : row >= 5 || along === 0
                                ? tone - 1
                                : tone;
                        color.setPixel(
                            x + along,
                            top + row,
                            isMortar
                                ? masonry[1]
                                : palette.shade(masonry[shade], warmth),
                        );
                        bump.setPixel(
                            x + along,
                            top + row,
                            isMortar ? 0 : 2.4 - row * 0.12,
                        );
                    }
                x += long;
            }
        }
    },
});

/** Courses of red brick four texels high, offset by half a brick each
 *  course, with dark mortar and a lit top edge. */
export const brickWall = definePixelTexture({
    name: "brick-wall",
    width: 32,
    height: 32,
    normalScale: 0.6,
    variation: TextureVariation.Mirror,
    paint: ({ size: [width, height], color, height: bump, random }) => {
        const { brick } = palette.ramps;
        for (let course = 0; course < height / 4; course += 1) {
            const offset = course % 2 === 0 ? 0 : 4;
            for (let start = -offset; start < width; start += 8) {
                const tone = drawWhole(random, 2, 4);
                for (let along = 0; along < 8; along += 1)
                    for (let row = 0; row < 4; row += 1) {
                        const isMortar = along === 7 || row === 3;
                        color.setPixel(
                            start + along,
                            course * 4 + row,
                            isMortar
                                ? brick[1]
                                : brick[row === 0 ? tone + 1 : tone],
                        );
                        bump.setPixel(
                            start + along,
                            course * 4 + row,
                            isMortar ? 0 : 1.6,
                        );
                    }
            }
        }
    },
});

/** Rows of overlapping roof pieces `depth` texels deep down a slope,
 *  each row offset by half a piece: dark where the row above overlaps it,
 *  lightening down to a lit lower lip with a line of shadow beneath. Clay
 *  tiles or slate, by its ramp, its depth and its pieces' lengths. */
function paintRoof(
    ramp: readonly number[],
    {
        depth,
        pieceLength,
    }: { depth: number; pieceLength: readonly [number, number] },
) {
    return ({
        size: [width, height],
        color,
        height: bump,
        random,
    }: PixelPaintContext) => {
        for (let row = 0; row < height / depth; row += 1) {
            let x = row % 2 === 0 ? 0 : -Math.floor(pieceLength[0] / 2);
            while (x < width) {
                const long = drawWhole(random, ...pieceLength);
                const tone = drawWhole(random, 3, 5);
                for (let along = 0; along < long; along += 1)
                    for (let down = 0; down < depth; down += 1) {
                        const isGap = along === long - 1;
                        const isShadow = down === depth - 1;
                        const isLip = down === depth - 2;
                        const shade = isShadow
                            ? 1
                            : isGap
                              ? 2
                              : isLip
                                ? tone + 1
                                : down < depth / 3
                                  ? tone - 1
                                  : random() < 0.08
                                    ? tone - 1
                                    : tone;
                        const y = row * depth + down;
                        color.setPixel(x + along, y, ramp[shade]);
                        bump.setPixel(
                            x + along,
                            y,
                            isShadow || isGap ? 0 : 0.4 + (down / depth) * 2.2,
                        );
                    }
                x += long;
            }
        }
    };
}

/** Red clay tiles a quarter metre wide. */
export const roofTiles = definePixelTexture({
    name: "roof-tiles",
    width: 32,
    height: 32,
    normalScale: 0.7,
    variation: TextureVariation.None,
    paint: paintRoof(roofRed, { depth: 8, pieceLength: [4, 6] }),
});

/** Blue-grey slates of uneven length. */
export const slate = definePixelTexture({
    name: "slate",
    width: 32,
    height: 32,
    normalScale: 0.7,
    variation: TextureVariation.None,
    paint: paintRoof(slateRamp, { depth: 8, pieceLength: [6, 10] }),
});

/** Straw laid in courses half a metre deep, each course's lower edge
 *  ragged where its bundles hang, darker up under the course above and
 *  lit toward its lip, streaked along the straw, with moss in the damp. */
export const thatch = definePixelTexture({
    name: "thatch",
    width: 32,
    height: 32,
    normalScale: 0.8,
    variation: TextureVariation.None,
    paint: ({ size: [width, height], color, height: bump, random }) => {
        const { thatch: straw, grass } = palette.ramps;
        const moss = createNoise(random, 4);
        for (let course = 0; course < height / 8; course += 1) {
            const offset = course % 2 === 0 ? 0 : 2;
            //  Each bundle's own length, so a course's lower edge is
            //  ragged rather than one dark line.
            const lengths = Array.from({ length: width / 4 + 1 }, () =>
                random() < 0.35 ? 6 : 7,
            );
            for (let x = 0; x < width; x += 1) {
                //  Bundles four texels wide hang a texel lower in their
                //  middles.
                const inBundle = (x + offset) % 4;
                const bundle = lengths[Math.floor((x + offset) / 4)];
                const hang =
                    inBundle === 1 || inBundle === 2
                        ? Math.min(8, bundle + 1)
                        : bundle;
                const streak = random() < 0.3 ? -1 : random() < 0.2 ? 1 : 0;
                for (let down = 0; down < 8; down += 1) {
                    const y = course * 8 + down;
                    const isShadow = down >= hang;
                    const isMossy =
                        !isShadow &&
                        moss((x / width) * 4, (y / height) * 4) > 0.84;
                    //  The shadow under a course is a tone of the straw, not
                    //  its darkest, so the rows read as layers, not bands.
                    const tone = isShadow
                        ? down === hang
                            ? 3
                            : 2
                        : down < 2
                          ? 3 + streak
                          : down >= hang - 2
                            ? 5 + Math.max(streak, 0)
                            : 4 + streak;
                    color.setPixel(
                        x,
                        y,
                        isMossy ? grass[Math.min(tone, 4)] : straw[tone],
                    );
                    bump.setPixel(x, y, isShadow ? 0 : 0.6 + down * 0.3);
                }
            }
        }
    },
});

/** Boards a quarter metre wide running across, each its own brown, with a
 *  dark seam, grain flecks and a nail at either end. */
export const planks = definePixelTexture({
    name: "planks",
    width: 32,
    height: 32,
    normalScale: 0.5,
    variation: TextureVariation.Mirror,
    paint: ({ size: [width, height], color, height: bump, random }) => {
        for (let board = 0; board < height / 4; board += 1) {
            const tone = drawWhole(random, 3, 5);
            for (let x = 0; x < width; x += 1)
                for (let row = 0; row < 4; row += 1) {
                    const y = board * 4 + row;
                    const isSeam = row === 3;
                    const isNail = (x === 2 || x === width - 3) && row === 1;
                    color.setPixel(
                        x,
                        y,
                        isSeam
                            ? wood[1]
                            : isNail
                              ? palette.ramps.iron[3]
                              : random() < 0.1
                                ? wood[tone - 1]
                                : wood[row === 0 ? tone + 1 : tone],
                    );
                    bump.setPixel(x, y, isSeam ? 0 : 1.2);
                }
        }
    },
});

//  The poppy's reds, the kit's brightest, since a barn's front stands in
//  its own shade toward the camera at the golden hour.
const barnRed = palette.ramps.poppy;

/** A barn's boards a quarter metre wide running up, painted red and
 *  worn: each board its own red, a dark seam, the paint thinner in
 *  streaks where the wood shows, and a nail top and bottom. */
export const barnBoards = definePixelTexture({
    name: "barn-boards",
    width: 32,
    height: 32,
    normalScale: 0.5,
    variation: TextureVariation.Mirror,
    paint: ({ size: [width, height], color, height: bump, random }) => {
        for (let board = 0; board < width / 4; board += 1) {
            //  Mostly the bright red, a board in four a shade older, so
            //  the wall reads red, not brown, under the golden hour.
            const tone = random() < 0.25 ? 1 : 2;
            for (let y = 0; y < height; y += 1)
                for (let column = 0; column < 4; column += 1) {
                    const x = board * 4 + column;
                    const isSeam = column === 3;
                    const isNail = column === 1 && (y === 2 || y === 29);
                    const isWorn = random() < 0.07;
                    color.setPixel(
                        x,
                        y,
                        isSeam
                            ? roofRed[0]
                            : isNail
                              ? palette.ramps.iron[3]
                              : isWorn
                                ? wood[3]
                                : barnRed[column === 0 ? tone + 1 : tone],
                    );
                    bump.setPixel(x, y, isSeam ? 0 : 1.2);
                }
        }
    },
});

/** White-painted trim boards a quarter metre wide, the paint chalky and
 *  a seam between boards, for a barn's corners, frames and braces. */
export const paintedTrim = definePixelTexture({
    name: "painted-trim",
    width: 16,
    height: 16,
    normalScale: 0.4,
    variation: TextureVariation.Mirror,
    paint: ({ size: [width, height], color, height: bump, random }) => {
        const { cream } = palette.ramps;
        for (let y = 0; y < height; y += 1)
            for (let x = 0; x < width; x += 1) {
                const isSeam = y % 4 === 3;
                color.setPixel(
                    x,
                    y,
                    isSeam ? cream[1] : cream[random() < 0.15 ? 2 : 3],
                );
                bump.setPixel(x, y, isSeam ? 0.2 : 1);
            }
    },
});

/** A window a metre square: a dark frame, a cross of glazing bars and four
 *  panes of glass that hold the sky by day, with a glint across each.
 *  The panes are its emissive mask, so they glow when the house is lit. */
export const windowPane = definePixelTexture({
    name: "window",
    width: 16,
    height: 16,
    normalScale: 0.7,
    variation: TextureVariation.None,
    paint: ({ size: [width, height], color, height: bump, emissive }) => {
        const { glass } = palette.ramps;
        for (let y = 0; y < height; y += 1)
            for (let x = 0; x < width; x += 1) {
                const isFrame =
                    x < 2 || y < 2 || x >= width - 2 || y >= height - 2;
                const isBar = x === 7 || x === 8 || y === 7 || y === 8;
                if (isFrame || isBar) {
                    const lit = y === 0 || (isBar && y === 7);
                    color.setPixel(x, y, wood[isFrame ? (lit ? 4 : 2) : 3]);
                    bump.setPixel(x, y, isFrame ? 2 : 1.4);
                    continue;
                }
                //  Within a pane: a diagonal glint, lighter toward the top.
                const paneX = x < 8 ? x - 2 : x - 9;
                const paneY = y < 8 ? y - 2 : y - 9;
                const isGlint = paneX + paneY === 3 || paneX + paneY === 4;
                color.setPixel(
                    x,
                    y,
                    isGlint ? glass[5] : glass[paneY < 2 ? 3 : 2],
                );
                bump.setPixel(x, y, 0);
                emissive.setPixel(x, y, isGlint ? 0.75 : 1);
            }
    },
});

/** A plank door a metre wide and two tall, in a frame, with two iron
 *  straps and a ring. */
export const door = definePixelTexture({
    name: "door",
    width: 16,
    height: 32,
    normalScale: 0.6,
    variation: TextureVariation.None,
    paint: ({ size: [width, height], color, height: bump, random }) => {
        const { iron } = palette.ramps;
        for (let y = 0; y < height; y += 1)
            for (let x = 0; x < width; x += 1) {
                const isFrame = x < 1 || x >= width - 1 || y < 1;
                const isSeam = x % 4 === 0;
                const isStrap = y === 6 || y === 7 || y === 24 || y === 25;
                const isRing = (x === 11 || x === 12) && (y === 16 || y === 17);
                color.setPixel(
                    x,
                    y,
                    isFrame
                        ? wood[1]
                        : isStrap || isRing
                          ? iron[isStrap && y % 2 === 0 ? 4 : 3]
                          : isSeam
                            ? wood[2]
                            : wood[random() < 0.1 ? 3 : 4],
                );
                bump.setPixel(x, y, isStrap || isRing ? 2 : isSeam ? 0.2 : 1);
            }
    },
});

/** A windmill sail's lattice, a metre across and four long: rails down
 *  both edges and a bar across every 0.3 m, open between, so the sky shows
 *  through a turning sail. Cut out where it is open. */
export const sailLattice = definePixelTexture({
    name: "sail-lattice",
    width: 16,
    height: 64,
    normalScale: 0.6,
    variation: TextureVariation.None,
    paint: ({ size: [width, height], color, alpha, height: bump, random }) => {
        for (let y = 0; y < height; y += 1)
            for (let x = 0; x < width; x += 1) {
                const isRail = x === 0 || x === width - 1 || x === 7;
                const isBar = y % 5 === 0;
                const isOpen = !isRail && !isBar;
                alpha.setPixel(x, y, isOpen ? 0 : 1);
                if (isOpen) continue;
                //  The bars lit on their tops, the rails a shade darker.
                const tone = isRail ? 3 : random() < 0.25 ? 4 : 5;
                color.setPixel(x, y, wood[tone]);
                bump.setPixel(x, y, isRail ? 1.5 : 1);
            }
    },
});

/** The dark inside a mine's mouth, two metres a repeat: near black, the
 *  first set of props a few texels in, faint where the daylight reaches
 *  them. */
export const tunnelDark = definePixelTexture({
    name: "tunnel-dark",
    width: 32,
    height: 32,
    normalScale: 0.2,
    variation: TextureVariation.None,
    paint: ({ size: [width, height], color, height: bump, random }) => {
        const { ash } = palette.ramps;
        for (let y = 0; y < height; y += 1)
            for (let x = 0; x < width; x += 1) {
                const isProp = x === 6 || x === 25 || y === 4;
                const tone = isProp ? 2 : random() < 0.08 ? 1 : 0;
                color.setPixel(x, y, ash[tone]);
                bump.setPixel(x, y, isProp ? 1 : 0);
            }
    },
});
