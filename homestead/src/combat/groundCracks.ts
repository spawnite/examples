import { createSeededRandom } from "@spawnite/engine/core";
import { tellTexelsPerMetre } from "./groundTell";
import type { GroundPoint } from "./swordplay";

/** What each of a crack mask's four channels holds. */
export enum CrackMaskChannel {
    /** The texel's `CrackPart`. */
    Part = 0,
    /** Its place in the opening, 0 at the post to 255 at the rim. */
    Order = 1,
    /** The stage its crack is wide enough to hold it, 0 as it opens, 1 a
     *  moment after, and 2 at the hit. */
    Stage = 2,
    /** A draw of its own, 1 to 255, that breaks edges up; 0 outside. */
    Grain = 3,
}

/** What a texel of the cracked ground is. */
export enum CrackPart {
    /** Ground the weight presses and no crack crosses. */
    Pressed = 0,
    /** The shaded wall under a crack's far edge. */
    Wall = 1,
    /** The dark earth inside a crack. */
    Earth = 2,
    /** The middle of a wide crack, its darkest. */
    Core = 3,
    /** The torn edge the light falls on, which glows amber. */
    Edge = 4,
}

/** A clod a crack throws up beside it as it passes. */
export interface CrackClod {
    column: number;
    row: number;
    /** Texels across. */
    size: number;
    order: number;
    isGrass: boolean;
    /** Texels it hops. */
    hop: number;
}

/** The cracks round a post, RGBA a texel, and their clods. */
export interface CrackMask {
    /** Texels a side, and the post's own column and row in them. */
    size: number;
    centre: GroundPoint;
    /** Texels from the post to the rim, where the hit ends. */
    radius: number;
    /** Metres from the post to the mask's west and north sides. */
    left: number;
    top: number;
    data: Uint8Array;
    clods: CrackClod[];
}

/** What `paintCrackMask` draws. */
export interface CrackMaskOptions {
    /** Metres the blow reaches, where the cracks end. */
    reach: number;
    /** Lays the texels on the world's grid. */
    source: GroundPoint;
    /** Draws other cracks for another number. */
    seed: number;
    /** Whether an offset from the post stands on grass. */
    isGrass: (x: number, z: number) => boolean;
}

/** Cracks that leave the post. */
const crackCount = 8;
/** Texels across a crack at the post. */
const postWidth = 7;

/** A crack's tip as it runs. */
interface CrackTip {
    x: number;
    z: number;
    heading: number;
    /** Texels from the post it ends at. */
    end: number;
    width: number;
    isBranch: boolean;
}

/** Draws the cracks of one slam: jagged, wide at the post and a texel at
 *  the rim, each forking on its way and shedding side branches. */
export function paintCrackMask(options: CrackMaskOptions): CrackMask {
    const steps = paintCrackSteps(options);
    let mask = steps.next().value;
    for (const step of steps) mask = step;
    return mask;
}

/** Draws the cracks of one slam as `paintCrackMask` does, a piece a step,
 *  each step yielding the same mask. The first lays the pressed ground, all
 *  a frame draws before the first burst. Each later one walks one crack and
 *  its branches, and the last shades them and sorts the clods, so a frame
 *  pays a share of the cracks. */
