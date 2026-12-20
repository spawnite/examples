import { measureLength } from "@spawnite/engine/core";
import {
    isInSwingArea,
    SwingShape,
    type Attack,
    type GroundPoint,
} from "./swordplay";

/** Texels a metre of a tell's mask: the ground's own pixel size, so the
 *  crease steps as the painted ground does. */
export const tellTexelsPerMetre = 16;

/** What each of a tell mask's four channels holds. */
export enum TellMaskChannel {
    /** 255 where the hit test reaches the texel's middle. */
    Inside = 0,
    /** 255 on an inside texel beside an outside one: the crease. */
    Crease = 1,
    /** From 0 at the source to 255 at the far edge: the front has passed
     *  the texel once its share of the wind-up passes this over 255. */
    Depth = 2,
    /** The `CombTint` of the line the gust combs through the texel, or 0
     *  between the lines. */
    Comb = 3,
}

/** What a combed line is drawn as: a stem of the meadow, dust on bare
 *  ground, or a stem laid over for a shot. */
export enum CombTint {
    Leaf = 1,
    Straw = 2,
    Shade = 3,
    Dust = 4,
    LaidLeaf = 5,
    LaidStraw = 6,
    LaidPale = 7,
    LaidShade = 8,
}

/** A tell's mask on the ground round its source, RGBA a texel. */
export interface TellMask {
    columns: number;
    rows: number;
    /** Metres from the source to the mask's west and north sides. */
    left: number;
    top: number;
    data: Uint8Array;
    square: TellSquare;
}

/** The square of texels round the source that the swing's reach spans,
 *  which a wedge's mask is cut from. A texel's place in it, and not in the
 *  mask, picks where the crease breaks and how often a tuft's draw lands,
 *  so both stay as they were before the cut. */
export interface TellSquare {
    columns: number;
    rows: number;
    /** Where the mask's first texel stands in the square. */
    column: number;
    row: number;
}

/** A swing's area as the mask reads it. */
type TellSwing = Pick<Attack, "shape" | "reach" | "arcRadians" | "width">;

/** The four sides `paintTellMask` keeps between, as offsets from the
 *  source. */
const bounds = { west: 0, east: 0, north: 0, south: 0 };

/** Writes the offsets the swing's area spans into `bounds`. */
function measureBounds(swing: TellSwing, aim: GroundPoint) {
    bounds.west = bounds.north = Infinity;
    bounds.east = bounds.south = -Infinity;
    const include = (x: number, z: number) => {
        bounds.west = Math.min(bounds.west, x);
        bounds.east = Math.max(bounds.east, x);
        bounds.north = Math.min(bounds.north, z);
        bounds.south = Math.max(bounds.south, z);
    };
    if (swing.shape !== SwingShape.Line) {
        const half = swing.arcRadians / 2;
        const { reach } = swing;
        //  The source, both ends of the rim, and each side's farthest
        //  point that lies within the arc.
        include(0, 0);
        for (const turn of [-half, half])
            include(
                reach * (aim.x * Math.cos(turn) + aim.z * Math.sin(turn)),
                reach * (aim.z * Math.cos(turn) - aim.x * Math.sin(turn)),
            );
        for (const [x, z] of sides)
            if (x * aim.x + z * aim.z >= Math.cos(Math.min(half, Math.PI)))
                include(reach * x, reach * z);
        return;
    }
    for (const along of [0, swing.reach])
        for (const across of [-swing.width / 2, swing.width / 2])
            include(
                along * aim.x + across * aim.z,
                along * aim.z - across * aim.x,
            );
}

/** The four ways an arc's rim can reach farthest. */
const sides = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
] as const;

/** Texels from one combed line to the next, at half the reach. */
const combTexels = 2;

/** The tint of the stem the gust combs through `at`, `out` of the way
 *  from the source to the far edge, or 0: lines that all run to the source,
 *  or down the strip. Each starts and ends where its own number says, and
 *  every other one only fills the widening outer half. */
function readComb(
    swing: TellSwing,
    aim: GroundPoint,
    at: GroundPoint,
    out: number,
) {
    const across =
        swing.shape === SwingShape.Line
            ? at.x * aim.z - at.z * aim.x
            : Math.atan2(at.x, at.z) * (swing.reach / 2);
    const texel = Math.floor(across * tellTexelsPerMetre) + 1000;
    if (texel % combTexels !== 0) return 0;
    const line = texel / combTexels;
    const turn = (line * 0.618034) % 1;
    const start = (line % 2 === 0 ? 0.12 : 0.5) + 0.2 * turn;
    const end = 1 - 0.25 * ((turn * 7) % 1);
    if (out < start || out > end) return 0;
    return [CombTint.Leaf, CombTint.Straw, CombTint.Shade][line % 3];
}

