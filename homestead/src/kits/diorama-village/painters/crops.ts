import {
    cosine,
    definePixelTexture,
    measureLength,
    sine,
    TextureVariation,
} from "@spawnite/engine";
import { drawWhole, palette } from "../palette";
import { defineFinePlantCard, definePlantCard } from "./nature";

//  A crop plot's stages and the overgrowth a farm clears, at the kit's 16
//  texels a metre, from its ramps; the kit's own `sprout` draws a crop's
//  sprouts.

const { soil, stem, leaves, thatch, wood, bud, gold } = palette.ramps;

//  Stardew Valley's sown tile shows its seeds as dark specks in the
//  tilled soil, and its seedling pops from them: a low hump of turned soil
//  with the seeds dark on it, under the sprout's pop.
/** A seed just sown: a low hump of turned soil with four dark seeds
 *  pressed into it. */
export const seedMound = definePlantCard("seed-mound", (set) => {
    for (let y = 13; y < 16; y += 1) {
        const half = [3, 5, 6][y - 13];
        for (let x = 8 - half; x < 8 + half; x += 1)
            set(x, y, soil[y === 13 || x === 8 - half ? 6 : y > 14 ? 3 : 5]);
    }
    for (const [x, y] of [
        [5, 14],
        [7, 13],
        [9, 14],
        [11, 14],
    ])
        set(x, y, soil[0]);
});

/** Wheat in the blade: green stalks with pale tips and no heads yet. */
export const youngWheat = definePlantCard("young-wheat", (set, random) => {
    for (let stalk = 0; stalk < 7; stalk += 1) {
        const x = 1 + stalk * 2 + drawWhole(random, 0, 1);
        const top = drawWhole(random, 3, 6);
        for (let y = top; y < 16; y += 1)
            set(x, y, leaves[y === top ? 5 : y > 12 ? 2 : 4]);
        //  A blade off each other stalk.
        if (stalk % 2 === 0) set(x + 1, top + 4, leaves[3]);
    }
});

/** Ripe wheat: straw stalks with a leaf each, and pale heads of grain
 *  nodding over, a lit grain on each head's sunward side. */
export const ripeWheat = definePlantCard("ripe-wheat", (set, random) => {
    for (let stalk = 0; stalk < 6; stalk += 1) {
        const x = 1 + stalk * 2.6 + drawWhole(random, 0, 1);
        const top = drawWhole(random, 2, 5);
        const lean = random() < 0.5 ? -1 : 1;
        for (let y = top + 4; y < 16; y += 1)
            set(Math.round(x), y, thatch[y > 12 ? 3 : 4]);
        if (stalk % 2 === 1) set(Math.round(x) - lean, top + 8, thatch[3]);
        //  The head: four texels nodding toward its lean, grains lit on
        //  its top.
        for (let grain = 0; grain < 4; grain += 1) {
            const headX = Math.round(x) + (grain > 1 ? lean : 0);
            const headY = top + grain;
            set(
                headX,
                headY,
                grain === 0 ? stem[4] : thatch[grain === 1 ? 7 : 6],
            );
            set(headX + lean, headY + 1, thatch[5]);
        }
    }
});

/** Draws a carrot's fronds from its crown at (`x`, 15): stems fanning up,
 *  each with leaflets off alternate steps, `reach` texels tall. */
function drawFronds(
    set: (x: number, y: number, tone: number) => void,
    random: () => number,
    { x, reach }: { x: number; reach: number },
) {
    for (const lean of [-0.55, -0.2, 0.15, 0.5]) {
        const height = reach - drawWhole(random, 0, 2);
        for (let step = 0; step < height; step += 1) {
            const stemX = Math.round(x + lean * step);
            const stemY = 15 - step;
            set(stemX, stemY, leaves[step > height - 3 ? 4 : 3]);
            if (step > 1 && step % 2 === 0) {
                set(stemX - 1, stemY, leaves[4]);
                set(stemX + 1, stemY - 1, leaves[5]);
            }
        }
    }
}

/** Carrots in the leaf: a clump of feathery green fronds, no root yet. */
export const carrotFronds = definePlantCard("carrot-fronds", (set, random) => {
    for (const x of [4, 11]) drawFronds(set, random, { x, reach: 9 });
});

/** Ripe carrots: a wide orange top pushing out of the soil, ringed and
 *  lit on its sunward side, under a short fan of fronds, as Stardew
 *  Valley's and Hay Day's ripe carrots show the root. It stands over the
 *  card's darkened foot, so the orange reads from the default zoom. */
