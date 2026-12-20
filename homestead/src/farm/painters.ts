import {
    defineFinePlantCard,
    definePlantCard,
} from "../kits/diorama-village/painters/nature";
import { palette } from "../kits/diorama-village/palette";
import {
    drawFineOutlined,
    drawOutlined,
} from "../kits/diorama-village/painters/tools";

//  The pickups' cards at the kit's 16 texels a metre, from its ramps, and
//  a harvest's goods on fine cards near the drawn cast's texel scale; the
//  kit's crop painters draw the plot's stages.

/** A sheaf of cut wheat, its stalks bound at the waist with twine and
 *  its grain heads fanned over the band, in a dark outline. */
export const sheaf = defineFinePlantCard("sheaf", (set) => {
    const { thatch, wood } = palette.ramps;
    const texels = new Map<number, number>();
    const put = (x: number, y: number, tone: number) =>
        texels.set(Math.round(y) * 32 + Math.round(x), tone);
    //  Eleven stalks, fanned from the band: each one's top, waist and foot.
    for (let stalk = 0; stalk < 11; stalk += 1) {
        const top = { x: 5 + stalk * 2.2, y: 3 + Math.abs(stalk - 5) * 0.7 };
        const waist = 13 + stalk * 0.6;
        const foot = 8 + stalk * 1.6;
        const isLit = stalk < 5;
        for (let y = Math.round(top.y); y < 19; y += 1) {
            const share = (y - top.y) / (19 - top.y);
            const x = top.x + (waist - top.x) * share;
            const isHead = y - top.y < 6;
            if (isHead) {
                //  A head: kernels two texels wide, lit on its left.
                put(x, y, thatch[(y + stalk) % 2 === 0 ? 5 : 4]);
                put(x + 1, y, thatch[isLit ? 4 : 3]);
            } else put(x, y, thatch[stalk % 2 === 0 ? 4 : 3]);
        }
        put(top.x, top.y - 1, thatch[5]);
        for (let y = 22; y < 30; y += 1) {
            const x = waist + ((foot - waist) * (y - 22)) / 7;
            put(x, y, thatch[y > 27 ? 2 : stalk % 2 === 0 ? 3 : 2]);
        }
    }
    //  The twine band and its knot.
    for (let x = 12; x <= 20; x += 1) {
        put(x, 19, wood[4]);
        put(x, 20, wood[3]);
        put(x, 21, wood[2]);
    }
    put(15, 22, wood[3]);
    put(16, 23, wood[2]);
    drawFineOutlined(set, texels, wood[0]);
});

/** A gold coin face on, its rim darker and a glint at its top left. */
export const coin = definePlantCard("coin", (set) => {
    const { gold } = palette.ramps;
    for (let y = 3; y < 13; y += 1)
        for (let x = 3; x < 13; x += 1) {
            const dx = x - 7.5;
            const dy = y - 7.5;
            const reach = dx * dx + dy * dy;
            if (reach > 25) continue;
            const isRim = reach > 15;
            set(x, y, gold[isRim ? 2 : dx + dy < -2 ? 4 : 3]);
        }
    set(5, 5, gold[5]);
    set(6, 5, gold[5]);
    set(5, 6, gold[5]);
    for (let y = 6; y < 10; y += 1) set(8, y, gold[2]);
});

/** A prize rosette, the reputation a filled request earns: a red ring of
 *  pleats about a gold middle, two tails below, in a dark outline, as
 *  a fair's ribbon reads. */
export const rosette = definePlantCard("rosette", (set) => {
    const { poppy, gold } = palette.ramps;
    const texels = new Map<number, number>();
    //  The tails, either side of the middle, under the ring.
    for (let y = 9; y < 15; y += 1) {
        texels.set(y * 16 + 6 - (y > 12 ? 1 : 0), poppy[1]);
        texels.set(y * 16 + 9 + (y > 12 ? 1 : 0), poppy[1]);
    }
    for (let y = 1; y < 11; y += 1)
        for (let x = 3; x < 13; x += 1) {
            const dx = x - 7.5;
            const dy = y - 5.5;
            const reach = dx * dx + dy * dy;
            if (reach > 22) continue;
            const isMiddle = reach < 6;
            //  Pleats: every other eighth round the ring a shade darker.
            const pleat = Math.abs(dx) > Math.abs(dy) !== dx * dy > 0;
            texels.set(
                y * 16 + x,
                isMiddle ? gold[dx + dy < -1 ? 4 : 3] : poppy[pleat ? 2 : 3],
            );
        }
    drawOutlined(set, texels, poppy[0]);
});

//  A log, a stone, a sack and a loaf fly on fine cards, as a harvest's
//  goods do, so their texels sit near the drawn farmer's rather than at
//  twice its size, and each is lit brighter than the meadow it flies
//  over, as Stardew Valley's dropped wood and stone read pale on the grass.

/** A split log lying across: its bark lit along its top and grained, its
 *  cut end a pale oval of rings to the right, in a dark outline. */
