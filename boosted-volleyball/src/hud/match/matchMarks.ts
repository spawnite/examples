import { MathUtils, type Camera, type Vector3Like } from "three";
import { clampToFlatFloor, type ArenaNumbers } from "../../arena/dimensions";
import { readCurveRadius } from "../../arena/surface";
import { ringMinorPixels } from "../../views/ball/ballRing";
import { RallyPhase } from "../../ball/ball";
import { MatchPhase } from "../../rules/matchState";
import type { Side } from "../../rules/sides";
import { TouchState, type TouchReading } from "../../rules/touchState";
import {
    readScreenOutline,
    type OutlineExtents,
    type ScreenSize,
} from "../../views/camera/screenProjection";

//  The match HUD's marks, apart from their drawing: the pips under the
//  score, the crossed ball at the ball and the teammate's pill from the
//  touch state, the set key's state, where the ball's mark and the edge
//  arrow stand on the screen, the escalation's trigger, and the boost's
//  segments. Sizes are in HUD units, one pixel of a 1080-row screen.

/** The pips under the score: the side holding the ball and its count. */
export interface PipRow {
    side: Side;
    /** Pips lit, one a touch used. */
    used: number;
    total: number;
    /** The local side's last touch is still to take: the empty pip after
     *  the lit ones is drawn in gold, locked out or not. */
    isLast: boolean;
    /** Every touch used: the row flashes once and settles. */
    isFull: boolean;
    /** A final touch's flash: the touch's game seconds, so each one
     *  flashes anew, even on a row that looks the same. */
    flashAt?: number;
    /** The pip of the local player's own touch while it locks them alone
     *  out of the next, so the teammate must play: the score shows the
     *  lockout tag. None while the whole side must let the ball cross, as
     *  after a serve or on a full row. */
    ownAt?: number;
}

/** `readPipRow`'s options. */
export interface ReadPipRowOptions {
    /** The local player's own touch is the side's newest. */
    isOwnLast?: boolean;
}

/** The pips for the local player of `side`: the side holding the ball's,
 *  none while the serve is held or with the touch limit off. Where
 *  `isOwnLast` and the teammate must play, the player's own touch is the
 *  side's newest and locks them alone out of the next, so that pip is
 *  theirs. */
export function readPipRow<Car>(
    reading: TouchReading<Car>,
    side: Side,
    { isOwnLast = false }: ReadPipRowOptions = {},
): PipRow | null {
    const total = reading.touchesPerSide;
    if (total === null || reading.state === TouchState.Serve) return null;
    const used = reading.touchesUsed;
    const isOwn =
        isOwnLast &&
        reading.state === TouchState.Teammate &&
        reading.ballSide === side &&
        used > 0 &&
        used < total;
    return {
        side: reading.ballSide,
        used,
        total,
        isLast: reading.ballSide === side && used === total - 1,
        isFull: used >= total,
        ...(isOwn && { ownAt: used - 1 }),
    };
}

/** Fade the name by the car centre's depth in metres. At half a metre
 *  the anchor over its roof can already be behind the eye. */
export function readNameOpacity(depth: number) {
    return MathUtils.smoothstep(depth, 0.5, 1.25);
}

/** The teammate's pill over its car. */
export enum MateMode {
    /** A name pill and nothing else. */
    Plain = "plain",
    /** The teammate must play: the team's pill and a chevron, or the edge
     *  arrow while it is off the screen. */
    Must = "must",
    /** The teammate touched last, or the ball must cross: a dim pill with
     *  the crossed ball. */
    Dim = "dim",
}

/** The marks on the court for the local player `car`: the crossed ball
 *  only while the player may not touch a ball on its side, and the
 *  teammate's pill. */