/** The steps from a texel that find an outside one: the crease is two
 *  texels wide, so it reads at the play distance. */
const creaseOffsets = [1, 2].flatMap((reach) => [
    [reach, 0],
    [-reach, 0],
    [0, reach],
    [0, -reach],
]);

/** Paints the mask of a swing's area round its source, facing `aim`:
 *  every texel whose middle the hit test reaches, with no body's radius,
 *  so the drawn edge is the edge a body may not cross. `source` lays the
 *  texels on the world's grid, so they line up with the ground's, and
 *  `isGrass` says whether an offset from it stands on grass. */
export function paintTellMask(
    swing: TellSwing,
    aim: GroundPoint,
    source: GroundPoint = { x: 0, z: 0 },
    isGrass: (x: number, z: number) => boolean = () => true,
): TellMask {
    measureBounds(swing, aim);
    const step = 1 / tellTexelsPerMetre;
    //  A texel of margin round the area, so its crease meets the outside.
    const readSide = (from: number, offset: number) =>
        Math.floor((from + offset) * tellTexelsPerMetre - 1) * step - from;
    const left = readSide(source.x, bounds.west);
    const top = readSide(source.z, bounds.north);
    const columns = Math.ceil((bounds.east - left) * tellTexelsPerMetre) + 1;
    const rows = Math.ceil((bounds.south - top) * tellTexelsPerMetre) + 1;
    const isLine = swing.shape === SwingShape.Line;
    const squareLeft = isLine ? left : readSide(source.x, -swing.reach);
    const squareTop = isLine ? top : readSide(source.z, -swing.reach);
    const square: TellSquare = {
        columns: isLine
            ? columns
            : Math.ceil((swing.reach - squareLeft) * tellTexelsPerMetre) + 1,
        rows: isLine
            ? rows
            : Math.ceil((swing.reach - squareTop) * tellTexelsPerMetre) + 1,
        column: Math.round((left - squareLeft) * tellTexelsPerMetre),
        row: Math.round((top - squareTop) * tellTexelsPerMetre),
    };
    const data = new Uint8Array(columns * rows * 4);
    const at = { x: 0, z: 0 };
    for (let row = 0; row < rows; row++)
        for (let column = 0; column < columns; column++) {
            at.x = left + (column + 0.5) * step;
            at.z = top + (row + 0.5) * step;
            const texel = (row * columns + column) * 4;
            if (!isInSwingArea(swing, aim, at, 0)) continue;
            data[texel + TellMaskChannel.Inside] = 255;
            const fromSource =
                swing.shape === SwingShape.Line
                    ? at.x * aim.x + at.z * aim.z
                    : measureLength(at.x, at.z);
            const out = Math.min(1, Math.max(0, fromSource / swing.reach));
            data[texel + TellMaskChannel.Depth] = Math.round(255 * out);
            const comb = readComb(swing, aim, at, out);
            if (comb)
                data[texel + TellMaskChannel.Comb] = isGrass(at.x, at.z)
                    ? comb
                    : CombTint.Dust;
        }
    const isOutside = (column: number, row: number) =>
        column < 0 ||
        column >= columns ||
        row < 0 ||
        row >= rows ||
        data[(row * columns + column) * 4] === 0;
    for (let row = 0; row < rows; row++)
        for (let column = 0; column < columns; column++)
            if (
                !isOutside(column, row) &&
                creaseOffsets.some(([across, down]) =>
                    isOutside(column + across, row + down),
                )
            )
                data[(row * columns + column) * 4 + TellMaskChannel.Crease] =
                    255;
    return { columns, rows, left, top, data, square };
}

/** What a tell's mask is painted from: its swing, its source and whether
 *  it marks a shot's lane. */
export interface TellMaskRequest {
    swing: TellSwing;
    source: GroundPoint;
    isShot: boolean;
}

/** Whether a blow may keep the last blow's mask: a ring that reaches all
 *  round, which no aim turns, from the same source at the same reach. A
 *  wedge, a strip and a shot's lane are painted again every blow. */
export function isSameTellMask(one: TellMaskRequest, other: TellMaskRequest) {
    const isRing = ({ swing, isShot }: TellMaskRequest) =>
        !isShot &&
        swing.shape === SwingShape.Arc &&
        swing.arcRadians >= 2 * Math.PI;
    return (
        isRing(one) &&
        isRing(other) &&
        one.source.x === other.source.x &&
        one.source.z === other.source.z &&
        one.swing.reach === other.swing.reach
    );
}

