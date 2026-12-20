//  The court's glass is never fully see-through where a face is in view,
//  near or far. Inside, a nearby bend has to show where a rebound will
//  go. Farther away, leave the ball a quiet background even where many
//  cells fit behind it. A faint veil keeps the walls a surface where
//  the lattice's own fades take it to nothing. From outside a wall or above
//  the roof, the face the eye stands outside of shows its lattice
//  strongly and a stronger veil, so it reads as the court's wall, with a
//  soft hole round the player's car and the ball so the play reads
//  through it.

/** The glass's floors, opacity: the veil inside, and the veil and the
 *  lattice's lines on a face the eye stands outside of. */
export const glassFloors = {
    insideVeil: 0.04,
    outsideVeil: 0.06,
    outsideLine: 0.3,
} as const;

/** Metres from the eye over which the outside's lines come in: nearer, as
 *  when the camera backs out past a wall, they would cross the play the eye
 *  looks at through it. */
export const outsideLineNear = 4;
export const outsideLineFar = 12;

/** How face on the glass must look, 0 edge on and 1 face on, for a line
 *  to start showing and to show whole: nearer edge on the lines pack into
 *  stripes that crawl. */
export const lineFacingFrom = 0.12;
export const lineFacingTo = 0.35;

/** The arithmetic the rule needs, on numbers or on shader nodes, so the
 *  glass and its table test run one rule. */
export interface GlassMath<T> {
    of(value: number): T;
    max(a: T, b: T): T;
    plus(a: T, b: T): T;
    minus(a: T, b: T): T;
    times(a: T, b: T): T;
    over(a: T, b: T): T;
    oneMinus(a: T): T;
    saturate(a: T): T;
    /** Smoothly 0 at `from` to 1 at `to`. */
    ease(from: number, to: number, at: T): T;
}

/** Keep the whole wall visible. Ease to a quieter grid against the sky
 * so a driver sees the roof before the ball reaches it. */
export function readWallPattern<T>(math: GlassMath<T>, slope: T) {
    return math.oneMinus(math.times(math.of(0.32), math.ease(0.15, 1, slope)));
}

/** The lower rows need less of a rise around the ball. On a short
 * wall make the transition before the bend. */
export function readLowRows<T>(
    math: GlassMath<T>,
    aboveRim: T,
    wallHeight: number,
) {
    const top = Math.min(8, wallHeight);
    if (top <= 0) return math.of(0);
    return math.oneMinus(math.ease(top * 0.25, top, aboveRim));
}

/** The lattice's lines seen from inside, opacity: by the eye and far
 *  away, with the metres from the eye the one turns into the other over,
 *  and how much they rise right round the player's car and the ball. */
export const insideLines = {
    near: 0.12,
    far: 0.087,
    fadeFrom: 7,
    fadeTo: 32,
    reveal: 0.11,
    highBall: 0.24,
} as const;

interface GlassCueOptions<T> {
    lowRows: T;
    ballDistance: T;
    carDistance: T;
}

/** Only the ball needs extra contrast against the sky. Keep the tint
 * at the ordinary proximity and let the stronger rise win on overlap. */
export function readGlassCue<T>(
    math: GlassMath<T>,
    { ballDistance, carDistance, lowRows }: GlassCueOptions<T>,
) {
    const proximity = (distance: T) =>
        math.oneMinus(math.ease(2.5, 6, distance));
    const ball = proximity(ballDistance);
    const car = proximity(carDistance);
    const upperBall = math.times(ball, math.oneMinus(lowRows));
    const ordinary = math.of(insideLines.reveal);
    const extra = math.of(insideLines.highBall - insideLines.reveal);
    return {
        reveal: math.max(ball, car),
        rise: math.max(
            math.times(car, ordinary),
            math.plus(math.times(ball, ordinary), math.times(upperBall, extra)),
        ),
        minimumPixels: math.max(
            math.of(1.35),
            math.plus(math.of(1), upperBall),
        ),
    };
}

/** Metres from the eye over which the resting lines come in, and those
 *  round the car and the ball: nearer, as when the camera backs past the
 *  end wall, a line would cross the whole frame. */
const restingNear = [2, 5] as const;
const revealNear = [0.5, 1.5] as const;

/** How face on the glass must look from inside for a line to start
 *  showing and to show whole, and how many pixels a cell must span: past
 *  either, lines pack into stripes that crawl. */
const insideFacing = [0.06, 0.2] as const;
const cellPixelsShown = [6, 14] as const;

/** A line at a pixel, seen from inside. */
export interface LineStroke<T> {
    /** Metres from the pixel to the line's middle. */
    gap: T;
    /** Metres of the glass the pixel spans across the line. */
    pixel: T;
    /** Metres from the line's middle to its edge. */
    line: T | number;
}

