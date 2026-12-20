import { exponential, measureLength } from "@spawnite/engine/core";
import { MathUtils } from "three";

//  The right stick's look, Rocket League's swivel: across turns the view
//  round the car and up and down tips it, as far as the stick is pushed,
//  and the view comes back as it is let go.

/** The stick's travel past the engine's dead zone, written again by each
 *  call to `readStickTravel`. */
const travel = { x: 0, y: 0 };

/** The right stick's travel past the dead zone, up and right positive,
 *  from the engine's look, which squares the travel and scales it by the
 *  player's Controller look sensitivity: the swivel's angle follows the
 *  stick's own travel, so a third of the way right reads a third at any
 *  sensitivity. The engine's axes keep their signs, the player's invert
 *  look among them. None at rest. Written again by the next call. */
// ponytail: the engine exposes the curved look value, so this code undoes
// the curve. Direct access to the stick's travel would replace it.
export function readStickTravel(
    look: { x: number; y: number },
    sensitivity: number,
): Readonly<{ x: number; y: number }> {
    travel.x = 0;
    travel.y = 0;
    const length = measureLength(look.x, look.y);
    if (length === 0 || sensitivity <= 0) return travel;
    const scale = Math.sqrt(length / sensitivity) / length;
    travel.x = look.x * scale;
    travel.y = look.y * scale;
    return travel;
}

/** Full stick travel in radians. The same limits apply to mouse look. */
export const lookYawMost = MathUtils.degToRad(125);
export const lookUpMost = MathUtils.degToRad(30);
export const lookDownMost = MathUtils.degToRad(50);

/** A look off the heading, radians: yaw left positive, pitch up
 *  positive. */
export interface StickLook {
    yaw: number;
    pitch: number;
}

/** The look for the stick's travel `x` and `y`, up and right positive:
 *  the travel across turns the view's yaw and the travel up and down its
 *  pitch, each in proportion, so a third of the way right turns a third
 *  of the available yaw. The stick's round gate is stretched to a square,
 *  so a full push in any direction reaches the edge of the reach, the
 *  diagonal both edges at once. */
export function readStickLook(x: number, y: number): StickLook {
    const length = measureLength(x, y);
    if (length === 0) return { yaw: 0, pitch: 0 };
    const stretch = Math.min(length, 1) / Math.max(Math.abs(x), Math.abs(y));
    const across = x * stretch;
    const up = y * stretch;
    return {
        yaw: -across * lookYawMost,
        pitch: up * (up > 0 ? lookUpMost : lookDownMost),
    };
}

/** The look's eased yaw and pitch, radians. */
export type Swivel = StickLook;

/** A swivel at rest, looking straight ahead. */
export function createSwivel(): Swivel {
    return { yaw: 0, pitch: 0 };
}

/** `value` moved `share` of the way to `target`, landing on it once
 *  within a ten-thousandth: the ease never quite lands. */
function ease(value: number, target: number, share: number) {
    const eased = value + (target - value) * share;
    return Math.abs(target - eased) < 1e-4 ? target : eased;
}

/** One frame of the right stick's look from the engine's `look` at the
 *  player's Controller look `sensitivity`: its target from the stick's
 *  own travel, eased at the swivel's pace, and home at its home pace
 *  once let go. Returns `swivel`. */
export function turnSwivel(
    swivel: Swivel,
    look: { x: number; y: number },
    sensitivity: number,
    deltaSeconds: number,
) {
    const { x, y } = readStickTravel(look, sensitivity);
    const isPushed = x !== 0 || y !== 0;
    const rate = isPushed ? swivelRate * sensitivity : swivelHomeRate;
    const share = 1 - exponential(-rate * deltaSeconds);
    const target = readStickLook(x, y);
    swivel.yaw = ease(swivel.yaw, target.yaw, share);
    swivel.pitch = ease(swivel.pitch, target.pitch, share);
    return swivel;
}

/** Radians the look turns for each pixel the mouse moves. */
const mouseRadiansPerPixel = 0.005;

/** Turns `swivel` by a mouse move of `move` pixels, right and down
 *  positive as the browser gives them, within the stick's reach: right
 *  looks right and up looks up, or down where the player `isInverted`
 *  the look. Returns `swivel`. */
export function turnMouseLook(
    swivel: Swivel,
    move: { x: number; y: number },
    isInverted: boolean,
) {
    const up = (isInverted ? move.y : -move.y) * mouseRadiansPerPixel;
    swivel.yaw = MathUtils.clamp(
        swivel.yaw - move.x * mouseRadiansPerPixel,
        -lookYawMost,
        lookYawMost,
    );
    swivel.pitch = MathUtils.clamp(
        swivel.pitch + up,
        -lookDownMost,
        lookUpMost,
    );
    return swivel;
}

/** Outward rate per second at sensitivity 1, covering 95% in 1.2 s. */
const swivelRate = 2.5;
/** Return rate per second, covering 95% in 0.6 s at any sensitivity. */
const swivelHomeRate = 5;
