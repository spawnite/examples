import {
    Quaternion,
    Vector3,
    type QuaternionLike,
    type Vector3Like,
} from "three";
import { carSize } from "../car/car";
import { strikeBoxCentre, strikeBoxHalf } from "../car/sprung";

//  The touch: where in one tick a car's body first meets the ball. The car
//  moves from its pose at the tick's start to its pose after its move, its
//  box turned by its full attitude, and the ball along its flight between
//  the two Input samples. The tick is tested in equal substeps, the car's
//  position and attitude blended between its two poses. A touch needs the
//  ball's surface on the box and the two closing at the contact point, so
//  a ball leaving the car is never touched again. Only `+ - * /` and
//  `Math.sqrt`, so the page and the room agree to the bit.

/** The car's and the ball's motion over one tick. */
export interface TouchInput {
    carFrom: Vector3Like;
    carTo: Vector3Like;
    /** The car's full attitude at the tick's start and after its move. */
    carRotationFrom: QuaternionLike;
    carRotationTo: QuaternionLike;
    ballFrom: Vector3Like;
    ballTo: Vector3Like;
    ballRadius: number;
    tickSeconds: number;
    /** Equal parts of the tick tested in turn, at each part's end. */
    substeps: number;
    /** The share of the tick from which the rules allow a touch: an
     *  earlier one is passed over.
     *  @defaultValue 0 */
    legalFrom?: number;
    /** The share of the tick at which the ball met the floor: a touch at
     *  or after it is refused, so the floor wins a tie.
     *  @defaultValue Infinity */
    floorFraction?: number;
    /** The car's own speed and spin about the world's axes, from its
     *  record: where given, the touch reads them rather than the
     *  difference of the two poses. */
    carMotion?: { velocity: Vector3Like; spin: Vector3Like };
    /** The car's box, where it is not today's about the car's origin. */
    carBox?: CarBox;
}

/** A touch: where and how the car's body met the ball. */
export interface Touch {
    /** The share of the tick, 0 to 1, of the touch. */
    fraction: number;
    /** The ball's centre at the touch: the launch's start. */
    ballPosition: Vector3;
    ballVelocity: Vector3;
    /** The car's centre and attitude at the touch. */
    carPosition: Vector3;
    carRotation: Quaternion;
    /** The car's centre's velocity over the tick. */
    carVelocity: Vector3;
    /** The car's turn rate over the tick, radians a second about each
     *  world axis. */
    spin: Vector3;
    /** The box's point nearest the ball's centre, and the unit normal
     *  from it to the ball's centre. */
    point: Vector3;
    normal: Vector3;
    /** The car's body's velocity at `point`: its centre's plus its spin's. */
    pointVelocity: Vector3;
    /** Metres a second the body and the ball close at along the normal. */
    closingSpeed: number;
    /** The part of `closingSpeed` the car's spin gave. */
    spinClosingSpeed: number;
    /** From the ball's surface to the box: 0 or less, its depth inside. */
    gap: number;
}

/** Metres of air between a car's box and the ball that part a contact:
 *  past the touch's own tolerance, so a ball rolling along the bonnet
 *  stays one contact. */
export const partedGap = 0.05;

/** Halves of the car's box the test measures against, metres: its width,
 *  height and length. */
export type BoxHalves = readonly [number, number, number];

/** The distance from `point`, in the box's frame, to a box of `halves`
 *  about its centre: negative inside. */
export function measureBoxDistance(point: Vector3Like, halves: BoxHalves) {
    const qx = Math.abs(point.x) - halves[0];
    const qy = Math.abs(point.y) - halves[1];
    const qz = Math.abs(point.z) - halves[2];
    const ox = qx > 0 ? qx : 0;
    const oy = qy > 0 ? qy : 0;
    const oz = qz > 0 ? qz : 0;
    const outside = Math.sqrt(ox * ox + oy * oy + oz * oz);
    const deepest = qx > qy ? (qx > qz ? qx : qz) : qy > qz ? qy : qz;
    return outside + (deepest < 0 ? deepest : 0);
}

//  Scratch, written in place.
const fromTurn = new Quaternion();
const toTurn = new Quaternion();
const turn = new Quaternion();
const toCarFrame = new Quaternion();
const carAt = new Vector3();
const ballAt = new Vector3();
const local = new Vector3();
const nearest = new Vector3();
const normal = new Vector3();
const arm = new Vector3();
const pointVelocity = new Vector3();
const carVelocity = new Vector3();
const noOffset: Readonly<Vector3> = new Vector3();
const ballVelocity = new Vector3();
const spin = new Vector3();

/** Blends `from` toward `to` by `share` into `out`, along the shorter way
 *  round, and normalizes it: a tick's turn is small, so this stays within
 *  a hair of the arc. */
