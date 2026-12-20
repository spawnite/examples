import {
    definePixelTexture,
    TextureVariation,
    type PixelPaintContext,
} from "@spawnite/engine";
import { measureLength } from "@spawnite/engine/core";
import { drawWhole, palette } from "../palette";

//  The furniture at 16 texels a metre: crates, barrels, benches, fences,
//  bridges and boards, from the reference's ramps and sizes.

const { crateWood, trim, wood, iron, paper, cloth } = palette.ramps;

/** Every texel of `context` set to `tone` of `ramp`, flat. */
function fill(
    { size: [width, height], color, height: bump }: PixelPaintContext,
    tone: number,
    lift = 1,
) {
    for (let y = 0; y < height; y += 1)
        for (let x = 0; x < width; x += 1) {
            color.setPixel(x, y, tone);
            bump.setPixel(x, y, lift);
        }
}

/** Boards `rows` texels high across the whole texture, each a tone of
 *  `ramp` with grain flecks and a dark seam under it. */
function paintBoards(
    context: PixelPaintContext,
    ramp: readonly number[],
    rows: number,
) {
    const {
        size: [width, height],
        color,
        height: bump,
        random,
    } = context;
    for (let board = 0; board * rows < height; board += 1) {
        const tone = drawWhole(random, 3, 5);
        for (let row = 0; row < rows; row += 1)
            for (let x = 0; x < width; x += 1) {
                const y = board * rows + row;
                const isSeam = row === rows - 1;
                color.setPixel(
                    x,
                    y,
                    isSeam
                        ? ramp[1]
                        : random() < 0.12
                          ? ramp[tone - 1]
                          : ramp[row === 0 ? tone + 1 : tone],
                );
                bump.setPixel(x, y, isSeam ? 0 : 1.2);
            }
    }
}

/** A crate's side, a metre square: boards inside a frame two texels wide,
 *  a brace corner to corner, and a nail at each corner. */
export const crate = definePixelTexture({
    name: "crate",
    width: 16,
    height: 16,
    normalScale: 0.6,
    variation: TextureVariation.None,
    paint: (context) => {
        const {
            size: [width, height],
            color,
            height: bump,
        } = context;
        paintBoards(context, crateWood, 4);
        for (let y = 0; y < height; y += 1)
            for (let x = 0; x < width; x += 1) {
                const isFrame =
                    x < 2 || y < 2 || x >= width - 2 || y >= height - 2;
                const isBrace = !isFrame && Math.abs(x - y) <= 1;
                if (isFrame || isBrace) {
                    color.setPixel(
                        x,
                        y,
                        crateWood[isFrame && (x === 0 || y === 0) ? 3 : 2],
                    );
                    bump.setPixel(x, y, 2);
                }
                const isNail =
                    (x === 1 || x === width - 2) &&
                    (y === 1 || y === height - 2);
                if (isNail) color.setPixel(x, y, iron[4]);
            }
    },
});

/** A barrel's staves a metre high, a stave every four texels around, and
 *  two iron hoops two texels from each end. */
export const barrel = definePixelTexture({
    name: "barrel",
    width: 16,
    height: 16,
    normalScale: 0.6,
    variation: TextureVariation.None,
    paint: ({ size: [width, height], color, height: bump, random }) => {
        const tones = Array.from({ length: width / 4 }, () =>
            drawWhole(random, 3, 5),
        );
        for (let y = 0; y < height; y += 1)
            for (let x = 0; x < width; x += 1) {
                const isHoop = y === 2 || y === 3 || y === 12 || y === 13;
                const isSeam = x % 4 === 3;
                color.setPixel(
                    x,
                    y,
                    isHoop
                        ? iron[y % 2 === 0 ? 4 : 3]
                        : isSeam
                          ? wood[1]
                          : random() < 0.1
                            ? wood[tones[x >> 2] - 1]
                            : wood[tones[x >> 2]],
                );
                bump.setPixel(x, y, isHoop ? 2 : isSeam ? 0 : 1);
            }
    },
});

/** Dark weathered wood for posts, rails' ends and stringers: narrow
 *  boards two metres a repeat. */