export const log = defineFinePlantCard("log", (set) => {
    const { bark, wood } = palette.ramps;
    const texels = new Map<number, number>();
    //  The body, rounded at its left end, from x 3 to the cut end at 25.
    for (let y = 10; y < 23; y += 1)
        for (let x = 3; x < 26; x += 1) {
            const dy = (y - 16) / 6.5;
            if (x < 6 && ((x - 6) / 3) ** 2 + dy * dy > 1) continue;
            const isGrain = (x * 3 + y * 7) % 11 === 0 && y > 11 && y < 21;
            texels.set(
                y * 32 + x,
                isGrain
                    ? wood[2]
                    : wood[y < 12 ? 5 : y < 17 ? 4 : y < 21 ? 3 : 2],
            );
        }
    //  The cut end, its bark rim, its rings and its heart.
    for (let y = 9; y < 24; y += 1)
        for (let x = 20; x < 31; x += 1) {
            const dx = (x - 25.5) / 4.6;
            const dy = (y - 16) / 6.8;
            const reach = Math.sqrt(dx * dx + dy * dy);
            if (reach > 1) continue;
            texels.set(
                y * 32 + x,
                reach > 0.82
                    ? wood[3]
                    : reach < 0.15 || Math.abs(reach - 0.5) < 0.08
                      ? bark[3]
                      : bark[4],
            );
        }
    drawFineOutlined(set, texels, bark[0]);
});

/** The corners of a broken chunk of stone, clockwise from its top left. */
const stoneCorners = [
    [9, 9],
    [21, 7],
    [28, 13],
    [27, 22],
    [14, 26],
    [4, 19],
] as const;

/** Whether (x, y) lies inside the polygon `corners`, by the even-odd rule. */
function isInside(
    corners: readonly (readonly [number, number])[],
    x: number,
    y: number,
) {
    let isIn = false;
    corners.forEach(([toX, toY], index) => {
        const [fromX, fromY] = corners.at(index - 1) ?? corners[0];
        if (
            fromY > y !== toY > y &&
            x < fromX + ((y - fromY) * (toX - fromX)) / (toY - fromY)
        )
            isIn = !isIn;
    });
    return isIn;
}

/** A broken chunk of grey stone: its top face sunlit with a glint, its
 *  front in the light, its right side in shade and its foot dark, in a
 *  dark outline. */
export const stone = defineFinePlantCard("stone", (set) => {
    const { birch, boulder, cream } = palette.ramps;
    const texels = new Map<number, number>();
    for (let y = 0; y < 32; y += 1)
        for (let x = 0; x < 32; x += 1) {
            if (!isInside(stoneCorners, x + 0.5, y + 0.5)) continue;
            //  The ridge between the top and the front, and the edge
            //  between the front and the right side.
            const isTop = y < 14 - (x - 16) * 0.2;
            const isRight = x > 21 + (y - 13) * 0.25;
            const isFoot = y > 22 - (x - 16) * 0.1;
            texels.set(
                y * 32 + x,
                isTop ? birch[1] : boulder[isFoot ? 2 : isRight ? 3 : 4],
            );
        }
    for (const [x, y] of [
        [11, 11],
        [12, 11],
        [12, 10],
    ] as const)
        texels.set(y * 32 + x, cream[2]);
    drawFineOutlined(set, texels, boulder[0]);
});

//  Broad patches on a warm rock, as the seam paints them and as Stardew
//  Valley's and Minecraft's copper ores show their metal, read at a
//  card's 20 px beside the stone's grey.
/** A lump of warm brown rock with three broad copper patches, rust at
 *  their rims and gold at their middles, a fleck of green verdigris and
 *  gold glints, in a dark outline. */
export const copperOre = defineFinePlantCard("copper-ore", (set) => {
    const { brick, dirt, glowcap, gold } = palette.ramps;
    const texels = new Map<number, number>();
    for (let y = 0; y < 32; y += 1)
        for (let x = 0; x < 32; x += 1) {
            if (!isInside(stoneCorners, x + 0.5, y + 0.5)) continue;
            const isTop = y < 14 - (x - 16) * 0.2;
            const isRight = x > 21 + (y - 13) * 0.25;
            const isFoot = y > 22 - (x - 16) * 0.1;
            texels.set(
                y * 32 + x,
                dirt[isTop ? 5 : isFoot ? 2 : isRight ? 3 : 4],
            );
        }
    //  Each patch: its centre and radius in texels, on the top and the
    //  front, so the lit and the shaded sides both show metal. Its rim
    //  wobbles, so it reads as a broken seam rather than a drop.
    for (const [middleX, middleY, radius, turn] of [
        [12, 18, 3.8, 0],
        [19, 11, 3.2, 2],
        [21, 20, 2.8, 4],
    ] as const)
        for (let y = 0; y < 32; y += 1)
            for (let x = 0; x < 32; x += 1) {
                const offsetX = x + 0.5 - middleX;
                const offsetY = y + 0.5 - middleY;
                const wobble =
                    1 + 0.3 * Math.sin(Math.atan2(offsetY, offsetX) * 3 + turn);
                const reach = Math.hypot(offsetX, offsetY) / (radius * wobble);
                if (reach > 1 || !texels.has(y * 32 + x)) continue;
                texels.set(
                    y * 32 + x,
                    reach < 0.35 ? gold[2] : reach < 0.7 ? gold[1] : brick[4],
                );
            }
    for (const [x, y, tone] of [
        [11, 17, gold[3]],
        [18, 10, gold[3]],
        [24, 15, gold[3]],
        [8, 12, glowcap[2]],
        [9, 12, glowcap[3]],
        [16, 23, glowcap[2]],
    ] as const)
        if (texels.has(y * 32 + x)) texels.set(y * 32 + x, tone);
    drawFineOutlined(set, texels, dirt[0]);
});