export const ripeCarrot = definePlantCard("ripe-carrot", (set, random) => {
    const { fire } = palette.ramps;
    for (const lean of [-0.6, -0.25, 0.1, 0.45]) {
        const height = 7 - drawWhole(random, 0, 2);
        for (let step = 0; step < height; step += 1) {
            const x = Math.round(7.5 + lean * step);
            const y = 8 - step;
            set(x, y, leaves[step > height - 3 ? 4 : 3]);
            if (step % 2 === 1) set(x + (lean < 0 ? -1 : 1), y, leaves[5]);
        }
    }
    for (let y = 8; y < 15; y += 1) {
        const half = [3, 4, 4, 4, 3, 3, 2][y - 8];
        for (let x = 8 - half; x < 8 + half; x += 1) {
            const isRing = y === 11 || y === 13;
            const isLit = x < 8 - half + 2 && y < 12;
            set(x, y, fire[isRing ? 1 : isLit ? 4 : x > 9 ? 2 : 3]);
        }
    }
});

/** Sets one texel of a plant card in a tone. */
type SetTexel = (x: number, y: number, tone: number) => void;

/** A leaf off a corn stalk: the row it leaves the stalk at, the side it
 *  arches to, how far it reaches and how hard its tip droops. */
interface CornLeaf {
    y: number;
    side: 1 | -1;
    reach: number;
    droop: number;
}

/** An ear on a corn stalk: the row its foot joins the stalk at, the side
 *  it leans to, and its length and width in texels. */
interface CornEar {
    y: number;
    side: 1 | -1;
    length: number;
    width: number;
}

/** One corn plant on a 32-texel card: its stalk's column and top row, its
 *  leaves, its ears, whether a tassel tops it, and the ramp its stalk and
 *  leaves shade from, green while it grows and straw once picked. */
interface CornPlantOptions {
    x: number;
    top: number;
    leaves: readonly CornLeaf[];
    ears: readonly CornEar[];
    tassel: boolean;
    ramp: readonly number[];
}

//  Stardew Valley's and Hay Day's corn says corn with three shapes: broad
//  leaves arching off a thick stalk, a tan tassel on top, and a yellow
//  ear in a green husk partway up. Each is drawn at least two texels
//  thick, so it holds at the play camera's distance.
/** Draws a leaf from the stalk's edge: three texels thick at its root,
 *  lit on its upper edge, rising then drooping to a one-texel tip, each
 *  step filled down from the last so a steep run leaves no gap. */
function drawCornLeaf(
    set: SetTexel,
    { x, ramp }: Pick<CornPlantOptions, "x" | "ramp">,
    leaf: CornLeaf,
) {
    const rootX = leaf.side > 0 ? x + 2 : x - 1;
    let lastY = leaf.y;
    for (let step = 0; step < leaf.reach; step += 1) {
        const px = rootX + leaf.side * step;
        const py = leaf.y - Math.round(1.2 * step - leaf.droop * step * step);
        const share = step / leaf.reach;
        const thickness = share < 0.4 ? 3 : share < 0.75 ? 2 : 1;
        const from = Math.min(py, lastY);
        const to = Math.max(py, lastY);
        for (let y = from; y <= to + thickness - 1; y += 1)
            set(
                px,
                y,
                y === from
                    ? ramp[share > 0.75 ? 3 : 4]
                    : ramp[y === to + thickness - 1 ? 2 : 3],
            );
        lastY = py;
    }
}

/** Draws an ear leaning off the stalk a texel each two rows: kernels lit
 *  on the sunward side, a green husk round its foot and a tuft of brown
 *  silk at its tip. */
function drawCornEar(set: SetTexel, x: number, ear: CornEar) {
    for (let step = 0; step < ear.length; step += 1) {
        const y = ear.y - step;
        const lean = Math.floor(step / 2);
        const left = ear.side > 0 ? x + 2 + lean : x - ear.width - lean;
        const isEnd = step === 0 || step === ear.length - 1;
        const isHusked = step < ear.length * 0.3;
        for (let across = 0; across < ear.width; across += 1) {
            if (isEnd && (across === 0 || across === ear.width - 1)) continue;
            const isLit = across === 0;
            const isShade = across === ear.width - 1;
            set(
                left + across,
                y,
                isHusked
                    ? leaves[isLit ? 4 : 3]
                    : isLit
                      ? stem[2]
                      : gold[isShade ? 2 : 3],
            );
        }
        //  The husk's open leaves on either side of the kernels.
        if (step < ear.length * 0.55) {
            set(left - 1, y, leaves[4]);
            set(left + ear.width, y, leaves[2]);
        }
    }
    const lean = Math.floor((ear.length - 1) / 2);
    const tipX = ear.side > 0 ? x + 3 + lean : x - 1 - lean;
    const tipY = ear.y - ear.length;
    set(tipX, tipY, thatch[2]);
    set(tipX + ear.side, tipY - 1, thatch[3]);
}