export function readCourtMarks<Car>(
    reading: TouchReading<Car>,
    car: Car,
): { isBallMarked: boolean; mate: MateMode } {
    switch (reading.state) {
        case TouchState.Teammate:
            return { isBallMarked: true, mate: MateMode.Must };
        case TouchState.MustCross:
            return { isBallMarked: true, mate: MateMode.Dim };
        case TouchState.Serve:
        case TouchState.TheirSide:
            return { isBallMarked: false, mate: MateMode.Plain };
        default:
            return {
                isBallMarked: false,
                mate: reading.mustPlay === car ? MateMode.Dim : MateMode.Plain,
            };
    }
}

/** A name's box on the screen, by its foot's middle, in pixels. */
export interface TagBox {
    x: number;
    y: number;
    width: number;
    height: number;
}

/** Whether two boxes overlap, more than touching. */
export function isBoxOverlap(a: TagBox, b: TagBox): boolean {
    return (
        Math.abs(a.x - b.x) < (a.width + b.width) / 2 &&
        a.y > b.y - b.height &&
        a.y - a.height < b.y
    );
}

/** How far the ring climbs the boards. The nearest point where its
 *  whole footprint fits on flat sand gives the run up the quarter circle.
 *  The floor's inset also accounts for the diagonal corner walls. */
export function readRingRise({
    arena,
    x,
    z,
    radius,
}: {
    arena: ArenaNumbers;
    x: number;
    z: number;
    radius: number;
}) {
    const curve = readCurveRadius(arena);
    if (!curve) return 0;
    const foot = clampToFlatFloor(arena, x, z, radius);
    const run = Math.min(curve, Math.hypot(x - foot.x, z - foot.z));
    return curve - Math.sqrt(curve * curve - run * run);
}

/** Project both the flat footprint and the height it reaches on a curve.
 *  Clip at the eye before projecting. */
export function readRingBox({
    centre: { x, y, z },
    radius,
    camera,
    size,
    rise = 0,
}: {
    centre: Vector3Like;
    radius: number;
    camera: Camera;
    size: ScreenSize;
    rise?: number;
}): TagBox | null {
    const corners = [
        { x: x - radius, y, z: z - radius },
        { x: x + radius, y, z: z - radius },
        { x: x + radius, y, z: z + radius },
        { x: x - radius, y, z: z + radius },
    ];
    const points = readScreenOutline(corners, camera, size);
    if (rise > 0) {
        for (const corner of corners) corner.y += rise;
        points.push(...readScreenOutline(corners, camera, size));
    }
    if (points.length === 0) return null;
    const xs = points.map((point) => point.x);
    const ys = points.map((point) => point.y);
    // Half the minimum height plus two pixels for the outline and rounding.
    const padding = ringMinorPixels / 2 + 2;
    const left = Math.min(...xs) - padding;
    const right = Math.max(...xs) + padding;
    const top = Math.min(...ys) - padding;
    const bottom = Math.max(...ys) + padding;
    return {
        x: (left + right) / 2,
        y: bottom,
        width: right - left,
        height: bottom - top,
    };
}

interface BallBadge {
    x: number;
    y: number;
    diameter: number;
    peakScale: number;
}

/** Where the names stand this frame. Each name over a car keeps its car's
 *  place, as Rocket League's do: it never slides, lifts or hides while its
 *  car is on the screen, so it reads as part of the car. Over the ball,
 *  its ring, the crossed ball or the landing guide it dims in place. Where
 *  names overlap, the teammate's draws over every opponent's and a nearer
 *  opponent's over a farther one's, by `layer`. Only the off-screen arrow
 *  moves, up or down its edge within the usual band, to clear a mark. */
