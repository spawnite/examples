import { definePixelTexture, TextureVariation } from "@spawnite/engine";
import { characterPalette } from "../kits/diorama-village/painters/characters";

//  The glade's small creatures are drawn at the cast's texel density, as
//  the kit's critter sheets are, about 60 texels a metre, so a butterfly
//  and a bird in flight read as the same pixel art as the farmer beside
//  them. Stardew Valley's butterflies stand a quarter of the farmer's
//  height across, far larger than life, so they read on a field of grass.

/** Texels a metre of every creature card, the kit's bird sheet's. */
export const critterPixelsPerMetre = 60;

/** One layer of a painted texture, as `definePixelTexture` hands it. */
interface PaintLayer {
    setPixel(x: number, y: number, value: number): void;
}

/** What a painter here writes into. */
interface PaintTarget {
    color: PaintLayer;
    alpha: PaintLayer;
}

const ramps = characterPalette.ramps;
//  A ramp holds a darker shade first and a lighter last, so a ramp of
//  five declared tones reads 1 to 5.
const outline = ramps.outline[1];

/** A butterfly's frames, left to right in its row of the atlas. */
export enum WingFrame {
    Open = 0,
    Half = 1,
    Closed = 2,
}

/** The butterflies the glade draws, one row of the atlas each: a cabbage
 *  white, a brimstone, an orange tip and a common blue. */
export const butterflyRamps = [
    ramps.cream,
    ramps["hair-blonde"],
    ramps.ochre,
    ramps.blue,
] as const;

/** A butterfly frame's size in texels. */
export const butterflyFrame = 16;

//  The left wings' rows from the body out: each row's first wing texel,
//  the wings reaching from there to the body at x = 7. The forewing's
//  rows run to row 8, its waist, and the hindwing's from row 9.
const wingRows: readonly (readonly [row: number, from: number])[] = [
    [3, 2],
    [4, 1],
    [5, 1],
    [6, 1],
    [7, 2],
    [8, 3],
    [9, 4],
    [10, 3],
    [11, 2],
    [12, 3],
    [13, 4],
];
const forewingEnd = 8;
const bodyColumn = 7;
const bodyRows = { from: 4, to: 13 } as const;

/** How far each frame's wings reach of the open span, seen from above:
 *  the open wings whole, a half beat tilted up, and closed over the back,
 *  edge on. */
const wingReach: Record<WingFrame, number> = {
    [WingFrame.Open]: 1,
    [WingFrame.Half]: 0.55,
    [WingFrame.Closed]: 0.2,
};

/** Paints one butterfly frame with its left half mirrored, at `left`,
 *  `top` in the atlas. */
function paintButterfly(
    target: PaintTarget,
    ramp: readonly number[],
    frame: WingFrame,
    left: number,
    top: number,
) {
    const filled = new Map<number, number>();
    const key = (x: number, y: number) => y * butterflyFrame + x;
    const fill = (x: number, y: number, value: number) => {
        filled.set(key(x, y), value);
        filled.set(key(butterflyFrame - 1 - x, y), value);
    };
    const reach = wingReach[frame];
    for (const [row, from] of wingRows) {
        const start =
            bodyColumn - Math.max(1, Math.round((bodyColumn - from) * reach));
        const isFore = row <= forewingEnd;
        for (let x = start; x < bodyColumn; x += 1) {
            const isEdge = x === start;
            const tone = isFore
                ? //  The forewing's tip and leading edge darkest.
                  isEdge || row === wingRows[0][0]
                    ? ramp[2]
                    : ramp[5]
                : isEdge
                  ? ramp[3]
                  : ramp[4];
            fill(x, row, tone);
        }
    }
    //  The open wings' spot, a third of the way out on each forewing.
    if (frame === WingFrame.Open) fill(3, 6, ramp[2]);
    for (let row = bodyRows.from; row <= bodyRows.to; row += 1)
        fill(
            bodyColumn,
            row,
            row === bodyRows.from ? outline : ramps.leather[2],
        );
    //  The antennae out of the head.
    const antennae = [
        [6, 3],
        [5, 2],
        [5, 1],
    ] as const;
    for (const [x, y] of antennae) fill(x, y, outline);
    for (let y = 0; y < butterflyFrame; y += 1)
        for (let x = 0; x < butterflyFrame; x += 1) {
            const value = filled.get(key(x, y));
            const isOutline =
                value === undefined &&
                [
                    [x - 1, y],
                    [x + 1, y],
                    [x, y - 1],
                    [x, y + 1],
                ].some(([nearX, nearY]) => {
                    const near = filled.get(key(nearX, nearY));
                    //  The antennae take no outline of their own.
                    return (
                        near !== undefined &&
                        near !== outline &&
                        nearX >= 0 &&
                        nearX < butterflyFrame
                    );
                });
            if (value === undefined && !isOutline) continue;
            target.alpha.setPixel(left + x, top + y, 1);
            target.color.setPixel(left + x, top + y, value ?? outline);
        }
}