/** A lump of coal, near black with a blue-grey sheen on its facets and
 *  a few bright glints, as the workings' coal seams give it, in a dark
 *  outline. */
export const coal = defineFinePlantCard("coal", (set) => {
    const { slate, daisy } = palette.ramps;
    const texels = new Map<number, number>();
    for (let y = 0; y < 32; y += 1)
        for (let x = 0; x < 32; x += 1) {
            if (!isInside(stoneCorners, x + 0.5, y + 0.5)) continue;
            const isTop = y < 14 - (x - 16) * 0.2;
            const isRight = x > 21 + (y - 13) * 0.25;
            //  Facets: the top catches the light, the right face less, and
            //  a band across the front shows the broken grain.
            const isFacet = (x + y * 2) % 9 < 3;
            texels.set(
                y * 32 + x,
                slate[isTop ? 3 : isFacet ? 2 : isRight ? 0 : 1],
            );
        }
    for (const [x, y] of [
        [12, 11],
        [18, 10],
        [14, 17],
        [20, 19],
    ] as const)
        if (texels.has(y * 32 + x)) texels.set(y * 32 + x, daisy[2]);
    drawFineOutlined(set, texels, slate[0]);
});

/** A lump of iron ore, grey-violet rock with pale silver flecks and a
 *  rusty streak, as the drift's seams give it, in a dark outline. */
export const ironOre = defineFinePlantCard("iron-ore", (set) => {
    const { caveRock, daisy, brick } = palette.ramps;
    const texels = new Map<number, number>();
    for (let y = 0; y < 32; y += 1)
        for (let x = 0; x < 32; x += 1) {
            if (!isInside(stoneCorners, x + 0.5, y + 0.5)) continue;
            const isTop = y < 14 - (x - 16) * 0.2;
            const isRight = x > 21 + (y - 13) * 0.25;
            texels.set(y * 32 + x, caveRock[isTop ? 5 : isRight ? 3 : 4]);
        }
    //  A rusty streak down the front, and the silver flecks.
    for (let y = 14; y <= 22; y += 1)
        if (texels.has(y * 32 + 15)) texels.set(y * 32 + 15, brick[3]);
    for (const [x, y] of [
        [11, 11],
        [18, 9],
        [13, 17],
        [20, 16],
        [22, 20],
        [10, 15],
    ] as const)
        if (texels.has(y * 32 + x)) texels.set(y * 32 + x, daisy[3]);
    drawFineOutlined(set, texels, caveRock[0]);
});

/** Three glowcaps, teal domes over pale stems, as the drift's grotto
 *  grows them, in a dark outline. */
export const glowcaps = defineFinePlantCard("glowcaps", (set) => {
    const { glowcap, daisy } = palette.ramps;
    const texels = new Map<number, number>();
    for (const [middle, top, radius] of [
        [11, 12, 6],
        [21, 9, 5],
        [18, 18, 4],
    ] as const) {
        //  The stem, then the dome over it.
        for (let y = top; y <= 27; y += 1)
            for (let x = middle - 1; x <= middle; x += 1)
                texels.set(y * 32 + x, daisy[y > 24 ? 1 : 2]);
        for (let y = top - radius; y <= top; y += 1)
            for (let x = middle - radius; x <= middle + radius; x += 1) {
                const across = (x - middle + 0.5) / radius;
                const up = (top - y) / radius;
                if (across * across + up * up > 1) continue;
                const lit = across < -0.2 && up > 0.4;
                texels.set(y * 32 + x, glowcap[lit ? 4 : up > 0.3 ? 3 : 2]);
            }
    }
    drawFineOutlined(set, texels, glowcap[0]);
});

/** The corners of a cut gem seen from above, clockwise from its top. */
const gemCorners = [
    [16, 5],
    [26, 12],
    [22, 26],
    [10, 26],
    [6, 12],
] as const;

/** A cut gem of `ramp`'s colours, its table lit and its facets shaded, in
 *  a dark outline. */