export function* paintCrackSteps({
    reach,
    source,
    seed,
    isGrass,
}: CrackMaskOptions): Generator<CrackMask, CrackMask> {
    const draw = createSeededRandom(seed);
    const radius = reach * tellTexelsPerMetre;
    const step = 1 / tellTexelsPerMetre;
    const left =
        Math.floor((source.x - reach) * tellTexelsPerMetre - 1) * step -
        source.x;
    const top =
        Math.floor((source.z - reach) * tellTexelsPerMetre - 1) * step -
        source.z;
    const size = Math.ceil((reach - Math.min(left, top)) / step) + 1;
    const centre = { x: -left / step, z: -top / step };
    const data = new Uint8Array(size * size * 4);
    const clods: CrackClod[] = [];
    for (let row = 0; row < size; row++)
        for (let column = 0; column < size; column++) {
            const away = Math.hypot(
                column + 0.5 - centre.x,
                row + 0.5 - centre.z,
            );
            if (away > radius) continue;
            const texel = (row * size + column) * 4;
            data[texel + CrackMaskChannel.Order] = Math.round(
                (255 * away) / radius,
            );
            data[texel + CrackMaskChannel.Grain] = 1 + Math.floor(254 * draw());
        }

    /** Opens the ground `width` texels across at a tip. */
    function stamp(tip: CrackTip, width: number, order: number) {
        const half = width / 2;
        for (let z = -Math.ceil(half); z <= half; z++)
            for (let x = -Math.ceil(half); x <= half; x++) {
                const column = Math.floor(tip.x + x);
                const row = Math.floor(tip.z + z);
                if (column < 0 || row < 0 || column >= size || row >= size)
                    continue;
                const texel = (row * size + column) * 4;
                if (data[texel + CrackMaskChannel.Grain] === 0) continue;
                const off = Math.hypot(x, z) / Math.max(half, 0.5);
                if (off > 1) continue;
                const stage =
                    width < 2 || off < 0.45
                        ? 0
                        : width < 3.2 || off < 0.8
                          ? 1
                          : 2;
                const wasOpen =
                    data[texel + CrackMaskChannel.Part] === CrackPart.Earth;
                if (wasOpen && data[texel + CrackMaskChannel.Stage] <= stage)
                    continue;
                data[texel + CrackMaskChannel.Part] = CrackPart.Earth;
                data[texel + CrackMaskChannel.Stage] = stage;
                data[texel + CrackMaskChannel.Order] = order;
            }
    }

    const tips: CrackTip[] = [];
    const turn = draw() * Math.PI * 2;
    for (let crack = 0; crack < crackCount; crack++) {
        const heading =
            turn + ((crack + 0.55 * (draw() - 0.5)) / crackCount) * Math.PI * 2;
        tips.push({
            x: centre.x,
            z: centre.z,
            heading,
            end: radius * (crack % 3 === 2 ? 0.91 : 0.97 + 0.03 * draw()),
            width: postWidth * (0.6 + 0.5 * draw()),
            isBranch: false,
        });
    }
    const mask = { size, centre, radius, left, top, data, clods };
    for (let tip = tips.pop(); tip; tip = tips.pop()) {
        //  A branch is pushed last, so it is walked in its crack's step.
        if (!tip.isBranch) yield mask;
        let away = Math.hypot(tip.x - centre.x, tip.z - centre.z);
        const start = away;
        let bend = tip.heading;
        let untilKink = 0;
        let untilBranch = 12 + draw() * 8;
        let untilClod = 2 + draw() * 4;
        let hasForked = tip.isBranch;
        while (away < tip.end) {
            if (untilKink-- <= 0) {
                untilKink = 2 + draw() * 5;
                //  Jagged about the line to where it ends, so no two cracks drift
                //  together.
                const ahead = Math.max(away + 8, tip.end);
                const line = Math.atan2(
                    centre.z + ahead * Math.sin(tip.heading) - tip.z,
                    centre.x + ahead * Math.cos(tip.heading) - tip.x,
                );
                bend = line + (draw() - 0.5) * 1.9;
            }
            tip.x += Math.cos(bend);
            tip.z += Math.sin(bend);
            const next = Math.hypot(tip.x - centre.x, tip.z - centre.z);
            //  A kink never carries a tip back toward the post.
            if (next <= away) untilKink = 0;
            away = Math.max(away + 0.25, next);
            //  A step can carry the tip past its end.
            const share = Math.min(
                1,
                (away - start) / Math.max(1, tip.end - start),
            );
            //  Two texels wide till near its tip, so it reads between grass.
            const width = Math.max(
                share < 0.8 ? 2.1 : 1,
                tip.width * (1 - share) ** 1.15 + (draw() - 0.5) * 1.4,
            );
            const order = Math.min(255, Math.round((255 * away) / radius));
            stamp(tip, width, order);
            if (!tip.isBranch && untilBranch-- <= 0 && share < 0.85) {
                untilBranch = 15 + draw() * 12;
                const angle = Math.atan2(tip.z - centre.z, tip.x - centre.x);
                const side = draw() < 0.5 ? -1 : 1;
                tips.push({
                    ...tip,
                    heading: angle + side * (0.2 + draw() * 0.25),
                    end: Math.min(radius, away + 6 + draw() * 15),
                    width: Math.min(3.2, width * 0.7),
                    isBranch: true,
                });
            }
            //  Splits in two near the rim, so the tips stand close enough to
            //  show where the blow ends.
            if (!hasForked && share > 0.5) {
                hasForked = true;
                tips.push({
                    ...tip,
                    heading: tip.heading + (draw() < 0.5 ? -0.3 : 0.3),
                    end: radius,
                    width: Math.max(2, width * 0.9),
                });
                tips[tips.length - 1].isBranch = true;
            }
            if (untilClod-- <= 0) {
                untilClod = 11 + draw() * 12;
                const side = draw() < 0.5 ? -1 : 1;
                const off = width / 2 + 1 + draw() * 2;
                const column = Math.floor(tip.x - Math.sin(bend) * side * off);
                const row = Math.floor(tip.z + Math.cos(bend) * side * off);
                //  None past the edge of the hit, which the cracks show.
                const apart = Math.hypot(column - centre.x, row - centre.z);
                if (apart > radius - 2) continue;
                clods.push({
                    column,
                    row,
                    size: draw() < 0.35 + 0.3 * (1 - share) ? 3 : 2,
                    order,
                    isGrass: isGrass(
                        left + (column + 0.5) * step,
                        top + (row + 0.5) * step,
                    ),
                    hop: 3 + Math.floor(draw() * 3),
                });
            }
        }
    }
    yield mask;
    shadeCracks(data, size);
    clods.sort((one, other) => one.row - other.row);
    return mask;
}