/** The first byte of the texel of `mask` under a draw across and down
 *  the square its reach spans, each from 0 to 1, or null where the draw
 *  misses the mask. */
export function findSquareTexel(
    { columns, rows, square }: TellMask,
    across: number,
    down: number,
): number | null {
    const column = Math.floor(across * square.columns) - square.column;
    const row = Math.floor(down * square.rows) - square.row;
    if (column < 0 || column >= columns || row < 0 || row >= rows) return null;
    return (row * columns + column) * 4;
}

/** Texels along a laid stem. */
const laidStemTexels = 7;
const laidTints = [
    CombTint.LaidStraw,
    CombTint.LaidPale,
    CombTint.LaidLeaf,
    CombTint.LaidStraw,
    CombTint.LaidShade,
    CombTint.LaidPale,
    CombTint.LaidLeaf,
];

/** Lays the grass of a shot's line over toward `aim`, for the front to
 *  pale as it passes. Bare ground stays as a wedge draws it. */
export function pressTellLane(
    { columns, rows, left, top, data }: TellMask,
    aim: GroundPoint,
    isGrass: (x: number, z: number) => boolean,
) {
    for (let row = 0; row < rows; row++)
        for (let column = 0; column < columns; column++) {
            const texel = (row * columns + column) * 4;
            if (!data[texel + TellMaskChannel.Inside]) continue;
            const x = left + (column + 0.5) / tellTexelsPerMetre;
            const z = top + (row + 0.5) / tellTexelsPerMetre;
            if (!isGrass(x, z)) continue;
            const across = (x * aim.z - z * aim.x) * tellTexelsPerMetre;
            const along = (x * aim.x + z * aim.z) * tellTexelsPerMetre;
            //  A stem is a texel wide, and the next row's starts elsewhere.
            const line = Math.floor(across) + 1000;
            const stem = Math.floor((along + line * 5) / laidStemTexels);
            data[texel + TellMaskChannel.Comb] =
                laidTints[(line * 2 + stem) % laidTints.length];
        }
}

/** Where a tell's front is, 0 at its source to 1 at its far edge, and how
 *  much of it shows, 0 to 1. */
export interface TellFrameOptions {
    front: number;
    fade: number;
}

//  Each is a colour and its opacity at full fade. The area's are a deep
//  shade the ground shows through, so it stays the meadow's green or the
//  path's brown, and reads in greyscale from the first frame.
const aheadColour = [10, 18, 6, 175] as const;
const sweptColour = [10, 18, 6, 205] as const;
const creaseColour = [8, 18, 6, 230] as const;
const frontColour = [236, 224, 160, 170] as const;
const combColours = {
    [CombTint.Leaf]: [96, 142, 44, 185],
    [CombTint.Straw]: [150, 160, 70, 185],
    [CombTint.Shade]: [62, 104, 34, 200],
    [CombTint.Dust]: [222, 198, 152, 150],
    [CombTint.LaidLeaf]: [142, 176, 66, 225],
    [CombTint.LaidStraw]: [206, 208, 116, 225],
    [CombTint.LaidPale]: [240, 232, 168, 225],
    [CombTint.LaidShade]: [70, 108, 34, 215],
} as const;
/** A shot's laid stems just behind the front, a step between the dark
 *  ahead and the pale they settle to. */
const laidSettlingColours: Partial<Record<CombTint, readonly number[]>> = {
    [CombTint.LaidLeaf]: [112, 152, 52, 210],
    [CombTint.LaidStraw]: [158, 180, 84, 210],
    [CombTint.LaidPale]: [190, 200, 118, 210],
    [CombTint.LaidShade]: [50, 84, 26, 205],
};
/** The front line's width, as a share of the reach. */
const frontShare = 0.06;
/** The settling step's width behind the front, as a share of the reach. */
const settlingShare = 0.08;

/** Whether the crease skips this texel, two in five, so it reads as the
 *  shade at the grass's foot and not as an outline. */
function isCreaseBroken({ columns, square }: TellMask, texel: number) {
    const index = texel / 4;
    const row = Math.floor(index / columns);
    const column = index - row * columns;
    const place = (row + square.row) * square.columns + column + square.column;
    return (Math.imul(place, 0x9e3779b1) >>> 0) % 5 < 2;
}