interface InsideStroke<T> extends LineStroke<T> {
    minimumPixels?: T;
}

/** A linear edge counts the fraction of each pixel covered by the line.
 *  The shares sum to the stroke width even between whole pixel widths. */
export function readInsideStroke<T>(
    math: GlassMath<T>,
    { gap, pixel, line, minimumPixels }: InsideStroke<T>,
) {
    const half = math.of(0.5);
    const own = math.over(
        typeof line === "number" ? math.of(line) : line,
        pixel,
    );
    const minimum =
        minimumPixels === undefined ? half : math.times(minimumPixels, half);
    const inside = math.minus(math.max(own, minimum), math.over(gap, pixel));
    return math.saturate(math.plus(inside, half));
}

/** A line that runs along the edge of the glass it is drawn on, as the
 *  roof's seam does: `gap` is metres short of that edge. Its middle stands
 *  far enough in that its whole stroke fits on this side, since the glass
 *  past the edge draws none of it, so it keeps its light as the eye moves. */
export function readEdgeStroke<T>(
    math: GlassMath<T>,
    { gap, pixel, line }: LineStroke<T>,
) {
    const half = math.of(0.5);
    const own = typeof line === "number" ? math.of(line) : line;
    const reach = math.plus(
        math.max(own, math.times(pixel, half)),
        math.times(pixel, half),
    );
    const off = math.minus(gap, reach);
    return readInsideStroke(math, {
        gap: math.max(off, math.minus(math.of(0), off)),
        pixel,
        line,
    });
}

/** What one pixel of glass sees on a face the eye stands inside of. */
export interface InsideSight<T> {
    /** The share of the pixel a lattice line covers, 0 to 1. */
    lattice: T;
    /** The face's own share of the lines: more on the lowest rows, less
     *  on the roof. */
    band: T;
    /** Metres from the eye. */
    eye: T;
    /** How face on the glass looks, 0 edge on and 1 face on. */
    facing: T;
    /** Pixels one cell spans, the way it spans the fewest. */
    cellPixels: T;
    /** Local increase in opacity before the eye and angle fades. */
    rise: T;
}

/** The opacity of the lattice's lines on a face the eye stands inside of. */
export function readInsideLines<T>(
    math: GlassMath<T>,
    { lattice, band, eye, facing, cellPixels, rise }: InsideSight<T>,
) {
    const { near, far, fadeFrom, fadeTo } = insideLines;
    const strength = math.plus(
        math.of(near),
        math.times(math.of(far - near), math.ease(fadeFrom, fadeTo, eye)),
    );
    const resting = math.times(
        math.times(strength, band),
        math.ease(...restingNear, eye),
    );
    const risen = math.times(rise, math.ease(...revealNear, eye));
    const shown = math.times(
        math.ease(...insideFacing, facing),
        math.ease(...cellPixelsShown, cellPixels),
    );
    return math.times(math.times(lattice, math.plus(resting, risen)), shown);
}

/** The opacity of glass on a face the eye stands inside of: its tint and
 *  its lattice after their own fades, `resting`, never under the veil. */
export function readInsideGlass<T>(math: GlassMath<T>, resting: T) {
    return math.max(resting, math.of(glassFloors.insideVeil));
}

/** What one pixel of glass sees on a face the eye stands outside of. */
export interface OutsideSight<T> {
    /** The share of the pixel a lattice line covers, 0 to 1. */
    lattice: T;
    /** How face on the glass looks, 0 edge on and 1 face on. */
    facing: T;
    /** Metres from the eye. */
    eye: T;
    /** The hole round the player's car or the ball, 1 at its middle and 0
     *  past its soft edge. */
    hole: T;
}

/** The glass on a face the eye stands outside of: its lines, gone within
 *  a few metres of the eye and edge on, over a veil they never go under, and
 *  all of it cleared by the hole round the car and the ball. `line` is the
 *  lines alone and `veiled` the two together before the hole. */
export function readOutsideGlass<T>(
    math: GlassMath<T>,
    { lattice, facing, eye, hole }: OutsideSight<T>,
) {
    const line = math.times(
        math.times(lattice, math.of(glassFloors.outsideLine)),
        math.times(
            math.ease(lineFacingFrom, lineFacingTo, facing),
            math.ease(outsideLineNear, outsideLineFar, eye),
        ),
    );
    const veiled = math.max(math.of(glassFloors.outsideVeil), line);
    return { line, veiled, opacity: math.times(veiled, math.oneMinus(hole)) };
}