function paintGem(
    set: Parameters<Parameters<typeof defineFinePlantCard>[1]>[0],
    ramp: readonly number[],
) {
    const texels = new Map<number, number>();
    for (let y = 0; y < 32; y += 1)
        for (let x = 0; x < 32; x += 1) {
            if (!isInside(gemCorners, x + 0.5, y + 0.5)) continue;
            const isTable = y >= 10 && y <= 16 && x >= 11 && x <= 21;
            const isLeft = x < 16 - (y - 12) * 0.3;
            texels.set(
                y * 32 + x,
                ramp[isTable ? 3 : y < 10 ? 2 : isLeft ? 2 : 1],
            );
        }
    for (const [x, y] of [
        [13, 11],
        [14, 11],
        [13, 12],
    ] as const)
        texels.set(y * 32 + x, ramp[ramp.length - 1]);
    drawFineOutlined(set, texels, ramp[0]);
}

/** A cut ruby, deep red with a bright table. */
export const ruby = defineFinePlantCard("ruby", (set) =>
    paintGem(set, palette.ramps.poppy),
);

/** A shard of amethyst, violet with a pale glint. */
export const amethyst = defineFinePlantCard("amethyst", (set) => {
    const { amethyst: ramp } = palette.ramps;
    const texels = new Map<number, number>();
    //  Three crystals leaning out from one foot.
    for (const [footX, lean, length, width] of [
        [16, 0, 20, 4],
        [12, -0.45, 14, 3],
        [20, 0.45, 13, 3],
    ] as const)
        for (let step = 0; step <= length; step += 1) {
            const y = 27 - step;
            const middle = footX + lean * step;
            const half = step > length - width ? length - step : width;
            for (let x = Math.round(middle - half); x <= middle + half; x += 1)
                texels.set(
                    y * 32 + x,
                    ramp[x < middle ? 4 : x < middle + half / 2 ? 3 : 2],
                );
        }
    drawFineOutlined(set, texels, ramp[0]);
});

/** A fossil, a spiral shell set in a pale stone. */
export const fossil = defineFinePlantCard("fossil", (set) => {
    const { cream, bark } = palette.ramps;
    const texels = new Map<number, number>();
    for (let y = 0; y < 32; y += 1)
        for (let x = 0; x < 32; x += 1)
            if (isInside(stoneCorners, x + 0.5, y + 0.5))
                texels.set(y * 32 + x, cream[y < 13 ? 2 : 1]);
    //  The shell's spiral, from its middle out.
    for (let turn = 0; turn < 3.4 * Math.PI; turn += 0.12) {
        const radius = 1 + turn * 0.8;
        const x = Math.round(16 + Math.cos(turn) * radius);
        const y = Math.round(16 + Math.sin(turn) * radius * 0.85);
        if (texels.has(y * 32 + x)) texels.set(y * 32 + x, bark[2]);
    }
    drawFineOutlined(set, texels, bark[0]);
});

/** A sack of flour, cream canvas tied at the neck with twine, a dusting
 *  of white over its top, in a dark outline. */
export const flourSack = defineFinePlantCard("flour-sack", (set) => {
    const { cream, thatch, wood } = palette.ramps;
    const texels = new Map<number, number>();
    //  Each row's half width about the sack's middle at x 16: a neck and
    //  its ruffle at the top, bellying out to a flat foot.
    const halves = [
        3, 2, 2, 2, 3, 5, 7, 8, 9, 9.5, 10, 10, 10.5, 10.5, 10.5, 10.5, 10.5,
        10, 10, 9,
    ];
    halves.forEach((half, row) => {
        const y = row + 5;
        for (let x = Math.ceil(16 - half); x <= 16 + half; x += 1) {
            const isLit = x < 14 && row > 4;
            texels.set(
                y * 32 + x,
                cream[isLit ? 3 : row > 17 || x > 23 ? 1 : 2],
            );
        }
    });
    //  The twine round the neck, and a dusting of flour over the ruffle.
    for (let x = 13; x <= 19; x += 1) texels.set(8 * 32 + x, thatch[3]);
    for (const x of [14, 16, 18]) texels.set(5 * 32 + x, cream[3]);
    drawFineOutlined(set, texels, wood[0]);
});

/** A burlap sack slung on the back, its neck tied and folded over, a
 *  patch sewn on its belly and a strap over its shoulder, in a dark
 *  outline: the load the farmer carries, drawn larger as the bag fills. */
export const backSack = defineFinePlantCard("back-sack", (set) => {
    const { thatch, bark, wood } = palette.ramps;
    const texels = new Map<number, number>();
    //  Each row's half width about the sack's middle at x 16: a folded neck
    //  at the top, bellying out round to its foot.
    const halves = [
        2, 3, 3, 4, 6, 8, 9, 10, 10.5, 11, 11, 11.5, 11.5, 11.5, 11.5, 11, 11,
        10.5, 10, 9, 7.5, 5,
    ];
    halves.forEach((half, row) => {
        const y = row + 5;
        for (let x = Math.ceil(16 - half); x <= 16 + half; x += 1) {
            //  Lit up its left, shaded down its right and under its belly,
            //  with a weave of darker texels across the burlap.
            const isLit = x < 13 && row > 3 && row < 19;
            const isShade = x > 22 || row > 18;
            const isWeave = (x + row) % 4 === 0;
            texels.set(
                y * 32 + x,
                thatch[isLit ? 3 : isShade ? 1 : isWeave ? 1 : 2],
            );
        }
    });
    //  The twine at the neck, the patch on the belly, and the strap
    //  running from the neck over the shoulder off its right.
    for (let x = 14; x <= 18; x += 1) texels.set(8 * 32 + x, bark[2]);
    for (let y = 16; y <= 19; y += 1)
        for (let x = 9; x <= 12; x += 1)
            texels.set(y * 32 + x, bark[y === 16 || x === 9 ? 3 : 2]);
    for (let step = 0; step < 9; step += 1) {
        texels.set((9 + step) * 32 + 19 + step, bark[1]);
        texels.set((9 + step) * 32 + 20 + step, bark[2]);
    }
    drawFineOutlined(set, texels, wood[0]);
});