export function placeNames({
    mate,
    edgeHeight,
    foes,
    protectedBoxes: marks,
    badge,
    gap,
}: {
    mate: TagBox | null;
    edgeHeight?: number;
    foes: readonly (TagBox & { metres: number })[];
    protectedBoxes: readonly TagBox[];
    badge?: BallBadge | null;
    gap: number;
}) {
    const protectedBoxes = badge ? [...marks, readBadgeBox(badge)] : marks;
    const coversPlay = (box: TagBox) =>
        protectedBoxes.some((other) => isBoxOverlap(box, other));

    // If two marks overlap, a slide past the nearer edge alone may
    // leave the arrow on the second mark. Try each edge against both.
    function slideOnEdge(box: TagBox, screenHeight: number) {
        if (!coversPlay(box)) return box;
        let best = box;
        let least = Infinity;
        for (const mark of protectedBoxes) {
            for (const sign of [-1, 1]) {
                const next = {
                    ...box,
                    y:
                        sign < 0
                            ? mark.y - mark.height - gap
                            : mark.y + box.height + gap,
                };
                const centre = next.y - box.height / 2;
                if (
                    centre < edgeBand.top * screenHeight ||
                    centre > edgeBand.bottom * screenHeight
                )
                    continue;
                const distance = Math.abs(next.y - box.y);
                if (distance < least && !coversPlay(next)) {
                    best = next;
                    least = distance;
                }
            }
        }
        return coversPlay(best) ? null : best;
    }

    let shown: (TagBox & { isDim: boolean }) | null = null;
    if (mate && edgeHeight !== undefined) {
        const moved = slideOnEdge(mate, edgeHeight);
        shown = moved && { ...moved, isDim: false };
    } else if (mate) shown = { ...mate, isDim: coversPlay(mate) };
    const farthestFirst = foes
        .map((foe, index) => ({ metres: foe.metres, index }))
        .sort((a, b) => b.metres - a.metres)
        .map(({ index }) => index);
    return {
        mate: shown,
        foes: foes.map((foe, index) => ({
            x: foe.x,
            y: foe.y,
            isDim: coversPlay(foe),
            layer: farthestFirst.indexOf(index) + 1,
        })),
    };
}

/** The set key's state. It never lights for the ball's range: judging
 *  the range is the player's skill. */
export enum SetKeyState {
    Ready = "ready",
    /** Dimmed, its rim filling clockwise as the key comes back. */
    Cooling = "cooling",
    /** Dimmed when the side spent its set or the player may not touch
     *  the ball, its rim filling while the cooldown runs beneath. */
    Locked = "locked",
}

/** The set key from the local car's set and the touch rule: its state,
 *  and the share of the cooldown still to go, 0 to 1. A lock keeps the
 *  share, so the rim fills from the press whatever locks the key, and a
 *  lock that outlasts the cooldown never shows the key ready. */
export function readSetKey({
    isSpent,
    secondsLeft,
    cooldownSeconds,
    isLockedOut,
}: {
    isSpent: boolean;
    secondsLeft: number;
    cooldownSeconds: number;
    isLockedOut: boolean;
}): { state: SetKeyState; left: number } {
    const left =
        secondsLeft > 0 && cooldownSeconds > 0
            ? Math.min(1, secondsLeft / cooldownSeconds)
            : 0;
    if (isSpent || isLockedOut) return { state: SetKeyState.Locked, left };
    if (left > 0) return { state: SetKeyState.Cooling, left };
    return { state: SetKeyState.Ready, left: 0 };
}

/** Seconds a cooldown first seen may stand off the span it began with:
 *  a step's lag, or a predicted press a step ahead of the clock. */
const rimSlackSeconds = 0.25;

/** The seconds the set key's rim fills over, from `firstLeft`, the
 *  seconds the cooldown had left when the page first saw it. The room
 *  charges a set's full cooldown or a whiff's shorter one and replicates
 *  only when it ends, so the rim takes the shortest span that holds what
 *  was left: a whiff's rim then starts empty, as a set's does. */
export function readSetRimSeconds(
    firstLeft: number,
    tuning: { setCooldownSeconds: number; setWhiffSeconds: number },
): number {
    const spans = [tuning.setWhiffSeconds, tuning.setCooldownSeconds]
        .filter((span) => span > 0)
        .sort((a, b) => a - b);
    return (
        spans.find((span) => firstLeft <= span + rimSlackSeconds) ?? firstLeft
    );
}