/** Gives each open texel its wall, its core, and the lit edge under it: the
 *  light falls from the upper left, as on every sprite. */
function shadeCracks(data: Uint8Array, size: number) {
    const isOpen = (column: number, row: number) => {
        const part =
            data[(row * size + column) * 4 + CrackMaskChannel.Part] ?? 0;
        return part !== CrackPart.Pressed && part !== CrackPart.Edge;
    };
    for (let row = 1; row < size - 1; row++)
        for (let column = 1; column < size - 1; column++) {
            const texel = (row * size + column) * 4;
            if (data[texel + CrackMaskChannel.Grain] === 0) continue;
            if (!isOpen(column, row)) {
                //  The light falls from the upper left.
                const lit = isOpen(column, row - 1)
                    ? texel - size * 4
                    : isOpen(column - 1, row)
                      ? texel - 4
                      : undefined;
                if (lit === undefined) continue;
                data[texel + CrackMaskChannel.Part] = CrackPart.Edge;
                data[texel + CrackMaskChannel.Order] =
                    data[lit + CrackMaskChannel.Order];
                data[texel + CrackMaskChannel.Stage] =
                    data[lit + CrackMaskChannel.Stage];
                continue;
            }
            if (!isOpen(column, row - 1))
                data[texel + CrackMaskChannel.Part] = CrackPart.Wall;
            else if (
                isOpen(column, row + 1) &&
                isOpen(column - 1, row) &&
                isOpen(column + 1, row)
            )
                data[texel + CrackMaskChannel.Part] = CrackPart.Core;
        }
}

/** A jump of the cracks: when it starts, as a share of the wind-up, and
 *  how far of the way to the rim it takes them. */
interface CrackBurst {
    at: number;
    to: number;
}

/** The share of the wind-up a burst runs. */
export const burstShare = 0.055;
/** One burst with each strain of the pull, and the rest while the boss
 *  hangs. The last touches the rim as it lands, so the cracks alone count
 *  the wind-up down. */
export const crackBursts: readonly CrackBurst[] = [
    { at: 0.126, to: 0.2 },
    { at: 0.337, to: 0.38 },
    { at: 0.442, to: 0.52 },
    { at: 0.6, to: 0.65 },
    { at: 0.73, to: 0.77 },
    { at: 0.85, to: 0.88 },
    { at: 1 - burstShare, to: 1 },
];

/** How far the cracks have run, 0 to 1, `seconds` into the wind-up. */
export function readCrackReach(seconds: number, tellSeconds: number) {
    let reached = 0;
    for (const { at, to } of crackBursts) {
        const since = seconds - at * tellSeconds;
        if (since <= 0) break;
        reached +=
            (to - reached) * Math.min(1, since / (burstShare * tellSeconds));
    }
    return reached;
}