/** What a frame paints every texel from: the mask, and the depth its
 *  front has reached, from 0 to 255. */
interface TexelFrame {
    mask: TellMask;
    reached: number;
}

/** A texel's colour this frame, or undefined outside the area. */
function readTexelColour({ mask, reached }: TexelFrame, texel: number) {
    const { data } = mask;
    const isSweeping = reached < 255;
    if (
        data[texel + TellMaskChannel.Crease] > 0 &&
        !isCreaseBroken(mask, texel)
    )
        return creaseColour;
    if (data[texel + TellMaskChannel.Inside] === 0) return undefined;
    const depth = data[texel + TellMaskChannel.Depth];
    if (depth > reached) return aheadColour;
    const comb = data[texel + TellMaskChannel.Comb] as CombTint;
    if (isSweeping && depth > reached - frontShare * 255) return frontColour;
    if (
        isSweeping &&
        depth > reached - (frontShare + settlingShare) * 255 &&
        laidSettlingColours[comb]
    )
        return laidSettlingColours[comb];
    return combColours[comb as keyof typeof combColours] ?? sweptColour;
}

/** Paints `texel`'s colour for `frame` into `into`. */
function paintTexel(frame: TexelFrame, texel: number, into: Uint8Array) {
    const colour = readTexelColour(frame, texel);
    into[texel] = colour?.[0] ?? 0;
    into[texel + 1] = colour?.[1] ?? 0;
    into[texel + 2] = colour?.[2] ?? 0;
    into[texel + 3] = colour?.[3] ?? 0;
}

/** Paints `mask`'s picture for this frame into `into`, RGBA a texel, at
 *  full strength: the darkened area whole, deeper at its edge, a pale line
 *  where the front stands, and the ground combed behind it. A shot's laid
 *  stems settle pale a step behind the front. */
export function paintTellFrame(
    mask: TellMask,
    { front }: Pick<TellFrameOptions, "front">,
    into: Uint8Array,
) {
    const frame: TexelFrame = { mask, reached: front * 255 };
    for (let texel = 0; texel < into.length; texel += 4)
        paintTexel(frame, texel, into);
}

/** A mask's inside texels in order of depth: `texels` holds each one's
 *  first byte, and the run of those at depth `d` runs from `starts[d]` up
 *  to `starts[d + 1]`. */
export interface TellDepthOrder {
    texels: Uint32Array;
    starts: Uint32Array;
}

/** The inside texels of `mask` in order of depth, read once a tell so a
 *  frame repaints only the depths its front crossed. */
export function orderTellTexels({ data }: TellMask): TellDepthOrder {
    const starts = new Uint32Array(257);
    for (let texel = 0; texel < data.length; texel += 4)
        if (data[texel + TellMaskChannel.Inside])
            starts[data[texel + TellMaskChannel.Depth] + 1]++;
    for (let depth = 0; depth < 256; depth++)
        starts[depth + 1] += starts[depth];
    const texels = new Uint32Array(starts[256]);
    const next = starts.slice(0, 256);
    for (let texel = 0; texel < data.length; texel += 4)
        if (data[texel + TellMaskChannel.Inside])
            texels[next[data[texel + TellMaskChannel.Depth]]++] = texel;
    return { texels, starts };
}

/** The fronts a frame's picture moves between. */
export interface TellFrontChange {
    from: number;
    to: number;
}

/** Repaints over `into`, last painted at the front `from`, the texels
 *  whose colour the front's move to `to` changes: those whose depth one of
 *  its edges, the front line's or the settling step's, crossed. */
export function paintTellChange(
    mask: TellMask,
    { texels, starts }: TellDepthOrder,
    { from, to }: TellFrontChange,
    into: Uint8Array,
) {
    const frame: TexelFrame = { mask, reached: to * 255 };
    const lowest = Math.max(
        0,
        Math.floor((Math.min(from, to) - frontShare - settlingShare) * 255),
    );
    const highest = Math.min(255, Math.ceil(Math.max(from, to) * 255));
    for (let index = starts[lowest]; index < starts[highest + 1]; index++)
        paintTexel(frame, texels[index], into);
}

/** Where an enemy's blow stands. */
export enum TellPhase {
    /** Winding up: the front sweeps out, and nothing hits yet. */
    WindUp = "wind-up",
    /** The hit can land on anyone in the area. */
    Strike = "strike",
    /** The hit can land no more, and the ground stands again. */
    Spent = "spent",
}