/** Units of the top band the score holds: the ball's mark stays under it. */
export const scoreBandUnits = 150;
/** Pixels the alert's red ring reaches past the mark's disc. */
const alertRingPixels = 5.4;

function readBadgeRadius(diameter: number, peakScale: number) {
    return (diameter / 2 + alertRingPixels) * peakScale;
}

/** The badge is placed by its center. A name dims over its box at the
 *  peak of the alert, so the pulse never makes a name flicker. */
function readBadgeBox({ x, y, diameter, peakScale }: BallBadge): TagBox {
    const radius = readBadgeRadius(diameter, peakScale);
    return { x, y: y + radius, width: radius * 2, height: radius * 2 };
}

/** Pixels between the ball's outline and the mark's disc, at every size:
 *  a gap in units would close at 1366 by 768, where the disc's 22 px
 *  floor outgrows its units. */
const markGapPixels = 9;

/** Where the crossed ball's centre stands, in pixels, for a ball drawn at
 *  `x` and `y` with its outline reaching `extents` toward each side, `unit`
 *  pixels to the HUD unit, the mark `badge` pixels across: at the ball's
 *  upper right, or beside a ball in the score's band at its height, held
 *  under the band, its disc `markGapPixels` off the outline either way.
 *  Each side is measured on its own, since a near ball's outline stretches
 *  away from the screen's middle and reaches far on one side only. */
export function placeBallMark({
    x,
    y,
    extents,
    unit,
    badge,
    width,
    height,
    peakScale,
}: {
    x: number;
    y: number;
    extents: OutlineExtents;
    unit: number;
    badge: number;
    /** The screen's width: a mark whose escalation peak would pass its
     *  right edge stands on the ball's left, where that fits. */
    width: number;
    /** The screen's height: a place whose peak would pass the bottom edge,
     *  beside a near ball low on the screen, gives way to another. */
    height: number;
    /** The escalation's peak scale, `touchAlertScale`. */
    peakScale: number;
}): { x: number; y: number } {
    const band = scoreBandUnits * unit;
    const clear = markGapPixels + badge / 2;
    const peak = readBadgeRadius(badge, peakScale);
    const beside = (side: 1 | -1) => ({
        x: x + side * ((side > 0 ? extents.right : extents.left) + clear),
        y: Math.max(y, band),
    });
    const above = (side: 1 | -1) => {
        const reach =
            ((side > 0 ? extents.upRight : extents.upLeft) + clear) *
            Math.SQRT1_2;
        return y - reach < band
            ? beside(side)
            : { x: x + side * reach, y: y - reach };
    };
    //  Upper right first, then upper left, then level on either side, for
    //  a ball near an edge whose diagonal place falls off the screen: the
    //  first whose peak fits inside every edge, or the one nearest to.
    const places = [above(1), above(-1), beside(1), beside(-1)];
    const room = (place: { x: number; y: number }) =>
        Math.min(
            place.x - peak,
            width - place.x - peak,
            place.y - peak,
            height - place.y - peak,
        );
    return (
        places.find((place) => room(place) >= 0) ??
        places.reduce((best, place) =>
            room(place) > room(best) ? place : best,
        )
    );
}

/** The screen's middle band the edge arrow's height keeps to, as shares
 *  of its height, where an eye on the ball catches it, clear of the score
 *  and the meters. */
const edgeBand = { top: 0.3, bottom: 0.62 };

/** Units in from the screen's own edge the edge arrow's tip stands. */
const edgeInsetUnits = 22;

/** Where the edge arrow stands for a teammate projected to `x` and `y` in
 *  a screen `width` by `height`: the nearer side, its tip just inside the
 *  screen's edge on that side at every aspect, since an arrow at an
 *  ultrawide's 16:9 column points off the screen from inside the court,
 *  and the height, held in the middle band. Null while the teammate is
 *  on the screen. A point behind the camera is mirrored, since it
 *  projects through the eye. */