export const trimWood = definePixelTexture({
    name: "trim-wood",
    width: 32,
    height: 32,
    normalScale: 0.5,
    variation: TextureVariation.Mirror,
    paint: (context) => paintBoards(context, trim, 4),
});

/** A bridge's deck: wide planks with grain and a grey weathered board in
 *  every few, four metres a repeat. */
export const deck = definePixelTexture({
    name: "deck",
    width: 64,
    height: 64,
    normalScale: 0.55,
    variation: TextureVariation.Mirror,
    paint: (context) => {
        paintBoards(context, wood, 8);
        const {
            size: [width, height],
            color,
            random,
        } = context;
        //  A weathered board in about one of five.
        for (let board = 0; board * 8 < height; board += 1) {
            if (random() > 0.22) continue;
            for (let row = 0; row < 7; row += 1)
                for (let x = 0; x < width; x += 1)
                    color.setPixel(
                        x,
                        board * 8 + row,
                        palette.ramps.boulder[row === 0 ? 5 : 4],
                    );
        }
    },
});

/** A sign's boards in a dark border. */
function paintSignBoard(context: PixelPaintContext) {
    const {
        size: [width, height],
        color,
    } = context;
    paintBoards(context, crateWood, 8);
    for (let y = 0; y < height; y += 1)
        for (let x = 0; x < width; x += 1)
            if (x === 0 || y === 0 || x === width - 1 || y === height - 1)
                color.setPixel(x, y, crateWood[1]);
}

/** A sign's board, two metres by one a repeat: boards in a dark border,
 *  and rows of carved marks that read as lettering from the camera. */
export const signBoard = definePixelTexture({
    name: "sign-board",
    width: 32,
    height: 16,
    normalScale: 0.8,
    variation: TextureVariation.None,
    paint: (context) => {
        const {
            size: [width],
            color,
            height: bump,
            random,
        } = context;
        paintSignBoard(context);
        for (const line of [5, 10])
            for (let x = 3; x < width - 3; x += 1) {
                if (random() < 0.3) continue;
                color.setPixel(x, line, crateWood[1]);
                bump.setPixel(x, line, 0);
            }
    },
});

//  A baker's sign shows a loaf, as the bakeries of Hay Day and Fantasy
//  Life i hang bread over their doors: a crust of the gold ramp, lit on
//  top, with three slashes across it, over the board's middle.
/** A sign's board with a golden loaf painted on it, for a bakery. */
export const loafSignBoard = definePixelTexture({
    name: "loaf-sign-board",
    width: 32,
    height: 16,
    normalScale: 0.8,
    variation: TextureVariation.None,
    paint: (context) => {
        const { color, height: bump } = context;
        paintSignBoard(context);
        const { gold } = palette.ramps;
        //  The board's middle 0.95 by 0.52 m covers texels 9 to 22 across
        //  and 4 to 11 up; the loaf fills most of it.
        for (let y = 5; y <= 10; y += 1)
            for (let x = 9; x <= 22; x += 1) {
                const across = (x - 15.5) / 7;
                const up = (y - 7.5) / 3;
                if (across * across + up * up > 1) continue;
                color.setPixel(x, y, gold[up < -0.4 ? 1 : up > 0.5 ? 3 : 2]);
                bump.setPixel(x, y, 1);
            }
        for (const slash of [12, 16, 20])
            for (let step = 0; step < 3; step += 1)
                color.setPixel(slash - step, 6 + step, gold[0]);
    },
});

/** What `paintTradeSign` takes: the board's painter context and the
 *  trade's picture, drawn into the board's middle 14 by 8 texels. */
type TradePicture = (set: (x: number, y: number, tone: number) => void) => void;

/** A sign's board with a trade's picture over its middle, as a village
 *  shop hangs its trade over its door: y counts up, so its top is lit. */
const paintTradeSign =
    (picture: TradePicture) => (context: PixelPaintContext) => {
        const { color, height: bump } = context;
        paintSignBoard(context);
        picture((x, y, tone) => {
            color.setPixel(x, y, tone);
            bump.setPixel(x, y, 1);
        });
    };