function blendTurn(
    from: Quaternion,
    to: Quaternion,
    share: number,
    out: Quaternion,
) {
    const sign = from.dot(to) < 0 ? -1 : 1;
    out.set(
        from.x + (to.x * sign - from.x) * share,
        from.y + (to.y * sign - from.y) * share,
        from.z + (to.z * sign - from.z) * share,
        from.w + (to.w * sign - from.w) * share,
    );
    const length = Math.sqrt(
        out.x * out.x + out.y * out.y + out.z * out.z + out.w * out.w,
    );
    return out.set(
        out.x / length,
        out.y / length,
        out.z / length,
        out.w / length,
    );
}

/** Writes into `out` the turn rate taking `from` to `to` over `seconds`,
 *  radians a second about each world axis: twice the vector part of the
 *  turn between them, which is the angle times the axis for a tick's
 *  small turn. */
function readSpin(
    from: Quaternion,
    to: Quaternion,
    seconds: number,
    out: Vector3,
) {
    turn.copy(from).invert().premultiply(to);
    const sign = turn.w < 0 ? -1 : 1;
    return out.set(turn.x, turn.y, turn.z).multiplyScalar((2 * sign) / seconds);
}

/** How many halvings narrow a touch between its last clear moment and its
 *  first touching substep: a 4th of a tick to under a 250,000th, a few
 *  microns at the speed cap. */
const touchNarrowings = 16;

/** The first touch of `input`'s car on its ball inside the legal span of
 *  the tick, against a car's box of `halves`, or null. */
export function findTouch(
    input: TouchInput,
    halves: BoxHalves = defaultHalves,
): Touch | null {
    const { carFrom, carTo, ballFrom, ballTo, ballRadius } = input;
    const { tickSeconds, substeps } = input;
    const legalFrom = input.legalFrom ?? 0;
    const floor = input.floorFraction ?? Infinity;
    fromTurn.set(
        input.carRotationFrom.x,
        input.carRotationFrom.y,
        input.carRotationFrom.z,
        input.carRotationFrom.w,
    );
    toTurn.set(
        input.carRotationTo.x,
        input.carRotationTo.y,
        input.carRotationTo.z,
        input.carRotationTo.w,
    );
    const box = input.carBox?.halves ?? halves;
    const centre = input.carBox?.centre ?? noOffset;
    const motion = input.carMotion;
    if (motion)
        carVelocity.set(
            motion.velocity.x,
            motion.velocity.y,
            motion.velocity.z,
        );
    else
        carVelocity
            .set(carTo.x - carFrom.x, carTo.y - carFrom.y, carTo.z - carFrom.z)
            .multiplyScalar(1 / tickSeconds);
    ballVelocity
        .set(
            ballTo.x - ballFrom.x,
            ballTo.y - ballFrom.y,
            ballTo.z - ballFrom.z,
        )
        .multiplyScalar(1 / tickSeconds);
    if (motion) spin.set(motion.spin.x, motion.spin.y, motion.spin.z);
    else readSpin(fromTurn, toTurn, tickSeconds, spin);
    /** Places the car and the ball at `fraction` of the tick, in the
     *  scratch, and answers the gap between them. */
    const placeAt = (fraction: number) => {
        carAt.set(
            carFrom.x + (carTo.x - carFrom.x) * fraction,
            carFrom.y + (carTo.y - carFrom.y) * fraction,
            carFrom.z + (carTo.z - carFrom.z) * fraction,
        );
        ballAt.set(
            ballFrom.x + (ballTo.x - ballFrom.x) * fraction,
            ballFrom.y + (ballTo.y - ballFrom.y) * fraction,
            ballFrom.z + (ballTo.z - ballFrom.z) * fraction,
        );
        blendTurn(fromTurn, toTurn, fraction, turn);
        toCarFrame.copy(turn).invert();
        local.copy(ballAt).sub(carAt).applyQuaternion(toCarFrame).sub(centre);
        return measureBoxDistance(local, box) - ballRadius;
    };
    /** The touch at `fraction`, placed there, or null where the two do
     *  not close. */
    const touchAt = (fraction: number): Touch | null => {
        const gap = placeAt(fraction);
        //  The box's point nearest the ball's centre, and the normal from
        //  it; with the centre inside the box, from the box's centre.
        nearest.set(
            clamp(local.x, box[0]),
            clamp(local.y, box[1]),
            clamp(local.z, box[2]),
        );
        normal.copy(local).sub(nearest);
        const isInside = normal.lengthSq() === 0;
        if (isInside) normal.copy(local);
        if (normal.lengthSq() === 0) normal.set(0, 1, 0);
        normal.normalize().applyQuaternion(turn);
        nearest.add(centre).applyQuaternion(turn).add(carAt);
        if (isInside) nearest.copy(ballAt);
        arm.copy(nearest).sub(carAt);
        pointVelocity.copy(spin).cross(arm).add(carVelocity);
        const spinClosing =
            (pointVelocity.x - carVelocity.x) * normal.x +
            (pointVelocity.y - carVelocity.y) * normal.y +
            (pointVelocity.z - carVelocity.z) * normal.z;
        const closing =
            (pointVelocity.x - ballVelocity.x) * normal.x +
            (pointVelocity.y - ballVelocity.y) * normal.y +
            (pointVelocity.z - ballVelocity.z) * normal.z;
        if (closing <= 0) return null;
        return {
            fraction,
            ballPosition: ballAt.clone(),
            ballVelocity: ballVelocity.clone(),
            carPosition: carAt.clone(),
            carRotation: turn.clone(),
            carVelocity: carVelocity.clone(),
            spin: spin.clone(),
            point: nearest.clone(),
            normal: normal.clone(),
            pointVelocity: pointVelocity.clone(),
            closingSpeed: closing,
            spinClosingSpeed: spinClosing,
            gap,
        };
    };
    const parts = Math.max(1, Math.round(substeps));
    //  The latest moment known clear, from which a touch is narrowed to
    //  where the two first meet, so the ball starts at the box's surface
    //  rather than up to a substep's travel inside it.
    const firstFrom = Math.max(0, legalFrom);
    let clearAt = placeAt(firstFrom) > 0 ? firstFrom : -1;
    for (let part = 1; part <= parts; part++) {
        const fraction = part / parts;
        if (fraction < legalFrom) continue;
        //  A substep at the floor's moment or past it still holds a touch
        //  that came before the floor.
        const isPastFloor = fraction >= floor;
        const end = isPastFloor ? floor : fraction;
        if (placeAt(end) > 0) {
            if (isPastFloor) return null;
            clearAt = end;
            continue;
        }
        if (clearAt >= 0) {
            let low = clearAt;
            let high = end;
            for (let pass = 0; pass < touchNarrowings; pass++) {
                const middle = (low + high) / 2;
                if (placeAt(middle) > 0) low = middle;
                else high = middle;
            }
            const narrowed = high < floor ? touchAt(high) : null;
            if (narrowed) return narrowed;
        }
        if (isPastFloor) return null;
        const touch = touchAt(fraction);
        if (touch) return touch;
    }
    return null;
}