export function placeEdgeArrow({
    x,
    y,
    isBehind,
    width,
    height,
    unit,
}: {
    x: number;
    y: number;
    isBehind: boolean;
    width: number;
    height: number;
    unit: number;
}): { side: "left" | "right"; x: number; y: number } | null {
    const isOnScreen =
        !isBehind && x >= 0 && x <= width && y >= 0 && y <= height;
    if (isOnScreen) return null;
    const seenX = isBehind ? width - x : x;
    const top = edgeBand.top * height;
    const bottom = edgeBand.bottom * height;
    const tipInset = edgeInsetUnits * unit;
    const side = seenX < width / 2 ? "left" : "right";
    return {
        side,
        x: side === "left" ? tipInset : width - tipInset,
        y: Math.min(bottom, Math.max(top, y)),
    };
}

/** The escalation's trigger: metres from the ball, closing speed in
 *  metres a second, and the quiet after the player's own touch. */
export const escalationRules = {
    metres: 8,
    closingSpeed: 3,
    quietSeconds: 0.6,
};

/** The third touch's cue: how long a final touch's full row stays, its
 *  flash included, and the age past which a cue arrives too late to show
 *  or sound, on the room's clock. */
export const touchCueRules = {
    flashSeconds: 0.4,
    /** The row's flash animation, `ss-pips-flash`: all a flash shows
     *  when another waits behind it or the side touches again. */
    cutSeconds: 0.18,
    maxAgeSeconds: 0.5,
};

/** Seconds an age may pass the limit by: game seconds are ticks over 60,
 *  so a cue exactly at the limit can read a hair over it. */
const ageTolerance = 1e-6;

/** The full row a counted touch flashes, or null: only a side's final
 *  legal touch flashes, and only while it is fresh. The row comes from
 *  the touch itself, since the state it arrives beside may already show
 *  a later moment. */
export function readTouchCue(
    {
        side,
        isFinal,
        atSeconds,
    }: { side: Side; isFinal: boolean; atSeconds: number },
    {
        ageSeconds,
        touchesPerSide,
    }: { ageSeconds: number; touchesPerSide: number },
    rules = touchCueRules,
): PipRow | null {
    if (!isFinal || ageSeconds > rules.maxAgeSeconds + ageTolerance)
        return null;
    return {
        side,
        used: touchesPerSide,
        total: touchesPerSide,
        isLast: false,
        isFull: true,
        flashAt: atSeconds,
    };
}

/** A final touch's flash, and whether it sounds: the local side's does. */
export interface FlashCue {
    row: PipRow;
    isLocal: boolean;
}

/** One side's final touches waiting to flash, the first showing: when
 *  it began to show, the side's newest counted touch, and whether the
 *  side touched again while it showed. */
export interface FlashQueue {
    cues: FlashCue[];
    startedAt: number | null;
    lastTouchAt: number;
    isInterrupted: boolean;
}

/** The queue after the side's counted touch at `atSeconds`, with `row`
 *  where it flashes. Each final touch waits its turn, so two in one frame
 *  both show. Any touch of the side while a flash shows ends it, so the
 *  live count or the newer flash shows. */
export function hearFlashTouch(
    queue: FlashQueue,
    { atSeconds }: { atSeconds: number },
    row: PipRow | null,
    isLocal = false,
): FlashQueue {
    return {
        cues: row ? [...queue.cues, { row, isLocal }] : queue.cues,
        startedAt: queue.startedAt,
        lastTouchAt: Math.max(queue.lastTouchAt, atSeconds),
        isInterrupted: queue.isInterrupted || queue.startedAt !== null,
    };
}

/** The queue at game time `now`. The first cue shows for the flash's
 *  time, or only its animation where another waits or the side's next
 *  touch came with it, and ends at once where the side touched again
 *  while it showed. */