//  A cooper's sign shows a barrel, a cartwright's a wheel, a tinker's a
//  watering can and a smith's an anvil, as the trade signs of old high
//  streets and Stardew Valley's and Fantasy Life i's shops do.
/** A sign's board with a hooped barrel painted on it, for a cooper. */
export const barrelSignBoard = definePixelTexture({
    name: "barrel-sign-board",
    width: 32,
    height: 16,
    normalScale: 0.8,
    variation: TextureVariation.None,
    paint: paintTradeSign((set) => {
        const ramp = palette.ramps.wood;
        for (let y = 4; y <= 11; y += 1) {
            //  Wider at its belly, rows 7 and 8.
            const half = y === 4 || y === 11 ? 2 : y === 5 || y === 10 ? 3 : 4;
            for (let x = 16 - half; x < 16 + half; x += 1)
                set(x, y, ramp[x < 15 ? 4 : x > 17 ? 3 : 5] ?? ramp[3]);
        }
        for (const hoop of [5, 10])
            for (let x = 13; x < 19; x += 1) set(x, hoop, iron[2]);
    }),
});

/** A sign's board with a spoked cart wheel painted on it, for a
 *  cartwright. */
export const wheelSignBoard = definePixelTexture({
    name: "wheel-sign-board",
    width: 32,
    height: 16,
    normalScale: 0.8,
    variation: TextureVariation.None,
    paint: paintTradeSign((set) => {
        const ramp = palette.ramps.wood;
        const [middleX, middleY] = [15.5, 7.5];
        for (let y = 3; y <= 12; y += 1)
            for (let x = 11; x <= 20; x += 1) {
                const reach = measureLength(x - middleX, y - middleY);
                const isRim = reach > 3.4 && reach <= 4.6;
                const isSpoke =
                    reach <= 3.4 &&
                    (Math.abs(x - middleX) < 0.6 ||
                        Math.abs(y - middleY) < 0.6 ||
                        Math.abs(
                            Math.abs(x - middleX) - Math.abs(y - middleY),
                        ) < 0.6);
                if (isRim) set(x, y, iron[3]);
                else if (isSpoke) set(x, y, ramp[5] ?? ramp[3]);
            }
    }),
});

/** A sign's board with a blue watering can painted on it, for a tinker. */
export const wateringCanSignBoard = definePixelTexture({
    name: "watering-can-sign-board",
    width: 32,
    height: 16,
    normalScale: 0.8,
    variation: TextureVariation.None,
    paint: paintTradeSign((set) => {
        const blue = palette.ramps.paintBlue;
        for (let y = 4; y <= 9; y += 1)
            for (let x = 11; x <= 17; x += 1)
                set(x, y, blue[y >= 8 ? 3 : 2] ?? blue[1]);
        //  The handle over its back, the spout up to its rose.
        for (let x = 12; x <= 16; x += 1) set(x, 11, blue[1]);
        set(12, 10, blue[1]);
        set(16, 10, blue[1]);
        for (let step = 0; step < 4; step += 1)
            set(18 + step, 6 + step, blue[2]);
        set(22, 10, blue[3] ?? blue[2]);
        set(22, 11, blue[3] ?? blue[2]);
    }),
});

/** A sign's board with an anvil painted on it, for a smith. */
export const anvilSignBoard = definePixelTexture({
    name: "anvil-sign-board",
    width: 32,
    height: 16,
    normalScale: 0.8,
    variation: TextureVariation.None,
    paint: paintTradeSign((set) => {
        for (let x = 11; x <= 21; x += 1) {
            set(x, 10, iron[3]);
            set(x, 9, iron[2]);
        }
        //  The horn, out to the left at the face's height.
        for (let x = 8; x <= 10; x += 1) set(x, 10, iron[2]);
        set(9, 9, iron[1]);
        for (let y = 6; y <= 8; y += 1)
            for (let x = 14; x <= 18; x += 1) set(x, y, iron[1]);
        for (let y = 4; y <= 5; y += 1)
            for (let x = 12; x <= 20; x += 1) set(x, y, iron[2]);
    }),
});