/** A baked loaf lying across, its crust golden, lit along its top and
 *  scored three times, in a dark outline. */
export const loaf = defineFinePlantCard("loaf", (set) => {
    const { thatch, wood } = palette.ramps;
    const texels = new Map<number, number>();
    for (let y = 9; y < 25; y += 1)
        for (let x = 2; x < 31; x += 1) {
            const dx = (x - 16) / 13.5;
            const dy = (y - 17) / 7.5;
            if (dx * dx + dy * dy > 1) continue;
            texels.set(
                y * 32 + x,
                thatch[y < 12 ? 5 : y > 20 ? 2 : y > 17 ? 3 : 4],
            );
        }
    //  Three scores slanting across the top, each lit below its cut.
    for (const x of [9, 15, 21])
        for (let step = 0; step < 4; step += 1) {
            texels.set((11 + step) * 32 + x + step, thatch[2]);
            texels.set((12 + step) * 32 + x + step, thatch[5]);
        }
    drawFineOutlined(set, texels, wood[0]);
});

/** A pulled carrot lying aslant: an orange root tapering to its tip,
 *  ringed darker, lit along its top, under a tuft of fronds, in a dark
 *  outline. */
export const carrot = defineFinePlantCard("carrot", (set) => {
    const { fire, leaves, wood } = palette.ramps;
    const texels = new Map<number, number>();
    const put = (x: number, y: number, tone: number) =>
        texels.set(Math.round(y) * 32 + Math.round(x), tone);
    //  The root from its shoulder at (10, 12) to its tip at (27, 28).
    for (let step = 0; step <= 20; step += 1) {
        const x = 10 + step * 0.85;
        const y = 12 + step * 0.8;
        const half = Math.round(4 * (1 - step / 22));
        const isRing = step % 4 === 3;
        for (let across = -half; across <= half; across += 1) {
            const side = across / Math.max(half, 1);
            put(
                x - across * 0.7,
                y + across * 0.7,
                fire[side < -0.4 ? 4 : isRing || side > 0.5 ? 2 : 3],
            );
        }
    }
    //  The fronds, each a stalk out of the shoulder and its leaflets.
    const fronds = [
        [2, 4],
        [5, 1],
        [10, 2],
        [1, 9],
    ] as const;
    fronds.forEach(([tipX, tipY], frond) => {
        for (let step = 0; step <= 8; step += 1) {
            const x = 10 + ((tipX - 10) * step) / 8;
            const y = 11 + ((tipY - 11) * step) / 8;
            put(x, y, leaves[frond % 2 === 0 ? 3 : 2]);
            if (step > 2 && step % 2 === 0) {
                put(x - 1, y, leaves[4]);
                put(x + 1, y - 1, leaves[3]);
            }
        }
    });
    drawFineOutlined(set, texels, wood[0]);
});

/** An ear of corn: rows of yellow kernels, lit on the left, its silk
 *  at its tip, in a husk of green leaves open at its foot, in a dark
 *  outline. */
export const cornEar = defineFinePlantCard("corn-ear", (set) => {
    const { gold, leaves, thatch, wood } = palette.ramps;
    const texels = new Map<number, number>();
    const put = (x: number, y: number, tone: number) =>
        texels.set(Math.round(y) * 32 + Math.round(x), tone);
    //  The ear, rounded at its tip and widest above the husk.
    for (let y = 4; y < 25; y += 1) {
        const half = y < 6 ? 2 : y < 9 ? 3 : 4;
        for (let x = 16 - half; x < 16 + half; x += 1) {
            const isLit = x < 15;
            const isSeam = (x - 16 + half) % 2 === 1 && y % 2 === 0;
            put(x, y, gold[isSeam ? 1 : isLit ? 3 : 2]);
        }
    }
    //  The silk, out of its tip.
    for (const [x, y] of [
        [15, 3],
        [16, 2],
        [17, 3],
        [16, 1],
        [14, 2],
    ] as const)
        put(x, y, thatch[y < 2 ? 3 : 4]);
    //  The husk: a leaf each side, from the ear's middle out to its foot,
    //  and the wrap over the ear's foot.
    for (let y = 14; y < 31; y += 1) {
        const out = (y - 14) * 0.45;
        for (let across = 0; across < 2; across += 1) {
            put(11 - out + across, y, leaves[across === 0 ? 2 : 3]);
            put(20 + out - across, y, leaves[across === 0 ? 1 : 2]);
        }
    }
    for (let y = 22; y < 30; y += 1)
        for (let x = 13; x < 19; x += 1)
            put(x, y, leaves[x < 15 ? 4 : y > 26 ? 2 : 3]);
    drawFineOutlined(set, texels, wood[0]);
});