//  Scratch, written in place.
const gapTurn = new Quaternion();
const gapLocal = new Vector3();

/** A car's strike box: its halves and its centre in the car's frame, off
 *  the car's transform. */
export interface CarBox {
    halves: BoxHalves;
    centre: Vector3Like;
}

/** The box a car strikes and sets with: Octane's, off the car's centre of
 *  mass. ponytail: takes a car, unread, while the bots' planning passes
 *  one; the argument goes with that last caller. */
export const readCarBox: (car?: unknown) => CarBox = () => carBox;

/** Metres from a ball of `ballRadius` at `ballPosition` to `box` on a car
 *  at `carPosition` turned by `carRotation`: 0 or less where they touch. */
export function measureCarGap(
    carPosition: Vector3Like,
    carRotation: QuaternionLike,
    ballPosition: Vector3Like,
    ballRadius: number,
    { halves, centre }: CarBox = carBox,
) {
    gapTurn
        .set(carRotation.x, carRotation.y, carRotation.z, carRotation.w)
        .normalize()
        .invert();
    gapLocal
        .set(
            ballPosition.x - carPosition.x,
            ballPosition.y - carPosition.y,
            ballPosition.z - carPosition.z,
        )
        .applyQuaternion(gapTurn)
        .sub(centre);
    return measureBoxDistance(gapLocal, halves) - ballRadius;
}

/** The lifts in [0, `top`] that leave a ball of `ballRadius` at
 *  `ballPosition`, raised straight up, nearer than `floor` to `box` on a
 *  car at `carPosition` turned by `carRotation`, as one span, or null where
 *  none does. The gap along a vertical line is convex, so the near lifts
 *  are one span: its nearest lift is found by thirds, and each end by
 *  halving out from there. */
export function readBlockedLift(
    carPosition: Vector3Like,
    carRotation: QuaternionLike,
    box: CarBox,
    ballPosition: Vector3Like,
    ballRadius: number,
    floor: number,
    top: number,
): readonly [number, number] | null {
    const gapAt = (lift: number) =>
        measureCarGap(
            carPosition,
            carRotation,
            liftAt.set(ballPosition.x, ballPosition.y + lift, ballPosition.z),
            ballRadius,
            box,
        );
    let low = 0;
    let high = top;
    for (let pass = 0; pass < nearestPasses; pass++) {
        const first = low + (high - low) / 3;
        const second = high - (high - low) / 3;
        if (gapAt(first) <= gapAt(second)) high = second;
        else low = first;
    }
    const nearest = (low + high) / 2;
    if (gapAt(nearest) >= floor) return null;
    const halveTo = (clear: number) => {
        let near = nearest;
        for (let pass = 0; pass < endPasses; pass++) {
            const middle = (near + clear) / 2;
            if (gapAt(middle) < floor) near = middle;
            else clear = middle;
        }
        return near;
    };
    const from = gapAt(0) < floor ? 0 : halveTo(0);
    const to = gapAt(top) < floor ? top : halveTo(top);
    return [from, to];
}