/** The second of the wind-up each `Order` opens at. */
export function readOpenSeconds(tellSeconds: number) {
    const opens = new Float32Array(256);
    let from = 0;
    let burst = 0;
    for (let order = 0; order < 256; order++) {
        const share = order / 255;
        while (share > crackBursts[burst].to) from = crackBursts[burst++].to;
        const { at, to } = crackBursts[burst];
        opens[order] =
            (at + (burstShare * (share - from)) / (to - from)) * tellSeconds;
    }
    return opens;
}

/** The cracks at one moment. */
export interface CrackFrameOptions {
    /** Seconds into the wind-up, running on past the hit. */
    seconds: number;
    tellSeconds: number;
    /** Seconds since the hit, negative before it. */
    sinceHit: number;
}

/** Seconds from the hit the ground stays open, and takes to close. */
export const openAfterSeconds = 0.35;
export const closeSeconds = 1;
/** Steps the closing takes. */
const closeSteps = 8;
/** Seconds after a crack opens its sides give way. */
const widenSeconds = 0.14;
/** Seconds a fresh tear glows, and the edges flare after each burst. */
const glowSeconds = 0.08;
const flareSeconds = 0.3;
/** The share of the way to the rim behind the cracks' tips that stays
 *  bright, so the eye finds how far they have run. */
const tipShare = 0.07;
/** Seconds the dust front takes from the post to the rim. */
const dustSeconds = 0.42;
/** Lumps of dust side by side in the front. */
const dustLumps = 22;
/** Texels from the post the hit's crater reaches. */
const craterTexels = 15;
/** Texels inside the rim the pressed ground breaks up over. */
const edgeTexels = 9;

type Colour = readonly [number, number, number, number];
const pressedColour: Colour = [12, 18, 6, 120];
/** Pressed ground the cracks have run past, so the mark fills from the post
 *  out with each burst. */
const crossedColour: Colour = [10, 18, 6, 205];
/** The hit's edge: dark outside, as every other enemy's tell draws it,
 *  with a crack's dim torn edge inside it, so it reads by night too. */
const creaseColour: Colour = [8, 18, 6, 230];
/** Texels across the crease, so it reads at the play distance on a phone,
 *  the outer half dark and the inner half torn. */
const creaseTexels = 4;
/** Texels along the rim each dash and each break of the crease runs. */
const creaseDashTexels = 3;
/** Between the broken edge's texels, so the mark has no hole out to the
 *  hit's own edge. */
const rimColour: Colour = [12, 18, 6, 64];
const wallColour: Colour = [24, 12, 8, 255];
const earthColour: Colour = [70, 40, 22, 255];
const deepColour: Colour = [40, 22, 14, 255];
const craterColour: Colour = [128, 82, 46, 255];
/** A crack's edge, dim between the bursts to bright as it tears. */
const edgeColours: readonly Colour[] = [
    [176, 112, 50, 255],
    [222, 148, 56, 255],
    [255, 208, 112, 255],
];
const turfColours: readonly Colour[] = [
    [142, 184, 66, 255],
    [84, 122, 38, 255],
];
const dirtColours: readonly Colour[] = [
    [214, 172, 110, 255],
    [150, 106, 62, 255],
];
/** The dust's lit top, its body and its underside. */
const dustColours: readonly Colour[] = [
    [206, 168, 116, 255],
    [164, 120, 76, 255],
    [112, 76, 48, 255],
];
/** Each part of a crack once its tear has cooled. */
const partColours = {
    [CrackPart.Wall]: wallColour,
    [CrackPart.Earth]: earthColour,
    [CrackPart.Core]: deepColour,
} as const;
const clodShade: Colour = [26, 14, 8, 255];