//  A tassel in the pale cream tones read as a flower over the field, and
//  a plume of drooping branches as a fir: a thin tan spike reads as the
//  tassel from the play camera.
/** Draws a plant from the soil: its leaves, a two-texel stalk lit on its
 *  sunward side, its ears, and a tan tassel over its top. */
function drawCornPlant(set: SetTexel, options: CornPlantOptions) {
    const { x, top, ramp } = options;
    for (const leaf of options.leaves) drawCornLeaf(set, options, leaf);
    for (let y = top; y < 32; y += 1) {
        set(x, y, ramp[y > 28 ? 2 : 4]);
        set(x + 1, y, ramp[2]);
    }
    for (const ear of options.ears) drawCornEar(set, x, ear);
    if (options.tassel)
        for (let step = 1; step <= 3; step += 1)
            set(x, top - step, step === 3 ? stem[1] : stem[0]);
}

/** What `layCornLeaves` takes: the first leaf's row, the rows between
 *  leaves, and each leaf's reach and droop. */
interface CornLeavesOptions extends Pick<CornLeaf, "reach" | "droop"> {
    from: number;
    every: number;
}

/** Lays a stalk's leaves from `from` down to the soil, `every` rows
 *  apart, turning side each time. */
function layCornLeaves(
    random: () => number,
    { from, every, reach, droop }: CornLeavesOptions,
): CornLeaf[] {
    const laid: CornLeaf[] = [];
    let side: 1 | -1 = random() < 0.5 ? -1 : 1;
    for (let y = from; y < 29; y += every) {
        laid.push({ y, side, reach: reach - drawWhole(random, 0, 2), droop });
        side = side > 0 ? -1 : 1;
    }
    return laid;
}

//  Each corn stage is the same plant on a 32-texel card, the kit's texel
//  scale at the ripe crop's 1.85 m: two texels a stalk, three a leaf's
//  root.
/** Corn knee-high: the ripe plant's stalk and arching leaves, shorter
 *  and with no ear or tassel yet. */
export const youngCorn = defineFinePlantCard("young-corn", (set, random) =>
    drawCornPlant(set, {
        x: 15,
        top: 6,
        leaves: layCornLeaves(random, {
            from: 10,
            every: 4,
            reach: 11,
            droop: 0.12,
        }),
        ears: [],
        tassel: false,
        ramp: leaves,
    }),
);

/** Ripe corn: a thick stalk, broad leaves arching off it at five heights,
 *  one large yellow cob leaning out at mid height and a tan tassel, the
 *  tall crop of Hay Day's and Stardew Valley's fields. */
export const ripeCorn = defineFinePlantCard("ripe-corn", (set, random) =>
    drawCornPlant(set, {
        x: 15,
        top: 4,
        leaves: layCornLeaves(random, {
            from: 9,
            every: 4,
            reach: 13,
            droop: 0.11,
        }),
        ears: [{ y: 20, side: 1, length: 10, width: 4 }],
        tassel: true,
        ramp: leaves,
    }),
);

//  Stardew Valley's cut wheat leaves no stubble and its tile turns back
//  to soil; a field cut by hand leaves its stalks a hand high, a pulled
//  root its hole and a picked cob its stalk, so the plot keeps the mark
//  of its harvest until the next tilling.
/** Wheat cut by the sickle: a row of short straw stalks, their cut tops
 *  pale. */
export const wheatStubble = definePlantCard("wheat-stubble", (set, random) => {
    for (let stalk = 0; stalk < 7; stalk += 1) {
        const x = 1 + stalk * 2 + drawWhole(random, 0, 1);
        const top = drawWhole(random, 10, 12);
        for (let y = top; y < 16; y += 1)
            set(x, y, thatch[y === top ? 5 : y > 13 ? 2 : 3]);
    }
});

//  Thatch's straw ramp drew a picked field as an orange autumn one: a
//  dry stalk greys toward the stems' tan.
/** The tones a dry corn plant shades from, root first, as `drawCornPlant`
 *  reads a ramp's second to fifth. */
const dryCorn = [thatch[1], thatch[1], thatch[2], stem[0], stem[1]];

/** Corn with its cobs snapped off: the ripe plant gone to straw, its
 *  tassel broken off, its leaves hanging and a pale scar where the cob
 *  was. */
export const cornStubble = defineFinePlantCard(
    "corn-stubble",
    (set, random) => {
        drawCornPlant(set, {
            x: 15,
            top: 7,
            leaves: layCornLeaves(random, {
                from: 11,
                every: 4,
                reach: 11,
                droop: 0.17,
            }),
            ears: [],
            tassel: false,
            ramp: dryCorn,
        });
        set(17, 18, stem[2]);
        set(17, 19, stem[1]);
    },
);