/** The least lift in [0, `top`] outside every span of `blocked`, `margin`
 *  past the end of the span it clears, or null where none is. */
export function findClearLift(
    blocked: readonly (readonly [number, number])[],
    top: number,
    margin = clearLiftMargin,
) {
    const spans = [...blocked].sort((a, b) => a[0] - b[0]);
    let lift = 0;
    for (const [from, to] of spans) {
        if (from > lift) break;
        if (to >= lift) lift = to + margin;
    }
    return lift <= top ? lift : null;
}

/** Thirds that find a span's nearest lift, and halvings that find each of
 *  its ends: both well under a micrometre over the most lift. */
const nearestPasses = 64;
const endPasses = 40;
/** Metres a clear lift stands past the span it clears. */
const clearLiftMargin = 0.001;
const liftAt = new Vector3();

/** Writes into `out` the way out of a car's box for a ball at
 *  `ballPosition`, a unit vector in world space: from the box's nearest
 *  point to the ball's centre, or, with the centre inside the box, across
 *  the face it is nearest. */
export function readCarNormal(
    carPosition: Vector3Like,
    carRotation: QuaternionLike,
    ballPosition: Vector3Like,
    { halves, centre }: CarBox,
    out: Vector3,
) {
    gapTurn
        .set(carRotation.x, carRotation.y, carRotation.z, carRotation.w)
        .normalize();
    gapLocal
        .set(
            ballPosition.x - carPosition.x,
            ballPosition.y - carPosition.y,
            ballPosition.z - carPosition.z,
        )
        .applyQuaternion(gapTurn.clone().invert())
        .sub(centre);
    out.set(
        gapLocal.x - clamp(gapLocal.x, halves[0]),
        gapLocal.y - clamp(gapLocal.y, halves[1]),
        gapLocal.z - clamp(gapLocal.z, halves[2]),
    );
    if (out.lengthSq() === 0) {
        //  Inside: the face with the least depth to it.
        const depths = [0, 1, 2].map(
            (axis) =>
                (halves[axis] ?? 0) - Math.abs(gapLocal.getComponent(axis)),
        );
        const axis = depths.indexOf(Math.min(...depths));
        out.set(0, 0, 0).setComponent(
            axis,
            gapLocal.getComponent(axis) < 0 ? -1 : 1,
        );
    }
    return out.normalize().applyQuaternion(gapTurn);
}

function clamp(value: number, half: number) {
    return value < -half ? -half : value > half ? half : value;
}

/** Half the car's box. */
const defaultHalves: BoxHalves = [
    carSize[0] / 2,
    carSize[1] / 2,
    carSize[2] / 2,
];
const carBox: CarBox = {
    halves: [strikeBoxHalf.x, strikeBoxHalf.y, strikeBoxHalf.z],
    centre: strikeBoxCentre,
};

/** Metres a move's end may stand off where its own velocity carries it,
 *  or stray off its line, and still count as unturned: the sums' rounding,
 *  and gravity's share of a millisecond's flight, under 5 micrometres. */
const straightTolerance = 2e-5;

/** Whether a move flown from `from` for `seconds`, leaving at `velocity`,
 *  ended at `end` unturned along the unit `way`: where its own velocity
 *  carries it in free air, after the flight's gravity and drag, and that
 *  velocity still along the way. False where a surface turned it back or
 *  aside part way, or as it left, by more than the tolerance: a graze
 *  under it ends within the tolerance of the line, which a clear allows. */
export function isStraightMove(
    from: Vector3Like,
    end: Vector3Like,
    { velocity, seconds }: { velocity: Vector3Like; seconds: number },
    way: Vector3Like,
    tolerance = straightTolerance,
) {
    const x = velocity.x * seconds;
    const y = velocity.y * seconds;
    const z = velocity.z * seconds;
    const along = x * way.x + y * way.y + z * way.z;
    const across = Math.hypot(
        x - along * way.x,
        y - along * way.y,
        z - along * way.z,
    );
    const off = Math.hypot(
        end.x - from.x - x,
        end.y - from.y - y,
        end.z - from.z - z,
    );
    return off <= tolerance && across <= tolerance && along >= -tolerance;
}