/** A tin watering can side on, its spout reaching up to the right with
 *  a rose at its tip and its handle arched over the top, lit at its top
 *  left, in a dark outline. */
export const wateringCan = definePlantCard("watering-can", (set) => {
    const { iron, bluebell } = palette.ramps;
    const texels = new Map<number, number>();
    //  The body's rows, 6 to 13, from x 2 to 9: a drum with a lighter top.
    for (let y = 6; y <= 13; y += 1)
        for (let x = 2; x <= 9; x += 1)
            texels.set(
                y * 16 + x,
                bluebell[y === 6 ? 3 : x <= 3 ? 2 : y >= 12 ? 0 : 1],
            );
    //  The handle's arch over the body.
    for (const [x, y] of [
        [3, 5],
        [3, 4],
        [4, 3],
        [5, 3],
        [6, 3],
        [7, 3],
        [8, 4],
        [8, 5],
    ] as const)
        texels.set(y * 16 + x, iron[3]);
    //  The spout from the body's foot up to its rose.
    for (const [x, y] of [
        [10, 11],
        [11, 10],
        [12, 9],
        [13, 8],
    ] as const)
        texels.set(y * 16 + x, bluebell[2]);
    for (const [x, y] of [
        [13, 6],
        [14, 7],
        [14, 6],
    ] as const)
        texels.set(y * 16 + x, iron[3]);
    drawOutlined(set, texels, iron[0]);
});

/** A tree seed: an acorn, its brown nut lit at its top left under a
 *  rough cap and a stalk, in a dark outline. */
export const acorn = definePlantCard("acorn", (set) => {
    const { bark, wood } = palette.ramps;
    const texels = new Map<number, number>();
    //  The nut, an egg narrowing to its tip, each row's first and last.
    const nut = [
        [5, 10],
        [5, 10],
        [5, 10],
        [6, 9],
        [7, 8],
    ] as const;
    nut.forEach(([first, last], row) => {
        const y = row + 8;
        for (let x = first; x <= last; x += 1)
            texels.set(
                y * 16 + x,
                wood[x - first < 2 && row < 3 ? 4 : row > 2 ? 2 : 3],
            );
    });
    //  The cap, wider than the nut, and its stalk.
    for (let x = 4; x <= 11; x += 1) {
        texels.set(6 * 16 + x, bark[x % 2 === 0 ? 3 : 2]);
        texels.set(7 * 16 + x, bark[x % 2 === 0 ? 2 : 1]);
    }
    for (let x = 5; x <= 10; x += 1) texels.set(5 * 16 + x, bark[3]);
    texels.set(4 * 16 + 8, bark[2]);
    texels.set(3 * 16 + 9, bark[2]);
    drawOutlined(set, texels, bark[0]);
});

/** A brown hen's egg standing on its broad end, lit at its top left, in
 *  a dark outline. */
export const egg = definePlantCard("egg", (set) => {
    const { cream, wood } = palette.ramps;
    const texels = new Map<number, number>();
    for (let y = 4; y < 14; y += 1)
        for (let x = 4; x < 12; x += 1) {
            //  Narrower over its middle at y 9, as an egg's top is.
            const radiusY = y < 9 ? 5 : 4.2;
            const dx = (x - 7.5) / 3.6;
            const dy = (y - 9) / radiusY;
            if (dx * dx + dy * dy > 1) continue;
            const light = -dx * 0.6 - dy;
            texels.set(
                y * 16 + x,
                light > 0.9
                    ? cream[3]
                    : light > 0.2
                      ? cream[2]
                      : light > -0.6
                        ? wood[5]
                        : wood[4],
            );
        }
    drawOutlined(set, texels, wood[0]);
});

/** A wooden pail of milk: staves bound by two iron hoops, the milk's
 *  white top over its rim and a rope handle, in a dark outline. */
export const milkPail = definePlantCard("milk-pail", (set) => {
    const { cream, iron, wood } = palette.ramps;
    const texels = new Map<number, number>();
    //  The pail tapers a texel from its rim at row 6 to its foot at 13.
    for (let y = 6; y <= 13; y += 1) {
        const inset = y > 10 ? 1 : 0;
        for (let x = 3 + inset; x <= 12 - inset; x += 1) {
            const isHoop = y === 7 || y === 12;
            const isSeam = x % 3 === 0;
            texels.set(
                y * 16 + x,
                isHoop ? iron[x < 6 ? 3 : 2] : wood[x < 6 ? 5 : isSeam ? 3 : 4],
            );
        }
    }
    //  The milk's top, lit to the left, inside the rim.
    for (let x = 4; x <= 11; x += 1)
        texels.set(5 * 16 + x, cream[x < 7 ? 3 : 2]);
    //  The rope handle's arch.
    for (const [x, y] of [
        [3, 5],
        [3, 4],
        [4, 3],
        [5, 2],
        [6, 2],
        [7, 2],
        [8, 2],
        [9, 2],
        [10, 2],
        [11, 3],
        [12, 4],
        [12, 5],
    ] as const)
        texels.set(y * 16 + x, wood[3]);
    drawOutlined(set, texels, wood[0]);
});