/** Paints the cracked ground at one moment into `into`, RGBA a texel. */
export function paintCrackFrame(
    mask: CrackMask,
    { seconds, tellSeconds, sinceHit }: CrackFrameOptions,
    opens: Float32Array,
    into: Uint8Array,
) {
    const { data, size, centre, clods } = mask;
    const closed =
        Math.ceil(
            Math.min(
                1,
                Math.max(0, (sinceHit - openAfterSeconds) / closeSeconds),
            ) * closeSteps,
        ) / closeSteps;
    const reached = readCrackReach(seconds, tellSeconds);
    const flare = readFlare(seconds, tellSeconds);
    const isShut = closed >= 1;
    const radius = (size - 3) / 2;
    for (let row = 0; row < size; row++)
        for (let column = 0; column < size; column++) {
            const texel = (row * size + column) * 4;
            const grain = data[texel + CrackMaskChannel.Grain];
            into[texel + 3] = 0;
            if (grain === 0 || isShut) continue;
            const x = column + 0.5 - centre.x;
            const z = row + 0.5 - centre.z;
            //  Math.hypot doubles what the whole paint costs.
            const away = Math.sqrt(x * x + z * z);
            const grainShare = grain / 256;
            const order = data[texel + CrackMaskChannel.Order];
            const part = data[texel + CrackMaskChannel.Part] as CrackPart;
            let colour: Colour | undefined;
            //  Pressed ground, whole from the first frame, its edge broken. It
            //  lets go from the rim in.
            const inner = (radius * (1 - closed) - away) / edgeTexels;
            if (closed === 0 && away > mask.radius - creaseTexels) {
                //  Broken two dashes in five, so it reads as torn ground and
                //  not as an outline.
                const dash = Math.floor(
                    ((Math.atan2(z, x) + Math.PI) * mask.radius) /
                        creaseDashTexels,
                );
                colour =
                    (Math.imul(dash, 0x9e3779b1) >>> 0) % 5 < 2
                        ? rimColour
                        : away < mask.radius - creaseTexels / 2
                          ? edgeColours[0]
                          : creaseColour;
            } else if (grainShare < 0.35 + inner)
                colour =
                    closed === 0 && away < reached * radius
                        ? crossedColour
                        : pressedColour;
            else if (closed === 0) colour = rimColour;
            if (part !== CrackPart.Pressed) {
                const stage = data[texel + CrackMaskChannel.Stage];
                const opened =
                    stage === 2
                        ? tellSeconds
                        : opens[order] + stage * widenSeconds;
                const age = seconds - opened;
                //  Shuts from the rim in and from its sides to its middle.
                const isClosed =
                    order / 255 + stage * 0.18 > 1.36 * (1 - closed);
                if (age >= 0 && !(closed > 0 && isClosed))
                    colour =
                        part === CrackPart.Edge
                            ? edgeColours[
                                  age < glowSeconds ||
                                  (sinceHit < 0 &&
                                      order / 255 > reached - tipShare)
                                      ? 2
                                      : Math.floor(2 * flare + 0.8 * grainShare)
                              ]
                            : age < glowSeconds && stage < 2
                              ? edgeColours[1]
                              : partColours[part];
            }
            if (sinceHit >= 0 && closed < 1) {
                const rim =
                    craterTexels *
                    (0.82 + 0.3 * grainShare) *
                    (1 - closed * 0.8);
                if (away < rim)
                    colour =
                        readCraterColour(x, z, away / rim, grainShare) ??
                        colour;
            }
            if (!colour) continue;
            writeTexel(into, texel, colour);
        }
    if (isShut) return;
    for (const clod of clods) {
        const age = seconds - opens[clod.order];
        if (age < 0 || clod.order / 255 > 1.2 * (1 - closed)) continue;
        //  The hit throws the crater's own out as particles.
        if (sinceHit >= 0 && clod.order < (255 * craterTexels) / radius)
            continue;
        paintClod(clod, age, sinceHit, size, into);
    }
    const dust = sinceHit / dustSeconds;
    if (dust >= 0 && dust < 1.3) paintDust(mask, dust, into);
}

/** Paints the dust front: torn lumps of dust, low over the ground, that
 *  roll out together and break up into texels as they near the rim. */