export function advanceFlashQueue(
    queue: FlashQueue,
    now: number,
    rules = touchCueRules,
): FlashQueue {
    const [head, ...rest] = queue.cues;
    if (!head) return queue;
    const startedAt = queue.startedAt ?? now;
    const isCut =
        rest.length > 0 || queue.lastTouchAt > (head.row.flashAt ?? -Infinity);
    const seconds = isCut ? rules.cutSeconds : rules.flashSeconds;
    if (!queue.isInterrupted && now < startedAt + seconds)
        return startedAt === queue.startedAt ? queue : { ...queue, startedAt };
    return {
        cues: rest,
        startedAt: rest.length > 0 ? now : null,
        lastTouchAt: queue.lastTouchAt,
        isInterrupted: false,
    };
}

/** Whether a teammate's final touch starts a new lockout for the local
 *  player. It does unless the player's own touch was the side's counted
 *  touch just before it, which already locked the player out. */
export function isNewLockout(
    previous: { isOwn: boolean; count: number } | null,
    final: { count: number },
): boolean {
    return !(previous?.isOwn && previous.count === final.count - 1);
}

/** When the local player's current lockout began, or null once the
 *  player may touch again. `touchAt` is the newest counted touch that
 *  starts one: the player's own, or the side's final touch. Such a touch
 *  inside a lockout starts a new one, even where the page missed the
 *  moment the player was free between the two. */
export function readLockoutSince(
    since: number | null,
    isLockedOut: boolean,
    touchAt: number,
    nowSeconds: number,
): number | null {
    if (!isLockedOut) return null;
    if (since === null) return Math.max(touchAt, nowSeconds);
    return touchAt > since ? touchAt : since;
}

/** Seconds of distance the closing speed is measured over. */
const closingWindowSeconds = 0.1;

/** One frame's distance to the ball. */
export interface DistanceSample {
    seconds: number;
    metres: number;
}

/** The speed the car closes on the ball, in metres a second, over the
 *  last tenth of a second: adds this frame to `samples` and drops those
 *  older than the window needs. */
export function readClosingSpeed(
    samples: DistanceSample[],
    seconds: number,
    metres: number,
): number {
    samples.push({ seconds, metres });
    const start = seconds - closingWindowSeconds;
    while (samples.length > 2 && samples[1].seconds <= start) samples.shift();
    const [first, second] = samples;
    //  The window's start falls between two frames: the distance there is
    //  interpolated, so a slow frame rate reads no frame from before it.
    if (first.seconds < start && second.seconds > start) {
        const along =
            (start - first.seconds) / (second.seconds - first.seconds);
        const startMetres =
            first.metres + (second.metres - first.metres) * along;
        return (startMetres - metres) / closingWindowSeconds;
    }
    const span = seconds - first.seconds;
    return span > 0 ? (first.metres - metres) / span : 0;
}

/** The closing speed this frame, sampled whether or not the player is
 *  locked out, so the first locked-out frame reads the approach before
 *  it. A gap in the poses starts it afresh and reads null. */
export function readApproach(
    samples: DistanceSample[],
    {
        isDrawn,
        seconds,
        metres,
    }: { isDrawn: boolean; seconds: number; metres: number },
): number | null {
    if (!isDrawn) {
        samples.length = 0;
        return null;
    }
    return readClosingSpeed(samples, seconds, metres);
}

/** Metres a second the closing speed may fall short of its bar by, for
 *  the rounding of a speed read from frame times. */
const speedTolerance = 1e-6;

/** Seconds the quiet may fall short by: game seconds are ticks over 60,
 *  so the tick that ends it can read a hair under. */
const secondsTolerance = 1e-6;

/** The escalation's memory: the lockout it watches, and whether it fired
 *  in it. */
export interface EscalationState {
    key: number | null;
    hasFired: boolean;
}