/** What a picked fruit's card paints: its ramp, darkest first, and its
 *  shape's half width on each row down from its shoulder at row 9. */
interface FruitShape {
    ramp: readonly number[];
    rows: readonly number[];
}

/** One fruit on its stalk with a leaf, lit at its upper left, in a dark
 *  outline, as the kit's clusters draw three. */
function drawFruit(
    set: (x: number, y: number, tone: number) => void,
    { ramp, rows }: FruitShape,
) {
    const { bark, leaves } = palette.ramps;
    const texels = new Map<number, number>();
    const middle = 16;
    rows.forEach((half, row) => {
        const y = 9 + row;
        const height = rows.length / 2;
        for (let x = Math.ceil(middle - half); x <= middle + half; x += 1) {
            const light = -(x - middle) / half - (row - height) / height;
            texels.set(
                y * 32 + x,
                ramp[light > 1.1 ? 3 : light > 0 ? 2 : light > -1 ? 1 : 0],
            );
        }
    });
    //  The stalk out of its top, and a leaf to its right.
    for (const [x, y] of [
        [16, 8],
        [16, 7],
        [17, 6],
        [17, 5],
    ] as const)
        texels.set(y * 32 + x, bark[2]);
    for (const [x, y, tone] of [
        [18, 6, 3],
        [19, 5, 4],
        [20, 5, 3],
        [21, 5, 3],
        [19, 6, 2],
        [20, 6, 2],
        [22, 4, 3],
    ] as const)
        texels.set(y * 32 + x, leaves[tone]);
    drawFineOutlined(set, texels, bark[0]);
}

/** A red apple, round with a dip at its stalk. */
export const apple = defineFinePlantCard("apple", (set) =>
    drawFruit(set, {
        ramp: palette.ramps.poppy,
        rows: [4, 7, 8.5, 9.5, 10, 10, 10, 10, 9.5, 9, 8.5, 7.5, 6, 4],
    }),
);

/** A yellow-green pear, narrow at its top and full at its foot. */
export const pear = defineFinePlantCard("pear", (set) =>
    drawFruit(set, {
        ramp: palette.ramps.grassYellow.slice(3),
        rows: [2, 3, 3.5, 4, 4, 4.5, 5.5, 7, 8, 9, 9.5, 9.5, 9.5, 9, 8, 6.5, 4],
    }),
);

/** An apple pie in its dish, seen from above at the camera's tilt: a
 *  crimped golden rim round a lattice over amber apple, lit at its upper
 *  left, on a cream dish, in a dark outline. */
export const applePie = defineFinePlantCard("apple-pie", (set) => {
    const { cream, gold, thatch, wood } = palette.ramps;
    const texels = new Map<number, number>();
    const put = (x: number, y: number, tone: number) =>
        texels.set(y * 32 + x, tone);
    const middle = { x: 16, y: 17, across: 13.5, deep: 7.5 };
    //  The dish's side, a band under the near half of the top.
    for (let x = 3; x <= 29; x += 1) {
        const dx = (x - middle.x) / middle.across;
        if (Math.abs(dx) > 1) continue;
        const rim = middle.y + Math.round(middle.deep * Math.sqrt(1 - dx * dx));
        for (let y = rim; y <= rim + 3; y += 1)
            put(x, y, cream[x < middle.x - 4 ? 2 : 1]);
    }
    //  The top: a crimped rim, then the lattice's strips, foreshortened
    //  to the tilt, over the filling.
    for (let y = 9; y <= 25; y += 1)
        for (let x = 2; x <= 30; x += 1) {
            const dx = (x - middle.x) / middle.across;
            const dy = (y - middle.y) / middle.deep;
            const reach = dx * dx + dy * dy;
            if (reach > 1) continue;
            const crust = thatch[dx + dy < -0.5 ? 5 : 4];
            if (reach > 0.6) put(x, y, (x + y) % 3 === 0 ? thatch[3] : crust);
            else if ((x + 2 * y) % 7 < 2 || (x - 2 * y + 70) % 7 < 2)
                put(x, y, crust);
            else put(x, y, dy > 0.3 ? gold[0] : gold[1]);
        }
    drawFineOutlined(set, texels, wood[0]);
});

/** A bread pudding in its square dish, seen from above at the camera's
 *  tilt: toasted bread cubes with pale custard between them,
 *  over a cream dish's near side, in a dark outline. */