/** An enemy's tell as its view reads it each frame. */
export interface TellReading {
    /** Which tell this is: the enemy's count of them, up by one as each
     *  starts. */
    count: number;
    /** The way the tell faces, flattened onto the ground. */
    aim: GroundPoint;
    /** Metres its area reaches. */
    reach: number;
    phase: TellPhase;
    /** Seconds into the phase, on the enemy's own clock. */
    seconds: number;
    /** Whether a hit holds the enemy's clock still. */
    isPaused: boolean;
}

/** A tell's wind-up laid on the game clock: its front leaves the enemy at
 *  `startSeconds` and reaches the far edge at the hit, `endSeconds`. */
export interface TellSpan {
    count: number;
    phase: TellPhase;
    startSeconds: number;
    endSeconds: number;
    /** The game second the tell stands at while a hit pause holds the
     *  enemy's clock. */
    pausedAtSeconds?: number;
}

/** The lengths of a tell's wind-up, of the strike that can land after it,
 *  and of the ground's recovery after that. */
export interface TellTiming {
    tellSeconds: number;
    activeSeconds: number;
    recoverySeconds: number;
}

/** A tell's timing and the game second now. */
export interface TellSpanOptions extends TellTiming {
    nowSeconds: number;
}

/** Seconds the enemy's clock may fall behind the span before it is laid
 *  again: half a step, under the shortest hit pause and over rounding. */
const clockSlackSeconds = 0.5 / 60;

/** The tell read now laid on the game clock. */
function laySpan(
    tell: TellReading,
    { nowSeconds, tellSeconds, activeSeconds }: TellSpanOptions,
): TellSpan {
    const phaseStart = {
        [TellPhase.WindUp]: 0,
        [TellPhase.Strike]: tellSeconds,
        [TellPhase.Spent]: tellSeconds + activeSeconds,
    }[tell.phase];
    const startSeconds = nowSeconds - phaseStart - tell.seconds;
    const span = {
        count: tell.count,
        phase: tell.phase,
        startSeconds,
        endSeconds: startSeconds + tellSeconds,
    };
    return isHeld(tell) ? { ...span, pausedAtSeconds: nowSeconds } : span;
}

/** Whether a hit holds the tell. The ground stands again through one. */
const isHeld = ({ phase, isPaused }: TellReading) =>
    isPaused && phase !== TellPhase.Spent;

/** The span to draw this frame, from last frame's and the tell read now,
 *  null while the enemy's blow is neither coming nor landing: `span`
 *  itself where nothing changed. */
export function followTellSpan(
    span: TellSpan | null,
    tell: TellReading | null,
    options: TellSpanOptions,
): TellSpan | null {
    const isSame = tell?.count === span?.count;
    if (tell && !isSame && tell.phase !== TellPhase.Spent)
        return laySpan(tell, options);
    if (!span) return null;
    if (tell && isSame) {
        //  Laid again at each change, since the enemy's clock decides when
        //  its hit lands, and stands still through a hit pause.
        const laid = laySpan(tell, options);
        if (
            tell.phase !== span.phase ||
            isHeld(tell) !== (span.pausedAtSeconds !== undefined)
        )
            return laid;
        if (tell.phase !== TellPhase.Spent)
            //  A slow frame can skip a whole pause, which only the enemy's
            //  clock shows.
            return !isHeld(tell) &&
                laid.startSeconds - span.startSeconds > clockSlackSeconds
                ? laid
                : span;
    }
    //  A blow cut short, such as by a fall, can land no more and goes at
    //  once; a spent one goes once the ground stands again.
    const { nowSeconds, activeSeconds, recoverySeconds } = options;
    return span.phase !== TellPhase.Spent ||
        nowSeconds > span.endSeconds + activeSeconds + recoverySeconds
        ? null
        : span;
}

/** Where the span's front is now and how much of it shows: the whole of it
 *  for as long as its hit can land. */
export function readTellFrame(
    span: TellSpan,
    nowSeconds: number,
    { tellSeconds, activeSeconds, recoverySeconds }: TellTiming,
): TellFrameOptions {
    const reading = span.pausedAtSeconds ?? nowSeconds;
    if (span.phase === TellPhase.WindUp)
        return {
            front: Math.min(1, (reading - span.startSeconds) / tellSeconds),
            fade: 1,
        };
    if (span.phase === TellPhase.Strike) return { front: 1, fade: 1 };
    const spentSeconds = reading - span.endSeconds - activeSeconds;
    return {
        front: 1,
        fade: Math.min(1, Math.max(0, 1 - spentSeconds / recoverySeconds)),
    };
}