/** Every pixel of a painted texture cleared, so only what is painted
 *  shows. */
function clear(target: PaintTarget, width: number, height: number) {
    for (let y = 0; y < height; y += 1)
        for (let x = 0; x < width; x += 1) target.alpha.setPixel(x, y, 0);
}

/** Paints the butterflies' atlas: a row for each of `butterflyRamps`,
 *  its three frames left to right. */
export function paintButterflies(target: PaintTarget) {
    const width = butterflyFrame * 3;
    const height = butterflyFrame * butterflyRamps.length;
    clear(target, width, height);
    butterflyRamps.forEach((ramp, row) => {
        for (const frame of [WingFrame.Open, WingFrame.Half, WingFrame.Closed])
            paintButterfly(
                target,
                ramp,
                frame,
                frame * butterflyFrame,
                row * butterflyFrame,
            );
    });
}

/** The butterflies' atlas. */
export const butterflyAtlas = definePixelTexture({
    name: "glade-butterflies",
    width: butterflyFrame * 3,
    height: butterflyFrame * butterflyRamps.length,
    variation: TextureVariation.None,
    paint: paintButterflies,
});

//  The kit's bird sheet draws a bird on the ground alone: standing,
//  pecking and hopping. Its flight is drawn here in the sheet's own
//  colours, side on and facing right, wings up then wings down.
/** The colours every coat of the kit's bird sheet shares: the outline,
 *  the breast and the beak. */
const coatShared = { k: 0x080000, c: 0xf8e8b8, y: 0x484060 };

/** The glade's birds: each coat's row among the sheet's six, and its
 *  back, wing and head, read off the sheet. */
export const birdCoats = [
    { sheetRow: 0, colours: { b: 0xc87828, w: 0x884018, h: 0x905008 } },
    { sheetRow: 1, colours: { b: 0x4265ae, w: 0x20316b, h: 0x273b7b } },
    { sheetRow: 3, colours: { b: 0xd97a2d, w: 0x8b3b14, h: 0xa04818 } },
] as const;

/** A coat's place in `birdCoats`. */
export enum BirdCoat {
    Brown = 0,
    Blue = 1,
    Ginger = 2,
}

/** A flight frame's size in texels. */
export const flightFrame = { width: 16, height: 13 } as const;

/** A bird's flight frames, facing right: wings up, then down. */
const flightFrames: readonly (readonly string[])[] = [
    [
        "......kk........",
        ".....kwwk.......",
        ".....kwwwk......",
        "......kwwk......",
        "......kwbk...kk.",
        "..kkk.kbbbk.khhk",
        ".kwwbkbbbbbkhkhy",
        "kwwbbbbbbbbbhhhk",
        ".kkbccccccccbhk.",
        "...kcccccccckk..",
        "....kkkkkkkk....",
        "................",
        "................",
    ],
    [
        "................",
        "................",
        "................",
        "................",
        ".............kk.",
        "..kkk.kkkk..khhk",
        ".kwwbkbbbbbkhkhy",
        "kwwbbbbbbbbbhhhk",
        ".kkbcwwwwwccbhk.",
        "...kcwwwwwckk...",
        "....kwwwwk......",
        ".....kwwk.......",
        "......kk........",
    ],
];

/** Paints each coat's two flight frames side by side, a row a coat. */
export function paintBirdFlight(target: PaintTarget) {
    const { width, height } = flightFrame;
    clear(target, width * 2, height * birdCoats.length);
    birdCoats.forEach(({ colours }, coat) => {
        const tones: Record<string, number> = { ...coatShared, ...colours };
        flightFrames.forEach((rows, frame) =>
            rows.forEach((line, y) =>
                Array.from(line).forEach((cell, x) => {
                    const value = tones[cell];
                    if (value === undefined) return;
                    const at = [frame * width + x, coat * height + y] as const;
                    target.alpha.setPixel(...at, 1);
                    target.color.setPixel(...at, value);
                }),
            ),
        );
    });
}

/** The birds' flight frames. */
export const birdFlight = definePixelTexture({
    name: "glade-bird-flight",
    width: flightFrame.width * 2,
    height: flightFrame.height * birdCoats.length,
    variation: TextureVariation.None,
    paint: paintBirdFlight,
});
