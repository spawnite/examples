import { MathUtils } from "three";
import type { CarState } from "../car/car";
import { isNewMove, readNewestMove } from "../car/moveDates";

//  A car's engine as six loops of one four-cylinder, crossfaded by its revs
//  and its load and each played at the one firing rate, with its boost's
//  loop over them. The revs follow the car's speed and pedal, as a car with
//  no gears' would. The loops' files and how they were measured are in the
//  assets' sounds/SOURCES.md.

/** Each loop's firing rate as recorded, Hz: idle, pulling at three revs,
 *  and coasting at two. */
export const engineLoops = {
    idle: 28,
    on1: 44,
    on2: 70,
    on3: 110,
    off1: 62,
    off2: 105,
} as const;
export type EngineLoop = keyof typeof engineLoops;

/** The firing rate at idle, Hz, and the octaves the revs climb above it. */
const idleFiring = 22;
const revOctaves = 1.8;
/** The share of the revs the throttle's top speed reaches: the boost's
 *  top speed reaches the rest. */
const rolledRevs = 0.7;
/** How far a pressed pedal lifts the revs at rest, less as the car gets
 *  going. */
const pedalFlare = 0.5;
/** Seconds the revs, the load and the boost take to follow, a step's 63%
 *  for the first two. */
const revSeconds = { up: 0.075, down: 0.17 };
const loadSeconds = { on: 0.016, off: 0.075 };
const boostSeconds = { in: 0.14, out: 0.16 };
/** The lift's loop is lighter and follows its quicker presses faster. */
const liftSeconds = { in: 0.08, out: 0.12 };
/** A press from off load lifts the loops on load by `pushGain` and lets it
 *  go over `pushSeconds`, the kick of a throttle opening. */
const pushSeconds = 0.14;
const pushGain = 0.26;
/** The firing rate's slow drift, as a share of it: a step's spread, how
 *  much of the last it keeps each frame of 60, and its cap, four times its
 *  settled spread, so the loops it can reach are known. */
const wobbleSpread = 0.0016;
const wobbleKeep = 0.93;
const wobbleLimit = 0.0175;

/** One car's engine as its sound reads it, stepped each frame. */
export interface EngineSound {
    /** 0 at idle to 1 at the top. */
    revs: number;
    /** 0 coasting to 1 pulling. */
    load: number;
    /** A press's kick, 1 as it lands to 0. */
    push: number;
    isPedalDown: boolean;
    /** The firing rate's drift, as a share of it. */
    wobble: number;
    /** The boost's fade, 0 to 1 along its curve. */
    boost: number;
    /** The lift's fade, 0 to 1 along its curve. */
    lift: number;
}

/** The car's top speeds, metres a second, as its tuning sets them. */
export interface SpeedCaps {
    throttleTop: number;
    boostTop: number;
}

/** What a frame of the car gives its engine's sound. */
export interface EngineSoundStep {
    /** Metres a second. */
    speed: number;
    isPedalDown: boolean;
    isBoosting: boolean;
    isLifting: boolean;
    caps: SpeedCaps;
    seconds: number;
    /** A draw of a standard normal, which moves the firing rate's drift:
     *  0 holds it. */
    draw?: number;
}

export function createEngineSound(): EngineSound {
    return {
        revs: 0,
        load: 0,
        push: 0,
        isPedalDown: false,
        wobble: 0,
        boost: 0,
        lift: 0,
    };
}

/** The revs a car at `speed`, metres a second, asks for: most of the way up
 *  by the throttle's top speed, the rest by the boost's, and a pressed pedal
 *  flaring them at low speed. A boost's top at or under the throttle's
 *  caps the car there, and the revs climb to the top across the speeds
 *  under it. */
export function readTargetRevs({
    speed,
    isPedalDown,
    caps,
}: Pick<EngineSoundStep, "speed" | "isPedalDown" | "caps">) {
    const { throttleTop, boostTop } = caps;
    //  The throttle's share ends at the lower of the two tops: with the
    //  boost's top under the throttle's, the car moves no faster than it.
    const rolled = Math.min(speed / Math.min(throttleTop, boostTop), 1);
    const boosted =
        boostTop > throttleTop
            ? MathUtils.clamp(
                  (speed - throttleTop) / (boostTop - throttleTop),
                  0,
                  1,
              )
            : rolled;
    const flare = isPedalDown ? pedalFlare * (1 - 0.6 * rolled) : 0;
    return Math.min(
        1,
        rolledRevs * rolled ** 0.8 + (1 - rolledRevs) * boosted + flare,
    );
}

/** A step of `seconds` toward `target` that reaches 63% of it in `tau`. */
function ease(value: number, target: number, tau: number, seconds: number) {
    return value + (target - value) * (1 - Math.exp(-seconds / tau));
}