/** A notice board's face, a metre square: a dark frame round a plank back
 *  with papers pinned over it, each with a pin and lines of writing. */
export const noticeBoard = definePixelTexture({
    name: "notice-board",
    width: 16,
    height: 16,
    normalScale: 0.6,
    variation: TextureVariation.None,
    paint: (context) => {
        const {
            size: [width, height],
            color,
            height: bump,
            random,
        } = context;
        fill(context, crateWood[2], 0.5);
        for (let note = 0; note < 4; note += 1) {
            const noteWidth = drawWhole(random, 4, 6);
            const noteHeight = drawWhole(random, 4, 6);
            const left = drawWhole(random, 1, width - 1 - noteWidth);
            const top = drawWhole(random, 1, height - 1 - noteHeight);
            const tone = drawWhole(random, 3, 4);
            for (let y = top; y < top + noteHeight; y += 1)
                for (let x = left; x < left + noteWidth; x += 1) {
                    const isWriting =
                        y > top + 1 && (y - top) % 2 === 0 && x > left;
                    color.setPixel(
                        x,
                        y,
                        isWriting && random() < 0.7 ? paper[1] : paper[tone],
                    );
                    bump.setPixel(x, y, 1);
                }
            color.setPixel(left + (noteWidth >> 1), top, cloth[3]);
        }
        for (let y = 0; y < height; y += 1)
            for (let x = 0; x < width; x += 1)
                if (x === 0 || y === 0 || x === width - 1 || y === height - 1) {
                    color.setPixel(x, y, trim[3]);
                    bump.setPixel(x, y, 2);
                }
    },
});

/** Dark forged iron a metre a repeat: hammered blotches with a rivet at
 *  each corner, for brackets, plates and hoops. */
export const ironwork = definePixelTexture({
    name: "ironwork",
    width: 16,
    height: 16,
    normalScale: 0.5,
    variation: TextureVariation.Mirror,
    paint: ({ size: [width, height], color, height: bump, random }) => {
        for (let y = 0; y < height; y += 1)
            for (let x = 0; x < width; x += 1) {
                const tone = random() < 0.2 ? 3 : random() < 0.5 ? 2 : 1;
                color.setPixel(x, y, iron[tone]);
                bump.setPixel(x, y, tone * 0.4);
            }
        for (const [x, y] of [
            [2, 2],
            [width - 3, 2],
            [2, height - 3],
            [width - 3, height - 3],
        ])
            color.setPixel(x, y, iron[4]);
    },
});

/** Brass, as a sprinkler's head and nozzles are cast: the gold ramp's
 *  middle tones, mottled, with a worn highlight here and there. */
export const brasswork = definePixelTexture({
    name: "brasswork",
    width: 16,
    height: 16,
    normalScale: 0.4,
    variation: TextureVariation.Mirror,
    paint: ({ size: [width, height], color, height: bump, random }) => {
        const { gold } = palette.ramps;
        for (let y = 0; y < height; y += 1)
            for (let x = 0; x < width; x += 1) {
                const tone = random() < 0.12 ? 3 : random() < 0.45 ? 2 : 1;
                color.setPixel(x, y, gold[tone]);
                bump.setPixel(x, y, tone * 0.3);
            }
    },
});

/** A boardwalk's top, four metres across and eight along a repeat:
 *  boards a quarter metre wide running along z, so a pier laid along x is
 *  boarded across, each row two boards of three to five metres filling
 *  the repeat, its joints staggered from its neighbours', a pair of nails
 *  at each joint, and a darker weathered board here and there. */