/** A row a root crop was pulled from: two holes of dark soil, crumbs of
 *  turned earth round each. */
export const pulledRow = definePlantCard("pulled-row", (set) => {
    for (const middle of [4, 11]) {
        for (let x = middle - 3; x <= middle + 3; x += 1)
            set(x, 14, soil[Math.abs(x - middle) === 3 ? 5 : 4]);
        for (let x = middle - 2; x <= middle + 2; x += 1) {
            set(x, 15, soil[Math.abs(x - middle) < 2 ? 0 : 2]);
            set(x, 13, soil[6]);
        }
        set(middle - 4, 15, soil[5]);
        set(middle + 4, 15, soil[5]);
    }
});

/** A thistle: a rosette of broad spiny leaves, lit on their tops, and
 *  two stalks with pink heads that catch the sun from the default zoom,
 *  the weed a fallow patch fills with. */
export const thistle = definePlantCard("thistle", (set, random) => {
    //  Each leaf from the root to its tip, two texels thick, darker at
    //  its root and lit along its upper edge, with a spine off each step.
    for (const [tipX, tipY] of [
        [0, 12],
        [15, 11],
        [2, 8],
        [14, 7],
        [5, 6],
        [11, 5],
    ] as const)
        for (let share = 0; share <= 1; share += 1 / 10) {
            const x = Math.round(7.5 + (tipX - 7.5) * share);
            const y = Math.round(15 + (tipY - 15) * share);
            set(x, y + 1, leaves[2]);
            set(x, y, leaves[share < 0.35 ? 3 : 4]);
            set(x, y - 1, leaves[5]);
            if (Math.round(share * 10) % 3 === 0) set(x, y - 2, leaves[4]);
        }
    for (const stalkX of [6, 10]) {
        const top = drawWhole(random, 1, 3);
        for (let y = top + 2; y < 13; y += 1) set(stalkX, y, leaves[2]);
        for (const [dx, dy, tone] of [
            [0, -1, bud[2]],
            [1, -1, bud[2]],
            [-1, 0, bud[1]],
            [0, 0, bud[2]],
            [1, 0, bud[2]],
            [2, 0, bud[1]],
            [0, 1, bud[1]],
            [1, 1, bud[0]],
            [-1, 2, leaves[3]],
            [2, 2, leaves[3]],
        ] as const)
            set(stalkX + dx, top + dy, tone);
    }
});

/** A dock weed: broad pale-veined leaves and a seed spike gone gold. */
export const dock = definePlantCard("dock", (set, random) => {
    for (const [left, right, top] of [
        [1, 7, 7],
        [8, 15, 6],
        [4, 11, 9],
    ] as const)
        for (let y = top; y < 16; y += 1) {
            const middle = (left + right) / 2;
            const half =
                ((right - left) / 2) *
                sine(((y - top + 1) / (17 - top)) * Math.PI);
            for (
                let x = Math.round(middle - half);
                x <= Math.round(middle + half);
                x += 1
            )
                set(
                    x,
                    y,
                    x === Math.round(middle)
                        ? leaves[4]
                        : leaves[y > 12 ? 1 : 2],
                );
        }
    const spike = drawWhole(random, 1, 2);
    for (let y = spike; y < 9; y += 1)
        set(12, y, y % 2 === 0 ? gold[3] : gold[2]);
});

/** A stump's sawn top a metre a repeat: rings of pale wood round a dark
 *  heart, and a crack or two out from it. */
export const stumpTop = definePixelTexture({
    name: "stump-top",
    width: 16,
    height: 16,
    normalScale: 0.6,
    variation: TextureVariation.None,
    paint: ({ size: [width, height], color, height: bump, random }) => {
        for (let y = 0; y < height; y += 1)
            for (let x = 0; x < width; x += 1) {
                const reach = measureLength(x - 7.5, y - 7.5);
                const ring = Math.floor(reach * 0.9 + random() * 0.4);
                color.setPixel(
                    x,
                    y,
                    reach < 1.5 ? wood[2] : wood[ring % 2 === 0 ? 5 : 4],
                );
                bump.setPixel(x, y, ring % 2 === 0 ? 1 : 0.6);
            }
        for (let crack = 0; crack < 2; crack += 1) {
            const angle = random() * Math.PI * 2;
            for (let step = 2; step < 7; step += 1) {
                const x = Math.round(7.5 + cosine(angle) * step);
                const y = Math.round(7.5 + sine(angle) * step);
                color.setPixel(x, y, wood[1]);
                bump.setPixel(x, y, 0);
            }
        }
    },
});