/** Steps `sound` by one frame of the car. */
export function stepEngineSound(sound: EngineSound, step: EngineSoundStep) {
    const { isPedalDown, isBoosting, isLifting, seconds, draw = 0 } = step;
    const target = readTargetRevs(step);
    sound.revs = ease(
        sound.revs,
        target,
        target > sound.revs ? revSeconds.up : revSeconds.down,
        seconds,
    );
    if (isPedalDown && sound.load < 0.3 && sound.push <= 0) sound.push = 1;
    sound.push = Math.max(0, sound.push - seconds / pushSeconds);
    const pedal = isPedalDown ? 1 : 0;
    sound.load = ease(
        sound.load,
        pedal,
        pedal > sound.load ? loadSeconds.on : loadSeconds.off,
        seconds,
    );
    sound.isPedalDown = isPedalDown;
    const keep = wobbleKeep ** (seconds * 60);
    sound.wobble = MathUtils.clamp(
        keep * sound.wobble +
            draw *
                wobbleSpread *
                Math.sqrt((1 - keep ** 2) / (1 - wobbleKeep ** 2)),
        -wobbleLimit,
        wobbleLimit,
    );
    sound.boost = fade(
        sound.boost,
        isBoosting ? seconds / boostSeconds.in : -seconds / boostSeconds.out,
    );
    sound.lift = fade(
        sound.lift,
        isLifting ? seconds / liftSeconds.in : -seconds / liftSeconds.out,
    );
}

/** A fade's share moved by `change`, held between 0 and 1. */
function fade(share: number, change: number) {
    return MathUtils.clamp(share + change, 0, 1);
}

/** The firing rate, Hz, `detune` times the engine's own. */
export function readFiring(sound: Readonly<EngineSound>, detune: number) {
    return (
        idleFiring *
        2 ** (revOctaves * sound.revs) *
        (1 + sound.wobble) *
        detune
    );
}

/** Each loop's pitch at `firing` Hz, written into `pitches`. Every loop
 *  plays at the one firing rate, so loops that started together stay in
 *  step whichever sound. */
export function readEnginePitches(
    firing: number,
    pitches: Record<EngineLoop, number>,
) {
    for (const loop in engineLoops)
        pitches[loop as EngineLoop] = firing / engineLoops[loop as EngineLoop];
    return pitches;
}

/** How far `firing` has crossed from the loop at `low` Hz to the one at
 *  `high`, 0 to 1, across a band about their middle. */
function crossed(low: number, high: number, firing: number) {
    return MathUtils.clamp(
        (Math.log(firing / Math.sqrt(low * high)) / Math.log(1.14) + 1) / 2,
        0,
        1,
    );
}
const leaving = (share: number) => (1 - share) ** 0.75;
const arriving = (share: number) => share ** 0.75;

/** Each loop's gain at `firing` Hz and `sound`'s load, written into
 *  `gains`: idle until the revs leave it, the three loops on load by firing
 *  rate as the pedal pulls, and the two off load as it lifts. The engine's
 *  top, 76.6 Hz before its detune and drift, sits just under the foot of
 *  on3's crossfade at 77.0 Hz, so on3 sounds only where the detune and the
 *  drift lift the firing rate past it, and then quietly: the engine as
 *  picked by ear. */
/** The firing rate a gain is read at, Hz, and the record it is written
 *  into. */
export interface EngineGainOptions {
    firing: number;
    gains: Record<EngineLoop, number>;
}

export function readEngineGains(
    sound: Readonly<EngineSound>,
    { firing, gains }: EngineGainOptions,
) {
    const { load } = sound;
    const push = sound.isPedalDown ? sound.push : 0;
    const offIdle = MathUtils.clamp(
        Math.log(firing / 29.5) / Math.log(40 / 29.5),
        0,
        1,
    );
    const awake = Math.max(offIdle, Math.min(1, load * 1.2));
    const low = crossed(engineLoops.on1, engineLoops.on2, firing);
    const high = crossed(engineLoops.on2, engineLoops.on3, firing);
    const on = (1 + pushGain * push) * load ** 0.6;
    const off = (1 - load) ** 0.7;
    const coasting = crossed(engineLoops.off1, engineLoops.off2, firing);
    gains.idle = leaving(awake);
    gains.on1 = on * leaving(low) * awake;
    gains.on2 = on * arriving(low) * leaving(high);
    gains.on3 = on * arriving(high);
    gains.off1 = off * leaving(coasting) * arriving(offIdle);
    gains.off2 = off * arriving(coasting);
    return gains;
}

/** Firing rates a heard loop is looked for at, across the revs. */
const heardSteps = 64;

