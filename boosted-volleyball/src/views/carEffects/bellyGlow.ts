//  The light under a car's floor as it flips or jumps in the air: one soft
//  amber glow card under the belly, facing the camera, that follows the car
//  and goes out within a few frames. Rocket League's dodge is a soft,
//  translucent amber glow under the belly, nearly tyre to tyre, bright for 2
//  to 6 frames at 120 a second, with the chassis's outline kept over it.
import { cosine, sine } from "@spawnite/engine";
import type { Matrix4, Vector3, Vector3Like } from "three";
import type { BurstAmounts } from "./carBursts";

/** The glow's look: its seconds, its size across and up, metres, where it
 *  sits from the thruster, back toward the tail and down, how far a flip's
 *  sweeps back along its lean and a second jump's sinks, and its colour and
 *  brightness, added to what is behind it. */
export const bellyGlow = {
    seconds: 0.08,
    width: 1.1,
    height: 0.42,
    behind: 0.3,
    below: 0.14,
    sweep: 0.3,
    sink: 0.14,
    color: [1, 0.38, 0.06] as const,
    brightness: 7.5,
};

/** How a glow was lit: seconds since, the lean it lit with, radians, and
 *  the effect's amount, the car's motion setting for it, 0 for none. */
export interface BellyGlowLit {
    age: number;
    tilt: number;
    amount: number;
}

/** Where the glow is at one moment, written in place each frame. */
export interface BellyGlowAt {
    isShown: boolean;
    /** Metres it has swept along the floor against the flip, and down
     *  from the thruster. */
    sweep: number;
    down: number;
    brightness: number;
}

/** Writes into `into` the glow `age` seconds after it lit, on a car whose
 *  floor glow leans back `tilt` radians: a flip's sweeps along its lean,
 *  and a second jump's, with none, sinks straight down. */
export function readBellyGlow(
    { age, tilt, amount }: BellyGlowLit,
    into: BellyGlowAt,
) {
    const share = age / bellyGlow.seconds;
    into.isShown = share >= 0 && share < 1 && amount > 0;
    if (!into.isShown) return into;
    into.brightness = bellyGlow.brightness * amount * (1 - share);
    into.sweep = bellyGlow.sweep * sine(tilt) * share;
    into.down = bellyGlow.below + bellyGlow.sink * cosine(tilt) * share;
    return into;
}

/** Whether this frame's fire lights the belly's glow: a flip's or a second
 *  jump's under the floor, and a first jump's, whose sheet it warms the
 *  tyres over. */
export function isBellyLit({
    floor,
    jump,
}: Pick<BurstAmounts, "floor" | "jump">) {
    return floor > 0 || jump > 0;
}

/** Where a glow sits in the world. */
export interface BellyGlowPlace {
    /** The thruster's world matrix, its +z toward the car's tail. */
    thruster: Readonly<Matrix4>;
    /** The flip's direction in the world, latched at its press, or zero
     *  for none, as a second jump has. */
    direction: Readonly<Vector3Like>;
    at: Readonly<BellyGlowAt>;
}

/** Writes into `out` where the glow sits: under the thruster and back
 *  toward the tail, then swept along the floor against the flip's
 *  direction, so a forward flip's sweeps back and a side flip's to the
 *  other side. */
export function writeBellyGlowPlace(
    out: Vector3,
    { thruster, direction, at }: BellyGlowPlace,
) {
    out.set(0, -at.down, bellyGlow.behind).applyMatrix4(thruster);
    const flat = Math.sqrt(
        direction.x * direction.x + direction.z * direction.z,
    );
    if (flat < 1e-6) return out;
    out.x -= (direction.x / flat) * at.sweep;
    out.z -= (direction.z / flat) * at.sweep;
    return out;
}