export const breadPudding = defineFinePlantCard("bread-pudding", (set) => {
    const { cream, gold, thatch, wood } = palette.ramps;
    const texels = new Map<number, number>();
    const put = (x: number, y: number, tone: number) =>
        texels.set(y * 32 + x, tone);
    //  The dish's near side, a band under the top.
    for (let x = 4; x <= 27; x += 1)
        for (let y = 23; y <= 26; y += 1)
            put(x, y, cream[x < 10 ? 2 : y === 23 ? 3 : 1]);
    //  The top: cubes four texels across, lit at their upper left, with
    //  custard showing in the seams.
    for (let y = 8; y <= 22; y += 1)
        for (let x = 4; x <= 27; x += 1) {
            //  Each row of cubes sits half a cube along from the last, so
            //  the top reads as torn bread rather than a grid.
            const cubeY = (y - 8) % 4;
            const cubeX = (x - 4 + 2 * (Math.floor((y - 8) / 4) % 2)) % 4;
            const isSeam = cubeX === 3 || cubeY === 3;
            //  Pale custard in the seams, so it reads as a pudding.
            if (isSeam) put(x, y, (x + y) % 2 === 0 ? gold[3] : cream[2]);
            else if (cubeX === 0 || cubeY === 0) put(x, y, thatch[5]);
            else put(x, y, (x * 7 + y * 3) % 5 === 0 ? gold[1] : thatch[4]);
        }
    drawFineOutlined(set, texels, wood[0]);
});

/** A carrot cake, seen from above at the camera's tilt: white icing over
 *  its round top with a small orange carrot and its leaves in the middle,
 *  over a band of spiced sponge and icing between its layers, in a dark
 *  outline. */
export const carrotCake = defineFinePlantCard("carrot-cake", (set) => {
    const { daisy, poppy, reed, thatch, wood } = palette.ramps;
    const texels = new Map<number, number>();
    const put = (x: number, y: number, tone: number) =>
        texels.set(y * 32 + x, tone);
    const middle = { x: 16, y: 13, across: 12.5, deep: 6.5 };
    //  The side: two layers of sponge with the icing between them.
    for (let x = 3; x <= 29; x += 1) {
        const dx = (x - middle.x) / middle.across;
        if (Math.abs(dx) > 1) continue;
        const rim = middle.y + Math.round(middle.deep * Math.sqrt(1 - dx * dx));
        for (let y = rim; y <= rim + 8; y += 1) {
            const band = y - rim;
            const isIcing = band === 0 || band === 4;
            put(x, y, isIcing ? daisy[2] : thatch[x < middle.x - 5 ? 3 : 4]);
        }
    }
    //  The top: icing, a shade darker at its far edge.
    for (let y = 5; y <= 21; y += 1)
        for (let x = 2; x <= 30; x += 1) {
            const dx = (x - middle.x) / middle.across;
            const dy = (y - middle.y) / middle.deep;
            if (dx * dx + dy * dy > 1) continue;
            put(x, y, dy < -0.6 ? daisy[1] : daisy[dx + dy < -0.4 ? 3 : 2]);
        }
    //  The carrot, laid across the top, and its two leaves.
    for (let x = 12; x <= 19; x += 1) {
        put(x, 13, poppy[x < 15 ? 3 : 2]);
        if (x < 18) put(x, 14, poppy[1]);
    }
    for (const [x, y] of [
        [20, 12],
        [21, 11],
        [20, 14],
        [21, 15],
    ] as const)
        put(x, y, reed[2]);
    drawFineOutlined(set, texels, wood[0]);
});

/** A corn muffin: a golden dome cracked across its top, lit at its upper
 *  left, over a pleated paper case that narrows to its foot, in a dark
 *  outline. */
export const cornMuffin = defineFinePlantCard("corn-muffin", (set) => {
    const { gold, paper, thatch, wood } = palette.ramps;
    const texels = new Map<number, number>();
    const put = (x: number, y: number, tone: number) =>
        texels.set(y * 32 + x, tone);
    //  The case: pleats two texels wide, narrowing a texel each two rows.
    for (let y = 17; y <= 28; y += 1) {
        const inset = Math.floor((y - 17) / 3);
        for (let x = 7 + inset; x <= 24 - inset; x += 1)
            put(x, y, paper[(x + (y > 26 ? 1 : 0)) % 4 < 2 ? 2 : 1]);
    }
    //  The dome over the case's rim.
    const middle = { x: 16, y: 15, across: 11, deep: 9 };
    for (let y = 5; y <= 19; y += 1)
        for (let x = 4; x <= 28; x += 1) {
            const dx = (x - middle.x) / middle.across;
            const dy = (y - middle.y) / middle.deep;
            const reach = dx * dx + dy * dy;
            if (reach > 1 || y > 18) continue;
            const lit =
                dx + dy < -0.7 ? gold[3] : dx + dy < 0.2 ? gold[2] : gold[1];
            put(x, y, reach > 0.8 && dy > 0 ? thatch[4] : lit);
        }
    //  The crack across the top.
    for (let x = 11; x <= 21; x += 1) put(x, 10 + ((x * 3) % 2), thatch[3]);
    drawFineOutlined(set, texels, wood[0]);
});