/** The loops a car detuned by `detune` ever sounds, idle to the top of its
 *  revs, pulling and coasting, with the firing rate's drift at either cap,
 *  so one it never reaches is not played: on3, on a car detuned down by
 *  more than about 1.25%. */
export function readHeardEngineLoops(detune: number): EngineLoop[] {
    const sound = createEngineSound();
    const gains = {} as Record<EngineLoop, number>;
    const heard = new Set<EngineLoop>();
    for (let step = 0; step <= heardSteps; step += 1)
        for (const load of [0, 1])
            for (const wobble of [-wobbleLimit, wobbleLimit]) {
                sound.revs = step / heardSteps;
                sound.load = load;
                sound.wobble = wobble;
                readEngineGains(sound, {
                    firing: readFiring(sound, detune),
                    gains,
                });
                for (const loop in gains)
                    if (gains[loop as EngineLoop] > 0)
                        heard.add(loop as EngineLoop);
            }
    return (Object.keys(engineLoops) as EngineLoop[]).filter((loop) =>
        heard.has(loop),
    );
}

/** The boost's loop's volume, along a half cosine. */
export function readBoostVolume(sound: Readonly<EngineSound>) {
    return 0.5 - 0.5 * Math.cos(Math.PI * sound.boost);
}

/** The lift's loop's volume, along a half cosine. */
export function readLiftVolume(sound: Readonly<EngineSound>) {
    return 0.5 - 0.5 * Math.cos(Math.PI * sound.lift);
}

/** A booster's change between two frames, which plays its start or its
 *  tail. */
export enum ThrusterEdge {
    Start = "start",
    Stop = "stop",
}

/** What a booster that `was` firing and now `is` did, or null for no
 *  change. */
export function readThrusterEdge(
    was: boolean,
    is: boolean,
): ThrusterEdge | null {
    if (was === is) return null;
    return is ? ThrusterEdge.Start : ThrusterEdge.Stop;
}

/** What a page heard of a car's boost last frame: whether it fired, and
 *  the newest start date it read. */
export interface BoostHeard {
    was: boolean;
    newest: number;
}

/** The boost's change this frame, from its record: its start only as it
 *  turns on with a start dated new, as `isNewMove` reads it, so a
 *  correction that shows the boost off for a frame and then replays its
 *  press plays the start once. Notes the frame in `heard`. */
export function readBoostEdge(
    heard: BoostHeard,
    isBoosting: boolean,
    startSeconds: number,
): ThrusterEdge | null {
    const isNewStart = isNewMove(startSeconds, heard.newest);
    heard.newest = readNewestMove(startSeconds, heard.newest);
    const edge = readThrusterEdge(heard.was, isBoosting);
    heard.was = isBoosting;
    return edge === ThrusterEdge.Start && !isNewStart ? null : edge;
}

/** How far under the drive's top speed a held throttle still reads as
 *  pressed, metres a second. */
const topMargin = 0.25;

/** The speeds and the throttle a pedal is read from: metres a second,
 *  and the driver's own throttle, -1 to 1, or null for a car this page
 *  does not steer. */
export interface EnginePedalOptions {
    speed: number;
    topSpeed: number;
    throttle: number | null;
}

/** Whether the car's pedal is down as its engine hears it: a drive or a
 *  boost, and past the drive's top speed, where the drive gives nothing, a
 *  throttle held with no brake. `throttle` is the driver's own, or null
 *  for a car this page does not steer, whose input never reaches it. That
 *  one's held throttle is read from its speed at the top with no brake and
 *  no slide.
 *  ponytail: a car this page does not steer has the same drive and brake
 *  whether its throttle is held or let go in a fast slide, which reads as
 *  let go, and coasting at its top speed under a tuning with no coast
 *  brake, which reads as pulling. Its throttle drawn on every page would
 *  lift both. */
export function readEnginePedal(
    car: Pick<CarState, "wheelDrive" | "wheelBrake" | "isBoosting" | "slide">,
    { speed, topSpeed, throttle }: EnginePedalOptions,
) {
    if (car.isBoosting || car.wheelDrive !== 0) return true;
    if (throttle !== null) return throttle !== 0 && car.wheelBrake === 0;
    return (
        car.wheelBrake === 0 && car.slide === 0 && speed >= topSpeed - topMargin
    );
}

/** How far the engine of the car `seed` names plays from the others', a
 *  fixed factor within 3%, so two engines side by side do not beat as one. */
export function readEngineDetune(seed: number) {
    let hash = Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b);
    hash = Math.imul(hash ^ (hash >>> 13), 0xc2b2ae35);
    hash ^= hash >>> 16;
    return 0.97 + 0.06 * ((hash >>> 0) / 0xffffffff);
}