export const boardwalk = definePixelTexture({
    name: "boardwalk",
    width: 64,
    height: 128,
    normalScale: 0.45,
    variation: TextureVariation.None,
    paint: ({ size: [width, height], color, height: bump, random }) => {
        for (let board = 0; board * 4 < width; board += 1) {
            let y = 0;
            const offset = drawWhole(random, 0, height - 1);
            //  Two boards fill the eight metres, so none is cut short.
            const first = 16 * drawWhole(random, 3, 5);
            for (const run of [first, height - first]) {
                const tone = random() < 0.3 ? 3 : 4;
                const isWeathered = random() < 0.08;
                for (let row = 0; row < run; row += 1)
                    for (let column = 0; column < 4; column += 1) {
                        const x = board * 4 + column;
                        const at = (y + row + offset) % height;
                        const isSeam = column === 3;
                        const isJoint = row === run - 1;
                        const isNail =
                            (column === 0 || column === 2) &&
                            (row === 1 || row === run - 3);
                        const plain = isWeathered
                            ? wood[2]
                            : random() < 0.05
                              ? wood[tone - 1]
                              : wood[tone];
                        color.setPixel(
                            x,
                            at,
                            isSeam || isJoint
                                ? wood[2]
                                : isNail
                                  ? iron[2]
                                  : plain,
                        );
                        bump.setPixel(x, at, isSeam || isJoint ? 0.3 : 1.2);
                    }
                y += run;
            }
        }
    },
});

/** A deck's face over water, its top row at the deck's top: `fascia`
 *  paints a board along the top, then posts every metre with the dark
 *  under the deck between them, a cross brace's glint behind. */
function paintPiles(context: PixelPaintContext, fascia: boolean) {
    const {
        size: [width, height],
        color,
        height: bump,
        random,
    } = context;
    const board = fascia ? 3 : 0;
    for (let y = 0; y < height; y += 1)
        for (let x = 0; x < width; x += 1) {
            const across = x % 16;
            const isPost = across >= 6 && across <= 9;
            if (y < board) {
                color.setPixel(x, y, y === board - 1 ? wood[1] : wood[4]);
                bump.setPixel(x, y, 1.5);
            } else if (isPost) {
                const tone = across === 6 ? 4 : across === 9 ? 2 : 3;
                color.setPixel(x, y, random() < 0.1 ? wood[2] : wood[tone]);
                bump.setPixel(x, y, 1.2);
            } else {
                //  The shade under the deck.
                color.setPixel(x, y, y === board ? trim[0] : trim[1]);
                bump.setPixel(x, y, 0);
            }
        }
}

/** A boardwalk's face's top metre: a fascia board over its posts. */
export const boardwalkLip = definePixelTexture({
    name: "boardwalk-lip",
    width: 32,
    height: 16,
    normalScale: 0.5,
    variation: TextureVariation.None,
    paint: (context) => paintPiles(context, true),
});

/** A boardwalk's face below its top metre: posts down to the ground or
 *  the bed. */
export const boardwalkPosts = definePixelTexture({
    name: "boardwalk-posts",
    width: 32,
    height: 16,
    normalScale: 0.5,
    variation: TextureVariation.None,
    paint: (context) => paintPiles(context, false),
});

/** A boat's clinker planks in `ramp`, four texels a strake: a light lap
 *  along each top, a shadow under it, and bare wood where the paint wore. */
function paintHull(context: PixelPaintContext, ramp: readonly number[]) {
    const {
        size: [width, height],
        color,
        height: bump,
        random,
    } = context;
    const top = ramp.length - 1;
    for (let y = 0; y < height; y += 1)
        for (let x = 0; x < width; x += 1) {
            const row = y % 4;
            const tone =
                row === 0
                    ? ramp[top]
                    : row === 3
                      ? ramp[0]
                      : random() < 0.12
                        ? ramp[top - 2]
                        : ramp[top - 1];
            color.setPixel(x, y, random() < 0.03 ? wood[3] : tone);
            bump.setPixel(x, y, row === 3 ? 0 : 1 + row * 0.3);
        }
}

/** A hull's planks painted from `ramp`, named for its paint. */
const defineHull = (paint: string, ramp: readonly number[]) =>
    definePixelTexture({
        name: `hull-${paint}`,
        width: 32,
        height: 16,
        normalScale: 0.5,
        variation: TextureVariation.Mirror,
        paint: (context) => paintHull(context, ramp),
    });

export const hullNatural = defineHull("natural", wood.slice(1, 6));
export const hullWhite = defineHull("white", palette.ramps.daisy);
export const hullBlue = defineHull("blue", palette.ramps.paintBlue);
export const hullRed = defineHull("red", cloth);
export const hullGreen = defineHull("green", palette.ramps.moss);