/** The escalation's next state, and whether it fires now: once a lockout,
 *  named by `lockoutKey` (null while the player may touch), when the
 *  player drives at the ball within the rules' reach. */
export function stepEscalation(
    last: EscalationState,
    {
        lockoutKey,
        metres,
        closingSpeed,
        secondsSinceOwnTouch,
    }: {
        lockoutKey: number | null;
        metres: number;
        closingSpeed: number;
        /** Seconds since the player's own last touch, from the contact
         *  stream: Infinity before one. */
        secondsSinceOwnTouch: number;
    },
    rules = escalationRules,
): { state: EscalationState; fire: boolean; isEligible: boolean } {
    if (lockoutKey === null)
        return {
            state: { key: null, hasFired: false },
            fire: false,
            isEligible: false,
        };
    const hasFired = last.key === lockoutKey && last.hasFired;
    const isEligible =
        metres <= rules.metres &&
        closingSpeed >= rules.closingSpeed - speedTolerance &&
        secondsSinceOwnTouch >= rules.quietSeconds - secondsTolerance;
    const fire = !hasFired && isEligible;
    return {
        state: { key: lockoutKey, hasFired: hasFired || fire },
        fire,
        isEligible,
    };
}

/** Whether `point`, a mark's place, stands inside the screen: a mark
 *  past an edge, in front of the camera or not, is not seen. */
export function isOnScreen(
    point: { x: number; y: number } | null,
    { width, height }: { width: number; height: number },
): boolean {
    return (
        point !== null &&
        point.x >= 0 &&
        point.x <= width &&
        point.y >= 0 &&
        point.y <= height
    );
}

/** The escalation's pulse: the lockout it fired in, the game's clock
 *  time it ends at, and whether it waits for the badge to show. */
export interface AlertState {
    key: number | null;
    until: number;
    isPending: boolean;
}

/** The pulse after this frame. It starts when the escalation fires, or,
 *  where the badge was off the screen then, on the first frame the badge
 *  shows with the escalation's conditions still met. It ends at its time,
 *  when the badge hides, or when its lockout ends or gives way to a new
 *  one, so it never carries into the next. */
export function stepAlert(
    last: AlertState,
    {
        key,
        isShown,
        fire,
        isEligible,
        now,
    }: {
        key: number | null;
        isShown: boolean;
        fire: boolean;
        /** The escalation's conditions hold this frame, fired or not. */
        isEligible: boolean;
        now: number;
    },
    seconds: number,
): AlertState {
    const ended = { key, until: -Infinity, isPending: false };
    if (fire)
        return isShown
            ? { key, until: now + seconds, isPending: false }
            : { ...ended, isPending: true };
    if (key !== last.key) return ended;
    if (last.isPending)
        return isShown && isEligible
            ? { key, until: now + seconds, isPending: false }
            : last;
    if (!isShown || now >= last.until) return ended;
    return last;
}

/** Each of `count` segments' fill, 0 to 1, for a bar at `share`. */
export function readBoostSegments(share: number, count: number): number[] {
    const filled = Math.min(1, Math.max(0, share)) * count;
    return Array.from({ length: count }, (_, index) =>
        Math.min(1, Math.max(0, filled - index)),
    );
}

/** The side whose digit takes its team's colour: the scoring side, for
 *  the point's beat alone. */
export function readScoringSide({
    phase,
    pointSide,
}: {
    phase: MatchPhase;
    pointSide: Side | null;
}): Side | null {
    return phase === MatchPhase.Point ? pointSide : null;
}

/** Whether a rally is live: the ball in play in a match, when nothing
 *  but the play holds the screen. */
export function isRallyLive({
    matchPhase,
    rallyPhase,
}: {
    matchPhase: MatchPhase | null;
    rallyPhase: RallyPhase | null;
}): boolean {
    return matchPhase === MatchPhase.Playing && rallyPhase === RallyPhase.Rally;
}