function paintDust(
    { data, size, centre }: CrackMask,
    dust: number,
    into: Uint8Array,
) {
    const radius = (size - 3) / 2;
    const front = 0.22 + 0.72 * (1 - (1 - Math.min(1, dust)) ** 2);
    const rise = 1 + 3 * Math.sin(Math.PI * Math.min(1, dust));
    const broken = Math.max(0, dust - 0.3);
    //  Three lobes a lump, the last left behind as it rolls.
    for (let lobe = dustLumps * 3 - 1; lobe >= 0; lobe--) {
        const lump = lobe % dustLumps;
        const trail = Math.floor(lobe / dustLumps);
        const odd = (lump * 7 + trail * 3) % 5;
        const angle =
            ((lump + 0.35 * trail + 0.12 * (odd - 2)) / dustLumps) *
            Math.PI *
            2;
        const out = radius * (front - 0.022 * odd - 0.075 * trail);
        const half = (2.4 + 0.7 * odd + 2.2 * front) * (1 - 0.2 * trail);
        const x = centre.x + Math.cos(angle) * out;
        const z = centre.z + Math.sin(angle) * out - rise;
        for (let row = Math.ceil(z - half); row <= z + half; row++)
            for (
                let column = Math.ceil(x - half);
                column <= x + half;
                column++
            ) {
                if (row < 0 || column < 0 || row >= size || column >= size)
                    continue;
                const across = (column - x) / half;
                const down = (row - z) / half;
                const texel = (row * size + column) * 4;
                const grain = data[texel + CrackMaskChannel.Grain] / 256;
                if (grain === 0) continue;
                //  Torn at its edge from the start, and through by the rim.
                const off = Math.hypot(across, down) + 0.45 * (grain - 0.5);
                if (off > 1 - 0.18 * trail || grain < 1.15 * broken) continue;
                const shade = down + 0.4 * across + 0.5 * (grain - 0.5);
                const tone = shade < -0.25 ? 0 : shade < 0.45 ? 1 : 2;
                writeTexel(into, texel, dustColours[tone]);
            }
    }
}

function writeTexel(into: Uint8Array, texel: number, colour: Colour) {
    into[texel] = colour[0];
    into[texel + 1] = colour[1];
    into[texel + 2] = colour[2];
    into[texel + 3] = colour[3];
}

/** How bright every open edge burns, 1 as a burst starts or the slam lands
 *  to 0 before the next. */
function readFlare(seconds: number, tellSeconds: number) {
    let since = seconds - tellSeconds;
    for (let burst = crackBursts.length - 1; burst >= 0 && since < 0; burst--)
        since = seconds - crackBursts[burst].at * tellSeconds;
    return since < 0 ? 0 : Math.max(0, 1 - since / flareSeconds);
}

/** The pressed pit at the post: its near wall lit, its far wall in shade. */
function readCraterColour(
    x: number,
    z: number,
    out: number,
    grain: number,
): Colour | undefined {
    const facing = (x * 0.5 + z * 0.87) / Math.max(1, Math.hypot(x, z));
    if (out > 0.84)
        return facing > 0.1
            ? edgeColours[0]
            : facing < -0.2
              ? wallColour
              : craterColour;
    if (out > 0.62) return facing < 0 ? deepColour : craterColour;
    return grain > 0.82 ? deepColour : earthColour;
}

/** A clod: a lit top, a shaded side, and its gap over the ground. */
function paintClod(
    clod: CrackClod,
    age: number,
    sinceHit: number,
    size: number,
    into: Uint8Array,
) {
    const hopSeconds = 0.26;
    const hop =
        age < hopSeconds
            ? clod.hop * Math.sin((Math.PI * age) / hopSeconds)
            : sinceHit >= 0 && sinceHit < hopSeconds * 1.6
              ? clod.hop * 2 * Math.sin((Math.PI * sinceHit) / hopSeconds / 1.6)
              : 0;
    const lift = 1 + Math.round(hop);
    const [top, side] = clod.isGrass ? turfColours : dirtColours;
    for (let across = 0; across < clod.size; across++)
        for (let up = 0; up <= clod.size + 1; up++) {
            const isShade = up === 0;
            const row = isShade ? clod.row + 1 : clod.row - lift - up + 2;
            const column = clod.column + across;
            if (row < 0 || column < 0 || row >= size || column >= size)
                continue;
            if (!isShade && up > clod.size) continue;
            const colour = isShade
                ? clodShade
                : up === 1
                  ? earthColour
                  : up === clod.size && across < clod.size - 1
                    ? top
                    : side;
            writeTexel(into, (row * size + column) * 4, colour);
        }
}
